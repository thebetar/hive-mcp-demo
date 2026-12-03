import { readFileSync } from "node:fs";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { parse } from "graphql";
import { createYoga } from "graphql-yoga";
import { db } from "./db.ts";

type ProductRow = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  category: string;
};

function toProduct(row: ProductRow | undefined) {
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price_cents / 100,
    category: row.category,
  };
}

function findProduct(id: string) {
  const row = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as ProductRow | undefined;
  return toProduct(row);
}

const resolvers = {
  Query: {
    products: () => {
      // Insertion order (rowid), because sorting the text ids would put p10 before p2.
      const rows = db.prepare("SELECT * FROM products ORDER BY rowid").all() as ProductRow[];
      return rows.map(toProduct);
    },
    product: (_parent: unknown, args: { id: string }) => findProduct(args.id),
  },
  Product: {
    // Called by the gateway when another subgraph (reviews, orders) points to a product.
    __resolveReference: (reference: { id: string }) => findProduct(reference.id),
  },
};

const typeDefs = parse(readFileSync(new URL("./schema.graphql", import.meta.url), "utf8"));
const yoga = createYoga({ schema: buildSubgraphSchema([{ typeDefs, resolvers }]) });

const port = Number(process.env.PORT ?? 4001);
// Yoga is a fetch handler, so Bun can serve it directly.
Bun.serve({ port, fetch: (request) => yoga.fetch(request) });
console.log(`products subgraph running at http://localhost:${port}/graphql`);
