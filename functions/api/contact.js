// POST /api/contact: the contact form (src/contact/index.njk).
// - Honeypot: a filled "bot-field" is silently accepted and dropped.
// - Rate limit: 5 messages per hour per visitor (keyed by a salted hash of the IP, never the IP itself)
//   and 100 per day overall.
// - Stores the message in D1 (table messages) so it shows in Studio → Messages.
// - Emails a notification through the jobs Worker (service binding MAILER), which owns the
//   `send_email` binding (Pages Functions can't hold send_email bindings). Sent in the background
//   so the visitor isn't kept waiting; messages.notified = 1 once the email was handed off.
import { dayKey, sha256Hex } from "../../lib/util.mjs";

const PER_HOUR = 5;
const PER_DAY_TOTAL = 100;
const LIMITS = { name: 120, email: 200, subject: 200, message: 5000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const page = (status, title, text) => new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>` +
  `<body style="font:18px/1.6 system-ui,sans-serif;background:#F5F1E8;color:#2F2F33;max-width:36rem;margin:12vh auto;padding:0 1.25rem"><h1 style="font-weight:600">${title}</h1><p>${text}</p><p><a href="/contact/" style="color:#3F3F44">← Back to the contact page</a></p></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } }
);
const thanks = (url) => Response.redirect(new URL("/contact/thanks/", url).toString(), 303);

async function handlePost({ request, env, waitUntil }) {
  let form;
  try { form = await request.formData(); } catch { return page(400, "Something went wrong", "That message could not be read. Please try again."); }
  if (String(form.get("bot-field") || "").trim()) return thanks(request.url); // honeypot

  const v = {};
  for (const [k, max] of Object.entries(LIMITS)) {
    v[k] = String(form.get(k) || "").replace(/\r\n/g, "\n").trim();
    if (!v[k]) return page(400, "Almost there", `Please fill in the ${k} field.`);
    if (v[k].length > max) return page(400, "That's a bit long", `The ${k} field can be up to ${max} characters.`);
  }
  if (!EMAIL.test(v.email)) return page(400, "Check your email address", "That email address doesn't look right.");

  const db = env.DB;
  const now = new Date();
  const hour = Math.floor(now.getTime() / 3600000);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const key = (await sha256Hex(`${ip}|${dayKey(now)}|${env.RATE_SALT || "ahnafakil"}`)).slice(0, 32);

  const [{ results: rate }, { results: total }] = await db.batch([
    db.prepare(`INSERT INTO contact_rate (key, hour, count) VALUES (?1, ?2, 1)
                ON CONFLICT (key, hour) DO UPDATE SET count = count + 1 RETURNING count`).bind(key, hour),
    db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE created_at >= ?1`).bind(new Date(now - 86400000).toISOString()),
  ]);
  if (rate[0].count > PER_HOUR || total[0].n >= PER_DAY_TOTAL) {
    return page(429, "Please wait a little", "Too many messages were sent from here recently. Please try again in an hour, or email me directly.");
  }

  const id = crypto.randomUUID();
  await db.batch([
    db.prepare(`INSERT INTO messages (id, created_at, name, email, subject, message) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`)
      .bind(id, now.toISOString(), v.name, v.email, v.subject, v.message),
    db.prepare(`DELETE FROM contact_rate WHERE hour < ?1`).bind(hour - 48), // tidy old rate rows
  ]);

  if (env.MAILER) {
    waitUntil((async () => {
      try {
        const res = await env.MAILER.fetch("https://jobs.internal/notify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, ...v, date: now.toISOString() }),
        });
        if (!res.ok) throw new Error(`mailer ${res.status}: ${(await res.text()).slice(0, 200)}`);
        await db.prepare(`UPDATE messages SET notified = 1 WHERE id = ?1`).bind(id).run();
      } catch (err) {
        console.error("contact email failed:", err?.message); // the message is still in Studio → Messages
      }
    })());
  }
  return thanks(request.url);
}

export const onRequest = (ctx) => ctx.request.method === "POST"
  ? handlePost(ctx)
  : new Response(null, { status: 405, headers: { allow: "POST" } });
