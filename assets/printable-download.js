/*
  TelemetryDeck "printable-download" signal for keepquiet.app.

  Loaded only by the guides that offer a printable
  (attention-getters-for-classroom.html, quiet-classroom-games.html,
  quiet-critters.html). It does not
  touch appstore-click.js, which keeps sending its own signal on every page.

  One signal per click on a download link of a printable. Such a link carries
  data-printable with one of the fixed names in FILES. Payload { file, page }:
  two fixed values, nothing from the URL, no referrer, nothing personal. A
  name outside the list is sent as "unknown".

  - The link has the download attribute, so the page stays open. If the SDK
    fails to load, nothing is sent and the link keeps working as a plain link.
  - Cookieless: clientUser is a random value per page load, never stored.
  - Known bots and automated browsers send nothing; ?test=1, localhost and
    file: = TelemetryDeck test mode (same rules as appstore-click.js).
*/
(function () {
  var APP_ID = '43A2ECAF-E4DA-4440-B847-7A1FCE01600C';
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@telemetrydeck/sdk@2.0.4/dist/telemetrydeck.js';
  var FILES = { 'attention-getters-cheat-sheet': 1, 'silent-ball-rules': 1, 'quiet-critters-poem': 1 };
  var td = null;

  function pageSlug() {
    var guide = location.pathname.match(/\/guides\/([a-z0-9-]+)\.html$/);
    return guide ? 'guide-' + guide[1] : 'other';
  }

  function randomId() {
    try {
      if (crypto && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) {}
    return String(Date.now()) + '-' + Math.random().toString(36).slice(2);
  }

  function isBot() {
    var ua = '';
    try { if (navigator.webdriver === true) return true; ua = String(navigator.userAgent || ''); } catch (e) {}
    return (/bot\b|crawl|spider|headless|lighthouse|inspectiontool|webindexer|PTST\//i.test(ua)) && !/cubot/i.test(ua);
  }
  if (isBot()) return;

  function isTestMode() {
    try { if (new URLSearchParams(location.search).get('test') === '1') return true; } catch (e) {}
    return /^localhost$|^127(\.\d+){0,2}\.\d+$|^\[::1?]$/.test(location.hostname) ||
      location.protocol === 'file:';
  }

  try {
    import(SDK_URL).then(function (mod) {
      var TelemetryDeck = mod.default;
      var instance = new TelemetryDeck({
        appID: APP_ID,
        clientUser: randomId(),
        testMode: isTestMode()
      });
      // Same request as the SDK's own _post (pinned 2.0.4), plus keepalive so
      // the POST is finished even if the PDF opens in the same tab (iOS Safari).
      instance._post = function (body) {
        return fetch(instance.target, {
          method: 'POST',
          mode: 'cors',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
      };
      td = instance;
    }).catch(function () { /* SDK unavailable: the link still works, no signal */ });
  } catch (e) { /* dynamic import unsupported: same fallback */ }

  document.addEventListener('click', function (ev) {
    var target = ev.target;
    if (!target || !target.closest || !td) return;
    var link = target.closest('a[data-printable]');
    if (!link) return;
    var name = link.getAttribute('data-printable') || '';
    try {
      td.signal('printable-download', {
        file: FILES.hasOwnProperty(name) ? name : 'unknown',
        page: pageSlug()
      }).catch(function () {});
    } catch (e) {}
  });
})();
