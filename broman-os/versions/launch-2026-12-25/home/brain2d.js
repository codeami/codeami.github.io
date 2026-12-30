/* eslint-disable no-var -- prototype file, copied in with small site changes (violet-black ground to Broman blue; taps call onPick) */
/* Flat brain map: the 2D view of the same generated data as the 3D brain (brain-data.js).
   Layout and style follow the live codeami.github.io landing map (dark violet-black ground, a glowing
   hub with spokes to ringed area nodes, a faint glowing dot lattice, uppercase mono area labels with a
   count, small coloured note labels, drag to pan, wheel/pinch to zoom, tap a note to show its card),
   in Broman colours. Public notes carry titles; every other point is an unlabelled dot.
   Canvas 2D, redrawn on pan/zoom only, so it is cheap on a phone. */
window.Brain2D = (function () {
  function init(box, data, opts) {
    opts = opts || {};
    var sky = data.sky, S = 1.7; /* world units to map units */
    var cv = document.createElement("canvas"); cv.style.cssText = "width:100%;height:100%;display:block;touch-action:none;cursor:grab";
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Flat map of the knowledge base. Drag to pan, scroll to zoom, tap a named note to show its card.");
    box.appendChild(cv);
    var ctx = cv.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    var hubImg = new Image(); if (opts.hubSrc) { hubImg.src = opts.hubSrc; hubImg.onload = draw; }
    var noteById = {}; data.nodes.forEach(function (n) { noteById[n.id] = n; });
    var C = sky.clusters.map(function (c) { return { c: c, x: c.c[0] * S, y: c.c[2] * S + c.c[1] * 0.5, col: c.color, named: !!c.label }; });
    var cById = {}; C.forEach(function (k) { cById[k.c.id] = k; });
    /* soft glow sprites, one per colour, made once */
    var glows = {};
    function glow(col) {
      if (glows[col]) return glows[col];
      var g = document.createElement("canvas"); g.width = g.height = 128; var x = g.getContext("2d"), r = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, col + "cc"); r.addColorStop(0.35, col + "44"); r.addColorStop(1, col + "00"); x.fillStyle = r; x.fillRect(0, 0, 128, 128); return (glows[col] = g);
    }
    /* hex-ish lattice of faint glowing dots, tinted by the nearest area, like the live map */
    var lattice = [], step = 46;
    for (var gy = -22; gy <= 22; gy++) for (var gx = -30; gx <= 30; gx++) { /* fills the whole field, like the live map */
      var x = gx * step + (gy % 2 ? step / 2 : 0), y = gy * step * 0.87, best = null, bd = 1e9;
      C.forEach(function (k) { var d = (k.x - x) * (k.x - x) + (k.y - y) * (k.y - y); if (d < bd) { bd = d; best = k; } });
      lattice.push([x, y, best.col, Math.max(0.05, 0.2 - Math.sqrt(bd) / 1800)]);
    }
    /* hexagon room markers around the edge: one per area, single letter, in the direction of its cluster */
    var hexes = C.filter(function (k) { return k.named; }).map(function (k) {
      var a = Math.atan2(k.y, k.x), R = 500; return { x: Math.cos(a) * R, y: Math.sin(a) * R * 0.75, col: k.col, ch: k.c.label.charAt(0).toUpperCase() };
    });
    /* only the best-linked few notes per area get a label; the rest are plain dots (hover or tap shows the title) */
    var degOf = {}; data.links.forEach(function (l) { degOf[l[0]] = (degOf[l[0]] || 0) + 1; degOf[l[1]] = (degOf[l[1]] || 0) + 1; });
    /* public notes in map space */
    var notes = [];
    sky.clusters.forEach(function (c) {
      var arr = c.pub.map(function (p) { return { id: p.id, x: p.p[0] * S, y: p.p[2] * S + p.p[1] * 0.5, col: c.color }; });
      arr.sort(function (a, b) { return (degOf[b.id] || 0) - (degOf[a.id] || 0); });
      arr.forEach(function (n, i) { n.labelled = i < 4; notes.push(n); });
    });
    var hov = null;

    var V = { k: 1, x: 0, y: 0 }, W = 0, H = 0;
    function resize() {
      W = box.clientWidth; H = box.clientHeight; cv.width = W * dpr; cv.height = H * dpr;
      var fit = Math.min(W, H) / 1000; if (!V.set) { V.k = Math.max(0.3, fit * (W >= 800 ? 1.25 : 1.35)); V.x = W >= 800 ? W * 0.69 : W / 2; V.y = W >= 800 ? H * 0.52 : H * 0.62; V.set = true; }
      draw();
    }
    function sx(x) { return V.x + x * V.k; } function sy(y) { return V.y + y * V.k; }
    function draw() {
      if (!W) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = "#06101a"; ctx.fillRect(0, 0, W, H); /* Broman blue (the prototype used a violet-black) */
      ctx.globalCompositeOperation = "lighter";
      lattice.forEach(function (d) { var r = 26 * V.k; ctx.globalAlpha = d[3]; ctx.drawImage(glow(d[2]), sx(d[0]) - r, sy(d[1]) - r, r * 2, r * 2); });
      /* dust points */
      C.forEach(function (k) {
        var a = k.named ? 0.5 : 0.28; ctx.globalAlpha = a; ctx.fillStyle = k.col; var p = k.c.pts, sz = Math.max(1, 1.3 * V.k);
        for (var i = 0; i < p.length; i += 3) ctx.fillRect(sx(p[i] * S) - sz / 2, sy(p[i + 2] * S + p[i + 1] * 0.5) - sz / 2, sz, sz);
      });
      /* spokes */
      ctx.globalAlpha = 0.3; ctx.lineWidth = 1;
      C.forEach(function (k) { if (!k.named) return; ctx.strokeStyle = k.col; ctx.beginPath(); ctx.moveTo(sx(0), sy(0)); ctx.lineTo(sx(k.x), sy(k.y)); ctx.stroke(); });
      /* arcs between related areas */
      ctx.globalAlpha = 0.16;
      sky.arcs.forEach(function (pr) { var a = cById[pr[0]], b = cById[pr[1]]; if (!a || !b) return; ctx.strokeStyle = a.col; ctx.beginPath(); ctx.moveTo(sx(a.x), sy(a.y)); ctx.quadraticCurveTo(sx((a.x + b.x) / 2 * 1.35), sy((a.y + b.y) / 2 * 1.35), sx(b.x), sy(b.y)); ctx.stroke(); });
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
      /* area nodes: halo, ring, uppercase mono label with count */
      var MONO = '"JetBrains Mono",ui-monospace,Menlo,monospace', taken = [], kk = Math.max(0.8, V.k);
      function free(x, y, w, h) { for (var i = 0; i < taken.length; i++) { var t = taken[i]; if (x < t[0] + t[2] && x + w > t[0] && y < t[1] + t[3] && y + h > t[1]) return false; } taken.push([x, y, w, h]); return true; }
      /* hexagon room markers around the edge, one letter each */
      ctx.textAlign = "center"; ctx.font = "700 " + Math.max(11, 15 * kk) + "px " + MONO;
      hexes.forEach(function (h) {
        var x = sx(h.x), y = sy(h.y), r = 16 * kk; ctx.strokeStyle = h.col; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5; ctx.beginPath();
        for (var i = 0; i < 6; i++) { var a = Math.PI / 6 + i * Math.PI / 3; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); ctx.stroke();
        ctx.fillStyle = h.col; ctx.fillText(h.ch, x, y + 5 * kk); ctx.globalAlpha = 1;
      });
      ctx.font = "600 " + Math.max(10, 11.5 * Math.min(1.3, V.k)) + "px " + MONO; ctx.textAlign = "left";
      C.forEach(function (k) {
        if (!k.named) return; var r = 70 * V.k; ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.5; ctx.drawImage(glow(k.col), sx(k.x) - r, sy(k.y) - r, r * 2, r * 2); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
        ctx.strokeStyle = k.col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), 9 * Math.max(0.8, V.k), 0, 6.2832); ctx.stroke();
        /* name in small caps with its count, beside the ring; flips left near the right edge, skipped if it would overlap */
        var txt = k.c.label + "  " + k.c.n; if ("fontVariantCaps" in ctx) ctx.fontVariantCaps = "small-caps"; var w = ctx.measureText(txt).width, th = 14 * kk;
        var lx = sx(k.x) + 16 * kk; if (lx + w > W - 6) lx = sx(k.x) - 16 * kk - w;
        if (free(lx, sy(k.y) - th / 2, w, th)) { ctx.fillStyle = k.col; ctx.globalAlpha = 0.9; ctx.fillText(txt, lx, sy(k.y) + 4); ctx.globalAlpha = 1; }
        if ("fontVariantCaps" in ctx) ctx.fontVariantCaps = "normal";
      });
      /* hub: Bromni in a glowing ring */
      var hr = 60 * V.k; ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.6; ctx.drawImage(glow("#3CC6CF"), sx(0) - hr, sy(0) - hr, hr * 2, hr * 2); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
      var br = 17 * Math.max(0.9, V.k); ctx.strokeStyle = "#3CC6CF"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx(0), sy(0), br + 5, 0, 6.2832); ctx.stroke();
      if (hubImg.complete && hubImg.naturalWidth) ctx.drawImage(hubImg, sx(0) - br, sy(0) - br, br * 2, br * 2);
      /* caption under the centre node, like the live map's centre label */
      ctx.font = "600 " + Math.max(10, 10.5 * Math.min(1.2, V.k)) + "px " + MONO; ctx.textAlign = "center"; ctx.fillStyle = "#3CC6CF"; ctx.globalAlpha = 0.8;
      ctx.fillText("BROMNI", sx(0), sy(0) + br + 22); ctx.globalAlpha = 1; free(sx(0) - 40, sy(0) - br - 8, 80, br * 2 + 36);
      /* named notes: dot + small coloured mono label */
      ctx.font = Math.max(10, 10.5 * Math.min(1.3, V.k)) + 'px "JetBrains Mono",ui-monospace,Menlo,monospace'; ctx.textAlign = "left";
      notes.forEach(function (n) {
        var x = sx(n.x), y = sy(n.y); ctx.fillStyle = n.col; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 6.2832); ctx.fill();
        /* about 4 labelled notes per area; the others show their title only on hover or tap; a label that would overlap another is skipped */
        if ((n.labelled && V.k > 0.45) || n === hov) {
          var t = noteById[n.id].title; if (t.length > 24) t = t.slice(0, 23) + "…"; var w = ctx.measureText(t).width, lx = x + 7;
          if (lx + w > W - 4) lx = x - 7 - w;
          if (n === hov || free(lx, y - 7, w, 14)) { if (n === hov) { ctx.fillStyle = "#06101a"; ctx.fillRect(lx - 3, y - 9, w + 6, 18); ctx.fillStyle = n.col; } ctx.fillText(t, lx, y + 3); }
        }
      });
    }
    /* drag to pan, wheel or pinch to zoom, tap a note to show its card */
    var ptrs = {}, last = null, pinch = null, downAt = null;
    function zoomAt(f, px, py) { var k = Math.max(0.25, Math.min(4, V.k * f)); V.x = px - (px - V.x) * (k / V.k); V.y = py - (py - V.y) * (k / V.k); V.k = k; draw(); }
    cv.addEventListener("wheel", function (e) { e.preventDefault(); var r = cv.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    cv.addEventListener("pointerdown", function (e) { cv.setPointerCapture(e.pointerId); ptrs[e.pointerId] = [e.clientX, e.clientY]; downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; last = [e.clientX, e.clientY]; cv.style.cursor = "grabbing"; });
    cv.addEventListener("pointermove", function (e) {
      if (!ptrs[e.pointerId]) { hit(e, true); return; }
      ptrs[e.pointerId] = [e.clientX, e.clientY]; var ids = Object.keys(ptrs);
      if (ids.length >= 2) { var a = ptrs[ids[0]], b = ptrs[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { var r = cv.getBoundingClientRect(); zoomAt(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); } pinch = d; downAt = null; }
      else { V.x += e.clientX - last[0]; V.y += e.clientY - last[1]; last = [e.clientX, e.clientY]; draw(); }
    });
    function up(e) {
      delete ptrs[e.pointerId]; pinch = null; cv.style.cursor = "grab"; last = null;
      if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 8 && performance.now() - downAt.t < 600) hit(e, false);
      downAt = null;
    }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    function hit(e, hover) {
      var r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, best = null, bd = 22;
      notes.forEach(function (n) { var d = Math.hypot(sx(n.x) + 40 - mx > 0 && mx > sx(n.x) ? 0 : sx(n.x) - mx, sy(n.y) - my); var d2 = Math.hypot(sx(n.x) - mx, sy(n.y) - my); d = Math.min(d2, (mx > sx(n.x) && mx < sx(n.x) + 150) ? Math.abs(sy(n.y) - my) : 1e9); if (d < bd) { bd = d; best = n; } });
      if (hover) { cv.style.cursor = best ? "pointer" : "grab"; if (best !== hov) { hov = best; draw(); } return; }
      if (best) { if (opts.onPick) opts.onPick(best.id); else location.href = "note.html?id=" + encodeURIComponent(best.id); }
    }
    window.addEventListener("resize", resize); if (window.ResizeObserver) new ResizeObserver(resize).observe(box);
    resize();
    return { redraw: resize };
  }
  return { init: init };
})();
