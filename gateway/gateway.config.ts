import { defineConfig } from "@graphql-hive/gateway";
import { type MCPToolConfig, useMCP } from "@graphql-hive/plugin-mcp";
import { getVerifiedUserId, useOAuthResourceServer } from "./src/oauth.ts";

// The public URL of the MCP endpoint. Access tokens must be issued for exactly this URL.
const mcpUrl = process.env.MCP_URL ?? "http://localhost:4000/mcp";
// The issuer is the URL the browser uses for the web app; the signing keys are
// fetched over the internal Docker network, hence two separate settings.
const authIssuer = process.env.AUTH_ISSUER ?? "http://localhost:4321/api/auth";
const authJwksUrl = process.env.AUTH_JWKS_URL ?? "http://web:4321/api/auth/jwks";

const shopGuide = `# Shop guide

This is a tiny web shop with a small catalog of demo products that you use through MCP tools.

- \`list_products\`: see the catalog. Always use the product ids from here.
- \`get_product\`: one product with its reviews.
- \`place_order\`: order products for the signed-in user. Ask the user to confirm first.
- \`list_my_orders\`: the orders of the signed-in user.
- \`add_review\`: review a product (rating 1 to 5).

You act as the user who logged in through OAuth. You can never see or change other users' orders.
Prices are in euros.
`;

// The tools themselves come from operations/*.graphql (@mcpTool). These entries
// only add annotations, which the @mcpTool directive cannot express.
function graphqlTool(
  name: string,
  operationName: string,
  operationType: "query" | "mutation",
  annotations: NonNullable<MCPToolConfig["tool"]>["annotations"],
): MCPToolConfig {
  return {
    name,
    source: { type: "graphql", operationName, operationType },
    tool: { annotations },
  };
}

export const gatewayConfig = defineConfig({
  supergraph: "./supergraph.graphql",
  // Send only the verified user id to the subgraphs, never the access token.
  // This also runs for tool calls on /mcp, because the MCP plugin executes them
  // through the normal GraphQL pipeline with the same request.
  propagateHeaders: {
    fromClientToSubgraphs: ({ request }) => ({
      "x-user-id": getVerifiedUserId(request),
    }),
  },
  plugins: (ctx) => [
    useOAuthResourceServer({
      mcpUrl,
      issuer: authIssuer,
      jwksUrl: authJwksUrl,
      protectedPaths: ["/mcp", "/graphql"],
    }),
    useMCP(ctx, {
      name: "shop",
      title: "Shop",
      description: "A tiny web shop exposed through Hive Gateway and GraphQL federation.",
      instructions:
        "This server is a small web shop. Use list_products to find product ids, get_product for details and reviews, place_order to order (ask the user to confirm first), list_my_orders to see the user's orders and add_review to review a product. All actions run as the signed-in user. Prices are in euros. Read the docs://shop-guide resource for more.",
      operationsPath: "./operations",
      tools: [
        graphqlTool("list_products", "ListProducts", "query", { readOnlyHint: true }),
        graphqlTool("get_product", "GetProduct", "query", { readOnlyHint: true }),
        graphqlTool("list_my_orders", "ListMyOrders", "query", { readOnlyHint: true }),
        graphqlTool("add_review", "AddReview", "mutation", {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        }),
        graphqlTool("place_order", "PlaceOrder", "mutation", {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        }),
      ],
      resources: [
        {
          name: "shop-guide",
          uri: "docs://shop-guide",
          title: "Shop guide",
          description: "What the shop is and how to use its tools.",
          mimeType: "text/markdown",
          text: shopGuide,
        },
      ],
    }),
  ],
});
