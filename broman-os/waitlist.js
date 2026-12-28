// @flow site/try-waitlist (waitlist)
// Early-access form: posts to our own online-clients Worker (see waitlist-send.js and waitlist.config.js).
// With the placeholder URL the form stays hidden and a plain email-us line is shown instead.
(() => {
  const form = document.querySelector('form.wl-form');
  if (!form) return;
  const done = form.querySelector('.wl-done');
  const btn = form.querySelector('.wl-btn');
  const { ready, send } = window.BROMAN_WAITLIST_SEND;

  if (!ready) {
    form.hidden = true;
    form.dataset.state = 'email-fallback';
    return;
  }

  for (const el of document.querySelectorAll('.wl-honest')) el.hidden = true;
  for (const el of document.querySelectorAll('.wl-worker-only')) el.hidden = false;
  form.hidden = false;

  const err = form.querySelector('.wl-err');
  const label = btn.textContent;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (err) err.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    send(form.querySelector('[name=email]').value.trim(), form.querySelector('[name=use]').value.trim()).then((ok) => {
      btn.disabled = false;
      btn.textContent = label;
      if (!ok) {
        if (err) err.hidden = false;
        return;
      }
      form.querySelector('.wl-fields').hidden = true;
      done.textContent = 'Your email is saved. Thank you. We will write to you when your access is ready.';
      done.hidden = false;
    });
  });
})();
