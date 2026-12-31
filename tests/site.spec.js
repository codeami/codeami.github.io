const { test, expect } = require('@playwright/test');
const { readdirSync, readFileSync, existsSync, statSync, mkdtempSync, cpSync, writeFileSync, rmSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, dirname, extname, relative, sep, posix } = require('node:path');
const { root, pages, templates } = require('./pages');

const origin = 'http://127.0.0.1:4173';
const mission = 'A software factory made of AI helpers, shown open: what it does, how it is checked, and how to ask me for one.';

// Overflow that exists today and is waiting for a page fix. Delete the entry when the page is fixed.
const knownOverflow = {};

// Opt-in quick mode (CHANGED_ONLY=1): screenshot only HTML pages changed since origin/main
// plus uncommitted changes. Any shared site asset edit or git error falls back to all pages.
function selectScreenshotPages(allPages) {
  if (process.env.CHANGED_ONLY !== '1') return allPages;

  const runGit = (args) => execFileSync(
    'git',
    ['-c', 'safe.directory=*', ...args],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let changed;
  try {
    let base = 'origin/main';
    try {
      runGit(['rev-parse', '--verify', base]);
    } catch {
      base = 'main';
      runGit(['rev-parse', '--verify', base]);
    }
    const splitZ = (out) => out.split('\0').filter(Boolean);
    changed = [
      ...splitZ(runGit(['diff', '-z', '--name-only', `${base}...HEAD`])),
      ...splitZ(runGit(['diff', '-z', '--name-only', 'HEAD'])),
      ...splitZ(runGit(['ls-files', '-z', '--others', '--exclude-standard'])),
    ];
  } catch {
    return allPages;
  }

  const isSharedSiteAsset = (f) => {
    if (f.startsWith('tests/') || f.startsWith('playwright.config')) return false;
    return /\.(css|js|mjs|svg|png|webp|jpe?g|woff2?|ttf)$/i.test(f)
      || f === 'share.json'
      || f === 'broman-os/brain/brain-data.json';
  };

  if (changed.some(isSharedSiteAsset)) return allPages;

  const pageSet = new Set(allPages);
  const picked = new Set(changed.filter((f) => pageSet.has(f)));
  const embeds = (file) => [...readFileSync(join(root, file), 'utf8').matchAll(/<iframe[^>]*\ssrc="([^"?#]+)/gi)]
    .map((m) => {
      const target = posix.join(posix.dirname(file), m[1]);
      return target.endsWith('/') ? `${target}index.html` : target;
    });
  return allPages.filter((f) => picked.has(f) || embeds(f).some((t) => picked.has(t)));
}

// The home page cards link four concept posts that another branch publishes at these exact addresses. Delete each entry once its post is in the site.
// The launch pages of 25 December and 30 December 2026, kept openable after newer versions took their address.
const oldHome = 'broman-os/versions/launch-2026-12-25/index.html';
const prevPickHome = 'broman-os/versions/launch-2026-12-30/index.html';
const pendingPosts =new Set(['hindsight-memory', 'ontology-hand-index', 'assessment-radar', 'human-psychology-clean-asks'].map((s) => `broman-os/blog/${s}.html`));

const screenshotPages = selectScreenshotPages(pages);

for (const file of screenshotPages) {
  test(`${file}: loads clean, fits the width, matches the baseline`, async ({ page }) => {
    const problems = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    // The HUD moves the page body into its overlay on load, which reloads an embedded iframe and aborts its first requests; an abort is not a failure (a missing file still shows as a 4xx below).
    page.on('requestfailed', (r) => r.url().startsWith(origin) && r.failure()?.errorText !== 'net::ERR_ABORTED' && problems.push(`failed: ${r.url()}`));
    page.on('response', (r) => r.url().startsWith(origin) && r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`));

    // Only our own files are tested; external requests get an empty answer so runs do not depend on the network.
    // Redirect pages (meta refresh) are held on the page itself by dropping the refresh tag.
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (!req.url().startsWith(origin)) return route.fulfill({ status: 200, body: '' });
      if (req.isNavigationRequest()) {
        const res = await route.fetch();
        return route.fulfill({ response: res, body: (await res.text()).replace(/<meta[^>]*http-equiv="refresh"[^>]*>/i, '') });
      }
      return route.continue();
    });

    await page.goto(`/${file}`, { waitUntil: 'load' });
    await page.waitForTimeout(500);

    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
    }));
    if (knownOverflow[file] && test.info().project.name === 'mobile-390') {
      test.info().annotations.push({ type: 'known issue', description: knownOverflow[file] });
    } else {
      expect(scroll, 'sideways scroll').toBeLessThanOrEqual(client);
    }

    const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const href of hrefs) {
      const path = href.split(/[?#]/)[0];
      if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path)) continue;
      const target = path.startsWith('/') ? join(root, path) : join(dirname(join(root, file)), decodeURIComponent(path));
      const ok = existsSync(target) && (!statSync(target).isDirectory() || existsSync(join(target, 'index.html')));
      if (!ok && !(file === oldHome && pendingPosts.has(relative(root, target).split(sep).join('/')))) problems.push(`broken link: ${href}`);
    }
    expect(problems, 'console errors, failed requests, broken links').toEqual([]);

    // Scroll anchoring can leave an inner scroll area at a different offset depending on load timing; start every capture from the top.
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { e.scrollTop = 0; }));

    // The long panel post can still be settling its layout on a slow runner (two captures 68px apart); wait for fonts and the network, and allow more time for the stable pair.
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState('networkidle');
    // Wait until the page height holds still for 10 animation frames, so a late reflow cannot change the capture size.
    await page.evaluate(() => new Promise((resolve) => {
      let last = -1, still = 0;
      const tick = () => {
        const h = document.documentElement.scrollHeight;
        still = h === last ? still + 1 : 0;
        last = h;
        still >= 10 ? resolve() : requestAnimationFrame(tick);
      };
      tick();
    }));

    // Chromium's full-page capture of a page taller than 16384px comes out at a different height depending on load (20520 or 20474 for the same layout); size the viewport to the page so the capture is the page.
    await page.setViewportSize({ width: page.viewportSize().width, height: await page.evaluate(() => document.documentElement.scrollHeight) });

    await expect(page).toHaveScreenshot(`${file.replace(/\//g, '__')}.png`, {
      timeout: 15000,
      fullPage: true,
      // The chart canvas is a live animation (random starts, real clock), so it is masked; the page around it is compared.
      mask: [page.locator('canvas')],
    });
  });
}

test('every HTML page in the repo is covered', () => {
  const onDisk = readdirSync(root, { recursive: true })
    .map((f) => f.split(sep).join('/'))
    .filter((f) => f.endsWith('.html') && !/(^|\/)(node_modules|test-results|playwright-report|\.[^/]+)\//.test(f));
  expect([...pages, ...templates].sort()).toEqual(onDisk.sort());
});

test('no private addresses or home paths in published files', () => {
  const text = new Set(['.html', '.js', '.css', '.json', '.svg', '.md', '.txt', '.xml']);
  const bad = /127\.0\.0\.1|localhost|\.ts\.net|\/Users\/|\/home\/[a-z]/;
  const skip = new Set(['node_modules', 'test-results', 'playwright-report', 'tests']);
  const hits = [];
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || skip.has(e.name) || (dir === root && e.name.startsWith('playwright.config'))) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (text.has(extname(e.name))) {
        const rel = relative(root, p).split(sep).join('/');
        readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
          // The unlisted start page documents the local Broman app URL users open on their own Mac.
          const line = rel === 'broman-os/start/index.html' ? l.replace(/http:\/\/127\.0\.0\.1:4571\//g, '') : l;
          if (bad.test(line)) hits.push(`${rel}:${i + 1}`);
        });
      }
    }
  })(root);
  expect(hits).toEqual([]);
});

// Public pages state dated facts and plans. Hedging notes about the work's reliability belong in the owner's private notes.
test('no public page uses wording that undersells the work', () => {
  const banned = /isn['’]t scheduled|ran once|guess:|not checked|still rough|honest limit|haven['’]t verified|haven['’]t tried|my guess|did not test|not tested|were tested|not tried|summari[sz]er|close readings|unverified|unsure|\bguess\b(?=<|"| column)/i;
  const hits = [];
  const dataFiles = ['broman-os/brain/brain-data.json', 'broman-os/brain/src/extra.json', 'broman-os/brain/src/site.json'];
  for (const file of [...pages, ...dataFiles]) {
    readFileSync(join(root, file), 'utf8').split('\n').forEach((l, i) => {
      const m = l.match(banned);
      if (m) hits.push(`${file}:${i + 1}: "${m[0]}"`);
    });
  }
  expect(hits).toEqual([]);
});

// ---- share.json: one entry for every page; what is not public is hidden, not deleted ----
const share = JSON.parse(readFileSync(join(root, 'share.json'), 'utf8')).pages;
const retired = share.filter((r) => r.level === 'retired');
const external = (u) => /^https?:/.test(u);

test('share.json: every published HTML page has an entry with a valid level', () => {
  const listed = new Set(share.map((r) => r.path));
  expect([...pages, ...templates].filter((f) => !listed.has(f)), 'pages with no entry').toEqual([]);
  expect(share.filter((r) => !['public', 'link-only', 'retired'].includes(r.level)).map((r) => r.path), 'bad level').toEqual([]);
  expect(share.filter((r) => !existsSync(join(root, r.path))).map((r) => r.path), 'entries with no file').toEqual([]);
  expect(listed.size, 'duplicate entries').toBe(share.length);
});

test('share.json: retired files are kept and every "into" target exists', () => {
  for (const r of retired) {
    expect(existsSync(join(root, r.path)), `kept: ${r.path}`).toBe(true);
    if (!external(r.into)) expect(existsSync(join(root, r.into)), `into: ${r.into}`).toBe(true);
  }
});

// ---- the section moved from /ai-life-os/ to /broman-os/: every old page forwards to its new page, and a #hash survives ----
const movedPages = share.filter((r) => r.path.startsWith('ai-life-os/') && r.level !== 'retired').map((r) => r.path);
// The Broman OS product pages (Broman Labs): Features, Why Broman OS and one page per tool, Join the beta.
// They carry their own bar (Features, Why Broman OS, Join the beta) and footer instead of the personal-site bar.
const productPageList = ['broman-os/features/index.html', 'broman-os/why/index.html', 'broman-os/why/openclaw/index.html', 'broman-os/why/hermes-agent/index.html', 'broman-os/why/open-webui/index.html', 'broman-os/why/rakazo/index.html', 'broman-os/why/deepseek-harness/index.html', 'broman-os/try/index.html'];

test('old address: every page that was under /ai-life-os/ has a stub that lands on the same page under /broman-os/', async ({ page }) => {
  // Pages born after the move have no old address, so they need no stub.
  const harnessSeries = ['harness-fundamentals', 'how-to-build-a-harness', 'one-harness-any-provider-any-machine', 'harness-arena', 'harness-arena-reference'].map((s) => `broman-os/blog/${s}.html`);
  const conceptPosts = ['hindsight-memory', 'ontology-hand-index', 'assessment-radar', 'human-psychology-clean-asks'].map((s) => `broman-os/blog/${s}.html`);
  const bornAfterMove = new Set(['broman-os/meta-factory.html', 'broman-os/try/index.html', 'broman-os/join/index.html', 'broman-os/start/index.html', 'broman-os/guide/index.html', 'broman-os/privacy/index.html', 'broman-os/pick/index.html', oldHome, prevPickHome, ...productPageList, ...harnessSeries, ...conceptPosts]);
  const newPages = share.filter((r) => r.path.startsWith('broman-os/') && r.level !== 'retired' && !bornAfterMove.has(r.path)).map((r) => r.path);
  expect(movedPages.map((p) => p.replace('ai-life-os/', 'broman-os/')).sort(), 'one stub per page').toEqual(newPages.sort());
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.fulfill({ status: 200, body: '' })));
  for (const old of movedPages) {
    const now = old.replace('ai-life-os/', 'broman-os/');
    await page.goto(`/${old}`);
    await page.waitForURL(new RegExp(`/${now.replace(/[.]/g, '\\.')}$`));
    // a directory link such as /ai-life-os/blog/ reaches the same stub through index.html
    if (old.endsWith('/index.html') && old !== 'ai-life-os/index.html') {
      await page.goto(`/${old.replace('index.html', '')}`);
      await page.waitForURL(new RegExp(`/${now.replace(/[.]/g, '\\.')}$`));
    }
  }
  await page.goto('/ai-life-os/index.html#safety');
  await page.waitForURL(/\/broman-os\/meta-factory\.html#safety$/);
});

test('retired old posts: the four dead post stubs redirect to the blog index', async ({ page }) => {
  const retiredPosts = [
    'ai-life-os/blog/guides-and-sensors.html',
    'ai-life-os/blog/how-it-fits-together.html',
    'ai-life-os/blog/progress-three-weeks.html',
    'ai-life-os/blog/rules-from-chat-history.html',
  ];
  expect(retired.map((r) => r.path).sort()).toEqual([...retiredPosts].sort());
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.fulfill({ status: 200, body: '' })));
  for (const stub of retiredPosts) {
    await page.goto(`/${stub}`);
    await page.waitForURL(/\/broman-os\/blog\/index\.html$/);
  }
});

test('consistent job title and old-post bylines across the site', async ({ page }) => {
  const stale = [];
  for (const file of pages) {
    const html = readFileSync(join(root, file), 'utf8');
    if (/\bIT manager\b/i.test(html) || /program manager turned AI-crew operator/i.test(html)) {
      stale.push(file);
    }
  }
  expect(stale, 'no stale IT manager or AI-crew operator wording').toEqual([]);

  for (const slug of ['everything-is-a-file', 'second-brain-page', 'one-harness-for-every-agent', 'when-the-notes-are-wrong']) {
    await page.goto(`/broman-os/blog/${slug}.html`);
    await expect(page.locator('.p-byline')).toContainText('Ashish Raina, Broman Labs');
    await expect(page.locator('.p-head .p-words')).toContainText('technical program manager turned co-founder');
  }
  await page.goto('/broman-os/arena.html');
  await expect(page.locator('.k-meta')).toContainText('Ashish Raina, Broman Labs');
  await expect(page.locator('.k-article')).toContainText('technical program manager turned co-founder');
});

test('share.json: no chart node points at a page that is not public', () => {
  const data = readFileSync(join(root, 'broman-os/brain/brain-data.json'), 'utf8');
  const urls = [...data.matchAll(/"(?:url|href)":\s*"([^"]+)"/g)].map((m) => m[1]).filter((u) => !external(u));
  const hit = urls
    .map((u) => join('broman-os/brain', u.split('#')[0]).split(sep).join('/'))
    .filter((p) => share.some((r) => r.level !== 'public' && r.path === p));
  expect(hit).toEqual([]);
});

