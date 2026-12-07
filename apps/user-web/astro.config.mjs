// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

// Final domain is still open (Ashish). Set SITE_URL in the Cloudflare Pages
// build settings once it is known; the preview domain is the fallback.
const site = process.env.SITE_URL || "https://sultanx-website.pages.dev";

export default defineConfig({
  site,
  trailingSlash: "ignore",
  i18n: {
    defaultLocale: "ar",
    locales: ["ar", "en"],
    routing: { prefixDefaultLocale: false },
  },
  integrations: [
    sitemap({
      filter: (page) => !page.includes("/admin"),
      i18n: { defaultLocale: "ar", locales: { ar: "ar", en: "en" } },
    }),
  ],
  build: { inlineStylesheets: "auto" },
});
