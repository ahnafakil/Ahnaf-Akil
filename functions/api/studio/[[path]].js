// Private API behind /studio/. Cloudflare Access guards the path at the edge; every request is also
// checked here (lib/access.mjs verifies the Cf-Access-Jwt-Assertion JWT and the allowed email).
// Routes (all under /api/studio/):
//   GET  me              who is signed in
//   GET  posts           blog posts + drafts (list generated at build time)
//   GET  messages        contact-form messages from D1 + read/unread
//   POST messages/read   { ids: [...], read: true|false }
//   GET  stats           page views from D1
//   GET  compose         whether publishing (GitHub) is set up
//   POST publish/image   raw base64 of ONE photo -> a GitHub blob { sha, ext, size } (no commit yet)
//   POST publish         { mode: "thought"|"post"|"photo", ... } -> ONE commit to the repo (Pages then rebuilds)
//   GET  health          Pages project + deployments (Cloudflare API), SSL expiry + uptime (D1)
import posts from "../../../lib/data/posts.json";
import { verifyAccess } from "../../../lib/access.mjs";
import { cf, cfConfig, mapDeployment } from "../../../lib/cfapi.mjs";
import { json, lastDays } from "../../../lib/util.mjs";
import { buildPublish, checkImage, ValidationError } from "../../../lib/publish.mjs";
import { commitFiles, createBlob, githubConfig } from "../../../lib/github.mjs";

const NOINDEX = { "x-robots-tag": "noindex, nofollow" };
const send = (data, status = 200) => json(data, status, NOINDEX);

export async function onRequest({ request, env, params }) {
  const auth = await verifyAccess(request, env);
  if (!auth.ok) return send({ error: auth.reason }, auth.status);

  const route = [].concat(params.path || []).join("/");
  const m = request.method;
  try {
    if (m === "GET" && route === "me") return send({ email: auth.email });
    if (m === "GET" && route === "posts") return send({ posts });
    if (m === "GET" && route === "messages") return send(await messages(env));
    if (m === "POST" && route === "messages/read") return send(await markRead(request, env));
    if (m === "GET" && route === "stats") return send(await stats(env));
    if (m === "GET" && route === "health") return send(await health(env));
    if (m === "GET" && route === "compose") return send({ configured: githubConfig(env).configured });
    if (m === "POST" && route === "publish/image") return await publishImage(request, env);
    if (m === "POST" && route === "publish") return await publish(request, env);
    return send({ error: "not found" }, 404);
  } catch (err) {
    console.error("studio error", route, err?.message);
    return send({ error: "Something went wrong talking to Cloudflare or GitHub.", detail: err?.message }, 502);
  }
}

// ---------- publish ----------
async function publish(request, env) {
  const cfg = githubConfig(env);
  if (!cfg.configured) return send({ configured: false, error: "Publishing is not set up yet." }, 503);
  if (Number(request.headers.get("content-length") || 0) > 5_800_000) return send({ error: "That is too much to send at once." }, 413);
  let body;
  try { body = await request.json(); } catch { return send({ error: "Could not read that request." }, 400); }
  let built;
  try { built = buildPublish(body); } catch (err) {
    if (err instanceof ValidationError) return send({ error: err.message }, 400);
    throw err;
  }
  const commit = await commitFiles(cfg, built.files, built.message);
  return send({ ok: true, kind: built.kind, draft: Boolean(built.draft), url: built.url, commit: commit.sha, commitUrl: commit.url, files: built.files.map((f) => f.path) });
}

// One photo per request: Workers Free allows 10 ms of CPU per request, and a single 5 MB JSON
// body with every photo measured ~8–35 ms. Each photo becomes a GitHub blob here; the final
// "publish" call only references the blob SHAs, so the post is still ONE commit / ONE Pages build.
async function publishImage(request, env) {
  const cfg = githubConfig(env);
  if (!cfg.configured) return send({ configured: false, error: "Publishing is not set up yet." }, 503);
  if (Number(request.headers.get("content-length") || 0) > 2_800_000) return send({ error: "That photo is too large." }, 413);
  let img;
  try { img = checkImage(await request.text()); } catch (err) {
    if (err instanceof ValidationError) return send({ error: err.message }, 400);
    throw err;
  }
  const sha = await createBlob(cfg, { base64: img.b64 });
  return send({ sha, ext: img.ext, size: img.size });
}

