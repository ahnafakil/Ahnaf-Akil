// Local stand-ins for everything the site talks to in production, so the Functions and the jobs
// Worker can be tested offline. Run: node tools/mock-services.mjs   (listens on :9100)
//
//   Cloudflare Access   GET  /cdn-cgi/access/certs              test JWKS (RSA key generated at start)
//                       GET  /__mock/token?email=&aud=&iss=&exp= mint a signed Access JWT for tests
//   GitHub Git Data API      /repos/:owner/:repo/git/*          (Bearer ghtest) commits land in MOCK_GIT_OUT
//                       GET  /__mock/commits                    commits made so far (message + files)
//   GitHub OAuth        POST /login/oauth/access_token          code "goodcode" → token "gho_mocktoken"
//   Cloudflare API      GET  /client/v4/accounts/ACC/pages/projects/ahnafakil[/deployments|/domains] (Bearer cftest)
//   crt.sh              GET  /crtsh?q=ahnafakil.com&output=json  one current certificate
import http from "node:http";
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import nodePath from "node:path";
import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";

const PORT = Number(process.env.MOCK_PORT || 9100);
const OUT = process.env.MOCK_GIT_OUT || "/tmp/mock-git-out";
const now = Date.now();
const iso = (ms) => new Date(now - ms).toISOString();

// ---------- Access ----------
const KID = "mock-kid-1";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };
const b64u = (buf) => Buffer.from(buf).toString("base64url");
function mint({ email, aud, iss, exp, kid = KID }) {
  const t = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
  const payload = b64u(JSON.stringify({ aud: [aud], email, exp: exp != null ? Number(exp) : t + 3600, iat: t, nbf: t, iss, type: "app", sub: randomUUID() }));
  const sig = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(privateKey);
  return `${header}.${payload}.${b64u(sig)}`;
}

// ---------- GitHub Git Data API ----------
const blobs = new Map(); const trees = new Map(); const commits = new Map(); const log = [];
let head = "c0"; commits.set("c0", { tree: { sha: "t0" } }); trees.set("t0", []);
async function github(req, res, path, body) {
  const m = path.match(/^\/repos\/([^/]+\/[^/]+)\/git\/(.*)$/);
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (!m) return send(404, { message: "not found" });
  const rest = m[2];
  if (req.method === "GET" && rest.startsWith("ref/heads/")) return send(200, { object: { sha: head } });
  if (req.method === "GET" && rest.startsWith("commits/")) return send(200, commits.get(rest.slice(8)) || {});
  if (req.method === "POST" && rest === "blobs") {
    if (body.encoding === "base64" && !/^[A-Za-z0-9+/]*={0,2}$/.test(body.content)) return send(422, { message: "bad base64" });
    // Real Git blob ids are 40-hex SHA-1s.
    const sha = nodeCrypto.createHash("sha1").update(`blob ${blobs.size} ${body.content.length}`).digest("hex"); blobs.set(sha, body); return send(201, { sha });
  }
  if (req.method === "POST" && rest === "trees" && body.tree.some((e) => !blobs.has(e.sha))) return send(422, { message: "tree references an unknown blob" });
  if (req.method === "POST" && rest === "trees") { const sha = "t" + trees.size; trees.set(sha, body.tree); return send(201, { sha }); }
  if (req.method === "POST" && rest === "commits") { const sha = "c" + commits.size; commits.set(sha, { tree: { sha: body.tree }, message: body.message, parents: body.parents }); return send(201, { sha }); }
  if (req.method === "PATCH" && rest.startsWith("refs/heads/")) {
    const c = commits.get(body.sha);
    if (!c || c.parents?.[0] !== head) return send(422, { message: "not a fast-forward" });
    const files = [];
    for (const e of trees.get(c.tree.sha)) {
      const b = blobs.get(e.sha); const f = nodePath.join(OUT, e.path);
      fs.mkdirSync(nodePath.dirname(f), { recursive: true });
      const data = b.encoding === "base64" ? Buffer.from(b.content, "base64") : Buffer.from(b.content);
      fs.writeFileSync(f, data);
      files.push({ path: e.path, bytes: data.length });
    }
    head = body.sha;
    log.push({ sha: body.sha, parent: c.parents[0], message: c.message, files });
    return send(200, { ref: "refs/heads/main", object: { sha: head } });
  }
  send(404, { message: "not found" });
}

