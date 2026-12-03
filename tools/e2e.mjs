// End-to-end test of the Cloudflare port, fully offline:
//   mock services (:9100) + jobs Worker (wrangler dev :8789) + Pages (wrangler pages dev :8788), fresh local D1.
// Run after `npm run build`:  node tools/e2e.mjs      Logs: /tmp/ahnafakil-e2e/*.log
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import assert from "node:assert/strict";

const ROOT = new URL("..", import.meta.url).pathname;
const STATE = `${ROOT}.wrangler/e2e-state`;
const LOGS = "/tmp/ahnafakil-e2e";
const GIT_OUT = `${LOGS}/git-out`;
const PAGES = "http://localhost:8788";
const JOBS = "http://localhost:8789";
const MOCK = "http://localhost:9100";
const WR = `${ROOT}node_modules/.bin/wrangler`;
fs.rmSync(STATE, { recursive: true, force: true });
fs.rmSync(LOGS, { recursive: true, force: true });
fs.mkdirSync(LOGS, { recursive: true });

const baseEnv = { PATH: process.env.PATH, HOME: process.env.HOME, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "true", NO_COLOR: "1" };
const TEST_VARS = {
  CF_ACCESS_TEAM_DOMAIN: "test.cloudflareaccess.com",
  CF_ACCESS_AUD: "test-aud",
  CF_ACCESS_CERTS_URL: `${MOCK}/cdn-cgi/access/certs`,
  GITHUB_TOKEN: "ghtest",
  GITHUB_API_BASE: MOCK,
  GITHUB_OAUTH_CLIENT_ID: "oauth-client-id",
  GITHUB_OAUTH_CLIENT_SECRET: "oauth-client-secret",
  GITHUB_OAUTH_BASE: MOCK,
  CF_API_TOKEN: "cftest",
  CF_ACCOUNT_ID: "ACC",
  CF_API_BASE: `${MOCK}/client/v4`,
  RATE_SALT: "e2e",
};
const procs = [];
function start(name, cmd, args, env) {
  const out = fs.openSync(`${LOGS}/${name}.log`, "w");
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...baseEnv, ...env }, stdio: ["ignore", out, out], detached: true });
  procs.push(p);
  return p;
}
const stopAll = () => procs.forEach((p) => { try { process.kill(-p.pid, "SIGTERM"); } catch {} });
process.on("exit", stopAll);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { await fetch(url); return; } catch { await sleep(300); } }
  throw new Error(`timeout waiting for ${url}`);
}
const d1 = (sql) => JSON.parse(execFileSync(WR, ["d1", "execute", "ahnafakil", "--local", "--persist-to", STATE, "--json", "--command", sql], { cwd: ROOT, env: baseEnv, encoding: "utf8" }))[0].results;
const results = [];
async function check(name, fn) {
  try { const info = await fn(); results.push({ name, ok: true, info }); console.log(`PASS  ${name}${info ? `  — ${info}` : ""}`); }
  catch (err) { results.push({ name, ok: false, info: err.message }); console.log(`FAIL  ${name}  — ${err.message}`); }
}

// ---------- boot ----------
execFileSync(WR, ["d1", "migrations", "apply", "ahnafakil", "--local", "--persist-to", STATE], { cwd: ROOT, env: baseEnv, stdio: "ignore" });
start("mock", "node", ["tools/mock-services.mjs"], { MOCK_GIT_OUT: GIT_OUT });
start("jobs", WR, ["dev", "-c", "workers/jobs/wrangler.toml", "--port", "8789", "--test-scheduled", "--persist-to", STATE],
  { UPTIME_URL: `${PAGES}/`, SSL_CHECK_URL: `${MOCK}/crtsh`, SSL_DOMAIN: "ahnafakil.com" });
