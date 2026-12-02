// Privacy-friendly page-view counter. No cookies, no IPs, no user agents stored:
// we only add 1 to a per-day, per-path counter in Netlify Blobs.
import { getStore } from "@netlify/blobs";
import { dayKey, updateJSON } from "../lib/util.mjs";

const PATH_OK = /^\/[a-z0-9\-_/]*$/; // our own pages only
const BOT = /bot|crawl|spider|slurp|headless|preview|monitor|uptime|curl|wget|python|node-fetch/i;
const MAX_PATHS_PER_DAY = 200;

export default async (req) => {
  const quiet = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    if (BOT.test(req.headers.get("user-agent") || "")) return quiet;
    if (req.headers.get("sec-gpc") === "1" || req.headers.get("dnt") === "1") return quiet;

    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== new URL(req.url).host) return quiet; // same-site beacons only

    const body = JSON.parse((await req.text()).slice(0, 500));
    let path = String(body.p || "");
    if (!PATH_OK.test(path) || path.length > 120) return quiet;
    if (path.length > 1 && !path.endsWith("/")) path += "/";
    if (/^\/(studio|admin|api|contact\/thanks)\//.test(path)) return quiet;

    const store = getStore({ name: "pageviews", consistency: "strong" });
    await updateJSON(store, dayKey(), {}, (counts) => {
      if (!(path in counts) && Object.keys(counts).length >= MAX_PATHS_PER_DAY) return counts;
      counts[path] = (counts[path] || 0) + 1;
      return counts;
    });
  } catch (err) {
    console.error("hit failed:", err?.message);
  }
  return quiet;
};

export const config = { path: "/api/hit" };
