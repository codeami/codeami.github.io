/* The one saved site-wide colour theme, kept in localStorage as "palette" (an id from the desktop app's theme list; the list below is generated
   by tools/gen-themes.mjs). Each theme is dark or light, and that decides the skin: "hud" (dark) or "calm" (light), kept as "skin" and as "broman-theme"
   ("dark" or "light", shared with the harness posts) so older code and the posts agree. Also the map look (below).
   With no saved choice the theme is Rosé Pine Moon, or Rosé Pine Dawn when the browser asks for light; an older saved skin picks Moon or Dawn the same way.
   Every page loads this in the head, so data-palette, data-skin and data-theme are set before the body is drawn and no page flashes the wrong colours.
   The picker is a <select class="theme"> that takes the place of the old Dark/Light button (id "theme") and is added to any top bar without one;
   a change in one tab reaches the others. A page that flips data-theme itself (the posts' own Dark mode button) moves the theme to that mode's default. */
(function () {
  // GoatCounter site code (e.g. "my-site" for https://my-site.goatcounter.com/count).
  // Leave empty until the account is created; when empty, no script is loaded and no requests are made.
  const GOATCOUNTER_CODE = "";
  // BEGIN generated: themes (tools/gen-themes.mjs)
  const PALETTES = [
    ["rose-pine","Rosé Pine","dark"],
    ["rose-pine-moon","Rosé Pine Moon","dark"],
    ["rose-pine-dawn","Rosé Pine Dawn","light"],
    ["catppuccin-latte","Catppuccin Latte","light"],
    ["catppuccin-frappe","Catppuccin Frappé","dark"],
    ["catppuccin-macchiato","Catppuccin Macchiato","dark"],
    ["catppuccin-mocha","Catppuccin Mocha","dark"],
    ["one-dark","One Dark","dark"],
    ["one-light","One Light","light"],
    ["dracula","Dracula","dark"],
    ["night-owl","Night Owl","dark"],
    ["night-owl-light","Night Owl Light","light"],
    ["tokyo-night","Tokyo Night","dark"]
  ];
  const DEFAULT_DARK = "rose-pine-moon", DEFAULT_LIGHT = "rose-pine-dawn";
// END generated: themes
  const root = document.documentElement, SKIN = { dark: "hud", light: "calm" }, THEME = { hud: "dark", calm: "light" };
  function modeOf(id) { const p = PALETTES.filter(function (q) { return q[0] === id; })[0]; return p ? p[2] : null; }
  function defaultFor(mode) { return mode === "light" ? DEFAULT_LIGHT : DEFAULT_DARK; }
  function saved() {
    let p = null, t = null, s = null;
    try { p = localStorage.getItem("palette"); t = localStorage.getItem("broman-theme"); s = localStorage.getItem("skin"); } catch  { /* storage blocked: use the default */ }
    if (modeOf(p)) return p;
    if (t === "dark" || t === "light") return defaultFor(t);
    if (s === "matrix") return DEFAULT_DARK;
    if (s === "hud" || s === "calm") return defaultFor(THEME[s]);
    return defaultFor(window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  }
  function palette() { const p = root.getAttribute("data-palette"); return modeOf(p) ? p : DEFAULT_DARK; }
  function current() { return SKIN[modeOf(palette())]; }
  function paint(id) {
    const mode = modeOf(id);
    root.setAttribute("data-palette", id);
    root.setAttribute("data-skin", SKIN[mode]);
    root.setAttribute("data-theme", mode);
    const toggle = document.getElementById("theme-toggle");
    if (toggle) {
      toggle.textContent = mode === "dark" ? "Light mode" : "Dark mode";
      toggle.setAttribute("aria-pressed", String(mode === "dark"));
    }
  }
  function pick() { [].forEach.call(document.querySelectorAll("select.theme"), function (s) { s.value = palette(); }); }
  function setPalette(id, keep) {
    if (!modeOf(id)) return;
    paint(id);
    if (keep !== false) { try { localStorage.setItem("palette", id); localStorage.setItem("skin", current()); localStorage.setItem("broman-theme", THEME[current()]); } catch  { /* storage blocked: lasts for this page only */ } }
    pick();
  }
  // Older callers (the map dropdown's Dark and Light) name a skin: keep the chosen theme when it is already that mode, else use the mode's default.
  function set(s, keep) {
    if (s !== "hud" && s !== "calm") return;
    if (current() !== s) setPalette(defaultFor(THEME[s]), keep);
  }
  function makePicker(old) {
    const sel = document.createElement("select");
    sel.className = "theme";
    sel.id = "theme";
    sel.setAttribute("aria-label", "Colour theme");
    sel.title = "Colour theme";
    PALETTES.forEach(function (p) { const o = document.createElement("option"); o.value = p[0]; o.textContent = p[1]; sel.appendChild(o); });
    sel.setAttribute("data-skin-bound", "");
    sel.addEventListener("change", function () { setPalette(sel.value); });
    if (old) old.replaceWith(sel);
    return sel;
  }
  function bind() {
    [].forEach.call(document.querySelectorAll("button.theme, button#theme"), function (b) { makePicker(b); });
    // a top bar with no theme control gets the picker at the end of its links (the harness posts)
    [].forEach.call(document.querySelectorAll("header.tb .tb-links"), function (nav) {
      if (!nav.querySelector("select.theme")) nav.appendChild(makePicker(null));
    });
    pick();
  }
  /* The map look is a second, separate choice: "standard" (the skin as it is) or "night" (a dark, soft look for the map and its card only).
     It never touches the header, the page card or the other pages' chrome. Kept in localStorage as "map-look". */
  function savedLook() {
    let s = null;
    try { s = localStorage.getItem("map-look"); } catch { /* storage blocked: use the default */ }
    return s === "night" ? "night" : "standard";
  }
  function look() { return root.getAttribute("data-map-look") === "night" ? "night" : "standard"; }
  function setLook(v, keep) {
    v = v === "night" ? "night" : "standard";
    if (v === "night") root.setAttribute("data-map-look", "night"); else root.removeAttribute("data-map-look");
    if (keep !== false) { try { localStorage.setItem("map-look", v); } catch { /* storage blocked: lasts for this page only */ } }
  }
  function mountAnalytics() {
    const code = GOATCOUNTER_CODE.trim();
    if (!code) return;
    root.setAttribute("data-goatcounter-enabled", "");
    const st = document.createElement("style");
    st.textContent = "html[data-goatcounter-enabled] [data-goatcounter-notice][hidden]{display:block}";
    document.head.appendChild(st);
    if (window.self !== window.top) return;
    const dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
    if (dnt === "1" || dnt === "yes") return;
    if (document.querySelector("script[data-goatcounter]")) return;
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://gc.zgo.at/count.js";
    s.setAttribute("data-goatcounter", "https://" + code + ".goatcounter.com/count");
    document.head.appendChild(s);
  }
  mountAnalytics();
  setLook(savedLook(), false);
  paint(saved());
  window.AIOSkin = { current: current, set: set, bind: bind, look: look, setLook: setLook, palette: palette, setPalette: setPalette };
  window.addEventListener("storage", function (e) {
    if (e.key === "palette" || e.key === "skin" || e.key === "broman-theme") setPalette(saved(), false);
    else if (e.key === "map-look") setLook(savedLook(), false);
  });
  // a page that sets data-theme on its own (the posts' Dark mode button): follow it to that mode's default theme
  new MutationObserver(function () {
    const t = root.getAttribute("data-theme");
    if ((t === "dark" || t === "light") && t !== modeOf(palette())) setPalette(defaultFor(t));
  }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
})();
