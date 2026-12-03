// GET /api/auth: starts the GitHub login for Decap CMS (/admin/, backend "github").
// Decap opens this in a popup; we redirect to GitHub with a one-time `state` kept in a short-lived cookie.
// Env: GITHUB_OAUTH_CLIENT_ID (+ GITHUB_OAUTH_CLIENT_SECRET in /api/callback).
// GITHUB_OAUTH_BASE is only for local tests.
export async function onRequestGet({ request, env }) {
  const clientId = env.GITHUB_OAUTH_CLIENT_ID;
  if (!clientId) return new Response("GitHub login is not set up yet (GITHUB_OAUTH_CLIENT_ID).", { status: 503 });
  const url = new URL(request.url);
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const base = (env.GITHUB_OAUTH_BASE || "https://github.com").replace(/\/$/, "");
  const scope = env.GITHUB_OAUTH_SCOPE || "repo,user"; // Decap's default; "public_repo,user" is enough for a public repo
  const to = new URL(`${base}/login/oauth/authorize`);
  to.searchParams.set("client_id", clientId);
  to.searchParams.set("redirect_uri", `${url.origin}/api/callback`);
  to.searchParams.set("scope", scope);
  to.searchParams.set("state", state);
  return new Response(null, {
    status: 302,
    headers: {
      location: to.toString(),
      "set-cookie": `decap_oauth_state=${state}; Path=/api/callback; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
      "cache-control": "no-store",
    },
  });
}
