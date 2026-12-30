/* eslint-disable no-var -- plain ES5 style, like the other site scripts */
/* Home page scripts: the star map and its controls, the workflow strip, the game tone switch, the waitlist form.
   The page works with the star map off: the still picture stays and everything else is plain HTML. */
(function () {
  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- workflow strip: the five steps light up in turn; a tap on a step holds it ---------- */
  var steps = [].slice.call(document.querySelectorAll(".wf-step")), cur = 0, hold = false;
  function setStep(i) { cur = i; steps.forEach(function (s, n) { s.classList.toggle("on", n === i); s.setAttribute("aria-current", n === i ? "step" : "false"); }); var strip = document.querySelector(".wf-strip"); if (strip) strip.style.setProperty("--wf-pos", i); }
  if (steps.length) {
    setStep(0);
    steps.forEach(function (s, n) { s.addEventListener("click", function () { hold = true; setStep(n); }); });
    if (!reduced) setInterval(function () { if (!hold && !document.hidden) setStep((cur + 1) % steps.length); }, 2400);
  }

  /* ---------- game copy tone: gentle coach by default, "Roast me" swaps in the teasing version of the same lines ---------- */
  var toneBtn = document.getElementById("tone-btn"), game = document.getElementById("game");
  if (toneBtn && game) toneBtn.addEventListener("click", function () {
    var roast = toneBtn.getAttribute("aria-pressed") !== "true";
    toneBtn.setAttribute("aria-pressed", roast ? "true" : "false");
    toneBtn.textContent = roast ? toneBtn.dataset.roast : toneBtn.dataset.coach;
    game.dataset.tone = roast ? "roast" : "coach";
    [].forEach.call(game.querySelectorAll(".t-coach"), function (e) { e.hidden = roast; });
    [].forEach.call(game.querySelectorAll(".t-roast"), function (e) { e.hidden = !roast; });
    document.getElementById("tone-note").textContent = roast ? "Roast voice. Meant kindly, and fine to share." : "Gentle coach voice. Tap to hear it with a bit of teasing.";
  });

  /* ---------- the star map loads late, after the page is up and the browser is idle ---------- */
  function loadJS(src) { return new Promise(function (ok, fail) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); }); }
  function idle(fn) { (window.requestIdleCallback || function (f) { setTimeout(f, 300); })(fn, { timeout: 2500 }); }
  window.BrainMap = window.BrainMap || { speedK: 3 };
  function startMap() {
    loadJS("home/brain-data.js").then(function () { return loadJS("home/brain2d.js"); }).then(function () { return loadJS("home/brain3d.js"); })
      .catch(function () { document.documentElement.classList.add("no-webgl"); }); /* the still picture stays */
  }
  function late() { idle(startMap); }
  if (document.readyState === "complete") late(); else window.addEventListener("load", late);

  /* ---------- hero map: Calm / Live, the three zoom levels, and the card for a tapped star ---------- */
  var speedBtns = [].slice.call(document.querySelectorAll("[data-speed]"));
  speedBtns.forEach(function (b) { b.addEventListener("click", function () {
    var calm = b.dataset.speed === "calm"; window.BrainMap.speedK = calm ? 0.35 : 3;
    speedBtns.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
  }); });
  var lvBtns = [].slice.call(document.querySelectorAll("[data-level]"));
  lvBtns.forEach(function (b) { b.addEventListener("click", function () { if (window.__brain) window.__brain.level(+b.dataset.level); }); });
  setInterval(function () {
    if (!window.__brain || document.hidden) return; var n = window.__brain.level();
    lvBtns.forEach(function (b) { b.setAttribute("aria-pressed", +b.dataset.level === n ? "true" : "false"); });
  }, 400);
  var hudCard = document.getElementById("hud-card");
  window.BrainPick = function (id) {
    var B = window.BRAIN, n = B && B.nodes.filter(function (x) { return x.id === id; })[0]; if (!n || !hudCard) return;
    hudCard.textContent = "";
    var h = document.createElement("h3"), p = document.createElement("p"), t = document.createElement("p");
    h.textContent = n.title; p.textContent = n.claim; t.className = "hud-tags"; t.textContent = n.tags.join(" · ");
    hudCard.appendChild(h); hudCard.appendChild(p); hudCard.appendChild(t); hudCard.dataset.picked = id;
    var c = B.sky.clusters.filter(function (k) { return k.pub.some(function (q) { return q.id === id; }); })[0];
    if (c && window.__brain) window.__brain.flyTo(c.id);
  };

  /* ---------- waitlist forms: same Worker as the join page; with the placeholder URL a plain email-us line shows instead of a form ---------- */
  var send = window.BROMAN_WAITLIST_SEND || { ready: false };
  var f = document.querySelector("form.wl-form");
  if (f) (function () {
    var btn = f.querySelector(".wl-btn"), done = f.querySelector(".wl-done"), err = f.querySelector(".wl-err"), label = btn.textContent;
    if (!send.ready) { f.hidden = true; f.dataset.state = "email-fallback"; return; }
    [].forEach.call(document.querySelectorAll(".wl-honest"), function (e) { e.hidden = true; });
    [].forEach.call(document.querySelectorAll(".wl-worker-only"), function (e) { e.hidden = false; });
    f.hidden = false;
    f.addEventListener("submit", function (e) {
      e.preventDefault(); if (err) err.hidden = true; btn.disabled = true; btn.textContent = "Saving…";
      send.send(f.querySelector("[name=email]").value.trim(), (f.querySelector("[name=use]") || {}).value || "").then(function (ok) {
        btn.disabled = false; btn.textContent = label;
        if (!ok) { if (err) err.hidden = false; return; }
        f.querySelector(".wl-fields").hidden = true; done.hidden = false;
      });
    });
  })();
})();