await waitFor(`${MOCK}/__mock/commits`);
await waitFor(`${JOBS}/`);
start("pages", WR, ["pages", "dev", "_site", "--port", "8788", "--persist-to", STATE], TEST_VARS);
await waitFor(`${PAGES}/`);
await sleep(1500); // let the dev registry connect the MAILER service binding

const token = async (q) => (await (await fetch(`${MOCK}/__mock/token?${new URLSearchParams(q)}`)).json()).token;
const good = await token({ email: "ahnaf2518akil@gmail.com", aud: "test-aud", iss: "https://test.cloudflareaccess.com" });
const studio = (path, { jwt = good, ...init } = {}) =>
  fetch(`${PAGES}/api/studio/${path}`, { ...init, headers: { ...(jwt ? { "cf-access-jwt-assertion": jwt } : {}), "content-type": "application/json", ...(init.headers || {}) } });

// ---------- static config ----------
await check("static site + _headers + _redirects", async () => {
  const home = await fetch(`${PAGES}/`);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  const st = await fetch(`${PAGES}/studio/`);
  assert.match(st.headers.get("x-robots-tag") || "", /noindex/);
  const r = await fetch(`${PAGES}/projects.html`, { redirect: "manual" });
  assert.equal(r.status, 301); assert.match(r.headers.get("location"), /\/work\/$/);
  return `home 200, nosniff, /studio/ x-robots-tag="${st.headers.get("x-robots-tag")}", /projects.html → ${r.status} ${r.headers.get("location")}`;
});

// ---------- hit counter ----------
await check("/api/hit increments D1 pageviews", async () => {
  const hit = (p, extra = {}) => fetch(`${PAGES}/api/hit`, { method: "POST", headers: { "content-type": "text/plain", "user-agent": "Mozilla/5.0 e2e", ...extra }, body: JSON.stringify({ p }) });
  for (let i = 0; i < 3; i++) assert.equal((await hit("/blog/sample-post-placeholder/")).status, 204);
  await hit("/");
  await hit("/about/", { dnt: "1" });            // Do Not Track: not counted
  await hit("/studio/");                          // private path: not counted
  await hit("/x/", { "user-agent": "Googlebot" }); // bot: not counted
  assert.equal((await fetch(`${PAGES}/api/hit`)).status, 405);
  const rows = d1("SELECT path, views FROM pageviews ORDER BY path");
  assert.deepEqual(rows, [{ path: "/", views: 1 }, { path: "/blog/sample-post-placeholder/", views: 3 }]);
  return `D1 pageviews = ${JSON.stringify(rows)} (DNT, /studio/ and bot hits ignored; GET → 405)`;
});

// ---------- contact form ----------
await check("contact form → D1 + email via MAILER, honeypot, rate limit", async () => {
  const post = (fields) => fetch(`${PAGES}/api/contact`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "203.0.113.7" }, body: new URLSearchParams(fields) });
  const msg = { name: "Test Visitor", email: "visitor@example.com", subject: "Hello from e2e", message: "Line one\nLine two", "bot-field": "" };
  const r = await post(msg);
  assert.equal(r.status, 303); assert.match(r.headers.get("location"), /\/contact\/thanks\/$/);
  const spam = await post({ ...msg, subject: "SPAM", "bot-field": "i am a bot" });
  assert.equal(spam.status, 303);
  await sleep(2500); // background email (waitUntil)
  const rows = d1("SELECT name, email, subject, read, notified FROM messages");
  assert.equal(rows.length, 1, `expected 1 message, got ${rows.length}`);
  assert.equal(rows[0].notified, 1, "notified flag not set: the MAILER call did not succeed");
  const jobsLog = fs.readFileSync(`${LOGS}/jobs.log`, "utf8");
  const sent = jobsLog.split("\n").filter((l) => /notify sent|send_email|EMAIL|Email/i.test(l)).slice(0, 6);
  assert.ok(jobsLog.includes("notify sent"), "jobs worker did not log the send");
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await post({ ...msg, subject: `burst ${i}` })).status);
  assert.deepEqual(codes, [303, 303, 303, 303, 429]);
  const bad = await post({ ...msg, email: "nope" });
  return `303 → /contact/thanks/; D1 row ${JSON.stringify(rows[0])}; honeypot dropped; burst statuses ${codes.join(",")} (6th in the hour = 429); bad email → ${bad.status}; jobs log: ${sent.map((s) => s.trim().slice(0, 160)).join(" || ")}`;
});

