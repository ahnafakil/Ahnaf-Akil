// POST /api/hit: privacy-friendly page-view counter. No cookies, no IPs, no user agents stored:
// one upsert adds 1 to a per-day, per-path counter in D1 (table pageviews).
import { dayKey } from "../../lib/util.mjs";

const PATH_OK = /^\/[a-z0-9\-_/]*$/; // our own pages only
const BOT = /bot|crawl|spider|slurp|headless|preview|monitor|uptime|curl|wget|python|node-fetch/i;
const MAX_PATHS_PER_DAY = 200;
const quiet = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

async function handlePost({ request, env }) {
  try {
    if (BOT.test(request.headers.get("user-agent") || "")) return quiet();
    if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") return quiet();
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== new URL(request.url).host) return quiet(); // same-site beacons only

    const body = JSON.parse((await request.text()).slice(0, 500));
    let path = String(body.p || "");
    if (!PATH_OK.test(path) || path.length > 120) return quiet();
    if (path.length > 1 && !path.endsWith("/")) path += "/";
    if (/^\/(studio|admin|api|contact\/thanks)\//.test(path)) return quiet();

    const day = dayKey();
    // One statement: bump an existing row, or add a new path while the day has < 200 distinct paths.
    await env.DB.prepare(
      `INSERT INTO pageviews (day, path, views)
         SELECT ?1, ?2, 1
         WHERE EXISTS (SELECT 1 FROM pageviews WHERE day = ?1 AND path = ?2)
            OR (SELECT COUNT(*) FROM pageviews WHERE day = ?1) < ?3
       ON CONFLICT (day, path) DO UPDATE SET views = views + 1`
    ).bind(day, path, MAX_PATHS_PER_DAY).run();
  } catch (err) {
    console.error("hit failed:", err?.message);
  }
  return quiet();
}

export const onRequest = (ctx) => ctx.request.method === "POST"
  ? handlePost(ctx)
  : new Response(null, { status: 405, headers: { allow: "POST" } });
