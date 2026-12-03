// GET /api/callback: GitHub sends the user back here. Exchange the code for a token and hand it to
// Decap in the opener window using Decap's postMessage handshake ("authorizing:github" →
// "authorization:github:success:{token}"), only to this site's own origin.
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = url.origin;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = /(?:^|;\s*)decap_oauth_state=([a-f0-9]{32})/.exec(request.headers.get("cookie") || "")?.[1];
  const clear = "decap_oauth_state=; Path=/api/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax";

  if (!code || !state || !cookie || state !== cookie) return reply(origin, "error", { error: "Login expired or was tampered with. Please try again." }, clear, 400);
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) return reply(origin, "error", { error: "GitHub login is not set up yet." }, clear, 503);

  const base = (env.GITHUB_OAUTH_BASE || "https://github.com").replace(/\/$/, "");
  let data = {};
  try {
    const res = await fetch(`${base}/login/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "ahnafakil-cms" },
      body: JSON.stringify({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code, redirect_uri: `${origin}/api/callback` }),
    });
    data = await res.json();
  } catch (err) {
    return reply(origin, "error", { error: `Could not reach GitHub: ${err.message}` }, clear, 502);
  }
  if (!data.access_token) return reply(origin, "error", { error: data.error_description || data.error || "GitHub did not return a token." }, clear, 400);
  return reply(origin, "success", { token: data.access_token, provider: "github" }, clear, 200);
}

function reply(origin, status, content, cookie, code) {
  const msg = JSON.stringify(`authorization:github:${status}:${JSON.stringify(content)}`).replace(/</g, "\\u003c");
  const o = JSON.stringify(origin).replace(/</g, "\\u003c");
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Signing in…</title>
<body style="font:16px system-ui,sans-serif;padding:2rem">${status === "success" ? "Signed in. You can close this window." : "Sign-in failed. You can close this window and try again."}
<script>
(function () {
  var origin = ${o}, msg = ${msg};
  if (!window.opener) return;
  function receive(e) {
    if (e.origin !== origin) return;
    window.removeEventListener("message", receive);
    window.opener.postMessage(msg, origin);
    setTimeout(function () { window.close(); }, 200);
  }
  window.addEventListener("message", receive);
  window.opener.postMessage("authorizing:github", origin);
})();
</script></body></html>`;
  return new Response(html, { status: code, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "set-cookie": cookie, "x-robots-tag": "noindex" } });
}
