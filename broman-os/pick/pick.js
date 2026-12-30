// @flow site/try-waitlist (waitlist)
// Pick three jobs, see those three, join the waiting list with them.
// Sign-ups go through ../waitlist-send.js to the same Worker and table as the other forms; the three jobs are saved in use_for.
(() => {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior = still ? 'auto' : 'smooth';
  const start = { work: ['posts', 'report', 'sheet'], life: ['files', 'papers', 'bills'] }; // our own suggestion behind "Choose for me"
  const title = (id) => $(`[data-id="${id}"] span`).firstChild.textContent; // the name only, not the line under it
  // Only these hosts hold real sign-ups. Anywhere else (staging, previews, a local copy) is saved as a test.
  const live = ['codeami.github.io', 'polychora-labs.pages.dev'].includes(location.hostname);
  let mine = [], tab = 'work';

  const flip = (m, focus) => {
    tab = m;
    $$('[data-later]').forEach((d) => { d.hidden = d.dataset.later !== m; });
    $$('[data-tab]').forEach((b) => { const on = b.dataset.tab === m; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    ['work', 'life'].forEach((k) => { $('#o-' + k).hidden = k !== m; });
    $('#fact').hidden = m !== 'work';
  };
  const paint = () => {
    const c = mine.length;
    $$('[data-id]').forEach((b) => { const on = mine.includes(b.dataset.id); b.setAttribute('aria-pressed', on); b.disabled = c === 3 && !on; });
    $('#go').disabled = c < 3;
    $('#go').textContent = c === 3 ? 'Show me my three' : c ? `Pick ${3 - c} more` : 'Pick three';
    $('#for').hidden = c > 0;
    if (c < 3) $('#yours').hidden = $('#join').hidden = true;
  };
  const show = () => {
    const box = $('#cards');
    $$('.mine').forEach((x) => { x.hidden = true; x.querySelectorAll('video').forEach((q) => q.pause()); });
    mine.forEach((id) => { const x = $('#c-' + id); x.hidden = false; box.append(x); });
    $('#list').replaceChildren(...mine.map((id) => Object.assign(document.createElement('li'), { textContent: title(id) })));
    $('#yours').hidden = $('#join').hidden = false;
    $('#yours h2').focus({ preventScroll: true });
    $('#yours').scrollIntoView({ behavior });
    if (still) return;
    mine.forEach((id) => {
      const q = $(`#c-${id} video`);
      if (!q) return;
      if (!q.src) q.src = q.dataset.src;
      q.play().catch(() => {});
    });
  };

  $$('[data-tab]').forEach((b) => {
    b.onclick = () => flip(b.dataset.tab);
    b.onkeydown = (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); flip(tab === 'work' ? 'life' : 'work', true); } };
  });
  $$('[data-id]').forEach((b) => { b.onclick = () => { const id = b.dataset.id; mine = mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id].slice(0, 3); paint(); }; });
  $('#for').onclick = () => { mine = [...start[tab]]; paint(); $('#go').focus(); };
  $('#go').onclick = show;
  $('#again').onclick = () => { mine = []; paint(); $('#pick').scrollIntoView({ behavior }); $('[data-tab][aria-selected=true]').focus({ preventScroll: true }); };

  const form = $('#join form'), btn = form.querySelector('button'), label = btn.textContent;
  const { ready, send } = window.BROMAN_WAITLIST_SEND;
  if (!ready) {
    form.hidden = true;
    $('#said').textContent = 'Email us at bromanlabs@gmail.com with your three jobs to join.';
    $('#said').hidden = false;
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const picked = mine.map(title).join('; ');
    $('#err').hidden = true;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    send($('#mail').value.trim(), (live ? '' : 'TEST: ') + picked).then((ok) => {
      btn.disabled = false;
      btn.textContent = label;
      if (!ok) { $('#err').hidden = false; return; }
      form.hidden = true;
      // The Worker keeps the first row for an email and answers the same way, so do not claim these replaced it.
      $('#said').textContent = `You are on the list with: ${picked}. If this email had joined before, what you chose the first time is what we keep.`;
      $('#said').hidden = false;
    });
  };
  flip('work');
  paint();
})();
