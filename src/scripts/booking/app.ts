// The guest booking island (phase 009). Vanilla TS, no router: one screen visible at a time, the step kept in history.state so
// the back button works, the URL never changes. Secrets live in memory only: the guest token, the name and the phone are never
// written to storage, URLs, logs or analytics.
import { addressLine, formatDuration, formatPriceFrom, pluralServices } from "../../lib/booking/format";
import { formatPhoneGrouped, nationalDigits } from "../../lib/phone";
import { WINDOW_DAYS, addDays, dayLong, dayShort, daysBetween, inWindow, kyivDay, kyivTime, kyivToday, maxMonthOffset, monthLabel, monthView, partOfDay, weekdayMon0, weekdayShort, type Part } from "./calendar";
import { currentEnv, detectOtpSmsFormat } from "./otp-format";
import { cancelPath, cancelToken, createBooking, getAvailability, getBookableDays, sendOtp, verifyOtp, type Fail, type Result, type Slot, type TelegramAvailability } from "./api";
import { mountTurnstile, type Widget } from "./turnstile";
import { closeRounded, errorOutline, expandMoreRounded, schedule } from "../../lib/icons/materialPaths";
import { track } from "../track";
import { mountReminders } from "./reminder-channel";
import { hydrateIcons } from "./icons";
import { cleanComment, cleanName, typingComment, typingName } from "../../lib/booking/text.ts";
import type { Core, RecapView, SalonFlow, Svc } from "./salon";
import { createLedger, markPending, mayExist } from "./uncertain";
import type { SalonInfo } from "../../lib/booking/types";
import { el, lrow } from "./recap-row";
import { showBookingUrl } from "./booking-url";
import "../../styles/calendar-button.css"; // the «Додати в календар» chooser (phase 032: moved out of book-flow.css)
import "../../styles/book-flow.css"; // step styles ship with the island: the profile pages do not carry them

type Step = "profile" | "services" | "masters" | "date" | "time" | "contact" | "otp" | "confirm" | "done";
type Strings = Record<string, string>;

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector<T>(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T[] => [...root.querySelectorAll<T>(sel)];
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));

function icon(path: string, stroke = false): string {
  return `<svg class="mi${stroke ? " stroke" : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}"></path></svg>`;
}
/**
 * Adopts the steps, then wires them. Master link: the server-rendered steps sit in a <template> (no DOM until the visitor opens the flow).
 * Salon link: the page carries none of it; the steps are the static fragment /book-steps/salon and the catalogue / masters come from the
 * salon info, both fetched here (in parallel with the wizard module). Rejects when they cannot be loaded.
 */
