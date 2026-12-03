import { defineConfig, loadGraphQLHTTPSubgraph } from "@graphql-mesh/compose-cli";

// Composes the supergraph from the subgraph schema files, so the services do not
// have to run while composing. `endpoint` is where the gateway sends requests
// at runtime (the Docker service names by default).
export const composeConfig = defineConfig({
  subgraphs: [
    {
      sourceHandler: loadGraphQLHTTPSubgraph("products", {
        endpoint: process.env.PRODUCTS_URL ?? "http://products:4001/graphql",
        source: "../services/products/src/schema.graphql",
        federation: true,
      }),
    },
    {
      sourceHandler: loadGraphQLHTTPSubgraph("reviews", {
        endpoint: process.env.REVIEWS_URL ?? "http://reviews:4002/graphql",
        source: "../services/reviews/src/schema.graphql",
        federation: true,
      }),
    },
    {
      sourceHandler: loadGraphQLHTTPSubgraph("orders", {
        endpoint: process.env.ORDERS_URL ?? "http://orders:4003/graphql",
        source: "../services/orders/src/schema.graphql",
        federation: true,
      }),
    },
  ],
});
