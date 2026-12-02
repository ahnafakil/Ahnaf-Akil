// Commit several files to the GitHub repo as ONE commit (Git Data API), so a photo post with
// 6 pictures triggers a single Netlify deploy. Needs env: GITHUB_TOKEN (fine-grained token with
// "Contents: read & write" on this repo only), GITHUB_REPO ("owner/name"), optional GITHUB_BRANCH (default "main").
export function githubConfig() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";
  const base = (process.env.GITHUB_API_BASE || "https://api.github.com").replace(/\/$/, ""); // overridable for local tests
  return { configured: Boolean(token && repo && /^[\w.-]+\/[\w.-]+$/.test(repo)), token, repo, branch, base };
}

async function gh(cfg, path, init = {}) {
  const res = await fetch(`${cfg.base}/repos/${cfg.repo}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "ahnafakil-studio",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const err = new Error(`GitHub ${res.status} on ${init.method || "GET"} ${path}: ${data?.message || text.slice(0, 120)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function commitFiles(cfg, files, message) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(cfg, `/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
    const parent = ref.object.sha;
    const parentCommit = await gh(cfg, `/git/commits/${parent}`);
    const tree = [];
    for (const f of files) {
      const isText = typeof f.content === "string";
      const blob = await gh(cfg, "/git/blobs", {
        method: "POST",
        body: JSON.stringify({ content: isText ? f.content : f.content.toString("base64"), encoding: isText ? "utf-8" : "base64" }),
      });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await gh(cfg, "/git/trees", { method: "POST", body: JSON.stringify({ base_tree: parentCommit.tree.sha, tree }) });
    const commit = await gh(cfg, "/git/commits", { method: "POST", body: JSON.stringify({ message, tree: newTree.sha, parents: [parent] }) });
    try {
      await gh(cfg, `/git/refs/heads/${encodeURIComponent(cfg.branch)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: false }) });
      return { sha: commit.sha, url: `https://github.com/${cfg.repo}/commit/${commit.sha}` };
    } catch (err) {
      if (err.status === 422 && attempt < 2) continue; // someone pushed in between: rebuild on the new head
      throw err;
    }
  }
}
