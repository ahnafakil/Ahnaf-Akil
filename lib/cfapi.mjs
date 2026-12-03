// Read-only calls to the Cloudflare API for the Studio Health page.
// Env (Pages secrets): CF_API_TOKEN (custom token: Account › Cloudflare Pages › Read only),
// CF_ACCOUNT_ID, CF_PAGES_PROJECT. CF_API_BASE is only for local tests.
export function cfConfig(env = {}) {
  const token = env.CF_API_TOKEN;
  const account = env.CF_ACCOUNT_ID;
  const project = env.CF_PAGES_PROJECT;
  const base = (env.CF_API_BASE || "https://api.cloudflare.com/client/v4").replace(/\/$/, "");
  return { token, account, project, base, configured: Boolean(token && account && project) };
}

export async function cf(cfg, path) {
  const res = await fetch(`${cfg.base}/accounts/${cfg.account}/pages/projects/${encodeURIComponent(cfg.project)}${path}`, {
    headers: { authorization: `Bearer ${cfg.token}`, accept: "application/json", "user-agent": "ahnafakil-studio" },
    signal: AbortSignal.timeout(12000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    const err = new Error(`Cloudflare API ${res.status} for ${path || "/"}: ${body?.errors?.[0]?.message || ""}`.trim());
    err.status = res.status;
    throw err;
  }
  return body.result;
}

const STATE = { success: "ready", failure: "error", canceled: "canceled", active: "building", idle: "building", skipped: "skipped" };

/** Pages deployment → the shape the Studio UI already renders. */
export function mapDeployment(d) {
  const st = d.latest_stage || {};
  const meta = d.deployment_trigger?.metadata || {};
  const started = st.started_on || d.created_on;
  const ended = st.ended_on;
  return {
    id: d.id,
    state: STATE[st.status] || st.status || "unknown",
    createdAt: d.created_on,
    publishedAt: st.name === "deploy" && st.status === "success" ? ended || d.modified_on : null,
    seconds: started && ended ? Math.max(0, Math.round((Date.parse(ended) - Date.parse(d.created_on)) / 1000)) : null,
    message: meta.commit_message || "",
    branch: meta.branch || "",
    commit: meta.commit_hash ? meta.commit_hash.slice(0, 7) : "",
    context: d.environment || "",
    error: st.status === "failure" ? `Failed at the ${st.name || "build"} step` : null,
    url: d.url || null,
  };
}