test('build: a link-only page gets a static noindex and no robots.txt line, a retired one keeps its Disallow', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'share-build-'));
  try {
    cpSync(join(root, 'broman-os'), join(tmp, 'broman-os'), { recursive: true });
    cpSync(join(root, 'ai-life-os'), join(tmp, 'ai-life-os'), { recursive: true }); // the old-address stubs are share.json entries too
    const fixture = share.map((r) => (r.path === 'broman-os/arena.html' ? { ...r, level: 'link-only' } : r));
    writeFileSync(join(tmp, 'share.json'), JSON.stringify({ pages: fixture }));
    execFileSync('python3', ['-I', join(tmp, 'broman-os/brain/build_data.py')], { stdio: 'pipe' });
    expect(readFileSync(join(tmp, 'broman-os/arena.html'), 'utf8')).toMatch(/<meta\s+name="robots"\s+content="noindex">/);
    const disallowed = readFileSync(join(tmp, 'robots.txt'), 'utf8').split('\n').filter((l) => l.startsWith('Disallow:'));
    expect(disallowed).not.toContain('Disallow: /broman-os/arena.html');
    expect(disallowed).toEqual(retired.map((r) => `Disallow: /${r.path}`).sort());
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ---- the blog: index cards from share.json, and the Calm panel post ----
test('blog index: lists exactly the public posts, newest first inside each group, no hidden post', async ({ page }) => {
  // The harness arena is a post too: it keeps its own address one folder up, so its card links to ../arena.html.
  const posts = share
    .filter((r) => /^broman-os\/(blog\/(?!index\.html)[^/]+|arena)\.html$/.test(r.path))
    .map((r) => ({ ...r, file: r.path.endsWith('/arena.html') ? '../arena.html' : r.path.split('/').pop() }));
  await page.goto('/broman-os/blog/index.html');
  const listed = await page.$$eval('.p-post h3 a', (as) => as.map((a) => a.getAttribute('href')));
  expect([...listed].sort()).toEqual(posts.filter((p) => p.level === 'public').map((p) => p.file).sort());
  expect(listed.filter((h) => posts.some((p) => p.level !== 'public' && p.file === h)), 'hidden posts listed').toEqual([]);
  const groups = await page.$$eval('.p-group', (gs) => gs.map((g) => [...g.querySelectorAll('.p-post time')].map((t) => t.getAttribute('datetime'))));
  for (const dates of groups) expect(dates, 'newest first').toEqual([...dates].sort().reverse());
  for (const c of await page.locator('.p-post').all()) {
    await expect(c.locator('.p-kicker')).not.toBeEmpty();
    await expect(c.locator('time')).toHaveCount(1);
    await expect(c.locator('.p-byline')).toContainText('min read');
  }
});

test('panel post: header, index, side cards, numbered panels; columns follow the width; no inline styles', async ({ page }) => {
  await page.goto('/broman-os/blog/everything-is-a-file.html');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'hud'); // no saved choice: the default skin
  await expect(page.locator('.p-kicker')).toBeVisible();
  await expect(page.locator('.p-title .p-hl')).toHaveCount(1);
  await expect(page.locator('.p-sub')).toBeVisible();
  expect(await page.locator('.p-tags li').count()).toBeGreaterThan(0);
  const side = await page.locator('.p-side > *').count();
  expect(side).toBeGreaterThanOrEqual(1);
  expect(side).toBeLessThanOrEqual(3);
  const panels = page.locator('.p-grid > .p-panel');
  expect(await panels.count(), 'panels capped near 7').toBe(8);
  await expect(panels.locator('.p-principle')).toHaveCount(8);
  await expect(page.locator('.p-panel .p-num')).toHaveText(['01', '02', '03', '04', '05', '06', '07', '08']);
  await expect(page.locator('.p-panel h2').first()).toHaveText('The problem');
  await expect(page.locator('.p-panel h2').nth(1)).toContainText('The idea');
  await expect(page.locator('.p-panel h2').last()).toHaveText('Why it matters');
  await expect(page.locator('.p-head + .p-intro')).toContainText('Every chat with an AI starts from zero.');
  await expect(page.locator('#p2'), 'the Unix origin is one short aside').toContainText('Unix');
  await expect(page.locator('#p7')).toContainText('RAG');
  await expect(page.locator('#p1 .p-box'), 'one problem and what it costs').toHaveCount(2);
  await expect(page.locator('#p1')).toContainText('Every chat starts from zero');
  await expect(page.locator('#p3 h2'), 'the first step comes early').toHaveText('Your first five minutes');
  await expect(page.locator('#p3 .p-steps li'), 'first five minutes: four steps').toHaveCount(4);
  await expect(page.locator('#p6 .p-steps li'), 'three habits').toHaveCount(3);
  const targets = await page.$$eval('.p-index a', (as) => as.map((a) => a.getAttribute('href')));
  expect(targets.length).toBe(8);
  const mores = await page.$$eval('.p-more', (as) => as.map((a) => ({ href: a.getAttribute('href'), text: a.textContent })));
  expect(mores.length, 'one link to the full section per panel').toBe(8);
  for (const { text } of mores) expect(text, 'link text says what it opens').not.toMatch(/section \d/i);
  // each panel's link opens the full-post section that carries the panel's own subject
  for (const [i, { href }] of mores.entries()) {
    const sectionHead = (await page.locator(`${href} > h2`).textContent()).toLowerCase();
    const panelHead = (await page.locator(`#p${i + 1} h2`).first().textContent()).toLowerCase();
    expect(sectionHead.split(/\W+/).filter((w) => w.length > 3).some((w) => panelHead.includes(w)), `${href} matches panel ${i + 1}`).toBe(true);
  }
  for (const t of [...targets, ...mores.map((m) => m.href), '#p3']) {
    await expect(page.locator(t), t).toHaveCount(1);
  }
  // one analogy, the library; no self-undermining hedges; no unexplained insider words in the panels
  const panelText = (await page.locator('.p-grid').innerText()).toLowerCase();
  for (const word of ['kitchen', 'recipe', 'chef', 'tailor', 'my view, not a study', 'in my reading', 'good enough to start', 'i think']) {
    expect(panelText, `panels do not say "${word}"`).not.toMatch(new RegExp(`\\b${word}\\b`));
  }
  for (const word of ['icm', 'backpass', 'kun chen', 'firstmate', 'dotfiles']) {
    expect(panelText, `panels do not use the insider word "${word}"`).not.toMatch(new RegExp(`\\b${word}\\b`));
  }
  const bodyText = (await page.locator('main').innerText()).toLowerCase();
  for (const word of ['kitchen', 'recipe', 'chef', 'tailor', 'my view, not a study', 'in my reading', 'good enough to start', 'i think']) {
    expect(bodyText, `the post does not say "${word}"`).not.toMatch(new RegExp(`\\b${word}\\b`));
  }
  await expect(page.locator('.p-full .p-prose, .p-full.p-prose')).toHaveCount(1);
  const cols = await page.$eval('.p-grid', (g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
  if (test.info().project.name === 'mobile-390') expect(cols, 'panels stack at 390').toBe(1);
  else expect(cols, 'panels use 2 or 3 columns at 1280').toBeGreaterThanOrEqual(2);
  expect(await page.locator('[style], style').count(), 'no inline style').toBe(0);
});

test('panel post: the library scene is a labelled SVG that fits the width, names all five parts, and every panel has a marker icon', async ({ page }) => {
  await page.goto('/broman-os/blog/everything-is-a-file.html');
  const svg = page.locator('.p-fig svg');
  await expect(svg).toHaveAttribute('role', 'img');
  await expect(svg.locator('title')).not.toBeEmpty();
  await expect(svg.locator('desc')).not.toBeEmpty();
  // the five parts of the one analogy are written on the drawing
  const labels = (await svg.locator('text').allTextContents()).join(' | ');
  for (const part of ['The library', 'Filing cabinet', 'Card catalogue', 'Reading desk', 'Librarian']) expect(labels, part).toContain(part);
  await expect(svg.locator('.p-svg-dot'), 'three numbered steps').toHaveCount(3);
  const box = await svg.boundingBox();
  const vw = page.viewportSize().width;
  expect(box.x, 'inside the page').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'inside the page').toBeLessThanOrEqual(vw);
  // every label stays inside the drawing: no text runs past the edge
  const out = await svg.evaluate((s) => {
    const r = s.getBoundingClientRect();
    return [...s.querySelectorAll('text')].filter((t) => { const b = t.getBoundingClientRect(); return b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1; }).map((t) => t.textContent);
  });
  expect(out).toEqual([]);
  // labels stay legible on a phone: the 13px captions are drawn no smaller than 10px
  const smallest = await svg.evaluate((s) => Math.min(...[...s.querySelectorAll('text')].map((t) => parseFloat(getComputedStyle(t).fontSize) * (s.getBoundingClientRect().width / s.viewBox.baseVal.width))));
  expect(smallest, 'smallest label in screen pixels').toBeGreaterThanOrEqual(9.5);
  // one marker icon per panel, reused from the page's own sprite
  const icons = page.locator('.p-panel-h svg.p-ico');
  await expect(icons).toHaveCount(8);
  for (const ico of await icons.all()) {
    await expect(ico).toHaveAttribute('aria-hidden', 'true');
    const id = (await ico.locator('use').getAttribute('href')).slice(1);
    await expect(page.locator(`.p-sprite symbol#${id}`), id).toHaveCount(1);
  }
});

// ---- the five public posts: one panel shape, grouped by series ----
// The page loop above already takes a phone (390) and a desktop (1280) screenshot of each; these checks pin the structure.
const convertedPosts = [
  { slug: 'everything-is-a-file', series: 'Signal from noise', panels: 8 },
  { slug: 'second-brain-page', series: 'Signal from noise', panels: 7 },
  { slug: 'one-harness-for-every-agent', series: 'Customize everything, including yourself', panels: 5 },
  { slug: 'when-the-notes-are-wrong', series: 'Safe AI crews', panels: 5 },
];

test('converted posts: each one is a covered page, public in share.json and listed on the blog index under its series', async ({ page }) => {
  await page.goto('/broman-os/blog/index.html');
  const groups = await page.$$eval('.p-group', (gs) => gs.map((g) => ({ title: g.querySelector('h2').textContent, hrefs: [...g.querySelectorAll('.p-post h3 a')].map((a) => a.getAttribute('href')), kickers: [...g.querySelectorAll('.p-post .p-kicker')].map((k) => k.textContent) })));
  for (const { slug, series } of convertedPosts) {
    expect(pages, `${slug} gets a screenshot at both widths`).toContain(`broman-os/blog/${slug}.html`);
    expect(share.find((r) => r.path === `broman-os/blog/${slug}.html`)?.level, `${slug} level`).toBe('public');
    const group = groups.find((g) => g.hrefs.includes(`${slug}.html`));
    expect(group?.title, `${slug} group`).toBe(series);
    expect(group.kickers.every((k) => k === series), 'card kicker is the series').toBe(true);
  }
  expect(groups.map((g) => g.title), 'one group per series, no empty group').toEqual(['Harness, step by step', 'Signal from noise', 'Customize everything, including yourself', 'Safe AI crews']);
  expect(await page.locator('.p-posts a[href*="progress-three-weeks"], .p-posts a[href*="trading"]').count(), 'retired and draft posts stay off the index').toBe(0);
  for (const gone of ['how-it-fits-together', 'guides-and-sensors', 'rules-from-chat-history']) {
    expect(await page.locator(`.p-posts a[href*="${gone}"]`).count(), `${gone} left the site`).toBe(0);
  }
});

// The harness arena is a post: problem, then solution with its evidence, then gaps, then the full tier list and radar.
test('arena post: problem, solution and gaps in that order before the full table; the skip link and the blog kicker work', async ({ page }) => {
  await page.goto('/broman-os/arena.html');
  const heads = await page.$$eval('.k-article > h2', (hs) => hs.map((h) => h.textContent.trim()));
  expect(heads.slice(0, 4)).toEqual(['The problem: picking an agent harness is hard', 'The solution and the evidence', 'Gaps and tech debt', 'The full scoring table and radar']);
  await expect(page.locator('.k-kicker a'), 'kicker links to the Blog').toHaveAttribute('href', 'blog/index.html');
  await page.locator('a[href="#full-table"]').first().click();
  await expect(page).toHaveURL(/#full-table$/);
  await expect(page.locator('#full-table')).toHaveCount(1);
  for (const id of ['arena-table', 'head-to-head', 'open-vs-locked', 'grid-table']) await expect(page.locator(`#${id}`), id).toHaveCount(1);
  expect(await page.locator('.k-article').innerText(), 'no insider acronym on the page').not.toMatch(/\bICM\b/i);
});

// The trimmed posts: no file layout or routing table, and the second brain post shows a picture, not a live page.
test('trimmed posts: no routing table or file layout, second brain post uses a screenshot', async ({ page }) => {
  for (const slug of ['everything-is-a-file', 'one-harness-for-every-agent']) {
    await page.goto(`/broman-os/blog/${slug}.html`);
    const text = (await page.locator('main').innerText()).toLowerCase();
    expect(text, `${slug}: routing table`).not.toContain('routing table');
    expect(text, `${slug}: file layout`).not.toContain('how each tool finds it');
  }
  await page.goto('/broman-os/blog/second-brain-page.html');
  await expect(page.locator('#fig-screenshot img'), 'the screenshot').toHaveCount(1);
  await expect(page.locator('main iframe, main a[href*="broman-os/index.html"], main a[href$="../index.html"]'), 'no live page link or frame').toHaveCount(0);
});

for (const { slug, series, panels: expected } of convertedPosts) {
  test(`converted post ${slug}: series label, problem first, why it matters last, panels capped, one try-it box, no inline style, no private links`, async ({ page }) => {
    const file = `broman-os/blog/${slug}.html`;
    await page.goto(`/${file}`);
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'hud');
    await expect(page.locator('.p-head .p-kicker span')).toHaveText(series);
    await expect(page.locator('.p-title .p-hl')).toHaveCount(1);
    await expect(page.locator('.p-sub')).toBeVisible();
    await expect(page.locator('.p-byline time')).toHaveCount(1);
    expect(await page.locator('.p-tags li').count()).toBeGreaterThan(0);
    const side = await page.locator('.p-side > *').count();
    expect(side).toBeGreaterThanOrEqual(1);
    expect(side).toBeLessThanOrEqual(3);

    const panels = page.locator('.p-grid > .p-panel');
    expect(await panels.count(), 'numbered panels').toBe(expected);
    if (slug !== 'everything-is-a-file') expect(expected, 'at most 7 numbered panels').toBeLessThanOrEqual(7);
    await expect(panels.locator('.p-principle')).toHaveCount(expected);
    await expect(page.locator('.p-panel .p-num')).toHaveText(Array.from({ length: expected }, (_, i) => String(i + 1).padStart(2, '0')));
    await expect(page.locator('.p-panel h2').first()).toHaveText('The problem');
    await expect(page.locator('.p-panel h2').nth(1)).toContainText('The idea');
    await expect(page.locator('.p-panel h2').last()).toHaveText('Why it matters');
    // the library post names one problem and puts its first step in panel 3 (its own test above); the others keep four problems and a last-panel try-it box
    if (slug !== 'everything-is-a-file') {
      await expect(page.locator('#p1 .p-box'), 'four problems').toHaveCount(4);
      await expect(page.locator('.p-panel:last-child .p-box:has(h3:text-is("Try it yourself")) .p-steps li'), 'try it yourself: three steps').toHaveCount(3);
    }

    const targets = await page.$$eval('.p-index a', (as) => as.map((a) => a.getAttribute('href')));
    expect(targets.length).toBe(expected);
    for (const t of [...targets, ...(await page.$$eval('.p-more', (as) => as.map((a) => a.getAttribute('href'))))]) {
      await expect(page.locator(t), t).toHaveCount(1);
    }

    // the full post opens with the problem and ends with why it matters, (what is still rough,) try it yourself, credits
    const heads = await page.$$eval('.p-full > section > h2', (hs) => hs.map((h) => h.textContent.replace(/^\d+\.\s*/, '')));
    expect(heads[0]).toMatch(/^The problem/);
    const at = (prefix) => heads.findIndex((h) => h.startsWith(prefix));
    expect(at('Why it matters'), 'why it matters follows the argument').toBeGreaterThan(0);
    expect(at('Why it matters')).toBeLessThan(at('Credits'));
    if (slug !== 'everything-is-a-file') {
      // the pilot keeps "Try it yourself" inside "Why it matters" and has no "What's still rough" section;
      // the second-brain post folds its rough edges into "What's next"
      const rough = heads.findIndex((h) => /^What's (still rough|next)/.test(h));
      expect(at('Why it matters')).toBeLessThan(rough);
      expect(rough).toBeLessThan(at('Try it yourself'));
      expect(at('Try it yourself')).toBeLessThan(at('Credits'));
    }

    expect(await page.locator('[style], style').count(), 'no inline style').toBe(0);
    expect(await page.locator('script[src*="article.js"], script[src*="hud.js"]').count(), 'Calm pages load no frame script').toBe(0);
    for (const svg of await page.locator('.p-full svg').all()) {
      await expect(svg).toHaveAttribute('role', 'img');
      await expect(svg.locator('title').first()).not.toBeEmpty();
      const box = await svg.boundingBox();
      expect(box.x + box.width, 'figure fits the width').toBeLessThanOrEqual(page.viewportSize().width);
    }

    // public site: no local or tailnet addresses, no home paths, no private repo links
    const html = readFileSync(join(root, file), 'utf8');
    expect(html.match(/127\.0\.0\.1|localhost|\.ts\.net|tailnet|\/Users\/|github\.com\/codeami\/(?!codeami\.github\.io)/gi), 'private or local address').toBeNull();
  });
}

// ---- the landing at /: one purpose line, a clip of the pipeline, three dated numbers, two buttons ----
test('landing: the purpose line, the pipeline clip, three numbers that each name a source and a date, two buttons; no walk, no trip', async ({ page }) => {
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.fulfill({ status: 200, body: '' })));
  await page.goto('/');
  await expect(page).toHaveTitle('Broman OS · Me');
  const hook = page.locator('#hook');
  await expect(page.locator('#pageov')).toBeVisible();
  await expect(hook.locator('h1')).toHaveText(mission);
  await expect(hook.locator('iframe')).toHaveAttribute('src', 'broman-os/pipeline/index.html');
  const nums = hook.locator('.stats li');
  await expect(nums).toHaveCount(3);
  for (const li of await nums.all()) {
    await expect(li.locator('.num')).toHaveText(/^\d+$/);
    await expect(li.locator('.src')).toContainText(/Source: .*\b(20\d\d)\b/);
    await expect(li.locator('.src')).toContainText(/\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d/);
  }
  await expect(hook.locator('.next-links a')).toHaveText(['Choose your jobs', 'Talk to me']);
  expect(await hook.locator('.next-links a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['broman-os/index.html', 'work-with-me/index.html']);
  // the old first-visit trip and the eight-step walk are gone
  for (const gone of ['#trip', '#explain', '#flow', '#step-1', '#step-8', '#replay']) await expect(page.locator(gone), gone).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toMatch(/\bSam\b|~230/);
  expect(html).not.toMatch(/type="email"|<form|<input/i);
  expect(html).not.toMatch(/\$\d|\bprice|\bsubscribe|\bsign up\b|\bnewsletter/i);
  expect(await page.evaluate(() => localStorage.getItem('trip:v1'))).toBeNull();
  const w = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth, o: [...document.querySelectorAll('.pov-body')].map((b) => b.scrollWidth - b.clientWidth) }));
  expect(w.s, 'page width').toBeLessThanOrEqual(w.c);
  expect(Math.max(0, ...w.o), 'card width').toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});

test('landing: a fresh load shows the headline and the map with the controls, the Broman OS card and the tree closed; each choice is kept for the next visit', async ({ page }) => {
  await page.goto('/');
  const phone = test.info().project.name === 'mobile-390';
  const card = page.locator('#pageov'), panel = page.locator('#brainHost #panel'), tree = page.locator('#brainHost #wl');
  await mapState(page);
  await expect(card, 'the card is folded').toHaveClass(/min/);
  await expect(card.locator('.pov-line'), 'the headline stays').toHaveText(mission);
  await expect(page.locator('.pov-body'), 'the page body is folded away').toBeHidden();
  await expect(panel, 'controls closed').toBeHidden();
  await expect(tree, 'tree closed').toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('panels')), 'a first visit stores nothing').toBeNull();
  // everything is still one tap away
  await page.getByRole('button', { name: 'Show the page' }).click();
  await expect(page.locator('#hook')).toBeVisible();
  if (phone) return; // the controls and the tree are remembered on a wide screen only
  await page.locator('#tbDrop').click();
  await page.locator('#tbSheet').getByRole('button', { name: 'All settings' }).click();
  await page.locator('#tbDrop').click();
  await page.locator('#tbSheet').getByRole('button', { name: 'Widgets' }).click();
  await expect(panel).toBeVisible();
  await expect(tree).toBeVisible();
  await page.reload();
  await mapState(page);
  await expect(card, 'the card comes back open').not.toHaveClass(/min/);
  await expect(panel, 'controls come back open').toBeVisible();
  await expect(tree, 'tree comes back open').toBeVisible();
});

test('landing: blocked storage still gives a clean first load', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
  await page.goto('/');
  await expect(page.locator('#pageov')).toHaveClass(/min/);
  await expect(page.locator('#brainHost #panel')).toBeHidden();
});

test('landing: the pipeline clip has no private names, paths or fetches', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('/broman-os/pipeline/index.html');
  // The step content sits in the detail drawer, which is closed on a phone until a card is opened; it only has to be built.
  await page.waitForSelector('#stages .stage', { state: 'attached' });
  const html = readFileSync(join(root, 'broman-os/pipeline/index.html'), 'utf8') + readFileSync(join(root, 'broman-os/pipeline/flow-anim.js'), 'utf8');
  expect(html).not.toMatch(/fm-inbox|operational-inbox|data\/<task>|\/Users\/|\.ts\.net|127\.0\.0\.1|localhost|@[a-z0-9-]+\.[a-z]|lavish/i);
  expect(asked.filter((u) => !u.startsWith(origin)), 'only this site is asked').toEqual([]);
  await page.getByRole('button', { name: /Replay/ }).click();
});

// ---- whoami first: one lit node, a short CV, a way past it, and no click that only reloads ----
const mapState = async (page) => {
  await page.waitForFunction(() => window.AIOMap && window.AIOMap.state().here); // set once the chart's data has loaded
  return page.evaluate(() => window.AIOMap.state());
};
// A real mouse click on the node, found through the chart's own coordinates.
const clickNode = async (page, label) => {
  await mapState(page);
  // wait until the node stops moving: two consecutive frames report the same position
  const at = await page.evaluate((l) => new Promise((resolve) => {
    const frame = (prev) => requestAnimationFrame(() => {
      const now = window.AIOMap.screenOf(l);
      if (prev && prev[0] === now[0] && prev[1] === now[1]) resolve(now);
      else frame(now);
    });
    frame(null);
  }), label);
  const box = await page.locator('canvas').first().boundingBox();
  await page.mouse.click(box.x + at[0], box.y + at[1]);
};
const stays = (page) => page.evaluate(() => { window.__stay = true; });
const stayed = (page) => page.evaluate(() => window.__stay === true);

