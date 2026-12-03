// Cloudflare Access gatekeeper for the Studio API.
//
// Access sits in front of /studio*, /admin* and /api/studio/* and only lets the owner through
// (one-time PIN or Google login). On every request that passes, Access adds a signed JWT in the
// `Cf-Access-Jwt-Assertion` header. We verify it here as a second lock, so the API is safe even
// if the Access app were ever misconfigured:
//   - RS256 signature against the team's public keys (JWKS at <team>/cdn-cgi/access/certs)
//   - issuer = the team domain, audience contains CF_ACCESS_AUD, not expired
//   - email is on the allow-list (STUDIO_ALLOWED_EMAILS, default ahnaf2518akil@gmail.com)
// Env: CF_ACCESS_TEAM_DOMAIN (e.g. "ahnafakil.cloudflareaccess.com"), CF_ACCESS_AUD (the Access app's AUD tag).
// CF_ACCESS_CERTS_URL is only for local tests (tools/mock-services.mjs serves a test JWKS).

export const DEFAULT_ALLOWED = "ahnaf2518akil@gmail.com";
const CACHE_MS = 60 * 60 * 1000;
let cache = { url: "", at: 0, keys: new Map() };

const b64url = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return s;
};
const bytes = (s) => Uint8Array.from(atob(b64url(s)), (c) => c.charCodeAt(0));
const parse = (s) => JSON.parse(new TextDecoder().decode(bytes(s)));

export function teamOrigin(domain) {
  const d = String(domain || "").trim().replace(/\/+$/, "");
  if (!d) return "";
  return d.startsWith("http") ? d : `https://${d}`;
}

async function loadKeys(url, force = false) {
  if (!force && cache.url === url && Date.now() - cache.at < CACHE_MS && cache.keys.size) return cache.keys;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Access certs ${res.status}`);
  const { keys = [] } = await res.json();
  const map = new Map();
  for (const jwk of keys) {
    if (jwk.kty !== "RSA" || !jwk.kid) continue;
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    map.set(jwk.kid, key);
  }
  cache = { url, at: Date.now(), keys: map };
  return map;
}

/** Returns { ok: true, email } or { ok: false, status, reason }. */
export async function verifyAccess(request, env = {}) {
  const team = teamOrigin(env.CF_ACCESS_TEAM_DOMAIN);
  const aud = String(env.CF_ACCESS_AUD || "").trim();
  if (!team || !aud) return { ok: false, status: 503, reason: "Access is not configured (CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD)." };
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return { ok: false, status: 401, reason: "Not signed in." };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, status: 401, reason: "Malformed token." };
  let header, payload;
  try { header = parse(parts[0]); payload = parse(parts[1]); } catch { return { ok: false, status: 401, reason: "Malformed token." }; }
  if (header.alg !== "RS256" || !header.kid) return { ok: false, status: 401, reason: "Unsupported token." };

  const certs = env.CF_ACCESS_CERTS_URL || `${team}/cdn-cgi/access/certs`;
  let keys;
  try {
    keys = await loadKeys(certs);
    if (!keys.has(header.kid)) keys = await loadKeys(certs, true); // keys rotate: refetch once
  } catch (err) {
    return { ok: false, status: 502, reason: `Could not load Access keys: ${err.message}` };
  }
  const key = keys.get(header.kid);
  if (!key) return { ok: false, status: 401, reason: "Unknown signing key." };
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) return { ok: false, status: 401, reason: "Bad signature." };

  const now = Math.floor(Date.now() / 1000);
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== team) return { ok: false, status: 401, reason: "Wrong issuer." };
  if (!auds.includes(aud)) return { ok: false, status: 401, reason: "Wrong audience." };
  if (typeof payload.exp !== "number" || payload.exp < now - 30) return { ok: false, status: 401, reason: "Token expired." };
  if (typeof payload.nbf === "number" && payload.nbf > now + 30) return { ok: false, status: 401, reason: "Token not valid yet." };

  const email = String(payload.email || "").toLowerCase();
  const allow = String(env.STUDIO_ALLOWED_EMAILS || DEFAULT_ALLOWED).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!email || !allow.includes(email)) return { ok: false, status: 403, reason: "This account is not allowed." };
  return { ok: true, email };
}
