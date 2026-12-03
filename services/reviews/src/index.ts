import { readFileSync } from "node:fs";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { GraphQLError, parse } from "graphql";
import { createYoga } from "graphql-yoga";
import { db } from "./db.ts";

type ReviewRow = {
  id: number;
  product_id: string;
  user_id: string;
  rating: number;
  comment: string;
  created_at: string;
};

// The gateway verifies the OAuth token and sends only the user id in this header.
// This service is not reachable from outside the Docker network, so it can trust it.
type Context = { userId: string | null };

function toReview(row: ReviewRow) {
  return {
    id: String(row.id),
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    product: { id: row.product_id },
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

const resolvers = {
  Product: {
    __resolveReference: (reference: { id: string }) => ({ id: reference.id }),
    reviews: (product: { id: string }) => {
      const rows = db
        .prepare("SELECT * FROM reviews WHERE product_id = ? ORDER BY id DESC")
        .all(product.id) as ReviewRow[];
      return rows.map(toReview);
    },
    averageRating: (product: { id: string }) => {
      const result = db.prepare("SELECT AVG(rating) AS average FROM reviews WHERE product_id = ?").get(product.id) as {
        average: number | null;
      };
      if (result.average === null) {
        return null;
      }
      return Math.round(result.average * 10) / 10;
    },
  },
  Mutation: {
    addReview: async (
      _parent: unknown,
      args: { productId: string; rating: number; comment: string },
      context: Context,
    ) => {
      if (!context.userId) {
        throw new GraphQLError("You must be signed in to add a review.");
      }
      if (args.rating < 1 || args.rating > 5) {
        throw new GraphQLError("Rating must be between 1 and 5.");
      }
      if (args.comment.trim() === "") {
        throw new GraphQLError("Comment must not be empty.");
      }
      const unknownIds = await findUnknownProductIds([args.productId]);
      if (unknownIds.length > 0) {
        throw new GraphQLError(`Unknown product id: ${args.productId}. Use list_products to find product ids.`);
      }

      const result = db
        .prepare("INSERT INTO reviews (product_id, user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(args.productId, context.userId, args.rating, args.comment.trim(), new Date().toISOString());
      const row = db.prepare("SELECT * FROM reviews WHERE id = ?").get(result.lastInsertRowid) as ReviewRow;
      return toReview(row);
    },
  },
};

const typeDefs = parse(readFileSync(new URL("./schema.graphql", import.meta.url), "utf8"));
const yoga = createYoga<Context>({
  schema: buildSubgraphSchema([{ typeDefs, resolvers }]),
  context: ({ request }) => ({ userId: request.headers.get("x-user-id") }),
});

const port = Number(process.env.PORT ?? 4002);
// Yoga is a fetch handler, so Bun can serve it directly.
Bun.serve({ port, fetch: (request) => yoga.fetch(request) });
console.log(`reviews subgraph running at http://localhost:${port}/graphql`);
