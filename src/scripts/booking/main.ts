// Entry for the booking-link pages. Everything is lazy: a page without the matching markup loads nothing extra, and the booking island
// (calendar, slots, OTP ... about 13 KB gz, 25 KB raw) is fetched when the visitor shows intent (touch / hover / focus on the button) or taps it.
import { track } from "../track";
import { hydrateIcons } from "./icons";
import { initChannel } from "./channel";
import { showMarkerNotice } from "./uncertain";
import { guardUrlSwitch } from "./booking-url";

initChannel();
guardUrlSwitch(); // phase 032: keeps the analytics beacon from seeing the done screen's token URL

if (document.readyState === "complete") hydrateIcons();
else window.addEventListener("load", () => setTimeout(() => hydrateIcons(), 0), { once: true });

const root = document.querySelector<HTMLElement>("[data-book-root]");
if (root) track("profile_view", { slug: root.dataset.slug ?? "" });
if (root) showMarkerNotice(root); // a booking request of unknown outcome from before a reload (phase 016), also when nothing can be booked now (GST-114)
if (document.querySelector("[data-tabs]")) void import("./tabs").then((m) => m.initTabs());
if (document.querySelector("[data-reviews]")) void import("./reviews").then((m) => m.initReviews());
if (document.getElementById("showall")) void import("./tabs").then((m) => m.initShowAll());

const cta = document.getElementById("book-cta");
if (root?.hasAttribute("data-booking") && cta) {
  // With script the button replaces the "needs JavaScript" note straight away; the heavy part loads on intent.
  document.querySelector("[data-nojs]")?.setAttribute("hidden", "");
  document.querySelector<HTMLElement>("[data-book-cta]")!.hidden = false;
  let island: Promise<{ open(serviceId?: string): void }> | null = null;
  const salon = root.dataset.mode === "salon";
  // Salon link: the wizard module, its steps and the salon info all start at the first sign of intent, in parallel (the app chunk alone is not
  // enough). A failure (offline, API down) is shown under the button and the next tap tries again.
  const load = () =>
    (island ??= (async () => {
      if (salon) void import("./salon-info").then((m) => m.prefetch(root.dataset.api ?? "", root.dataset.slug ?? "", m.imgOriginsOf(root)));
      const [app] = await Promise.all([import("./app"), ...(salon ? [import("./salon")] : [])]);
      return app.initBooking(root);
    })().catch((e) => {
      island = null;
      throw e;
    }));
  // The bottom button and the per-service buttons of both profile pages (data-book-service) behave the same; a failure always shows under the
  // bottom one. One delegated set on the page root: no work per row, however long the list is.
  cta.hidden = false;
  root.dataset.rows = ""; // shows the row buttons (styles/book-row-button.css)
  const buttonOf = (e: Event) => (e.target as Element).closest<HTMLElement>("#book-cta, [data-book-service]");
  const hinted = new WeakSet<HTMLElement>(); // one intent load per button, so a resting pointer does not retry a failed load over and over
  const intent = (e: Event) => {
    const button = buttonOf(e);
    if (!button || hinted.has(button)) return;
    hinted.add(button);
    void load().catch(() => {});
  };
  for (const ev of ["pointerover", "touchstart", "focusin"]) root.addEventListener(ev, intent, { passive: true });
  root.addEventListener("click", (e) => {
    const button = buttonOf(e);
    if (!button) return;
    void load().then(
      (i) => {
        document.getElementById("book-cta-error")?.remove();
        // A photo tapped while this loaded (phase 091): a step pushed now would sit on top of the viewer's history entry.
        if (!document.querySelector("dialog[data-pv][open]")) i.open(button.dataset.bookService);
      },
      () => {
        if (document.getElementById("book-cta-error")) return;
        const p = document.createElement("p");
        p.id = "book-cta-error";
        p.className = "t-fb err centered";
        p.setAttribute("role", "alert");
        p.textContent = document.querySelector<HTMLElement>("[data-book-cta]")?.dataset.error ?? "";
        cta.parentElement?.prepend(p);
      },
    );
  });
}
