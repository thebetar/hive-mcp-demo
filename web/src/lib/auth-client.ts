import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";

// oauthProviderClient sends the signed OAuth request (from the page URL) along with
// sign-in, sign-up and consent, so Better Auth can continue the agent's login flow.
export const authClient = createAuthClient({
  plugins: [oauthProviderClient()],
});
