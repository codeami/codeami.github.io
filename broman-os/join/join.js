// @flow site/join-teaser (waitlist)
// Four steps, one at a time. Only step 1 sends anything: the email goes to our online-clients Worker
// (../waitlist-send.js, ../waitlist.config.js). The first name and every answer stay in this browser and
// only feed the cards. While the config URL holds PLACEHOLDER, nothing is sent and the page says "preview".
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const { ready, send } = window.BROMAN_WAITLIST_SEND;
  if (!ready) $('#mode').hidden = false;
  else {
    document.querySelectorAll('.wl-honest').forEach((el) => { el.hidden = true; });
    document.querySelectorAll('.wl-worker-only').forEach((el) => { el.hidden = false; });
    $('#f1 [name=email]').required = true;
    $('#f1 button[type=submit]').textContent = 'Join the waitlist';
  }

  const who = { email: '', name: '' };

  // One screen at a time: the five game-preview stages (#st1..#st5), then the four sign-up steps (#s1..#s4).
  function view(id) {
    document.querySelectorAll('.j-step').forEach((s) => { s.hidden = s.id !== id; });
    scrollTo(0, 0);
    const h = $('#' + id + ' h1'); if (h) h.focus({ preventScroll: true });
  }
  function show(n) {
    $('.j-steps').hidden = false;
    $('#gnav').hidden = true;
    view('s' + n);
    document.querySelectorAll('.j-steps li').forEach((li) => {
      const i = +li.dataset.n;
      li.classList.toggle('done', i < n);
      if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
  }

  // ---- Game preview: five stages. Next or the down arrow moves on, Back or the up arrow moves back. ----
  const STAGES = 5;
  let stage = 0; // 0 = not in the preview
  const worlds = { profession: true, personal: true, passion: true };
  const PILLARS = [ // the eight standard pillars; world decides the colour and whether a star ring is lit
    ['Work', 'profession'], ['Money', 'profession'], ['Learning', 'profession'], ['Health', 'personal'],
    ['People', 'personal'], ['Home', 'personal'], ['Play', 'passion'], ['Purpose', 'passion'],
  ];
  const WORLD_COLOUR = { profession: 'var(--r3)', personal: 'var(--r4)', passion: 'var(--r2)' };
  const ptsOf = (n, r, rot) => Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * 2 * Math.PI; return (r * Math.cos(a)).toFixed(1) + ',' + (r * Math.sin(a)).toFixed(1);
  }).join(' ');
  // Eight plain geometric crew shapes, one per pillar, centred on (0,0).
  const CREW = [
    (g, c) => el('circle', { r: 11, fill: c }, g),
    (g, c) => el('rect', { x: -10, y: -10, width: 20, height: 20, rx: 3, fill: c }, g),
    (g, c) => el('polygon', { points: ptsOf(3, 13, -Math.PI / 2), fill: c }, g),
    (g, c) => el('polygon', { points: ptsOf(4, 13, -Math.PI / 2), fill: c }, g),
    (g, c) => el('polygon', { points: ptsOf(6, 12, 0), fill: c }, g),
    (g, c) => el('polygon', { points: ptsOf(5, 12, -Math.PI / 2), fill: c }, g),
    (g, c) => el('path', { d: 'M-4,-12H4V-4H12V4H4V12H-4V4H-12V-4H-4Z', fill: c }, g),
    (g, c) => el('circle', { r: 9, stroke: c, fill: 'var(--panel)','stroke-width': 5 }, g),
  ];
  const STAR = 'M0,-6L1.6,-1.6L6,0L1.6,1.6L0,6L-1.6,1.6L-6,0L-1.6,-1.6Z';
  function drawUniverse() {
    const g = $('#uni'); g.textContent = '';
    el('circle', { cx: 200, cy: 200, r: 118, class: 'u-orbit' }, g);
    PILLARS.forEach(([label, world], i) => {
      const a = (i / 8) * 2 * Math.PI - Math.PI / 2, cos = Math.cos(a), sin = Math.sin(a);
      const grp = el('g', { class: 'u-pillar' + (worlds[world] ? '' : ' off'), 'data-pillar': label, 'data-world': world }, g);
      el('line', { x1: 200 + 40 * cos, y1: 200 + 40 * sin, x2: 200 + 118 * cos, y2: 200 + 118 * sin, class: 'u-spoke' }, grp);
      for (let s = -1; s <= 1; s++) { // three goal stars on each spoke
        const b = a + s * 0.17, r = 74 + (s === 0 ? 10 : 0);
        el('path', { d: STAR, class: 'u-star', transform: `translate(${(200 + r * Math.cos(b)).toFixed(1)} ${(200 + r * Math.sin(b)).toFixed(1)})`, style: `animation-delay:${((i * 3 + s + 1) * 0.37).toFixed(2)}s` }, grp);
      }
      const shape = el('g', { transform: `translate(${(200 + 118 * cos).toFixed(1)} ${(200 + 118 * sin).toFixed(1)})` }, grp);
      CREW[i](shape, WORLD_COLOUR[world]);
      const lx = 200 + 160 * cos, ly = 200 + 160 * sin + 4;
      el('text', { x: lx.toFixed(1), y: ly.toFixed(1), 'text-anchor': Math.abs(cos) < 0.3 ? 'middle' : cos > 0 ? 'start' : 'end', class: 'u-label' }, grp).textContent = label;
    });
    el('circle', { cx: 200, cy: 200, r: 34, class: 'u-you' }, g);
    el('text', { x: 200, y: 205, 'text-anchor': 'middle', class: 'u-yout' }, g).textContent = 'You';
  }
  document.querySelectorAll('.j-world').forEach((b) => b.addEventListener('click', () => {
    worlds[b.dataset.world] = !worlds[b.dataset.world];
    b.setAttribute('aria-pressed', String(worlds[b.dataset.world]));
  }));

  function goStage(n) {
    if (n < 1) return;
    if (n > STAGES) { stage = 0; show(1); return; }
    stage = n;
    $('.j-steps').hidden = true;
    $('#gnav').hidden = false;
    if (n === 2) drawUniverse();
    $('#gback').disabled = n === 1;
    $('#gnext').textContent = n === STAGES ? (ready ? 'Join the waitlist' : 'Make my 2027 card') : 'Next';
    view('st' + n);
  }
  $('#gnext').addEventListener('click', () => goStage(stage + 1));
  $('#gback').addEventListener('click', () => goStage(stage - 1));
  document.addEventListener('keydown', (e) => {
    if (!stage || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); goStage(stage + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); goStage(stage - 1); }
  });

  // Chip groups: single (default) or multi. Returns a getter for the picked values.
  function chips(box, options, multi, onPick) {
    const picked = [];
    options.forEach((label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => {
        const i = picked.indexOf(label);
        if (multi) { if (i < 0) picked.push(label); else picked.splice(i, 1); }
        else { picked.length = 0; picked.push(label); }
        box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(picked.includes(x.textContent))));
        if (onPick) onPick(picked);
      });
      box.appendChild(b);
    });
    return picked;
  }

  // ---- Step 1: join ----
  $('#f1').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, err = $('#e1'), errMail = $('#e1-mail');
    if (errMail) errMail.hidden = true;
    const name = f.name.value.trim(), email = f.email.value.trim();
    if (!name || (ready && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      err.textContent = ready ? 'Please add your first name and a valid email.' : 'Please add your first name.'; err.hidden = false; return;
    }
    err.hidden = true; who.name = name; who.email = ready ? email : '';
    if (ready) {
      const btn = f.querySelector('button');
      btn.disabled = true;
      const ok = await send(who.email, '');
      btn.disabled = false;
      if (!ok) {
        err.textContent = 'We could not save that. Please try again.';
        err.hidden = false;
        if (errMail) {
          errMail.textContent = 'Or email ';
          const a = document.createElement('a');
          a.href = 'mailto:bromanlabs@gmail.com';
          a.textContent = 'bromanlabs@gmail.com';
          errMail.appendChild(a);
          errMail.appendChild(document.createTextNode(' to join the waiting list.'));
          errMail.hidden = false;
        }
        return;
      }
    }
    show(2);
  });

  // ---- Step 2: your 2027 ----
  const where = chips($('[data-q=where]'), ['Just starting', 'Mid-career', 'Changing path', 'Building my own thing'], false);
  const how = chips($('[data-q=how]'), ['Energised', 'Okay', 'Stretched', 'Running on empty'], false);
  let goals = {};
  $('#f2').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    goals = { where: where[0] || '', how: how[0] || '', want: f.want.value.trim(), work: f.work.value.trim(), passion: f.passion.value.trim() };
    f.hidden = true; $('#r2').hidden = false;
    drawGoals($('#c2'));
  });
  $('#to3').addEventListener('click', () => { show(3); ask(0); });

  // ---- Step 3: AI Wrapped ----
  const QS = [
    { k: 'tools', t: 'Which AI tools did you use this year?', multi: true, o: ['ChatGPT', 'Claude', 'Gemini', 'Copilot', 'Perplexity', 'Something else'] },
    { k: 'often', t: 'How often do you use AI?', o: ['Every day', 'A few times a week', 'Now and then', 'Hardly ever'] },
    { k: 'for', t: 'What do you mostly use it for?', o: ['Writing', 'Coding', 'Research', 'Learning', 'Ideas', 'Admin'] },
    { k: 'best', t: 'Your best AI moment?', o: ['It solved a problem I was stuck on', 'It taught me something new', 'It made something I could not', 'It saved my week'] },
    { k: 'saved', t: 'Biggest time saved?', o: ['An hour or two', 'A full day', 'A few days', 'Weeks'] },
    { k: 'wish', t: 'What do you wish it did?', o: ['Remember me', 'Keep me on track', 'Do the boring work', 'Plan my year'] },
  ];
  const wrapped = {};
  let qi = 0, cur = [];
  function ask(i) {
    qi = i; const q = QS[i];
    $('#n3').textContent = 'Question ' + (i + 1) + ' of ' + QS.length;
    $('#t3').textContent = q.t;
    const box = $('#o3'); box.textContent = '';
    const next = $('#next3'); next.hidden = !q.multi; next.disabled = true;
    cur = chips(box, q.o, !!q.multi, (p) => {
      if (q.multi) { next.disabled = !p.length; return; }
      advance();
    });
    $('#back3').hidden = false;
  }
  function advance() {
    wrapped[QS[qi].k] = QS[qi].multi ? cur.slice() : cur[0];
    if (qi + 1 < QS.length) { ask(qi + 1); return; }
    $('#q3').hidden = true; $('#r3').hidden = false;
    drawWrapped($('#c3'));
  }
  $('#next3').addEventListener('click', advance);
  $('#back3').addEventListener('click', () => { if (qi > 0) ask(qi - 1); else show(2); });

  // ---- Step 4: second brain ----
  const THRESH = 20; // nodes that count as "half built"
  const STOP = new Set('with that this have from your what when will want would could should about into them they there their more some than then also just like make being very much over only year'.split(' '));
  const words = (s) => [...new Set(String(s || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !STOP.has(w)))].slice(0, 6);
  const peopleList = () => $('#ppl').value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
  function hubs() {
    const ans = (v) => (v ? [v] : []);
    return [
      ['Goals', [...ans(goals.want), ...ans(goals.work), ...words(goals.want), ...words(goals.work)]],
      ['Passions', [...ans(goals.passion), ...words(goals.passion)]],
      ['Tools', wrapped.tools || []],
      ['Habits', [wrapped.often, wrapped.for, wrapped.best, wrapped.saved, wrapped.wish].filter(Boolean)],
      ['People', peopleList()],
      ['Me', [goals.where, goals.how].filter(Boolean)],
    ];
  }
  const NS = 'http://www.w3.org/2000/svg';
  const el = (n, a, p) => { const e = document.createElementNS(NS, n); Object.keys(a).forEach((k) => e.setAttribute(k, a[k])); p.appendChild(e); return e; };
  let nodes = 0;
  function drawBrain() {
    const g = $('#g4'); g.textContent = '';
    let left = THRESH - 1; // the centre node is one
    const hs = hubs(); nodes = 1;
    el('circle', { cx: 200, cy: 200, r: 14, class: 'n root' }, g);
    hs.forEach(([label, leaves], i) => {
      const a = (i / hs.length) * 2 * Math.PI - Math.PI / 2;
      const hx = 200 + 85 * Math.cos(a), hy = 200 + 85 * Math.sin(a);
      if (left < 1) return;
      left--; nodes++;
      el('line', { x1: 200, y1: 200, x2: hx, y2: hy, class: 'e' }, g);
      const take = leaves.slice(0, left); left -= take.length; nodes += take.length;
      take.forEach((t, j) => {
        const b = a + (j - (take.length - 1) / 2) * 0.32, r = 150 + (j % 2) * 22;
        const x = 200 + r * Math.cos(b), y = 200 + r * Math.sin(b);
        el('line', { x1: hx, y1: hy, x2: x, y2: y, class: 'e' }, g);
        el('title', {}, el('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 6, class: 'n' }, g)).textContent = t;
      });
      el('circle', { cx: hx.toFixed(1), cy: hy.toFixed(1), r: 9, class: 'n hub' }, g);
      el('text', { x: (200 + 58 * Math.cos(a)).toFixed(1), y: (200 + 58 * Math.sin(a) + 4).toFixed(1), 'text-anchor': 'middle', class: 't' }, g).textContent = label;
    });
    $('#nc').textContent = nodes;
    $('#rg').style.strokeDashoffset = String(276.46 * (1 - Math.min(1, nodes / THRESH)));
    $('#m4').textContent = nodes >= THRESH
      ? 'Half built. Early access opening soon: finish it on your own machine.'
      : nodes + ' of ' + THRESH + ' nodes. Add people or more detail to grow it.';
  }
  $('#ppl').addEventListener('input', drawBrain);
  $('#to4').addEventListener('click', () => { show(4); drawBrain(); });
  $('#back4').addEventListener('click', () => show(3));
  $('#send4').addEventListener('click', () => {
    $('#send4').disabled = true; $('#send4').textContent = ready ? 'Sent' : 'Preview: not sent';
  });

  // ---- Cards (canvas 1080x1350, colours read from the page tokens) ----
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const site = () => (location.host ? location.host + location.pathname.replace(/index\.html$/, '') : 'Broman Labs');
  function wrap(ctx, text, x, y, w, lh, max) {
    const words = String(text).split(/\s+/); let line = '', n = 0;
    for (let i = 0; i < words.length; i++) {
      const t = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(t).width > w && line) {
        n++; if (n === max) { ctx.fillText(line.replace(/\s*\S*$/, '') + '…', x, y); return y + lh; }
        ctx.fillText(line, x, y); y += lh; line = words[i];
      } else line = t;
    }
    ctx.fillText(line, x, y); return y + lh;
  }
  function frame(c, title, kicker) {
    const ctx = c.getContext('2d'), P = 80, W = c.width;
    const ui = css('--f-read') || 'sans-serif';
    ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, W, c.height);
    ctx.fillStyle = css('--accent'); ctx.fillRect(0, 0, W, 300);
    ctx.fillStyle = css('--on-accent'); ctx.textBaseline = 'alphabetic';
    ctx.font = '600 34px ' + ui; ctx.fillText(kicker, P, 90);
    ctx.font = '800 90px ' + ui; ctx.fillText(title[0], P, 185); ctx.fillText(title[1], P, 270);
    ctx.fillStyle = css('--mute'); ctx.font = '500 32px ' + ui;
    ctx.fillText('Broman Labs · ' + site(), P, c.height - 50);
    return { ctx, P, W, ui };
  }
  function block(f, label, value, y, max) {
    const { ctx, P, W, ui } = f;
    ctx.fillStyle = css('--mute'); ctx.font = '500 30px ' + ui; ctx.fillText(label.toUpperCase(), P, y);
    ctx.fillStyle = css('--ink'); ctx.font = '700 44px ' + ui;
    return wrap(ctx, value || '—', P, y + 50, W - 2 * P, 48, max || 2) + 26;
  }
  function drawGoals(c) {
    const f = frame(c, ['My 2027', 'goals'], (who.name ? who.name.toUpperCase() + '’S ' : '') + 'GOALS CARD');
    let y = 390;
    y = block(f, 'Right now', [goals.where, goals.how].filter(Boolean).join(' · '), y, 2);
    y = block(f, 'I want to', goals.want, y, 2);
    y = block(f, 'Work goal', goals.work, y, 2);
    block(f, 'Passion goal', goals.passion, y, 2);
  }
  function drawWrapped(c) {
    const f = frame(c, ['My AI', 'Wrapped 2026'], (who.name ? who.name.toUpperCase() + '’S ' : '') + 'YEAR WITH AI');
    let y = 390;
    y = block(f, 'Tools', (wrapped.tools || []).join(', '), y, 2);
    y = block(f, 'How often', wrapped.often, y, 1);
    y = block(f, 'Mostly for', wrapped.for, y, 1);
    y = block(f, 'Best moment', wrapped.best, y, 2);
    y = block(f, 'Time saved', wrapped.saved, y, 1);
    block(f, 'I wish it', wrapped.wish, y, 1);
  }

  // ---- Save and share ----
  const blob = (c) => new Promise((res) => c.toBlob(res, 'image/png'));
  document.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', async () => {
    const c = $('#' + b.dataset.save), a = document.createElement('a');
    a.href = URL.createObjectURL(await blob(c));
    a.download = c.id === 'c2' ? 'my-2027-goals.png' : 'my-ai-wrapped-2026.png';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }));
  document.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', async () => {
    const c = $('#' + b.dataset.share);
    const file = new File([await blob(c)], c.id === 'c2' ? 'my-2027-goals.png' : 'my-ai-wrapped-2026.png', { type: 'image/png' });
    const data = { files: [file], title: 'Broman Labs', text: 'Made at ' + site() };
    if (navigator.canShare && navigator.canShare(data)) { try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; } }
    $('[data-save=' + c.id + ']').click();
  }));

  // Open on the game preview.
  goStage(1);
})();
