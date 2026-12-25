/* eslint-disable no-var -- kept in the prototype's ES5 style so it stays a copy of brain3d.js */
/* The hero star map: the Broman brain drawn as a constellation. Bromni's hub sits in the middle, one glowing cluster per area of notes.
   Reused from the website plan prototype (brain3d.js): same data (brain-data.js, public notes only), same look, same draw calls.
   Changes for the home page: no note links, no fly-in, drag to turn it (sideways and up/down), page scroll is never captured.
   three.js (r147, vendored in this folder) loads only after the page has finished loading. With reduced motion, a one-core device,
   no WebGL or a failed load, the still picture stays and the page works the same. */
(function () {
  var stage = document.getElementById("starmap");
  if (!stage || !window.BRAIN) return;
  var el = stage.querySelector(".sm-canvas"), labels = stage.querySelector(".sm-labels"), root = document.documentElement;
  var data = window.BRAIN, sky = data.sky;
  var SKIN = { sky: "#02060b", pointSize: 3.8, hubSize: 3.4, starSize: 10, hubColor: "#8fe9ee", arcOpacity: 0.16, spokeOpacity: 0.07, webOpacity: 0.13, drift: 0.0005, home: [0, 110, 430] };
  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var weak = navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2;
  var playBtn = document.getElementById("starmap-play");

  function fail() { root.classList.add("no-webgl"); }
  function start() {
    if (stage.dataset.started) return; stage.dataset.started = "1";
    if (playBtn) playBtn.hidden = true;
    var s = document.createElement("script"); s.src = "home/three.min.js"; s.onerror = fail;
    s.onload = function () { try { init(); } catch (e) { console.error(e); fail(); } };
    document.head.appendChild(s);
  }
  if (reduced || weak) {
    if (playBtn) { playBtn.hidden = false; playBtn.addEventListener("click", start); }
    return;
  }
  function later(fn) { if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout: 2500 }); else setTimeout(fn, 600); }
  if (document.readyState === "complete") later(start); else window.addEventListener("load", function () { later(start); });

  function init() {
    var T = THREE, S = SKIN;
    var renderer = new T.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(S.sky, 1);
    el.appendChild(renderer.domElement);
    var scene = new T.Scene(), world = new T.Group(); scene.add(world);
    var camera = new T.PerspectiveCamera(55, 1, 1, 2500);
    camera.position.set(S.home[0], S.home[1], S.home[2]); camera.lookAt(0, 0, 0);

    var cv = document.createElement("canvas"); cv.width = cv.height = 64;
    var cx = cv.getContext("2d"), g = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
    cx.fillStyle = g; cx.fillRect(0, 0, 64, 64);
    var sprite = new T.CanvasTexture(cv);
    function pointsMat(col, size, op) { return new T.PointsMaterial({ size: size, map: sprite, color: col, transparent: true, opacity: op || 1, depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true }); }
    function pts(flatArr, mat) { var geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(new Float32Array(flatArr), 3)); var p = new T.Points(geo, mat); p.frustumCulled = false; world.add(p); return p; }

    pts(sky.hub, pointsMat(S.hubColor, S.hubSize, 1));
    var glowCv = document.createElement("canvas"); glowCv.width = glowCv.height = 128;
    var gx = glowCv.getContext("2d"), gg = gx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gg.addColorStop(0, "rgba(255,197,49,.55)"); gg.addColorStop(0.4, "rgba(60,198,207,.14)"); gg.addColorStop(1, "rgba(0,0,0,0)");
    gx.fillStyle = gg; gx.fillRect(0, 0, 128, 128);
    var glow = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(glowCv), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.set(90, 90, 1); world.add(glow);

    var clusters = {}, webPos = [], webCol = [], spokePos = [], spokeCol = [], ringPos = [], ringCol = [], starPos = [], starCol = [];
    sky.clusters.forEach(function (c) {
      var col = new T.Color(c.color), dim = !c.label;
      if (c.n) pts(c.pts, pointsMat(c.color, S.pointSize, dim ? 0.45 : 0.9));
      clusters[c.id] = c;
      for (var i = 0; i < Math.min(c.n - 3, 70); i++) {
        var a = ((i * 37) % (c.n - 3)) * 3, b = a + 3 * (1 + (i % 3));
        webPos.push(c.pts[a], c.pts[a + 1], c.pts[a + 2], c.pts[b], c.pts[b + 1], c.pts[b + 2]);
        webCol.push(col.r, col.g, col.b, col.r, col.g, col.b);
      }
      for (var k = 0; k < Math.min(c.n, 26); k++) {
        var q = ((k * 53) % c.n) * 3;
        spokePos.push(0, 0, 0, c.pts[q], c.pts[q + 1], c.pts[q + 2]);
        spokeCol.push(1, 0.85, 0.4, col.r, col.g, col.b);
      }
      if (c.label) for (var s = 0; s < 24; s++) {
        var a1 = (s / 24) * 6.2832, a2 = ((s + 1) / 24) * 6.2832, r = 5;
        ringPos.push(c.c[0] + Math.cos(a1) * r, c.c[1], c.c[2] + Math.sin(a1) * r, c.c[0] + Math.cos(a2) * r, c.c[1], c.c[2] + Math.sin(a2) * r);
        for (var z = 0; z < 2; z++) ringCol.push(col.r, col.g, col.b);
      }
      c.pub.forEach(function (p) { starPos.push(p.p[0], p.p[1], p.p[2]); starCol.push(col.r, col.g, col.b); });
    });
    function lines(pos, col, op) {
      var geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute("color", new T.BufferAttribute(new Float32Array(col), 3));
      var l = new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false }));
      l.frustumCulled = false; world.add(l); return l;
    }
    var arcPos = [], arcCol = [];
    sky.arcs.forEach(function (pair) {
      var A = clusters[pair[0]], B = clusters[pair[1]]; if (!A || !B) return;
      var m = [(A.c[0] + B.c[0]) / 2, (A.c[1] + B.c[1]) / 2, (A.c[2] + B.c[2]) / 2], len = Math.hypot(m[0], m[1], m[2]) || 1;
      var ctrl = [m[0] * (1 + 140 / len), m[1] * (1 + 140 / len) + 40, m[2] * (1 + 140 / len)], ca = new T.Color(A.color), cb = new T.Color(B.color), prev = null;
      for (var i = 0; i <= 28; i++) {
        var t = i / 28, u = 1 - t, p = [0, 1, 2].map(function (d) { return u * u * A.c[d] + 2 * u * t * ctrl[d] + t * t * B.c[d]; });
        if (prev) { arcPos.push(prev[0], prev[1], prev[2], p[0], p[1], p[2]); var cm = ca.clone().lerp(cb, t); arcCol.push(cm.r, cm.g, cm.b, cm.r, cm.g, cm.b); }
        prev = p;
      }
    });
    lines(arcPos, arcCol, S.arcOpacity); lines(spokePos, spokeCol, S.spokeOpacity); lines(webPos, webCol, S.webOpacity); lines(ringPos, ringCol, 0.7);
    var starGeo = new T.BufferGeometry();
    starGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(starPos), 3));
    starGeo.setAttribute("color", new T.BufferAttribute(new Float32Array(starCol), 3));
    var starObj = new T.Points(starGeo, new T.PointsMaterial({ size: S.starSize, map: sprite, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true }));
    starObj.frustumCulled = false; world.add(starObj);

    /* area names, drawn as text beside each ring; one that would hit the headline or another name is hidden */
    sky.clusters.forEach(function (c) {
      if (!c.label) return;
      var d = document.createElement("span"); d.className = "sm-label"; d.textContent = c.label;
      labels.appendChild(d); c.el = d; c.v = new T.Vector3(c.c[0], c.c[1], c.c[2]);
    });

    function fit() {
      var w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
      renderer.setSize(w, h); camera.aspect = w / h;
      if (w >= 800) camera.setViewOffset(w, h, -w * 0.2, 0, w, h); else camera.setViewOffset(w, h, 0, -h * 0.24, w, h);
      camera.zoom = w < 800 ? 0.62 : 1;
      camera.updateProjectionMatrix();
    }
    fit(); window.addEventListener("resize", fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(el);

    /* drag to turn: sideways spins, up/down tilts; touch-action: pan-y keeps vertical page scroll */
    var drag = null, tilt = 0, drifting = true, idle = null;
    el.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; drifting = false; clearTimeout(idle); el.setPointerCapture(e.pointerId); });
    el.addEventListener("pointermove", function (e) {
      if (!drag) return;
      world.rotation.y += (e.clientX - drag.x) * 0.005;
      tilt = Math.max(-0.7, Math.min(0.7, tilt + (e.clientY - drag.y) * 0.003)); world.rotation.x = tilt;
      drag = { x: e.clientX, y: e.clientY };
    });
    function up() { drag = null; clearTimeout(idle); idle = setTimeout(function () { drifting = true; }, 4000); }
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);

    var tmp = new T.Vector3();
    function screenOf(v) { tmp.copy(v).applyMatrix4(world.matrixWorld).project(camera); return { x: (tmp.x * 0.5 + 0.5) * el.clientWidth, y: (-tmp.y * 0.5 + 0.5) * el.clientHeight, z: tmp.z }; }
    var overlap = function (a, b) { return a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1]; };
    function labelPass() {
      var sr = stage.getBoundingClientRect(), W = el.clientWidth, H = el.clientHeight, forbid = [];
      [].forEach.call(stage.querySelectorAll(".sm-copy h1, .sm-copy .sm-lede, .sm-copy .sm-btn, .sm-copy .sm-note"), function (n) {
        var r = n.getBoundingClientRect(); forbid.push([r.left - sr.left - 8, r.top - sr.top - 8, r.width + 16, r.height + 16]);
      });
      var hp = screenOf(new T.Vector3(0, 0, 0)); forbid.push([hp.x - 34, hp.y - 34, 68, 68]);
      var kept = [], list = sky.clusters.filter(function (c) { return c.el; }).map(function (c) { return { c: c, p: screenOf(c.v) }; }).sort(function (a, b) { return a.p.z - b.p.z; });
      list.forEach(function (o) {
        var e = o.c.el; e.style.display = ""; var w = e.offsetWidth, h = e.offsetHeight, x = o.p.x + 12, y = o.p.y - h / 2;
        if (x + w > W - 4) x = o.p.x - 12 - w;
        var r = [x, y, w, h], ok = o.p.z < 1 && x > 2 && x + w < W - 2 && y > 2 && y + h < H - 2;
        for (var i = 0; ok && i < forbid.length; i++) if (overlap(r, forbid[i])) ok = false;
        for (var j = 0; ok && j < kept.length; j++) if (overlap(r, kept[j])) ok = false;
        if (ok) { kept.push(r); e.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)"; } else e.style.display = "none";
      });
    }
    var frames = 0, visible = true;
    if (window.IntersectionObserver) new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }).observe(stage);
    function loop() {
      requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      if (drifting) world.rotation.y += S.drift;
      world.updateMatrixWorld();
      if (frames % 4 === 0) labelPass();
      renderer.render(scene, camera);
      if (++frames === 2) root.classList.add("brain-ready");
    }
    window.__starmap = { renderer: renderer, calls: function () { return renderer.info.render.calls; } };
    loop();
  }
})();
