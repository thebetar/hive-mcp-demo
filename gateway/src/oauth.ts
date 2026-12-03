import type { GatewayPlugin } from "@graphql-hive/gateway";
import { createRemoteJWKSet, jwtVerify } from "jose";

type OAuthOptions = {
  /** Public URL of the MCP endpoint, e.g. http://localhost:4000/mcp. Tokens must have this as audience. */
  mcpUrl: string;
  /** Issuer of the authorization server (the web app), as the browser and the token see it. */
  issuer: string;
  /** Where the gateway fetches the signing keys. Can be an internal Docker URL. */
  jwksUrl: string;
  /** Paths that need a valid access token. */
  protectedPaths: string[];
};

// User ids of requests whose token we verified. `propagateHeaders` in
// gateway.config.ts reads this to send the user id (never the token) to the subgraphs.
const verifiedUserIds = new WeakMap<Request, string>();

export function getVerifiedUserId(request: Request) {
  return verifiedUserIds.get(request);
}

/**
 * Makes the gateway an OAuth resource server, as the MCP authorization spec asks:
 * - serves the protected resource metadata (RFC 9728) that names the authorization server,
 * - answers requests without a valid token with 401 and a WWW-Authenticate header,
 * - verifies the access token (signature, issuer, audience, expiry, token type).
 */
export function useOAuthResourceServer(options: OAuthOptions): GatewayPlugin {
  const signingKeys = createRemoteJWKSet(new URL(options.jwksUrl));
  const mcpUrl = new URL(options.mcpUrl);
  const metadataPath = `/.well-known/oauth-protected-resource${mcpUrl.pathname}`;
  const metadataUrl = new URL(metadataPath, mcpUrl).href;

  const metadata = {
    resource: mcpUrl.href,
    authorization_servers: [options.issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: ["openid", "profile", "email", "offline_access"],
    resource_name: "Shop MCP server",
  };

  function unauthorized(error?: string, description?: string) {
    let challenge = `Bearer resource_metadata="${metadataUrl}"`;
    if (error) {
      challenge += `, error="${error}", error_description="${description}"`;
    }
    return Response.json(
      { error: error ?? "unauthorized", error_description: description ?? "Missing access token" },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": challenge,
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Expose-Headers": "WWW-Authenticate",
        },
      },
    );
  }

  return {
    async onRequest({ request, url, endResponse }) {
      // RFC 9728 metadata: at the path of the MCP endpoint and at the root, so
      // clients find it with or without the WWW-Authenticate header.
      if (url.pathname === metadataPath || url.pathname === "/.well-known/oauth-protected-resource") {
        endResponse(Response.json(metadata, { headers: { "Access-Control-Allow-Origin": "*" } }));
        return;
      }

      if (!options.protectedPaths.includes(url.pathname)) {
        return;
      }
      // Let CORS preflight requests through, they never carry a token.
      if (request.method === "OPTIONS") {
        return;
      }

      const authorization = request.headers.get("authorization") ?? "";
      if (!authorization.startsWith("Bearer ")) {
        endResponse(unauthorized());
        return;
      }

      const token = authorization.slice("Bearer ".length);
      try {
        const { payload } = await jwtVerify(token, signingKeys, {
          issuer: options.issuer,
          audience: mcpUrl.href,
          // Only OAuth access tokens (RFC 9068), not other JWTs signed with the same key.
          typ: "at+jwt",
          requiredClaims: ["sub", "azp"],
        });
        verifiedUserIds.set(request, payload.sub as string);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "invalid token";
        endResponse(unauthorized("invalid_token", reason.replaceAll('"', "'")));
      }
    },
  };
}
