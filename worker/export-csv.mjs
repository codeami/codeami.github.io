// Writes the online-clients list to online-clients.csv (git-ignored) in the repo root.
//   npm run export:online-clients                       reads the local D1 (wrangler dev)
//   npm run export:online-clients -- --remote           reads the deployed D1 (needs `wrangler login` first)
// Options: --out <file>, --persist-to <dir> (local only). Never logs in or deploys.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const remote = args.includes('--remote');
const out = resolve(flag('--out') || resolve(root, 'online-clients.csv'));
const persist = flag('--persist-to');

const COLUMNS = ['email', 'use_for', 'country', 'city', 'device_type', 'os', 'browser', 'screen_size', 'language', 'time_zone', 'referrer', 'page_url', 'created_at'];

const wrangler = [
  resolve(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'online-clients',
  '--config', resolve(here, 'wrangler.toml'), remote ? '--remote' : '--local',
  ...(persist && !remote ? ['--persist-to', resolve(persist)] : []),
  '--json', '--command', `SELECT ${COLUMNS.join(', ')} FROM online_clients ORDER BY created_at, email`,
];
const stdout = execFileSync(process.execPath, wrangler, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const rows = JSON.parse(stdout.slice(stdout.indexOf('[')))[0].results;

// Quote every field; a leading = + - @ would run as a formula in a spreadsheet, so prefix those with an apostrophe.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
const csv = [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
writeFileSync(out, csv);
console.log(`Wrote ${rows.length} row${rows.length === 1 ? '' : 's'} to ${out}`);
