export default {
  name: "Ahnaf Akil",
  url: process.env.SITE_URL || "https://ahnafakil.com", // canonical origin used in meta tags, sitemap and RSS
  tagline: "Writing from Troy, Michigan",
  description: "The personal site and blog of Ahnaf Akil — writing from Troy, Michigan. Travel agent, founder of Nexify Travel Agency.",
  email: "aakil18@aol.com",
  locale: "en_US",
  nexifyUrl: "https://nexifyta.com",
  linkedinUrl: "https://www.linkedin.com/in/ahnafakil",
  twitterHandle: "@axki1_",
  year: new Date().getFullYear(),
  ogImage: "/assets/img/og-default.jpg",
  // Public profiles. Twitch is axkil_ (same handle as TikTok), confirmed from
  // /workspace/twitch_vod/uploads.json and VOD metadata (uploader_id / channel_name).
  social: [
    { id: "facebook",  name: "Facebook",  handle: "",          url: "https://www.facebook.com/share/1FbytMNxh4/" },
    { id: "instagram", name: "Instagram", handle: "@ahnafakil", url: "https://www.instagram.com/ahnafakil" },
    { id: "x",         name: "X",         handle: "@axki1_",    url: "https://x.com/axki1_" },
    { id: "linkedin",  name: "LinkedIn",  handle: "ahnafakil",  url: "https://www.linkedin.com/in/ahnafakil" },
    { id: "tiktok",    name: "TikTok",    handle: "@axkil_",    url: "https://www.tiktok.com/@axkil_" },
    { id: "twitch",    name: "Twitch",    handle: "axkil_",     url: "https://www.twitch.tv/axkil_" },
  ],
};