test('landing: the chart lights one node, whoami', async ({ page }) => {
  for (const url of ['/', '/#me']) {
    await page.goto('about:blank');
    await page.goto(url);
    expect(await mapState(page), url).toEqual({ here: 'whoami', lit: ['whoami'] });
  }
});

test('landing: Me is a short block with the title, the About and CV links, and the contact line', async ({ page }) => {
  await page.goto('/#me');
  const who = page.locator('#me');
  await expect(who).toBeVisible();
  await expect(who.locator('h2')).toHaveText('Ashish Raina');
  await expect(who.locator('.k-dek')).toContainText('Technical Program Manager · AI-native delivery');
  await expect(who.getByRole('link', { name: 'About me' })).toHaveAttribute('href', 'about/index.html');
  await expect(who.getByRole('link', { name: 'Full CV' })).toHaveAttribute('href', 'cv.html');
  await expect(who.locator('.contact a')).toHaveText(['rainaash@gmail.com', 'LinkedIn']);
  await expect(who.locator('.contact a').first()).toHaveAttribute('href', 'mailto:rainaash@gmail.com');
});

// ---- one top bar on every page, and a last-line hand-off to the next page in the bar order ----
// No skip list: every public page carries the bar. The one exception is blog/index.html, a redirect that never shows.
const redirects = ['blog/index.html', 'intent/index.html']; // stubs that never show: the Blog list and Intent both moved
const standalonePages = ['broman-os/join/index.html', 'broman-os/guide/index.html', 'broman-os/privacy/index.html', 'broman-os/pick/index.html', 'broman-os/index.html', oldHome, prevPickHome]; // the launch page has its own top bar.// standalone Broman pages with their own header
const barPages = () => pages.filter((f) => !share.some((r) => r.path === f && r.level !== 'public') && !redirects.includes(f) && !productPageList.includes(f) && !standalonePages.includes(f));
const barItems = ['Home', 'Case studies', 'Blog', 'About', 'Work with me'];
const barPaths = ['/broman-os/index.html', '/case-studies/index.html', '/broman-os/blog/index.html', '/about/index.html', '/work-with-me/index.html'];

// What a page's bar says: the site name, then each item's text and target.
const barOf = (page) => page.locator('header.tb').evaluate((b) => ({
  brand: b.querySelector('.tb-brand').textContent.trim(),
  home: new URL(b.querySelector('.tb-brand').href).pathname,
  items: [...b.querySelectorAll('.tb-links > a')].map((a) => [a.textContent.trim() || a.getAttribute('aria-label'), new URL(a.href).origin === location.origin ? new URL(a.href).pathname : a.href]),
}));

test('top bar: Home, Case studies, Blog, About and Work with me on every page, all in view, current page marked', async ({ page }) => {
  expect(barPages().length, 'pages checked').toBe(pages.length - 4 - movedPages.length - retired.length - productPageList.length - standalonePages.length); // the two redirect stubs, the two link-only pages (pipeline clip and unlisted pilot start), the old-address stubs, the retired post stubs, the product pages, and standalone Broman Labs pages
  for (const file of barPages()) {
    await page.goto(`/${file}`);
    const bar = page.locator('header.tb');
    await expect(bar, file).toHaveCount(1);
    const links = bar.locator('.tb-links > a');
    await expect(links, file).toHaveCount(5);
    expect(await links.evaluateAll((as) => as.map((a) => a.textContent.trim())), file).toEqual(barItems);
    const paths = await links.evaluateAll((as) => as.map((a) => new URL(a.href).pathname));
    expect(paths, file).toEqual(barPaths);
    expect(await bar.locator('.tb-links > a[aria-current]').count(), `${file}: one current item at most`).toBeLessThanOrEqual(1);
    expect(await bar.evaluate((b) => b.scrollWidth <= b.clientWidth + 1), `${file}: bar fits the width`).toBe(true);
    // no Menu button: all five items are in view at this width, and the site name is on the bar
    for (let i = 0; i < 5; i++) await expect(links.nth(i), `${file}: item ${i} in view`).toBeVisible();
    await expect(bar.locator('.tb-menu'), `${file}: no Menu button`).toHaveCount(0);
    await expect(bar.locator('.tb-brand'), file).toHaveText('Ashish Raina Powered by Broman OS');
    const inView = await links.evaluateAll((as) => as.every((a) => { const r = a.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; }));
    expect(inView, `${file}: every item inside the screen width`).toBe(true);
  }
});

test('top bar: clicking each item on every public page lands on a page with the same bar and the same site name', async ({ page }) => {
  test.setTimeout(180000); // every bar page times five items is over a hundred navigations
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.fulfill({ status: 200, body: '' })));
  await page.goto('/index.html');
  const same = await barOf(page);
  expect(same.brand).toBe('Ashish Raina Powered by Broman OS');
  expect(same.items.map((i) => i[0])).toEqual(barItems);
  for (const file of barPages()) {
    for (const [n, label] of barItems.entries()) {
      await page.goto(`/${file}`);
      const link = page.locator('header.tb .tb-links > a').nth(n);
      await expect(link, `${file}: ${label}`).toHaveText(label);
      await link.click();
      await page.waitForURL((u) => u.pathname === barPaths[n], { timeout: 10000 });
      if (n === 0) continue; // Home is the launch page, which has its own top bar
      await page.waitForSelector('header.tb');
      const landed = await barOf(page);
      expect(landed, `${file} then ${label}: same bar and site name`).toEqual(same);
      await expect(page.locator('header.tb .tb-links > a[aria-current]'), `${label} marks itself`).toHaveText(label);
    }
  }
});

test('skin: one saved choice. Switch once and every page follows, before first paint; with no saved choice it is the default dark theme', async ({ page }) => {
  const all = ['index.html', 'broman-os/index.html', 'case-studies/index.html', 'broman-os/blog/index.html', 'broman-os/blog/everything-is-a-file.html', 'about/index.html', 'cv.html', 'work-with-me/index.html', 'broman-os/arena.html'];
  const skinOf = () => page.evaluate(() => document.documentElement.dataset.skin);
  await page.goto('/cv.html');
  expect(await skinOf()).toBe('hud');
  await page.locator('#theme').selectOption('rose-pine-dawn');
  expect(await skinOf()).toBe('calm');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  for (const file of all) {
    // the attribute is set by a script in the head, so it is on <html> as soon as the DOM starts
    await page.goto(`/${file}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => !!document.documentElement.dataset.skin);
    expect(await skinOf(), file).toBe('calm');
  }
  await page.locator('#theme').selectOption('dracula');
  expect(await skinOf(), 'a dark theme is the Dark skin again').toBe('hud');
  await page.goto('/about/index.html');
  expect(await skinOf(), 'the choice was saved').toBe('hud');
});

test('top bar: the current page is marked in each part of the bar', async ({ page }) => {
  const current = { 'cv.html': 'About', 'about/index.html': 'About', 'work-with-me/index.html': 'Work with me', 'case-studies/index.html': 'Case studies', 'broman-os/arena.html': 'Case studies', 'broman-os/blog/index.html': 'Blog', 'broman-os/blog/second-brain-page.html': 'Blog' };
  for (const [file, label] of Object.entries(current)) {
    await page.goto(`/${file}`);
    await expect(page.locator('header.tb .tb-links > a[aria-current]'), file).toHaveText(label);
  }
  // the Home page is not in the bar, so it marks no item
  await page.goto('/index.html');
  await expect(page.locator('header.tb .tb-links > a[aria-current]'), 'index.html').toHaveCount(0);
});

test('hand-off: the last line of each bar page leads to the next page in the bar order', async ({ page }) => {
  const chain = [
    ['broman-os/meta-factory.html#pages', '.handoff a', /\/case-studies\/index\.html$/], // a hash opens the folded card
    ['case-studies/index.html', '.handoff a', /\/broman-os\/blog\/index\.html$/],
    ['broman-os/blog/index.html', '.handoff a', /\/about\/index\.html$/],
    ['about/index.html', '.handoff a', /\/work-with-me\/index\.html$/],
  ];
  for (const [file, sel, target] of chain) {
    await page.goto(`/${file}`);
    const link = page.locator(`${sel}:visible`).last();
    await expect(link, file).toHaveAttribute('href', /.+/);
    expect(new URL(await link.getAttribute('href'), page.url()).href, file).toMatch(target);
  }
});

test('Meta-Factory page: how it works holds how I work with agents, what the crew may do, who it is for and the credits; Intent is a redirect that keeps its anchors', async ({ page }) => {
  await page.goto('/broman-os/meta-factory.html#safety');
  const law = page.locator('aside.law');
  await expect(law.locator('#how')).toHaveText('How I work with agents');
  await expect(law.locator('#safety')).toHaveText('What the crew may do, and what waits for me');
  await expect(law.locator('#safety ~ p').first()).toHaveText('Helpers read, write and test on copies of the real thing.'); // the crew rules stay a 3-line summary
  await expect(law.locator('#safety ~ p').nth(2)).toHaveText('Helpers never publish on their own.');
  await expect(law.locator('#doors ~ ul').first().locator('li')).toHaveCount(4);
  await expect(law.locator('#credits ~ p').first().locator('a')).toHaveCount(4);
  const text = await law.innerText();
  for (const name of ['AI-Life-OS', 'AIO OS', 'EA-bot', 'Chart Room']) expect(text, name).not.toContain(name);
  // the old Intent address still works, and a section anchor survives the redirect
  await page.goto('/intent/index.html#how');
  await page.waitForURL(/broman-os\/meta-factory\.html#how$/);
  await page.goto('/intent/index.html');
  await page.waitForURL(/broman-os\/meta-factory\.html$/);
});

test('home and Meta-Factory introductions: no model or vendor names, no unbuilt or pending wording', async ({ page }) => {
  const bad = /\b(Gemini|GPT|ChatGPT|Claude|DeepSeek|Kimi|Qwen|Hermes|OpenClaw|Omarchy|Kestrel|Rosie)\b|\bPi\b|in build|not built or priced|Opening soon/;
  for (const [url, scope] of [['/index.html', 'main article'], ['/broman-os/meta-factory.html', 'aside.law'], [`/${oldHome}`, '.sm-copy']]) {
    await page.goto(url);
    const text = await page.locator(scope).first().innerText();
    expect(text.match(bad)?.[0] ?? null, `${url} names`).toBeNull();
  }
});

test('landing: the logo and the page card never reload the page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#pageov')).toBeVisible();
  await stays(page);
  // on a phone the sheet can cover the map: fold it away first, as a reader would
  await page.locator('.k-nav .k-home').click();
  await expect(page.locator('#hook')).toBeVisible();
  expect(await mapState(page)).toEqual({ here: 'whoami', lit: ['whoami'] });
  expect(await stayed(page), 'the logo: same document').toBe(true);
  // the page is a card over the map: close it, the whole map shows, and the page can come back
  await page.getByRole('button', { name: 'Close the page and show the whole map' }).click();
  await expect(page.locator('#pageov')).toBeHidden();
  await page.getByRole('button', { name: 'Show page' }).click();
  await expect(page.locator('#hook')).toBeVisible();
  expect(await stayed(page), 'the card: same document').toBe(true);
});

test('cv.html: the plain web CV is the v5 text without a phone number, an email, the employer name or a file to download', async ({ page }) => {
  await page.goto('/cv.html');
  await expect(page.locator('h1')).toHaveText('Ashish Raina');
  await expect(page.locator('.cv-role')).toHaveText('Technical Program Manager · AI-native delivery');
  await expect(page.locator('main h2')).toHaveText(['Profile', 'Selected outcomes', 'Experience', 'AI-native delivery', 'Earlier career', 'Skills and education']);
  const links = await page.$$eval('.cv-links a', (as) => as.map((a) => a.getAttribute('href')));
  expect(links).toEqual(['https://www.linkedin.com/in/ashish-raina-6308a28', 'https://github.com/codeami', 'index.html']);
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\+\d[\d\s-]{8,}|@[a-z0-9-]+\.[a-z]|rainaash|adidas|grange/i);
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs.filter((h) => /\.(docx?|pdf)$/i.test(h)), 'no file downloads').toEqual([]);
  expect(readdirSync(root).filter((f) => /\.(docx?|pdf)$/i.test(f)), 'no CV file in the repo').toEqual([]);
  // the way on: the CV sits under Me, so its next stop is the Blog and its way back is Me
  await expect(page.getByRole('link', { name: 'Next: what I write' }).first()).toHaveAttribute('href', 'broman-os/blog/index.html');
  await expect(page.getByRole('link', { name: 'Back to Me' })).toHaveAttribute('href', 'index.html#me');
});

test('wiki notes card: a summary, a cloud of interest tags sized by note count, empty tags dashed, each tag lists its notes', async ({ page }) => {
  await page.goto('/broman-os/meta-factory.html#pocock-steers-with-skills-kun-builds-machinery');
  const drawer = page.locator('#drawer');
  await drawer.getByRole('tab', { name: 'Related' }).click();
  await drawer.locator('.rel button', { hasText: 'Second-brain notes' }).click();
  await expect(drawer.locator('h2.t')).toHaveText('Second-brain notes');
  await expect(drawer.locator('.pane p').first()).toContainText('25 notes');
  const tags = await drawer.locator('.ctag').evaluateAll((bs) => bs.map((b) => ({ name: b.firstChild.textContent, n: +b.querySelector('.cn').textContent, size: parseFloat(getComputedStyle(b).fontSize), dashed: getComputedStyle(b).borderTopStyle === 'dashed' })));
  expect(tags.length, 'the interest list').toBeGreaterThanOrEqual(8);
  expect(tags.length).toBeLessThanOrEqual(14);
  for (const t of tags) expect(t.dashed, `${t.name}: dashed only when empty`).toBe(t.n === 0);
  expect(tags.filter((t) => t.n === 0).length, 'empty tags are shown').toBeGreaterThan(0);
  const big = tags.reduce((a, b) => (b.n > a.n ? b : a)), small = tags.filter((t) => t.n > 0).reduce((a, b) => (b.n < a.n ? b : a));
  expect(big.size, 'more notes, bigger tag').toBeGreaterThan(small.size);
  expect(tags.reduce((s, t) => s + t.n, 0), 'a note can carry more than one tag').toBeGreaterThan(25);
  const first = drawer.locator('.ctag').filter({ hasText: big.name });
  await first.click();
  expect(await drawer.locator('.cloud-l button').count(), 'the tag lists its notes').toBe(big.n);
  await drawer.locator('.cloud-l button').first().click();
  await expect(drawer.locator('h2.t')).not.toHaveText('Second-brain notes');
  await expect(drawer.locator('.ln')).toContainText('kind:');
});

test('room drawer: every Related chip is one line, at most 28 px tall, with its full text in the title', async ({ page }) => {
  await page.goto('/broman-os/meta-factory.html#pocock-steers-with-skills-kun-builds-machinery'); // the demo opens the card of the note in the hash
  const drawer = page.locator('#drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('tab', { name: 'Related' }).click();
  await drawer.locator('.rel button', { hasText: 'Second-brain notes' }).click();
  await expect(drawer.locator('h2.t')).toHaveText('Second-brain notes');
  await drawer.getByRole('tab', { name: 'Related' }).click();
  const chips = await drawer.locator('.rel button').evaluateAll((bs) => bs.map((b) => ({ h: b.getBoundingClientRect().height, title: b.title, text: b.textContent })));
  expect(chips.length, 'the room lists its notes').toBeGreaterThan(5);
  for (const c of chips) {
    expect(c.h, `${c.text} is one line`).toBeLessThanOrEqual(28);
    expect(c.title, 'full text in title').toBe(c.text);
  }
  expect(await drawer.locator('.stt').evaluate((e) => getComputedStyle(e).borderTopWidth), 'status is a dot and text, not a box').toBe('0px');
  await expect(drawer).toHaveScreenshot('wiki-notes-related.png');
});

test('Night map look: its own saved choice for the map and its card only; the header, the skin and the other pages stay as they are', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/broman-os/meta-factory.html');
  const map = page.locator('#brainHost');
  await expect(map.locator('canvas')).toBeVisible();
  const tok = (sel, name) => page.evaluate(([s, n]) => getComputedStyle(document.querySelector(s)).getPropertyValue(n).trim(), [sel, name]);
  const mapBg = () => map.evaluate((h) => getComputedStyle(h).getPropertyValue('--bg').trim());
  const headBg = await page.evaluate(() => getComputedStyle(document.querySelector('nav')).backgroundColor);
  await page.locator('#tbDrop').click();
  const sheet = page.locator('#tbSheet');
  await expect(sheet.locator('.tb-sec').nth(1).locator('h3')).toHaveText('Map look');
  await expect(sheet.locator('.tb-sec').nth(1).locator('.tb-item')).toHaveText(['Standard', 'Night']);
  await expect(sheet.getByRole('button', { name: 'Standard', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Night', exact: true }).click();
  await expect(sheet).toBeVisible(); // it stays open, like the skin buttons
  await expect(sheet.getByRole('button', { name: 'Night', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.dataset.mapLook)).toBe('night');
  expect(await page.evaluate(() => localStorage.getItem('map-look'))).toBe('night');
  // the map takes Night's tokens and the soft shapes; the page does not
  expect(await mapBg()).toBe('#0b0e12');
  // the hairlines stay visible: both line tokens keep 3:1 against the Night panel (WCAG 1.4.11)
  const lum = (hex) => hex.slice(1).match(/../g).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const mapTok = (n) => map.evaluate((h, k) => getComputedStyle(h).getPropertyValue(k).trim(), n);
  for (const n of ['--line', '--line-2']) expect(ratio(await mapTok(n), await mapTok('--panel'))).toBeGreaterThanOrEqual(3);
  expect(await map.locator('#tq').evaluate((e) => getComputedStyle(e).borderTopLeftRadius)).not.toBe('0px');
  expect(await tok('body', '--bg')).toBe('#0f1216'); // the page keeps its theme (Broman)
  expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBe('hud');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('nav')).backgroundColor)).toBe(headBg);
  // the map's card follows Night; Night stays dark when the skin is Calm, and the page stays light
  await page.evaluate(() => window.AIOSkin.set('calm'));
  expect(await mapBg()).toBe('#0b0e12');
  expect(await tok('body', '--bg')).toBe('#faf4ed'); // Rosé Pine Dawn
  await clickNode(page, 'reels4mphotos');
  await expect(page.locator('#drawer h2.t')).toHaveText('reels4mphotos');
  expect(await tok('#drawer', '--panel')).toBe('#171c22');
  for (const n of ['--line', '--line-2']) expect(ratio(await tok('#drawer', n), '#171c22')).toBeGreaterThanOrEqual(3);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#drawer')).backgroundColor)).toMatch(/^rgba\(23, 28, 34/);
  // it is saved: a reload keeps it, and Standard puts everything back
  await page.reload();
  await expect(map.locator('canvas')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.mapLook)).toBe('night');
  await page.evaluate(() => window.AIOSkin.set('hud'));
  await page.locator('#tbDrop').click();
  await page.locator('#tbSheet').getByRole('button', { name: 'Standard', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.mapLook)).toBeUndefined();
  expect(await mapBg()).not.toBe('#0b0e12');
  expect(await page.evaluate(() => localStorage.getItem('map-look'))).toBe('standard');
});

test('one dropdown under the name holds Look, Map look, Map, Layout, View and Help; the floating map buttons are gone; m still toggles motion', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brain-motion', 'on'));
  await page.goto('/broman-os/meta-factory.html');
  const map = page.locator('#brainHost');
  await expect(map.locator('canvas')).toBeVisible();
  // the buttons that used to float over the map are hidden; the ask chips are too
  for (const id of ['#motionBtn', '#sideBtn', '#menuBtn', '#legendBtn']) await expect(map.locator(id)).toBeHidden();
  await expect(page.locator('#askBar')).toBeHidden();
  const drop = page.locator('#tbDrop');
  await expect(drop).toHaveAttribute('aria-expanded', 'false');
  await drop.click();
  const sheet = page.locator('#tbSheet');
  await expect(sheet.locator('h3')).toHaveText(['Look', 'Map look', 'Map', 'Layout', 'View', 'Help']);
  await expect(sheet.locator('.tb-sec').first().locator('.tb-item')).toHaveText(['Dark', 'Light']);
  // Look: the skin changes and the sheet stays open
  await sheet.getByRole('button', { name: 'Light', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBe('calm');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Dark', exact: true }).click();
  // Map: Motion flips and says so
  const motion = sheet.getByRole('button', { name: 'Motion', exact: true });
  await expect(motion).toHaveAttribute('aria-pressed', 'true');
  await motion.click();
  await expect(sheet.getByRole('button', { name: 'Motion', exact: true })).toHaveAttribute('aria-pressed', 'false');
  // View: hide the page card, then show it again
  await sheet.getByRole('button', { name: 'Hide page' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#pageov')).toBeHidden();
  await drop.click();
  await page.locator('#tbSheet').getByRole('button', { name: 'Show page' }).click();
  await expect(page.locator('#pageov')).toBeVisible();
  // Escape closes it; the m key flips motion back on without the sheet
  await drop.click();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.keyboard.press('m');
  await drop.click();
  await expect(page.locator('#tbSheet').getByRole('button', { name: 'Motion', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('the map cards show the idea, not the internal tool names', async ({ request }) => {
  const terms = /backpass|no-mistakes|herdr|treehouse|lavish|worktree|launchd|\bnix\b/i;
  const data = await (await request.get('/broman-os/brain/brain-data.json')).text();
  // the room parts are our own words; the wiki notes quote their sources and keep a tool name where the source does
  const fm = JSON.parse(data).rooms.find((r) => r.id === 'fm');
  const prose = JSON.stringify(fm, (k, v) => (['rel', 'id', 'links'].includes(k) ? undefined : v)); // ids and links point at notes by name
  expect(prose.match(terms), 'FirstMate room').toBeNull();
});

test('left tree: reading order, rooms > folders > files and pages; the empty Skills pane is not drawn', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/broman-os/meta-factory.html');
  const map = page.locator('#brainHost');
  await expect(map.locator('canvas')).toBeVisible();
  if (await map.locator('#side').evaluate((e) => e.hidden)) { // the widgets start open on a wide screen, closed on a phone
    await page.locator('#tbDrop').click();
    await page.locator('#tbSheet').getByRole('button', { name: 'Widgets', exact: true }).click();
  }
  await expect(map.getByRole('tab')).toHaveCount(0);
  await expect(map.locator('#wr')).toHaveCount(0);
  await expect(map.getByRole('tree')).toBeVisible();
  const top = await map.locator('#tree > li').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')));
  expect(top).toEqual(['Read in order', 'Rooms', 'Pages and projects']);
  // the tree holds what brain-data.json holds: every room, each room's folders, each folder's named files
  const data = JSON.parse(readFileSync(join(root, 'broman-os/brain/brain-data.json'), 'utf8'));
  const rooms = await map.locator('#tree li[aria-level="2"][data-k^="r:"]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')));
  expect(rooms).toEqual(data.rooms.map((r) => r.label));
  const giants = data.rooms.findIndex((r) => r.id === 'giants');
  const folders = await map.locator(`#tree li[data-k^="f:${giants}:"]`).evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')));
  expect(folders).toEqual(data.rooms[giants].folders.map((f) => f.name));
  expect(await map.locator(`#tree li[data-k="r:${giants}"] li[aria-level="4"]`).count()).toBe(data.rooms[giants].folders.reduce((n, f) => n + f.files.length, 0));
});

test('left tree and map stay in step: a pick in either one shows in the tree, the map and the card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/broman-os/meta-factory.html');
  const map = page.locator('#brainHost');
  await expect(map.locator('canvas')).toBeVisible();
  if (await map.locator('#side').evaluate((e) => e.hidden)) {
    await page.locator('#tbDrop').click();
    await page.locator('#tbSheet').getByRole('button', { name: 'Widgets', exact: true }).click();
  }
  const data = JSON.parse(readFileSync(join(root, 'broman-os/brain/brain-data.json'), 'utf8'));
  const giants = data.rooms.findIndex((r) => r.id === 'giants'), g = data.rooms[giants];
  const card = page.locator('#drawer h2.t'), trail = map.locator('#trail');
  const lit = () => page.evaluate(() => window.AIOMap.state().lit.length);
  const row = (key) => map.locator(`#tree li[data-k="${key}"]`);
  // map -> tree: a real click on a project's hexagon marks its row under "Pages and projects"
  await clickNode(page, 'reels4mphotos');
  await expect(card).toHaveText('reels4mphotos');
  await expect(map.locator('#tree [aria-current="location"]')).toHaveAttribute('aria-label', 'reels4mphotos');
  await expect(trail).toContainText('Pages and projects');
  // tree -> map and card: a room, then its first folder, then its first file
  await row(`r:${giants}`).locator('> .tr').click();
  await expect(card).toHaveText('Shoulders of giants');
  await expect(row(`r:${giants}`)).toHaveAttribute('aria-current', 'location');
  await expect(row(`r:${giants}`)).toHaveAttribute('aria-expanded', 'true');
  expect(await lit(), 'the room lights its files, itself and the router file').toBe(g.folders.reduce((n, f) => n + f.count, 0) + 2);
  await row(`f:${giants}:0`).locator('> .tr').click();
  await expect(card).toHaveText(g.folders[0].name);
  await expect(trail).toContainText(g.folders[0].name);
  expect(await lit(), 'a folder lights only its own files').toBe(g.folders[0].count + 2);
  await row(`f:${giants}:0`).locator('li[aria-level="4"]').first().locator('> .tr').click();
  await expect(card).toHaveText(g.folders[0].files[0].n);
  await expect(map.locator('#tree [aria-current="location"]')).toHaveCount(1);
  await expect(trail).toContainText(g.folders[0].files[0].n);
  // keyboard: the focus stays on the row after Enter, and the arrows keep moving
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(card).toHaveText(g.folders[0].files[1].n);
  await page.keyboard.press('ArrowLeft'); // up to the folder
  await expect(map.locator(`#tree li[data-k="f:${giants}:0"]:focus`)).toHaveCount(1);
  // the card's Related button moves the tree too
  await row(`r:${giants}`).locator('> .tr').click();
  await page.locator('#drawer .tab', { hasText: 'Related' }).click();
  await page.locator('#drawer .rel button').nth(1).click(); // the first related file
  await expect(map.locator('#tree [aria-current="location"]')).toHaveAttribute('data-k', /^n:/);
  // closing the card clears the selection everywhere
  await page.locator('#drawer .dh .btn').click();
  await expect(map.locator('#tree [aria-current="location"]')).toHaveCount(0);
  expect(await lit()).toBe(0);
});

