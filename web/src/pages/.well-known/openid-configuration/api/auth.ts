import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import type { APIRoute } from "astro";
import { auth } from "../../../../auth.ts";

// OpenID Connect discovery with path insertion. MCP clients try this second.
export const GET: APIRoute = ({ request }) =>
  oauthProviderOpenIdConfigMetadata(auth, { headers: { "Access-Control-Allow-Origin": "*" } })(request);
