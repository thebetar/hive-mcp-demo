import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";

// Runs in the browser. The oauthProviderClient plugin sends the signed OAuth
// request (from the page URL) along with sign-in, sign-up and consent, so Better
// Auth can continue the agent's login flow afterwards.
export const authClient = createAuthClient({
  plugins: [oauthProviderClient()],
});
