// End-to-end smoke test against the running stack (`docker compose up`).
//
// It does what an MCP client does: find the authorization server through the
// gateway's metadata, register a client, log a user in with the OAuth
// authorization code flow + PKCE (sign-up and consent included), and call MCP
// tools with the access token. It does this for two users and checks that they
// cannot see each other's orders.
//
// Run: bun run smoke   (GATEWAY_URL and WEB_URL override the default URLs)

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

const gatewayUrl = process.env.GATEWAY_URL ?? "http://localhost:4000";
const webUrl = process.env.WEB_URL ?? "http://localhost:4321";
const mcpUrl = `${gatewayUrl}/mcp`;
const redirectUri = "http://localhost:9999/callback";
const password = "correct-horse-battery";

// The test reads many JSON responses; typing each one would hide the flow.
// biome-ignore lint/suspicious/noExplicitAny: loose JSON on purpose in a test script
type Json = Record<string, any>;

let passedChecks = 0;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`FAIL  ${message}`);
  }
  passedChecks++;
  console.log(`  ok  ${message}`);
}

function checkEqual(actual: unknown, expected: unknown, message: string) {
  try {
    assert.deepStrictEqual(actual, expected);
  } catch {
    throw new Error(`FAIL  ${message}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
  passedChecks++;
  console.log(`  ok  ${message}`);
}

function base64Url(bytes: Buffer) {
  return bytes.toString("base64url");
}

/** Stores cookies from responses and sends them back, like a browser. */
class CookieJar {
  private cookies = new Map<string, string>();

  store(response: Response) {
    for (const cookie of response.headers.getSetCookie()) {
      const [nameAndValue] = cookie.split(";");
      const separator = nameAndValue.indexOf("=");
      this.cookies.set(nameAndValue.slice(0, separator), nameAndValue.slice(separator + 1));
    }
  }

  header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

// ---------------------------------------------------------------------------
// Step 1: discovery, the way the MCP authorization spec describes it.
// ---------------------------------------------------------------------------

async function discover() {
  console.log("\nDiscovery");

  const unauthenticated = await fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  check(unauthenticated.status === 401, "POST /mcp without a token returns 401");
  const challenge = unauthenticated.headers.get("www-authenticate") ?? "";
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  check(challenge.startsWith("Bearer ") && metadataUrl, `WWW-Authenticate has resource_metadata (${metadataUrl})`);

  const graphqlWithoutToken = await fetch(`${gatewayUrl}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: "{ products { id } }" }),
  });
  check(graphqlWithoutToken.status === 401, "POST /graphql without a token returns 401");

  const badToken = await fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer not-a-real-token" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  check(badToken.status === 401, "POST /mcp with an invalid token returns 401");
  check(
    badToken.headers.get("www-authenticate")?.includes('error="invalid_token"'),
    'invalid token gets error="invalid_token"',
  );

  const resourceMetadata: Json = await (await fetch(metadataUrl)).json();
  check(resourceMetadata.resource === mcpUrl, `protected resource metadata names the resource ${mcpUrl}`);
  const issuer: string = resourceMetadata.authorization_servers?.[0];
  check(issuer, `protected resource metadata names the authorization server ${issuer}`);

  const rootMetadata = await fetch(`${gatewayUrl}/.well-known/oauth-protected-resource`);
  check(rootMetadata.ok, "protected resource metadata is also served at the root well-known URL");

  // RFC 8414 with path insertion: http://host/api/auth -> http://host/.well-known/oauth-authorization-server/api/auth
  const issuerUrl = new URL(issuer);
  const authServerMetadataUrl = `${issuerUrl.origin}/.well-known/oauth-authorization-server${issuerUrl.pathname}`;
  const authServer: Json = await (await fetch(authServerMetadataUrl)).json();
  check(authServer.issuer === issuer, "authorization server metadata has the same issuer");
  check(authServer.code_challenge_methods_supported?.includes("S256"), "authorization server supports PKCE S256");
  check(authServer.registration_endpoint, "authorization server supports Dynamic Client Registration");
  check(
    authServer.client_id_metadata_document_supported === true,
    "authorization server supports Client ID Metadata Documents",
  );

  return authServer;
}

// ---------------------------------------------------------------------------
// Step 2: register a client (Dynamic Client Registration).
// ---------------------------------------------------------------------------

