// @flow site/try-waitlist (waitlist)
// Shared by the try page and the join page. Posts one sign-up to the online-clients Worker (waitlist.config.js).
// Sends only what the Worker stores: email, use_for, screen size, language, time zone, referring page, page URL.
// Country, city, device type, OS and browser are worked out by the Worker; no cookie, no ID, no IP from here.
(() => {
  const cfg = window.BROMAN_WAITLIST || {};
  const ready = !!cfg.endpoint && !cfg.endpoint.includes('PLACEHOLDER');
  // text/plain keeps this a simple cross-site request (no preflight); the Worker reads the body as JSON.
  const send = (email, useFor) => fetch(cfg.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({
      email,
      use_for: useFor || '',
      screen_size: screen.width + 'x' + screen.height,
      language: navigator.language || '',
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      referrer: document.referrer,
      page_url: location.href,
    }),
  }).then((r) => r.ok, () => false);
  window.BROMAN_WAITLIST_SEND = { ready, send };
})();
