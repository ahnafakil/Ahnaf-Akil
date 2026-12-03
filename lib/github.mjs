// Commit several files to the GitHub repo as ONE commit (Git Data API), so a photo post with
// 6 pictures triggers a single Cloudflare Pages build (Free plan: 500 builds/month).
// Env (Pages secrets): GITHUB_TOKEN (fine-grained token, "Contents: Read and write" on this repo only),
// GITHUB_REPO ("owner/name"), optional GITHUB_BRANCH (default "main").
// GITHUB_API_BASE is only for local tests (points at tools/mock-services.mjs).
export function githubConfig(env = {}) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || "main";
  const base = (env.GITHUB_API_BASE || "https://api.github.com").replace(/\/$/, "");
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

/**
/**
 * One blob: { content } for text (UTF-8) or { base64 } for binary (already base64, straight from the
 * browser, so the Worker never decodes/re-encodes megabytes of image data).
 */
export async function createBlob(cfg, f) {
  const body = f.base64 != null
    ? `{"content":"${f.base64}","encoding":"base64"}` // base64 is JSON-safe; skip JSON.stringify on MBs
    : JSON.stringify({ content: f.content, encoding: "utf-8" });
  return (await gh(cfg, "/git/blobs", { method: "POST", body })).sha;
}

/** files: [{ path, content } | { path, base64 } | { path, sha }] (sha = a blob uploaded earlier with createBlob). */
export async function commitFiles(cfg, files, message) {
  // Upload the blobs once; only the tree/commit/ref steps are retried if the branch moved.
  const tree = [];
  for (const f of files) {
    const sha = f.sha || (await createBlob(cfg, f));
    tree.push({ path: f.path, mode: "100644", type: "blob", sha });
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(cfg, `/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
    const parent = ref.object.sha;
    const parentCommit = await gh(cfg, `/git/commits/${parent}`);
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