async function registerClient(authServer: Json) {
  console.log("\nClient registration");
  const response = await fetch(authServer.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Smoke test",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const client: Json = await response.json();
  check(response.ok && client.client_id, `registered client ${client.client_id}`);
  return client.client_id as string;
}

// ---------------------------------------------------------------------------
// Step 3: log a user in with authorization code + PKCE, like a browser would.
// ---------------------------------------------------------------------------

async function postJson(url: string, body: Json, cookies: CookieJar) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin: webUrl, cookie: cookies.header() },
    body: JSON.stringify(body),
  });
  cookies.store(response);
  const data: Json = await response.json();
  if (!response.ok) {
    throw new Error(`POST ${url} failed with ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function logIn(authServer: Json, clientId: string, name: string, email: string) {
  console.log(`\nOAuth login as ${email}`);
  const cookies = new CookieJar();
  const codeVerifier = base64Url(randomBytes(32));
  const codeChallenge = base64Url(createHash("sha256").update(codeVerifier).digest());
  const state = base64Url(randomBytes(16));

  const authorizeUrl = new URL(authServer.authorization_endpoint);
  authorizeUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "openid profile email offline_access",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    resource: mcpUrl,
  }).toString();

  // Walk through the pages like a browser would, until we land back at the client.
  // Each step is either a redirect to follow, or a page we answer (sign-up, consent).
  let target = authorizeUrl;
  for (let step = 0; step < 10 && !target.href.startsWith(redirectUri); step++) {
    // The signed authorization request travels in the query string of these pages.
    const oauthQuery = target.search.slice(1);

    if (target.pathname === "/sign-in") {
      check(true, "authorize sends the browser to the sign-in page");
      const result = await postJson(
        `${webUrl}/api/auth/sign-up/email`,
        { name, email, password, oauth_query: oauthQuery },
        cookies,
      );
      check(result.redirect && result.url, "sign-up continues the authorization request");
      target = new URL(result.url, webUrl);
      continue;
    }

    if (target.pathname === "/consent") {
      const consentPage = await fetch(target, { headers: { cookie: cookies.header() } });
      check(consentPage.ok, "consent page renders for the signed-in user");
      const result = await postJson(
        `${webUrl}/api/auth/oauth2/consent`,
        { accept: true, oauth_query: oauthQuery },
        cookies,
      );
      check(result.redirect && result.url, "consent accepted");
      target = new URL(result.url, webUrl);
      continue;
    }

    const response = await fetch(target, { redirect: "manual", headers: { cookie: cookies.header() } });
    cookies.store(response);
    let location = response.headers.get("location");
    // Better Auth answers fetch() calls (not page navigations) with JSON { url } instead of a 302.
    if (!location && response.ok) {
      const body: Json = await response.json().catch(() => ({}));
      location = body.url;
    }
    if (!location) {
      throw new Error(`Expected a redirect from ${target}, got ${response.status}`);
    }
    target = new URL(location, target);
  }

  const callbackUrl = target;
  check(callbackUrl.href.startsWith(redirectUri), "redirected back to the client");
  check(callbackUrl.searchParams.get("state") === state, "state matches");
  check(callbackUrl.searchParams.get("iss") === authServer.issuer, "iss matches the issuer (RFC 9207)");
  const code = callbackUrl.searchParams.get("code");
  check(code, "received an authorization code");

  const tokenResponse = await fetch(authServer.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
      client_id: clientId,
      resource: mcpUrl,
    }),
  });
  const tokens: Json = await tokenResponse.json();
  check(tokenResponse.ok && tokens.access_token, "exchanged the code for an access token");

  const claims = JSON.parse(Buffer.from(tokens.access_token.split(".")[1], "base64url").toString());
  check(claims.aud === mcpUrl || claims.aud?.includes?.(mcpUrl), "access token audience is the MCP URL");
  return { accessToken: tokens.access_token as string, userId: claims.sub as string };
}

// ---------------------------------------------------------------------------
// Step 4: use the MCP server with the access token.
// ---------------------------------------------------------------------------

let nextRequestId = 1;

async function mcp(accessToken: string, method: string, params?: Json, extraHeaders: Record<string, string> = {}) {
  const response = await fetch(mcpUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${accessToken}`,
      ...extraHeaders,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextRequestId++, method, params }),
  });
  const body: Json = await response.json();
  if (!response.ok || body.error) {
    throw new Error(`MCP ${method} failed with ${response.status}: ${JSON.stringify(body)}`);
  }
  return body.result;
}

async function callTool(accessToken: string, name: string, args: Json, extraHeaders?: Record<string, string>) {
  const result = await mcp(accessToken, "tools/call", { name, arguments: args }, extraHeaders);
  if (result.isError) {
    throw new Error(`tools/call ${name} returned an error: ${JSON.stringify(result.content)}`);
  }
  return result.structuredContent;
}

