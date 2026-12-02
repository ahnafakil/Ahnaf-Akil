// Small shared helpers for the Studio functions.
export const TZ = "America/Detroit";

/** YYYY-MM-DD in Detroit time (the site owner's day). */
export function dayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** The last `n` day keys, oldest first, ending today. */
export function lastDays(n) {
  const out = [];
  const now = Date.now();
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(now - i * 86400000)));
  return out;
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

/**
 * Read-modify-write a JSON blob safely. Retries if another request wrote in between
 * (uses the blob's etag), so concurrent page views don't overwrite each other.
 */
export async function updateJSON(store, key, fallback, mutate, tries = 15) {
  for (let i = 0; i < tries; i++) {
    const current = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const base = current ? current.data : structuredClone(fallback);
    const next = mutate(base);
    const res = current
      ? await store.setJSON(key, next, { onlyIfMatch: current.etag })
      : await store.setJSON(key, next, { onlyIfNew: true });
    if (res.modified) return next;
    await new Promise((r) => setTimeout(r, 10 + Math.random() * 60 * (i + 1) / 3)); // back off with jitter, then retry
  }
  throw new Error(`Could not update ${key} after ${tries} tries`);
}
