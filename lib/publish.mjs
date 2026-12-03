// Turns a composer submission into repo files. Pure functions (no network) so they are easy to test.
import { TZ } from "./util.mjs";

export const LIMITS = {
  thought: 1000, // characters
  title: 160,
  description: 300,
  body: 100000,
  caption: 1000,
  attribution: 160,
  alt: 300,
  images: 12,
  imageBytes: 2_000_000, // per image after the browser has resized it (~2.7 MB base64 request, ~5 ms CPU)
  totalBytes: 4_000_000, // all photos in one post (each photo is its own upload request, so no request carries all 4 MB)
};

export class ValidationError extends Error {}

const str = (v, max, name) => {
  const s = String(v ?? "").replace(/\r\n/g, "\n").trim();
  if (s.length > max) throw new ValidationError(`${name} is too long (max ${max} characters).`);
  return s;
};

/** YAML double-quoted scalar. JSON strings are valid YAML, so this is safe for any text. */
const q = (s) => JSON.stringify(s);

export function slugify(text, max = 48) {
  const s = String(text || "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/g, "");
  return s || "untitled";
}

/** { ymd: "2026-12-02", hms: "133045" } in the owner's (Detroit) time. */
export function stamp(date = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(date).map((x) => [x.type, x.value])
  );
  return { ymd: `${p.year}-${p.month}-${p.day}`, hms: `${p.hour}${p.minute}${p.second}` };
}

// Base64 helpers that never decode the whole image (keeps Worker CPU low: a 4 MB photo post
// is passed to GitHub as the same base64 string the browser sent).
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Decoded byte length of a base64 string, without decoding it. */
export function base64Size(b64) {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return (b64.length / 4) * 3 - pad;
}
function sniffImage(b64) {
  let head;
  try { head = atob(b64.slice(0, 16)); } catch { return null; } // first 12 bytes
  const b = (i) => head.charCodeAt(i);
  if (head.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "jpg";
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (head.slice(0, 4) === "RIFF" && head.slice(8, 12) === "WEBP") return "webp";
  return null;
}

/** Validate one base64 photo (as uploaded to /api/studio/publish/image). Returns { ext, size }. */
export function checkImage(b64, label = "Photo") {
  b64 = String(b64 || "").trim().replace(/^data:[^,]*,/, "");
  if (!b64) throw new ValidationError(`${label} is empty.`);
  // Cheap shape check (length + the first/last characters); GitHub rejects malformed base64 anyway.
  if (b64.length % 4 !== 0 || !B64.test(b64.slice(0, 64)) || !B64.test(b64.slice(-64))) throw new ValidationError(`${label} could not be read.`);
  const size = base64Size(b64);
  if (size > LIMITS.imageBytes) throw new ValidationError(`${label} is too large.`);
  const ext = sniffImage(b64);
  if (!ext) throw new ValidationError(`${label} is not a JPEG, PNG or WebP image.`);
  return { b64, ext, size };
}

/**
 * Returns { message, files: [{ path, content: string } | { path, base64: string } | { path, sha }], url, kind }.
 * `body` is the parsed JSON from the composer. Photos normally arrive as { sha, ext, size } of blobs
 * already uploaded one by one (keeps each Worker request small); inline { data } (base64) also works.
 */
export function buildPublish(body, now = new Date()) {
  const mode = body?.mode;
  const iso = now.toISOString();
  const { ymd, hms } = stamp(now);

  if (mode === "thought") {
    const text = str(body.text, LIMITS.thought, "Thought");
    if (!text) throw new ValidationError("Write something first.");
    const quote = Boolean(body.quote);
    const attribution = quote ? str(body.attribution, LIMITS.attribution, "Attribution") : "";
    const slug = `${ymd}-${hms}-${slugify(text.split(/\s+/).slice(0, 6).join(" "), 40)}`;
    const fm = [`date: ${iso}`];
    if (quote) fm.push("quote: true");
    if (attribution) fm.push(`attribution: ${q(attribution)}`);
    return {
      kind: "thought",
      message: `Thought: ${text.replace(/\s+/g, " ").slice(0, 60)}`,
      files: [{ path: `src/thoughts/${slug}.md`, content: `---\n${fm.join("\n")}\n---\n${text}\n` }],
      url: `/thoughts/${slug.slice(11)}/`, // Eleventy drops the YYYY-MM-DD prefix from the file name
    };
  }

  if (mode === "post") {
    const title = str(body.title, LIMITS.title, "Title");
    const text = str(body.body, LIMITS.body, "Post");
    if (!title) throw new ValidationError("A blog post needs a title. For a short note, use Thought.");
    if (!text) throw new ValidationError("Write the post body first.");
    const description = str(body.description, LIMITS.description, "Description");
    const seen = new Set();
    const tags = String(body.tags || "").split(",").map((t) => t.trim().slice(0, 40)).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 12);
    const draft = Boolean(body.draft);
    const slug = `${ymd}-${slugify(title)}`;
    const fm = [`title: ${q(title)}`, `date: ${iso}`];
    if (description) fm.push(`description: ${q(description)}`);
    fm.push(tags.length ? `tags: [${tags.map(q).join(", ")}]` : "tags: []");
    fm.push(`draft: ${draft}`);
    return {
      kind: "post",
      draft,
      message: `${draft ? "Draft post" : "Post"}: ${title}`,
      files: [{ path: `src/posts/${slug}.md`, content: `---\n${fm.join("\n")}\n---\n\n${text}\n` }],
      url: `/blog/${slug.slice(11)}/`,
    };
  }

  if (mode === "photo") {
    const images = Array.isArray(body.images) ? body.images : [];
    if (!images.length) throw new ValidationError("Add at least one photo.");
    if (images.length > LIMITS.images) throw new ValidationError(`Up to ${LIMITS.images} photos at a time.`);
    const caption = str(body.caption, LIMITS.caption, "Caption");
    const base = `${ymd}-${hms}`;
    const files = [];
    const entries = [];
    let total = 0;
    images.forEach((im, i) => {
      let ext, size, file;
      if (im?.sha != null) {
        if (!/^[0-9a-f]{40}$/.test(String(im.sha))) throw new ValidationError(`Photo ${i + 1} was not uploaded correctly.`);
        if (!["jpg", "png", "webp"].includes(im.ext)) throw new ValidationError(`Photo ${i + 1} is not a JPEG, PNG or WebP image.`);
        ext = im.ext; size = Number(im.size) || 0;
        file = { sha: String(im.sha) };
      } else {
        const c = checkImage(im?.data, `Photo ${i + 1}`);
        ext = c.ext; size = c.size;
        file = { base64: c.b64 };
      }
      total += size;
      const alt = str(im.alt, LIMITS.alt, "Alt text");
      const name = `${base}-${i + 1}.${ext}`;
      files.push({ path: `src/photos/images/${name}`, ...file });
      entries.push(`  - image: /photos/images/${name}\n    alt: ${q(alt || caption || "Photo")}`);
    });
    if (total > LIMITS.totalBytes) throw new ValidationError("These photos are too big to send at once. Try fewer.");
    const fm = [`date: ${iso}`];
    if (caption) fm.push(`caption: ${q(caption)}`);
    fm.push("images:", ...entries);
    files.push({ path: `src/photos/${base}.md`, content: `---\n${fm.join("\n")}\n---\n` });
    return {
      kind: "photo",
      message: `Photos: ${caption ? caption.replace(/\s+/g, " ").slice(0, 50) : `${images.length} new`}`,
      files,
      url: "/photos/",
    };
  }

  throw new ValidationError("Unknown mode.");
}
