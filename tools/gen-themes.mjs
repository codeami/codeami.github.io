// Builds the site's colour themes from the desktop app's own theme list (broman-infinitary, src/shared/colorThemes.ts).
// Each theme there is six colours. This script copies them and works out the site's tokens (broman-os/site.css) from them;
// it also writes the picker's list into broman-os/skin.js. Nothing is typed by hand: change the source, run this again.
//
//   node tools/gen-themes.mjs [path/to/colorThemes.ts]   rewrite the two generated blocks
//   node tools/gen-themes.mjs --check [path]             exit 1 if either block is out of date
//
// Without a path it reads THEMES_SOURCE; with neither it stops with a usage line.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_LIGHT_ID = "rose-pine-dawn"; // what a Dark-to-Light switch gets

// The one default for every visitor with no saved choice, and what :root holds before a page picks: the app's own DEFAULT_COLOR_THEME.
export function parseDefault(ts) {
  const m = ts.match(/DEFAULT_COLOR_THEME[^=]*=\s*"([a-z0-9-]+)"/);
  if (!m) throw new Error("DEFAULT_COLOR_THEME not found");
  return m[1];
}

// ---- read the theme list ----
export function parseThemes(ts) {
  const start = ts.indexOf("export const BUILT_IN_THEMES");
  const end = ts.indexOf("} as const satisfies", start);
  if (start < 0 || end < 0) throw new Error("BUILT_IN_THEMES not found");
  const themes = [];
  const entry = /"?([a-z0-9-]+)"?:\s*\{\s*name:\s*"([^"]+)",[^}]*?seed:\s*\{([^}]*)\}/gs;
  for (const m of ts.slice(start, end).matchAll(entry)) {
    const seed = Object.fromEntries([...m[3].matchAll(/(\w+):\s*"(#[0-9a-fA-F]{6})"/g)].map((s) => [s[1], s[2].toLowerCase()]));
    for (const k of ["background", "text", "accent", "hot", "danger", "captain"]) if (!seed[k]) throw new Error(`${m[1]}: no ${k}`);
    themes.push({ id: m[1], name: m[2], seed });
  }
  if (themes.length === 0) throw new Error("no themes read");
  return themes;
}

// ---- colour maths (sRGB mixing, WCAG contrast) ----
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v * (1 - t) + y[i] * t)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
// Move a colour toward `toward` in small steps until it reads on every background.
function reach(color, backs, min, toward) {
  let c = color;
  for (let t = 0; t <= 1.0001 && !backs.every((b) => ratio(c, b) >= min); t += 0.02) c = mix(color, toward, t);
  return c;
}

// ---- one theme's tokens: the same names site.css has always had ----
export function tokens({ seed }) {
  const { background: bg, text, accent, hot, danger, captain } = seed;
  const dark = lum(bg) < 0.4;
  const pole = dark ? "#ffffff" : "#000000"; // contrast moves toward white on dark themes and black on light ones, which keeps each colour's hue
  const surface = mix(bg, text, 0.05), surface2 = mix(bg, text, 0.09);
  const plain = [bg, surface, surface2];
  const accentSoft = mix(bg, accent, 0.14);
  const acc = reach(accent, [...plain, accentSoft], 4.5, pole);
  const onAccent = [bg, text, "#ffffff", "#000000"].find((c) => ratio(c, acc) >= 4.5);
  const muted = reach(mix(text, bg, 0.3), plain, 4.5, pole);
  // Status chips: green "adopt" is the calm accent, blue "trial" the captain's colour, "assess" the hot one, "hold" the error red.
  const chip = (c) => { const back = mix(bg, c, 0.16); return [back, reach(c, [back, bg], 4.5, pole)]; };
  const [adoptBg, adoptFg] = chip(accent), [trialBg, trialFg] = chip(captain), [assessBg, assessFg] = chip(hot), [holdBg, holdFg] = chip(danger);
  const ownerBg = mix(bg, hot, 0.12);
  return {
    "color-scheme": dark ? "dark" : "light",
    "--bg": bg, "--surface": surface, "--surface-2": surface2, "--fg": text, "--muted": muted,
    "--line": mix(bg, text, 0.18), "--accent": acc, "--accent-soft": accentSoft, "--on-accent": onAccent,
    "--adopt-bg": adoptBg, "--adopt-fg": adoptFg, "--trial-bg": trialBg, "--trial-fg": trialFg,
    "--assess-bg": assessBg, "--assess-fg": assessFg, "--hold-bg": holdBg, "--hold-fg": holdFg,
    "--owner-bg": ownerBg, "--owner-border": reach(hot, [bg], 3, pole), "--owner-fg": reach(hot, [ownerBg, bg], 4.5, pole),
    "--svg-card": surface, "--svg-head": surface2,
    "--svg-stroke": reach(mix(text, bg, 0.35), [surface], 3, pole), "--svg-edge": reach(mix(text, bg, 0.25), [surface], 3, pole),
    "--ink": text, "--mut": muted, "--soft": surface2, "--hair": mix(bg, text, 0.22),
  };
}

// ---- write the two generated blocks ----
const cssBlock = (themes, defaultId) => themes.map((t) => {
  const sel = (t.id === defaultId ? ":root, " : "") + `:root[data-palette="${t.id}"]`;
  const body = Object.entries(tokens(t)).map(([k, v]) => `  ${k}: ${v};`).join("\n");
  return `/* ${t.name} */\n${sel} {\n${body}\n}`;
}).join("\n");
const jsBlock = (themes, defaultId) => [
  `  const PALETTES = [${themes.map((t) => `\n    ${JSON.stringify([t.id, t.name, tokens(t)["color-scheme"]])}`).join(",")}\n  ];`,
  `  const DEFAULT_DARK = ${JSON.stringify(defaultId)}, DEFAULT_LIGHT = ${JSON.stringify(DEFAULT_LIGHT_ID)};`,
].join("\n");

function splice(text, block, open, close) {
  const a = text.indexOf(open), b = text.indexOf(close);
  if (a < 0 || b < a) throw new Error(`markers ${open} … ${close} not found`);
  return text.slice(0, a + open.length) + "\n" + block + "\n" + text.slice(b);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), check = args.includes("--check");
  const source = args.find((a) => !a.startsWith("--")) || process.env.THEMES_SOURCE;
  if (!source) { console.error("usage: node tools/gen-themes.mjs [--check] <path/to/colorThemes.ts>  (or set THEMES_SOURCE)"); process.exit(2); }
  const ts = readFileSync(source, "utf8"), themes = parseThemes(ts), defaultId = parseDefault(ts);
  if (!themes.some((t) => t.id === defaultId) || !themes.some((t) => t.id === DEFAULT_LIGHT_ID)) throw new Error("default themes missing");
  const targets = [
    ["broman-os/site.css", cssBlock(themes, defaultId), "/* BEGIN generated: themes (tools/gen-themes.mjs) */", "/* END generated: themes */"],
    ["broman-os/skin.js", jsBlock(themes, defaultId), "// BEGIN generated: themes (tools/gen-themes.mjs)", "// END generated: themes"],
  ];
  let stale = 0;
  for (const [file, block, open, close] of targets) {
    const path = join(root, file), old = readFileSync(path, "utf8"), next = splice(old, block, open, close);
    if (next === old) continue;
    stale++;
    if (!check) writeFileSync(path, next);
  }
  if (check && stale) { console.error("themes are out of date: run node tools/gen-themes.mjs"); process.exit(1); }
  console.log(check ? "themes are up to date" : `${themes.length} themes written (${stale} files changed)`);
}
