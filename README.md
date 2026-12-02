# ahnafakil.com

Personal site centered on a blog. Built with [Eleventy](https://www.11ty.dev/) (Markdown → static HTML), hosted on Netlify, written through [Decap CMS](https://decapcms.org/) at `/admin/`.

## Build & run

```bash
npm install
npm run build      # outputs the finished site to _site/
npm start          # local dev server with live reload (also shows draft posts)
```

Netlify runs `npm run build` and publishes `_site/` (see `netlify.toml`).

## What's where

```
src/
  index.njk              Home: hero, latest posts, About, Contact
  about/index.njk        About page
  contact/index.njk      Contact page (Netlify Form)  + contact/thanks.njk
  blog/index.njk         /blog/ — all posts
  blog/tags.njk          /blog/tags/<tag>/ — one page per tag
  posts/*.md             The blog posts (one Markdown file each)
  posts/posts.11tydata.js  Post layout, URLs, social-preview + schema.org data
  feed.njk               /feed.xml (RSS)    sitemap.njk → /sitemap.xml    robots.njk → /robots.txt
  404.njk                Not-found page
  _includes/layouts/     base.njk (head/meta/nav/footer) and post.njk
  _includes/             post-item.njk (list card), headshot.njk (responsive photo)
  _data/site.js          Site-wide settings: URL, email, links
  assets/css/main.css    All styling (no JavaScript is needed to view the site)
  assets/img/            Headshot (WebP + JPEG), og-default.jpg (1200×630), uploads/ (CMS images)
  static/                favicon.ico/.svg, apple-touch-icon, manifest icons (copied to site root)
  admin/                 Decap CMS (index.html + config.yml)
tools/                   make-icons.sh (regenerate favicons/OG), check-site.py (link/meta checker)
eleventy.config.js       Build config, filters, draft handling
netlify.toml             Build command, headers, redirects
```

## Writing a post

1. Go to `https://ahnafakil.com/admin/` and log in.
2. **Blog posts → New post.** Fill in title, publish date, short description, optional cover image and tags, then the body (Markdown editor with a toolbar).
3. **Publish.** The CMS saves the post as `src/posts/<slug>.md` in GitHub; Netlify rebuilds in about a minute. The post then shows on `/blog/`, the home page, `/feed.xml` and `sitemap.xml`.

Tick **Draft** to keep a post off the site. You can also write a `.md` file by hand with this front matter:

```md
---
title: "My post"
date: 2026-12-10T09:00:00-05:00
description: "One or two sentences."
cover: /assets/img/uploads/my-photo.jpg   # optional
tags: [travel]                            # optional
draft: false
---
Post text in Markdown…
```

**Remove the sample post** (`src/posts/sample-post-placeholder.md`) once the first real post is up. It is clearly labelled as a sample on the site.

Tip: upload cover images at about 1600 px wide as JPG/WebP (a few hundred KB) so pages stay fast.

## Going live (checklist)

Nothing has been pushed or deployed from this folder. To launch:

1. **Push the code** to the GitHub repo (`ahnafakil/Ahnaf-Akil`, `main`). Old files (projects, resume, `post.html`, `CNAME`) are removed by this rebuild. `CNAME` is only for GitHub Pages; turn GitHub Pages off so it doesn't compete for the domain.
2. **Netlify site:** Add new site → Import from GitHub → pick the repo. Build settings come from `netlify.toml` (`npm run build`, publish `_site`).
3. **Domain:** Site configuration → Domain management → Add custom domain `ahnafakil.com`. The domain's nameservers already point at Netlify DNS, whose zone is currently empty, so Netlify creates the records for you when you attach the domain. If it asks you to add them manually, they are:
   - `ahnafakil.com` → `A` `75.2.60.5` (Netlify load balancer; confirm in the domain panel)
   - `www.ahnafakil.com` → `CNAME` `<your-site-name>.netlify.app`
   Then set `ahnafakil.com` as primary (www redirects to it) and turn on HTTPS (Let's Encrypt, automatic).
4. **CMS login (Identity + Git Gateway):** Decap's `git-gateway` backend needs Netlify Identity.
   - Site configuration → Identity → **Enable Identity**. Set registration to **Invite only**.
   - Identity → Services → **Enable Git Gateway** (connect GitHub when asked).
   - Identity → **Invite users** → invite `aakil18@aol.com`, open the email link, set a password. The link lands on `/#invite_token=…` and the site forwards it to `/admin/`.
   - Netlify lists Git Gateway as *deprecated for new setups* (it still works). If it ever misbehaves, switch `admin/config.yml` to the commented `github` backend, which needs a GitHub OAuth app linked in Netlify (Site configuration → Access & security → OAuth) and writers with push access to the repo.
5. **Contact form:** Netlify detects the form (`name="contact"`, `data-netlify="true"`, honeypot field) on the first deploy. Then: Forms → contact → **Form notifications → Add notification → Email** → `aakil18@aol.com`. Without that, messages are only saved in the Netlify dashboard. Send one test message after deploy.
6. **Optional:** set the env var `SITE_URL` in Netlify if the production URL ever differs from `https://ahnafakil.com` (used for canonical links, sitemap and RSS). Submit `https://ahnafakil.com/sitemap.xml` in Google Search Console.

## Design notes

- Fonts: Fraunces (headings, 400/600/400 italic) + Inter (400/500/600) from Google Fonts with `display=swap` and preconnect.
- All text/background pairs are WCAG AA (≥ 4.5:1); the exact ratios are in the comments at the top of `main.css`. axe-core reports no violations on any page.
- No JavaScript is needed for any content. The only inline script forwards Netlify Identity invite links to `/admin/`.
- Headshot: `akil-400/640/960.webp` (14–58 KB) with a 51 KB JPEG fallback, served via `<picture srcset>`.

## Supabase

This repo does not use Supabase (no client code, keys or config anywhere, including git history). If a Supabase project exists, it is not wired into this code.
