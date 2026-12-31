// @flow site/try-waitlist (waitlist)
// See a campaign from one idea, choose the jobs to hand over, see your list, and join the waiting list with them.
// Sign-ups go through ../waitlist-send.js to the same Worker and table as the other forms; the short job ids are saved in use_for.
(() => {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior = still ? 'auto' : 'smooth';
  const scans = ['scan', 'scan-life'];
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
  // The scan always comes first in the list; it decides what comes second.
  const order = () => [...mine].sort((a, b) => scans.includes(b) - scans.includes(a));
  const playClips = () => {
    if (still) return;
    mine.forEach((id) => {
      const q = $(`#c-${id} video`);
      if (!q) return;
      if (!q.src) q.src = q.dataset.src;
      if (q.paused) q.play().catch(() => {});
    });
  };
  const form = $('#join form'), btn = form.querySelector('button'), label = btn.textContent;
  const paintList = () => {
    const l = order(), c = l.length;
    $('#your-list').hidden = !c;
    $('#empty').hidden = c > 0 || form.hidden;
    $('#list').hidden = !c;
    $('#list').replaceChildren(...l.map((id) => Object.assign(document.createElement('li'), { textContent: title(id) })));
  };
  const fill = () => {
    const box = $('#cards'), l = order();
    $$('.mine').forEach((x) => { x.hidden = true; if (!mine.includes(x.id.slice(2))) x.querySelectorAll('video').forEach((q) => q.pause()); });
    l.forEach((id) => { const x = $('#c-' + id); x.hidden = false; box.append(x); });
    const has = l.some((id) => scans.includes(id));
    $('#nudge').hidden = has;
    $('#how').textContent = has
      ? (l.length > 1
        ? 'Start with the scan. It tells you which of the others to do next. Then do one job at a time.'
        : 'The scan ends with a list of jobs. You choose which one to hand over next.')
      : 'Do one job at a time, starting at the top.';
    playClips();
  };
  const paint = () => {
    const c = mine.length;
    $$('[data-id]').forEach((b) => b.setAttribute('aria-pressed', mine.includes(b.dataset.id)));
    $('#go').disabled = !c;
    $('#go').textContent = c ? `Show my list (${c} job${c === 1 ? '' : 's'})` : 'Tick at least one job';
    $('#for').hidden = c > 0;
    paintList();
    if (!c) {
      $('#yours').hidden = true;
      $$('.mine video').forEach((q) => q.pause());
    } else if (!$('#yours').hidden) fill();
  };
  const show = () => {
    $('#yours').hidden = false;
    fill();
    $('#yours h2').focus({ preventScroll: true });
    $('#yours').scrollIntoView({ behavior });
  };

  const styles = $$('[data-style]');
  const setStyle = (b, focus) => {
    styles.forEach((x) => x.setAttribute('aria-pressed', x === b));
    $$('[data-in]').forEach((p) => { p.hidden = p.dataset.in !== b.dataset.style; });
    if (focus) b.focus();
  };
  styles.forEach((b, i) => {
    b.onclick = () => setStyle(b);
    b.onkeydown = (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        setStyle(styles[(i + (e.key === 'ArrowRight' ? 1 : styles.length - 1)) % styles.length], true);
      }
    };
  });
  $('#want').onclick = () => {
    if (!mine.includes('campaign')) mine = [...mine, 'campaign'];
    flip('work');
    paint();
    $('#pick').scrollIntoView({ behavior });
    $('[data-id="campaign"]').focus({ preventScroll: true });
  };
  $$('[data-tab]').forEach((b) => {
    b.onclick = () => flip(b.dataset.tab);
    b.onkeydown = (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); flip(tab === 'work' ? 'life' : 'work', true); } };
  });
  $$('[data-id]').forEach((b) => { b.onclick = () => { const id = b.dataset.id; mine = mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id]; paint(); }; });
  $('#for').onclick = () => { mine = [scans[tab === 'work' ? 0 : 1]]; paint(); show(); };
  $('#add').onclick = () => { const s = scans[tab === 'work' ? 0 : 1]; if (!mine.includes(s)) mine = [s, ...mine]; paint(); show(); };
  $('#go').onclick = show;
  $('#again').onclick = () => { $('#pick').scrollIntoView({ behavior }); $('[data-tab][aria-selected="true"]').focus({ preventScroll: true }); };

  const { ready, send } = window.BROMAN_WAITLIST_SEND;
  if (!ready) {
    form.hidden = true;
    $('#empty').hidden = true;
    $('#said').textContent = 'Email us at bromanlabs@gmail.com with the jobs you picked to join.';
    $('#said').hidden = false;
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const l = order();
    const ids = l.join(', ');
    const picked = l.map(title).join('; ');
    const saved = (live ? '' : (ids ? 'TEST: ' : 'TEST')) + ids;
    $('#err').hidden = true;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    send($('#mail').value.trim(), saved).then((ok) => {
      btn.disabled = false;
      btn.textContent = label;
      if (!ok) { $('#err').hidden = false; return; }
      form.hidden = true;
      $('#empty').hidden = true;
      // The Worker keeps the first row for an email and answers the same way, so do not claim these replaced it.
      $('#said').textContent = picked
        ? `You are on the list with: ${picked}. If this email had joined before, what you chose the first time is what we keep.`
        : 'You are on the list. We write to you when it is your turn.';
      $('#said').hidden = false;
    });
  };
  flip('work');
  paint();
})();
