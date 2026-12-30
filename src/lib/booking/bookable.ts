// The one «can be booked» rule of both link pages (GST-125: the row buttons and the bottom button show together).
// The result is the ids of the services that get a button; empty = no booking on the page at all.
import type { MasterInfo, SalonInfo } from "./types";

export function bookableMasterServices(info: MasterInfo): Set<string> {
  return new Set(info.bookable ? info.services.map((s) => s.id) : []);
}

/** A salon service counts only when a LISTED master performs it: the wizard offers only those masters. */
export function bookableSalonServices(info: SalonInfo): Set<string> {
  if (!info.bookable) return new Set();
  const listed = new Set(info.masters.map((m) => m.masterId));
  const performed = new Set(info.serviceCoverage.filter((c) => c.masters.some((m) => listed.has(m.masterId))).map((c) => c.serviceId));
  return new Set(info.serviceCategories.flatMap((g) => g.services.map((s) => s.id)).filter((id) => performed.has(id)));
}
