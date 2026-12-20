// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import sitemap from "@astrojs/sitemap";
import { resolve } from "node:path";
import { sitemapLastmod } from "./src/lib/seoDates.ts";

// Build-time override of src/data/ios-app.json (only scripts/build-ios-fixture.mjs sets it, to a temp file); unset = the real file, unchanged.
const iosAppConfig = process.env.BEAUTICA_IOS_APP_CONFIG;
// Never in a CI / Workers build unless the fixture script says so: a stray variable must not ship an unreviewed appStoreId.
if (iosAppConfig && (process.env.CI || process.env.WORKERS_CI) && process.env.BEAUTICA_IOS_FIXTURE_BUILD !== "1")
  throw new Error("BEAUTICA_IOS_APP_CONFIG is set in a CI build: it is only for scripts/build-ios-fixture.mjs. Unset it.");

// Static by default, deployed as a Cloudflare Worker with static assets (wrangler.jsonc, Workers Builds).
// SSR routes (/book/{slug}, phase 008) only need `export const prerender = false`.
export default defineConfig({
  site: "https://beautica.app",
  output: "static",
  trailingSlash: "never",
  // Static site, no Astro sessions: without this the Cloudflare adapter adds an id-less SESSION KV binding
  // that makes `wrangler preview` / Workers Builds fail with code 10021.
  session: false,
  // Astro's built-in origin check answers 403 before user middleware (no security/no-store headers); src/middleware.ts
  // does the same check and adds the headers.
  security: { checkOrigin: false },
  build: { format: "file", inlineStylesheets: "always" },
  // Never inline module scripts into the HTML (CSP: no inline scripts, README D8); they ship as /_astro/*.js.
  vite: {
    build: { assetsInlineLimit: 0 },
    resolve: iosAppConfig ? { alias: [{ find: /^(?:\.{1,2}\/)+(?:.*\/)?data\/ios-app\.json$/, replacement: resolve(iosAppConfig) }] } : {},
  },
  adapter: cloudflare({ imageService: "compile" }),
  integrations: [
    sitemap({
      // Real content dates only (src/lib/seoDates.ts), never the build time.
      serialize: (item) => {
        const lastmod = sitemapLastmod(item.url);
        return lastmod ? { ...item, lastmod } : item;
      },
      // 404, the token-route shells (/l/*) and the wizard fragment (/book-steps/*) must never reach the sitemap.
      filter: (page) => !/\/404$/.test(page) && !/\/l\//.test(page) && !/\/book-steps\//.test(page) && !/\/admin(\/|$)/.test(page),
    }),
  ],
  i18n: {
    defaultLocale: "uk",
    locales: ["uk"],
    routing: { prefixDefaultLocale: false },
  },
});
