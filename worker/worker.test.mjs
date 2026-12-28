// Runs the Worker for real with `wrangler dev --local` and a throwaway local D1 (nothing reaches Cloudflare),
// posts sign-ups, then runs the export command and reads the CSV.  `npm run test:worker`
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readUserAgent } from './src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const config = join(here, 'wrangler.toml');
const ORIGIN = 'https://codeami.github.io';
const state = mkdtempSync(join(tmpdir(), 'online-clients-'));
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '' };
let dev;
let url;

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const sql = (command) => JSON.parse(execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'online-clients', '--config', config, '--local', '--persist-to', state, '--json', '--command', command], { cwd: root, env, encoding: 'utf8' }))[0].results;
const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'text/plain;charset=UTF-8', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const GOOD = {
  email: 'Asha@Example.com ', use_for: 'my crew of helpers', screen_size: '390x844', language: 'en-GB', time_zone: 'Europe/London',
  referrer: 'https://www.google.com/search?q=secret', page_url: 'https://codeami.github.io/broman-os/try/index.html?utm=x#join',
};
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

before(async () => {
  execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'online-clients', '--config', config, '--local', '--persist-to', state, '--file', join(here, 'schema.sql')], { cwd: root, env, stdio: 'ignore' });
  const port = await freePort();
  url = `http://127.0.0.1:${port}/`;
  dev = spawn(process.execPath, [wrangler, 'dev', '--config', config, '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', state], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) {
    try { await fetch(url); return; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  throw new Error('wrangler dev did not start');
});

after(() => { dev?.kill(); rmSync(state, { recursive: true, force: true }); });

test('user agent is reduced to device type, OS and browser', () => {
  assert.deepEqual(readUserAgent(UA), { device: 'mobile', os: 'iOS', browser: 'Safari' });
  assert.deepEqual(readUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0'), { device: 'desktop', os: 'Windows', browser: 'Edge' });
  assert.deepEqual(readUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Gecko/20100101 Firefox/130.0'), { device: 'desktop', os: 'macOS', browser: 'Firefox' });
});

test('a wrong or missing origin is refused and nothing is stored', async () => {
  assert.equal((await post(GOOD, { Origin: 'https://evil.example' })).status, 403);
  const noOrigin = await fetch(url, { method: 'POST', body: JSON.stringify(GOOD) });
  assert.equal(noOrigin.status, 403);
  assert.equal(sql('SELECT COUNT(*) AS n FROM online_clients')[0].n, 0);
});

test('the preflight for the allowed origin succeeds', async () => {
  const res = await fetch(url, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
});

test('a bad email, bad json or an oversize body is refused', async () => {
  assert.equal((await post({ email: 'not-an-email' })).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal((await post('{nope')).status, 400);
  assert.equal((await post({ email: 'a@b.co', use_for: 'x'.repeat(5000) })).status, 413);
  assert.equal(sql('SELECT COUNT(*) AS n FROM online_clients')[0].n, 0);
});

test('a sign-up stores one row with the listed fields, no IP and no query strings', async () => {
  const res = await post(GOOD, { 'User-Agent': UA });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(res.headers.get('set-cookie'), null);
  const rows = sql('SELECT * FROM online_clients');
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.deepEqual(Object.keys(row), ['email', 'use_for', 'country', 'city', 'device_type', 'os', 'browser', 'screen_size', 'language', 'time_zone', 'referrer', 'page_url', 'created_at']);
  assert.equal(row.email, 'asha@example.com');
  assert.equal(row.use_for, 'my crew of helpers');
  // Country and city come from request.cf: real values on Cloudflare, empty or sample values under local wrangler dev.
  assert.ok(row.country === null || /^[A-Z]{2}$/.test(row.country), `country is a 2-letter code or empty, got ${row.country}`);
  assert.equal(row.device_type, 'mobile');
  assert.equal(row.os, 'iOS');
  assert.equal(row.browser, 'Safari');
  assert.equal(row.screen_size, '390x844');
  assert.equal(row.language, 'en-GB');
  assert.equal(row.time_zone, 'Europe/London');
  assert.equal(row.referrer, 'https://www.google.com/search');
  assert.equal(row.page_url, 'https://codeami.github.io/broman-os/try/index.html');
  assert.match(row.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.doesNotMatch(JSON.stringify(row), /127\.0\.0\.1|::1/);
});

test('the same email again is ignored and keeps its first created_at', async () => {
  const first = sql('SELECT created_at FROM online_clients')[0].created_at;
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await post({ ...GOOD, email: 'ASHA@example.com', use_for: 'changed' })).status, 200);
  const rows = sql('SELECT use_for, created_at FROM online_clients');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].created_at, first);
  assert.equal(rows[0].use_for, 'my crew of helpers');
});

test('the export command writes online-clients.csv with a header and the stored row', async () => {
  await post({ email: 'second@example.com', use_for: '=HYPERLINK("x"), "quoted"' });
  const out = join(state, 'online-clients.csv');
  const said = execFileSync(process.execPath, [join(here, 'export-csv.mjs'), '--persist-to', state, '--out', out], { cwd: root, env, encoding: 'utf8' });
  assert.match(said, /Wrote 2 rows/);
  const lines = readFileSync(out, 'utf8').trimEnd().split('\n');
  assert.equal(lines[0], 'email,use_for,country,city,device_type,os,browser,screen_size,language,time_zone,referrer,page_url,created_at');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^"asha@example.com","my crew of helpers",/);
  assert.match(lines[2], /"'=HYPERLINK\(""x""\), ""quoted"""/);
});

test('multiple comma-separated allowed origins pass while an unlisted origin is refused', async () => {
  const first = await post({ ...GOOD, email: 'origin1@example.com' }, { Origin: 'https://codeami.github.io' });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('access-control-allow-origin'), 'https://codeami.github.io');

  const second = await post({ ...GOOD, email: 'origin2@example.com' }, { Origin: 'https://polychora-labs.pages.dev' });
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('access-control-allow-origin'), 'https://polychora-labs.pages.dev');

  const unlisted = await post({ ...GOOD, email: 'unlisted@example.com' }, { Origin: 'https://unlisted.example' });
  assert.equal(unlisted.status, 403);
  assert.equal(sql("SELECT COUNT(*) AS n FROM online_clients WHERE email='unlisted@example.com'")[0].n, 0);
  assert.equal(sql("SELECT COUNT(*) AS n FROM online_clients WHERE email IN ('origin1@example.com','origin2@example.com')")[0].n, 2);
});

test('after 30 new sign-ups in a minute the next one gets 429', async () => {
  let last;
  for (let i = 0; i < 30; i++) last = await post({ email: `bulk${i}@example.com` });
  assert.equal(last.status, 429);
  assert.equal(last.headers.get('retry-after'), '60');
});
