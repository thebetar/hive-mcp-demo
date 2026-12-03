import { readFileSync } from "node:fs";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { GraphQLError, parse } from "graphql";
import { createYoga } from "graphql-yoga";
import { db } from "./db.ts";

type OrderRow = { id: number; user_id: string; created_at: string };
type OrderItemRow = { order_id: number; product_id: string; quantity: number };

// The gateway verifies the OAuth token and sends only the user id in this header.
// This service is not reachable from outside the Docker network, so it can trust it.
type Context = { userId: string | null };

function toOrder(row: OrderRow) {
  const itemRows = db.prepare("SELECT * FROM order_items WHERE order_id = ?").all(row.id) as OrderItemRow[];
  return {
    id: String(row.id),
    createdAt: row.created_at,
    items: itemRows.map((item) => ({
      quantity: item.quantity,
      product: { id: item.product_id },
    })),
  };
}

// This service only stores product ids. It asks the products subgraph which ids
// exist, so nothing here can point to a product that does not exist.
const productsUrl = process.env.PRODUCTS_URL ?? "http://localhost:4001/graphql";

async function findUnknownProductIds(productIds: string[]) {
  const response = await fetch(productsUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: "{ products { id } }" }),
  });
  const result = (await response.json()) as { data?: { products: { id: string }[] } };
  if (!result.data) {
    throw new GraphQLError("Could not check the products, try again later.");
  }
  const knownIds = new Set(result.data.products.map((product) => product.id));
  return productIds.filter((id) => !knownIds.has(id));
}

function requireUser(context: Context) {
  if (!context.userId) {
    throw new GraphQLError("You must be signed in to use orders.");
  }
  return context.userId;
}

const resolvers = {
  Query: {
    myOrders: (_parent: unknown, _args: unknown, context: Context) => {
      const userId = requireUser(context);
      const rows = db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC").all(userId) as OrderRow[];
      return rows.map(toOrder);
    },
  },
  Mutation: {
    placeOrder: async (
      _parent: unknown,
      args: { items: { productId: string; quantity: number }[] },
      context: Context,
    ) => {
      const userId = requireUser(context);
      if (args.items.length === 0) {
        throw new GraphQLError("An order needs at least one item.");
      }
      if (args.items.some((item) => item.quantity < 1)) {
        throw new GraphQLError("Quantity must be at least 1.");
      }
      const unknownIds = await findUnknownProductIds(args.items.map((item) => item.productId));
      if (unknownIds.length > 0) {
        throw new GraphQLError(`Unknown product id: ${unknownIds.join(", ")}. Use list_products to find product ids.`);
      }

      const insertOrder = db.prepare("INSERT INTO orders (user_id, created_at) VALUES (?, ?)");
      const insertItem = db.prepare("INSERT INTO order_items (order_id, product_id, quantity) VALUES (?, ?, ?)");
      // One transaction, so we never store an order with only some of its items.
      const placeOrder = db.transaction(() => {
        const result = insertOrder.run(userId, new Date().toISOString());
        for (const item of args.items) {
          insertItem.run(result.lastInsertRowid, item.productId, item.quantity);
        }
        return result.lastInsertRowid;
      });

      const orderId = placeOrder();
      const row = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as OrderRow;
      return toOrder(row);
    },
  },
};

const typeDefs = parse(readFileSync(new URL("./schema.graphql", import.meta.url), "utf8"));
const yoga = createYoga<Context>({
  schema: buildSubgraphSchema([{ typeDefs, resolvers }]),
  context: ({ request }) => ({ userId: request.headers.get("x-user-id") }),
});

const port = Number(process.env.PORT ?? 4003);
// Yoga is a fetch handler, so Bun can serve it directly.
Bun.serve({ port, fetch: (request) => yoga.fetch(request) });
console.log(`orders subgraph running at http://localhost:${port}/graphql`);
