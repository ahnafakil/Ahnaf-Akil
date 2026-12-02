// Local test double for Netlify Identity + the Netlify API (used to exercise the Studio functions offline).
// Run: node tools/mock-netlify-server.mjs   (listens on :9100)
import http from "node:http";
const now = Date.now();
const iso = (ms) => new Date(now - ms).toISOString();
const routes = {
  "/identity/user": () => ({ id: "u1", email: "owner@example.com" }),
  "/api/v1/sites/S/forms": () => [{ id: "F", name: "contact" }],
  "/api/v1/forms/F/submissions": () => [
    { id: "s2", created_at: iso(3600e3), data: { name: "Test Visitor", email: "v@example.com", subject: "Hello", message: "Line one\nLine two", ip: "1.2.3.4" } },
    { id: "s1", created_at: iso(86400e3), data: { name: "Earlier Person", email: "e@example.com", subject: "Hi", message: "Older message" } },
  ],
  "/api/v1/sites/S": () => ({ name: "ahnafakil", url: "http://ahnafakil.netlify.app", ssl_url: "https://ahnafakil.netlify.app", state: "current", custom_domain: "ahnafakil.com", domain_aliases: ["www.ahnafakil.com"], force_ssl: true, build_settings: { repo_url: "https://github.com/ahnafakil/Ahnaf-Akil" } }),
  "/api/v1/sites/S/deploys": () => [{ id: "d1", state: "ready", created_at: iso(3600e3), deploy_time: 40, title: "Test deploy", branch: "main", commit_ref: "abcdef1234", context: "production" }],
  "/api/v1/sites/S/ssl": () => ({ state: "issued", domains: ["ahnafakil.com"], expires_at: new Date(now + 60 * 86400e3).toISOString() }),
};
// --- minimal GitHub Git Data API (used to test publishing). Commits are written to MOCK_GIT_OUT (default /tmp/mock-git-out).
import fs from "node:fs";
import nodePath from "node:path";
const OUT = process.env.MOCK_GIT_OUT || "/tmp/mock-git-out";
const blobs = new Map(); const trees = new Map(); const commits = new Map();
let head = "c0"; commits.set("c0", { tree: { sha: "t0" } }); trees.set("t0", []);
async function github(req, res, path) {
  const m = path.match(/^\/repos\/([^/]+\/[^/]+)\/git\/(.*)$/);
  if (!m) { res.writeHead(404); return res.end("{}"); }
  const [, , rest] = m;
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (req.method === "GET" && rest.startsWith("ref/heads/")) return send(200, { object: { sha: head } });
  if (req.method === "GET" && rest.startsWith("commits/")) return send(200, commits.get(rest.slice(8)) || {});
  if (req.method === "POST" && rest === "blobs") { const sha = "b" + blobs.size; blobs.set(sha, body); return send(201, { sha }); }
  if (req.method === "POST" && rest === "trees") { const sha = "t" + (trees.size); trees.set(sha, body.tree); return send(201, { sha }); }
  if (req.method === "POST" && rest === "commits") { const sha = "c" + commits.size; commits.set(sha, { tree: { sha: body.tree }, message: body.message, parents: body.parents }); return send(201, { sha }); }
  if (req.method === "PATCH" && rest.startsWith("refs/heads/")) {
    const c = commits.get(body.sha);
    for (const e of trees.get(c.tree.sha)) {
      const b = blobs.get(e.sha); const f = nodePath.join(OUT, e.path);
      fs.mkdirSync(nodePath.dirname(f), { recursive: true });
      fs.writeFileSync(f, b.encoding === "base64" ? Buffer.from(b.content, "base64") : b.content);
    }
    head = body.sha; return send(200, { ref: "ok" });
  }
  send(404, { message: "not found" });
}
http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path.startsWith("/repos/")) { if (req.headers.authorization !== "Bearer ghtest") { res.writeHead(401); return res.end("{}"); } return github(req, res, path); }
  const ok = req.headers.authorization === "Bearer testtoken" || req.headers.authorization === "Bearer t";
  if (!ok) { res.writeHead(401); return res.end("{}"); }
  const r = routes[path];
  if (!r) { res.writeHead(404); return res.end("{}"); }
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(r()));
}).listen(9100, () => console.log("mock netlify on :9100"));