test('tree filter: typing narrows the tree to the matches and their parents; Esc clears it; the arrows and Enter reach a match', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/broman-os/meta-factory.html');
  const map = page.locator('#brainHost');
  await expect(map.locator('canvas')).toBeVisible();
  if (await map.locator('#side').evaluate((e) => e.hidden)) {
    await page.locator('#tbDrop').click();
    await page.locator('#tbSheet').getByRole('button', { name: 'Widgets', exact: true }).click();
  }
  const data = JSON.parse(readFileSync(join(root, 'broman-os/brain/brain-data.json'), 'utf8'));
  const shown = () => map.locator('#tree li:not([hidden])').evaluateAll((l) => l.filter((e) => !e.parentElement.closest('ul[hidden],li[hidden]')).map((e) => e.getAttribute('aria-label')));
  const all = (await shown()).length;
  const box = map.locator('#tq'), count = map.locator('#tcount');
  await box.fill('ICM');
  // a match opens its parents, and nothing that does not match stays
  const found = await shown();
  const wanted = data.rooms.flatMap((r) => r.folders.flatMap((f) => f.files)).filter((n) => n.n.toLowerCase().includes('icm')).map((n) => n.n);
  expect(wanted.length).toBeGreaterThan(2);
  for (const n of wanted) expect(found, `${n} stays`).toContain(n);
  expect(found).not.toContain('Blog');
  expect(found.length).toBeLessThan(all / 2);
  await expect(count).toContainText('matches');
  await expect(map.locator('#q')).toHaveValue('ICM'); // one query for the tree and the map's search box, as it was typed
  expect(await page.evaluate(() => window.AIOMap.state().lit.length), 'the map lights the matches too, not only the page you are on').toBeGreaterThan(wanted.length);
  // a room that matches keeps its folders and files
  await box.fill('shoulders');
  const giants = await shown();
  expect(giants).toContain('Shoulders of giants');
  expect(giants).toContain(data.rooms.find((r) => r.id === 'giants').folders[0].files[0].n);
  // nothing found says so
  await box.fill('zzzzqq');
  await expect(count).toContainText('No match');
  expect(await shown()).toEqual([]);
  // keyboard: the arrow goes into the tree, Enter picks the first match
  await box.fill('ladder');
  await box.press('Enter');
  await expect(map.locator('#tree li:focus')).toHaveAttribute('aria-label', /layer ladder/i);
  await page.keyboard.press('Enter');
  await expect(page.locator('#drawer h2.t')).toContainText(/layer ladder/i);
  // the first Esc clears the filter and leaves the card and the pick; the whole tree is back
  await box.focus();
  await box.press('Escape');
  await expect(box).toHaveValue('');
  await expect(count).toHaveText('');
  await expect(page.locator('#drawer h2.t')).toContainText(/layer ladder/i);
  expect((await shown()).length).toBeGreaterThanOrEqual(all);
  await expect(map.locator('#tree [aria-current="location"]')).toHaveAttribute('aria-label', /layer ladder/i);
});

test('map links: a note opens rendered in the card, never as a raw .md file; a link inside the site stays in the site; a room has a deep link', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const data = JSON.parse(readFileSync(join(root, 'broman-os/brain/brain-data.json'), 'utf8'));
  const giant = data.rooms.find((r) => r.id === 'giants').folders[0].files[0]; // a giant: "The idea" (their page) and "How we use it" (a note of ours)
  const note = giant.links.find((l) => l.label === 'How we use it').href;
  expect(note).toMatch(/^notes\/.+\.md$/);
  await page.goto(`/broman-os/meta-factory.html#${giant.id}`);
  const card = page.locator('#drawer h2.t');
  await expect(card).toHaveText(giant.n);
  await expect(page.locator('#pageov')).toHaveClass(/min/); // a node link leaves the page card folded
  await page.locator('#drawer .tabs button', { hasText: 'Links' }).click();
  // the idea is another site: new tab. Nothing of this site opens in a new tab.
  await expect(page.locator('#drawer .lnk a', { hasText: 'The idea' })).toHaveAttribute('target', '_blank');
  await page.locator('#drawer .lnk button', { hasText: 'How we use it' }).click();
  await expect(page.locator('#drawer .dh .pos')).toHaveText('Note');
  await expect(card).toHaveText(/./);
  await expect(page.locator('#drawer .art strong', { hasText: 'Claim:' })).toBeVisible();
  expect(page.url(), 'the page did not navigate to the raw file').not.toMatch(/\.md/);
  await page.locator('#drawer .df .btn', { hasText: 'Show on the map' }).click();
  await expect(page.locator('#drawer .dh .pos')).not.toHaveText('Note');
  // every note link in the data is read through the reader: no raw .md anchor is drawn for a note of this site
  const notes = await page.evaluate(() => [...document.querySelectorAll('#drawer a[href$=".md"]')].filter((a) => a.origin === location.origin).length);
  expect(notes).toBe(0);
  // a link into this site's own page (Areas card: "All pages") has no new-tab arrow
  await page.goto('/broman-os/meta-factory.html#area-harness');
  await page.locator('#drawer .tabs button', { hasText: 'Links' }).click();
  await expect(page.locator('#drawer .lnk a', { hasText: 'All pages' })).not.toHaveAttribute('target', '_blank');
  // the notes room links to other people's maps only: no build script or allow-list (the what, never the how)
  await page.goto('/broman-os/meta-factory.html#notes');
  await page.locator('#drawer .tabs button', { hasText: 'Links' }).click();
  await expect(page.locator('#drawer .lnk a, #drawer .lnk button', { hasText: /Build script|Approved list/ })).toHaveCount(0);
  // a room opens from its own deep link
  await page.goto('/broman-os/meta-factory.html#giants');
  await expect(card).toHaveText('Shoulders of giants');
  await page.locator('#drawer ul button.fl', { hasText: 'Builders' }).click();
  await expect(card).toHaveText('Builders');
});

// ---- the map: Hex and Folders by default, overlays that float, and one skin over everything ----
test('map: Hex with Folders is the default; the notes sit apart and the page badges one badge width outside them', async ({ page }) => {
  await page.goto('/');
  await mapState(page);
  await expect.poll(() => page.evaluate(() => window.AIOMap.metrics().pitch), 'the layout has settled').toBeGreaterThan(0);
  const m = await page.evaluate(() => window.AIOMap.metrics());
  expect(m.layout).toBe('hex');
  expect(m.view).toBe('folders');
  await expect(page.locator('#brainHost').locator('#views [data-v="folders"]')).toHaveAttribute('aria-pressed', 'true');
  expect(m.pitch, 'two notes are at least two dot widths apart').toBeGreaterThan(20);
  expect(m.gap, 'a page badge sits about one badge width from the nearest note').toBeGreaterThan(0.5 * m.badge);
  expect(m.gap).toBeLessThan(2 * m.badge);
});

test('map: the controls float over a full-width map, close with their button and with Esc, and are a bottom sheet on a phone', async ({ page }) => {
  await page.goto('/');
  await mapState(page);
  const phone = test.info().project.name === 'mobile-390';
  const vp = page.viewportSize();
  const map = page.locator('#brainHost');
  const canvas = map.locator('canvas');
  const panel = map.locator('#panel');
  const width = async () => (await canvas.boundingBox()).width;
  expect(await width(), 'the map has the whole viewport').toBe(vp.width);
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Show the page' }).click(); // the landing starts with the card folded; the controls sit beside it once it is open
  const open = async () => {
    await page.locator('#tbDrop').click();
    await page.locator('#tbSheet').getByRole('button', { name: 'All settings' }).click();
    await expect(panel).toBeVisible();
  };
  await open();
  expect(await width(), 'opening the controls takes no width from the map').toBe(vp.width);
  const box = await panel.boundingBox();
  if (phone) {
    expect(box.x, 'a sheet from the left edge').toBe(0);
    expect(box.width, 'the full width').toBe(vp.width);
    expect(Math.round(box.y + box.height), 'resting on the bottom edge').toBe(vp.height);
    await expect(page.locator('#pageov'), 'the page card steps aside').toHaveClass(/min/);
  } else {
    expect(box.x + box.width, 'inside the viewport').toBeLessThanOrEqual(vp.width);
    expect(box.x + box.width, 'beside the page card, not under it').toBeLessThanOrEqual((await page.locator('#pageov').boundingBox()).x);
  }
  await page.keyboard.press('Escape');
  await expect(panel, 'Esc closes it').toBeHidden();
  await expect(page.locator('#tbDrop'), 'focus returns to what opened it').toBeFocused();
  await open();
  await panel.getByRole('button', { name: 'Close the controls' }).click();
  await expect(panel, 'the close button closes it').toBeHidden();
  expect(await width()).toBe(vp.width);
});

