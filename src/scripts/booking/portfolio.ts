// Phase 091: a tap on a photo of a link page opens the viewer; Back closes it (one history entry `{ pv: n }`, same address).
// This module loads with the page ON PURPOSE: listeners on `window` run in the order they were added (`capture` does not change
// that), so this `popstate` listener must be there before the one app.ts adds when the guest reaches for a book button. Then the
// viewer's own history steps never reach the booking steps (phase 089 rules see the same events as before).
import type { Viewer } from "./photo-viewer";
// `?url`: a plain import would be inlined into both profile pages' HTML (inlineStylesheets), this one is a file fetched with the viewer.
import viewerCss from "../../styles/book-viewer.css?url";

let styles: Promise<void> | undefined; // one stylesheet link: a retry after a failed viewer script reuses the loaded one
const loadStyles = (): Promise<void> =>
  (styles ??= new Promise((done, fail) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = viewerCss;
    link.onload = () => done();
    link.onerror = () => (link.remove(), (styles = undefined), fail(new Error("viewer styles")));
    document.head.append(link);
  }));

if (history.state?.pv) history.replaceState(null, "", location.href); // a reload keeps the entry but not the open viewer

const row = document.querySelector<HTMLElement>("[data-prow]");
const dialog = document.querySelector<HTMLDialogElement>("dialog[data-pv]");
if (row && dialog && typeof dialog.showModal === "function") init(row, dialog);

function init(row: HTMLElement, dialog: HTMLDialogElement): void {
  const shots = [...row.querySelectorAll("a")];
  document.body.append(dialog);
  let viewer: Promise<Viewer> | undefined;
  let opening = false; // two quick taps: one viewer, one history entry
  let closing = false; // our own history.back() is on its way
  let asFile = false; // the viewer cannot load: the links work as links
  let tapped: HTMLAnchorElement | undefined;

  const load = () =>
    (viewer ??= Promise.all([import("./photo-viewer"), loadStyles()]).then(
      ([m]) => m.createViewer(dialog, shots.map((a) => a.href)),
      (e) => {
        viewer = undefined;
        throw e;
      },
    ));
  for (const ev of ["pointerover", "touchstart", "focusin"]) row.addEventListener(ev, () => void load().catch(() => {}), { once: true, passive: true });

  function open(i: number, push: boolean): void {
    const a = shots[i];
    if (!a || opening || closing || dialog.open) return;
    opening = true;
    load().then(
      (v) => {
        opening = false;
        if (push) {
          if (!a.getClientRects().length) return; // the guest moved on while the file was on its way
          history.pushState({ pv: i + 1 }, "", location.href);
        }
        tapped = a;
        v.show(i);
      },
      () => {
        opening = false;
        if (!push || !a.getClientRects().length) return; // moved on to booking: never leave the page under the guest
        asFile = true;
        a.click(); // dispatched at once: the next tap tries the viewer again (also after Back)
        asFile = false;
      },
    );
  }

  row.addEventListener("click", (e) => {
    const a = (e.target as Element).closest("a");
    if (!a || asFile || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open(shots.indexOf(a), true);
  });
  // Every way of closing ends here (button, Esc, Back, a browser that closes dialogs on the phone's Back by itself).
  dialog.addEventListener("close", () => {
    tapped?.focus({ preventScroll: true });
    if (history.state?.pv && !closing) {
      closing = true;
      history.back();
    }
  });
  window.addEventListener("popstate", (e) => {
    const n: unknown = e.state?.pv;
    if (!closing && !dialog.open && typeof n !== "number") return; // not ours: goes on to app.ts untouched
    e.stopImmediatePropagation();
    if (closing) closing = false;
    else if (dialog.open) dialog.close();
    else open((n as number) - 1, false); // Forward
  });
}
