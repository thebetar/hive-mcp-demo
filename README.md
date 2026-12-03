# hive-mcp-demo

A demo of **GraphQL federation** behind the **Hive Gateway MCP plugin** ([`@graphql-hive/plugin-mcp`](https://github.com/graphql-hive/gateway/tree/main/packages/plugins/mcp)). An AI agent logs in as you with OAuth (per the [MCP authorization spec](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)) and uses a small web shop through MCP tools.

**Why federation and MCP fit:**

- **Several subgraphs, one gateway.** One tool call can return an order with product names from another service.
- **Operations become tools.** A tool is a GraphQL operation with an `@mcpTool` directive; no extra tool code.
- **OAuth per user.** The gateway checks the token once and passes only the user id to the subgraphs.

```
AI agent (Claude Code / MCP Inspector / ...)
   │  MCP + OAuth access token (Bearer)
   ▼
Hive Gateway :4000  /mcp (GraphQL operations as MCP tools), /graphql
   │  verifies the token, forwards only the user id (x-user-id)
   ├──► products :4001 ── SQLite
   ├──► reviews  :4002 ── SQLite
   └──► orders   :4003 ── SQLite   (only reachable inside Docker)

Astro web app :4321 ── Better Auth: OAuth server, sign-in / sign-up / consent, "how to connect" page
```

## Prerequisites

- Docker with Docker Compose.
- [Bun](https://bun.com) 1.4+, only for local development and the test scripts.

## Run it

```bash
docker compose up --build
```

Open <http://localhost:4321> for the "how to connect" page. The MCP server is at `http://localhost:4000/mcp`. Start fresh with `docker compose down -v`.

Settings are in [`.env.example`](.env.example) (copy to `.env`). If you change a host port, change `MCP_URL` / `WEB_URL` to match:

```bash
GATEWAY_PORT=14000 MCP_URL=http://localhost:14000/mcp WEB_PORT=14321 WEB_URL=http://localhost:14321 docker compose up --build
```

`BETTER_AUTH_SECRET` falls back to a **dev-only** value. Set your own (`openssl rand -base64 32`) for anything beyond a local demo.

## Demo script

1. `docker compose up --build`.
2. `claude mcp add --transport http shop http://localhost:4000/mcp`
3. In Claude Code run `/mcp`, pick `shop`, authenticate. Sign up as `alice@example.com` and click **Allow**.
4. Ask: "What do you sell?", "Which product has the best reviews?", "Order two of the cheapest product", "Write a 5 star review for it", "Show my orders".
5. In `/mcp` choose **Clear authentication**, sign up as `bob@example.com` and ask "Show my orders": Bob sees none of Alice's orders.

## Other clients

- **MCP Inspector:** `npx @modelcontextprotocol/inspector --cli http://localhost:4000/mcp --method tools/list`
- **Gemini CLI:** `gemini mcp add --transport http shop http://localhost:4000/mcp`, then `/mcp auth shop`
- **Cursor:** `.cursor/mcp.json`: `{ "mcpServers": { "shop": { "url": "http://localhost:4000/mcp" } } }`
- **VS Code:** `.vscode/mcp.json`: `{ "servers": { "shop": { "type": "http", "url": "http://localhost:4000/mcp" } } }`
- **Claude web/desktop, ChatGPT:** add a custom connector with the MCP URL.

Claude web/desktop and ChatGPT connect from their own servers, so they need a public HTTPS URL: expose the gateway and web app and set `MCP_URL` / `WEB_URL` to those URLs. Only Claude Code and the MCP Inspector CLI were tested.

## Test and check

```bash
bun install          # once
bun run e2e          # start the stack in Docker, run the smoke test, remove the stack
bun run smoke        # smoke test against a stack you already started
bun run typecheck    # TypeScript + astro check
bun run lint         # Biome; `bun run format` fixes
```

The smoke test covers the OAuth flow, every tool with real data, bad input, and that one user cannot see another user's orders.

## How it works

- **Subgraphs (`services/*`):** GraphQL Yoga + Federation v2, one SQLite file each. Products and reviews are seeded with faker (`faker.seed(2026)`, 12 products), so the data is the same on every run. No field takes a user id as an argument; the subgraphs read it from `x-user-id`.
- **Gateway (`gateway/`):** Hive Gateway with `useMCP`. Tools are the `@mcpTool` operations in [`gateway/operations/shop.graphql`](gateway/operations/shop.graphql). A small plugin ([`gateway/src/oauth.ts`](gateway/src/oauth.ts)) verifies the access token. Only `x-user-id` is forwarded to subgraphs, never the token.
- **Web app (`web/`):** Astro + [Better Auth](https://www.better-auth.com) as the OAuth authorization server. Supports both Client ID Metadata Documents (CIMD) and Dynamic Client Registration.

OAuth flow:

1. The agent calls `/mcp` without a token and gets `401` with a link to the resource metadata.
2. That metadata points to the web app as authorization server.
3. The agent registers (DCR) or uses its CIMD URL as client id.
4. Your browser opens the sign-in and consent pages (PKCE, `resource` = the MCP URL).
5. The agent gets an access token for exactly this MCP server and sends it on every call.

## Troubleshooting

- **Port in use:** set `GATEWAY_PORT` / `WEB_PORT` and the matching `MCP_URL` / `WEB_URL`.
- **`invalid_token` / unexpected `aud`:** `MCP_URL` must be exactly the URL the client uses. Log out in the client and log in again.
- **Login link invalid or expired:** start the login again from the agent.
- **CIMD clients fail to register:** the web container needs internet access to fetch the client's metadata document.
