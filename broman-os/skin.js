/* The one saved site-wide skin: "hud" (the default), "matrix" or "calm", kept in localStorage as "skin". Also the map look (below).
   Every page loads this in the head, so data-skin is set before the body is drawn and no page flashes white.
   Any header button with id "theme" (or class "theme") cycles the skin; a change in one tab reaches the others. */
(function () {
  // GoatCounter site code (e.g. "my-site" for https://my-site.goatcounter.com/count).
  // Leave empty until the account is created; when empty, no script is loaded and no requests are made.
  const GOATCOUNTER_CODE = "";
  const root = document.documentElement, SKINS = ["hud", "matrix", "calm"], NAMES = { hud: "HUD", matrix: "Matrix", calm: "Calm" };
  function saved() {
    let s = null;
    try { s = localStorage.getItem("skin"); } catch  { /* storage blocked: use the default */ }
    return SKINS.indexOf(s) >= 0 ? s : "hud";
  }
  function current() { const s = root.getAttribute("data-skin"); return SKINS.indexOf(s) >= 0 ? s : "hud"; }
  function next() { return SKINS[(SKINS.indexOf(current()) + 1) % SKINS.length]; }
  function label() {
    const n = next();
    // the button names the skin that is on; a press moves to the next one
    [].forEach.call(document.querySelectorAll("#theme, button.theme"), function (b) {
      b.textContent = NAMES[current()];
      b.title = "Switch to the " + NAMES[n] + " colours";
      b.setAttribute("aria-label", "Colours: " + NAMES[current()] + ". Switch to the " + NAMES[n] + " colours");
    });
  }
  function set(s, keep) {
    if (SKINS.indexOf(s) < 0) return;
    root.setAttribute("data-skin", s);
    if (keep !== false) { try { localStorage.setItem("skin", s); } catch  { /* storage blocked: lasts for this page only */ } }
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
    function showNotice() {
      [].forEach.call(document.querySelectorAll("[data-goatcounter-notice]"), function (n) { n.hidden = false; });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showNotice); else showNotice();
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
  window.AIOSkin = { current: current, set: set, bind: bind, look: look, setLook: setLook };
  window.addEventListener("storage", function (e) {
    if (e.key === "skin") set(saved(), false);
    else if (e.key === "map-look") setLook(savedLook(), false);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
})();
