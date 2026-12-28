// @flow site/try-waitlist (waitlist)
// Early-access form: posts to our own online-clients Worker (see waitlist-send.js and waitlist.config.js).
// With the placeholder URL the form stays hidden and a plain email-us line is shown instead.
(() => {
  const form = document.querySelector('form.wl-form');
  if (!form) return;
  const done = form.querySelector('.wl-done');
  const btn = form.querySelector('.wl-btn');
  const ZIP = 'broman-os-trial-0.1.0.zip';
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
      if (!ok) {
        btn.disabled = false;
        btn.textContent = label;
        if (err) err.hidden = false;
        return;
      }
      form.querySelector('.wl-fields').hidden = true;
      showDownload();
      done.hidden = false;
    });
  });

  // Shown only after the email was posted to the form. Paths are relative to the try page.
  // The trial zip is not in the site yet; until it is, the saved message says we will write when access is ready.
  function showDownload() {
    const line = (node) => { done.appendChild(node); done.appendChild(document.createElement('br')); };
    const text = (s) => document.createTextNode(s);
    done.textContent = '';
    line(text('Your email is saved. Thank you.'));
    fetch(ZIP, { method: 'HEAD' })
      .then((r) => (r.ok ? showLink() : line(text('We will write to you when your access is ready.'))))
      .catch(() => line(text('We will write to you when your access is ready.')));
    function showLink() {
      const link = document.createElement('a');
      link.href = ZIP;
      link.textContent = 'Download Broman OS (trial)';
      link.setAttribute('download', '');
      line(link);
      const sha = document.createElement('code');
      sha.textContent = 'Checking the checksum…';
      line(sha);
      line(text('Open the zip and read INSTALL-WITH-YOUR-AI.md first. It has the install steps.'));
      fetch(ZIP + '.sha256')
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
        .then((t) => { sha.textContent = 'SHA-256: ' + t.trim().split(/\s+/)[0]; })
        .catch(() => { sha.remove(); });
    }
  }
})();
