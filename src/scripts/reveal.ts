// Scroll reveal (README A3): opacity + translateY, once. Only elements that start below the fold are hidden (class `rv`, added here),
// so the hero/LCP and a no-JS visitor always see everything. Reduced motion: nothing is hidden. The CSS lives in base.css.
export function initReveal(): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  document.querySelectorAll("[data-reveal]").forEach((el) => {
    if (el.getBoundingClientRect().top < innerHeight) return;
    el.classList.add("rv");
    io.observe(el);
  });
}
