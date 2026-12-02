// Private API behind /studio/. Every route requires a signed-in Netlify Identity user.
// Routes (all under /api/studio/):
//   GET  posts     blog posts + drafts (from the last build)
//   GET  messages  contact-form submissions (Netlify Forms API) + read/unread state
//   POST messages/read   { ids: [...], read: true|false }
//   GET  stats     page views from the Blobs counter
//   GET  compose   whether publishing (GitHub) is set up
//   POST publish   { mode: "thought"|"post"|"photo", ... } -> one commit to the repo (Netlify then rebuilds)
//   GET  health    site, deploys, SSL (Netlify API) + uptime history (Blobs)
import { getStore } from "@netlify/blobs";
import posts from "../data/posts.json" with { type: "json" };
import { requireUser } from "../lib/auth.mjs";
import { apiConfig, nf } from "../lib/netlify-api.mjs";
import { json, lastDays, updateJSON } from "../lib/util.mjs";
import { buildPublish, ValidationError } from "../lib/publish.mjs";
import { commitFiles, githubConfig } from "../lib/github.mjs";

const CONTACT_FORM = "contact";

export default async (req, context) => {
  const user = await requireUser(req, context);
  if (!user) return json({ error: "unauthorized" }, 401);

  const route = new URL(req.url).pathname.replace(/^\/api\/studio\/?/, "").replace(/\/$/, "");
  try {
    if (req.method === "GET" && route === "posts") return json({ posts });
    if (req.method === "GET" && route === "messages") return json(await messages(context));
    if (req.method === "POST" && route === "messages/read") return json(await markRead(req));
    if (req.method === "GET" && route === "stats") return json(await stats());
    if (req.method === "GET" && route === "health") return json(await health(context));
    if (req.method === "GET" && route === "compose") return json({ configured: githubConfig().configured });
    if (req.method === "POST" && route === "publish") return await publish(req);
    return json({ error: "not found" }, 404);
  } catch (err) {
    console.error("studio error", route, err?.message);
    return json({ error: "Something went wrong talking to Netlify or GitHub.", detail: err?.message }, 502);
  }
};

export const config = { path: "/api/studio/*" };

// ---------- publish ----------
async function publish(req) {
  const cfg = githubConfig();
  if (!cfg.configured) return json({ configured: false, error: "Publishing is not set up yet." }, 503);
  if (Number(req.headers.get("content-length") || 0) > 5_800_000) return json({ error: "That is too much to send at once." }, 413);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Could not read that request." }, 400); }
  let built;
  try { built = buildPublish(body); } catch (err) {
    if (err instanceof ValidationError) return json({ error: err.message }, 400);
    throw err;
  }
  const commit = await commitFiles(cfg, built.files, built.message);
  return json({ ok: true, kind: built.kind, draft: Boolean(built.draft), url: built.url, commitUrl: commit.url, files: built.files.map((f) => f.path) });
}

// ---------- messages ----------
async function readIds() {
  const state = getStore({ name: "studio-state", consistency: "strong" });
  return new Set((await state.get("read-ids", { type: "json" })) || []);
}

async function messages(context) {
  const cfg = apiConfig(context);
  if (!cfg.configured) return { configured: false, messages: [], unread: 0 };
  const forms = await nf(`/sites/${cfg.siteId}/forms`, cfg);
  const form = forms.find((f) => f.name === CONTACT_FORM);
  if (!form) return { configured: true, formFound: false, messages: [], unread: 0 };
  const subs = await nf(`/forms/${form.id}/submissions?per_page=100`, cfg);
  const read = await readIds();
  const list = subs.map((s) => ({
    id: s.id,
    date: s.created_at,
    name: s.data?.name || s.name || "",
    email: s.data?.email || s.email || "",
    subject: s.data?.subject || "",
    message: s.data?.message || s.body || "",
    read: read.has(s.id),
  })); // IP address and user agent from the API are deliberately not passed on
  return { configured: true, formFound: true, messages: list, unread: list.filter((m) => !m.read).length };
}

