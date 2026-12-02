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
http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  const ok = req.headers.authorization === "Bearer testtoken" || req.headers.authorization === "Bearer t";
  if (!ok) { res.writeHead(401); return res.end("{}"); }
  const r = routes[path];
  if (!r) { res.writeHead(404); return res.end("{}"); }
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(r()));
}).listen(9100, () => console.log("mock netlify on :9100"));
