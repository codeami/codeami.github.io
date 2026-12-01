/* Client-side helper for the unlisted founder pilot signup & waiver page.
   Posts nowhere, stores nothing, makes zero network requests. */
(function () {
  const nameInput = document.getElementById('founderName');
  const agreeCheck = document.getElementById('agreeCheck');
  const afterAgree = document.getElementById('afterAgree');
  const waReplyText = document.getElementById('waReplyText');
  const copyStatus = document.getElementById('copyStatus');

  if (!agreeCheck || !afterAgree || !waReplyText) return;

  function buildReply() {
    const raw = nameInput ? nameInput.value.trim() : '';
    const who = raw || '<your name>';
    return 'I agree to the Broman pilot terms - ' + who;
  }

  function sync() {
    waReplyText.textContent = buildReply();
    afterAgree.hidden = !agreeCheck.checked;
  }

  async function copyText(text, btn, label) {
    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.className = 'st-clip-tmp';
      document.body.appendChild(area);
      area.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      document.body.removeChild(area);
    }
    const prev = btn.textContent;
    btn.textContent = copied ? 'Copied' : 'Select & copy';
    if (copyStatus) {
      copyStatus.textContent = copied ? label + ' copied to clipboard.' : 'Select the text and press Command+C.';
    }
    setTimeout(function () {
      btn.textContent = prev;
    }, 1800);
  }

  agreeCheck.addEventListener('change', sync);
  if (nameInput) nameInput.addEventListener('input', sync);

  document.querySelectorAll('[data-copy-target]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const id = btn.getAttribute('data-copy-target');
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      const label = btn.getAttribute('data-copy-label') || 'Text';
      copyText(el.textContent.trim(), btn, label);
    });
  });

  sync();
})();