test('Calm covers the map: a light canvas, light lists and panels, and text at 4.5:1; HUD stays dark', async ({ page }) => {
  const lum = (rgb) => {
    const f = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const skin of ['hud', 'calm']) {
    await page.addInitScript((s) => localStorage.setItem('skin', s), skin);
    await page.goto('about:blank');
    await page.goto('/');
    await mapState(page);
    await expect.poll(() => page.evaluate(() => { // the canvas repaints in the skin a frame or two after load
      const cv = window.AIOMap.root.querySelector('canvas'), d = cv.getContext('2d').getImageData(cv.width - 4, cv.height - 4, 1, 1).data;
      return d[0] + d[1] + d[2] > 384;
    })).toBe(skin === 'calm');
    const got = await page.evaluate(() => {
      const root = window.AIOMap.root, cv = root.querySelector('canvas');
      const px = cv.getContext('2d').getImageData(cv.width - 4, cv.height - 4, 1, 1).data; // a corner: bare map ground
      const rgb = (el, prop) => getComputedStyle(el)[prop].match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const text = (sel) => { const e = root.querySelector(sel); return { ink: rgb(e, 'color'), bg: rgb(e.closest('aside, div#legend') || e, 'backgroundColor') }; };
      return { canvas: [px[0], px[1], px[2]], list: text('#wl .lk'), panel: text('#panel h3'), btn: text('#panel .btn') };
    });
    const light = (rgb) => lum(rgb) > 0.5;
    expect(light(got.canvas), `${skin}: canvas ground`).toBe(skin === 'calm');
    expect(light(got.list.bg), `${skin}: left list`).toBe(skin === 'calm');
    if (skin === 'calm') {
      expect(ratio(got.list.ink, got.list.bg), 'list text').toBeGreaterThanOrEqual(4.5);
      expect(ratio(got.btn.ink, [255, 255, 255]), 'button text on paper').toBeGreaterThanOrEqual(4.5);
      // every colour the canvas writes text in, on the ground it is drawn on
      const t = await page.evaluate(() => window.AIOMap.textColours());
      const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      for (const c of t.text) expect(ratio(rgb(c), rgb(t.bg)), `map text ${c} on ${t.bg}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('the theme picker shows the theme that is on, defaults to Broman, and the choice survives a reload before first paint', async ({ page }) => {
  await page.goto('/cv.html');
  const pick = page.locator('#theme');
  await expect(pick).toHaveValue('broman');
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'broman');
  expect(await pick.locator('option').count()).toBe(14);
  await pick.selectOption('catppuccin-latte');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'calm'); // a light theme sets light
  await page.goto('/broman-os/blog/harness-fundamentals.html', { waitUntil: 'commit' });
  await page.waitForFunction(() => !!document.documentElement.dataset.palette);
  expect(await page.evaluate(() => document.documentElement.dataset.palette)).toBe('catppuccin-latte'); // a post, no flash
  await expect(page.locator('header.tb select.theme')).toHaveValue('catppuccin-latte');
  await page.locator('#theme-toggle').click(); // the post's own Dark mode button moves the theme to a dark one
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'hud');
  await expect(page.locator('header.tb select.theme')).toHaveValue('broman');
});

test('with no saved choice a light browser still gets Broman, on a page and on a post', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const concept = ['hindsight-memory', 'ontology-hand-index', 'assessment-radar', 'human-psychology-clean-asks'].map((s) => `broman-os/blog/${s}.html`);
  for (const file of ['cv.html', 'broman-os/blog/harness-fundamentals.html', ...concept]) {
    await page.goto(`/${file}`);
    await expect(page.locator('html'), file).toHaveAttribute('data-palette', 'broman');
    await expect(page.locator('header.tb select.theme'), file).toHaveValue('broman');
    if (file.startsWith('broman-os/blog/')) await expect(page.locator('#theme-toggle'), file).toHaveText('Light mode');
  }
});

// ---- early access: the waitlist replaces the public download; no price words on the broman-os pages ----
test('Meta-Factory page: no pending sign-up form until a working one exists', async ({ page }) => {
  await page.goto('/broman-os/meta-factory.html');
  await expect(page.locator('section.wl, form.wl-form')).toHaveCount(0);
});

const placeholderConfig = "window.BROMAN_WAITLIST = { endpoint: 'https://online-clients.PLACEHOLDER-SUBDOMAIN.workers.dev/' };";

// The new front page is not listed: one of its jobs starts "Copy your Downloads folder", and it offers no file.
for (const url of [`/${oldHome}`, '/broman-os/try/index.html']) {
  if (url.includes('/try/')) test(`${url}: waitlist block shows the live form by default, and falls back to a plain email-us line when the config is a placeholder`, async ({ page }) => {
    await page.goto(`${url}#join`);
    const block = page.locator('section.wl');
    await expect(block.locator('h2')).toHaveText('Join the beta');
    await expect(block.locator('form.wl-form')).toBeVisible();
    await expect(block).not.toContainText('Google');

    await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: placeholderConfig }));
    await page.reload();
    await expect(block.locator('form.wl-form')).toBeHidden();
    await expect(block.locator('a[href="mailto:bromanlabs@gmail.com"]').first()).toHaveText('bromanlabs@gmail.com');
    await expect(block.locator('a[href="../guide/index.html"]')).toHaveText('tester guide');
  });

  test(`${url}: no visible download link`, async ({ page }) => {
    await page.goto(url);
    await expect(page.locator('a[href$=".zip"], a[href$=".sha256"], a[download]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/download/i);
  });
}

// A filled-in config for the sign-up tests: the Worker URL is a fake host that each test intercepts.
const WORKER_URL = 'https://online-clients.test/';
const workerConfig = `window.BROMAN_WAITLIST = { endpoint: '${WORKER_URL}' };`;
const CORS = { 'access-control-allow-origin': '*' };
const routeWorker = async (page, posts) => {
  await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: workerConfig }));
  await page.route(WORKER_URL, (r) => { posts.push(r.request()); r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '{"ok":true}' }); });
};

test('waitlist form: with the Worker URL set, it posts the email, answer, screen, language, time zone, referrer and page URL', async ({ page }) => {
  const posts = [];
  await routeWorker(page, posts);
  await page.goto('/broman-os/try/index.html?utm_source=x#join');
  const form = page.locator('form.wl-form');
  await expect(form.locator('button.wl-btn')).toHaveText('Join the beta');
  await form.locator('input[type=email]').fill('someone@example.com');
  await form.locator('input[name=use]').fill('my AI crew');
  await form.locator('button.wl-btn').click();
  await expect(form.locator('.wl-done')).toContainText('Your email is saved. Thank you.');
  await expect(form.locator('.wl-fields')).toBeHidden();
  expect(posts).toHaveLength(1);
  expect(posts[0].method()).toBe('POST');
  const body = JSON.parse(posts[0].postData());
  const { width, height } = await page.evaluate(() => ({ width: screen.width, height: screen.height }));
  expect(body).toEqual({
    email: 'someone@example.com',
    use_for: 'my AI crew',
    screen_size: `${width}x${height}`,
    language: expect.stringMatching(/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/),
    time_zone: expect.stringMatching(/^[A-Za-z_]+(\/[A-Za-z_+\-0-9]+)*$/),
    referrer: '',
    page_url: `${origin}/broman-os/try/index.html?utm_source=x#join`,
  });
});

test('waitlist form: when the Worker cannot be reached it shows an error with the email fallback and lets the visitor try again', async ({ page }) => {
  await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: workerConfig }));
  await page.route(WORKER_URL, (r) => r.abort());
  for (const url of ['/broman-os/try/index.html', `/${oldHome}#join`]) {
    await page.goto(url);
    await page.locator('form.wl-form input[type=email]').fill('someone@example.com');
    await page.locator('form.wl-form button.wl-btn').click();
    await expect(page.locator('form.wl-form .wl-err')).toBeVisible();
    await expect(page.locator('form.wl-form .wl-err a[href="mailto:bromanlabs@gmail.com"]')).toHaveText('bromanlabs@gmail.com');
    await expect(page.locator('form.wl-form button.wl-btn')).toBeEnabled();
    await expect(page.locator('form.wl-form .wl-done')).toBeHidden();
  }
});

test('try page: live receiver configured, fast two-line intro with form in view on 390 px, and 1200x630 orange-cube Open Graph preview', async ({ page }) => {
  const cfgText = readFileSync(join(root, 'broman-os/waitlist.config.js'), 'utf8');
  expect(cfgText).toContain('https://online-clients.rainaash.workers.dev/');
  const tomlText = readFileSync(join(root, 'worker/wrangler.toml'), 'utf8');
  expect(tomlText).toContain('18294809-9213-4e7b-9a1c-337fe08b0a93');

  const ogPng = readFileSync(join(root, 'broman-os/try/og-try.png'));
  expect(ogPng.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'valid PNG').toBe(true);
  expect(ogPng.readUInt32BE(16), 'PNG width').toBe(1200);
  expect(ogPng.readUInt32BE(20), 'PNG height').toBe(630);
  expect(ogPng.length, 'under 300 KB for WhatsApp preview').toBeLessThan(300 * 1024);

  await page.goto('/broman-os/try/index.html');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Join the Broman OS beta');
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', /crew of AI helpers on your own computer/i);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://codeami.github.io/broman-os/try/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://codeami.github.io/broman-os/try/og-try.png');
  await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
  await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

  const lines = await page.locator('.try-head .p-sub').evaluate((el) => {
    const cs = getComputedStyle(el);
    return Math.round(el.getBoundingClientRect().height / parseFloat(cs.lineHeight));
  });
  expect(lines, 'two-line description of Broman').toBe(2);

  const btnBox = await page.locator('form.wl-form button.wl-btn').boundingBox();
  expect(btnBox.y + btnBox.height, 'form submit button visible without scrolling far').toBeLessThanOrEqual(page.viewportSize().height);
});

test('launch page waitlist: after a sign-up the fields go away and only the thank-you shows', async ({ page }) => {
  await routeWorker(page, []);
  await page.goto(`/${oldHome}#join`);
  const form = page.locator('form.wl-form');
  await form.locator('input[type=email]').fill('someone@example.com');
  await form.locator('button.wl-btn').click();
  await expect(form.locator('.wl-done')).toBeVisible();
  await expect(form.locator('.wl-fields')).toBeHidden();
  await expect(form.locator('button.wl-btn')).toBeHidden();
});

// ---- Broman Labs product pages ----
test('product pages: one bar (Features, Why Broman OS, Join the beta) and one footer that reach every product page, with the face icon', async ({ page }) => {
  expect(productPageList.every((f) => pages.includes(f)), 'every product page exists').toBe(true);
  for (const file of productPageList) {
    await page.goto(`/${file}`);
    const bar = page.locator('header.lb');
    await expect(bar, file).toHaveCount(1);
    await expect(bar.locator('nav > a'), file).toHaveText(['Features', 'Why Broman OS', 'Join the beta']);
    await expect(bar.locator('.p-brand'), file).toContainText('Broman OS');
    await expect(bar.locator('.p-brand img'), file).toHaveAttribute('src', /kit\/face\.svg$/);
    await expect(page.locator('link[rel="icon"]'), file).toHaveAttribute('href', /kit\/face\.svg$/);
    const foot = page.locator('footer.lb-foot a');
    await expect(foot, file).toHaveText(['Features', 'Why Broman OS', 'Join the beta', 'Polychora Labs']);
    const paths = await foot.evaluateAll((as) => as.map((a) => (new URL(a.href).origin === location.origin ? new URL(a.href).pathname : a.href)));
    expect(paths, file).toEqual(['/broman-os/features/index.html', '/broman-os/why/index.html', '/broman-os/try/index.html', 'https://polychora-labs.pages.dev/']);
    expect(await bar.evaluate((b) => b.scrollWidth <= b.clientWidth + 1), `${file}: bar fits the width`).toBe(true);
  }
});

test('Features: the five ways of working, each stated as an outcome', async ({ page }) => {
  await page.goto('/broman-os/features/index.html');
  await expect(page.locator('h1')).toContainText('Put an AI crew to work');
  await expect(page.locator('#ways ~ ul h3, #ways + ul h3')).toHaveText([
    'No Broman cloud copy', 'Any AI providers', 'A council of models', 'You choose what waits for your yes', 'Checked at the Careful setting',
  ]);
});

test('Broman pages: careful Crew actions and Careful-review wording, no absolute claims, and footer links to Polychora Labs', async ({ page }) => {
  const carefulPages = [
    'broman-os/index.html',
    ...productPageList,
    'broman-os/guide/index.html',
    'broman-os/privacy/index.html',
    'broman-os/join/index.html',
    'broman-os/meta-factory.html',
    'broman-os/services/index.html',
  ];
  const absoluteClaims = /nothing (ever )?(leaves your computer|happens) without your yes|your secrets are never shared|always asks|safe by default|waits for your yes before anything goes out|starts on Full access|so change it first|Full access\. We ask you to choose Ask first/i;
  for (const file of carefulPages) {
    const html = readFileSync(join(root, file), 'utf8');
    expect(html.match(absoluteClaims)?.[0] ?? null, `${file}: no absolute or stale Full-access-default claim`).toBeNull();
    expect((html.match(/new installs start on Ask first/gi) || []).length, `${file}: states default at most once`).toBeLessThanOrEqual(1);
    await page.goto(`/${file}`);
    await expect(page.locator('footer a[href="https://polychora-labs.pages.dev"]'), `${file}: footer links to Polychora Labs`).toHaveCount(1);
  }
  await page.goto(`/${oldHome}`);
  await expect(page.locator('#crew')).toContainText('New installs start on Ask first');
  await expect(page.locator('#crew')).toContainText('spending limit');
  await expect(page.locator('#crew')).toContainText('Careful');
  await page.goto('/broman-os/features/index.html');
  const ways = page.locator('section[aria-labelledby="ways"]');
  await expect(ways).toContainText('New installs start on Ask first');
  await expect(ways).toContainText('spending limit');
  await expect(ways).toContainText('another provider when you have one');
  await page.goto('/broman-os/guide/index.html');
  await expect(page.locator('.gd-main')).toContainText('New installs start on Ask first');
  await expect(page.locator('table.gd-table').first()).toContainText(/Crew actions[\s\S]*Ask first/);
});

test('Why Broman OS: one comparison table and one short page for each tool, each page names its sources and links back', async ({ page }) => {
  await page.goto('/broman-os/why/index.html');
  const rows = page.locator('table.p-table tbody th a');
  await expect(rows).toHaveText(['OpenClaw', 'Hermes Agent', 'Open WebUI', 'Rakazo', 'DeepSeek Harness', 'Broman OS']);
  for (const slug of ['openclaw', 'hermes-agent', 'open-webui', 'rakazo', 'deepseek-harness']) {
    await expect(page.locator(`a[href="${slug}/index.html"]`).first()).toBeVisible();
    await page.goto(`/broman-os/why/${slug}/index.html`);
    await expect(page.locator('.lb-src'), slug).toContainText('Sources:');
    await expect(page.locator('.lb-src'), slug).toContainText('2026-11-26');
    await expect(page.locator('.lb-back a'), slug).toHaveAttribute('href', '../index.html');
    await page.goto('/broman-os/why/index.html');
  }
});

test('waitlist: a successful save shows the thank-you, resets the button from Saving, and never requests a trial zip or link', async ({ page }) => {
  expect(share.find((r) => r.path === 'broman-os/try/index.html')?.level).toBe('public');
  const requests = [];
  const badResponses = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('response', (r) => r.status() >= 400 && badResponses.push(`${r.status()}: ${r.url()}`));
  await routeWorker(page, []);
  await page.goto('/broman-os/try/index.html');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await page.locator('input[type="email"]').fill('someone@example.com');
  await page.locator('button.wl-btn').click();
  const done = page.locator('.wl-done');
  await expect(done).toHaveText('Your email is saved. Thank you. We will write to you when your access is ready.');
  await expect(done.locator('a')).toHaveCount(0);
  await expect(page.locator('form.wl-form .wl-fields')).toBeHidden();
  await expect(page.locator('form.wl-form button.wl-btn')).toHaveText('Join the beta');
  expect(requests.filter((u) => /\.zip|\.sha256/i.test(u)), 'no trial zip or checksum requested').toEqual([]);
  expect(badResponses, 'no 404 or failed response after save').toEqual([]);
});

test('broman-os pages: no price, plan or free/pro wording', () => {
  const files = pages.filter((f) => f.startsWith('broman-os/') && !/^broman-os\/(blog|course|tour|guide)\//.test(f) && f !== 'broman-os/arena.html');
  expect(files).toContain('broman-os/try/index.html');
  const bad = /\$\s?\d|\bpric(e|es|ing)\b|\bfree\b|\bpro\b|\bpremium\b|\bsubscription\b|\bper month\b|\bcountdown\b|\bonly \d+ (spots|places|seats)\b/i;
  for (const f of files) {
    // Locked planned jobs ("Watch prices for my holiday"), the supplier-quote job description, and the made-up bike-shop campaign example ("$25") are not our pricing.
    let raw = readFileSync(join(root, f), 'utf8').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<details class="later"[^>]*>[\s\S]*?<\/details>/g, '');
    if (f === 'broman-os/index.html') raw = raw.replace(/<section class="camp"[\s\S]*?<\/section>|Puts price, terms and small print side by side\./g, '');
    const text = raw.replace(/<[^>]+>/g, ' ');
    expect(text.match(bad)?.[0] ?? null, `${f} price wording`).toBeNull();
  }
});

