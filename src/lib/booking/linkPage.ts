// Server plumbing shared by /book/{slug} and /book/s/{slug}: slug check, parallel fetch, notice states, status and headers,
// photo pinning, CSP image origins, the two JSON-LD blocks. What differs between the pages is in a LinkKind.
import type { AstroGlobal } from "astro";
import { t } from "../../i18n/t";
import { breadcrumbList, profileBusiness } from "../jsonld";
import { imgOriginsFor } from "../mediaOrigin";
import { bookingConfig, type BookingConfig } from "./config";
import { addressLine, fitDescription, parseSort } from "./format";
import { iconUrls } from "./icons";
import { fetchCategoryIcons, fetchMasterInfo, fetchReviewsFirstPage, fetchSalonInfo, type InfoResult } from "./info";
import { imageOrigins, noticeResponse, okResponse } from "./respond";
import { isValidSlug } from "./slug";
import { pinMasterPhotos, pinSalonPhotos, type MasterInfo, type ReviewItem, type SalonInfo } from "./types";

type NoticeKey = "notFound" | "unbookable" | "salonUnbookable" | "unavailable" | "retired";
interface Notice { title: string; text?: string; metaTitle: string; status: number; cta?: { href: string; label: string }; retryAfter?: number }

interface LinkKind<I extends MasterInfo | SalonInfo> {
  fetch(cfg: BookingConfig, slug: string, ip?: string): Promise<InfoResult<I>>;
  reviews: "master" | "salon";
  /** The page's path without the slug. */
  path: string;
  pin(info: I, origins: readonly string[]): I;
  photos(info: I): (string | null)[];
  /** The profile exists but cannot be shown. */
  closed(info: I): boolean;
  closedNotice: NoticeKey;
}

export const MASTER_LINK: LinkKind<MasterInfo> = {
  fetch: fetchMasterInfo,
  reviews: "master",
  path: "/book/",
  pin: pinMasterPhotos,
  photos: (i) => [i.avatarUrl, ...i.portfolio],
  closed: (i) => !i.bookable,
  closedNotice: "unbookable",
};

export const SALON_LINK: LinkKind<SalonInfo> = {
  fetch: fetchSalonInfo,
  reviews: "salon",
  path: "/book/s/",
  pin: pinSalonPhotos,
  photos: (i) => [i.avatarUrl, i.coverImageUrl, ...i.portfolio, ...i.masters.map((m) => m.avatarUrl)],
  closed: (i) => !i.bookable || i.masters.length === 0,
  closedNotice: "salonUnbookable",
};

export async function loadLinkPage<I extends MasterInfo | SalonInfo>(astro: AstroGlobal, kind: LinkKind<I>) {
  const slug = astro.params.slug;
  const cfg = bookingConfig();
  const ip = astro.request.headers.get("cf-connecting-ip") ?? undefined;
  const sort = parseSort(astro.url.searchParams.get("sort"));
  // The profile and (for a non-default sort) page 0 of the chosen sort are independent calls: fetched in parallel.
  const [result, sortedReviews, icons] = isValidSlug(slug)
    ? await Promise.all([kind.fetch(cfg, slug, ip), sort !== "NEWEST" ? fetchReviewsFirstPage(cfg, kind.reviews, slug, sort, ip) : Promise.resolve(null), fetchCategoryIcons(cfg, { self: astro.url.origin, waitUntil: (pr) => (astro.locals as { cfContext?: { waitUntil(p: Promise<unknown>): void } }).cfContext?.waitUntil(pr) })])
    : ([{ kind: "not-found" } as const, null, {}] as const);

  const home = { href: "/", label: t("book.notice.home") };
  const retry = { href: astro.url.pathname, label: t("book.notice.unavailable.cta") };
  const pick = (k: NoticeKey) => ({ title: t(`book.notice.${k}.title`), text: k === "retired" ? undefined : t(`book.notice.${k}.text`), metaTitle: t(`book.notice.${k}.metaTitle`) });
  let notice: Notice | null = null;
  if (result.kind === "not-found") notice = { ...pick("notFound"), status: 404, cta: home };
  else if (result.kind === "gone") notice = { ...pick("retired"), status: 410, cta: home }; // BOOKING_LINK_RETIRED: the link was replaced
  else if (result.kind === "rate-limited") notice = { ...pick("unavailable"), status: 429, retryAfter: result.retryAfter, cta: retry };
  else if (result.kind === "unavailable") notice = { ...pick("unavailable"), status: 503, retryAfter: result.retryAfter, cta: retry };
  else if (kind.closed(result.data)) notice = { ...pick(kind.closedNotice), status: 200 };

  if (notice) noticeResponse(astro.response, notice.status, notice.retryAfter);
  // An unknown slug (the backend's 404) may be answered from the edge for a few seconds so a probe loop stays off the backend. Internal header, stripped by the middleware.
  if (result.kind === "not-found" && isValidSlug(slug)) astro.response.headers.set("X-Beautica-Neg-Ttl", "15");
  const info = result.kind === "ok" && !notice ? kind.pin(result.data, imgOriginsFor(cfg)) : null;
  if (info && result.kind === "ok") okResponse(astro.response, cfg, result.ttl, imageOrigins([...kind.photos(info), ...iconUrls(icons)], imgOriginsFor(cfg)), { noindexFollow: sort !== "NEWEST" });

  const reviews: ReviewItem[] = info ? (sortedReviews ?? info.latestReviews) : [];
  const canonical = `${(astro.site as URL).origin}${kind.path}${slug}`;
  return { slug: slug ?? "", cfg, sort, icons, info, notice, reviews, canonical };
}

/** The business and breadcrumb blocks. Rating and reviews are in them only because the reviews tab renders them (first 5). */
export function linkPageJsonLd(p: {
  canonical: string;
  info: MasterInfo | SalonInfo;
  name: string;
  image: string | null;
  about: string | null;
  offers: { name: string; priceFrom?: number }[];
  reviews: ReviewItem[];
}) {
  const { info } = p;
  return [
    profileBusiness({
      url: p.canonical,
      name: p.name,
      image: p.image,
      description: p.about ? fitDescription(p.about, 300) : null,
      address: { locality: info.city, region: info.region, street: addressLine(info.street, info.buildingNo) },
      offers: p.offers,
      rating: info.avgRating !== null && info.reviewCount > 0 ? { value: Math.round(info.avgRating * 10) / 10, count: info.reviewCount } : null,
      reviews: (info.reviewCount > 0 ? p.reviews : []).map((r) => ({ author: r.clientDisplayName, rating: r.rating, text: r.comment, published: r.createdAt })),
    }),
    breadcrumbList([{ name: t("book.master.crumbHome"), url: `${new URL(p.canonical).origin}/` }, { name: p.name, url: p.canonical }]),
  ];
}
