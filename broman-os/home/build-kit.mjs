// Builds home/kit.js and home/kit.css from the read-only motion kit (kit.html).
// Usage: node build-kit.mjs <kit.html> <outDir>
import fs from "node:fs";
const [src, out] = process.argv.slice(2);
const lines = fs.readFileSync(src, "utf8").split("\n");
const find = (re, from = 0) => { for (let i = from; i < lines.length; i++) if (re.test(lines[i])) return i; return -1; };

/* ---- JS: the first big <script> ---- */
const js0 = find(/^<script>$/, 2000);
const js1 = find(/^<\/script>$/, js0);
let js = lines.slice(js0 + 1, js1).join("\n");
const boot = 'document.addEventListener("DOMContentLoaded",()=>{Hu(),Iu(),Fu(),Lu(),Ou(),Bu(),Nu(),zu(),Wu(),_u(),Gu(),$u(),requestAnimationFrame(Sc)});';
if (!js.includes(boot)) throw new Error("boot not found");
// Run on demand (the page loads this file late), skip the kit's own theme button.
js = js.replace(boot, 'window.__kitStart=()=>{if(window.__kitStarted)return;window.__kitStarted=1;Iu(),Fu(),Lu(),Ou(),Bu(),Nu(),zu(),Wu(),_u(),Gu(),$u(),requestAnimationFrame(Sc)};');
// Read colours from the dark .kit panel, not from the page theme.
const gcs = "getComputedStyle(document.documentElement)";
const n = js.split(gcs).length - 1;
js = js.split(gcs).join('getComputedStyle(document.querySelector(".kit")||document.documentElement)');
// The Knowledge Universe zoom levels carry the site's three star-map names.
for (const [a, b] of [['"Leadership (Galaxies)"', '"Vision star map"'], ['"Topics (Constellations)"', '"Intent star map"'], [':"Single Notes";', ':"Goal and task star map";'], ["<strong>Leadership overview:</strong>", "<strong>Vision star map:</strong>"]]) {
  if (!js.includes(a)) throw new Error("missing " + a);
  js = js.split(a).join(b);
}
fs.writeFileSync(`${out}/kit.js`, js);
console.log("kit.js bytes", js.length, "getComputedStyle patched", n);

/* ---- CSS: nest under .kit, hoist keyframes, drop light-theme blocks ---- */
const c0 = find(/^<style>$/);
const c1 = find(/^<\/style>$/, c0);
const css = lines.slice(c0 + 1, c1).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const items = [];
let depth = 0, start = 0;
for (let i = 0; i < css.length; i++) {
  const ch = css[i];
  if (ch === "{") depth++;
  else if (ch === "}") { depth--; if (depth === 0) { items.push(css.slice(start, i + 1).trim()); start = i + 1; } }
}
const keyframes = [], body = [];
let tokens = "";
for (const it of items) {
  if (it.startsWith("@keyframes")) keyframes.push(it);
  else if (/^@media\s*\(prefers-color-scheme/.test(it)) continue;
  else if (/^:root\[data-theme|^:root:not/.test(it)) continue;
  else if (/^:root\s*\{/.test(it)) tokens += it.replace(/^:root\s*/, "& ");
  else if (/^(html|body)\b/.test(it)) continue;
  else body.push(it);
}
const nested = `.kit {\n${tokens}\n${body.join("\n")}\n}\n${keyframes.join("\n")}\n`;
fs.writeFileSync(`${out}/kit.css`, nested);
console.log("kit.css bytes", nested.length, "items", items.length, "keyframes", keyframes.length);
