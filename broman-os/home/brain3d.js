/* eslint-disable no-var -- prototype file, copied in with small site changes (see the note under BRAIN_SKIN) */
/* The Broman brain as a constellation: a hub sphere (Bromni) at the centre, one glowing cluster per
   knowledge area, thin arcs between related clusters, fine lines from the hub out to each cluster.
   Drag = rotate, pinch/scroll = zoom, tap a cluster name = fly in, tap a named star = show its card,
   tap Bromni = back home. A flat 2D map of the same notes is the low-power / no-WebGL fallback.
   Data: window.BRAIN from brain-data.js (built by build-brain-data.mjs; only public notes carry a title).
   Look: the "constellation" reference (black sky, additive point sprites, serif labels) in Broman colours.
   Libraries (pinned): three@0.147.0 + its OrbitControls, local copies (THREE_SRC, ORBIT_SRC). Draw calls: one Points per cluster,
   plus one each for the hub, the named stars, the cluster rings and the three line sets. */

/* REFERENCE-UI SLOT: change look here only. */
var BRAIN_SKIN = {
  sky: "#02060b",
  labelFont: '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif',
  pointSize: 3.8, hubSize: 3.4, starSize: 10,
  hubColor: "#8fe9ee", glowColor: "#FFC531",
  arcOpacity: 0.16, spokeOpacity: 0.07, webOpacity: 0.13,
  drift: 0.0005,
  home: { pos: [0, 110, 430], target: [0, 0, 0] },
  flyMs: 950
};
/* Local copies (three r147 and its OrbitControls), loaded only when the map starts. Paths are from broman-os/index.html. */
var THREE_SRC = "home/three.min.js";
var ORBIT_SRC = "home/OrbitControls.js";

/* Site changes to the prototype (everything else is the prototype as it was):
   - a tap on a named star calls window.BrainPick(id) (the page shows a small card) instead of opening note.html;
   - window.BrainMap.speedK scales the slow drift (the Calm / Live switch);
   - the loop stops while the map is off screen;
   - 3D starts on demand when the visitor asks for it on a calm / one-core device. */
window.BrainMap = window.BrainMap || { speedK: 1 };
function brainPick(id) { if (window.BrainPick) window.BrainPick(id); }

