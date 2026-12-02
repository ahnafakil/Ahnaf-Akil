// Applies to every Markdown file in src/posts
export default {
  layout: "layouts/post.njk",
  eleventyComputed: {
    permalink: (data) => `/blog/${data.page.fileSlug}/`,
    ogType: () => "article",
    ogImage: (data) => data.cover || undefined,
    ogImageAlt: (data) => (data.cover ? data.title : undefined),
    structuredData: (data) => {
      const origin = (data.site && data.site.url) || "https://ahnafakil.com";
      const url = new URL(`/blog/${data.page.fileSlug}/`, origin).href;
      return {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: data.title,
        description: data.description,
        datePublished: new Date(data.page.date).toISOString(),
        author: { "@type": "Person", name: "Ahnaf Akil", url: origin },
        mainEntityOfPage: url,
        url,
        image: new URL(data.cover || data.site.ogImage, origin).href,
      };
    },
  },
};
