// The opening's drifting stars. Still when the visitor asks for less motion; not drawn when out of sight.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cv = document.querySelector("#stars");
  if (cv) {
    const ctx = cv.getContext("2d");
    let w = 0, h = 0, stars = [], visible = true;
    const css = () => getComputedStyle(document.documentElement);
    const size = () => {
      const r = cv.getBoundingClientRect();
      const d = Math.min(devicePixelRatio || 1, 2);
      w = cv.width = Math.round(r.width * d);
      h = cv.height = Math.round(r.height * d);
      const n = Math.round((r.width * r.height) / 9000);
      stars = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: (0.6 + Math.random() * 1.4) * d, s: 0.1 + Math.random() * 0.3, p: Math.random() * 6.28 }));
    };
    const draw = (t) => {
      ctx.clearRect(0, 0, w, h);
      const c = css().getPropertyValue("--accent").trim() || "#3cc6cf";
      ctx.fillStyle = c;
      for (const s of stars) {
        ctx.globalAlpha = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t / 1400 + s.p));
        ctx.beginPath();
        ctx.arc(s.x, (s.y - (t * s.s) / 40) % h + (s.y - (t * s.s) / 40 < 0 ? h : 0), s.r, 0, 6.28);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const loop = (t) => { if (visible) draw(t); requestAnimationFrame(loop); };
    size();
    addEventListener("resize", () => { size(); if (still) draw(0); });
    if (still) draw(0);
    else {
      new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(cv);
      requestAnimationFrame(loop);
    }
  }
})();