(function () {
  var el = document.getElementById("brain3d"), flat = document.getElementById("brain2d");
  if (!el) return;
  var offscreen = false;
  if (window.IntersectionObserver) new IntersectionObserver(function (es) { offscreen = !es[es.length - 1].isIntersecting; }).observe(el.parentNode);
  var data = window.BRAIN, sky = data.sky, root = document.documentElement;
  var colorOf = {}; sky.clusters.forEach(function (c) { if (c.label) colorOf[c.label] = c.color; });
  var color = function (g) { return colorOf[g] || "#c0c8d0"; };
  var deg = {}; data.nodes.forEach(function (n) { n.group = n.tags[0] || "Other"; deg[n.id] = 0; });
  data.links.forEach(function (l) { deg[l[0]]++; deg[l[1]]++; });

  var lg = document.getElementById("brain-legend");
  if (lg) lg.innerHTML = sky.clusters.filter(function (c) { return c.label; }).map(function (c) { return '<span><i style="background:' + c.color + '"></i>' + c.label + "</span>"; }).join("");

  /* ---------- 2D map: same notes, grouped by area, plain SVG ---------- */
  var built2d = false;
  function build2d() {
    if (built2d) return; built2d = true;
    if (window.Brain2D) { Brain2D.init(flat, data, { hubSrc: "home/media/bromni-mark.svg", onPick: brainPick }); return; } /* the live-landing style map (brain2d.js); the code below is the plain fallback */
    var W = 800, H = 520, cx = W / 2, cy = H / 2, pos = {}, by = {}, groups = [];
    data.nodes.forEach(function (n) { if (!by[n.group]) { by[n.group] = []; groups.push(n.group); } by[n.group].push(n); });
    groups.forEach(function (t, i) {
      var a = (i / groups.length) * 6.2832 - 1.5708, gx = cx + Math.cos(a) * 270, gy = cy + Math.sin(a) * 175, arr = by[t];
      arr.forEach(function (n, j) { var b = (j / arr.length) * 6.2832, r = arr.length > 1 ? 42 : 0; pos[n.id] = [gx + Math.cos(b) * r, gy + Math.sin(b) * r]; });
    });
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Flat map of public notes grouped by topic">';
    data.links.forEach(function (l) { var a = pos[l[0]], b = pos[l[1]]; if (a && b) s += '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="rgba(120,190,215,.22)" stroke-width="1"/>'; });
    data.nodes.forEach(function (n) {
      var p = pos[n.id];
      s += '<a href="note.html?id=' + n.id + '"><circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (5 + deg[n.id] * 1.2) + '" fill="' + color(n.group) + '"><title>' + n.title + "</title></circle></a>";
    });
    groups.forEach(function (t) { var p = pos[by[t][0].id]; s += '<text x="' + p[0] + '" y="' + (p[1] - 26) + '" text-anchor="middle" fill="#cfe0ea" font-size="13" font-family="Georgia,serif">' + t + "</text>"; });
    flat.innerHTML = s + "</svg>";
  }

  var mode = null;
  function show(m) {
    mode = m; el.hidden = m !== "3d"; flat.hidden = m !== "2d"; root.classList.toggle("brain-2d", m === "2d");
    var on3d = m === "3d" && !!window.__brain;
    var lab = document.getElementById("brain-labels"); if (lab) lab.hidden = !on3d;
    var hb = document.getElementById("hub-bromni"); if (hb) hb.hidden = !on3d;
    var lv = document.querySelector(".hud-levels"); if (lv) lv.hidden = !on3d;
    var sp = document.querySelector(".brain-speed"); if (sp) sp.hidden = !on3d;
    var tg = document.querySelector(".brain-toggle"); if (tg) tg.hidden = root.classList.contains("no-webgl");
    var lgd = document.getElementById("brain-legend"); if (lgd) lgd.hidden = m !== "3d";
    if (m === "2d") build2d();
    if (m === "3d" && !started) start3d();
    [].forEach.call(document.querySelectorAll("[data-view]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-view") === m ? "true" : "false"); });
  }
  [].forEach.call(document.querySelectorAll("[data-view]"), function (b) { b.addEventListener("click", function () { show(b.getAttribute("data-view")); }); });
  function fail() { root.classList.add("no-webgl"); show("2d"); }
  var lowPower = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var started = false;
  function load(src, cb) { var s = document.createElement("script"); s.src = src; s.onload = cb; s.onerror = fail; document.head.appendChild(s); }
  function start3d() {
    if (started) return; started = true;
    load(THREE_SRC, function () { load(ORBIT_SRC, function () { try { init3d(); } catch (e) { console.error(e); fail(); } }); });
  }
  if (lowPower) { show("2d"); return; } /* 3D is one tap away, but the script only loads when asked */
  start3d();

  /* ---------- 3D ---------- */
  function init3d() {
    var T = THREE, S = BRAIN_SKIN;
    var renderer = new T.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(S.sky, 1);
    el.appendChild(renderer.domElement);
    var scene = new T.Scene(), world = new T.Group(); scene.add(world);
    var camera = new T.PerspectiveCamera(55, 1, 1, 2500);
    camera.position.set.apply(camera.position, S.home.pos);
    var controls = new T.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
    controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.8; controls.minDistance = 30; controls.maxDistance = 800;
    renderer.domElement.style.touchAction = "pan-y"; /* site change: a finger on the map can still scroll the page up and down */

    /* soft round sprite for every point */
    var cv = document.createElement("canvas"); cv.width = cv.height = 64;
    var cx = cv.getContext("2d"), g = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
    cx.fillStyle = g; cx.fillRect(0, 0, 64, 64);
    var sprite = new T.CanvasTexture(cv);
    function pointsMat(col, size, op) {
      return new T.PointsMaterial({ size: size, map: sprite, color: col, transparent: true, opacity: op || 1, depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true });
    }
    function pts(flatArr, mat) { var geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(new Float32Array(flatArr), 3)); var p = new T.Points(geo, mat); p.frustumCulled = false; world.add(p); return p; }

    /* hub: a sphere of glowing points + a soft glow behind it */
    pts(sky.hub, pointsMat(S.hubColor, S.hubSize, 1));
    var glowCv = document.createElement("canvas"); glowCv.width = glowCv.height = 128;
    var gx = glowCv.getContext("2d"), gg = gx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gg.addColorStop(0, "rgba(60,198,207,.55)"); gg.addColorStop(0.4, "rgba(60,198,207,.14)"); gg.addColorStop(1, "rgba(0,0,0,0)");
    gx.fillStyle = gg; gx.fillRect(0, 0, 128, 128);
    var glow = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(glowCv), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.set(90, 90, 1); world.add(glow);

    /* clusters: one Points each */
    var clusters = {}, webPos = [], webCol = [], spokePos = [], spokeCol = [], ringPos = [], ringCol = [], starPos = [], starCol = [], stars = [];
    sky.clusters.forEach(function (c) {
      var col = new T.Color(c.color), dim = !c.label;
      if (c.n) pts(c.pts, pointsMat(c.color, S.pointSize, dim ? 0.45 : 0.9));
      clusters[c.id] = c;
      /* web: short lines between near neighbours inside the cluster (cheap: consecutive random pairs) */
      for (var i = 0; i < Math.min(c.n - 3, 70); i++) {
        var a = ((i * 37) % (c.n - 3)) * 3, b = a + 3 * (1 + (i % 3));
        webPos.push(c.pts[a], c.pts[a + 1], c.pts[a + 2], c.pts[b], c.pts[b + 1], c.pts[b + 2]);
        webCol.push(col.r, col.g, col.b, col.r, col.g, col.b);
      }
      /* spokes: hub to a handful of the cluster's points */
      for (var k = 0; k < Math.min(c.n, 26); k++) {
        var q = ((k * 53) % c.n) * 3;
        spokePos.push(0, 0, 0, c.pts[q], c.pts[q + 1], c.pts[q + 2]);
        spokeCol.push(0.56, 0.91, 0.93, col.r, col.g, col.b);
      }
      /* ring marker at the centre */
      if (c.label) for (var s = 0; s < 24; s++) {
        var a1 = (s / 24) * 6.2832, a2 = ((s + 1) / 24) * 6.2832, r = 5;
        ringPos.push(c.c[0] + Math.cos(a1) * r, c.c[1], c.c[2] + Math.sin(a1) * r, c.c[0] + Math.cos(a2) * r, c.c[1], c.c[2] + Math.sin(a2) * r);
        for (var z = 0; z < 2; z++) ringCol.push(col.r, col.g, col.b);
      }
      c.pub.forEach(function (p) { starPos.push(p.p[0], p.p[1], p.p[2]); starCol.push(col.r, col.g, col.b); stars.push({ id: p.id, c: c, v: new T.Vector3(p.p[0], p.p[1], p.p[2]) }); });
    });
    function lines(pos, col, op) {
      var geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute("color", new T.BufferAttribute(new Float32Array(col), 3));
      var l = new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false }));
      l.frustumCulled = false; world.add(l); return l;
    }
    /* arcs between related clusters: quadratic curves bowed away from the hub, like the reference */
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
    var starMat = new T.PointsMaterial({ size: S.starSize, map: sprite, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true });
    var starObj = new T.Points(starGeo, starMat); starObj.frustumCulled = false; world.add(starObj);

    /* HTML labels: serif names per cluster, one tiny title per named star while a cluster is open */
    var labBox = document.getElementById("brain-labels"), hubImg = document.getElementById("hub-bromni"), focus = null;
    var noteById = {}; data.nodes.forEach(function (n) { noteById[n.id] = n; });
    sky.clusters.forEach(function (c) {
      if (!c.label) return;
      var d = document.createElement("button"); d.type = "button"; d.className = "cl-label"; d.textContent = c.label;
      d.style.fontFamily = S.labelFont; d.style.color = "#eef5f8";
      d.addEventListener("click", function (e) { e.stopPropagation(); flyTo(c); });
      labBox.appendChild(d); c.el = d; c.v = new T.Vector3(c.c[0], c.c[1], c.c[2]);
    });
    stars.forEach(function (s) {
      var d = document.createElement("a"); d.className = "st-label"; d.href = "#" + s.id; d.addEventListener("click", function (e) { e.preventDefault(); brainPick(s.id); }); d.textContent = noteById[s.id].title; d.style.fontFamily = S.labelFont; d.hidden = true;
      labBox.appendChild(d); s.el = d;
    });
    if (hubImg) hubImg.addEventListener("click", function (e) { e.stopPropagation(); flyHome(); });

    /* fly in / out */
    var tween = null;
    function fly(pos, tgt, f) {
      focus = f; var p0 = camera.position.clone(), t0 = controls.target.clone(), t1 = new T.Vector3().fromArray(tgt), p1 = new T.Vector3().fromArray(pos);
      tween = { t: 0, p0: p0, t0: t0, p1: p1, t1: t1, start: performance.now() };
    }
    function flyTo(c) {
      var w = c.v.clone().applyMatrix4(world.matrixWorld), dir = w.clone().normalize();
      var pos = w.clone().add(dir.multiplyScalar(70)).add(new T.Vector3(0, 22, 0));
      fly(pos.toArray(), w.toArray(), c);
    }
    function flyHome() { fly(S.home.pos, S.home.target, null); }
    var ease = function (t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };

    /* picking: a tap (not a drag) on a named star opens it; on a cluster centre flies in */
    var down = null, tmp = new T.Vector3();
    function screenOf(v) { tmp.copy(v).applyMatrix4(world.matrixWorld).project(camera); return { x: (tmp.x * 0.5 + 0.5) * el.clientWidth, y: (-tmp.y * 0.5 + 0.5) * el.clientHeight, z: tmp.z }; }
    renderer.domElement.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    renderer.domElement.addEventListener("pointerup", function (e) {
      if (!down) return; var moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
      if (moved > 8 || dt > 600) return;
      var r = renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, best = null, bd = 26;
      stars.forEach(function (s) { var p = screenOf(s.v); if (p.z > 1) return; var d = Math.hypot(p.x - mx, p.y - my); if (d < bd) { bd = d; best = s; } });
      if (best) { brainPick(best.id); return; }
      var bc = null, cd = 70;
      sky.clusters.forEach(function (c) { if (!c.label) return; var p = screenOf(c.v); if (p.z > 1) return; var d = Math.hypot(p.x - mx, p.y - my); if (d < cd) { cd = d; bc = c; } });
      if (bc) flyTo(bc); else if (focus) flyHome();
    });
    var idle = null, drifting = true;
    function pause() { drifting = false; clearTimeout(idle); idle = setTimeout(function () { drifting = !focus; }, 5000); }
    renderer.domElement.addEventListener("pointerdown", pause);
    renderer.domElement.addEventListener("wheel", pause, { passive: true });

    function fit() {
      var w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / h;
      /* keep the sky clear of the headline: shift the view right on wide screens, down on phones */
      if (w >= 800) camera.setViewOffset(w, h, -w * 0.2, 0, w, h); else camera.setViewOffset(w, h, 0, -h * 0.02, w, h); /* site change: phone hero is taller, map sits between the headline and the card */
      camera.zoom = w < 800 ? 0.62 : 1;
      camera.updateProjectionMatrix();
    }
    fit(); window.addEventListener("resize", fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(el);

    function place(node, v, dy) {
      var p = screenOf(v); var ok = p.z < 1 && p.x > -40 && p.x < el.clientWidth + 40;
      node.style.display = ok ? "" : "none"; if (ok) node.style.transform = "translate(" + Math.round(p.x) + "px," + Math.round(p.y + (dy || 0)) + "px) translate(-50%,-50%)";
    }
    var hubV = new T.Vector3(0, 0, 0), frames = 0;
    /* Area names sit beside their ring marker, never over the headline, buttons or Bromni, and never over each other.
       A name that would collide is hidden (the ring stays; tap it to fly in). */
    var stage = el.parentNode, forbid = [], overlap = function (a, b) { return a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1]; };
    function labelPass() {
      var sr = stage.getBoundingClientRect(), W = el.clientWidth, H = el.clientHeight; forbid = [];
      [].forEach.call(stage.querySelectorAll(".brain-copy h1, .brain-copy .sm-lede, .brain-copy .sm-actions, .brain-controls, .brain-hud, .hero-bromni"), function (n) {
        var r = n.getBoundingClientRect(); forbid.push([r.left - sr.left - 8, r.top - sr.top - 8, r.width + 16, r.height + 16]);
      });
      var hp = screenOf(hubV); forbid.push([hp.x - 34, hp.y - 34, 68, 68]);
      var kept = [], list = sky.clusters.filter(function (c) { return c.el; }).map(function (c) { return { c: c, p: screenOf(c.v) }; }).sort(function (a, b) { return a.p.z - b.p.z; });
      list.forEach(function (o) {
        var e = o.c.el; e.style.display = ""; var w = e.offsetWidth, h = e.offsetHeight, x = o.p.x + 14, y = o.p.y - h / 2;
        if (x + w > W - 4) x = o.p.x - 14 - w;
        var r = [x, y, w, h], ok = o.p.z < 1 && x > 2 && x + w < W - 2 && y > 2 && y + h < H - 2;
        if (ok) for (var i = 0; i < forbid.length && ok; i++) if (overlap(r, forbid[i])) ok = false;
        if (ok) for (var j = 0; j < kept.length && ok; j++) if (overlap(r, kept[j])) ok = false;
        if (ok) { kept.push(r); e.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)"; } else e.style.display = "none";
      });
    }
    function loop() {
      requestAnimationFrame(loop);
      if (mode !== "3d" || document.hidden || offscreen) return;
      if (tween) {
        var t = Math.min(1, (performance.now() - tween.start) / S.flyMs), k = ease(t);
        camera.position.lerpVectors(tween.p0, tween.p1, k); controls.target.lerpVectors(tween.t0, tween.t1, k);
        if (t >= 1) { tween = null; drifting = !focus; }
      } else if (drifting && !focus) world.rotation.y += S.drift * window.BrainMap.speedK;
      controls.update(); world.updateMatrixWorld();
      if (frames % 3 === 0) labelPass();
      stars.forEach(function (s) { s.el.hidden = !(focus && focus === s.c); if (!s.el.hidden) place(s.el, s.v, 12); });
      if (hubImg) place(hubImg, hubV, 0);
      renderer.render(scene, camera);
      if (++frames === 2) root.classList.add("brain-ready");
    }
    window.__brain = { renderer: renderer, scene: scene, camera: camera, calls: function () { return renderer.info.render.calls; }, points: function () { return renderer.info.render.points; }, flyTo: function (id) { flyTo(clusters[id]); }, home: flyHome,
      /* the three zoom levels: 1 whole map, 2 closer in, 3 inside one area. level() reads or sets it. */
      level: function (n) {
        if (n === 1) flyHome();
        else if (n === 2) { focus = null; fly([S.home.pos[0] * 0.55, S.home.pos[1] * 0.55, S.home.pos[2] * 0.55], S.home.target, null); }
        else if (n === 3) { var best = sky.clusters.filter(function (c) { return c.label; }).sort(function (a, b) { return b.pub.length - a.pub.length; })[0]; flyTo(best); }
        else return focus ? 3 : camera.position.length() > 330 ? 1 : 2;
      } };
    show("3d"); loop();
  }
})();