// ---------- messages ----------
async function messages(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, created_at AS date, name, email, subject, message, read FROM messages ORDER BY created_at DESC LIMIT 200`
  ).all();
  const list = results.map((r) => ({ ...r, read: Boolean(r.read) }));
  return { configured: true, messages: list, unread: list.filter((x) => !x.read).length };
}

async function markRead(request, env) {
  const { ids, read } = await request.json();
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((i) => typeof i === "string" && i.length < 64)) {
    throw new Error("bad request");
  }
  if (!ids.length) return { ok: true, count: 0 };
  const stmt = env.DB.prepare(`UPDATE messages SET read = ?1 WHERE id = ?2`);
  await env.DB.batch(ids.map((id) => stmt.bind(read === false ? 0 : 1, id)));
  return { ok: true, count: ids.length };
}

// ---------- stats ----------
async function stats(env) {
  const days = lastDays(30);
  const { results } = await env.DB.prepare(`SELECT day, path, views FROM pageviews WHERE day >= ?1`).bind(days[0]).all();
  const titles = Object.fromEntries(posts.map((p) => [p.url, p.title]));
  const perDay = Object.fromEntries(days.map((d) => [d, 0]));
  const totals = {};
  for (const r of results) {
    if (!(r.day in perDay)) continue;
    perDay[r.day] += r.views;
    totals[r.path] = (totals[r.path] || 0) + r.views;
  }
  const series = days.map((date) => ({ date, views: perDay[date] }));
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
async function health(env) {
  const cfg = cfConfig(env);
  const [up, sslRow] = await Promise.all([
    uptime(env),
    env.DB.prepare(`SELECT value FROM meta WHERE key = 'ssl'`).first(),
  ]);
  const sslMeta = sslRow ? JSON.parse(sslRow.value) : null;
  const out = { configured: cfg.configured, uptime: up };
  if (!cfg.configured) return out;

  const [project, deployments, domains] = await Promise.all([
    cf(cfg, ""),
    cf(cfg, "/deployments?per_page=10"),
    cf(cfg, "/domains").catch(() => []),
  ]);
  const custom = (domains || []).map((d) => d.name).filter(Boolean);
  const primary = custom.find((d) => !d.startsWith("www.")) || custom[0] || null;
  const canonical = project.canonical_deployment || deployments.find((d) => d.environment === "production") || null;
  const src = project.source?.config;
  out.site = {
    name: project.name,
    url: primary ? `https://${primary}` : `https://${project.subdomain}`,
    state: canonical ? mapDeployment(canonical).state : "unknown",
    customDomain: primary,
    domainAliases: [project.subdomain, ...custom.filter((d) => d !== primary)].filter(Boolean),
    forceSsl: true, // Pages serves custom domains over HTTPS only
    repo: src?.owner && src?.repo_name ? `https://github.com/${src.owner}/${src.repo_name}` : null,
    publishedAt: canonical?.latest_stage?.ended_on || canonical?.created_on || null,
    domainStatus: (domains || []).map((d) => ({ name: d.name, status: d.status })),
  };
  const domainsActive = (domains || []).length && domains.every((d) => d.status === "active");
  out.ssl = {
    state: sslMeta?.expiresAt ? "issued" : domainsActive ? "issued" : (domains || []).length ? "pending" : null,
    domains: sslMeta?.domains?.length ? sslMeta.domains : custom,
    expiresAt: sslMeta?.expiresAt || null,
    issuer: sslMeta?.issuer || null,
    checkedAt: sslMeta?.checkedAt || null,
  };
  out.deploys = deployments.map(mapDeployment);
  return out;
}

async function uptime(env) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { results } = await env.DB.prepare(`SELECT t, ok, status, ms FROM uptime WHERE t >= ?1 ORDER BY t`).bind(since).all();
  const all = results.map((r) => ({ t: r.t, ok: Boolean(r.ok), status: r.status, ms: r.ms }));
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
    failures: all.length - up.length,
  };
}