test('a malformed #hash on the map page does not break the page or the map', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/broman-os/meta-factory.html#%E0%A4%A');
  await expect(page.locator('.pov-line')).toHaveCount(1);
  await expect(page.locator('svg').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('flows: surviving flows carry data-flow tags in the page and removed demos are absent', async ({ page }) => {
  for (const gone of [
    'broman-os/tour/tour.json',
    'broman-os/course/index.html',
    'broman-os/course/course.json',
    'ai-life-os/course/index.html',
    'broman-os/app/index.html',
    'broman-os/app/install.html',
    'broman-os/try/broman-os-trial-0.1.0.zip',
    'broman-os/try/broman-os-trial-0.1.0.zip.sha256',
  ]) {
    expect(existsSync(join(root, gone)), `${gone} removed`).toBe(false);
  }

  for (const [url, sel, flow, kind] of [
    ['/index.html', 'figure.clip', 'site/pipeline-chart-demo', 'chart-demo'],
    ['/broman-os/pipeline/index.html', '#app', 'site/pipeline-chart-demo', 'chart-demo'],
    ['/broman-os/try/index.html', '#join', 'site/try-waitlist', 'waitlist'],
  ]) {
    await page.goto(url);
    await expect(page.locator(sel)).toHaveAttribute('data-flow', flow);
    await expect(page.locator(sel)).toHaveAttribute('data-flow-kind', kind);
  }

  // Runtime check on F05 brain-map-tour: Help section tagged, stale strings fixed
  await page.goto('/broman-os/meta-factory.html');
  await expect(page.locator('#askBar')).toHaveAttribute('data-flow', 'site/brain-map-tour');
  await expect(page.locator('#askBar')).toHaveAttribute('data-flow-kind', 'guided-tour');
  await page.locator('#tbDrop').click();
  const helpSec = page.locator('#tbSheet .tb-sec[data-flow="site/brain-map-tour"]');
  await expect(helpSec).toHaveAttribute('data-flow-kind', 'guided-tour');
  await helpSec.getByRole('button', { name: 'Explain this screen' }).click();
  const cap = page.locator('#tourCap');
  await expect(cap).toHaveAttribute('data-flow', 'site/brain-map-tour');
  await expect(cap).toHaveAttribute('data-flow-kind', 'guided-tour');
  await expect(cap).toContainText('the harness parts');
  await expect(cap).not.toContainText("FirstMate's parts");
  while (await cap.getByRole('button', { name: 'Next' }).count()) {
    await cap.getByRole('button', { name: 'Next' }).click();
  }
  await expect(cap).toContainText('Help menu');
  await expect(cap).not.toContainText('This ask bar');
  await cap.getByRole('button', { name: 'Done' }).click();
});

test('broman-os launch v7: campaign styles work by mouse and keyboard, scan nudge works, all 22 jobs can be ticked and saved as short ids with TEST: off live hosts', async ({ page }) => {
  const sent = [];
  let up = false;
  await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: workerConfig }));
  await page.route(`${WORKER_URL}**`, (r) => {
    if (!up) return r.abort();
    sent.push(JSON.parse(r.request().postData()));
    return r.fulfill({ status: 200, body: '{"ok":true}', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto('/broman-os/index.html');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await expect(page.locator('#campaign h2')).toHaveText('Give it one idea. Get every message.');
  await expect(page.locator('#msgs article')).toHaveCount(7);
  await expect(page.locator('[data-style]')).toHaveText(['Facts first', 'Story', 'Short and bold', 'Helpful']);
  await expect(page.locator('.m-email p:visible')).toContainText('Subject: Before winter');

  // Keyboard navigation across style buttons (ArrowRight, ArrowLeft, Tab + Space)
  const firstStyle = page.locator('[data-style="facts"]');
  await firstStyle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-style="story"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.m-email p:visible')).toContainText('Subject: The click on the hill');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(page.locator('[data-style="short"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.m-email p:visible')).toContainText('Subject: Winter check');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-style="story"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-style="help"]').click();
  await expect(page.locator('.m-email p:visible')).toContainText('Subject: One thing to try today');

  // "Put this on my list" ticks campaign; picking without scan shows the scan nudge, and "Add the scan" prepends scan
  await expect(page.locator('#go')).toBeDisabled();
  await page.locator('#want').click();
  await expect(page.locator('[data-id="campaign"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-id="sheet"]').click();
  await page.locator('#go').click();
  await expect(page.locator('#nudge')).toBeVisible();
  await page.locator('#add').click();
  await expect(page.locator('#nudge')).toBeHidden();
  await expect(page.locator('#list li').first()).toHaveText('Scan my organisation');

  // Tick all remaining jobs across Work and Life (22 in all; no limit of three)
  await expect(page.locator('[data-id]')).toHaveCount(22);
  for (const id of ['posts', 'reel', 'change', 'report', 'forecast', 'quotes', 'notes', 'contract']) {
    await page.locator(`[data-id="${id}"]`).click();
  }
  await page.locator('[data-tab="life"]').click();
  for (const id of ['scan-life', 'papers', 'bills', 'files', 'photos', 'safe', 'week', 'dinner', 'trip', 'learn', 'call']) {
    await page.locator(`[data-id="${id}"]`).click();
  }
  await expect(page.locator('#go')).toHaveText('Show my list (22 jobs)');
  await expect(page.locator('.mine:visible')).toHaveCount(22);
  await expect(page.locator('#list li')).toHaveCount(22);
  await expect(page.locator('body')).not.toContainText(/picked this|most people|your three jobs/i);
  await expect(page.locator('#join')).toContainText('the jobs you picked');

  await page.locator('#mail').fill('wrong@example');
  await page.getByRole('button', { name: 'Join the waiting list' }).click();
  await expect(page.locator('#mail:invalid')).toHaveCount(1);
  await page.locator('#mail').fill('TEST-stranger@example.com');
  await page.getByRole('button', { name: 'Join the waiting list' }).click();
  await expect(page.locator('#err')).toBeVisible();
  up = true;
  await page.getByRole('button', { name: 'Join the waiting list' }).click();
  await expect(page.locator('#said')).toContainText('You are on the list with: Scan my organisation;');
  await expect(page.locator('#said')).toContainText('Keep in touch with people I miss.');
  const expectedIds = 'scan, scan-life, campaign, sheet, posts, reel, change, report, forecast, quotes, notes, contract, papers, bills, files, photos, safe, week, dinner, trip, learn, call';
  expect(expectedIds.length).toBe(165);
  expect(sent.map((b) => [b.email, b.use_for])).toEqual([['TEST-stranger@example.com', `TEST: ${expectedIds}`]]);
});

test('launch page: placeholder waitlist config falls back to the Email us line with "the jobs you picked"', async ({ page }) => {
  await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: placeholderConfig }));
  await page.goto('/broman-os/index.html');
  await page.locator('#for').click();
  await expect(page.locator('#join form')).toBeHidden();
  await expect(page.locator('#said')).toHaveText('Email us at bromanlabs@gmail.com with the jobs you picked to join.');
});

test('launch page: on the public address a sign-up is saved as real short ids without TEST:, with a privacy link by the email field and a link preview', async ({ page }) => {
  const sent = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(WORKER_URL)) {
      sent.push(JSON.parse(route.request().postData()));
      return route.fulfill({ status: 200, body: '{"ok":true}', headers: CORS });
    }
    if (url.pathname.endsWith('/waitlist.config.js')) return route.fulfill({ contentType: 'text/javascript', body: workerConfig });
    if (url.hostname !== 'codeami.github.io') return route.fulfill({ status: 200, body: '' });
    return route.fulfill({ response: await route.fetch({ url: origin + url.pathname.replace(/\/$/, '/index.html') }) });
  });
  await page.goto('https://codeami.github.io/broman-os/');
  for (const id of ['scan', 'campaign', 'sheet']) await page.locator(`[data-id="${id}"]`).click();
  await page.locator('#go').click();
  await expect(page.locator('#join a[href="privacy/index.html"]')).toBeVisible();
  await page.locator('#mail').fill('TEST-stranger@example.com');
  await page.getByRole('button', { name: 'Join the waiting list' }).click();
  await expect(page.locator('#said')).toContainText('You are on the list with: Scan my organisation; Write a whole campaign from one idea; Clean up a messy spreadsheet.');
  expect(sent.map((b) => b.use_for)).toEqual(['scan, campaign, sheet']);

  const meta = (p) => page.locator(`meta[property="${p}"]`).getAttribute('content');
  expect(await meta('og:url')).toBe('https://codeami.github.io/broman-os/');
  expect(await meta('og:image')).toBe('https://codeami.github.io/broman-os/launch/og.png');
  const png = readFileSync(join(root, 'broman-os/launch/og.png'));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(png.length).toBeLessThan(300 * 1024);
});

test('broman-os/pick/: the old draft address leads to the front page; the 25 and 30 December launch pages stay openable and unindexed', async ({ page }) => {
  await page.goto('/broman-os/pick/index.html');
  await page.waitForURL(/\/broman-os\/index\.html$/);
  await page.goto(`/${oldHome}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('#hero-h')).toBeVisible();
  await page.goto(`/${prevPickHome}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('#pick-h')).toHaveText('Which three jobs would you hand over first?');
  for (const e of [share.find((r) => r.path === oldHome), share.find((r) => r.path === prevPickHome), share.find((r) => r.path === 'broman-os/pick/index.html')]) {
    expect(e?.level).toBe('link-only');
  }
});

test('broman-os launch v7: the planned jobs are shut away with a line each, follow Work and Life, and cannot be picked', async ({ page }) => {
  await page.goto('/broman-os/index.html');
  const workLater = page.locator('details.later[data-later="work"]');
  const lifeLater = page.locator('details.later[data-later="life"]');
  await expect(workLater.locator('li').first()).toBeHidden();
  await expect(lifeLater).toBeHidden();
  await workLater.locator('summary').click();
  await expect(workLater.locator('li')).toHaveCount(8);
  await expect(workLater.locator('li small')).toHaveCount(8);
  await expect(workLater.locator('li').first()).toBeVisible();
  await expect(workLater.locator('ul').locator('button, a, input, [data-id], [tabindex]')).toHaveCount(0);
  await workLater.locator('li').first().click();
  await expect(page.locator('[data-id][aria-pressed="true"]')).toHaveCount(0);
  await page.locator('[data-tab="life"]').click();
  await expect(workLater).toBeHidden();
  await expect(lifeLater).toBeVisible();
  await expect(lifeLater.locator('li').first()).toBeHidden();
  await lifeLater.locator('summary').click();
  await expect(lifeLater.locator('li')).toHaveCount(8);
  await expect(lifeLater.locator('li small')).toHaveCount(8);
  await expect(lifeLater.locator('li').first()).toBeVisible();
});

test('broman-os launch v7: the opening stars drift, hold still under reduced motion (including after resize), and Choose your jobs leads to the choices', async ({ page }) => {
  const frames = async () => {
    await page.goto('/broman-os/index.html');
    await page.waitForTimeout(800);
    const one = await page.locator('#stars').evaluate((c) => c.toDataURL());
    await page.waitForTimeout(800);
    return [one, await page.locator('#stars').evaluate((c) => c.toDataURL())];
  };
  await page.emulateMedia({ reducedMotion: 'no-preference' }); // the suite's default is reduce
  const moving = await frames();
  expect(moving[1]).not.toBe(moving[0]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = await frames();
  expect(still[1]).toBe(still[0]);
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 844, height: 390 });
  const drawn = await page.locator('#stars').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });
  expect(drawn).toBeGreaterThan(0);
  await page.setViewportSize(vp);
  await expect(page.locator('.cta-row .btn')).toHaveText(['Join the waiting list', 'Choose your jobs']);
  await expect(page.locator('.nav-links .btn')).toHaveText(['Join the waiting list', 'Choose your jobs']);
  await page.locator('.cta-row').getByRole('link', { name: 'Join the waiting list' }).click();
  await expect(page.locator('#mail')).toBeInViewport();
  await page.locator('.nav-links').getByRole('link', { name: 'Choose your jobs' }).click();
  await expect(page.locator('[data-id="scan"]')).toBeInViewport();
});

test('broman-os launch v8: sign-up is visible at once, works with no job ticked, reads valid ?from= inside 300 chars, ignores bad ?from=, sets no cookie or storage, and discloses the link name', async ({ page }) => {
  const sent = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(WORKER_URL)) {
      sent.push(JSON.parse(route.request().postData()));
      return route.fulfill({ status: 200, body: '{"ok":true}', headers: CORS });
    }
    if (url.pathname.endsWith('/waitlist.config.js')) return route.fulfill({ contentType: 'text/javascript', body: workerConfig });
    if (url.hostname === 'codeami.github.io') {
      return route.fulfill({ response: await route.fetch({ url: origin + url.pathname.replace(/\/$/, '/index.html') }) });
    }
    if (!url.href.startsWith(origin)) return route.fulfill({ status: 200, body: '' });
    return route.continue();
  });

  // 1. Visible at once with 0 jobs ticked on staging/local host, no ?from=; new lead, At work / At home rows, share text, and first-screen phone fit
  const expectedShare = 'A small crew of AI workers on your own computer. Campaigns, spreadsheets, quotes and contracts at work. Bills, trips, photos and forms at home.';
  await page.goto('/broman-os/index.html');
  await expect(page.locator('.hero .lead')).toHaveText('Broman gives you a small crew of AI workers on your own computer. They do the repeated work. You check it and make the choices.');
  await expect(page.locator('.hero .for-what p')).toHaveText([
    'At work: write a campaign from one idea, clean up a messy spreadsheet, compare supplier quotes, check a contract before you sign.',
    'At home: find savings in your bills, plan a trip, pick the best photos, stay on top of letters and forms.',
  ]);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', expectedShare);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', expectedShare);
  await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute('content', expectedShare);
  if (test.info().project.name === 'mobile-390') {
    for (const btn of await page.locator('.cta-row .btn').all()) {
      const box = await btn.boundingBox();
      expect(box.y + box.height, 'buttons stay on the first 390x844 phone screen').toBeLessThanOrEqual(844);
    }
  }
  await expect(page.locator('#yours')).toBeHidden();
  await expect(page.locator('#join')).toBeVisible();
  await expect(page.locator('#your-list')).toBeHidden();
  await expect(page.locator('#list')).toBeHidden();
  await expect(page.locator('#empty')).toHaveText('Your list is empty. You can still join, and choose jobs later.');
  await expect(page.locator('#join')).toContainText('and the name in the link you were sent, such as the group it was shared in');
  await page.locator('#mail').fill('test-empty@example.com');
  await page.locator('#join form button').click();
  await expect(page.locator('#said')).toHaveText('You are on the list. We write to you when it is your turn.');
  await expect(page.locator('#empty')).toBeHidden();
  expect(sent.at(-1).use_for).toBe('TEST');

  // 2. 0 jobs ticked with valid ?from= (30 chars max of a-z, 0-9, -); footer "Join the beta" jumps to #join and preserves ?from=
  const maxFrom = 'whatsapp-founders-2026-group-1';
  expect(maxFrom.length).toBe(30);
  await page.goto(`/broman-os/index.html?from=${maxFrom}`);
  await expect(page.locator('footer .foot-links').getByRole('link', { name: 'Join the beta' })).toHaveAttribute('href', '#join');
  await page.locator('footer .foot-links').getByRole('link', { name: 'Join the beta' }).click();
  await expect(page).toHaveURL(new RegExp(`\\?from=${maxFrom}#join$`));
  await page.locator('#mail').fill('test-empty-from@example.com');
  await page.locator('#join form button').click();
  await expect(page.locator('#said')).toHaveText('You are on the list. We write to you when it is your turn.');
  expect(sent.at(-1).use_for).toBe(`TEST | from: ${maxFrom}`);
  expect(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length])).toEqual(['', 0, 0]);

  // 3. Two jobs ticked with valid ?from= on live host (no TEST prefix)
  await page.goto('https://codeami.github.io/broman-os/?from=hn-dec-31');
  await page.locator('[data-id="scan"]').click();
  await page.locator('[data-id="campaign"]').click();
  await expect(page.locator('#empty')).toBeHidden();
  await expect(page.locator('#your-list')).toBeVisible();
  await expect(page.locator('#list li')).toHaveText(['Scan my organisation', 'Write a whole campaign from one idea']);
  await page.locator('#mail').fill('test-live-from@example.com');
  await page.locator('#join form button').click();
  await expect(page.locator('#said')).toContainText('You are on the list with: Scan my organisation; Write a whole campaign from one idea.');
  expect(sent.at(-1).use_for).toBe('scan, campaign | from: hn-dec-31');

  // 4. Bad ?from= values (uppercase, underscore, >30 chars, symbols) are ignored
  for (const bad of ['UpperCase', 'bad_underscore', 'bad space', 'a!b', '1234567890123456789012345678901']) {
    await page.goto(`/broman-os/index.html?from=${encodeURIComponent(bad)}`);
    await page.locator('[data-id="scan"]').click();
    await page.locator('#mail').fill('test-bad@example.com');
    await page.locator('#join form button').click();
    await expect(page.locator('#said')).toContainText('You are on the list with: Scan my organisation.');
    expect(sent.at(-1).use_for, bad).toBe('TEST: scan');
  }

  // 5. Waiting-list page (broman-os/try/) also reads ?from=, trims inside 300 chars, ignores bad ?from=, and discloses it
  await page.goto(`/broman-os/try/index.html?from=${maxFrom}`);
  await expect(page.locator('#join')).toContainText('and the name in the link you were sent, such as the group it was shared in');
  await page.locator('form.wl-form input[type=email]').fill('try-from@example.com');
  await page.locator('form.wl-form input[name=use]').evaluate((el) => { el.removeAttribute('maxlength'); });
  await page.locator('form.wl-form input[name=use]').fill('x'.repeat(290));
  await page.locator('form.wl-form button.wl-btn').click();
  await expect(page.locator('form.wl-form .wl-done')).toBeVisible();
  expect(sent.at(-1).use_for.length).toBe(300);
  expect(sent.at(-1).use_for.endsWith(` | from: ${maxFrom}`)).toBe(true);

  await page.goto('/broman-os/try/index.html?from=BAD_FROM');
  await page.locator('form.wl-form input[type=email]').fill('try-bad@example.com');
  await page.locator('form.wl-form input[name=use]').fill('reports');
  await page.locator('form.wl-form button.wl-btn').click();
  await expect(page.locator('form.wl-form .wl-done')).toBeVisible();
  expect(sent.at(-1).use_for).toBe('reports');
});

