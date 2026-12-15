// @flow site/try-waitlist (waitlist)
// Early-access form: posts straight to the Google Form named in waitlist.config.js.
// With placeholder values the button reads "Opening soon" and the form sends nothing.
(() => {
  const cfg = window.BROMAN_WAITLIST || {};
  const form = document.querySelector('form.wl-form');
  if (!form) return;
  const done = form.querySelector('.wl-done');
  const btn = form.querySelector('.wl-btn');
  const ZIP = 'broman-os-trial-0.1.0.zip';
  const ready = [cfg.action, cfg.emailEntry, cfg.useEntry].every((v) => v && !v.includes('PLACEHOLDER'));

  if (!ready) {
    btn.textContent = 'Opening soon';
    btn.disabled = true;
    form.dataset.state = 'opening-soon';
    return;
  }

  form.action = cfg.action;
  form.querySelector('[name=email]').name = cfg.emailEntry;
  form.querySelector('[name=use]').name = cfg.useEntry;
  const sink = document.createElement('iframe');
  sink.name = 'wl-sink';
  sink.title = 'Sign-up receipt';
  sink.hidden = true;
  document.body.appendChild(sink);
  form.target = 'wl-sink';
  let sent = false;
  form.addEventListener('submit', () => { sent = true; });
  sink.addEventListener('load', () => {
    if (!sent) return;
    sent = false;
    form.querySelector('.wl-fields').hidden = true;
    showDownload();
    done.hidden = false;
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