// ---------- Access ----------
await check("studio API rejects without/invalid Access JWT, accepts allowed email", async () => {
  const none = await studio("me", { jwt: null });
  const wrongAud = await studio("me", { jwt: await token({ email: "ahnaf2518akil@gmail.com", aud: "other-aud", iss: "https://test.cloudflareaccess.com" }) });
  const wrongIss = await studio("me", { jwt: await token({ email: "ahnaf2518akil@gmail.com", aud: "test-aud", iss: "https://evil.cloudflareaccess.com" }) });
  const expired = await studio("me", { jwt: await token({ email: "ahnaf2518akil@gmail.com", aud: "test-aud", iss: "https://test.cloudflareaccess.com", exp: Math.floor(Date.now() / 1000) - 600 }) });
  const parts = good.split("."); const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(parts[1], "base64url")), email: "ahnaf2518akil@gmail.com", aud: ["test-aud"], exp: 9999999999 })).toString("base64url")}.${parts[2].slice(0, -4)}AAAA`;
  const forged = await studio("me", { jwt: tampered });
  const stranger = await studio("me", { jwt: await token({ email: "someone@else.com", aud: "test-aud", iss: "https://test.cloudflareaccess.com" }) });
  const ok = await studio("me");
  const okBody = await ok.json();
  assert.equal(none.status, 401); assert.equal(wrongAud.status, 401); assert.equal(wrongIss.status, 401);
  assert.equal(expired.status, 401); assert.equal(forged.status, 401); assert.equal(stranger.status, 403);
  assert.equal(ok.status, 200); assert.equal(okBody.email, "ahnaf2518akil@gmail.com");
  const noJwtMsgs = await studio("messages", { jwt: null });
  assert.equal(noJwtMsgs.status, 401);
  return `no JWT 401 (${(await none.json()).error}); wrong aud 401; wrong iss 401; expired 401; bad signature 401; someone@else.com 403; GET messages without JWT ${noJwtMsgs.status}; valid → 200 ${JSON.stringify(okBody)}`;
});

await check("studio messages / read flag / stats / posts / compose", async () => {
  const m = await (await studio("messages")).json();
  assert.equal(m.messages.length, 5); assert.equal(m.unread, 5);
  const id = m.messages[0].id;
  assert.equal((await studio("messages/read", { method: "POST", body: JSON.stringify({ ids: [id], read: true }) })).status, 200);
  const m2 = await (await studio("messages")).json();
  assert.equal(m2.unread, 4);
  const s = await (await studio("stats")).json();
  assert.equal(s.today, 4); assert.equal(s.topPosts[0].views, 3);
  const p = await (await studio("posts")).json();
  const c = await (await studio("compose")).json();
  assert.equal(c.configured, true);
  return `messages ${m.messages.length} (unread ${m.unread} → ${m2.unread} after marking one read); stats today=${s.today}, top post ${s.topPosts[0].path}=${s.topPosts[0].views}; posts ${p.posts.length}; compose configured=${c.configured}`;
});

// ---------- publish ----------
// The composer uploads each photo with POST publish/image (raw base64 → GitHub blob), then
// sends one publish call with the blob SHAs → one commit.
async function uploadAll(images) {
  const out = [];
  for (const im of images) {
    const r = await studio("publish/image", { method: "POST", body: im.data });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    out.push({ sha: j.sha, ext: j.ext, size: j.size, alt: im.alt });
  }
  return out;
}
await check("compose publish → exactly one commit each (thought, post, photo)", async () => {
  const commits = async () => (await (await fetch(`${MOCK}/__mock/commits`)).json()).commits;
  const before = (await commits()).length;
  const out = [];
  const jpg = fs.readFileSync(`${ROOT}src/photos/images/sample-1.jpg`).toString("base64");
  for (const body of [
    { mode: "thought", text: "Testing the Cloudflare port, one commit per post.", quote: false },
    { mode: "post", title: "Hello from Cloudflare", description: "E2E post", tags: "test, cloudflare", body: "## Hi\n\nBody text.", draft: false },
    { mode: "photo", caption: "Two photos", images: [{ data: jpg, alt: "One" }, { data: jpg, alt: "Two" }] },
  ]) {
    const n0 = (await commits()).length;
    if (body.mode === "photo") body.images = await uploadAll(body.images); // same flow as the composer
    const r = await studio("publish", { method: "POST", body: JSON.stringify(body) });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    const list = await commits();
    assert.equal(list.length, n0 + 1, `${body.mode}: expected one new commit`);
    const c = list[list.length - 1];
    out.push(`${body.mode}: ${c.sha} "${c.message}" [${c.files.map((f) => `${f.path} (${f.bytes} B)`).join(", ")}]`);
  }
  const photo = (await commits()).at(-1).files.filter((f) => f.path.endsWith(".jpg"));
  const orig = fs.statSync(`${ROOT}src/photos/images/sample-1.jpg`).size;
  assert.ok(photo.every((f) => f.bytes === orig), "photo bytes changed in transit");
  assert.ok(fs.readFileSync(`${GIT_OUT}/${photo[0].path}`).equals(fs.readFileSync(`${ROOT}src/photos/images/sample-1.jpg`)), "photo content differs");
  const badMode = await studio("publish/image", { method: "POST", body: Buffer.from("not an image at all!").toString("base64") });
  assert.equal(badMode.status, 400);
  const badSha = await studio("publish", { method: "POST", body: JSON.stringify({ mode: "photo", images: [{ sha: "nope", ext: "jpg" }] }) });
  assert.equal(badSha.status, 400);
  const inline = await studio("publish", { method: "POST", body: JSON.stringify({ mode: "photo", caption: "Inline", images: [{ data: jpg }] }) });
  assert.equal(inline.status, 200, "inline base64 fallback");
  assert.equal((await commits()).length, before + 4);
  return `${out.join(" | ")}; photo bytes identical to source (${orig} B); non-image upload rejected ${badMode.status}; bad blob sha rejected ${badSha.status}; inline-base64 fallback also 1 commit; total new commits = 4 (one per post)`;
});

await check("4 MB photo post (max size) → one commit", async () => {
  const commits = async () => (await (await fetch(`${MOCK}/__mock/commits`)).json()).commits;
  const n0 = (await commits()).length;
  const mk = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = (i * 2654435761) >>> 24; b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b.toString("base64"); };
  const raw = [mk(1_400_000), mk(1_300_000), mk(1_250_000)].map((data, i) => ({ data, alt: `big ${i}` }));
  const t = Date.now();
  const images = await uploadAll(raw);
  const r = await studio("publish", { method: "POST", body: JSON.stringify({ mode: "photo", caption: "Big", images }) });
  const ms = Date.now() - t;
  assert.equal(r.status, 200, await r.text());
  const list = await commits();
  assert.equal(list.length, n0 + 1);
  const sizes = list.at(-1).files.filter((f) => f.path.endsWith(".jpg")).map((f) => f.bytes);
  assert.deepEqual(sizes, [1_400_000, 1_300_000, 1_250_000]);
  // Over the per-post total (4 MB) → 400, no commit. Over the per-photo cap (3 MB) → rejected at upload.
  const extra = await uploadAll([{ data: mk(900_000) }]);
  const tooBig = await studio("publish", { method: "POST", body: JSON.stringify({ mode: "photo", images: [...images, ...extra] }) });
  assert.equal(tooBig.status, 400);
  const huge = await studio("publish/image", { method: "POST", body: mk(3_100_000) });
  assert.ok([400, 413].includes(huge.status), `huge got ${huge.status}`);
  assert.equal((await commits()).length, n0 + 1);
  const largest = Math.max(...raw.map((i) => i.data.length));
  return `3 uploads (largest request ${(largest / 1e6).toFixed(2)} MB) + 1 publish call → 1 commit with jpgs ${sizes.join("/")} B (3.95 MB) in ${ms} ms wall (local); 4.85 MB total → ${tooBig.status}; single 3.1 MB photo → ${huge.status}; no extra commits`;
});

// ---------- uptime cron ----------
await check("uptime cron (jobs Worker) writes D1 uptime + ssl meta; health API reads them", async () => {
  const r = await fetch(`${JOBS}/__scheduled?cron=${encodeURIComponent("*/15 * * * *")}`);
  assert.equal(r.status, 200);
  await sleep(1500);
  const rows = d1("SELECT t, ok, status, ms FROM uptime");
  assert.equal(rows.length, 1); assert.equal(rows[0].ok, 1); assert.equal(rows[0].status, 200);
  const ssl = JSON.parse(d1("SELECT value FROM meta WHERE key = 'ssl'")[0].value);
  assert.ok(ssl.expiresAt);
  const h = await (await studio("health")).json();
  assert.equal(h.configured, true); assert.equal(h.uptime.checks, 1); assert.equal(h.uptime.pct30, 100);
  assert.equal(h.deploys.length, 2); assert.equal(h.deploys[0].state, "ready"); assert.equal(h.deploys[1].state, "error");
  assert.equal(h.ssl.expiresAt, ssl.expiresAt);
  const notFound = await fetch(`${JOBS}/anything`);
  return `D1 uptime row ${JSON.stringify(rows[0])}; meta.ssl expiresAt=${ssl.expiresAt} issuer=${ssl.issuer}; health: site ${h.site.customDomain} state=${h.site.state}, deploys ${h.deploys.map((d) => `${d.state}/${d.commit}`).join(",")}, uptime checks=${h.uptime.checks} pct30=${h.uptime.pct30}; jobs GET /anything → ${notFound.status}`;
});

// ---------- Decap OAuth ----------
await check("Decap GitHub OAuth: /api/auth → GitHub, /api/callback → postMessage token", async () => {
  const a = await fetch(`${PAGES}/api/auth`, { redirect: "manual" });
  assert.equal(a.status, 302);
  const loc = new URL(a.headers.get("location"));
  const state = loc.searchParams.get("state");
  assert.equal(loc.searchParams.get("client_id"), "oauth-client-id");
  assert.equal(loc.searchParams.get("redirect_uri"), `${PAGES}/api/callback`);
  const cookie = a.headers.get("set-cookie").split(";")[0];
  const ok = await fetch(`${PAGES}/api/callback?code=goodcode&state=${state}`, { headers: { cookie } });
  const html = await ok.text();
  assert.equal(ok.status, 200); assert.match(html, /authorization:github:success/); assert.match(html, /gho_mocktoken/);
  const bad = await fetch(`${PAGES}/api/callback?code=goodcode&state=${state}`, { headers: { cookie: "decap_oauth_state=00000000000000000000000000000000" } });
  const badCode = await fetch(`${PAGES}/api/callback?code=wrong&state=${state}`, { headers: { cookie } });
  assert.equal(bad.status, 400); assert.equal(badCode.status, 400);
  return `auth 302 → ${loc.origin}${loc.pathname} (scope ${loc.searchParams.get("scope")}); callback 200 with "authorization:github:success" + token; wrong state ${bad.status}; wrong code ${badCode.status}`;
});

stopAll();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
fs.writeFileSync(`${LOGS}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