test('broman-os/start: unlisted noindex pilot setup (no-remote default), collapsed optional remote help, local-only agree flow, and setup.sh dry-run test', async ({ page }) => {
  const entry = share.find((r) => r.path === 'broman-os/start/index.html');
  expect(entry?.level, 'link-only in share.json').toBe('link-only');

  // Not linked from any other HTML page in the repo
  const linking = [];
  for (const file of pages) {
    if (file === 'broman-os/start/index.html') continue;
    const content = readFileSync(join(root, file), 'utf8');
    if (/href=["'][^"']*broman-os\/start|href=["'][^"']*\/start\/(?:index\.html)?["']/i.test(content)) {
      linking.push(file);
    }
  }
  expect(linking, 'not linked from any other page').toEqual([]);

  const outbound = [];
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (!u.startsWith(origin)) outbound.push(u);
    return u.startsWith(origin) ? route.continue() : route.fulfill({ status: 200, body: '' });
  });

  await page.goto('/broman-os/start/index.html', { waitUntil: 'load' });
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');

  function assertPageSafety(text, scope) {
    expect(text, `${scope}: no root-shell command`).not.toMatch(/sudo\s+(-i|-s|su|bash|sh)\b/);
    expect(text, `${scope}: no Rs or $ amounts`).not.toMatch(/\bRs\.?\s?\d|₹|\$\s?\d/);
    expect(text, `${scope}: no client-specific wording`).not.toMatch(/protein/i);
    expect(text, `${scope}: no inaccurate "never uploads" claim`).not.toMatch(/never\s+(edits,\s*moves,\s*or\s*)?uploads/i);
    expect(text, `${scope}: no inaccurate "sends nothing off your Mac" claim`).not.toMatch(/sends nothing off your Mac/i);
    expect(text, `${scope}: no misleading "Tailscale SSH rule" phrasing`).not.toMatch(/Tailscale SSH rule/i);
    expect(text, `${scope}: no hard-deny/block promises`).not.toMatch(/hard-?(deny|block)/i);
  }

  assertPageSafety(await page.locator('body').innerText(), 'default collapsed view');
  const privacyText = await page.locator('#doc-privacy').innerText();
  expect(privacyText, 'privacy note makes no read-only SSH promise').not.toMatch(/read-only/i);

  // Top plain-language promises match the no-remote default
  await expect(page.locator('.p-head')).toContainText('We have no access to your Mac');
  await expect(page.locator('.p-head')).toContainText('No Tailscale needed');
  await expect(page.locator('#promises')).toContainText('We have no access to your Mac');
  await expect(page.locator('#promises')).toContainText('No Tailscale needed');
  await expect(page.locator('#promises')).toContainText('Updates only when you click Install');
  await expect(page.locator('#promises')).toContainText('share your own screen and type');

  // Versioned script, SHA256SUMS, and CHANGELOG.md match the published file and page display
  const startDir = join(root, 'broman-os/start');
  const pinnedScript = readFileSync(join(startDir, 'setup-v1.sh'));
  const actualSha = createHash('sha256').update(pinnedScript).digest('hex');
  const shaSums = readFileSync(join(startDir, 'SHA256SUMS'), 'utf8').trim();
  expect(shaSums, 'SHA256SUMS matches setup-v1.sh').toBe(`${actualSha}  setup-v1.sh`);
  expect(existsSync(join(startDir, 'CHANGELOG.md')), 'CHANGELOG.md exists').toBe(true);
  await expect(page.locator('#scriptSha256Top')).toHaveText(actualSha);
  await expect(page.locator('#scriptSha256')).toHaveText(actualSha);
  await expect(page.locator('a[href="setup-v1.sh"]')).toHaveCount(2);
  await expect(page.locator('a[href="SHA256SUMS"]')).toHaveCount(2);
  await expect(page.locator('a[href="CHANGELOG.md"]')).toHaveCount(2);

  // First, default install section: "No remote access (recommended)"
  const noRemote = page.locator('#no-remote');
  await expect(noRemote).toBeVisible();
  await expect(page.locator('#h-no-remote')).toContainText('No remote access (recommended)');
  // (1) Verify, read & run setup-v1.sh --claude-only (download -> shasum -a 256 -c -> read -> run)
  await expect(noRemote).toContainText('No Tailscale, no remote access, and no keys');
  await expect(noRemote).toContainText("sends the contents of any file it reads to Anthropic's servers");
  await expect(noRemote).toContainText("customers' personal data");
  await expect(noRemote).toContainText('instruction file, not a technical lock');
  await expect(noRemote).toContainText('--permission-mode plan');
  await expect(page.locator('#claudeOnlySafeCmd')).toContainText('shasum -a 256 -c SHA256SUMS');
  await expect(page.locator('#claudeOnlySafeCmd')).toContainText('less setup-v1.sh');
  await expect(page.locator('#claudeOnlySafeCmd')).toContainText('bash setup-v1.sh --claude-only');
  await expect(page.locator('#claudeOnlyCmd')).toHaveText('curl -fsSL https://codeami.github.io/broman-os/start/setup-v1.sh | bash -s -- --claude-only');
  const claudeSafeBox = await page.locator('#claudeOnlySafeCmd').boundingBox();
  const claudeConvBox = await page.locator('#claudeOnlyCmd').boundingBox();
  expect(claudeSafeBox.y, 'safe Claude-only steps appear above convenience curl').toBeLessThan(claudeConvBox.y);
  await expect(noRemote).toContainText('drive.google.com');
  await expect(noRemote).toContainText('.gsheet');
  await expect(noRemote).toContainText('~/BromanReview');
  await expect(noRemote).toContainText('REVIEW.md');
  await expect(noRemote).toContainText('What to send Ashish');

  // (2) Install the Broman package (unzip, checksum, sh setup.sh, no admin rights, no network, local URL)
  await expect(page.locator('#packageInstallCmd')).toContainText('shasum -a 256 -c');
  await expect(page.locator('#packageInstallCmd')).toContainText('unzip');
  await expect(page.locator('#packageInstallCmd')).toContainText('shasum -a 256 -c CHECKSUMS.sha256');
  await expect(page.locator('#packageInstallCmd')).toContainText('sh setup.sh');
  await expect(noRemote).toContainText('No admin rights');
  await expect(noRemote).toContainText('no network');
  await expect(page.locator('#localAppUrl')).toHaveText('http://127.0.0.1:4571/');

  // (3) In-app Updates screen & (4) Screen-share help
  await expect(noRemote).toContainText('Updates');
  await expect(noRemote).toContainText('only when you click Install');
  await expect(noRemote).toContainText('changelog');
  await expect(noRemote).toContainText('SHA-256 checksum');
  await expect(noRemote).toContainText('Roll back');
  await expect(noRemote).toContainText('share your own screen and type');
  await expect(noRemote).toContainText('We never connect to your Mac');

  // Optional remote-help section is collapsed by default and appears below the default no-remote section
  const optDetails = page.locator('#optional-remote-help');
  await expect(optDetails).not.toHaveAttribute('open', '');
  await expect(optDetails.locator('> summary')).toContainText('Optional: remote help (only with a separate signed amendment)');
  await expect(page.locator('#setupSafeCmd')).toBeHidden();
  await expect(page.locator('.st-waiver')).toBeHidden();
  const noRemoteBox = await noRemote.boundingBox();
  const optBox = await optDetails.boundingBox();
  expect(noRemoteBox.y + noRemoteBox.height, 'default no-remote section appears above optional remote help').toBeLessThan(optBox.y);

  // Terms, privacy note, and refund policy are expanded and visible before the "I agree" checkbox
  for (const id of ['#doc-terms', '#doc-privacy', '#doc-refund']) {
    await expect(page.locator(`${id} > summary .st-badge`)).toHaveText('pilot draft');
    await expect(page.locator(`${id} .st-doc-body`)).toBeVisible();
  }
  await expect(page.locator('#doc-privacy .st-doc-body .st-badge')).toHaveText([
    'pilot draft - lawyer review pending',
    'pilot draft - lawyer review pending',
  ]);
  await expect(page.locator('#doc-terms .st-doc-body .st-badge')).toHaveText([
    'pilot draft - lawyer review pending',
    'pilot draft - lawyer review pending',
  ]);
  await expect(page.locator('#doc-privacy')).toContainText('Data Processing During Sessions');
  await expect(page.locator('#doc-privacy')).toContainText('strictly on your instructions');
  await expect(page.locator('#doc-privacy')).toContainText('during or after a session');
  for (const right of ['Access:', 'Correction:', 'Erasure:', 'Grievance redressal:', 'Nominate:', 'Grievance contact']) {
    await expect(page.locator('#doc-privacy')).toContainText(right);
  }
  await expect(page.locator('#doc-terms')).toContainText('Termination & Exit Confirmation');
  await expect(page.locator('#doc-terms')).toContainText('confirm each item in writing');
  await expect(page.locator('#doc-terms')).toContainText('Data Co-op');
  await expect(page.locator('#doc-terms')).toContainText('Two-way opt-in');
  await expect(page.locator('#doc-terms')).toContainText('Every use shown to you');
  await expect(page.locator('#doc-terms')).toContainText('Leave any time');
  await expect(page.locator('#doc-terms')).toContainText('Your private files are never pooled');
  const refundBox = await page.locator('#doc-refund .st-doc-body').boundingBox();
  const agreeBox = await page.locator('#agreeCheck').boundingBox();
  expect(refundBox.y + refundBox.height, 'refund policy is visible above the I agree box').toBeLessThan(agreeBox.y);

  // Expanding optional remote help reveals the existing Tailscale / remote-on-off path and waiver intact
  await optDetails.locator('> summary').click();
  await expect(optDetails).toHaveAttribute('open', '');
  await expect(page.locator('#setupSafeCmd')).toBeVisible();
  await expect(page.locator('.st-waiver')).toBeVisible();
  assertPageSafety(await page.locator('body').innerText(), 'expanded optional remote help');
  const waiverText = await page.locator('.st-waiver').innerText();
  expect(waiverText, 'waiver makes no read-only SSH promise').not.toMatch(/read-only/i);

  // Tailscale / remote-on-off commands, Remote access OFF wording, and waiver details preserved
  await expect(optDetails).toContainText('remote access stays OFF');
  await expect(page.locator('#setupSafeCmd')).toContainText('shasum -a 256 -c SHA256SUMS');
  await expect(page.locator('#setupSafeCmd')).toContainText('bash setup-v1.sh');
  await expect(page.locator('#setupCmd')).toHaveText('curl -fsSL https://codeami.github.io/broman-os/start/setup-v1.sh | bash');
  const setupSafeBox = await page.locator('#setupSafeCmd').boundingBox();
  const setupConvBox = await page.locator('#setupCmd').boundingBox();
  expect(setupSafeBox.y, 'safe setup steps appear above convenience curl').toBeLessThan(setupConvBox.y);
  await expect(page.locator('#onSafeCmd')).toHaveText('bash setup-v1.sh --on');
  await expect(page.locator('#onCmd')).toHaveText('curl -fsSL https://codeami.github.io/broman-os/start/setup-v1.sh | bash -s -- --on');
  const onSafeBox = await page.locator('#onSafeCmd').boundingBox();
  const onConvBox = await page.locator('#onCmd').boundingBox();
  expect(onSafeBox.y, 'safe --on appears above convenience curl').toBeLessThan(onConvBox.y);
  await expect(page.locator('#offCmd')).toHaveText('bash ~/BromanOS/remote-off.sh');
  await expect(page.locator('#verify-off')).toContainText('System Settings');
  await expect(page.locator('#verify-off')).toContainText('Remote Login');
  await expect(page.locator('#verify-off')).toContainText('~/.ssh/authorized_keys');
  await expect(page.locator('#verify-off')).toContainText('Revoke share');

  await expect(page.locator('#h-waiver .st-badge')).toHaveText('pilot draft');
  await expect(page.locator('.st-waiver')).toContainText('--off');
  await expect(page.locator('.st-waiver')).toContainText('macOS Remote Login');
  await expect(page.locator('.st-waiver')).toContainText('We do not enable Tailscale\'s "Tailscale SSH" feature');
  await expect(page.locator('.st-waiver')).toContainText('full access as your user account');
  await expect(page.locator('.st-waiver')).toContainText('--on');
  await expect(page.locator('#separate-user')).toContainText('separate Mac user account');
  await expect(page.locator('.st-waiver')).toContainText('~/BromanOS/session-log.md');
  await expect(page.locator('.st-waiver')).toContainText('Only you and Provider can read it');
  await expect(page.locator('.st-waiver')).toContainText('not an automated OS-level audit of every file opened');
  await expect(page.locator('.st-waiver')).toContainText('7 business days');
  await expect(page.locator('.st-waiver')).toContainText("Tailscale's servers");

  // Re-collapse optional remote help and verify no sideways scroll
  await optDetails.locator('> summary').click();
  await expect(optDetails).not.toHaveAttribute('open', '');

  // Interactive "I agree" reveals WhatsApp reply + private WhatsApp UPI instructions and posts nowhere
  const after = page.locator('#afterAgree');
  await expect(after).toBeHidden();
  const requestsBefore = outbound.length;
  await page.locator('#agreeCheck').check();
  await expect(after).toBeVisible();
  await expect(page.locator('#waReplyText')).toHaveText('I agree to the Broman pilot terms - <your name>');
  await expect(page.locator('#upiIdText')).toHaveText('The UPI ID and amount are sent to you privately on WhatsApp.');
  await expect(page.locator('[data-copy-target="upiIdText"]')).toHaveCount(0);
  await expect(after).toContainText('mention your name in the remarks');
  const revealedText = await after.innerText();
  expect(revealedText, 'no UPI placeholder left on page').not.toContain('UPI_ID_PLACEHOLDER');
  expect(revealedText, 'no UPI ID handle on public page').not.toMatch(/\b[\w.-]+@[a-z]{2,}\b/i);
  expect(revealedText, 'no phone number on public page').not.toMatch(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/);
  expect(revealedText, 'no Rs or $ amounts in payment panel').not.toMatch(/\bRs\.?\s?\d|₹|\$\s?\d/);

  await page.locator('#founderName').fill('Test Founder');
  await expect(page.locator('#waReplyText')).toHaveText('I agree to the Broman pilot terms - Test Founder');
  await page.locator('#agreeCheck').uncheck();
  await expect(after).toBeHidden();
  expect(outbound.length, 'posts nowhere').toBe(requestsBefore);

  // Run the dry-run shell test for setup.sh
  const shOut = execFileSync('bash', [join(root, 'tests/setup-script.test.sh')], { encoding: 'utf8' });
  expect(shOut).toContain('All setup-script tests passed.');
});

test('goatcounter: empty code makes no request and injects no script', async ({ page }) => {
  const gcRequests = [];
  await page.route('**/*', (route) => {
    const reqUrl = route.request().url();
    if (/goatcounter|gc\.zgo\.at/i.test(reqUrl)) gcRequests.push(reqUrl);
    return reqUrl.startsWith(origin) ? route.continue() : route.fulfill({ status: 200, body: '' });
  });
  for (const url of ['/index.html', '/broman-os/index.html', '/about/index.html', '/broman-os/blog/index.html', '/broman-os/try/index.html', '/cv.html']) {
    await page.goto(url, { waitUntil: 'load' });
    await expect(page.locator('script[data-goatcounter]')).toHaveCount(0);
  }
  expect(gcRequests).toEqual([]);
});

async function enableGoatCounter(page) {
  await page.route('**/broman-os/skin.js', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace('const GOATCOUNTER_CODE = "";', 'const GOATCOUNTER_CODE = "test-site";');
    await route.fulfill({ response: res, body });
  });
}

test('goatcounter: test code injects the script tag once per public page', async ({ page }) => {
  await enableGoatCounter(page);
  await page.route('**/*', (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('https://gc.zgo.at/count.js')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    return reqUrl.startsWith(origin) ? route.fallback() : route.fulfill({ status: 200, body: '' });
  });
  for (const url of ['/index.html', '/broman-os/index.html', '/about/index.html', '/broman-os/blog/index.html', '/cv.html']) {
    await page.goto(url, { waitUntil: 'load' });
    const scripts = page.locator('script[data-goatcounter]');
    await expect(scripts).toHaveCount(1);
    await expect(scripts).toHaveAttribute('data-goatcounter', 'https://test-site.goatcounter.com/count');
    await expect(scripts).toHaveAttribute('src', 'https://gc.zgo.at/count.js');
  }
});

test('goatcounter: Do Not Track prevents loading even with a code', async ({ page }) => {
  const gcRequests = [];
  await enableGoatCounter(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' });
  });
  await page.route('**/*', (route) => {
    const reqUrl = route.request().url();
    if (/goatcounter|gc\.zgo\.at/i.test(reqUrl)) gcRequests.push(reqUrl);
    return reqUrl.startsWith(origin) ? route.fallback() : route.fulfill({ status: 200, body: '' });
  });
  await page.goto('/about/index.html', { waitUntil: 'load' });
  await expect(page.locator('html[data-goatcounter-enabled]')).toHaveCount(1);
  await expect(page.locator('script[data-goatcounter]')).toHaveCount(0);
  expect(gcRequests).toEqual([]);
});

test('about page: hit-counting notice is hidden while the code is empty', async ({ page }) => {
  await page.goto('/about/index.html', { waitUntil: 'load' });
  await expect(page.locator('[data-goatcounter-notice]')).toBeHidden();
});

test('about page: hit-counting notice shows once a code is set', async ({ page }) => {
  await enableGoatCounter(page);
  await page.route('https://gc.zgo.at/**', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/about/index.html', { waitUntil: 'load' });
  await expect(page.locator('[data-goatcounter-notice]')).toBeVisible();
  await expect(page.locator('[data-goatcounter-notice]')).toContainText('Visits are counted anonymously with GoatCounter');
});

test('right-side panes never overlap: drawer, page card, controls, reopen button, and mobile sheets keep one open at a time', async ({ page }) => {
  const phone = test.info().project.name === 'mobile-390';
  const overlapCount = () => page.evaluate(() => {
    const rects = [];
    const add = (name, el) => {
      if (!el || el.hidden) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      rects.push({ name, x: r.left, y: r.top, r: r.right, b: r.bottom });
    };
    add('pageov', document.querySelector('#pageov'));
    add('povOpen', document.querySelector('#povOpen'));
    add('drawer', document.querySelector('#drawer'));
    const sr = document.querySelector('#brainHost')?.shadowRoot;
    if (sr) {
      add('panel', sr.querySelector('#panel'));
      add('wl', sr.querySelector('#wl'));
      add('legend', sr.querySelector('#legend'));
    }
    const hits = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        const dx = Math.min(a.r, b.r) - Math.max(a.x, b.x);
        const dy = Math.min(a.b, b.b) - Math.max(a.y, b.y);
        if (dx > 1 && dy > 1) hits.push(`${a.name}<->${b.name}`);
      }
    }
    return hits;
  });

  // Arena blog post: opening a node drawer hides the page card cleanly; closing restores it
  await page.goto('/broman-os/arena.html');
  await mapState(page);
  expect(await overlapCount(), 'arena initial').toEqual([]);
  await page.evaluate(() => { location.hash = '#giants'; });
  await expect(page.locator('#drawer')).toBeVisible();
  await expect(page.locator('#pageov')).toBeHidden();
  expect(await overlapCount(), 'arena with drawer open').toEqual([]);
  // Opening Controls closes the drawer instead of opening behind it
  await page.locator('#tbDrop').click();
  await page.locator('#tbSheet').getByRole('button', { name: 'All settings' }).click();
  await expect(page.locator('#brainHost #panel')).toBeVisible();
  await expect(page.locator('#drawer')).toBeHidden();
  expect(await overlapCount(), 'controls after drawer').toEqual([]);

  // On phone: expanding the page card closes Controls; opening Widgets folds the page card cleanly
  if (phone) {
    await page.getByRole('button', { name: 'Show the page' }).click();
    await expect(page.locator('#pageov')).not.toHaveClass(/min/);
    await expect(page.locator('#brainHost #panel')).toBeHidden();
    expect(await overlapCount(), 'phone show page after controls').toEqual([]);
    await page.locator('#tbDrop').click();
    await page.locator('#tbSheet').getByRole('button', { name: 'Widgets', exact: true }).click();
    await expect(page.locator('#brainHost #side')).toBeVisible();
    await expect(page.locator('#tbSheet')).toBeHidden();
    expect(await overlapCount(), 'phone widgets over pageov').toEqual([]);
  } else {
    // At 1440px, framed pages do not auto-open Controls on load; and closed pageov's reopen button hides while drawer is open
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/broman-os/meta-factory.html#giants');
    await expect(page.locator('#drawer')).toBeVisible();
    await expect(page.locator('#brainHost #panel')).toBeHidden();
    await expect(page.locator('#pageov')).toBeHidden();
    expect(await overlapCount(), '1440 broman-os with drawer').toEqual([]);
    await page.locator('#drawer .dh .btn').click();
    await expect(page.locator('#pageov')).toBeVisible();
    await page.getByRole('button', { name: 'Close the page and show the whole map' }).click();
    await expect(page.locator('#povOpen')).toBeVisible();
    await page.evaluate(() => { location.hash = '#notes'; });
    await expect(page.locator('#drawer')).toBeVisible();
    await expect(page.locator('#povOpen')).toBeHidden();
    expect(await overlapCount(), '1440 drawer with closed pageov').toEqual([]);
  }
});

