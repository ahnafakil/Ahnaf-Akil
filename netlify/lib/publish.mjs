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
  imageBytes: 3_000_000, // per image after the browser has resized it
  totalBytes: 4_000_000, // all photos together (base64 adds a third; Netlify Functions cap request bodies at ~6 MB)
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

function sniffImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length > 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/**
 * Returns { message, files: [{ path, content: string|Buffer }], url, kind }.
 * `body` is the parsed JSON from the composer.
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
      const buf = Buffer.from(String(im?.data || ""), "base64");
      total += buf.length;
      if (!buf.length) throw new ValidationError(`Photo ${i + 1} is empty.`);
      if (buf.length > LIMITS.imageBytes) throw new ValidationError(`Photo ${i + 1} is too large.`);
      const ext = sniffImage(buf);
      if (!ext) throw new ValidationError(`Photo ${i + 1} is not a JPEG, PNG or WebP image.`);
      const alt = str(im.alt, LIMITS.alt, "Alt text");
      const name = `${base}-${i + 1}.${ext}`;
      files.push({ path: `src/photos/images/${name}`, content: buf });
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
