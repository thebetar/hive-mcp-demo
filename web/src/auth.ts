import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { jwt } from "better-auth/plugins";

const databasePath = process.env.AUTH_DATABASE_PATH ?? "./data/auth.db";
mkdirSync(dirname(databasePath), { recursive: true });

// The MCP endpoint of the gateway. Access tokens are issued for (audience) exactly this URL.
export const mcpUrl = process.env.MCP_URL ?? "http://localhost:4000/mcp";

const authOptions = {
  // The public URL of this web app. The OAuth issuer is this URL + /api/auth.
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:4321",
  secret: process.env.BETTER_AUTH_SECRET,
  database: new Database(databasePath),
  emailAndPassword: { enabled: true },
  // The JWT plugin's /token route hands out session JWTs signed with the same key as
  // access tokens. MCP clients get their tokens from /oauth2/token instead.
  disabledPaths: ["/token"],
  plugins: [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/sign-in",
      consentPage: "/consent",
      signup: { page: "/sign-up" },
      resource: mcpUrl,
      // Dynamic Client Registration: Cursor, Gemini CLI and MCP Inspector (by default)
      // register themselves this way. Fine for a local demo, see the README.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // Lets CLI clients register http://localhost callback URLs.
      clientRegistrationDefaultApplicationType: "infer",
    }),
    // Client ID Metadata Documents: the client_id is an HTTPS URL to a JSON document
    // the client hosts (Claude Code, Claude web, ChatGPT can use this).
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ],
};

// Create or update the tables on startup, so `docker compose up` needs no extra step.
const { runMigrations } = await getMigrations(authOptions);
await runMigrations();

export const auth = betterAuth(authOptions);