// ---- join page: game preview (five stages), then the teaser waitlist (four steps one at a time); only the email is sent ----
test('join page: opens on five short game stages, one screen each, by Next or the down arrow, then the email box', async ({ page }) => {
  await page.goto('/broman-os/join/index.html');
  const stage = (n) => page.locator(`#st${n}`);
  await expect(page.locator('.j-step:visible')).toHaveCount(1);
  await expect(stage(1)).toBeVisible();
  await expect(stage(1).locator('h1')).toHaveText('Pick your three worlds');
  await expect(stage(1).locator('.j-world')).toHaveText([/Profession/, /Personal/, /Passion/]);
  await expect(page.locator('.j-steps')).toBeHidden();
  await expect(page.locator('#gback')).toBeDisabled();
  await page.click('[data-world=passion]');
  await expect(page.locator('[data-world=passion]')).toHaveAttribute('aria-pressed', 'false');
  await page.click('#gnext');
  await expect(stage(2).locator('h1')).toHaveText('Your universe');
  await expect(page.locator('#uni .u-pillar')).toHaveCount(8);
  await expect(page.locator('#uni .u-label')).toHaveText(['Work', 'Money', 'Learning', 'Health', 'People', 'Home', 'Play', 'Purpose']);
  await expect(page.locator('#uni .u-pillar.off')).toHaveCount(2); // Play and Purpose belong to Passion, which is off
  await expect(page.locator('#uni .u-star')).toHaveCount(24);
  await page.keyboard.press('ArrowDown');
  await expect(stage(3).locator('h1')).toHaveText('Build it');
  await expect(stage(3)).toContainText('Google Ads');
  await expect(stage(3)).toContainText('full-access mode');
  await page.keyboard.press('ArrowDown');
  await expect(stage(4).locator('h1')).toHaveText('Fit out your ship');
  await expect(stage(4).locator('li strong')).toHaveText(['This laptop', 'Your phone', 'Your AI providers', 'Your connections', 'Your goals']);
  await page.keyboard.press('ArrowUp');
  await expect(stage(3)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(stage(5).locator('h1')).toHaveText('Your data stays yours');
  await expect(stage(5)).toContainText('Coming later');
  await expect(page.locator('#gnext')).toHaveText('Join the waitlist');
  await page.click('#gnext');
  await expect(page.locator('#s1')).toBeVisible();
  await expect(page.locator('.j-step:visible')).toHaveCount(1);
  await expect(page.locator('.j-steps')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/skydive/i);
});

// The email box comes after the five game stages; Next steps through them.
const openJoinStep1 = async (page) => {
  await page.goto('/broman-os/join/index.html');
  for (let i = 0; i < 5; i++) await page.click('#gnext');
  await expect(page.locator('#s1')).toBeVisible();
};

test('join page: the arrow keys are off once the sign-up steps start, so the down arrow in the form box does not move on; there is no way to skip the stages', async ({ page }) => {
  await page.goto('/broman-os/join/index.html#join');
  await expect(page.locator('#st1')).toBeVisible();
  await expect(page.locator('#gnav button')).toHaveText(['Back', 'Next']);
  for (let i = 0; i < 5; i++) await page.click('#gnext');
  await expect(page.locator('#s1')).toBeVisible();
  await page.click('#f1 [name=name]');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#s1')).toBeVisible();
});

test('join page: when the Worker refuses the sign-up, step 1 shows a retry message and stays put', async ({ page }) => {
  let calls = 0;
  await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: workerConfig }));
  await page.route(WORKER_URL, (r) => { calls++; r.fulfill({ status: calls === 1 ? 429 : 200, contentType: 'application/json', headers: CORS, body: '{}' }); });
  await openJoinStep1(page);
  await page.fill('#f1 [name=name]', 'Asha');
  await page.fill('#f1 [name=email]', 'asha@example.com');
  await page.click('#f1 button');
  await expect(page.locator('#e1')).toHaveText('We could not save that. Please try again.');
  await expect(page.locator('#e1-mail a[href="mailto:bromanlabs@gmail.com"]')).toHaveText('bromanlabs@gmail.com');
  await expect(page.locator('#s1')).toBeVisible();
  await expect(page.locator('#s2')).toBeHidden();
  await expect(page.locator('#f1 button')).toBeEnabled();
  await page.click('#f1 button');
  await expect(page.locator('#s2')).toBeVisible();
  expect(calls).toBe(2);
});

test('join page: preview mode asks for no email, shows an honest mailto line, sends nothing, shows one step at a time, no download', async ({ page }) => {
  await page.route('**/broman-os/waitlist.config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: placeholderConfig }));
  const sent = [];
  page.on('request', (r) => r.method() === 'POST' && sent.push(r.url()));
  await openJoinStep1(page);
  await expect(page.locator('header.j-top a.j-brand')).toHaveAttribute('href', '../index.html');
  await expect(page.locator('#mode')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/download|installer/i);
  await expect(page.locator('.j-step:visible')).toHaveCount(1);
  await expect(page.locator('#f1 [name=email]')).toBeHidden();
  await expect(page.locator('#s1 a[href="mailto:bromanlabs@gmail.com"]')).toHaveText('bromanlabs@gmail.com');
  await page.fill('#f1 [name=name]', 'Asha');
  await page.click('#f1 button');
  await expect(page.locator('#s2')).toBeVisible();
  await page.click('[data-q=where] button >> nth=0');
  await page.click('#f2 button[type=submit]');
  await expect(page.locator('#c2')).toBeVisible();
  await page.click('#to3');
  for (let i = 0; i < 6; i++) {
    await page.click('#o3 button >> nth=0');
    if (i === 0) await page.click('#next3');
  }
  await expect(page.locator('#c3')).toBeVisible();
  await page.click('#to4');
  await page.fill('#ppl', 'Mira, Dev');
  await expect(page.locator('#nc')).not.toHaveText('0');
  await expect(page.locator('#m4')).toContainText('of 20 nodes');
  await expect(page.locator('#send4')).toHaveText('Send my graph');
  await page.click('#send4');
  await expect(page.locator('#send4')).toHaveText('Preview: not sent');
  await expect(page.locator('#send4')).toBeDisabled();
  expect(sent, 'nothing is sent in preview').toEqual([]);
});

test('join page: with the Worker URL set, step 1 posts the email and device fields; the first name is not sent', async ({ page }) => {
  const posts = [];
  await routeWorker(page, posts);
  await openJoinStep1(page);
  await expect(page.locator('#mode')).toBeHidden();
  await expect(page.locator('#s1')).toContainText('We save your email, country and device type to contact you about early access. Nothing else.');
  await page.fill('#f1 [name=name]', 'Asha');
  await page.fill('#f1 [name=email]', 'asha@example.com');
  await page.click('#f1 button');
  await expect.poll(() => posts.length).toBe(1);
  const body = JSON.parse(posts[0].postData());
  expect(body.email).toBe('asha@example.com');
  expect(body.use_for).toBe('');
  expect(Object.keys(body).sort()).toEqual(['email', 'language', 'page_url', 'referrer', 'screen_size', 'time_zone', 'use_for']);
  expect(posts[0].postData()).not.toContain('Asha');
});

test('join page: a typical run reaches half built and sends nothing after the email: no answers, no names', async ({ page }) => {
  const posts = [];
  await routeWorker(page, posts);
  await openJoinStep1(page);
  await page.fill('#f1 [name=name]', 'Asha');
  await page.fill('#f1 [name=email]', 'asha@example.com');
  await page.click('#f1 button');
  await page.click('[data-q=where] button >> nth=0');
  await page.click('[data-q=how] button >> nth=0');
  await page.fill('#f2 [name=want]', 'Run a half marathon');
  await page.click('#f2 button[type=submit]');
  await page.click('#to3');
  await page.click('#o3 button >> nth=0');
  await page.click('#o3 button >> nth=1');
  await page.click('#next3');
  for (let i = 0; i < 5; i++) await page.click('#o3 button >> nth=0');
  await page.click('#to4');
  await page.fill('#ppl', 'Mira, Dev');
  await expect(page.locator('#m4')).toHaveText('Half built. Early access opening soon: finish it on your own machine.');
  await page.click('#send4');
  await expect(page.locator('#send4')).toHaveText('Sent');
  expect(posts, 'only step 1 posted').toHaveLength(1);
  expect(posts[0].postData()).not.toMatch(/Mira|Dev|marathon|Asha/);
});

test('home page: eight sections in order, the hero line, the tester section, the crew in words with no crew-shape pictures, the live waitlist form, only real social accounts', async ({ page }) => {
  const requested = [];
  page.on('request', (r) => requested.push(r.url()));
  await page.goto(`/${oldHome}`);
  expect(await page.locator('main > section').evaluateAll((s) => s.map((x) => x.id))).toEqual(['starmap', 'testers', 'crew', 'workflow', 'game', 'ideas', 'follow', 'join']);
  await expect(page.locator('h1')).toHaveText('A crew of AI helpers on your own computer. They do the work. You review and decide.');
  await expect(page.locator('#testers h2')).toHaveText('Testing Broman? Use the link we sent you.');
  await expect(page.locator('#testers')).toContainText('Mac');
  await expect(page.locator('#testers')).toContainText('Windows');
  await expect(page.locator('#testers')).toContainText('iPhone');
  await expect(page.locator('#testers')).toContainText('Android');
  await expect(page.locator('#testers a[href="../../guide/index.html"]')).toBeVisible();
  // maker name, the old picture name and the old word for the Intent picture are gone from what a visitor reads
  await expect(page.locator('header.tb .tb-brand')).toContainText('Polychora Labs');
  await expect(page.locator('header.tb .tb-brand img')).toHaveAttribute('alt', 'Polychora Labs logo');
  await expect(page.locator('body')).not.toContainText(/Ashish|Bosun|mandala/i);
  // the three star-map names, in order, as the zoom levels of the hero map
  await expect(page.locator('#brain-hud .hud-levels button')).toHaveText(['Vision star map', 'Intent star map', 'Goal and task star map']);
  // the eight pillars under their three groups, in the game preview and on the sample card
  await expect(page.locator('#game .pillars .chips')).toHaveText([/Profession\s*Work\s*Money\s*Learning/, /Personal\s*Health\s*People\s*Home/, /Passion\s*Play\s*Purpose/]);
  await expect(page.locator('#share-sample .mand li')).toHaveText([/Work/, /Money/, /Learning/, /Health/, /A calm, useful life/, /People/, /Home/, /Play/, /Purpose/]);
  // no crew shapes: no shape canvases, no videos, no kit scripts or styles, no motion-kit sections
  await expect(page.locator('canvas[data-shape], video, .kit, #moods, #council, #universe, .hero-bromni, #hub-bromni')).toHaveCount(0);
  await expect(page.locator('.crew canvas, .orch canvas, #crew img')).toHaveCount(0);
  await expect(page.locator('.crew h3, .orch h3')).toContainText(['Orchestrator', 'Researcher', 'Librarian', 'Guard', 'Builder', 'Organizer', 'Reviewer'].map((t) => new RegExp(t)));
  await expect(page.locator('.shots img')).toHaveCount(3);
  await expect(page.locator('.crew h3, .orch h3')).toContainText(['Orchestrator', 'Researcher', 'Librarian', 'Guard', 'Builder', 'Organizer', 'Reviewer'].map((t) => new RegExp(t)));
  await expect(page.locator('.wf-step')).toHaveCount(5);
  await expect(page.locator('.stages > li')).toHaveCount(5);
  await expect(page.locator('#ideas .cards > li')).toHaveCount(13);
  await expect(page.locator('#share-sample figure.card')).toHaveCount(1); // one sample card, for a made-up person
  await expect(page.locator('#share-sample')).toContainText('roast stays private unless you share the card');
  await expect(page.locator('#share-sample .card-cta')).toContainText('join the waitlist');
  // only accounts that exist: GitHub and LinkedIn, no placeholder cards
  await expect(page.locator('#follow .social > li')).toHaveCount(2);
  await expect(page.locator('#follow')).not.toContainText(/PLACEHOLDER|Instagram|YouTube/);
  await expect(page.locator('#ideas .cards a[href$="assessment-radar.html"] h3')).toHaveText('How We Score AI Tools: four rings, six areas, no hype');
  await expect(page.locator('form.wl-form')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/skydive|first 100/i);
  // with reduced motion (the test default) the flat 2D map shows and three.js is not loaded; the 3D button still starts it
  await page.waitForFunction(() => document.documentElement.classList.contains('brain-2d'), null, { timeout: 20000 });
  await expect(page.locator('#brain2d canvas')).toBeVisible();
  expect(await page.locator('script[src*="three.min.js"]').count()).toBe(0);
  await expect(page.locator('[data-view="3d"]')).toBeVisible();
  // nothing from the removed crew-shape visuals was ever asked for
  expect(requested.filter((u) => /kit\.(js|css)|bromni-mark|\.mp4|build-check-ship|forecast-alert|reel-read|mandala-1-first/.test(u)), 'removed visuals are not requested').toEqual([]);
});

test('home page: with motion allowed the 3D star map loads after the page; a click on a star shows its card and flies in, a drag turns it, Calm and Live change the speed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`/${oldHome}`);
  const state = () => page.evaluate(() => ['brain-ready', 'no-webgl', 'brain-2d'].filter((c) => document.documentElement.classList.contains(c)));
  await page.waitForFunction(() => ['brain-ready', 'no-webgl', 'brain-2d'].some((c) => document.documentElement.classList.contains(c)), null, { timeout: 25000 });
  if ((await state()).includes('brain-2d')) { // a one or two core machine starts on the flat map; the 3D button asks for 3D
    await page.locator('[data-view="3d"]').click();
    await page.waitForFunction(() => ['brain-ready', 'no-webgl'].some((c) => document.documentElement.classList.contains(c)), null, { timeout: 25000 });
  }
  await expect(page.locator('#starmap-play')).toHaveCount(0);
  if ((await state()).includes('no-webgl')) { // no WebGL here: the flat map takes over and still opens a card
    await expect(page.locator('#brain2d canvas')).toBeVisible();
    return;
  }
  const card = page.locator('#hud-card');
  await expect(card).toContainText('Nothing picked yet');
  // find a named star that is on screen and not covered, using the map's own camera
  const star = await page.evaluate(() => {
    const b = window.__brain, cv = b.renderer.domElement, r = cv.getBoundingClientRect(), world = b.scene.children[0];
    world.updateMatrixWorld(true);
    for (const c of window.BRAIN.sky.clusters) for (const p of c.pub) {
      const v = new window.THREE.Vector3(p.p[0], p.p[1], p.p[2]).applyMatrix4(world.matrixWorld).project(b.camera);
      const x = r.left + (v.x * 0.5 + 0.5) * r.width, y = r.top + (-v.y * 0.5 + 0.5) * r.height;
      if (v.z < 1 && x > 0 && y > 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y) === cv) return { id: p.id, x, y };
    }
    return null;
  });
  expect(star, 'a named star is on screen and clickable').not.toBeNull();
  const cam0 = await page.evaluate(() => window.__brain.camera.position.toArray().join());
  await page.mouse.click(star.x, star.y);
  await expect(card).toHaveAttribute('data-picked', star.id);
  await expect(card).not.toContainText('Nothing picked yet');
  await expect(page.locator('#brain-hud [data-level="3"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__brain.camera.position.toArray().join()), 'the camera flew in').not.toBe(cam0);
  // drag turns the map
  const c = await page.evaluate(() => { const r = window.__brain.renderer.domElement.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const cam1 = await page.evaluate(() => window.__brain.camera.position.toArray().join());
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 150, c.y + 30, { steps: 8 }); await page.mouse.up();
  expect(await page.evaluate(() => window.__brain.camera.position.toArray().join()), 'a drag moved the camera').not.toBe(cam1);
  // the level buttons go back out; Calm and Live set the drift speed
  await page.locator('#brain-hud [data-level="1"]').click();
  await expect(page.locator('#brain-hud [data-level="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-speed="calm"]').click();
  expect(await page.evaluate(() => window.BrainMap.speedK)).toBeLessThan(1);
  await page.locator('[data-speed="live"]').click();
  expect(await page.evaluate(() => window.BrainMap.speedK)).toBeGreaterThan(1);
});

test('home page: when the star map never loads, the map-only controls stay hidden and the page still works', async ({ page }) => {
  await page.route('**/launch-2026-12-25/home/brain-data.js', (r) => r.abort());
  await page.goto(`/${oldHome}`);
  await page.waitForFunction(() => document.documentElement.classList.contains('no-webgl'), null, { timeout: 20000 });
  await expect(page.locator('#brain-labels')).toBeHidden();
  await expect(page.locator('.brain-toggle')).toBeHidden();
  await expect(page.locator('#brain-hud .hud-levels')).toBeHidden();
  await expect(page.locator('.sm-still')).toBeVisible();
  await expect(page.locator('[data-speed="calm"]')).toBeHidden();
  await expect(page.locator('#brain-hud a.hud-own')).toBeVisible();
});

test('home page: game copy is gentle coach by default and the Roast me button swaps every line to the roast version and back', async ({ page }) => {
  await page.goto(`/${oldHome}`);
  const h3 = page.locator('.stages h3 span:visible');
  await expect(h3.first()).toHaveText('Pick your three worlds');
  await page.locator('#tone-btn').click();
  await expect(page.locator('#tone-btn')).toHaveText('Back to gentle coach');
  await expect(h3.first()).toContainText('everything');
  await expect(h3).toHaveCount(5);
  await page.locator('#tone-btn').click();
  await expect(h3.first()).toHaveText('Pick your three worlds');
});

test('tester guide and privacy holding page: site look, 12 picture files, fixed known-problem rows removed, honest lawyer-check privacy notice', async ({ page }) => {
  await page.goto('/broman-os/guide/index.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('h1')).toHaveText('Broman OS tester guide');
  await expect(page.locator('header.lb #theme')).toHaveValue('broman');
  const imgs = page.locator('.gd-main figure img');
  await expect(imgs).toHaveCount(12);
  const loaded = await imgs.evaluateAll((els) => els.every((i) => !i.src.startsWith('data:') && i.complete && i.naturalWidth > 0));
  expect(loaded, 'all 12 guide pictures load from files').toBe(true);
  await imgs.first().click();
  await expect(page.locator('.gd-main figure').first()).toHaveClass(/zoom/);
  await imgs.first().click();
  await expect(page.locator('.gd-main figure').first()).not.toHaveClass(/zoom/);
  const guideText = await page.locator('body').innerText();
  expect(guideText).not.toMatch(/infinitary|infinibro|\bcompany\b|If your Mac refuses to open it|Not signed by Apple yet/i);
  for (const fixed of ['dmg-name', 'sign-in-words', 'heading', 'iphone-banner', 'sample-reply']) {
    await expect(page.locator(`[data-fix="${fixed}"]`), fixed).toHaveCount(0);
  }
  await expect(page.locator('.gd-scroll > table.gd-table')).toHaveCount(4);

  await page.goto('/broman-os/privacy/index.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('main')).toContainText('The privacy policy is being checked by our lawyer. Testers get the draft by email.');
  await expect(page.locator('main')).toContainText('We also save the name in the link you were sent, such as the group it was shared in.');
  await expect(page.locator('main a[href="mailto:bromanlabs@gmail.com"]')).toHaveText('bromanlabs@gmail.com');
  await expect(page.locator('main a[href="../guide/index.html#privacy"]')).toBeVisible();
  const privText = await page.locator('body').innerText();
  expect(privText).not.toMatch(/infinitary|infinibro|\bcompany\b|Ashish/i);
});

test('try page: how testing works sits under the form with four plain steps, no dates, no number of places, and no installer or folder link', async ({ page }) => {
  expect(existsSync(join(root, 'broman-os/testers/index.html')), 'no separate testers page').toBe(false);
  await page.goto('/broman-os/try/index.html');
  const formBox = await page.locator('#join').boundingBox();
  const how = page.locator('#how-testing-works');
  await expect(how.locator('h2')).toHaveText('How testing works');
  const howBox = await how.boundingBox();
  expect(howBox.y, 'sits under the waitlist block').toBeGreaterThan(formBox.y);

  const steps = how.locator('ol.try-steps > li');
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(0)).toContainText('Join the list');
  await expect(steps.nth(1)).toContainText('We write to you when there is room');
  await expect(steps.nth(2)).toContainText('short tester agreement');
  await expect(steps.nth(3)).toContainText('installer and the guide');

  await expect(how.locator('a')).toHaveCount(0);
  const text = await how.innerText();
  expect(text).not.toMatch(/\b(January|February|March|April|May|June|July|August|September|October|November|December|202\d)\b|\b\d+\s*(testers|places|spots|seats)\b|drive\.google\.com|checksum|sha-?256|infinitary|infinibro|\bcompany\b/i);
});