// ---------- Cloudflare Pages API ----------
const deployment = (id, ago, status, msg, hash) => ({
  id, short_id: id.slice(0, 8), project_name: "ahnafakil", environment: "production", url: `https://${id.slice(0, 8)}.ahnafakil.pages.dev`,
  created_on: iso(ago), modified_on: iso(ago - 50e3),
  latest_stage: { name: "deploy", started_on: iso(ago - 5e3), ended_on: iso(ago - 48e3), status },
  deployment_trigger: { type: "github:push", metadata: { branch: "main", commit_hash: hash, commit_message: msg } },
});
const deployments = [
  deployment("d2a1b2c3-0000-4000-8000-000000000002", 3600e3, "success", "Thought: hello", "1a2b3c4d5e6f"),
  deployment("d1a1b2c3-0000-4000-8000-000000000001", 86400e3, "failure", "Broken build", "0f9e8d7c6b5a"),
];
const cfRoutes = {
  "": () => ({ name: "ahnafakil", subdomain: "ahnafakil.pages.dev", domains: ["ahnafakil.pages.dev", "ahnafakil.com", "www.ahnafakil.com"], source: { type: "github", config: { owner: "ahnafakil", repo_name: "Ahnaf-Akil", production_branch: "main" } }, canonical_deployment: deployments[0], latest_deployment: deployments[0] }),
  "/deployments": () => deployments,
  "/domains": () => [{ id: "x1", name: "ahnafakil.com", status: "active" }, { id: "x2", name: "www.ahnafakil.com", status: "active" }],
};

// ---------- crt.sh ----------
const crt = () => [
  { issuer_name: "C=US, O=Google Trust Services, CN=WE1", common_name: "ahnafakil.com", name_value: "ahnafakil.com\nwww.ahnafakil.com", not_before: iso(30 * 86400e3).replace("Z", ""), not_after: new Date(now + 60 * 86400e3).toISOString().replace(/\.\d+Z$/, "") },
  { issuer_name: "C=US, O=Let's Encrypt, CN=R11", common_name: "ahnafakil.com", name_value: "ahnafakil.com", not_before: iso(80 * 86400e3).replace("Z", ""), not_after: new Date(now + 10 * 86400e3).toISOString().replace(/\.\d+Z$/, "") },
];

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();
  let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

  if (path === "/cdn-cgi/access/certs") return send(200, { keys: [jwk], public_cert: { kid: KID }, public_certs: [] });
  if (path === "/__mock/token") return send(200, { token: mint(Object.fromEntries(url.searchParams)) });
  if (path === "/__mock/commits") return send(200, { head, commits: log });
  if (path === "/login/oauth/access_token" && req.method === "POST") {
    return body.code === "goodcode" && body.client_id === "oauth-client-id" && body.client_secret === "oauth-client-secret"
      ? send(200, { access_token: "gho_mocktoken", token_type: "bearer", scope: "repo,user" })
      : send(200, { error: "bad_verification_code", error_description: "The code passed is incorrect or expired." });
  }
  if (path === "/crtsh") return send(200, crt());
  if (path.startsWith("/repos/")) {
    if (req.headers.authorization !== "Bearer ghtest") return send(401, { message: "Bad credentials" });
    return github(req, res, path, body);
  }
  const cfm = path.match(/^\/client\/v4\/accounts\/ACC\/pages\/projects\/ahnafakil(\/deployments|\/domains)?$/);
  if (cfm) {
    if (req.headers.authorization !== "Bearer cftest") return send(403, { success: false, errors: [{ code: 10000, message: "Authentication error" }] });
    return send(200, { success: true, errors: [], messages: [], result: cfRoutes[cfm[1] || ""]() });
  }
  send(404, { message: "not found" });
}).listen(PORT, () => console.log(`mock services on :${PORT}`));
