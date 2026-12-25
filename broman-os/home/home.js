/* eslint-disable no-var -- plain ES5 style, like the other site scripts */
/* Home page scripts: the crew shapes, the workflow strip, the clips, the waitlist forms.
   Shapes are small wireframe renderers in the look of the Broman motion kit (kit.html): glowing corners, two eyes, slow turn.
   Everything here is light: one canvas per shape, drawn only while on screen; with reduced motion each is drawn once, still. */
(function () {
  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var TAU = Math.PI * 2;

  /* ---------- shape geometry: { v: vertices, e: edge index pairs, d: 4 if the points are 4D } ---------- */
  function edgesByDistance(v, d) { var e = []; for (var i = 0; i < v.length; i++) for (var j = i + 1; j < v.length; j++) { var s = 0; for (var k = 0; k < v[i].length; k++) s += Math.pow(v[i][k] - v[j][k], 2); if (Math.abs(Math.sqrt(s) - d) < 1e-6) e.push([i, j]); } return e; }
  function norm(p) { var l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l]; }
  var tesseract = (function () { var v = []; for (var i = 0; i < 16; i++) v.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]); return { v: v, e: edgesByDistance(v, 2), d: 4, s: 0.5 }; })();
  var tetra = (function () { var v = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(norm); return { v: v, e: edgesByDistance(v, Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1], v[0][2] - v[1][2])), s: 0.95 }; })();
  var octa = { v: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], e: [], s: 0.95 };
  octa.e = edgesByDistance(octa.v, Math.SQRT2);
  var icosa = (function () { var t = (1 + Math.sqrt(5)) / 2, v = []; [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].forEach(function (p) { v.push(norm(p)); });
    var d = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1], v[0][2] - v[1][2]); return { v: v, e: edgesByDistance(v, d), s: 0.95 }; })();
  var geodesic = (function () { /* icosahedron with every edge cut in two and pushed onto the sphere: 42 corners, 120 edges */
    var v = icosa.v.slice(), mid = {}, edges = {}, key = function (a, b) { return a < b ? a + "_" + b : b + "_" + a; };
    function m(a, b) { var k = key(a, b); if (mid[k] === undefined) { mid[k] = v.length; v.push(norm([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2])); } return mid[k]; }
    function add(a, b) { edges[key(a, b)] = [a, b]; }
    var ie = icosa.e, adj = {}; ie.forEach(function (p) { (adj[p[0]] = adj[p[0]] || []).push(p[1]); (adj[p[1]] = adj[p[1]] || []).push(p[0]); });
    for (var a = 0; a < 12; a++) for (var i = 0; i < adj[a].length; i++) for (var j = i + 1; j < adj[a].length; j++) {
      var b = adj[a][i], c = adj[a][j]; if (adj[b].indexOf(c) < 0 || !(a < b && a < c)) continue; /* each face once */
      var ab = m(a, b), bc = m(b, c), ca = m(c, a);
      [[a, ab], [ab, b], [b, bc], [bc, c], [c, ca], [ca, a], [ab, bc], [bc, ca], [ca, ab]].forEach(function (p) { add(p[0], p[1]); });
    }
    return { v: v, e: Object.keys(edges).map(function (k) { return edges[k]; }), s: 0.95 }; })();
  var bipyramid = (function () { var v = [[0, 1.25, 0], [0, -1.25, 0]]; for (var i = 0; i < 6; i++) v.push([Math.cos(i * TAU / 6), 0, Math.sin(i * TAU / 6)]); var e = []; for (var k = 0; k < 6; k++) { e.push([2 + k, 2 + (k + 1) % 6], [0, 2 + k], [1, 2 + k]); } return { v: v, e: e, s: 0.75 }; })();

  function rot3(p, ax, ay) { var x = p[0], y = p[1], z = p[2], c = Math.cos(ay), s = Math.sin(ay), x2 = x * c + z * s, z2 = -x * s + z * c, c2 = Math.cos(ax), s2 = Math.sin(ax); return [x2, y * c2 - z2 * s2, y * s2 + z2 * c2]; }
  function project(shape, t) {
    var pts = shape.v.map(function (p) {
      if (shape.d === 4) { /* double rotation through the 4th dimension (xw + yz), then a slight 3D turn */
        var a = t * 0.6, b = t * 0.45, x = p[0] * Math.cos(a) - p[3] * Math.sin(a), w = p[0] * Math.sin(a) + p[3] * Math.cos(a), y = p[1] * Math.cos(b) - p[2] * Math.sin(b), z = p[1] * Math.sin(b) + p[2] * Math.cos(b), k = 1 / (2.6 - w * 0.7);
        return rot3([x * k * 1.7, y * k * 1.7, z * k * 1.7], 0.35, t * 0.2);
      }
      return rot3(p, 0.4 + Math.sin(t * 0.3) * 0.15, t * 0.5);
    });
    return pts;
  }

  /* ---------- drawing ---------- */
  function colours() { var cs = getComputedStyle(document.documentElement); return { line: cs.getPropertyValue("--accent").trim() || "#1858a8", eye: cs.getPropertyValue("--bg").trim() || "#fff" }; }
  function draw(ctx, W, kind, t, col) {
    var c = W / 2, R = W * 0.36;
    ctx.clearRect(0, 0, W, W);
    ctx.lineWidth = Math.max(1, W / 120); ctx.lineJoin = "round"; ctx.strokeStyle = col.line; ctx.fillStyle = col.line;
    var pts = [];
    if (kind === "hexes") { /* two nested hexagons, outer point-up, inner flat-top, slow breathing */
      var br = 1 + Math.sin(t * 1.05) * 0.045;
      [[1, Math.PI / 2], [0.58, 0]].forEach(function (h, idx) {
        ctx.globalAlpha = idx ? 0.9 : 1; ctx.beginPath();
        for (var i = 0; i < 6; i++) { var a = h[1] + i * TAU / 6, x = c + Math.cos(a) * R * h[0] * br, y = c + Math.sin(a) * R * h[0] * br; if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); pts.push([x, y]); }
        ctx.closePath(); ctx.stroke();
      });
      ctx.globalAlpha = 1; pts.forEach(function (p) { ctx.beginPath(); ctx.arc(p[0], p[1], W / 60, 0, TAU); ctx.fill(); });
    } else {
      var sh = SHAPES[kind], P = project(sh, t), sc = R * (sh.s || 1) * 1.15;
      var sp = P.map(function (p) { var f = 1 / (1 - p[2] * 0.18); return [c + p[0] * sc * f, c + p[1] * sc * f, p[2]]; });
      sh.e.forEach(function (e) { var a = sp[e[0]], b = sp[e[1]]; ctx.globalAlpha = 0.45 + 0.4 * ((a[2] + b[2]) / 2 + 1) / 2; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); });
      ctx.globalAlpha = 1;
      var dot = sh.v.length > 20 ? W / 130 : W / 70;
      sp.forEach(function (p) { ctx.beginPath(); ctx.arc(p[0], p[1], dot, 0, TAU); ctx.fill(); });
    }
    /* two eyes: a soft halo and a bright core; they blink every few seconds */
    var blink = reduced ? 1 : Math.max(0.12, Math.abs(Math.sin((t + 0.4) * 0.55)) > 0.985 ? 0.12 : 1), ex = W * 0.075, ey = c + W * 0.005;
    [-1, 1].forEach(function (s) {
      var x = c + s * ex, g = ctx.createRadialGradient(x, ey, 0, x, ey, W * 0.07); g.addColorStop(0, col.line); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.35; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, ey, W * 0.07, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = "#fff"; ctx.strokeStyle = col.line; ctx.lineWidth = Math.max(1, W / 150);
      ctx.beginPath(); ctx.ellipse(x, ey, W * 0.017, W * 0.027 * blink, 0, 0, TAU); ctx.fill(); ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  var SHAPES = { tesseract: tesseract, tetra: tetra, octa: octa, icosa: icosa, geodesic: geodesic, bipyramid: bipyramid };

  var cvs = [].slice.call(document.querySelectorAll("canvas[data-shape]")), live = new Set(), col = colours(), t0 = performance.now();
  function size(cv) { var w = cv.clientWidth || 160, k = Math.min(window.devicePixelRatio || 1, 2); if (cv.width !== Math.round(w * k)) { cv.width = cv.height = Math.round(w * k); } return cv.width; }
  function one(cv, t) { var W = size(cv); draw(cv.getContext("2d"), W, cv.dataset.shape, t, col); }
  cvs.forEach(function (cv) { one(cv, 1.2 + (+cv.dataset.phase || 0)); });
  if (!reduced && cvs.length) {
    if (window.IntersectionObserver) { var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) live.add(x.target); else live.delete(x.target); }); }, { rootMargin: "60px" }); cvs.forEach(function (cv) { io.observe(cv); }); } else cvs.forEach(function (cv) { live.add(cv); });
    (function tick(now) { requestAnimationFrame(tick); if (document.hidden) return; var t = (now - t0) / 1000; live.forEach(function (cv) { one(cv, t + (+cv.dataset.phase || 0)); }); })(t0);
  }
  /* colours follow the Dark/Light button */
  new MutationObserver(function () { col = colours(); cvs.forEach(function (cv) { one(cv, 1.2); }); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-skin"] });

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

  /* ---------- clips: play when in view, pause when not; with reduced motion they wait for a press ---------- */
  var vids = [].slice.call(document.querySelectorAll("video[data-clip]"));
  vids.forEach(function (v) {
    if (reduced) { v.controls = true; v.removeAttribute("autoplay"); return; }
    if (!window.IntersectionObserver) { v.controls = true; return; }
    new IntersectionObserver(function (en) {
      en.forEach(function (x) {
        if (x.isIntersecting) { if (v.preload === "none") { v.preload = "auto"; } var p = v.play(); if (p && p.catch) p.catch(function () { v.controls = true; }); } else v.pause();
      });
    }, { threshold: 0.35 }).observe(v);
  });

  /* ---------- the star map and the motion kit load late, after the page is up and the browser is idle ---------- */
  var saveData = !!(navigator.connection && navigator.connection.saveData);
  function loadJS(src) { return new Promise(function (ok, fail) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); }); }
  function idle(fn) { (window.requestIdleCallback || function (f) { setTimeout(f, 300); })(fn, { timeout: 2500 }); }
  window.BrainMap = window.BrainMap || { speedK: 3 };
  function startMap() {
    loadJS("home/brain-data.js").then(function () { return loadJS("home/brain2d.js"); }).then(function () { return loadJS("home/brain3d.js"); })
      .catch(function () { document.documentElement.classList.add("no-webgl"); }); /* the still picture stays */
  }
  var kitStarted = false;
  function startKit() {
    if (kitStarted || saveData) return; kitStarted = true;
    loadJS("home/kit.js").then(function () { if (window.__kitStart) window.__kitStart(); }).catch(function () { /* the sections stay as calm boxes */ });
  }
  function late() { idle(function () { startMap(); idle(startKit); }); }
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

  /* ---------- waitlist forms: same Worker as the join page; with the placeholder URL they say "Opening soon" and send nothing ---------- */
  var send = window.BROMAN_WAITLIST_SEND || { ready: false };
  var f = document.querySelector("form.wl-form");
  if (f) (function () {
    var btn = f.querySelector(".wl-btn"), done = f.querySelector(".wl-done"), err = f.querySelector(".wl-err"), label = btn.textContent;
    if (!send.ready) { btn.textContent = "Opening soon"; btn.disabled = true; f.dataset.state = "opening-soon"; return; }
    f.addEventListener("submit", function (e) {
      e.preventDefault(); if (err) err.hidden = true; btn.disabled = true; btn.textContent = "Saving…";
      send.send(f.querySelector("[name=email]").value.trim(), (f.querySelector("[name=use]") || {}).value || "").then(function (ok) {
        if (!ok) { btn.disabled = false; btn.textContent = label; if (err) err.hidden = false; return; }
        f.querySelector(".wl-fields").hidden = true; done.hidden = false;
      });
    });
  })();
})();
