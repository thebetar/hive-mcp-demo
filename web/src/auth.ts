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

export const mcpUrl = process.env.MCP_URL ?? "http://localhost:4000/mcp";

const authOptions = {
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
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ],
};

const { runMigrations } = await getMigrations(authOptions);
await runMigrations();

export const auth = betterAuth(authOptions);
