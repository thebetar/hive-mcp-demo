# hive-mcp-demo

A demo app that shows how well **GraphQL federation** and **MCP** fit together, using the **Hive Gateway MCP plugin** ([`@graphql-hive/plugin-mcp`](https://github.com/graphql-hive/gateway/tree/main/packages/plugins/mcp)). An AI agent logs in as you with OAuth (as the [MCP authorization spec](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) describes) and uses a small web shop through MCP tools.

**Why federation and MCP fit:**

- **Several subgraphs, one gateway.** Products, reviews and orders are separate services with their own database. The gateway stitches them into one graph, so one tool call can return an order with product names from another service.
- **GraphQL operations become MCP tools.** A tool is just a named GraphQL operation with an `@mcpTool` directive. The plugin builds the input and output schemas from the operation, so there is no extra tool code.
- **OAuth per user.** The gateway checks the agent's access token once and passes only the user id to the subgraphs. Each subgraph stays simple, and an agent can only ever see the orders of the user who logged in.

```
AI agent (Claude Code / MCP Inspector / ...)
   │  MCP JSON-RPC + OAuth access token (Bearer)
   ▼
Hive Gateway :4000  ──  /mcp  (plugin-mcp: GraphQL operations become MCP tools)
   │  verifies the token, forwards only the user id (x-user-id)
   │  /graphql (federated supergraph)
   ├──► products :4001 ── SQLite
   ├──► reviews  :4002 ── SQLite
   └──► orders   :4003 ── SQLite      (subgraphs are only reachable inside Docker)

Astro web app :4321 ── Better Auth: OAuth authorization server, sign-in / sign-up / consent pages,
                       and a "how to connect" page. No shop UI: the product is the MCP server.
```

Non-goals: real identity management (password reset, email verification, social login), any shop UI, production hardening.

## Prerequisites

- Docker with Docker Compose.
- For local development and the test scripts: [Bun](https://bun.com) 1.4 or newer. Bun is the runtime and the package manager everywhere, also in the Docker images (`oven/bun:1.4.5-slim`). Node.js is not needed.

## Run it

```bash
docker compose up --build
```

Then open <http://localhost:4321> for the "how to connect" page. The MCP server is at `http://localhost:4000/mcp`.

- Only the gateway (`4000`) and the web app (`4321`) are published to your machine.
- Data lives in Docker volumes. Start fresh with `docker compose down -v`.
- Settings are environment variables; see [`.env.example`](.env.example). Copy it to `.env` to change them. If you change a host port, change `MCP_URL` / `WEB_URL` to match, for example:

  ```bash
  GATEWAY_PORT=14000 MCP_URL=http://localhost:14000/mcp WEB_PORT=14321 WEB_URL=http://localhost:14321 docker compose up --build
  ```

- `BETTER_AUTH_SECRET` falls back to a **dev-only** value in `docker-compose.yml`. Set your own (`openssl rand -base64 32`) for anything that is not a local demo.

## Demo script

1. `docker compose up --build`, open <http://localhost:4321>.
2. Add the server to Claude Code: `claude mcp add --transport http shop http://localhost:4000/mcp`.
3. In Claude Code run `/mcp`, pick `shop`, authenticate. Your browser opens the sign-in page: click **Sign up**, create `alice@example.com`, then **Allow** on the consent page.
4. Ask: "What do you sell?", "Which product has the best reviews?", "Order two of the cheapest product", "Write a 5 star review for it", "Show my orders".
5. In `/mcp` choose **Clear authentication**, authenticate again and sign up as `bob@example.com`. Ask "Show my orders": Bob sees none of Alice's orders.

## How to connect each client

| Client                | How to add the server                                                                                                                                                                                               | Tested here                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Claude Code           | `claude mcp add --transport http shop http://localhost:4000/mcp`, then `/mcp` → `shop` → authenticate (or `claude mcp login shop` from the shell)                                                                   | Yes (login with Client ID Metadata Document, tools called with `claude -p`) |
| MCP Inspector         | `npx @modelcontextprotocol/inspector`, open the printed URL, add a Streamable HTTP server with the URL, **Connect**. CLI: `npx @modelcontextprotocol/inspector --cli http://localhost:4000/mcp --method tools/list` | CLI yes (Dynamic Client Registration); web UI not tested                    |
| Gemini CLI            | `gemini mcp add --transport http shop http://localhost:4000/mcp`, then `/mcp auth shop` in Gemini CLI                                                                                                               | No (steps from its docs)                                                    |
| Cursor                | `.cursor/mcp.json`: `{ "mcpServers": { "shop": { "url": "http://localhost:4000/mcp" } } }`, then log in from the MCP settings                                                                                       | No (best effort)                                                            |
| VS Code (Copilot)     | `.vscode/mcp.json`: `{ "servers": { "shop": { "type": "http", "url": "http://localhost:4000/mcp" } } }`, start it and allow the sign-in                                                                             | No (best effort)                                                            |
| Claude (web, desktop) | <https://claude.ai/customize/connectors> → **Add custom connector** → URL → **Connect**                                                                                                                             | No, needs a public HTTPS URL                                                |
| ChatGPT               | **Plugins → Add custom MCP server** (older: Settings → Apps with developer mode) → URL, auth OAuth                                                                                                                  | No, needs a public HTTPS URL                                                |

**Claude web/desktop and ChatGPT** connect from their own servers, so they cannot reach `localhost`. Expose both the gateway and the web app over HTTPS on port 443 (for example two Cloudflare Tunnel or ngrok hostnames) and point the settings at those public URLs:

```bash
MCP_URL=https://shop-mcp.example.com/mcp WEB_URL=https://shop-login.example.com docker compose up --build
```

The access token audience, the protected resource metadata and the issuer all follow these two variables. This setup is not tested.

### Client registration (Client ID Metadata Documents vs Dynamic Client Registration)

The authorization server supports both, because clients differ:

- **Client ID Metadata Documents (CIMD)**: the client id is an HTTPS URL to a JSON document. **Claude Code** used this in our test (`https://claude.ai/oauth/claude-code-client-metadata`); the web container fetches that document from the internet. Claude web and ChatGPT can also use CIMD.
- **Dynamic Client Registration (DCR)**: **MCP Inspector** (by default), Cursor and Gemini CLI register this way. It is open to anyone (`allowUnauthenticatedClientRegistration`), which is fine for a local demo but not for production. The newer MCP spec (2026-07-28) deprecates DCR in favour of CIMD.

## Test and check

```bash
bun install           # once, for the scripts below
bun run e2e           # starts the whole stack in Docker, runs the smoke test, removes the stack again
bun run smoke         # the same test against a stack you already started
bun run typecheck     # tsc --noEmit for every package, astro check for web
bun run lint          # Biome (format + lint); `bun run format` fixes
```

**`bun run e2e`** (`scripts/e2e.ts`) runs `docker compose up --detach --build --wait` with its own compose project (`hive-mcp-demo-e2e`) and host ports (`24000` and `24321`, change them with `E2E_GATEWAY_PORT` / `E2E_WEB_PORT`), runs the smoke test against it, prints the container logs when something fails, and always ends with `docker compose down --volumes`. It does not touch a stack you started yourself.

**`bun run smoke`** (`scripts/smoke-test.ts`) prints one `ok` line per check and ends with `PASSED` or `FAILED`. It checks:

- the `401` + `WWW-Authenticate` challenge on `/mcp` and `/graphql`, and `invalid_token` for a bad token,
- the protected resource metadata and the authorization server metadata (PKCE, DCR, CIMD),
- client registration, sign-up, consent and the authorization code + PKCE flow, and that the token audience is the MCP URL,
- `initialize` (name, instructions), `tools/list` (exactly the five tools, annotations, no user id input), `resources/list` and `resources/read` for `docs://shop-guide`,
- every tool with real arguments and exact values: the 12 seeded products (`p1`..`p12`, each with a unique name, a description, a category and a price with at most 2 decimals), `get_product` returning the same values as `list_products` plus seeded reviews, a new review that shows up first in `get_product`, an order whose items have names and prices from the products subgraph (and add up to the total of the `list_products` prices), and `list_my_orders` returning exactly that order. The test reads names and prices from `list_products` instead of hardcoding the generated values,
- bad input: missing arguments, unknown product ids, quantity 0 and rating 6 are rejected, and failed orders are not stored,
- a second user sees none of the first user's orders (also not with a spoofed `x-user-id` header) and only their own.

Use `GATEWAY_URL` / `WEB_URL` to point `bun run smoke` at other ports.

## How it works

### Subgraphs (`services/*`)

GraphQL Yoga + `@apollo/subgraph` (Federation v2), one SQLite file each (Bun's built-in `bun:sqlite`), served with `Bun.serve`. Each service is a schema file, a few resolvers and a small database setup. Bun runs the TypeScript directly, so there is no build step.

| Service    | Owns                                                                                               | Fields                                  |
| ---------- | -------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `products` | `Product` (seeded with 12 products)                                                                | `products`, `product(id)`               |
| `reviews`  | `Review` (seeded with a few reviews per product), adds `Product.reviews` / `Product.averageRating` | `addReview(productId, rating, comment)` |
| `orders`   | `Order`, `OrderItem` (`OrderItem.product` points to the products subgraph)                         | `myOrders`, `placeOrder(items)`         |

**Seed data.** On the first start (when the table is empty), `products` and `reviews` fill their database with [`@faker-js/faker`](https://fakerjs.dev) (`src/seed.ts` in each service). Both call `faker.seed(2026)`, so every run and every fresh container gets exactly the same data:

- `products`: 12 products with ids `p1`..`p12` and a unique name, description, price (5 to 150 euro) and category (department) from faker's commerce module.
- `reviews`: 1 to 4 reviews per product (29 in total), mostly rated 4 or 5, dated in 2026 and written by made-up user ids (UUIDs) that do not exist in the web app. Faker has no review texts, so the comment is picked from a short list that matches the rating.
- `orders`: empty. Orders belong to real users, and those only exist after they sign up through OAuth.

The reviews seed only knows the product ids `p1`..`p12`, so change `productCount` in both seed files together.

`myOrders`, `placeOrder` and `addReview` read the user id from the `x-user-id` header that the gateway sets. No field takes a user id as an argument. `placeOrder` and `addReview` also check the product ids with the products subgraph.

### Gateway (`gateway/`)

- `@graphql-hive/gateway` CLI with `gateway.config.ts`. The supergraph is composed from the subgraph schema files with `@graphql-mesh/compose-cli` (`bun run compose`, also done in the Docker build).
- `useMCP` from `@graphql-hive/plugin-mcp` serves `/mcp`. Tools are the `@mcpTool` operations in [`operations/shop.graphql`](gateway/operations/shop.graphql): `list_products`, `get_product`, `add_review`, `place_order`, `list_my_orders`. `gateway.config.ts` adds tool annotations (`readOnlyHint` on the queries, `destructiveHint: false` on the mutations because they only add data), server `instructions` and the static resource `docs://shop-guide`.
- [`src/oauth.ts`](gateway/src/oauth.ts) is a small gateway plugin that makes the gateway an OAuth resource server (plugin-mcp has no OAuth support):
  - serves the protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource/mcp` and at the root `/.well-known/oauth-protected-resource`,
  - answers `/mcp` and `/graphql` without a valid token with `401` and `WWW-Authenticate: Bearer resource_metadata="..."`,
  - verifies the token with `jose`: signature via the web app's JWKS, issuer, audience (= the MCP URL), expiry, `typ: at+jwt` and `azp` (so session JWTs signed with the same key are rejected).
- `propagateHeaders.fromClientToSubgraphs` sends only `x-user-id` (the token's `sub`) to the subgraphs, never the token (the spec forbids token passthrough). Client headers are not forwarded, so a client cannot set `x-user-id` itself. This also works for `/mcp` tool calls, because plugin-mcp executes them through the normal GraphQL pipeline with the same request.
- The stock `ghcr.io/graphql-hive/gateway` image does not include plugin-mcp, so the gateway has its own Dockerfile on `oven/bun`. The `hive-gateway` CLI runs on Bun (`bun --bun hive-gateway ...`) and then serves with `Bun.serve`.

### Web app (`web/`): the authorization server

- Astro (server output, `@astrojs/node` standalone adapter, built with `bun --bun astro build` and run with `bun dist/server/entry.mjs`) + [Better Auth](https://www.better-auth.com) with the `jwt`, `@better-auth/mcp` and `@better-auth/cimd` plugins. Users, OAuth clients, consents and keys live in SQLite (`bun:sqlite`, which Better Auth supports directly); the tables are created on startup.
- Issuer: `http://localhost:4321/api/auth`. Authorization server metadata at `/.well-known/oauth-authorization-server/api/auth` (RFC 8414 path insertion) and OpenID discovery at `/.well-known/openid-configuration/api/auth` and `/api/auth/.well-known/openid-configuration`.
- Access tokens are JWTs with `aud` = the MCP URL (the `resource` parameter). The browser reaches the web app at `localhost:4321` (the issuer), while the gateway fetches the JWKS over the Docker network (`http://web:4321/api/auth/jwks`), so issuer and JWKS URL are configured separately.
- Pages: `/` (how to connect, MCP URL from the `MCP_URL` env var), `/sign-in`, `/sign-up`, `/consent`. The consent page verifies the signed authorization request on the server and shows who asks, as whom, and where the answer goes.

### OAuth flow

1. The agent calls `/mcp` without a token and gets `401` with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. It reads that metadata, which names `http://localhost:4321/api/auth` as authorization server, then reads the authorization server metadata.
3. It registers (DCR) or uses its CIMD URL as client id.
4. Your browser opens the sign-in page; you sign in or sign up and allow access on the consent page. PKCE (S256) and `resource=http://localhost:4000/mcp` are part of the request.
5. The agent exchanges the code for an access token for exactly this MCP server, and sends it as `Authorization: Bearer` on every `/mcp` call.

## Repo layout

```
hive-mcp-demo/
├── package.json (Bun workspaces), bun.lock, tsconfig.base.json, biome.json
├── docker-compose.yml, .env.example
├── services/{products,reviews,orders}/   # src/schema.graphql, src/index.ts, src/db.ts, Dockerfile
├── gateway/                              # gateway.config.ts, mesh.config.ts, src/oauth.ts, operations/, Dockerfile
├── web/                                  # src/auth.ts, src/pages/*, Dockerfile
└── scripts/smoke-test.ts
```

## Choices and deviations from the original plan

- **Bun instead of Node.js and pnpm.** Every container runs on `oven/bun:1.4.5-slim` (its `node` command is a link to Bun), and Bun workspaces + `bun.lock` replace pnpm. Nothing needed a Node fallback: Hive Gateway 3.0.1 and plugin-mcp 1.0.0 run fine on Bun even though their `engines` field says `node >=22.15`, Astro 7 builds and runs with the Node adapter on Bun, and Better Auth's CIMD transport (`@better-auth/cimd/node`) works on Bun.
- **SQLite driver: `bun:sqlite` everywhere** (subgraphs and Better Auth). No native modules at all.
- **graphql 16** instead of 17: Hive's federation composition still declares a `graphql@^16` peer dependency.
- **TypeScript 6**, not 7: `@astrojs/check` does not support TypeScript 7 yet.
- **No build step** for the subgraphs, gateway and scripts: Bun runs `.ts` files directly. Only the web app is built (`astro build`).
- **Own token check instead of the gateway's JWT plugin**: the JWT plugin does not send the RFC 9728 `WWW-Authenticate` challenge, and plugin-mcp answers `initialize` / `tools/list` before GraphQL execution, so the check has to run in `onRequest`. The fallback from the plan (`@mcpHeader` or a `preprocess` hook) was not needed: header propagation works for `/mcp` tool calls.
- **`/graphql` accepts the same token** (audience = the MCP URL): it is the same resource server, and GraphiQL in the browser therefore also gets a `401`.
- **Mutations are `destructiveHint: false`**: placing an order and adding a review only add data.
- Orders have no total price field (the orders subgraph does not know prices); an agent or the test adds it up from the item prices.
- `orders` and `reviews` check product ids by asking the `products` subgraph (`PRODUCTS_URL`) before they store anything, so an unknown product id is rejected. This small check is copied in both services to keep each service self-contained.

## Things verified while building

- **Client setup steps:** checked against current docs (Claude Code, Gemini CLI, VS Code, MCP Inspector, Claude connectors, ChatGPT). Cursor's docs URL redirected to another site, so its steps are best effort. Claude Code and the MCP Inspector CLI were tested for real.
- **Spec version:** plugin-mcp advertises protocol `2025-11-25`; that is what we build for. Better Auth's CIMD plugin uses its `mcp-2026-07-28` metadata profile, which only adds required fields to client metadata documents.
- **Client registration:** Claude Code used CIMD, MCP Inspector used DCR. Both are enabled.
- **Better Auth + SQLite:** `bun:sqlite` works out of the box (`new Database(path)` from `bun:sqlite`). Packages: `better-auth`, `@better-auth/mcp`, `@better-auth/cimd`, `@better-auth/oauth-provider` (all 1.7.29).
- **Token reaches subgraphs through `/mcp`:** yes, `propagateHeaders` runs for tool calls too (tested, including a spoofed `x-user-id` that is ignored).
- **Gateway image:** the stock image lacks plugin-mcp; we use our own Dockerfile.
- **Versions:** Bun 1.4.5, `@graphql-hive/gateway` 3.0.1, `@graphql-hive/plugin-mcp` 1.0.0, `astro` 7.4, `@astrojs/node` 11.1.

## Troubleshooting

- **Port already in use** (`4000` or `4321`): set `GATEWAY_PORT` / `WEB_PORT` and the matching `MCP_URL` / `WEB_URL` (see "Run it").
- **`invalid_token` / "unexpected 'aud' claim value"**: the token was issued for another MCP URL. `MCP_URL` must be exactly the URL the client uses, in both the gateway and the web app (docker compose sets both from one variable). Log out in the client and log in again.
- **Login page says the link is invalid or expired**: the signed authorization request is valid for 10 minutes. Start the login again from the agent.
- **Claude Code cannot complete the login**: it needs an interactive terminal (`/mcp` or `claude mcp login shop`). With `--no-browser` it prints the URL and asks you to paste the redirect URL.
- **CIMD clients fail to register**: the web container must reach the internet to fetch the client's metadata document.
- **Start over**: `docker compose down -v` removes all users, orders and reviews. The seeded products and reviews come back on the next start.

## Stretch: self-hosted Hive (not built)

Run the Hive console from its official community compose setup (Postgres, ClickHouse, Redpanda, Redis, S3, plus the Hive services). Then:

- publish the three subgraph schemas to the local Hive registry with the Hive CLI,
- let the gateway fetch the supergraph from the local Hive CDN,
- optionally publish an **app deployment** with the persisted operations and use `createHiveLoader` so the MCP tools come from Hive instead of local files.

This is a big stack (around 15 containers), so it would live in its own compose file (`docker-compose.hive.yml`) and be started separately. The Hive console images and compose file are in `graphql-hive/console` (`docker/docker-compose.community.yml`). Setup steps (first user, org, tokens) still need to be checked.
