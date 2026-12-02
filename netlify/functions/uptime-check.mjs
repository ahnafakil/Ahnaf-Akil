// Scheduled every 15 minutes: fetch the live site and record up/down + response time in Netlify Blobs.
// Scheduled functions only run on the published (production) deploy.
import { getStore } from "@netlify/blobs";
import { dayKey, updateJSON } from "../lib/util.mjs";

const KEEP_DAYS = 35;

export default async () => {
  const url = process.env.UPTIME_URL || process.env.SITE_URL || "https://ahnafakil.com";
  const started = Date.now();
  let ok = false;
  let status = 0;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
      headers: { "user-agent": "ahnafakil-uptime-check/1.0" },
    });
    status = res.status;
    ok = res.ok;
  } catch (err) {
    status = 0;
  }
  const check = { t: new Date().toISOString(), ok, status, ms: Date.now() - started };

  const store = getStore({ name: "uptime", consistency: "strong" });
  const today = dayKey();
  await updateJSON(store, today, [], (list) => [...list, check]);

  // Tidy up old days
  const { blobs } = await store.list();
  const cutoff = dayKey(new Date(Date.now() - KEEP_DAYS * 86400000));
  await Promise.all(blobs.filter((b) => b.key < cutoff).map((b) => store.delete(b.key)));
  console.log("uptime", JSON.stringify(check));
};

export const config = { schedule: "*/15 * * * *" };
