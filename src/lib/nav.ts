// The one tab list of the site header (phase 069, WEB-85): Головна, Клієнтам, Майстрам (і салонам), Поради, in this order.
// `current` marks the active tab (aria-current); legal pages pass nothing (no active tab).
import { t } from "../i18n/t";

export type SiteTab = "home" | "clients" | "masters" | "guides";
export interface SiteTabLink {
  href: string;
  label: string;
  /** The «і салонам» tail: shown from 600 px. */
  more?: string;
  current?: boolean;
}

export function siteTabs(current?: SiteTab): SiteTabLink[] {
  return [
    { href: "/", label: t("nav.home"), current: current === "home" },
    // TODO(070): { href: "/dlia-kliientiv", label: t("nav.clients"), current: current === "clients" } once the route exists (lychee stays green).
    { href: "/dlia-maistriv", label: t("nav.masters"), more: t("nav.mastersMore"), current: current === "masters" },
    { href: "/porady", label: t("guides.navGuides"), current: current === "guides" },
  ];
}
