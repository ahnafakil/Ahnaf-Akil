// Server-side calls to the Netlify API. NETLIFY_API_TOKEN never leaves this file's callers
// (Netlify Functions); it is not sent to the browser.
const API = process.env.NETLIFY_API_BASE || "https://api.netlify.com/api/v1"; // override only for local testing

export function apiConfig(context) {
  const token = process.env.NETLIFY_API_TOKEN;
  const siteId = process.env.NETLIFY_SITE_ID || context?.site?.id;
  return { token, siteId, configured: Boolean(token && siteId) };
}

export async function nf(path, { token }) {
  const res = await fetch(`${API}${path}`, {
    headers: { authorization: `Bearer ${token}`, "user-agent": "ahnafakil-studio" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const err = new Error(`Netlify API ${res.status} for ${path}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}
