import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import type { APIRoute } from "astro";
import { auth } from "../../../../auth.ts";

// RFC 8414 metadata. The issuer is http://localhost:4321/api/auth, so clients look
// for it at /.well-known/oauth-authorization-server/api/auth (outside /api/auth).
export const GET: APIRoute = ({ request }) =>
  oauthProviderAuthServerMetadata(auth, { headers: { "Access-Control-Allow-Origin": "*" } })(request);
