// Typed JSON-LD builders (README § 9). Add new schema.org types here, never inline in pages.
export interface Crumb {
  name: string;
  /** Absolute URL. */
  url: string;
}

export interface OrganizationInput {
  name: string;
  /** Absolute site URL. */
  url: string;
  /** Absolute logo URL. */
  logo: string;
  /** Real public profiles only; omitted when empty. */
  sameAs?: string[];
  /** Other spellings of the brand name people search for; omitted when empty. */
  alternateName?: string[];
}

/** Ukrainian transliterations of "Beautica" (phase 056). Never used as the H1. */
export const BRAND_ALTERNATE_NAMES = ["Б'ютіка", "Бютіка"];

export function organization(o: OrganizationInput): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${o.url}#organization`,
    name: o.name,
    url: o.url,
    logo: o.logo,
    ...(o.alternateName && o.alternateName.length > 0 ? { alternateName: o.alternateName } : {}),
    ...(o.sameAs && o.sameAs.length > 0 ? { sameAs: o.sameAs } : {}),
  };
}

/** No SearchAction: the site has no search. */
export function webSite(o: { name: string; url: string; inLanguage: string }): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${o.url}#website`,
    name: o.name,
    url: o.url,
    inLanguage: o.inLanguage,
    publisher: { "@id": `${o.url}#organization` },
  };
}

/** Android app listing. No aggregateRating: there is no visible rating data yet. */
export function mobileApplication(o: { name: string; url: string; downloadUrl: string; inLanguage: string }): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "MobileApplication",
    "@id": `${o.url}#app`,
    name: o.name,
    url: o.url,
    operatingSystem: "ANDROID",
    applicationCategory: "LifestyleApplication",
    downloadUrl: o.downloadUrl,
    installUrl: o.downloadUrl,
    inLanguage: o.inLanguage,
    offers: { "@type": "Offer", price: "0", priceCurrency: "UAH" },
    publisher: { "@id": `${o.url}#organization` },
  };
}

/** A page of the site that is about the app (`about` references the `#app` node of the home page; nothing is duplicated). */
export function webPage(o: { siteUrl: string; url: string; name: string; description: string; inLanguage: string }): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${o.url}#webpage`,
    url: o.url,
    name: o.name,
    description: o.description,
    inLanguage: o.inLanguage,
    isPartOf: { "@id": `${o.siteUrl}#website` },
    about: { "@id": `${o.siteUrl}#app` },
  };
}

export function breadcrumbList(crumbs: Crumb[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.url,
    })),
  };
}

/** A guide article (phase 064). Author and publisher are the Beautica Organization (never a person). Dates are ISO `YYYY-MM-DD`. */
export function article(o: { siteUrl: string; url: string; headline: string; description: string; datePublished: string; dateModified: string; inLanguage: string; orgName: string }): Record<string, unknown> {
  const org = { "@type": "Organization", "@id": `${o.siteUrl}#organization`, name: o.orgName, url: o.siteUrl };
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${o.url}#article`,
    headline: o.headline,
    description: o.description,
    datePublished: o.datePublished,
    dateModified: o.dateModified,
    inLanguage: o.inLanguage,
    mainEntityOfPage: o.url,
    author: org,
    publisher: org,
  };
}

// ---- Booking-link pages (phases 008/009). Ratings and reviews only when they are visibly rendered on the page. ----
export interface ProfileOffer {
  name: string;
  /** "From" price in UAH; absent when the page only knows a display string. */
  priceFrom?: number;
}
export interface ProfileReview {
  author: string;
  rating: number;
  text: string | null;
  /** ISO date-time. */
  published: string;
}
export interface ProfileInput {
  /** Absolute canonical URL. */
  url: string;
  name: string;
  /** Absolute https image URL. */
  image?: string | null;
  description?: string | null;
  jobTitle?: string | null;
  address: { locality?: string | null; region?: string | null; street?: string | null };
  offers: ProfileOffer[];
  /** Only for a page that renders the reviews. */
  rating?: { value: number; count: number } | null;
  reviews?: ProfileReview[];
}

export function profileBusiness(p: ProfileInput): Record<string, unknown> {
  const a = p.address;
  const hasAddress = !!(a.locality || a.region || a.street);
  return {
    "@context": "https://schema.org",
    "@type": "HealthAndBeautyBusiness",
    "@id": `${p.url}#business`,
    name: p.name,
    url: p.url,
    ...(p.image ? { image: p.image } : {}),
    ...(p.description ? { description: p.description } : {}),
    ...(hasAddress
      ? {
          address: {
            "@type": "PostalAddress",
            addressCountry: "UA",
            ...(a.locality ? { addressLocality: a.locality } : {}),
            ...(a.region ? { addressRegion: a.region } : {}),
            ...(a.street ? { streetAddress: a.street } : {}),
          },
        }
      : {}),
    ...(p.offers.length > 0
      ? {
          makesOffer: p.offers.map((o) => ({
            "@type": "Offer",
            itemOffered: { "@type": "Service", name: o.name },
            ...(o.priceFrom !== undefined ? { priceSpecification: { "@type": "PriceSpecification", minPrice: o.priceFrom, priceCurrency: "UAH" } } : {}),
          })),
        }
      : {}),
    ...(p.rating && p.rating.count > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: p.rating.value, reviewCount: p.rating.count, bestRating: 5, worstRating: 1 } }
      : {}),
    ...(p.reviews && p.reviews.length > 0
      ? {
          review: p.reviews.map((r) => ({
            "@type": "Review",
            author: { "@type": "Person", name: r.author },
            reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
            ...(r.text ? { reviewBody: r.text } : {}),
            ...(r.published ? { datePublished: r.published } : {}),
          })),
        }
      : {}),
  };
}