/** Calls a tool that should fail, and returns the error text. */
async function callToolExpectingError(accessToken: string, name: string, args: Json) {
  const response = await fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextRequestId++,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const body: Json = await response.json();
  // The plugin reports a failed tool as a result with isError, or as a JSON-RPC error.
  if (body.error) {
    return JSON.stringify(body.error);
  }
  if (body.result?.isError) {
    return JSON.stringify(body.result.content);
  }
  return null;
}

// ---------------------------------------------------------------------------

async function main() {
  const authServer = await discover();
  const clientId = await registerClient(authServer);

  const runId = Date.now();
  const alice = await logIn(authServer, clientId, "Alice", `alice-${runId}@example.com`);

  console.log("\nMCP server basics (as Alice)");
  const initialize = await mcp(alice.accessToken, "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "1.0.0" },
  });
  checkEqual(initialize.serverInfo?.name, "shop", "initialize returns the server name");
  check(initialize.instructions?.includes("list_products"), "initialize returns server instructions");

  const { tools } = await mcp(alice.accessToken, "tools/list");
  const toolNames = tools.map((tool: Json) => tool.name).sort();
  checkEqual(
    toolNames,
    ["add_review", "get_product", "list_my_orders", "list_products", "place_order"],
    "tools/list returns exactly the five shop tools",
  );
  const toolByName = (name: string) => tools.find((tool: Json) => tool.name === name);
  for (const name of ["list_products", "get_product", "list_my_orders"]) {
    checkEqual(toolByName(name).annotations?.readOnlyHint, true, `${name} is annotated read-only`);
  }
  checkEqual(toolByName("place_order").annotations?.readOnlyHint, false, "place_order is not read-only");
  checkEqual(toolByName("place_order").inputSchema.required, ["items"], "place_order requires items");
  check(!JSON.stringify(tools).toLowerCase().includes("userid"), "no tool takes a user id as input");

  const { resources } = await mcp(alice.accessToken, "resources/list");
  check(
    resources.some((resource: Json) => resource.uri === "docs://shop-guide"),
    "resources/list has docs://shop-guide",
  );
  const guide = await mcp(alice.accessToken, "resources/read", { uri: "docs://shop-guide" });
  checkEqual(guide.contents[0].mimeType, "text/markdown", "shop guide is markdown");
  check(guide.contents[0].text.startsWith("# Shop guide"), "resources/read returns the shop guide");

  console.log("\nlist_products and get_product");
  // The products are generated by faker with a fixed seed. Instead of hardcoding
  // faker's names and prices here, the checks below use the values from list_products.
  const { products } = await callTool(alice.accessToken, "list_products", {});
  checkEqual(
    products.map((product: Json) => product.id),
    ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10", "p11", "p12"],
    "list_products returns the 12 seeded products p1..p12",
  );
  const productsAreComplete = products.every(
    (product: Json) => product.name && product.description && product.category && product.price > 0,
  );
  check(productsAreComplete, "every product has a name, description, category and a positive price");
  const pricesHaveCents = products.every((product: Json) => Number(product.price.toFixed(2)) === product.price);
  check(pricesHaveCents, "every price is in euros with at most 2 decimals");
  const uniqueNames = new Set(products.map((product: Json) => product.name));
  checkEqual(uniqueNames.size, products.length, "every product has a unique name");
  const firstProduct = products[0];
  const thirdProduct = products[2];
  const fourthProduct = products[3];
  const lastProduct = products[products.length - 1];

  const product4 = (await callTool(alice.accessToken, "get_product", { id: "p4" })).product;
  checkEqual(
    {
      id: product4.id,
      name: product4.name,
      description: product4.description,
      price: product4.price,
      category: product4.category,
    },
    fourthProduct,
    "get_product p4 returns the same values as list_products",
  );
  check(
    product4.reviews.length > 0,
    `get_product p4 includes seeded reviews from the reviews subgraph (${product4.reviews.length})`,
  );

  const missingProduct = (await callTool(alice.accessToken, "get_product", { id: "does-not-exist" })).product;
  checkEqual(missingProduct, null, "get_product with an unknown id returns null");

  console.log("\nadd_review");
  const comment = `Works great (smoke test ${runId})`;
  const { addReview } = await callTool(alice.accessToken, "add_review", { productId: "p4", rating: 4, comment });
  checkEqual(
    [addReview.rating, addReview.comment, addReview.product],
    [4, comment, { id: "p4", name: fourthProduct.name }],
    "add_review returns the review with the product name",
  );
  const reviewedProduct4 = (await callTool(alice.accessToken, "get_product", { id: "p4" })).product;
  const newReviewIndex = reviewedProduct4.reviews.findIndex((review: Json) => review.comment === comment);
  check(newReviewIndex !== -1, "get_product shows the new review among the reviews");
  checkEqual(newReviewIndex, 0, "the new review is listed first (newest first)");
  checkEqual(reviewedProduct4.reviews.length, product4.reviews.length + 1, "get_product has exactly one more review");
  check(
    reviewedProduct4.averageRating >= 1 && reviewedProduct4.averageRating <= 5,
    `averageRating is between 1 and 5 (${reviewedProduct4.averageRating})`,
  );

  console.log("\nplace_order and list_my_orders");
  const { placeOrder } = await callTool(alice.accessToken, "place_order", {
    items: [
      { productId: "p1", quantity: 2 },
      { productId: "p3", quantity: 1 },
    ],
  });
  checkEqual(
    placeOrder.items,
    [
      { quantity: 2, product: { id: "p1", name: firstProduct.name, price: firstProduct.price } },
      { quantity: 1, product: { id: "p3", name: thirdProduct.name, price: thirdProduct.price } },
    ],
    "place_order returns the items with names and prices from the products subgraph",
  );
  // Orders have no total field; we add it up from the returned prices
  // and compare it with the total from the list_products prices.
  const totalCents = placeOrder.items.reduce(
    (sum: number, item: Json) => sum + Math.round(item.product.price * 100) * item.quantity,
    0,
  );
  const expectedTotalCents = Math.round(firstProduct.price * 100) * 2 + Math.round(thirdProduct.price * 100);
  checkEqual(totalCents, expectedTotalCents, `the order adds up to ${(expectedTotalCents / 100).toFixed(2)} euro`);

  const aliceOrders = (await callTool(alice.accessToken, "list_my_orders", {})).myOrders;
  checkEqual(aliceOrders, [placeOrder], "list_my_orders returns exactly Alice's new order");

  console.log("\nBad input is rejected");
  const missingItems = await callToolExpectingError(alice.accessToken, "place_order", {});
  check(missingItems?.includes("items"), "place_order without items fails");
  const unknownProduct = await callToolExpectingError(alice.accessToken, "place_order", {
    items: [{ productId: "nope", quantity: 1 }],
  });
  check(unknownProduct?.includes("Unknown product id"), "place_order with an unknown product id fails");
  const zeroQuantity = await callToolExpectingError(alice.accessToken, "place_order", {
    items: [{ productId: "p1", quantity: 0 }],
  });
  check(zeroQuantity?.includes("at least 1"), "place_order with quantity 0 fails");
  const badRating = await callToolExpectingError(alice.accessToken, "add_review", {
    productId: "p1",
    rating: 6,
    comment: "Too good",
  });
  check(badRating?.includes("between 1 and 5"), "add_review with rating 6 fails");
  const reviewUnknownProduct = await callToolExpectingError(alice.accessToken, "add_review", {
    productId: "nope",
    rating: 3,
    comment: "Hmm",
  });
  check(reviewUnknownProduct?.includes("Unknown product id"), "add_review for an unknown product fails");
  const missingId = await callToolExpectingError(alice.accessToken, "get_product", {});
  check(missingId?.includes("id"), "get_product without an id fails");
  const ordersAfterErrors = (await callTool(alice.accessToken, "list_my_orders", {})).myOrders;
  checkEqual(ordersAfterErrors.length, 1, "failed orders were not stored");

  const bob = await logIn(authServer, clientId, "Bob", `bob-${runId}@example.com`);
  console.log("\nA second user (Bob)");
  check(bob.userId !== alice.userId, "Bob has a different user id");

  const bobOrders = (await callTool(bob.accessToken, "list_my_orders", {})).myOrders;
  checkEqual(bobOrders, [], "Bob does not see Alice's orders");

  // A client cannot pick another user by sending the header the gateway uses internally.
  const spoofedOrders = (await callTool(bob.accessToken, "list_my_orders", {}, { "x-user-id": alice.userId })).myOrders;
  checkEqual(spoofedOrders, [], "a client-supplied x-user-id header is ignored");

  const bobOrder = (
    await callTool(bob.accessToken, "place_order", { items: [{ productId: lastProduct.id, quantity: 1 }] })
  ).placeOrder;
  const bobOrdersAfter = (await callTool(bob.accessToken, "list_my_orders", {})).myOrders;
  checkEqual(bobOrdersAfter, [bobOrder], "Bob sees only his own order");
  const aliceOrdersAfter = (await callTool(alice.accessToken, "list_my_orders", {})).myOrders;
  checkEqual(aliceOrdersAfter, [placeOrder], "Alice still sees only her own order");

  console.log(`\nPASSED: all ${passedChecks} checks.`);
}

main().catch((error) => {
  console.error(`\n${error instanceof Error ? error.message : error}`);
  console.error(`\nFAILED after ${passedChecks} passed checks.`);
  process.exit(1);
});
