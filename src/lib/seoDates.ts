// Sitemap <lastmod> source (phase 056): a real content date per route, never the build time (Google ignores
// a lastmod that changes on every build). Legal pages use the `updated` date of their frontmatter.
import { readdirSync, readFileSync } from "node:fs";

/** Date of the last copy change on `/`. Bump it when the landing text changes. */
export const HOME_LASTMOD = "2026-12-09";

/** Date of the last copy change on `/dlia-maistriv` (phase 059). */
export const B2B_LASTMOD = "2026-12-09";

/** Date of the last copy change on `/dlia-kliientiv` (phase 070). */
export const CLIENTS_LASTMOD = "2026-12-08";

const LEGAL: Record<string, string> = {
  "/privacy": "privacy",
  "/terms": "terms",
  "/delete-account": "delete-account",
  "/support": "support",
};

function legalUpdated(slug: string): string | undefined {
  const raw = readFileSync(new URL(`../content/legal/uk/${slug}.md`, import.meta.url), "utf8");
  return /^updated:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(raw)?.[1];
}

const GUIDES_DIR = new URL("../content/guides/uk/", import.meta.url);

/** `updated` of one guide (phase 064), or of the newest guide for the hub (`slug` undefined). */
function guideUpdated(slug?: string): string | undefined {
  const files = slug ? [`${slug}.md`] : readdirSync(GUIDES_DIR).filter((f) => f.endsWith(".md"));
  const dates = files
    .map((f) => {
      try {
        return /^updated:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(readFileSync(new URL(f, GUIDES_DIR), "utf8"))?.[1];
      } catch {
        return undefined;
      }
    })
    .filter((d): d is string => !!d);
  return dates.sort().at(-1);
}

/** `url` is the absolute sitemap URL; returns an ISO date or undefined for unknown routes. */
export function sitemapLastmod(url: string): string | undefined {
  const path = new URL(url).pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return HOME_LASTMOD;
  if (path === "/dlia-kliientiv") return CLIENTS_LASTMOD;
  if (path === "/dlia-maistriv") return B2B_LASTMOD;
  if (path === "/porady") return guideUpdated();
  const guide = /^\/porady\/([a-z0-9-]+)$/.exec(path);
  if (guide) return guideUpdated(guide[1]);
  const slug = LEGAL[path];
  return slug ? legalUpdated(slug) : undefined;
}
