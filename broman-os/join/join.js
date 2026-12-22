// @flow site/join-teaser (waitlist)
// Four steps, one at a time. Every step posts one row (email, name, step, answers) to the Google Form
// named in ../waitlist.config.js. While any value there holds PLACEHOLDER, nothing is sent and the page says "preview".
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const cfg = window.BROMAN_WAITLIST || {};
  const ready = [cfg.action, cfg.emailEntry, cfg.nameEntry, cfg.stepEntry, cfg.answersEntry]
    .every((v) => v && !v.includes('PLACEHOLDER'));
  if (!ready) $('#mode').hidden = false;

  const who = { email: '', name: '' };
  const send = (step, answers) => {
    if (!ready) return Promise.resolve(false);
    const body = new URLSearchParams();
    body.set(cfg.emailEntry, who.email);
    body.set(cfg.nameEntry, who.name);
    body.set(cfg.stepEntry, step);
    body.set(cfg.answersEntry, JSON.stringify(answers));
    // The Google Form answers with a page we may not read, so no-cors: sent is all we can know.
    return fetch(cfg.action, { method: 'POST', mode: 'no-cors', body }).then(() => true, () => false);
  };

  function show(n) {
    [1, 2, 3, 4].forEach((i) => { $('#s' + i).hidden = i !== n; });
    document.querySelectorAll('.j-steps li').forEach((li) => {
      const i = +li.dataset.n;
      li.classList.toggle('done', i < n);
      if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    scrollTo(0, 0);
    const h = $('#s' + n + ' h1'); if (h) h.focus({ preventScroll: true });
  }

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
  $('#f1').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target, err = $('#e1');
    const name = f.name.value.trim(), email = f.email.value.trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      err.textContent = 'Please add your first name and a valid email.'; err.hidden = false; return;
    }
    err.hidden = true; who.name = name; who.email = email;
    send('1-join', {});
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
    send('2-your-2027', goals);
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
    send('3-ai-wrapped-2026', wrapped);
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
      ? 'Half built. Finish it on your own machine from 4 January.'
      : nodes + ' of ' + THRESH + ' nodes. Add people or more detail to grow it.';
  }
  $('#ppl').addEventListener('input', drawBrain);
  $('#to4').addEventListener('click', () => { show(4); drawBrain(); });
  $('#back4').addEventListener('click', () => show(3));
  $('#send4').addEventListener('click', () => {
    send('4-second-brain', { nodes, threshold: THRESH, peopleCount: peopleList().length });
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
})();
