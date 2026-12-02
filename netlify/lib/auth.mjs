// Gatekeeper for the Studio API: only a signed-in Netlify Identity user may get through.
//
// The browser sends the Identity JWT as `Authorization: Bearer <jwt>` (from the Identity widget).
// We never trust the token ourselves: we hand it to the site's own Identity service, which checks
// the signature/expiry and returns the user. (If Netlify's runtime already populated
// context.clientContext.user, we use that.) Registration is invite-only, so only people the
// owner invited can have a valid token. Optionally set STUDIO_ALLOWED_EMAILS (comma-separated)
// to narrow it further.
export async function requireUser(req, context) {
  const fromRuntime = context?.clientContext?.user;
  let user = fromRuntime && fromRuntime.email ? fromRuntime : null;

  if (!user) {
    const header = req.headers.get("authorization") || "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return null;
    const site = (context?.site?.url || new URL(req.url).origin).replace(/\/$/, "");
    const identity = process.env.IDENTITY_URL || `${site}/.netlify/identity`; // override only for local testing
    try {
      const res = await fetch(`${identity}/user`, {
        headers: { authorization: `Bearer ${match[1]}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      user = await res.json();
    } catch {
      return null;
    }
  }
  if (!user || !user.email) return null;

  const allow = (process.env.STUDIO_ALLOWED_EMAILS || "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(String(user.email).toLowerCase())) return null;
  return { id: user.id, email: user.email };
}
