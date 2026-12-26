// Phase 091: the full-screen photo viewer (the app's PortfolioPhotoViewer), loaded on intent by portfolio.ts.
// Paging is the browser's own scroll-snap. Zoom is scrolling too: the zoomed <img> is made larger inside its own slide, so the
// browser moves it, with inertia. The script only handles two fingers and the double tap.

export interface Viewer {
  show(i: number): void;
}

const MAX_ZOOM = 4;
const TAP_MS = 300;
const TAP_PX = 30;

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(1, z));

/** New scroll offset (one axis) after zooming `from` -> `to`: the content point under `at` ends up under `next` (both measured from the slide's edge). */
export const zoomScroll = (scroll: number, from: number, to: number, at: number, next = at): number => ((scroll + at) * to) / from - next;

export function createViewer(dialog: HTMLDialogElement, urls: string[]): Viewer {
  const $ = (s: string) => dialog.querySelector<HTMLElement>(s)!;
  const strip = $("[data-pv-strip]");
  const position = (i: number) => dialog.dataset.position!.replace("{n}", String(i + 1)).replace("{total}", String(urls.length));
  const slides = urls.map((_, i) => {
    const slide = document.createElement("div");
    slide.className = "pv-slide";
    const img = document.createElement("img");
    img.alt = position(i);
    img.referrerPolicy = "no-referrer";
    img.draggable = false;
    img.addEventListener("error", () => img.classList.add("failed"));
    slide.append(img);
    strip.append(slide);
    return slide;
  });
  let current = 0;
  let zoom = 1;

  type Point = { x: number; y: number };
  function setZoom(to: number, at: Point = { x: 0, y: 0 }, next: Point = at): void {
    const slide = slides[current]!;
    const img = slide.firstElementChild as HTMLImageElement;
    to = clampZoom(to);
    if (to < 1.02) to = 1;
    const left = zoomScroll(slide.scrollLeft, zoom, to, at.x, next.x);
    const top = zoomScroll(slide.scrollTop, zoom, to, at.y, next.y);
    slide.classList.toggle("zoomed", to > 1);
    img.style.width = img.style.height = to > 1 ? `${to * 100}%` : "";
    slide.scrollLeft = left;
    slide.scrollTop = top;
    zoom = to;
  }

  /** The counter, and a file only for the shown photo and its two neighbours. */
  function go(i: number): void {
    if (i !== current) setZoom(1);
    current = i;
    slides.forEach((slide, k) => {
      const img = slide.firstElementChild as HTMLImageElement;
      if (Math.abs(k - i) > 1) img.removeAttribute("src");
      else if (!img.hasAttribute("src")) img.src = urls[k]!;
    });
    $("[data-pv-count]").textContent = `${i + 1} / ${urls.length}`;
    $("[data-pv-spoken]").textContent = position(i);
  }

  strip.addEventListener("scroll", () => {
    const i = Math.round(strip.scrollLeft / strip.clientWidth);
    if (dialog.open && i !== current && slides[i]) go(i);
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (!dialog.open) return;
    setZoom(1);
    strip.scrollLeft = current * strip.clientWidth;
  });

  /** Distance between two fingers and the point between them, from the slide's edge. */
  const fingers = ({ touches: [a, b] }: TouchEvent) => {
    const box = slides[current]!.getBoundingClientRect();
    return {
      d: Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY),
      x: (a!.clientX + b!.clientX) / 2 - box.x,
      y: (a!.clientY + b!.clientY) / 2 - box.y,
    };
  };
  let last: ReturnType<typeof fingers> | null = null;
  let start = { x: 0, y: 0 };
  strip.addEventListener("touchstart", (e) => {
    last = e.touches.length === 2 ? fingers(e) : null;
    start = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
  }, { passive: true });
  strip.addEventListener("touchmove", (e) => {
    // Nothing is left of here (first photo, or the left edge of a zoomed one): without this the browser takes the swipe
    // as its "back" gesture and closes the viewer (overscroll-behavior on the strip does not stop that in Chromium).
    if (e.touches.length === 1) {
      const dx = e.touches[0]!.clientX - start.x;
      if (e.cancelable && dx > Math.abs(e.touches[0]!.clientY - start.y) && (zoom > 1 || current === 0) && slides[current]!.scrollLeft <= 0) e.preventDefault();
      return;
    }
    if (e.touches.length !== 2 || !last || !e.cancelable) return;
    e.preventDefault(); // neither the strip nor the page takes a two-finger move
    const now = fingers(e);
    if (now.d && last.d) setZoom((zoom * now.d) / last.d, last, now);
    last = now;
  }, { passive: false });

  let tap = { t: -TAP_MS, x: 0, y: 0 };
  strip.addEventListener("click", (e) => {
    const double = e.timeStamp - tap.t < TAP_MS && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < TAP_PX;
    tap = { t: double ? -TAP_MS : e.timeStamp, x: e.clientX, y: e.clientY };
    if (!double) return;
    const box = slides[current]!.getBoundingClientRect();
    setZoom(zoom > 1 ? 1 : 2, { x: e.clientX - box.x, y: e.clientY - box.y });
  });
  $("[data-pv-close]").addEventListener("click", () => dialog.close());

  return {
    show(i: number) {
      setZoom(1);
      dialog.showModal();
      strip.scrollLeft = i * strip.clientWidth;
      go(i);
    },
  };
}