export async function initBooking(root: HTMLElement): Promise<{ open(serviceId?: string): void }> {
  const api = root.dataset.api ?? "";
  const slug = root.dataset.slug ?? "";
  const salonMode = root.dataset.mode === "salon";
  let salonInfo: SalonInfo | null = null;
  let salonMod: typeof import("./salon") | null = null;
  if (salonMode) {
    const si = await import("./salon-info");
    const [html, info, mod] = await Promise.all([si.loadSteps(), si.loadSalonInfo(api, slug, si.imgOriginsOf(root)), import("./salon")]);
    if (!html || !info) throw new Error("salon wizard: steps or info unavailable");
    const tmp = document.createElement("template");
    tmp.innerHTML = html; // our own static asset (same origin), never user data
    root.append(tmp.content);
    salonInfo = info;
    salonMod = mod;
    mod.buildCatalogue(root, info);
    hydrateIcons(root);
  } else {
    const tpl = document.getElementById("book-steps") as HTMLTemplateElement | null;
    if (tpl) {
      root.append(tpl.content);
      tpl.remove();
      hydrateIcons(root);
    }
  }
  // Server category icons of the services step, the only step that has them (both link pages): same probe and bundled fallback as the
  // profile's list. Scoped to the step, so early booking intent does not fetch the profile's icons ahead of their own deferral.
  const list = root.querySelector<HTMLElement>("#svc-list");
  const remote = list?.querySelectorAll<HTMLElement>(".ai[data-remote]:not([data-ready])");
  if (remote?.length)
    void import("./icon-probe").then((m) => m.probeRemote(list!), () => {
      remote.forEach((e) => (e.dataset.src = e.dataset.fallback)); // the probe script did not load: bundled icons
      hydrateIcons(list!);
    });
  const siteKey = root.dataset.siteKey ?? "";
  const policy = root.dataset.policy ?? "";
  const salonName = root.dataset.salon ?? "";
  const city = root.dataset.city ?? "";
  const masterName = root.dataset.master ?? "";
  const address = root.dataset.address ?? "";
  const note = root.dataset.note ?? "";
  const S: Strings = JSON.parse($("#book-i18n").textContent ?? "{}");
  const services: Svc[] = $$("#svc-list [data-id]").map((b) => ({ id: b.dataset.id!, name: b.dataset.name!, ...(b.dataset.display ? { display: b.dataset.display } : {}), minutes: Number(b.dataset.min), price: Number(b.dataset.price), ...(salonMode ? { label: b.dataset.label } : {}) }));
  const today = kyivToday();
  const maxOffset = maxMonthOffset(today);

  const st = {
    step: "profile" as Step,
    picked: new Set<string>(),
    expanded: false,
    month: 0,
    day: null as string | null,
    slot: null as Slot | null,
    slots: [] as Slot[],
    /** Bookable days per service selection (key = ordered ids): date -> working. Absent = unknown = enabled (fallback on any failure). */
    workDays: new Map<string, Map<string, boolean>>(),
    guestToken: null as string | null,
    phone: "", // +380XXXXXXXXX
    busy: false,
    done: false,
    /** Salon: at least one master is booked already (the rest can still be retried; the earlier ones are never repeated). */
    partial: false,
    /** Master link: a booking request of unknown outcome exists. Only the confirm step stays reachable and its slot is frozen (see uncertain.ts). */
    frozen: false,
  };
  const unsure = createLedger(); // master link: key ""
  let widget: Widget | null = null;
  let cooldown = 0;
  let cooldownTimer = 0;
  let otpRearm = 0; // pending WebOTP re-arm timer
  let otpAbort: AbortController | undefined; // WebOTP request of the current OTP step
  let conflictPending = false; // set when the booking answered 409: the time step re-opens with its message

  /** Salon mode (phase 016): the wizard module, loaded only on the salon link page. */
  let salon: SalonFlow | null = null;
  const picked = (): Svc[] => services.filter((s) => st.picked.has(s.id));
  /** The services of the page being filled in: the master's own (master link) or the services assigned to the current master (salon). */
  const chosen = (): Svc[] => (salon ? salon.services() : picked());
  const apiIds = (): string[] => (salon ? salon.apiIds() : chosen().map((s) => s.id));
  const totals = (list: Svc[] = chosen()) => ({ n: list.length, minutes: list.reduce((a, s) => a + s.minutes, 0), price: list.reduce((a, s) => a + s.price, 0) });
  const priceText = (s: Svc) => s.label || formatPriceFrom(s.price);
  const endIso = () => st.slot?.endsAt ?? "";

  // ------------------------------------------------------------------ navigation
  const screens = $$("[data-screen]", root);
  /** The service row button the flow was opened from: the profile returns to it (phase 088). */
  let returnTo: HTMLElement | null = null;
  function show(step: Step): void {
    st.step = step;
    st.expanded = false; // every step starts with the service list closed
    if (step !== "otp") stopWebOtp();
    for (const s of screens) s.hidden = s.dataset.screen !== step;
    window.scrollTo(0, 0);
    if (step === "profile" && returnTo) {
      returnTo.scrollIntoView({ block: "center" });
      returnTo.focus({ preventScroll: true });
    }
    const heading = $<HTMLElement>("[data-step-heading]", screens.find((s) => s.dataset.screen === step)!);
    // Moved to the step heading so a screen reader announces the new step (the heading has tabindex -1).
    if (step !== "profile" && heading) heading.focus({ preventScroll: true });
  }
  // The salon wizard repeats date / time once per master: the master index travels in the history state with the step.
  const mIndex = () => salon?.index() ?? 0;
  function go(step: Step, push = true): void {
    // Salon: contact and confirm never open while a master still to be booked has no time (the pager can skip one): their time step opens instead.
    if ((step === "contact" || step === "confirm") && salon?.openUntimed()) step = "time";
    // A changed number needs its own code. Checked here, not on each keystroke: the same number typed again keeps the token.
    else if (step === "confirm" && e164() !== st.phone) step = "contact";
    if (push && (history.state?.bk !== step || (history.state?.mi ?? 0) !== mIndex())) history.pushState({ bk: step, mi: mIndex() }, "", location.href);
    show(step);
    onEnter(step);
  }
  /** A booking request is running (master link or salon wizard): Back does nothing until it is answered (phase 088 D14). No redraw: submit() is writing to the cards. */
  const sending = () => $("#cta-confirm").hasAttribute("aria-busy"); // set for the booking request only, not for an SMS code request
  /** May this step open with the current choice? Contact, code and confirm need a chosen time for the current services. */
  const ready = (step: Step): boolean => step === "profile" || step === "services" || ((step !== "otp" && step !== "confirm") || e164() === st.phone) && (salon ? salon.ready(step) : !!st.picked.size && (step === "date" || step === "time" || !!st.slot));
  window.addEventListener("popstate", (e) => {
    if (st.done) return void go("done", false); // a finished booking never returns to a step that could submit again
    if (sending()) return;
    let step = (e.state?.bk as Step | undefined) ?? "profile";
    // Some masters are booked already: only their still-open time pages and the confirm step stay reachable (nothing is booked twice).
    if (st.partial && !["confirm", "date", "time"].includes(step)) step = "confirm";
    if (st.frozen) step = "confirm"; // a request of unknown outcome: no other time can be picked, nothing else to go back to
    // A step that is no longer valid is skipped (the profile always is valid). Never once something is booked or may be: older entries all mean «confirm» there.
    if (!st.partial && !st.frozen && !ready(step)) return history.back();
    if (salon && typeof e.state?.mi === "number") salon.setMaster(e.state.mi);
    if (salon?.settled()) step = "confirm";
    go(step, false);
  });
  // A reload keeps history.state but not the in-memory choices: always restart on the profile.
  if (history.state?.bk) history.replaceState(null, "", location.href);
  for (const b of $$("[data-back]", root)) b.addEventListener("click", () => {
    if (sending()) return;
    if (history.state?.bk) history.back();
    else go("profile", false);
  });

  function onEnter(step: Step): void {
    if (step === "services") renderShelf("services");
    if (step === "masters") salon?.renderMasters();
    if (step === "date") {
      salon?.strips();
      renderCalendar();
      renderShelf("date");
      void loadWorkingDays();
      // Salon: the next master's days are fetched now, so their calendar is already grey where it should be when it opens.
      const nx = salon?.next();
      if (nx) void fetchDays(nx.masterId, nx.ids, nx.month);
    }
    if (step === "time") {
      salon?.strips();
      void loadSlots(conflictPending);
      conflictPending = false;
    }
    if (step === "contact") void ensureWidget();
    if (step === "otp") {
      $("#otp-phone").textContent = formatPhoneGrouped(st.phone);
      hideBanners();
      setOtp("");
      $("#otp").classList.remove("invalid");
      paintCooldown();
      syncOtpButton();
      otpInput.focus({ preventScroll: true });
    }
    if (step === "confirm") renderConfirm();
  }


  // ------------------------------------------------------------------ shelf (the one-line bottom card, phase 100)
  const card = () => root.querySelector<HTMLElement>(`[data-screen="${st.step}"] .slim`);
  /** Opens / closes the service list in place (the card is not rebuilt: keyboard and screen reader keep their place). */
  function setOpen(on: boolean): void {
    st.expanded = on;
    const bar = card();
    const panel = bar?.querySelector<HTMLElement>(".panel");
    bar?.classList.toggle("open", !!panel && on);
    if (!panel) return;
    panel.hidden = !on;
    $(".sum", bar!).setAttribute("aria-expanded", String(on));
    const list = $(".sel-list", panel);
    // A list that scrolls must be reachable by keyboard: the date and time lists have nothing else to focus.
    if (on && list.scrollHeight > list.clientHeight) {
      list.tabIndex = 0;
      list.setAttribute("role", "group");
      list.setAttribute("aria-label", S.shelfTitle!);
    }
  }
  // Not a dialog: a tap or focus outside the card closes the list and still does its own job (iOS sends no click for a tap on empty space).
  const closeOutside = (e: Event) => {
    if (st.expanded && !card()?.contains(e.target as Node)) setOpen(false);
  };
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);

  function renderShelf(step: "services" | "date" | "time"): void {
    const bar = $(`[data-sb="${step}"]`, root);
    const box = $("[data-sb-summary]", bar);
    const cta = $<HTMLButtonElement>(`#cta-${step}`);
    const list = step === "services" ? picked() : chosen();
    const t = totals(list);
    const refocus = box.contains(document.activeElement);
    box.replaceChildren();
    if (!t.n) {
      st.expanded = false;
      box.append(el("p", "t-fb muted centered prompt", S.chooseAtLeast));
    } else {
      // Salon, services step: the prices are salon-wide ranges, so there is no sum; the master pages show their own subtotal.
      const noSum = salon && step === "services";
      const count = pluralServices(t.n);
      const length = formatDuration(t.minutes);
      const price = formatPriceFrom(t.price);
      const sum = el("button", "sum");
      sum.type = "button";
      sum.addEventListener("click", () => setOpen(!st.expanded));
      const l1 = el("span", "l1");
      l1.innerHTML = icon(expandMoreRounded);
      l1.prepend(el("span", "sr-only", `${S.shelfTitle}: `), el("span", "t-price-md", noSum ? count : price));
      const timed = step === "time" && st.day && st.slot;
      const l2 = el("span", timed ? "l2 t-accent-11" : "l2 t-fb muted", timed ? "" : noSum ? length : `${count}, ${length}`);
      if (timed) l2.append(el("span", "sr-only", `${S.booking} `), `${dayShort(st.day!)} · `, el("span", "t", `${kyivTime(st.slot!.startsAt)}–${kyivTime(endIso())}`));
      sum.append(l1, l2);

      const selList = el("div", step === "services" ? "sel-list rm" : "sel-list");
      for (const s of list) {
        const entry = el("div", "sel-entry");
        const top = el("div", "top");
        top.append(el("span", "t-strong ellipsis", s.display ?? s.name), el("span", "t-accent-12", priceText(s)));
        if (step === "services") {
          const x = el("button", "xbtn");
          x.type = "button";
          x.setAttribute("aria-label", fmt(S.remove, { name: s.display ?? s.name }));
          x.innerHTML = icon(closeRounded);
          x.addEventListener("click", () => toggle(s.id, false));
          top.append(x);
        }
        const dur = el("span", "dur t-fb muted");
        dur.innerHTML = `${icon(schedule)}${formatDuration(s.minutes)}`;
        entry.append(top, dur);
        selList.append(entry);
      }
      const total = el("div", "total");
      total.append(el("span", "t-strong", S.total), el("span", "t-fb muted", length), el("span", "sp"), ...(noSum ? [] : [el("span", "t-price-md", price)]));
      const panel = el("div", "panel");
      panel.append(el("p", "t-section", S.shelfTitle), selList, el("div", "rule"), total);
      box.append(sum, panel);
    }
    setOpen(st.expanded);
    cta.disabled = step === "services" ? !t.n : step === "date" ? !st.day : !st.slot;
    if (step === "time") salon?.ctaLabel();
    if (refocus) (box.querySelector<HTMLElement>(".sum") ?? $("[data-step-heading]", bar.parentElement!)).focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ services
  function toggle(id: string, on: boolean): void {
    const note = $("#cap-note");
    note.hidden = true;
    if (on && st.picked.size >= 10) {
      // The app's cap (phase 420): at most 10 services per visit; the note stays until the next change.
      note.textContent = fmt(S.cap, { count: 10 });
      note.hidden = false;
      return;
    }
    if (on) st.picked.add(id);
    else st.picked.delete(id);
    const tile = $(`#svc-list [data-id="${CSS.escape(id)}"]`);
    tile.setAttribute("aria-pressed", String(on));
    // A different service set means different slots: the chosen time is no longer valid.
    st.slot = null;
    st.slots = [];
    syncBadges();
    renderShelf("services");
    if (on) track("service_selected", { count: st.picked.size });
  }
  function syncBadges(): void {
    $$("#svc-list [data-cat-group]").forEach((g) => {
      const n = $$("[data-id][aria-pressed=true]", g).length;
      const badge = $("[data-sel-badge]", g);
      badge.hidden = n === 0;
      $("[data-sel-n]", badge).textContent = String(n);
    });
  }
  for (const tile of $$("#svc-list [data-id]")) tile.addEventListener("click", () => toggle(tile.dataset.id!, tile.getAttribute("aria-pressed") !== "true"));
  $("#cta-services").addEventListener("click", () => picked().length && go(salonMode ? "masters" : "date"));
  $("#cta-masters")?.addEventListener("click", () => salon?.commit() && go("date"));

  // ------------------------------------------------------------------ date (MonthCalendar)
  $("#wk").replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map((d) => el("span", d >= 5 ? "we" : "", weekdayShort(d))));
  const daysKey = () => `${salon?.masterId() ?? ""}|${apiIds().join(",")}`;
  /** One request per (services, month window) for the whole session: in flight, answered or failed (a failure is forgotten so the next visit to the month asks again; meanwhile the UI stays all-enabled). */
  const daysRequests = new Map<string, Promise<void>>();
  /** Fetches the visible month's bookable days (window clamped to today ... today+730). Any failure leaves every date enabled. */
  /** Forget every cached answer about free times (after any booking attempt, a 409 says they were wrong). */
  function invalidateAvailability(): void {
    slotCache.clear();
    st.workDays.clear();
    daysRequests.clear();
  }
  /** Fetches one master's (or the master link's) bookable days for a month; the same request is never sent twice. */
  function fetchDays(masterId: string | undefined, ids: string[], month: number): Promise<void> {
    const key = `${masterId ?? ""}|${ids.join(",")}`;
    const v = monthView(today, month);
    const from = v.days[0] < today ? today : v.days[0];
    const lastDay = v.days[v.days.length - 1];
    const limit = addDays(today, WINDOW_DAYS);
    const to = lastDay > limit ? limit : lastDay;
    if (from > to) return Promise.resolve();
    const id = `${key}|${from}|${to}`;
    const pending = daysRequests.get(id);
    if (pending) return pending;
    const request = (async () => {
      const r = await getBookableDays(api, slug, from, to, ids, masterId);
      if (!r.ok) {
        daysRequests.delete(id); // a failed request is not remembered: the next visit to this month asks again
        return;
      }
      // Cached whatever the visitor has done meanwhile; only the render below is skipped when the answer is stale.
      const map = st.workDays.get(key) ?? new Map<string, boolean>();
      for (const d of r.data) map.set(d.date, d.working);
      st.workDays.set(key, map);
      if (key !== daysKey()) return;
      if (st.step === "date") {
        renderCalendar();
        renderShelf("date");
      }
    })();
    daysRequests.set(id, request);
    return request;
  }
  /** Fetches the visible month's bookable days (window clamped to today ... today+730). Any failure leaves every date enabled. */
  function loadWorkingDays(): Promise<void> {
    if (!chosen().length) return Promise.resolve();
    return fetchDays(salon?.masterId(), apiIds(), st.month);
  }
  function renderCalendar(): void {
    const known = st.workDays.get(daysKey());
    // A chosen day that has no free time for THESE services is dropped, whether the answer is fresh or cached; the shelf (Далі) follows at once.
    const dropped = !!st.day && known?.get(st.day) === false;
    if (dropped) {
      st.day = null;
      st.slot = null;
    }
    const v = monthView(today, st.month);
    $("#month").textContent = monthLabel(v.first);
    $<HTMLButtonElement>("#prev").disabled = st.month === 0;
    $<HTMLButtonElement>("#next").disabled = st.month >= maxOffset;
    const grid = $("#grid");
    grid.replaceChildren();
    for (let i = 0; i < v.lead; i++) grid.append(el("div", "cell"));
    for (const d of v.days) {
      const ok = inWindow(d, today) && known?.get(d) !== false;
      const sel = d === st.day;
      const we = weekdayMon0(d) >= 5;
      const cell = el("div", `cell${sel ? " sel" : ""}`);
      const b = el("button", `dbtn ${ok ? "ok" : "off"}${we ? " we" : ""}${sel ? " sel" : ""}${d === today ? " today" : ""}`);
      b.type = "button";
      b.disabled = !ok;
      b.dataset.day = d;
      b.setAttribute("aria-pressed", String(sel));
      b.setAttribute("aria-label", `${dayLong(d)}${sel ? `, ${S.selected}` : ""}`);
      b.append(el("span", "n t-cal-num", String(Number(d.slice(8)))));
      cell.append(b);
      grid.append(cell);
    }
    if (dropped) renderShelf("date");
  }
  $("#grid").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-day]");
    if (!b) return;
    st.day = b.dataset.day!;
    st.slot = null;
    renderCalendar();
    renderShelf("date");
  });
  $("#prev").addEventListener("click", () => {
    if (st.month > 0) st.month--;
    renderCalendar();
    void loadWorkingDays();
  });
  $("#next").addEventListener("click", () => {
    if (st.month < maxOffset) st.month++;
    renderCalendar();
    void loadWorkingDays();
  });
  $("#cta-date").addEventListener("click", () => st.day && go("time"));

  // ------------------------------------------------------------------ time (SlotChip groups)
  const view = (id: string, on: boolean) => ($(id).hidden = !on);
  const slotCache = new Map<string, { at: number; slots: Slot[] }>();
  const SLOT_TTL_MS = 60_000;
  let slotsCall = 0;
  async function loadSlots(conflict = false): Promise<void> {
    if (conflict) invalidateAvailability(); // a 409 says the cached lists were wrong
    if (!st.day) return go("date", false);
    view("#time-conflict", conflict);
    view("#time-error", false);
    view("#time-empty", false);
    view("#time-loading", true);
    $("#slots").replaceChildren();
    renderShelf("time");
    // The free times of a day are kept for a minute per (master, services, day): paging between masters or back to the date does not refetch.
    const cacheKey = `${daysKey()}|${st.day}`;
    const call = ++slotsCall;
    const hit = slotCache.get(cacheKey);
    const fresh = !!hit && Date.now() - hit.at < SLOT_TTL_MS; // an expired entry is refetched and then replaced
    const r: Result<Slot[]> = fresh ? { ok: true, data: hit!.slots } : await getAvailability(api, slug, st.day, apiIds(), salon?.masterId());
    if (r.ok && !fresh) slotCache.set(cacheKey, { at: Date.now(), slots: r.data });
    if (st.step !== "time" || call !== slotsCall) return; // only the newest call may draw: another day, service set, master or an older try
    view("#time-loading", false);
    if (!r.ok) {
      view("#time-error", true);
      return;
    }
    st.slots = r.data;
    // A previously chosen time that is gone (or never offered) is dropped.
    if (st.slot && !st.slots.some((s) => s.startsAt === st.slot!.startsAt)) st.slot = null;
    if (!st.slots.length) {
      view("#time-empty", true);
      renderShelf("time");
      return;
    }
    renderSlots();
    renderShelf("time");
  }
  function renderSlots(): void {
    const tpl = $<HTMLTemplateElement>("#tpl-slot").content.firstElementChild as HTMLElement;
    const groups: Record<Part, Slot[]> = { morning: [], day: [], evening: [] };
    for (const s of st.slots) groups[partOfDay(kyivTime(s.startsAt))].push(s);
    const out = $("#slots");
    out.replaceChildren();
    (["morning", "day", "evening"] as Part[]).forEach((p) => {
      if (!groups[p].length) return;
      const part = el("div", "part");
      const label = el("div", "sgroup-label");
      label.append(el("span", "t-section", S[p]), el("i"));
      const wrap = el("div", "sgroup");
      for (const s of groups[p]) {
        const chip = tpl.cloneNode(true) as HTMLButtonElement;
        const time = kyivTime(s.startsAt);
        chip.dataset.t = s.startsAt;
        chip.setAttribute("aria-pressed", String(st.slot?.startsAt === s.startsAt));
        $(".face", chip).textContent = time;
        wrap.append(chip);
      }
      part.append(label, wrap);
      out.append(part);
    });
  }
  $("#slots").addEventListener("click", (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>(".slot");
    if (!chip) return;
    st.slot = st.slots.find((s) => s.startsAt === chip.dataset.t) ?? null;
    view("#time-conflict", false);
    renderSlots();
    renderShelf("time");
    if (st.slot && st.day) track("slot_selected", { days_ahead: daysBetween(today, kyivDay(st.slot.startsAt)) });
  });
  $("#time-change").addEventListener("click", () => go("date"));
  $("#cta-time").addEventListener("click", () => st.slot && (salon ? salon.afterTime() : go("contact")));

  // ------------------------------------------------------------------ contact (name, surname, phone, consent, Turnstile)
  const name = $<HTMLInputElement>("#name");
  const surname = $<HTMLInputElement>("#surname");
  const phone = $<HTMLInputElement>("#phone");
  const consent = $<HTMLInputElement>("#consent");
  // The master link has one note field; the salon wizard has one per master card (built by salon.ts), so there is none here.
  const comment = document.querySelector<HTMLTextAreaElement>("#comment");
  comment?.addEventListener("input", () => {
    const clean = typingComment(comment.value);
    if (clean !== comment.value) comment.value = clean;
  });
  let prevDigits = "";
  // No maxlength on #phone: iOS fills "+38 (050) 123-45-67" (19 chars) and a maxlength would cut it before this handler runs. nationalDigits drops +380 / 380 / 0 and keeps 9 digits.
  phone.addEventListener("input", (e) => {
    const deleting = (e as InputEvent).inputType?.startsWith("delete") ?? false;
    let digits = nationalDigits(phone.value);
    if (deleting && digits === prevDigits) digits = digits.slice(0, -1); // Backspace over a separator removes the digit before it
    prevDigits = digits;
    phone.value = digits ? formatPhoneGrouped(digits) : "";
  });
  const e164 = () => `+380${nationalDigits(phone.value)}`;
  const phoneOk = () => nationalDigits(phone.value).length === 9;
  function setError(id: string, message: string | null): void {
    const field = $(`#f-${id}`);
    $(".ferr", field)?.remove();
    field.classList.toggle("invalid", !!message);
    if (message) {
      const f = el("div", "ferr");
      f.id = `e-${id}`;
      f.setAttribute("role", "alert");
      f.innerHTML = `${icon(errorOutline)}<span class="t-fb err"></span>`;
      $("span", f).textContent = message;
      field.append(f);
    }
  }
  function validateContact(): boolean {
    const nameBad = !cleanName(name.value);
    const surBad = !cleanName(surname.value);
    const phoneBad = !phoneOk();
    const consentBad = !consent.checked;
    setError("name", nameBad ? S.required : null);
    setError("surname", surBad ? S.required : null);
    setError("phone", phoneBad ? S.phoneErr : null);
    $("#f-consent").classList.toggle("invalid", consentBad);
    view("#consent-err", consentBad);
    const first = nameBad ? name : surBad ? surname : phoneBad ? phone : consentBad ? consent : null;
    first?.focus();
    return !first;
  }
  const banners = (prefix: string) => ["limit", "sms", "error", "wrong", "session"].map((k) => $(`#${prefix}-${k}`, document)).filter(Boolean);
  function hideBanners(): void {
    for (const b of [...banners("otp"), ...banners("cb")]) b.hidden = true;
  }
  const failBanner = (prefix: "otp" | "cb", fail: Fail): void => {
    hideBanners();
    const k = fail === "rate-limited" ? "limit" : fail === "unavailable" ? "sms" : "error";
    $(`#${prefix}-${k}`).hidden = false;
  };

  async function ensureWidget(): Promise<void> {
    if (!siteKey || widget) return;
    const host = $("#ts-widget");
    const w = await mountTurnstile(host, siteKey);
    if (!w) {
      $("#turn-err .t-fb").textContent = S.turnstileLoadErr;
      view("#turn-err", true);
      return;
    }
    widget = w;
  }
  /** A fresh Turnstile token, or null when the check is required but not passed. No site key (local) = no token needed. */
  async function turnstileToken(): Promise<{ ok: true; token: string | null } | { ok: false }> {
    if (!siteKey) return { ok: true, token: null };
    await ensureWidget();
    const token = widget ? await widget.token(8000) : null;
    return token ? { ok: true, token } : { ok: false };
  }

  function busy(btn: HTMLButtonElement, on: boolean): void {
    st.busy = on;
    btn.disabled = on;
    if (on) btn.setAttribute("aria-busy", "true");
    else btn.removeAttribute("aria-busy");
  }

  // iOS opens the keyboard only for focus() inside the tap: focus a hidden numeric proxy synchronously, then hand focus to #otp-input once its screen is shown.
  const otpProxy = document.querySelector<HTMLInputElement>("#otp-proxy");
  const dropKeyboard = (): void => { if (otpProxy && document.activeElement === otpProxy) otpProxy.blur(); };
  async function requestCode(from: "contact" | "otp"): Promise<void> {
    if (st.busy) return;
    const btn = $<HTMLButtonElement>(from === "contact" ? "#cta-contact" : "#otp-resend-btn");
    if (from === "contact" && !validateContact()) return;
    if (from === "contact") otpProxy?.focus({ preventScroll: true });
    stopWebOtp();
    view("#turn-err", false);
    hideBanners();
    busy(btn, true);
    const phoneE164 = e164();
    const tk = await turnstileToken();
    if (!tk.ok) {
      busy(btn, false);
      dropKeyboard();
      $("#turn-err .t-fb").textContent = S.turnstileErr;
      if (from === "otp" && ready("contact")) go("contact", false);
      view("#turn-err", true);
      track("booking_error", { code: "turnstile" });
      return;
    }
    const r = await sendOtp(api, phoneE164, policy, tk.token, detectOtpSmsFormat(currentEnv()));
    widget?.reset();
    busy(btn, false);
    if (!r.ok) {
      dropKeyboard();
      // A 400 on the first code is the refused bot check. Without a key on the page there is nothing to confirm: «SMS not available» (phase 106 D6, D9).
      track("booking_error", { code: r.fail === "rate-limited" ? 429 : r.fail === "unavailable" ? 503 : r.fail === "validation" && from === "contact" ? "turnstile" : "other" });
      const shown: Fail = !siteKey && r.fail === "validation" ? "unavailable" : r.fail;
      if (from === "otp") {
        failBanner("otp", shown);
        startWebOtp(); // the old request was aborted at the click; the guest still waits for the earlier SMS
        return;
      }
      if (shown === "validation") {
        $("#turn-err .t-fb").textContent = S.turnstileErr;
        view("#turn-err", true);
        return;
      }
      failBanner("cb", shown);
      return;
    }
    if (phoneE164 !== st.phone) st.guestToken = null; // the token always belongs to st.phone
    st.phone = phoneE164;
    track("otp_requested");
    startCooldown();
    if (from === "contact") {
      // The choice may have changed while the request ran (browser Back): then the guest stays where they are.
      if (ready("otp")) go("otp"); // onEnter("otp") moves focus from the proxy to #otp-input (iOS keeps the keyboard when focus moves input to input)
      else dropKeyboard();
    }
    startWebOtp();
  }
  $("#contact-form").addEventListener("submit", (e) => {
    e.preventDefault();
    void requestCode("contact");
  });
  // A pasted tab / control character never reaches the backend: names are cleaned as they are typed (and again when sent).
  for (const i of [name, surname]) i.addEventListener("input", () => { const v = typingName(i.value); if (v !== i.value) i.value = v; });
  for (const i of [name, surname, phone]) i.addEventListener("input", () => $(`#f-${i.id}`).classList.contains("invalid") && validateContact());
  consent.addEventListener("change", () => $("#f-consent").classList.contains("invalid") && validateContact());

  // ------------------------------------------------------------------ otp (OtpCodeField, resend row)
  // ONE real input is the focus / iOS one-time-code autofill / paste / WebOTP target; the six cells are aria-hidden mirrors of its value.
  const otpInput = $<HTMLInputElement>("#otp-input");
  const otpCells = $$("#otp .otp-cell");
  const code = () => otpInput.value;
  function syncOtpButton(): void {
    $<HTMLButtonElement>("#cta-otp").disabled = code().length !== 6;
  }
  let otpPrev = ""; // the value the cells last mirrored: tells "autofill delivered a code" from "the guest typed a digit"
  /** Writes a (sanitised, <= 6 digits) code into the input and repaints the cells. */
  function setOtp(v: string): void {
    const d = v.replace(/\D/g, "").slice(0, 6);
    otpPrev = d;
    if (otpInput.value !== d) otpInput.value = d;
    const active = Math.min(d.length, 5);
    otpCells.forEach((c, k) => {
      const ch = d[k] ?? "";
      if (c.textContent !== ch) c.textContent = ch;
      c.classList.toggle("on", k === active);
    });
  }
  const otpEdited = (): void => {
    $("#otp").classList.remove("invalid");
    $("#otp-wrong").hidden = true;
    syncOtpButton();
  };
  /** Sanitise -> mirror cells -> submit when autofill / paste delivered a whole code in one go (typing the last digit by hand does not). */
  function syncOtp(v: string = otpInput.value): void {
    const before = otpPrev;
    setOtp(v);
    otpEdited();
    const now = code();
    if (st.step !== "otp" || now.length !== 6 || now === before) return;
    if (before.length < 6 ? now.length - before.length > 1 : true) void submitOtp(); // submitOtp is single-flight (st.busy) and aborts WebOTP
  }
  otpInput.addEventListener("input", () => syncOtp());
  // WKWebView sets `value` without an input event: catch it when the field or the page regains / loses attention.
  for (const ev of ["change", "focus", "blur"]) otpInput.addEventListener(ev, () => syncOtp());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && st.step === "otp" && syncOtp());
  otpInput.addEventListener("paste", (e) => {
    // maxlength would cut "123 456" to "123 45" before sanitising: take the digits ourselves.
    const d = (e.clipboardData?.getData("text") ?? "").replace(/\D/g, "");
    if (!d) return;
    e.preventDefault();
    syncOtp(d);
  });
  setOtp("");
  function startCooldown(): void {
    cooldown = 60;
    clearInterval(cooldownTimer);
    paintCooldown();
    cooldownTimer = window.setInterval(() => {
      cooldown--;
      paintCooldown();
      if (cooldown <= 0) clearInterval(cooldownTimer);
    }, 1000);
  }
  function paintCooldown(): void {
    const waiting = cooldown > 0;
    $("#otp-wait").hidden = !waiting;
    $("#otp-wait").textContent = fmt(S.wait, { sec: cooldown });
    $("#otp-resend-btn").hidden = waiting;
  }
  $("#otp-resend-btn").addEventListener("click", () => void requestCode("otp"));
  // WebOTP (Chromium/Android): the SMS ends with `@beautica.app #<code>` (backend 389); one tap fills the code and submits through
  // the same path as the button. Any rejection / unsupported browser is a silent no-op. Only ever started on the OTP step.
  function stopWebOtp(): void {
    window.clearTimeout(otpRearm);
    otpAbort?.abort();
    otpAbort = undefined;
  }
  function startWebOtp(): void {
    stopWebOtp();
    if (st.step !== "otp" || !("OTPCredential" in window) || !navigator.credentials?.get) return;
    const ac = new AbortController();
    otpAbort = ac;
    try {
      const get = navigator.credentials.get({ otp: { transport: ["sms"] }, signal: ac.signal } as CredentialRequestOptions);
      void Promise.resolve(get)
        .then((cred) => {
          const d = String((cred as { code?: string } | null)?.code ?? "").replace(/\D/g, "");
          if (ac.signal.aborted || otpAbort !== ac || st.step !== "otp" || d.length !== 6) return;
          if (st.busy) return void (otpRearm = window.setTimeout(startWebOtp, 300)); // a request is in flight: keep the code, listen again shortly
          otpAbort = undefined;
          setOtp(d);
          otpEdited();
          void submitOtp();
        })
        .catch(() => {});
    } catch {
      /* unsupported / blocked: manual entry stays */
    }
  }
  window.addEventListener("pagehide", stopWebOtp);
  $("#cta-otp").addEventListener("click", () => void submitOtp());
  async function submitOtp(): Promise<void> {
    if (st.busy || code().length !== 6) return;
    stopWebOtp();
    const btn = $<HTMLButtonElement>("#cta-otp");
    hideBanners();
    busy(btn, true);
    const phoneAtSend = st.phone;
    const r = await verifyOtp(api, phoneAtSend, code());
    busy(btn, false);
    // The guest left the step (Back) or changed the phone while the check was in flight: drop the answer, keep no token.
    if (st.step !== "otp" || st.phone !== phoneAtSend) return;
    if (!r.ok) {
      track("otp_failed");
      if (r.fail === "unauthorized" || r.fail === "validation") {
        $("#otp").classList.add("invalid");
        $("#otp-wrong").hidden = false;
      } else failBanner("otp", r.fail);
      syncOtpButton();
      startWebOtp(); // wrong code: listen for the next SMS (still on the OTP step, checked above)
      return;
    }
    st.guestToken = r.data;
    track("otp_verified");
    go("confirm");
  }

  // ------------------------------------------------------------------ confirm (BookingSummaryCards + BookingRecap)
  /** The master link's own view of the booking (the picked services, the live day and time, the one note). */
  const masterView = (): RecapView => ({ services: chosen(), day: st.day!, slot: st.slot!, head: true });
  /** One compact summary (confirm and done): address, «Коли» on one line, one row per service (name, duration, price), «Разом». */
  function recap(into: HTMLElement, v: RecapView = masterView()): void {
    const t = totals(v.services);
    const sep = `<div class="rule"></div>`;
    let h = lrow(S.whenLabel, `${dayLong(v.day)} · ${kyivTime(v.slot.startsAt)}–${kyivTime(v.slot.endsAt)}`);
    if (v.head) {
      if (salonName) h += lrow(S.salonLabel, salonName);
      // Independent masters have a street address (and a note): the app's «Адреса» row; otherwise just the city.
      if (address) h += lrow(S.addressLabel, addressLine(city, address) ?? "", note);
      else if (city) h += lrow(S.cityLabel, city);
    }
    h += sep;
    into.innerHTML = h;
    v.services.forEach((s, i, all) => {
      const row = el("div", "recap-row dense");
      const grow = el("div", "grow");
      grow.append(el("div", "t-strong11", s.display ?? s.name), el("div", "t-fb muted", formatDuration(s.minutes)));
      row.append(grow, el("span", "t-accent-11", priceText(s)));
      into.append(row);
      if (i < all.length - 1) into.append(el("div", "recap-div"));
    });
    const sum = el("div", "total-row");
    const l = el("span", "l");
    l.append(el("span", "t-name-13w800", S.totalLabel), el("span", "t-fb muted", formatDuration(t.minutes)));
    sum.append(l, el("span", "t-price-md", formatPriceFrom(t.price)));
    into.append(el("div", "recap-sum"), sum);
  }
  function renderConfirm(): void {
    if (salon) salon.renderConfirm();
    else recap($("#confirm-card"));
    view("#submit-error", false);
    if (unsure.has("")) showUncertain();
  }
  $("#cta-confirm").addEventListener("click", async () => {
    if (salon) return void salon.submit($<HTMLButtonElement>("#cta-confirm"));
    if (st.busy || !st.slot) return;
    if (!st.guestToken) return sessionExpired(); // cleared when the page was hidden
    const btn = $<HTMLButtonElement>("#cta-confirm");
    view("#submit-error", false);
    busy(btn, true);
    const slot = unsure.get("")?.slot ?? st.slot; // after a request of unknown outcome only the SAME slot is ever sent again
    void calendarReady();
    const settle = markPending("master", slug, { slotStartIso: slot.startsAt, label: whenLabel(kyivDay(slot.startsAt), slot) }); // no personal data
    const r = await createBooking(api, slug, st.guestToken, { serviceIds: chosen().map((s) => s.id), startsAt: slot.startsAt, name: cleanName(name.value), surname: cleanName(surname.value), policyVersion: policy, clientComment: cleanComment(comment!.value) });
    busy(btn, false);
    settle(r, unsure.has(""));
    invalidateAvailability();
    if (!r.ok) return void bookingFailed(r, slot);
    unsure.delete("");
    st.done = true;
    st.guestToken = null;
    await calendarReady();
    track("booking_confirmed", { services_count: totals().n });
    renderDone(r.data);
    history.replaceState({ bk: "done" }, "", location.href);
    showBookingUrl(cancelPath(r.data.cancelUrl)); // phase 032: the done screen has its own URL (external-browser hand-off)
    show("done");
  });
  /** «вівторок, 27 жовтня, 10:30»: the time in the «Можливо, ви вже записані на …» notice. */
  const whenLabel = (day: string, slot: Slot): string => `${dayLong(day)}, ${kyivTime(slot.startsAt)}`;
  /** The «may exist» state of the master link: frozen slot and fields, no way back, the check-SMS message. */
  function showUncertain(): void {
    st.frozen = true;
    lockContact();
    for (const b of $$("[data-screen=confirm] [data-back]")) b.hidden = true;
    comment!.readOnly = true; // the request that may exist carried this note
    $("#cta-confirm .lbl").textContent = S.retry;
    $("#submit-error-text").textContent = fmt(S.uncertain, { master: masterName });
    view("#submit-error", true);
  }
  const trackFail = (fail: Fail): void => track("booking_error", { code: fail === "conflict" ? 409 : fail === "rate-limited" ? 429 : fail === "unavailable" ? 503 : fail === "provider-unavailable" ? "blocked" : "other" });
  const failText = (fail: Fail): string => (fail === "provider-unavailable" ? (salon ? S.blockedSalon : S.blockedMaster) : fail === "conflict" ? S.conflict : fail === "validation" ? S.invalid : fail === "rate-limited" ? S.limit : fail === "unavailable" ? fmt(S.unavailable, { email: S.supportEmail }) : S.error);
  function bookingFailed(r: { fail: Fail; status?: number }, slot: Slot): void {
    const fail = r.fail;
    trackFail(fail);
    // A dropped answer / 502 / 504 (or any failure of the resend after one, e.g. 409 «probably booked by you»): never offer another time.
    if (mayExist(r, unsure.has(""))) {
      if (!unsure.has("")) unsure.set("", { slot, day: st.day ?? "" });
      return showUncertain();
    }
    if (fail === "conflict") {
      st.slot = null;
      conflictPending = true;
      go("time", false);
      return;
    }
    if (fail === "unauthorized") return sessionExpired();
    $("#submit-error-text").textContent = failText(fail);
    view("#submit-error", true);
  }
  // The guest token is a bearer credential: it does not survive the page being hidden (tab closed, navigation, bfcache).
  window.addEventListener("pagehide", () => (st.guestToken = null));
  /** Once a booking exists (or may exist) the rest is booked under the same name and phone: the fields freeze, the code step loses its way back. */
  function lockContact(): void {
    for (const i of [name, surname, phone]) i.readOnly = true;
    for (const b of $$("[data-screen=otp] [data-back]")) b.hidden = true;
  }
  function sessionExpired(): void {
    st.guestToken = null;
    go("otp", false);
    $("#otp-session").hidden = false;
  }

  // ------------------------------------------------------------------ done
  /** The «Додати в календар» chooser (shared module `calendar-button.ts`; Meta in-app hint, x-safari hand-off and the strings live there). Lazy: the done screen is the only
   *  place that needs it, so the module is fetched while the booking request is in flight (`calendarReady`, awaited before the done card is built) and stays out of the static closure. */
  let calMod: typeof import("./calendar-button") | null = null;
  let calP: Promise<unknown> | null = null;
  const calendarReady = (): Promise<unknown> => (calP ??= import("./calendar-button").then((m) => (calMod = m)).catch(() => undefined));
  const calendarButton = (b: { startsAt: string; minutes: number; master: string; services: { name: string; minutes: number }[]; cancelPath?: string | null }): HTMLElement =>
    calMod
      ? calMod.buildCalendarButton(
          { calendar: S.calendar!, calendarGoogle: S.calendarGoogle!, calendarApple: S.calendarApple!, calendarIabHint: S.calendarIabHint!, calendarMetaHint: S.calendarMetaHint!, icsSummary: S.icsSummary!, icsSummaryMore: S.icsSummaryMore!, icsDescription: S.icsDescription!, icsLine: S.icsLine!, icsCancel: S.icsCancel! },
          { ...b, location: addressLine(salonName, city, address) ?? "" },
        )
      : el("div"); // the module failed to load (offline): the done card shows without the chooser
  function renderDone(b: { startsAt: string; durationMinutes: number; cancelUrl: string | null; telegram: TelegramAvailability | null; attachedToAccount: boolean }): void {
    const card = $("#done-card");
    $("#done-attached").hidden = !b.attachedToAccount;
    recap(card);
    const minutes = totals().minutes || b.durationMinutes;
    const cPath = cancelPath(b.cancelUrl);
    card.append(el("div", "rule"), calendarButton({ startsAt: b.startsAt, minutes, master: masterName, services: chosen().map((s) => ({ name: s.name, minutes: s.minutes })), cancelPath: cPath }));
    mountReminders({ root: document.getElementById("done-reminders"), api, token: cancelToken(cPath), telegram: b.telegram, navigate: (u) => location.assign(u), track });
  }

  if (salonMode) {
    const core: Core = {
      root, S, api, slug, policy, services, st, $, $$, el, icon, fmt, busy, lrow, recap, calendarButton, calendarReady, sessionExpired,
      go: (step, push) => go(step as Step, push),
      show: (step) => show(step as Step),
      conflict: () => {
        conflictPending = true;
        go("time");
      },
      name: () => cleanName(name.value),
      surname: () => cleanName(surname.value),
      salonName, city, address, note,
      lockContact,
      whenLabel,
      invalidateSlots: invalidateAvailability,
      trackFail,
      failText,
    };
    salon = salonMod!.createSalon(core, salonInfo!);
  }
  /** Opens the flow. A service row button is a fresh start with only that service: the master link opens the calendar (phase 088), the
   *  salon link the «Майстри» step (SAL-77), from which Back returns to the profile. */
  function open(serviceId?: string): void {
    if (st.step !== "profile") return; // double tap, two rows, row + bottom button: the first wins
    returnTo = serviceId ? $(`[data-book-service="${CSS.escape(serviceId)}"]`, root) : null;
    // Row buttons only (the bottom button has no service): checked before the unknown-service fallback, so a row whose service is gone obeys them too.
    if (serviceId) {
      if (st.busy) return; // an SMS code request is still running: its answer opens the code step for the current choice
      if (st.partial) return go("confirm"); // something is booked already: only the remaining confirm is open (GST-117)
    }
    if (!services.some((s) => s.id === serviceId)) return go("services");
    salon?.reset();
    st.picked = new Set([serviceId!]);
    for (const tile of $$("#svc-list [data-id]")) tile.setAttribute("aria-pressed", String(tile.dataset.id === serviceId));
    $("#cap-note").hidden = true;
    syncBadges();
    st.slot = null;
    st.slots = [];
    st.day = null;
    st.month = 0;
    track("service_selected", { count: 1 });
    if (salon) return go("masters");
    history.pushState({ bk: "services", mi: 0 }, "", location.href); // not shown: Back from the date step lands on the picker
    go("date");
  }
  return { open };
}