async function markRead(req) {
  const { ids, read } = await req.json();
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((i) => typeof i === "string" && i.length < 64)) {
    throw new Error("bad request");
  }
  const state = getStore({ name: "studio-state", consistency: "strong" });
  const next = await updateJSON(state, "read-ids", [], (cur) => {
    const set = new Set(cur);
    ids.forEach((id) => (read === false ? set.delete(id) : set.add(id)));
    return [...set].slice(-2000);
  });
  return { ok: true, count: next.length };
}

// ---------- stats ----------
async function stats() {
  const days = lastDays(30);
  const store = getStore({ name: "pageviews", consistency: "strong" });
  const perDay = await Promise.all(days.map((d) => store.get(d, { type: "json" }).then((v) => v || {})));
  const titles = Object.fromEntries(posts.map((p) => [p.url, p.title]));
  const totals = {};
  const series = days.map((date, i) => {
    let views = 0;
    for (const [path, n] of Object.entries(perDay[i])) {
      views += n;
      totals[path] = (totals[path] || 0) + n;
    }
    return { date, views };
  });
  const pages = Object.entries(totals)
    .map(([path, views]) => ({ path, views, title: titles[path] || null }))
    .sort((a, b) => b.views - a.views);
  const isPost = (p) => /^\/blog\/(?!tags\/)[^/]+\/$/.test(p.path);
  return {
    series,
    total30: series.reduce((a, d) => a + d.views, 0),
    total7: series.slice(-7).reduce((a, d) => a + d.views, 0),
    today: series[series.length - 1].views,
    topPosts: pages.filter(isPost).slice(0, 8),
    topPages: pages.slice(0, 8),
  };
}

// ---------- health ----------
async function health(context) {
  const cfg = apiConfig(context);
  const out = { configured: cfg.configured, uptime: await uptime() };
  if (!cfg.configured) return out;

  const [site, deploys, ssl] = await Promise.all([
    nf(`/sites/${cfg.siteId}`, cfg),
    nf(`/sites/${cfg.siteId}/deploys?per_page=10`, cfg),
    nf(`/sites/${cfg.siteId}/ssl`, cfg).catch(() => null),
  ]);
  out.site = {
    name: site.name,
    url: site.ssl_url || site.url,
    state: site.state,
    customDomain: site.custom_domain || null,
    domainAliases: site.domain_aliases || [],
    forceSsl: Boolean(site.force_ssl),
    repo: site.build_settings?.repo_url || null,
    publishedAt: site.published_deploy?.published_at || null,
  };
  out.ssl = ssl ? { state: ssl.state || null, domains: ssl.domains || [], expiresAt: ssl.expires_at || null } : null;
  out.deploys = deploys.map((d) => ({
    id: d.id,
    state: d.state,
    createdAt: d.created_at,
    publishedAt: d.published_at,
    seconds: d.deploy_time || null,
    message: d.title || d.commit_message || "",
    branch: d.branch || "",
    commit: d.commit_ref ? d.commit_ref.slice(0, 7) : "",
    context: d.context,
    error: d.error_message || null,
    url: d.deploy_ssl_url || null,
  }));
  return out;
}

async function uptime() {
  const days = lastDays(30);
  const store = getStore({ name: "uptime", consistency: "strong" });
  const perDay = await Promise.all(days.map((d) => store.get(d, { type: "json" }).then((v) => v || [])));
  const all = perDay.flat();
  const pct = (list) => (list.length ? Math.round((list.filter((c) => c.ok).length / list.length) * 10000) / 100 : null);
  const cutoff7 = Date.now() - 7 * 86400000;
  const up = all.filter((c) => c.ok);
  return {
    checks: all.length,
    pct30: pct(all),
    pct7: pct(all.filter((c) => Date.parse(c.t) >= cutoff7)),
    avgMs: up.length ? Math.round(up.reduce((a, c) => a + c.ms, 0) / up.length) : null,
    last: all[all.length - 1] || null,
    recent: all.slice(-96),
    failures: all.filter((c) => !c.ok).length,
  };
}
