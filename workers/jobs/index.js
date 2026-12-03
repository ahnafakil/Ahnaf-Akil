// ahnafakil-jobs: a small Worker with no public URL.
//  - scheduled (Cron Trigger every 15 min): fetch the live site, store up/down + response time in D1
//    (table uptime, kept 35 days); twice a day also look up the TLS certificate expiry (crt.sh) → meta.ssl.
//  - fetch POST /notify: called ONLY by the Pages project through a service binding (MAILER) to email
//    a contact-form notification with the `send_email` binding (Pages Functions can't hold that binding).
//    workers_dev = false and no routes, so nothing on the internet can reach this handler.

const KEEP_DAYS = 35;
const SSL_EVERY_MS = 12 * 3600 * 1000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/notify") return notify(request, env);
    return new Response("Not found", { status: 404 });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runChecks(env));
  },
};

// ---------- uptime ----------
export async function runChecks(env, now = new Date()) {
  const target = env.UPTIME_URL || "https://ahnafakil.com";
  const started = Date.now();
  let ok = false, status = 0;
  try {
    const res = await fetch(target, { redirect: "follow", signal: AbortSignal.timeout(10000), headers: { "user-agent": "ahnafakil-uptime-check/1.0" } });
    status = res.status;
    ok = res.ok;
    await res.body?.cancel();
  } catch { status = 0; }
  const check = { t: now.toISOString(), ok, status, ms: Date.now() - started };
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT OR REPLACE INTO uptime (t, ok, status, ms) VALUES (?1, ?2, ?3, ?4)`).bind(check.t, ok ? 1 : 0, status, check.ms),
    env.DB.prepare(`DELETE FROM uptime WHERE t < ?1`).bind(cutoff),
  ]);
  console.log("uptime", JSON.stringify(check));
  try { await sslCheck(env, now); } catch (err) { console.error("ssl check failed:", err?.message); }
  return check;
}

// ---------- SSL expiry (public Certificate Transparency logs via crt.sh) ----------
async function sslCheck(env, now) {
  const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'ssl'`).first();
  const prev = row ? JSON.parse(row.value) : null;
  if (prev?.checkedAt && now - new Date(prev.checkedAt) < SSL_EVERY_MS) return prev;
  const domain = env.SSL_DOMAIN || new URL(env.UPTIME_URL || "https://ahnafakil.com").hostname;
  const base = env.SSL_CHECK_URL || "https://crt.sh/";
  const res = await fetch(`${base}?q=${encodeURIComponent(domain)}&output=json&exclude=expired`, { signal: AbortSignal.timeout(15000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`crt.sh ${res.status}`);
  const certs = await res.json();
  const nowMs = now.getTime();
  const covering = certs
    .filter((c) => String(c.name_value || "").split("\n").some((n) => n === domain || n === `*.${domain.split(".").slice(1).join(".")}`))
    .map((c) => ({ notAfter: Date.parse(/Z$/.test(c.not_after) ? c.not_after : `${c.not_after}Z`), notBefore: Date.parse(/Z$/.test(c.not_before) ? c.not_before : `${c.not_before}Z`), issuer: c.issuer_name, names: String(c.name_value).split("\n") }))
    .filter((c) => c.notBefore <= nowMs && c.notAfter > nowMs)
    .sort((a, b) => b.notAfter - a.notAfter);
  const best = covering[0];
  const value = {
    domain,
    expiresAt: best ? new Date(best.notAfter).toISOString() : null,
    issuer: best ? (/O=([^,]+)/.exec(best.issuer || "")?.[1] || best.issuer) : null,
    domains: best ? best.names : [],
    checkedAt: now.toISOString(),
  };
  await env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('ssl', ?1)`).bind(JSON.stringify(value)).run();
  console.log("ssl", JSON.stringify(value));
  return value;
}

// ---------- contact notification ----------
async function notify(request, env) {
  if (!env.EMAIL) return Response.json({ error: "send_email binding missing" }, { status: 503 });
  const m = await request.json();
  const clean = (s, n) => String(s || "").replace(/[\r\n]+/g, " ").slice(0, n);
  const to = env.NOTIFY_TO || "ahnaf2518akil@gmail.com";
  const from = env.NOTIFY_FROM || "contact@ahnafakil.com";
  const text = [
    `New message from the contact form on ahnafakil.com`,
    ``,
    `From:    ${clean(m.name, 120)} <${clean(m.email, 200)}>`,
    `Subject: ${clean(m.subject, 200)}`,
    `Date:    ${m.date}`,
    ``,
    String(m.message || "").slice(0, 5000),
    ``,
    `—`,
    `Reply to this email to answer them. All messages: https://ahnafakil.com/studio/#/messages`,
  ].join("\n");
  try {
    const result = await env.EMAIL.send({
      to,
      from: { email: from, name: "ahnafakil.com" },
      replyTo: clean(m.email, 200),
      subject: `New message: ${clean(m.subject, 150)}`,
      text,
    });
    console.log("notify sent", JSON.stringify({ to, id: m.id, messageId: result?.messageId }));
    return Response.json({ ok: true, messageId: result?.messageId || null });
  } catch (err) {
    console.error("notify failed", err?.code, err?.message);
    return Response.json({ error: err?.message, code: err?.code }, { status: 502 });
  }
}
