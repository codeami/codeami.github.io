/* The one saved site-wide skin: "hud" (dark blue) or "calm" (light blue), kept in localStorage as "skin". Also the map look (below).
   With no saved choice the skin follows the browser's light or dark setting. The harness posts keep the same choice as "broman-theme"
   ("dark" or "light"); it is read first and written alongside, so a post and the rest of the site agree. An old "matrix" choice counts as dark.
   Every page loads this in the head, so data-skin and data-theme are set before the body is drawn and no page flashes white.
   Any header button with id "theme" (or class "theme") switches the skin; a change in one tab reaches the others. */
(function () {
  // GoatCounter site code (e.g. "my-site" for https://my-site.goatcounter.com/count).
  // Leave empty until the account is created; when empty, no script is loaded and no requests are made.
  const GOATCOUNTER_CODE = "";
  const root = document.documentElement, SKINS = ["hud", "calm"], NAMES = { hud: "Dark", calm: "Light" }, THEME = { hud: "dark", calm: "light" };
  function saved() {
    let t = null, s = null;
    try { t = localStorage.getItem("broman-theme"); s = localStorage.getItem("skin"); } catch  { /* storage blocked: use the default */ }
    if (t === "dark" || t === "light") return t === "dark" ? "hud" : "calm";
    if (s === "matrix") return "hud";
    if (SKINS.indexOf(s) >= 0) return s;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "calm" : "hud";
  }
  function current() { const s = root.getAttribute("data-skin"); return SKINS.indexOf(s) >= 0 ? s : "hud"; }
  function next() { return SKINS[(SKINS.indexOf(current()) + 1) % SKINS.length]; }
  function label() {
    const n = next();
    // the button names the skin that is on; a press moves to the next one
    [].forEach.call(document.querySelectorAll("#theme, button.theme"), function (b) {
      b.textContent = NAMES[current()];
      b.title = "Switch to " + NAMES[n] + " mode";
      b.setAttribute("aria-label", "Colours: " + NAMES[current()] + " mode. Switch to " + NAMES[n] + " mode");
    });
  }
  function set(s, keep) {
    if (SKINS.indexOf(s) < 0) return;
    root.setAttribute("data-skin", s);
    root.setAttribute("data-theme", THEME[s]);
    if (keep !== false) { try { localStorage.setItem("skin", s); localStorage.setItem("broman-theme", THEME[s]); } catch  { /* storage blocked: lasts for this page only */ } }
    label();
  }
  function bind() {
    [].forEach.call(document.querySelectorAll("#theme, button.theme"), function (b) {
      if (b.hasAttribute("data-skin-bound")) return;
      b.setAttribute("data-skin-bound", "");
      b.addEventListener("click", function () { set(next()); });
    });
    label();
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
  root.setAttribute("data-skin", saved());
  root.setAttribute("data-theme", THEME[saved()]);
  window.AIOSkin = { current: current, set: set, bind: bind, look: look, setLook: setLook };
  window.addEventListener("storage", function (e) {
    if (e.key === "skin" || e.key === "broman-theme") set(saved(), false);
    else if (e.key === "map-look") setLook(savedLook(), false);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
})();
