/*
  Keep Quiet – free online classroom noise meter (keepquiet.app)
  Plain JS, no framework, no build step. Phase 2, tool 1.
  Layout and controls follow the iOS app (see GEO-LOG 2026-10-18 UI inventory).

  How it works
  - Microphone → getUserMedia → AudioContext → AnalyserNode → RMS of the
    time-domain signal → smoothed loudness 0–100 (internal only; no decibel
    numbers are shown anywhere, the dial and bar carry no text).
  - 3 levels: 0–40 = state 1 (cat happy / park), 40–75 = state 2 (cat sad /
    street), 75–100 = state 3 (ears covered / airport). Going up is instant,
    going down waits ~1 s below the threshold (hysteresis). The sensitivity
    slider scales the loudness (= scaling all thresholds); saved in localStorage.
  - Indicator: speedometer dial (default) or bar with a diamond marker, like
    the app; never both. Saved in localStorage.
  - Privacy: audio never leaves the device — sound is analysed in the
    browser, nothing is recorded, stored or sent. The only network calls are
    TelemetryDeck counts (tool-start, tool-session, tool-minutes, visit, pro-view, pro-click,
    setting-change, mic-error, mic-switch, fullscreen, timer-set, timer-start, timer-done, timer-cancel, about-shown,
    about-place, about-help, about-dismiss) with no audio, no IDs and no free text — every value is a bucketed string. Every signal also
    carries device (desktop|chromebook|tablet|phone) and inapp (yes|no); known bots send nothing.
  - AudioContext is created and resumed only inside the first play click (iPad Safari;
    ensureAudioContext()). AGC / noise suppression / echo cancellation are off so the meter
    reflects the room, not the browser's voice processing.
  - Quiet-time timer (2026-11-07, bound to the meter since 2026-11-09, inspired by the app): a
    top-right button opens a sheet (presets 1–30 min or a custom 1–90 min, last length in
    localStorage kq-nm-timer-seconds); Save shows a white pill under the top row (m:ss, shrinking
    bar, ↻ restart, ✕ close). The timer counts ONLY while the meter runs: none → set (waiting, full
    length shown) → running → paused (meter paused: remaining frozen, ⏸ glyph) → done. Target
    timestamp + 250 ms interval, re-rendered on visibilitychange so background throttling cannot
    drift. At 0:00 the meter pauses through the same path as the Pause button (mic released, wake
    lock released, Resume shown, settings panel as after a manual pause) and the pill turns red with
    an empty bar — the colour change is the signal, there is no sound (chime removed 2026-11-09,
    backlog in GEO-PLAN). ↻ after 0:00 = full length in the waiting state; Resume starts the count.
    The timer sheet and the settings panel never show at the same time.

  Markup contract (tool-test.html; index.html uses the same block):
    <div id="noise-meter" class="nm is-fresh" data-assets="assets/tool/">   ← is-fresh until the first successful start
      <div class="nm-stage">                              ← goes fullscreen
        <div class="nm-scenes"><picture class="nm-scene is-active" data-level="1">…city-1…</picture></div>
        <div class="nm-chars"><picture class="nm-char is-active" data-state="1">…cat-1…</picture></div>
        <div class="nm-indicator"><svg class="nm-dial">…<g class="nm-needle">…</g></svg></div>
        <p class="nm-msg" role="status"></p>
        <div class="nm-overlay">
          <div class="nm-stack">                        ← fresh: text column left (≥ 700 px), cat + dial stay centred; paused: just the pill
            <h1><span class="kicker">…</span> <span class="big">…</span></h1>   ← the page's heading; .sr-only once started
            <button class="nm-start" type="button">▶ Start</button>   ← "▶ Resume" after a pause
          </div>
          <p class="nm-privacy"><a href="#faq-record">🔒 Privacy: …</a></p>   ← hidden once started
        </div>                                            ← tint + stack; faded out while running
        <div class="nm-bottom"><button class="nm-play" type="button" aria-label="Pause">…pause icon…</button></div>   ← shown only while running
      </div>
      <div class="nm-microw"></div>                       ← mic selector row, filled by this script
    </div>
  This script adds: the fullscreen button (top-left; pill "Fullscreen" in fresh/paused, round icon while
  running; where the Fullscreen API is missing it toggles an "expanded" mode: stage fixed over the page,
  body scroll locked, Escape/back exits, one-time Home-Screen hint), the top-right row .nm-tr with the
  "⏱ Timer" button (every state; same pill/round look as Fullscreen, icon only ≤ 560 px) and the "🎨 Style" pill
  (every state, same rules as Timer: toggles the settings panel — before the first start without starting;
  Microphone / Sensitivity show "Available after Start" until then; while running it opens the panel over
  the running meter; ×, Escape (before the first start) or the pill again closes it), the timer sheet and pill
  (below), the settings panel
  (Character, Background, Indicator, Microphone, Sensitivity — right side,
  bottom sheet under 700 px; shown while paused, hidden while running), the bar indicator, and the mic row.
  Only cat-1 + city-1 are in the HTML (first paint). States 2–3 and scene
  levels 2–3 are added as <picture> elements after start, so the browser
  picks WebP or the fallback itself — PNG/JPEG fallbacks are never preloaded
  by hand. Thumbnails are created only when the settings sheet first opens.

  Quiet-time timer markup (all built by this script, inside .nm-stage):
    <div class="nm-tr">                                   ← top-right row (flex): Timer, then Style
      <button class="nm-fs nm-timer" aria-label="Quiet-time timer" aria-controls="nm-timer-sheet" aria-expanded="false">⏱ <span class="nm-fs-text">Timer</span></button>
      <button class="nm-fs nm-style" aria-controls="nm-panel" aria-expanded="false">🎨 <span class="nm-fs-text">Style</span></button>   ← every state; toggles the settings panel
    </div>
    <div class="nm-tsheet" id="nm-timer-sheet" role="dialog" aria-label="Timer" hidden>   ← looks like the settings sheet, z 7
      <button class="nm-sheet-close" aria-label="Close timer settings">×</button>   ← same grey round × as the settings sheet, same corner
      <h3 class="nm-h">Timer</h3>
      <div class="nm-tchips" role="radiogroup" aria-label="Minutes"><button class="nm-tchip" role="radio" aria-checked="true" data-min="5">5 min</button> …1, 2, 3, 5, 10, 15, 20, 30 (4-column grid; arrow keys move and select)</div>
      <label class="nm-tcustom">Custom <input class="nm-tinput" type="number" min="1" max="90" placeholder="e.g. 45" aria-describedby="nm-timer-hint"> min</label>
      <p class="nm-thint" id="nm-timer-hint">1–90 minutes</p>
      <button class="nm-pill nm-tsave">Save</button>   ← disabled while Custom is out of 1–90; Save = set the timer, close, focus back on the Timer button
      <button class="nm-tremove" hidden>Remove timer</button>   ← text link under Save, only while a timer exists: same as the pill's ✕, closes the sheet
    </div>
    <div class="nm-tpill" role="group" aria-label="Quiet-time timer">   ← while a timer exists (root .is-timer); .is-waiting (set), .is-paused (aria-label "Timer paused"), .is-done (red, bar empty, meter paused); root .is-timer-running = green ring, .is-timer-set (set/paused) = amber ring on the Timer button
      <span class="nm-tpause" aria-hidden="true">⏸</span>   ← shown in .is-paused only
      <span class="nm-ttime" aria-hidden="true">5:00</span><span class="sr-only" aria-live="polite">5 minutes left</span>   ← live text only while running: full minutes, last 10 s, 0:00
      <span class="nm-tbar"><span class="nm-tfill" style="width:100%"></span></span>
      <button class="nm-tbtn nm-trestart" aria-label="Restart timer">↻</button><button class="nm-tbtn nm-tclose" aria-label="Close timer">✕</button>   ← display:none while the timer counts (root .is-timer-running); shown in set / paused / done
    </div>
    While either sheet is open (root .is-timer-open or .is-panel-open) the top-right row .nm-tr is visibility:hidden (it
    showed through the sheet's translucent header); the sheets' × takes the focus when Style opens the panel.
  Timer signals: timer-set {seconds: "<exact length>"} (Save), timer-start {seconds} (the first time this timer
  begins counting; again after ↻ from 0:00), timer-done {}, timer-cancel {remaining: tool-session minute bucket}
  (✕ or "Remove timer" in the sheet, unless done). ↻ while running / waiting and Save replacing a timer send no cancel.

  Stage height: --nm-above (px above the stage: the site header) is measured on
  load/resize and set on the root; CSS makes the stage max(480px, 100svh - that).
  Every signal is also dispatched as a "kq:signal" CustomEvent on the root
  (detail {type, payload}) so tool-test.html can log it.

  Optional page hooks:
    #pro-card                 → the price card of the pricing section (index.html) or the test
                                stand-in (tool-test.html); pro-view is sent once when ≥ 50 % visible
    [data-kq-interest]        → "I'm interested" button on the card below the fold: counted
                                pro-click {item:"interest", from:"card"}, then shows [data-kq-interest-thanks]
    body[data-td-test="1"]    → TelemetryDeck test mode (used by tool-test.html)
    ?test=1 in the URL        → TelemetryDeck test mode on any page (live checks without
                                polluting the data; appstore-click.js honours it too)
    details[id] + URL hash   → a <details> targeted by the hash (e.g. the overlay's privacy
                                link → #faq-record) is opened on load and on hashchange

  Unlock (UNLOCK-PLAN.md § 3.4, worker/README.md § 8; UI and texts live in unlock.js):
    - lock badges stay here; "key stored?" = localStorage kq-license (in-memory fallback when
      storage throws) or the FREE_UNTIL window; no network call on load, ever.
    - unlock.js?v=UNLOCK_V is imported lazily: when the panel first opens, at init when
      window.__kqUnlock exists (set by the inline head script from ?unlock= / ?k=) or a key is
      stored, or on the first interaction with #pro-card below the fold. It receives
      window.__kqTool (signal, el, button, storage, panel hooks) and owns the unlock UI: a
      centred modal <dialog> (decided 2026-11-02) plus the panel entry (.nm-unlock-line:
      locked → --nm-unlock two-line button "Unlock all 8 characters + 5 backgrounds / $19.99
      one-time" straight to /checkout, caption, "Already unlocked? Restore" link, and a compact
      sticky copy at the bottom of the panel (.nm-unlock-sticky) while it is scrolled away; unlocked → "✓ Unlocked · KQ-••••-••••-1234 Show ·
      Manage"; free window → "free until <date> · Restore"). Browsers without showModal get
      the dialog content as a card in the panel (.nm-unlock, the old slot).
    - body[data-kq-unlock-gate] (tool-test.html): the unlock UI renders only when
      localStorage kq-dev === "1" (set by tool-test.html?dev=1); otherwise the page behaves
      exactly as today (interest card, no price).
    - a locked thumb tap still counts pro-click {item} and opens the short offer dialog
      (unlock-click {from:"thumb"} if its button is pressed); the panel button and the static
      card's button call /checkout directly (from:"panel" / from:"card").
      After unlock the grids are rebuilt without badges and
      any character / background is selectable (selectItem). Every paid character and scene
      reacts in 3 steps like cat/city (§ 5.0, art converted 2026-11-02).
    - FREE_UNTIL (ISO date; empty = off): while today < FREE_UNTIL every browser is unlocked,
      nothing is stored and no /checkout call is made (§ 2.11).

  Free time (docs/free-time-brief.md, 2026-12-03): a browser without a key gets TRIAL_MINUTES of the full set, for
  the lifetime of that browser. Three states: (1) free time left — every thumb can be selected, the paid ones carry
  a clock mark, no pro-click, no offer; (2) the time reached 0:00 while the meter runs with a paid item — nothing
  changes until the next pause; (3) used up — today's locks. It counts only while the meter runs with a paid
  character or a paid scene. localStorage kq-trial = milliseconds used, kq-trial-end = "1" once the end happened
  (or "late": the end was counted at a page load, its offer is still to come at the next pause — trialLateDialog).
  Not where the unlock UI is off, not with a key, not inside a FREE_UNTIL window. isUnlocked() does NOT include the
  free time (price card, panel line and unlock.js keep offering the unlock); canUsePaid() does.
*/
(function () {
  'use strict';

  var root = document.getElementById('noise-meter');
  if (!root) return;

  /* ---------- configuration ---------- */
  var ASSETS = root.getAttribute('data-assets') || 'assets/tool/';
  var THRESH_UP = [40, 75];          // level 1→2 at 40, 2→3 at 75 (0–100 scale)
  var DOWN_MARGIN = 3;               // must drop this far below a threshold …
  var DOWN_HOLD_MS = 1000;           // … for this long before going down a level
  var ATTACK = 0.5, RELEASE = 0.08;  // smoothing per frame (fast up, slow down)
  var DB_FLOOR = -60, DB_SPAN = 45;  // internal: -60 dBFS → 0, -15 dBFS → 100
  var NEEDLE_MIN = -100, NEEDLE_MAX = 100;   // degrees, matches the arc in the SVG
  var STEP_POS = [0, 20, 57, 88];    // reduced motion: one fixed position per level
  var LS_SENS = 'kq-nm-sensitivity', LS_MIC = 'kq-nm-mic', LS_IND = 'kq-nm-indicator', LS_FEEDBACK = 'kq-feedback', LS_FS_HINT = 'kq-fs-hint';
  var LS_VISITS = 'kq-visits', LS_FIRST = 'kq-first-seen', LS_ABOUT = 'kq-about';
  var LS_LICENSE = 'kq-license', LS_DEV = 'kq-dev';
  var LS_TIMER = 'kq-nm-timer-seconds';
  var LS_TRIAL = 'kq-trial', LS_TRIAL_END = 'kq-trial-end';
  var TRIAL_MINUTES = 20;            // free time with the full set for a browser without a key (minutes of use); change it here only
  var TIMER_PRESETS = [1, 2, 3, 5, 10, 15, 20, 30], TIMER_MAX_MIN = 90, TIMER_DEFAULT = 300;   // minutes / seconds
  var FREE_UNTIL = '';               // e.g. '2026-12-31': all characters and backgrounds free until then (UNLOCK-PLAN § 2.11); '' = off
  var UNLOCK_V = '20261211a';        // ?v= of unlock.js — bump with every change to unlock.js
  var STYLE_FACES = true;            // three faces of locked characters in the Style pill for visitors without a key; false = the 🎨 for everyone (one deploy switches it off)

  // Names are used ONLY in alt / aria-label text, never as visible labels.
  var CHARACTERS = [
    { id: 'cat', free: true, states: 3, name: 'Cat' },
    { id: 'dog', states: 3, name: 'Dog' }, { id: 'crocodile', states: 3, name: 'Crocodile' },
    { id: 'squirrel', states: 3, name: 'Squirrel' }, { id: 'tiger', states: 3, name: 'Tiger' },
    { id: 'parrot', states: 3, name: 'Parrot' }, { id: 'owl', states: 3, name: 'Owl' }, { id: 'robot', states: 3, name: 'Robot' }
  ];
  var SCENES = [
    { id: 'city', free: true, levels: 3, name: 'City' },
    { id: 'beach', levels: 3, name: 'Beach' }, { id: 'ice', levels: 3, name: 'Ice and mountains' },
    { id: 'space', levels: 3, name: 'Earth and space' }, { id: 'forest', levels: 3, name: 'Forest' }
  ];
  var JPEG_FIRST = { 'city-2': true, 'city-3': true, 'ice-3': true };   // grain: JPEG smaller than WebP
  var STATE_ALT = ['', 'happy', 'sad, ears down', 'eyes shut, paws on ears'];
  var LEVEL_TEXT = ['', 'Quiet', 'Getting loud', 'Too loud'];

  var ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.52.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="5" height="17" rx="1.6"/><rect x="14" y="3.5" width="5" height="17" rx="1.6"/></svg>',
    full: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    timer: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.6 2M9.5 2.5h5M12 2.5V6M18.6 7.2l1.4-1.4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    miniBar: '<svg viewBox="0 0 120 56" aria-hidden="true"><defs><linearGradient id="nm-gb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3ABF5A"/><stop offset=".45" stop-color="#F2D22B"/><stop offset=".72" stop-color="#F58A2A"/><stop offset="1" stop-color="#F0423B"/></linearGradient></defs><rect x="6" y="10" width="108" height="36" rx="10" fill="url(#nm-gb)"/><rect x="50" y="18" width="20" height="20" rx="4" fill="#fff" transform="rotate(45 60 28)"/></svg>',
    miniDial: '<svg viewBox="0 0 120 70" aria-hidden="true"><defs><linearGradient id="nm-gd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3ABF5A"/><stop offset=".45" stop-color="#F2D22B"/><stop offset=".72" stop-color="#F58A2A"/><stop offset="1" stop-color="#F0423B"/></linearGradient></defs><path d="M20 58A42 42 0 1 1 100 58" fill="none" stroke="url(#nm-gd)" stroke-width="13" stroke-linecap="round"/><g transform="rotate(60 60 58)"><line x1="60" y1="58" x2="60" y2="30" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/><path d="M60 22l-5 10h10z" fill="#fff"/><circle cx="60" cy="58" r="3.5" fill="#fff"/></g></svg>'
  };

  /* ---------- DOM ---------- */
  var stage = root.querySelector('.nm-stage');
  var scenesBox = root.querySelector('.nm-scenes');
  var charsBox = root.querySelector('.nm-chars');
  var indicator = root.querySelector('.nm-indicator');
  var needle = root.querySelector('.nm-needle');
  var msg = root.querySelector('.nm-msg');
  var playBtn = root.querySelector('.nm-play');
  var startBtn = root.querySelector('.nm-start');
  var stackH1 = root.querySelector('.nm-stack h1');
  var everStarted = false;
  var micRow = root.querySelector('.nm-microw');

  var reducedMotion = false;
  try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  if (reducedMotion) root.classList.add('nm-reduced');

  // localStorage with an in-memory fallback (README § 8.2): when storage throws, values live for this page's lifetime
  var mem = {};
  function lsGet(k) {
    try { var v = localStorage.getItem(k); if (v !== null) return v; } catch (e) {}
    return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
  }
  function lsSet(k, v) { mem[k] = String(v); try { localStorage.setItem(k, String(v)); } catch (e) {} }
  function lsDel(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) {} }

  /* ---------- unlock: gate, key check, free window (no network) ---------- */
  function unlockActive() {   // tool-test.html: only with the kq-dev flag; every other page: always
    if (document.body && document.body.hasAttribute('data-kq-unlock-gate')) return lsGet(LS_DEV) === '1';
    return true;
  }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function freeWindow() { return !!FREE_UNTIL && todayISO() < FREE_UNTIL; }
  function isUnlocked() { return unlockActive() && (freeWindow() || !!lsGet(LS_LICENSE)); }

  /* ---------- free time: TRIAL_MINUTES of the full set for a browser without a key ---------- */
  // Counted like tool-minutes (a check every 5 s against the clock, a gap of more than 90 s = suspended page, left
  // out), but for the lifetime of the browser: the stored number is read again before every add, so two tabs add
  // into one number. Storage blocked → lsGet / lsSet keep it in memory: the free time then lasts for this page load.
  var TRIAL_MS = TRIAL_MINUTES * 60000, TRIAL_GAP_MS = 90000;
  var trialLast = 0;        // clock time of the last add while the free time is counting; 0 = not counting
  var trialGrace = false;   // state 2: 0:00 was reached while the meter runs with a paid item — until the next pause
  var trialTimer = 0;
  function trialOn() { return unlockActive() && !freeWindow() && !lsGet(LS_LICENSE); }
  function trialUsed() {    // a value that is not a number >= 0 counts as nothing used, and a clean value is written back
    var raw = lsGet(LS_TRIAL);
    if (raw === null) return 0;
    var n = /^\d+(\.\d+)?$/.test(raw) ? parseFloat(raw) : NaN;
    if (!isFinite(n)) { lsSet(LS_TRIAL, '0'); return 0; }
    return n;
  }
  function trialLeftMs() { return Math.max(0, TRIAL_MS - trialUsed()); }
  function canUsePaid() { return isUnlocked() || (trialOn() && (trialGrace || trialLeftMs() > 0)); }   // may a paid character / scene be on the meter?
  function paidOn() { return !findItem(CHARACTERS, current.character).free || !findItem(SCENES, current.scene).free; }
  var TRIAL_STEPS = [5, 10, 15, 20];   // trial-minutes {reached}: each step once per browser, when the stored number crosses it
  var TRIAL_WARM_MS = 120000, trialWarmed = false;   // under 2 minutes left: the end dialog's pictures are fetched ahead
  var trialItem = null;                // the paid item last on the meter: "char-<id>" (a paid character wins) or "scene-<id>"
  function trialItemNow() {
    if (!findItem(CHARACTERS, current.character).free) return 'char-' + current.character;
    if (!findItem(SCENES, current.scene).free) return 'scene-' + current.scene;
    return null;
  }
  // add the time since the last check, then decide whether the free time counts from now on.
  // Signals: trial-start {item} (once per browser: the first time a paid item runs), trial-minutes {reached}
  function trialTick() {
    var now = Date.now();
    if (trialLast) {
      var delta = now - trialLast;
      if (delta > 0 && delta <= TRIAL_GAP_MS) {
        var before = trialUsed(), after = Math.min(TRIAL_MS, Math.round(before + delta));
        lsSet(LS_TRIAL, String(after));
        TRIAL_STEPS.forEach(function (m) { if (before < m * 60000 && after >= m * 60000) signal('trial-minutes', { reached: String(m) }); });
      }
    }
    trialLast = 0;
    if (!trialOn()) trialGrace = false;   // a key arrived (this tab or another one) in state 2: no end flow at the pause
    if (running && trialOn() && paidOn()) {
      trialItem = trialItemNow();
      if (trialLeftMs() > 0) {
        trialLast = now;
        if (trialUsed() === 0) { lsSet(LS_TRIAL, '1'); signal('trial-start', { item: trialItem }); }   // "used > 0" = the free time has started (no third storage key)
        else if (trialLeftMs() < TRIAL_WARM_MS) trialWarm();
      } else trialGrace = true;                        // 0:00 while running: nothing changes until the next pause
    }
    updateTrialLine();
  }
  // trial-end {how: "pause" | "load"}: once per browser (kq-trial-end). true = this call was the one that counted.
  // Stored: "1" = counted and nothing more to show; "late" = counted without its dialog (how "load"), the offer
  // comes at the first pause after that (trialLateDialog). Anything else ("0", nothing) = not ended.
  function trialEnded() { var v = lsGet(LS_TRIAL_END); return v === '1' || v === 'late'; }
  function trialEndOnce(how) {
    if (trialEnded()) return false;
    lsSet(LS_TRIAL_END, how === 'load' ? 'late' : '1');
    signal('trial-end', { how: how });
    return true;
  }
  var trialUrlLoad = !!window.__kqUnlock;   // a ?unlock= / ?k= page load; read here because unlock.js clears the object once it has handled it
  var trialLateItem = null, trialLateWait = false;   // the item of a "load" end this page still knows (other tab, back/forward cache); else the first paid character
  function trialToFree() {   // back to the free set: cat + city on the meter, locks on the thumbs
    selectItem('char', CHARACTERS[0].id); selectItem('scene', SCENES[0].id);
    trialGrace = false;   // (a switch while the meter runs with the time used up would read as state 2)
    refreshGrids();
  }
  // Start: the stored value is read again (another tab may have used the time up) — used up with a paid item
  // selected → the free set, state 3, no dialog (it counts as the "load" case)
  function trialOnStart() {
    trialGrace = false;
    if (trialOn() && paidOn() && trialLeftMs() <= 0) { var it = trialItemNow(); if (trialEndOnce('load')) trialLateItem = it; trialToFree(); }
    if (trialOn() && lsGet(LS_TRIAL_END) === 'late') warmOffer();   // the late offer comes at this session's pause: its pictures
    trialTick();
    clearInterval(trialTimer);
    trialTimer = setInterval(trialTick, 5000);
  }
  // Pause (button, timer end, microphone ended, redirect to the checkout): the time up to now is added; after 0:00
  // this pause is the end of the free time: the free set, the locks, trial-end {how:"pause"} and the end dialog — once
  // per browser (a second tab gets the free set only). No dialog before the redirect to the checkout. Not when the
  // page closes (end "leave"): the next load is state 3 and counts as "load".
  function trialOnStop(end) {
    clearInterval(trialTimer); trialTimer = 0;
    trialLast = 0;
    if (!trialOn()) trialGrace = false;
    if (trialGrace && end !== 'leave') {
      trialGrace = false;
      var owed = lsGet(LS_TRIAL_END) === 'late';   // another tab counted the end at its load while this one still ran: this pause shows the offer, with its own item
      var first = trialEndOnce('pause');
      if (owed && end === 'checkout') lsSet(LS_TRIAL_END, '1');   // on the way to the checkout: nothing more to show
      if (owed) trialLateItem = trialItem;   // if its dialog cannot open now, the late offer of a later pause keeps the item
      trialToFree();
      warmOffer();   // the locks are back: the offer dialog's pictures
      if ((first || owed) && end !== 'checkout') trialEndDialog(owed);
    } else if (end !== 'leave' && end !== 'checkout' && !trialUrlLoad && trialOn() && lsGet(LS_TRIAL_END) === 'late') trialLateDialog();   // not on a Stripe return / ?k= load: that load has its own dialog
    updateTrialLine();
  }
  // the late offer: the end was counted without a dialog (page closed while the meter ran, then a load) — the same end
  // dialog once, at the first pause after that (unlock.js showTrialLate: dialog-open {from:"trial-late"}). "1" is written
  // only when it really opens, and the value is read again right before (a second tab, a key that arrived). Not over a
  // dialog that is already open (a timer end while the visitor types a key): it stays "late" for the next pause
  function dialogOpenNow() { try { return !!document.querySelector('dialog[open]'); } catch (e) { return false; } }
  function trialLateDialog() {
    var item = trialLateItem || 'char-' + firstPaid(CHARACTERS).id;
    var open = function () {
      loadUnlock().then(function (ui) {
        if (!ui || !ui.showTrialLate || !trialOn() || lsGet(LS_TRIAL_END) !== 'late' || dialogOpenNow()) return;
        lsSet(LS_TRIAL_END, '1');
        ui.showTrialLate(item);
      });
    };
    if (!document.hidden) { open(); return; }
    if (trialLateWait) return;
    trialLateWait = true;
    var onVis = function () { if (document.hidden) return; document.removeEventListener('visibilitychange', onVis); trialLateWait = false; open(); };
    document.addEventListener('visibilitychange', onVis);
  }
  // the end dialog (unlock.js showTrialEnd: dialog-open {from:"trial-end"}); a pause in a hidden tab waits until the
  // tab is visible again
  // owed: the end was counted "late" by another tab — "1" is written when the dialog opens, and only one tab shows it
  function trialEndDialog(owed) {
    var item = trialItem;
    var open = function () {
      loadUnlock().then(function (ui) {
        if (!ui || !ui.showTrialEnd || lsGet(LS_LICENSE)) return;
        if (owed) { if (lsGet(LS_TRIAL_END) !== 'late' || dialogOpenNow()) return; lsSet(LS_TRIAL_END, '1'); }
        ui.showTrialEnd(item);
      });
    };
    if (!document.hidden) { open(); return; }
    var onVis = function () { if (document.hidden) return; document.removeEventListener('visibilitychange', onVis); open(); };
    document.addEventListener('visibilitychange', onVis);
  }
  function trialWarm() {   // once per page load, primary files only, not with Save-Data
    if (trialWarmed) return;
    trialWarmed = true;
    var c = navigator.connection;
    if (c && c.saveData) return;
    var files = itemWarmFiles(trialItem);
    var go = function () { warmFiles(files); };
    if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 2000 }); else setTimeout(go, 300);
  }
  function trialParam() {   // tool-start {trial}: none (never used a paid item) | active | used | key | off (unlock UI off or FREE_UNTIL window)
    if (!trialOn()) return unlockActive() && !freeWindow() && lsGet(LS_LICENSE) ? 'key' : 'off';
    return trialUsed() === 0 ? 'none' : (trialLeftMs() > 0 ? 'active' : 'used');
  }
  // another tab changed the counter (or a key arrived there): thumbs and selection follow; a running meter keeps its
  // picture until the pause (trialTick sets state 2)
  // a page restored from the back/forward cache after it was left in state 2: the load rule (no dialog)
  window.addEventListener('pageshow', function (e) {
    if (!e || !e.persisted || running) return;
    trialGrace = false;
    if (trialOn() && trialLeftMs() <= 0) { var it = trialItem || trialItemNow(); if (trialEndOnce('load')) trialLateItem = it; if (paidOn()) trialToFree(); else refreshGrids(); }
    updateTrialLine();
  });
  window.addEventListener('storage', function (e) {
    if (e && e.key && e.key !== LS_TRIAL && e.key !== LS_TRIAL_END && e.key !== LS_LICENSE) return;
    if (running) { trialTick(); return; }
    if (paidOn() && !canUsePaid()) trialToFree(); else refreshGrids();
  });

  /* ---------- free time: the countdown line (top row of the stage) and the panel caption ---------- */
  // Shown while a paid character / scene is selected and time is left (counting only while the meter runs), and in
  // state 2 ("Free trial of the full set ended") until the pause. Never over cat + city. It sits between Fullscreen and Timer + Style,
  // 44 px high, in the widest form that fits the room: full text → short (clock, time, "Unlock") → time only → hidden
  // (phones with the sheet open, a paused phone with the Fullscreen pill's text). No animation, no colour change.
  // The button starts the checkout (unlock.js trialCheckout → unlock-click {from:"trial"}); its price comes from
  // unlock.js (PRICE_LABEL) once that file is loaded. Not in the critical CSS, no image.
  var trialLine = null, trialTime = null, trialBtnLong = null, trialLive = null, trialRight = null;
  var trialCap = null, trialCapText = null, trialClock = 0, trialLabel = '', trialAsked = false;
  function fmtLeft(ms) { var sec = Math.ceil(ms / 1000); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
  function trialLeftNow() {   // the stored number minus the seconds since the last add
    var left = trialLeftMs();
    if (trialLast) { var d = Date.now() - trialLast; if (d > 0 && d <= TRIAL_GAP_MS) left -= d; }
    return Math.max(0, left);
  }
  function buildTrialLine() {
    trialLine = el('div', 'nm-trial'); trialLine.hidden = true; trialLine.setAttribute('role', 'group');
    var text = el('span', 'nm-trial-text'); text.setAttribute('aria-hidden', 'true');
    text.appendChild(el('span', 'nm-trial-ico', ICON.clock));
    var count = el('span', 'nm-trial-count');
    count.appendChild(el('span', 'nm-trial-long', 'Free trial of the full set: '));
    trialTime = el('span', 'nm-trial-time', '');
    count.appendChild(trialTime);
    count.appendChild(el('span', 'nm-trial-long', ' left'));
    var over = el('span', 'nm-trial-end');
    over.appendChild(el('span', 'nm-trial-long', 'Free trial of the full set ended'));
    over.appendChild(el('span', 'nm-trial-short', 'Ended'));
    text.appendChild(count); text.appendChild(over);
    var btn = button('nm-trial-btn', '', '');
    trialBtnLong = el('span', 'nm-trial-long', 'Unlock all');
    btn.appendChild(trialBtnLong);
    btn.appendChild(el('span', 'nm-trial-short', 'Unlock'));
    btn.addEventListener('click', function () { loadUnlock().then(function (ui) { if (ui && ui.trialCheckout) ui.trialCheckout(); }); });
    trialLive = el('span', 'sr-only'); trialLive.setAttribute('aria-live', 'polite');
    trialLine.appendChild(text); trialLine.appendChild(btn); trialLine.appendChild(trialLive);
    stage.insertBefore(trialLine, trialRight);   // keyboard order as on screen: Fullscreen, this line, Timer, Style
    try { new MutationObserver(function () { updateTrialLine(); }).observe(root, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}   // panel, timer sheet, running, fullscreen: the room changes
    window.addEventListener('resize', updateTrialLine);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateTrialLine).catch(function () {});
  }
  function updateTrialLine() {
    if (!trialLine) return;
    var on = trialOn(), over = trialGrace, want = on && paidOn() && (over || trialLeftMs() > 0);   // never over cat + city, also not in state 2
    var left = trialLeftNow();
    if (want && !over && trialLast && left <= 0) { trialTick(); return; }   // 0:00 between two checks: state 2 at once
    if (trialLast && !trialClock) trialClock = setInterval(updateTrialLine, 1000);
    if (!trialLast && trialClock) { clearInterval(trialClock); trialClock = 0; }
    var t = fmtLeft(left);
    if (trialCap) {   // panel caption: what the clock marks mean, and the time left (also over cat + city)
      var capOn = on && (over || trialLeftMs() > 0);
      trialCap.hidden = !capOn;
      if (capOn) trialCapText.textContent = over ? 'Free trial ended' : 'Free trial \u2014 ' + t + ' left';
    }
    if (!want) { trialLine.hidden = true; trialLabel = ''; return; }
    trialLine.classList.toggle('is-over', over);
    trialTime.textContent = t;
    var mins = Math.round(left / 60000);
    var label = over ? 'Free trial ended' : 'Free trial of all characters and backgrounds: ' + (left < 60000 ? 'less than a minute' : 'about ' + mins + (mins === 1 ? ' minute' : ' minutes')) + ' left';
    if (label !== trialLabel) {   // screen readers: the label moves once a minute; one polite announcement at the end
      trialLabel = label;
      trialLine.setAttribute('aria-label', label);
      trialLive.textContent = over ? label : '';
    }
    if (unlockUI && unlockUI.trialLabel) trialBtnLong.textContent = unlockUI.trialLabel;
    else if (!trialAsked) { trialAsked = true; loadUnlock().then(updateTrialLine); }
    fitTrialLine();
  }
  function fitTrialLine() {
    var sr = stage.getBoundingClientRect(), W = sr.width;
    trialLine.hidden = false;
    trialLine.classList.remove('is-short', 'is-mini');
    if (!W || !fsBtn || !trialRight) return;   // no layout (tests): the full form
    var sheet = root.classList.contains('is-panel-open') || root.classList.contains('is-timer-open');
    if (sheet && W < 700) { trialLine.hidden = true; return; }   // the sheet covers the stage
    var L = fsBtn.getBoundingClientRect().right - sr.left + 8;
    var R = sheet ? W - Math.min(340, W * .85) - 12 : trialRight.getBoundingClientRect().left - sr.left - 8;
    var forms = ['', 'is-short', 'is-mini'], w = 0, fit = false;
    for (var i = 0; i < forms.length && !fit; i++) {
      trialLine.classList.remove('is-short', 'is-mini');
      if (forms[i]) trialLine.classList.add(forms[i]);
      w = trialLine.offsetWidth;
      fit = w <= R - L;
    }
    if (!fit) { trialLine.hidden = true; return; }
    trialLine.style.left = Math.round(Math.max(L, Math.min(W / 2 - w / 2, R - w))) + 'px';   // the stage's centre when it fits there
  }

  /* ---------- TelemetryDeck (same SDK + request as assets/appstore-click.js) ---------- */
  var APP_ID = '43A2ECAF-E4DA-4440-B847-7A1FCE01600C';
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@telemetrydeck/sdk@2.0.4/dist/telemetrydeck.js';
  var td = null, tdQueue = [];
  function pageSlug() {
    var explicit = document.body && document.body.getAttribute('data-td-page');
    if (explicit) return explicit;
    var path = location.pathname.replace(/\/index\.html$/, '/');
    if (path === '' || path === '/') return 'home';
    var name = path.replace(/^.*\//, '').replace(/\.html$/, '');
    return name || 'home';
  }
  function referrerHost() { try { return document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { return ''; } }
  function source() {
    var utm = '';
    try { utm = new URLSearchParams(location.search).get('utm_source') || ''; } catch (e) {}
    if (utm) return utm.toLowerCase().slice(0, 100);
    var host = referrerHost();
    if (host && host !== location.hostname) return host;
    return 'none';
  }
  function randomId() {
    try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return String(Date.now()) + '-' + Math.random().toString(36).slice(2);
  }
  // Coarse device class + in-app browser flag on every signal (2026-11-21): fixed words only, nothing of the user-agent
  // string itself is sent. iPadOS Safari reports a Mac user agent, so a Mac with a touch screen counts as a tablet.
  var UA = '';
  try { UA = String(navigator.userAgent || ''); } catch (e) {}
  function deviceKind() {
    var touch = 0;
    try { touch = navigator.maxTouchPoints || 0; } catch (e) {}
    if (/iPad/.test(UA) || (/Macintosh/.test(UA) && touch > 1)) return 'tablet';
    if (/iPhone|iPod/.test(UA)) return 'phone';
    if (/Android/.test(UA)) return /Mobile/.test(UA) ? 'phone' : 'tablet';
    if (/CrOS/.test(UA)) return 'chromebook';
    if (/Silk|Kindle|Tablet/.test(UA)) return 'tablet';
    if (/Mobi|Windows Phone/.test(UA)) return 'phone';
    if (/Linux/.test(UA) && touch > 1) return 'tablet';   // Android tablets ask for the desktop site: "X11; Linux", no "Android"
    return 'desktop';
  }
  function inAppBrowser() {   // web views of other apps: the microphone often does not work there
    return /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|Snapchat|MicroMessenger|Line\/|GSA\/|Pinterest|LinkedInApp|; wv\)/.test(UA);
  }
  // Known bots and automated browsers render the page too: they send no signal (kq:signal events still fire for tests)
  function isBot() {
    try { if (navigator.webdriver === true) return true; } catch (e) {}
    return (/bot\b|crawl|spider|headless|lighthouse|inspectiontool|webindexer|PTST\//i.test(UA)) && !/cubot/i.test(UA);
  }
  var DEVICE = deviceKind(), INAPP = inAppBrowser() ? 'yes' : 'no', BOT = isBot();
  // Test mode across the Stripe return (2026-11-13): the Worker's return URL carries no ?test=1, so unlock.js stores
  // sessionStorage kq-test-return = "1" just before the redirect when the page was in test mode. Read once here, deleted
  // at once, and honoured only on a page load that IS a Stripe return (window.__kqUnlock: session or cancel) — so it
  // lasts for that one page load. Storage blocked = no flag = today's behaviour.
  var SS_TEST_RETURN = 'kq-test-return';
  var testReturn = (function () {
    var v = null;
    try { v = sessionStorage.getItem(SS_TEST_RETURN); sessionStorage.removeItem(SS_TEST_RETURN); } catch (e) {}
    var u = window.__kqUnlock;
    return v === '1' && !!u && (!!u.session || u.cancel === true);
  })();
  function isTestMode() {
    if (testReturn) return true;
    if (document.body && document.body.getAttribute('data-td-test') === '1') return true;
    try { if (new URLSearchParams(location.search).get('test') === '1') return true; } catch (e) {}
    return /^localhost$|^127(\.\d+){0,2}\.\d+$|^\[::1?]$/.test(location.hostname) || location.protocol === 'file:';
  }
  function signal(type, payload) {
    var body = { page: pageSlug(), source: source(), path: location.pathname, tool: 'noise-meter', device: DEVICE, inapp: INAPP };
    for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
    if (BOT) { /* nothing is sent */ }
    else if (td) { try { td.signal(type, body).catch(function () {}); } catch (e) {} }
    else if (tdQueue.length < 20) tdQueue.push([type, body]);
    try { root.dispatchEvent(new CustomEvent('kq:signal', { detail: { type: type, payload: body } })); } catch (e) {}
  }
  if (!BOT) try {
    import(SDK_URL).then(function (mod) {
      var instance = new mod.default({ appID: APP_ID, clientUser: randomId(), testMode: isTestMode() });
      instance._post = function (body) {
        return fetch(instance.target, { method: 'POST', mode: 'cors', keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      };
      td = instance;
      try { instance._build('warm-up', {}).catch(function () {}); } catch (e) {}   // caches the hashed clientUser
      tdQueue.forEach(function (q) { signal(q[0], q[1]); });
      tdQueue = [];
    }).catch(function () { /* no SDK: tool works, nothing counted */ });
  } catch (e) { /* dynamic import unsupported: same */ }

  /* ---------- pictures ---------- */
  // characters: 500 px variant (-500.webp / -500.png) + 1000 px original via srcset; sizes = the character box
  // while running (.nm-char: height 52 % of the stage under 560 px, 64 % above; width = height * 1000/1200)
  var CHAR_SIZES = '(max-width:560px) calc((100vh - 65px) * .433), calc((100vh - 65px) * .533)';
  function makePicture(base, fallbackExt, alt, w, h, cls, jpegFirst, sizes) {
    var pic = document.createElement('picture');
    pic.className = cls;
    var src = document.createElement('source');
    var img = document.createElement('img');
    if (jpegFirst) { src.type = 'image/jpeg'; src.srcset = base + '.jpg'; img.src = base + '.webp'; }
    else if (sizes) {
      src.type = 'image/webp'; src.srcset = base + '-500.webp 500w, ' + base + '.webp 1000w'; src.sizes = sizes;
      img.src = base + '.' + fallbackExt; img.srcset = base + '-500.' + fallbackExt + ' 500w, ' + base + '.' + fallbackExt + ' 1000w'; img.sizes = sizes;
    }
    else { src.type = 'image/webp'; src.srcset = base + '.webp'; img.src = base + '.' + fallbackExt; }
    img.alt = alt; img.width = w; img.height = h; img.decoding = 'async';
    pic.appendChild(src); pic.appendChild(img);
    return pic;
  }

  var current = { character: 'cat', scene: 'city', state: 1 };

  function findItem(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return list[0]; }
  // One file per state. Free items: cat-1 … cat-3, city-1 … city-3. Paid items: state 1 keeps its original name
  // (dog, beach — the files the live page already serves), states 2–3 are dog-2, dog-3, beach-2, beach-3 (§ 5.0).
  function fileKey(item, n) { return item.id + (item.free ? '-' + n : (n > 1 ? '-' + n : '')); }
  function ensureCharState(state) {
    if (charsBox.querySelector('.nm-char[data-state="' + state + '"]')) return;
    var item = findItem(CHARACTERS, current.character);
    var base = ASSETS + 'char/' + fileKey(item, state);
    var pic = makePicture(base, 'png', item.name + ', ' + STATE_ALT[state], 1000, 1200, 'nm-char', false, CHAR_SIZES);
    pic.setAttribute('data-state', String(state));
    charsBox.appendChild(pic);
  }
  function ensureSceneLevel(level) {
    if (scenesBox.querySelector('.nm-scene[data-level="' + level + '"]')) return;
    var item = findItem(SCENES, current.scene);
    var key = fileKey(item, level);
    var pic = makePicture(ASSETS + 'scene/' + key, 'jpg', '', 1024, 1024, 'nm-scene', !!JPEG_FIRST[key]);
    pic.setAttribute('data-level', String(level));
    scenesBox.appendChild(pic);
  }
  // switch character or background (unlocked items): rebuild that layer for the current state, the other states follow lazily
  function selectItem(kind, id) {
    if ((kind === 'char' ? current.character : current.scene) === id) return false;
    trialTick();   // free time: the old selection is counted up to this moment
    if (kind === 'char') { current.character = id; charsBox.innerHTML = ''; }
    else { current.scene = id; scenesBox.innerHTML = ''; }
    trialTick();   // … and the new one decides whether it counts from now on
    var state = current.state;
    current.state = 0;
    showState(state);
    if (everStarted) preloadAfterStart();
    return true;
  }
  function preloadAfterStart() { ensureCharState(2); ensureCharState(3); ensureSceneLevel(2); ensureSceneLevel(3); }

  function showState(state) {
    if (state === current.state) return;
    current.state = state;
    ensureCharState(state); ensureSceneLevel(state);
    var i, pics = charsBox.querySelectorAll('.nm-char');
    for (i = 0; i < pics.length; i++) pics[i].classList.toggle('is-active', pics[i].getAttribute('data-state') === String(state));
    pics = scenesBox.querySelectorAll('.nm-scene');
    for (i = 0; i < pics.length; i++) pics[i].classList.toggle('is-active', pics[i].getAttribute('data-level') === String(state));
    root.setAttribute('data-level', String(state));
    if (indicator) indicator.setAttribute('aria-valuetext', LEVEL_TEXT[state]);
    if (reducedMotion) setIndicator(STEP_POS[state]);
  }

  /* ---------- indicator (dial / bar) ---------- */
  var barMarker = null;
  var indicatorKind = lsGet(LS_IND) === 'bar' ? 'bar' : 'dial';

  function buildBar() {
    var bar = document.createElement('div');
    bar.className = 'nm-bar';
    barMarker = document.createElement('span');
    barMarker.className = 'nm-bar-marker';
    bar.appendChild(barMarker);
    indicator.appendChild(bar);
  }
  function applyIndicator(kind) {
    indicatorKind = kind === 'bar' ? 'bar' : 'dial';
    if (indicatorKind === 'bar' && !barMarker) buildBar();
    root.setAttribute('data-indicator', indicatorKind);
    lsSet(LS_IND, indicatorKind);
    setIndicator(reducedMotion ? STEP_POS[current.state] : lastValue);
  }
  var lastValue = 0;
  function setIndicator(value) {
    lastValue = value;
    var v = value < 0 ? 0 : (value > 100 ? 100 : value);
    if (indicator) indicator.setAttribute('aria-valuenow', String(Math.round(v)));
    if (indicatorKind === 'dial' && needle) {
      var deg = NEEDLE_MIN + (NEEDLE_MAX - NEEDLE_MIN) * v / 100;
      needle.setAttribute('transform', 'rotate(' + deg.toFixed(1) + ' 100 100)');
    } else if (barMarker) {
      barMarker.style.left = v.toFixed(1) + '%';
    }
  }

  /* ---------- audio ---------- */
  var ctx = null, analyser = null, sourceNode = null, stream = null, track = null;
  var floatBuf = null, byteBuf = null, rafId = 0, running = false;
  var smoothed = 0, belowSince = [0, 0, 0, 0];
  var sensitivity = parseFloat(lsGet(LS_SENS)) || 1;
  if (sensitivity < 0.5 || sensitivity > 2) sensitivity = 1;

  function setMessage(text, kind) {
    if (!msg) return;
    msg.textContent = text || '';
    msg.className = 'nm-msg' + (kind ? ' is-' + kind : '');
  }

  // Microphone blocked (2026-11-21): one short instruction for the visitor's own browser instead of one sentence
  // for all of them. Web views of other apps (TikTok, the Google app …) often cannot use the microphone at all.
  var OPEN_IN_BROWSER = 'This app\u2019s built-in browser may block the microphone. Open keepquiet.app in your browser (Safari, Chrome, Edge or Firefox), then press \u25B6 Start.';
  // 2026-11-27: (1) the web view of the ChatGPT app is not in the inAppBrowser() list (its user agent is not known), so a
  // phone / tablet visitor who came from chatgpt.com gets the "inside another app" hint first; (2) a repeated press showed
  // the same text again: on a phone or tablet the browser steps and the hint now alternate with every microphone error.
  var MOBILE = DEVICE === 'phone' || DEVICE === 'tablet';
  var FROM_CHATGPT = source() === 'chatgpt.com';
  var INSIDE_APP = 'The microphone is blocked. If you see this page inside another app, open keepquiet.app in your browser (Safari, Chrome, Edge or Firefox) instead, then press \u25B6 Start.';
  function micBlockedText() {
    if (INAPP === 'yes') return OPEN_IN_BROWSER;
    if (MOBILE && ((micErrors % 2 === 1) !== FROM_CHATGPT)) return INSIDE_APP;   // micErrors = the errors before this one
    var again = ' Then press \u25B6 again.';
    var ios = /iPhone|iPod|iPad/.test(UA) || (DEVICE === 'tablet' && /Macintosh/.test(UA));
    if (ios && /CriOS|FxiOS|EdgiOS/.test(UA)) return 'The microphone is blocked. Tap the icon at the left of the address bar \u2192 Microphone \u2192 Allow, or open the Settings app, choose this browser and switch Microphone on.' + again;
    if (ios) return 'The microphone is blocked. Tap the page menu at the left of the address bar (aA) \u2192 Website Settings \u2192 Microphone \u2192 Allow.' + again;
    if (DEVICE === 'chromebook') return 'The microphone is blocked. Click the icon at the left of the address bar and switch Microphone on (or choose Allow).' + again + ' On a school Chromebook the school may have blocked it \u2014 ask your IT admin.';
    if (/Android/.test(UA) || (DEVICE === 'tablet' && /Linux/.test(UA))) return 'The microphone is blocked. Tap the icon next to the address \u2192 Permissions \u2192 Microphone \u2192 Allow.' + again;
    if (/Firefox\//.test(UA)) return 'The microphone is blocked. Click the microphone icon at the left of the address bar and remove the block.' + again;
    if (/Safari\//.test(UA) && !/Chrom|Edg\//.test(UA)) return 'The microphone is blocked. In the menu bar choose Safari \u2192 Settings for keepquiet.app \u2192 Microphone \u2192 Allow.' + again;
    return 'The microphone is blocked. Click the icon at the left of the address bar and switch Microphone on (or choose Allow).' + again;
  }

  function errorText(err) {
    var name = (err && err.name) || '';
    var text = (err && err.message) || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      if (/system|policy|denied by/i.test(text)) {
        return { reason: 'blocked-by-policy', text: 'The microphone is blocked on this device. On a school Chromebook, ask your IT admin to allow the microphone for keepquiet.app.' };
      }
      return { reason: 'permission-denied', text: micBlockedText() };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      // Windows: a microphone switched off in the privacy settings can look like "no microphone" to the browser (2026-11-27)
      var plug = DEVICE === 'desktop' && /Windows/.test(UA)
        ? 'No microphone found. Plug one in, or turn on microphone access in Windows Settings \u2192 Privacy & security \u2192 Microphone. Then press \u25B6 again'
        : 'No microphone found. Plug one in or choose another device, then press \u25B6 again';
      return { reason: 'no-mic', text: plug + (DEVICE === 'desktop' || DEVICE === 'chromebook' ? ' \u2014 or open keepquiet.app on a phone or tablet.' : '.') };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return { reason: 'mic-busy', text: 'The microphone is in use by another app or tab. Close it and press \u25B6 again.' };
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return { reason: 'mic-gone', text: 'The saved microphone is no longer available. Pick another one from the list.' };
    if (name === 'insecure') return { reason: 'insecure', text: 'The browser only allows the microphone on a secure (https) page.' };
    if (name === 'unsupported') return { reason: 'unsupported', text: INAPP === 'yes' || (MOBILE && FROM_CHATGPT) ? OPEN_IN_BROWSER : 'This browser cannot use the microphone. Try a current Chrome, Edge, Safari or Firefox.' };
    return { reason: 'other', text: 'The microphone could not be started. Reload the page and try again.' };
  }

  // Created and resumed only inside a click handler (iPad Safari): the Start / Resume click.
  // false = this browser has no Web Audio.
  function ensureAudioContext() {
    try {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0;
        floatBuf = analyser.getFloatTimeDomainData ? new Float32Array(analyser.fftSize) : null;
        byteBuf = floatBuf ? null : new Uint8Array(analyser.fftSize);
      }
      var p = ctx.resume(); if (p && p.catch) p.catch(function () {});
      return true;
    } catch (err) { ctx = null; analyser = null; return false; }
  }

  function constraintsFor(deviceId) {
    var audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if (deviceId) audio.deviceId = { exact: deviceId };
    return { audio: audio, video: false };
  }
  function getMic(deviceId) {
    return navigator.mediaDevices.getUserMedia(constraintsFor(deviceId)).catch(function (err) {
      if (deviceId && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
        lsSet(LS_MIC, '');
        return navigator.mediaDevices.getUserMedia(constraintsFor(''));
      }
      if (err.name === 'TypeError' || err.name === 'OverconstrainedError') return navigator.mediaDevices.getUserMedia({ audio: true });
      throw err;
    });
  }
  function attachStream(s) {
    stopTracks();
    stream = s;
    track = s.getAudioTracks()[0];
    if (track) track.onended = onTrackEnded;
    if (sourceNode) { try { sourceNode.disconnect(); } catch (e) {} }
    sourceNode = ctx.createMediaStreamSource(s);
    sourceNode.connect(analyser);
  }
  function stopTracks() {
    if (stream) stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); });
    stream = null; track = null;
  }

  // mic-error {reason, attempt}: attempt = the n-th microphone error of this page load ("1" | "2" | "3+");
  // tool-start {afterError} then tells whether a start still worked after an error
  var micErrors = 0;
  function micError(reason, extra) {
    micErrors += 1;
    var body = { reason: reason, attempt: micErrors >= 3 ? '3+' : String(micErrors) };
    for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) body[k] = extra[k];
    signal('mic-error', body);
  }

  function setBusy(busy) { playBtn.disabled = busy; if (startBtn) startBtn.disabled = busy; }
  function setPlayState(on) {
    root.classList.toggle('is-running', on);   // CSS: overlay fades out, bottom bar (pause) appears
    root.classList.toggle('is-fresh', !everStarted);   // CSS: pre-start stack vs. paused "Resume" pill
    if (stackH1) stackH1.classList.toggle('sr-only', everStarted);   // heading stays in the DOM, visually hidden once started
    if (startBtn && !on) {
      startBtn.textContent = everStarted ? '\u25B6 Resume' : '\u25B6 Start';   // CSS uppercases the fresh label
      startBtn.setAttribute('aria-label', everStarted ? 'Resume the noise meter' : 'Start the noise meter');
    }
  }

  function start() {
    if (running) { stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      var e = errorText({ name: location.protocol === 'http:' ? 'insecure' : 'unsupported' });
      setMessage(e.text, 'error'); micError(e.reason); return;
    }
    setMessage('Starting…');
    setBusy(true);
    if (!ensureAudioContext()) {
      setBusy(false);
      var ue = errorText({ name: 'unsupported' });
      setMessage(ue.text, 'error'); micError(ue.reason); return;
    }
    getMic(lsGet(LS_MIC) || '').then(function (s) {
      attachStream(s);
      running = true; everStarted = true;
      panelWhileRunning = false;   // Resume with the panel open: the panel hides like after any start
      removeAbout();
      smoothed = 0;
      sessionStart = Date.now(); sessionReported = false; sessionCount += 1;
      startMilestones();
      trialOnStart();
      setPlayState(true);
      applyPanel();
      setBusy(false);
      setMessage('');
      preloadAfterStart();
      fillMicList();
      requestWakeLock();
      onMeterStart();   // a set or paused quiet-time timer starts counting
      signal('tool-start', { character: current.character, scene: current.scene, indicator: indicatorKind, afterError: micErrors ? 'yes' : 'no',
        back: returning ? 'yes' : 'no', about: aboutShown ? 'shown' : 'none', trial: trialParam() });
      rafId = requestAnimationFrame(tick);
    }).catch(function (err) {
      setBusy(false);
      var e2 = errorText(err);
      setMessage(e2.text, 'error');
      micError(e2.reason);
    });
  }

  // reason = an error text for the message line (the microphone ended), else empty;
  // end = why the session ends, for tool-session {end}: pause (default) | leave | mic-ended | timer | checkout
  function stop(reason, end) {
    end = end || 'pause';
    reportSession(end);
    clearInterval(milestoneTimer); milestoneTimer = 0;
    trialTick();   // free time: the seconds up to this pause
    running = false;
    sheetClosed = false; panelWhileRunning = false;
    panelBy = 'pause';   // panel-open {by}: the panel shows itself after a pause
    onMeterStop();   // a running quiet-time timer freezes (paused)
    cancelAnimationFrame(rafId);
    stopTracks();
    releaseWakeLock();
    if (ctx && ctx.state === 'running') ctx.suspend().catch(function () {});
    setPlayState(false);
    applyPanel();
    setBusy(false);
    smoothed = 0;
    showState(1);
    setIndicator(reducedMotion ? STEP_POS[1] : 0);
    if (reason) setMessage(reason, 'error'); else setMessage('');
    trialOnStop(end);
  }

  /* ---------- tool-session: once per running session, bucketed minutes ---------- */
  // end: pause | leave (the page closes) | mic-ended | timer (quiet-time timer at 0:00) | checkout (redirect to Stripe);
  // first: "yes" for the first session of this page load
  var sessionStart = 0, sessionReported = false, sessionCount = 0;
  function minutesBucket(ms) {
    var m = ms / 60000;
    return m < 1 ? '<1' : (m < 5 ? '1-5' : (m < 15 ? '5-15' : (m < 30 ? '15-30' : '30+')));
  }
  function reportSession(end) {
    if (!running || sessionReported || !sessionStart) return;
    checkMilestones();   // a throttled background tab may be late: the milestones match the session length
    sessionReported = true;
    // Sent through the SDK's fetch(keepalive) post (same mechanism as appstore-click.js), which
    // survives pagehide; the hashed clientUser is cached, so no async work is left at that point.
    signal('tool-session', { minutes: minutesBucket(Date.now() - sessionStart), end: end, first: sessionCount === 1 ? 'yes' : 'no' });
  }
  // pagehide only (2026-11-21): beforeunload also fires for links that do not leave the page (mailto: in Firefox)
  // and would close the session's count while the meter keeps running
  window.addEventListener('pagehide', function () { reportSession('leave'); });

  /* ---------- tool-minutes {reached: "1"|"5"|"15"|"30"}: while a session runs, each step once per session ---------- */
  // Does not depend on the page closing (tool-session is lost when a phone drops the pagehide request). Checked against
  // the clock every 5 s by a timer, not in tick(): requestAnimationFrame stops in background tabs.
  // Counts running time only: a gap of more than 90 s between two checks means the page was suspended (screen locked,
  // phone asleep) and is left out — a throttled background tab still checks at least once a minute.
  var MILESTONES = [1, 5, 15, 30], MILESTONE_GAP_MS = 90000;
  var milestoneAt = 0, milestoneTimer = 0, milestoneMs = 0, milestoneLast = 0;
  function startMilestones() {
    milestoneAt = 0; milestoneMs = 0; milestoneLast = Date.now();
    clearInterval(milestoneTimer);
    milestoneTimer = setInterval(checkMilestones, 5000);
  }
  function checkMilestones() {
    if (!running || sessionReported || !sessionStart) return;
    var now = Date.now(), delta = now - milestoneLast;
    milestoneLast = now;
    if (delta > 0 && delta <= MILESTONE_GAP_MS) milestoneMs += delta;
    var m = milestoneMs / 60000;
    while (milestoneAt < MILESTONES.length && m >= MILESTONES[milestoneAt]) {
      signal('tool-minutes', { reached: String(MILESTONES[milestoneAt]) });
      milestoneAt += 1;
    }
    if (milestoneAt >= MILESTONES.length) { clearInterval(milestoneTimer); milestoneTimer = 0; }
  }

  /* ---------- visit: once per page load, from localStorage counters ---------- */
  function visitBucket(n) { return n <= 1 ? '1' : (n === 2 ? '2' : (n <= 5 ? '3-5' : (n <= 10 ? '6-10' : '11+'))); }
  function daysBucket(d) { return d < 1 ? '0' : (d <= 7 ? '1-7' : (d <= 30 ? '8-30' : '31+')); }
  function reportVisit() {
    var nth = '1', days = '0';
    // entry: external (another site or a utm_source link) | internal (from a page of this site) | direct (no referrer)
    // | return (back from the Stripe checkout: paid or cancelled)
    var ref = referrerHost(), back = window.__kqUnlock;
    var entry = back && (back.session || back.cancel === true) ? 'return' : (source() !== 'none' ? 'external' : (ref ? 'internal' : 'direct'));
    try {
      var n = parseInt(localStorage.getItem(LS_VISITS), 10) || 0;
      n += 1;
      localStorage.setItem(LS_VISITS, String(n));
      var first = parseInt(localStorage.getItem(LS_FIRST), 10) || 0;
      if (!first) { first = Date.now(); localStorage.setItem(LS_FIRST, String(first)); }
      nth = visitBucket(n);
      var d = Math.floor((Date.now() - first) / 86400000);
      days = daysBucket(d);
      returning = n >= 2 && d >= 1;   // a real comeback: not a reload or a Stripe return on the first day
    } catch (e) { /* storage blocked: counts as a first visit */ }
    signal('visit', { nth: nth, daysSinceFirst: days, entry: entry });
  }

  /* ---------- pro-view {via}: once per page load when #pro-card is ≥ 50 % visible ---------- */
  // via (2026-11-23) = how the visitor got to the pricing section: "nav" = a link to #pricing on this page (header,
  // phone menu) pressed in the last 5 s; "dialog" = the offer dialog's "See what's included ↓" in the last 5 s
  // (unlock.js calls api.pricingJump); "hash" = the page was opened with #pricing in its URL (a link on another page)
  // and the card shows within 8 s; everything else = "scroll".
  var PRICING_JUMP_MS = 5000, PRICING_HASH_MS = 8000;
  var pricingJump = null, pricingHashAtLoad = location.hash === '#pricing', pageT0 = Date.now();
  function notePricingJump(via) { pricingJump = { via: via, t: Date.now() }; }
  function proViewVia() {
    var now = Date.now();
    if (pricingJump && now - pricingJump.t <= PRICING_JUMP_MS) return pricingJump.via;
    if (pricingHashAtLoad && now - pageT0 <= PRICING_HASH_MS) return 'hash';
    return 'scroll';
  }
  function watchProCard() {
    var card = document.getElementById('pro-card');
    if (!card || !('IntersectionObserver' in window)) return;
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href$="#pricing"]') : null;
      if (a) notePricingJump('nav');
    }, true);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting && en.intersectionRatio >= 0.5) { signal('pro-view', { via: proViewVia() }); io.disconnect(); }
      });
    }, { threshold: [0.5] });
    io.observe(card);
  }

  /* ---------- faces in the Style pill (2026-11-13; switch: STYLE_FACES) ---------- */
  // Visitors without a key (unlock UI active, no free window): the Style pill shows three small round faces of locked
  // characters (dog, crocodile, robot) in place of the 🎨 — before the first Start and while paused; the round button
  // while running stays as it is (CSS: .has-style-faces:not(.is-running)). Decorative only (aria-hidden): same button,
  // same aria-label, same action, no new signal (panel-open {by:"style"} covers it). No request at first paint: emoji
  // first, the three 160 px thumbs load after the page is idle. A key stored on this page load → back to the 🎨.
  var STYLE_FACE_LIST = [['dog', '🐶'], ['crocodile', '🐊'], ['robot', '🤖']];   // character id, emoji until its thumb has loaded
  var styleFaces = null, styleFacesAsked = false;
  function styleFacesWanted() { return STYLE_FACES && unlockActive() && !freeWindow() && !lsGet(LS_LICENSE); }
  function addStyleFaces(btn, before) {
    if (!styleFacesWanted()) return;
    styleFaces = el('span', 'nm-sfaces'); styleFaces.setAttribute('aria-hidden', 'true');
    STYLE_FACE_LIST.forEach(function (f) {
      var cell = el('span', 'nm-sface');
      cell.appendChild(el('span', 'nm-semoji', f[1]));
      styleFaces.appendChild(cell);
    });
    btn.insertBefore(styleFaces, before);
    root.classList.add('has-style-faces');
    var idle = function () {
      if (window.requestIdleCallback) window.requestIdleCallback(loadStyleFaces, { timeout: 3000 });
      else setTimeout(loadStyleFaces, 1500);
    };
    if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle);
  }
  function loadStyleFaces() {   // after the page is idle: the thumbs replace the emoji (a failed image keeps its emoji)
    if (styleFacesAsked || !styleFaces || !root.classList.contains('has-style-faces')) return;
    styleFacesAsked = true;
    var cells = styleFaces.querySelectorAll('.nm-sface');
    STYLE_FACE_LIST.forEach(function (f, i) {
      var item = CHARACTERS.filter(function (x) { return x.id === f[0]; })[0];
      if (!item || !cells[i]) return;
      var pic = thumbPicture('char', item), img = pic.querySelector('img');
      img.loading = 'eager';   // hidden until loaded (CSS), so lazy loading would never start it
      img.addEventListener('load', function () { cells[i].classList.add('is-img'); });
      cells[i].appendChild(pic);
    });
  }
  function dropStyleFaces() { root.classList.remove('has-style-faces'); }   // unlocked on this page load: the 🎨 again

  /* ---------- stage height: viewport minus everything above the stage ---------- */
  var aboveTimer = 0;
  function measureAbove() {
    var top = Math.max(0, Math.round(stage.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0)));
    root.style.setProperty('--nm-above', top + 'px');
  }
  function measureAboveSoon() { clearTimeout(aboveTimer); aboveTimer = setTimeout(measureAbove, 120); }
  window.addEventListener('resize', measureAboveSoon);
  window.addEventListener('load', measureAbove);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureAbove).catch(function () {});

  function onTrackEnded() {
    if (!running) return;
    var hidden = document.hidden ? 'yes' : 'no';   // yes = it ended while the tab was in the background or the screen was locked
    stop('The microphone was disconnected. Press \u25B6 to try again.', 'mic-ended');
    micError('ended', { hidden: hidden });
    fillMicList();
  }

  function readRms() {
    var i, v, sum = 0, n = analyser.fftSize;
    if (floatBuf) {
      analyser.getFloatTimeDomainData(floatBuf);
      for (i = 0; i < n; i++) { v = floatBuf[i]; sum += v * v; }
    } else {
      analyser.getByteTimeDomainData(byteBuf);
      for (i = 0; i < n; i++) { v = (byteBuf[i] - 128) / 128; sum += v * v; }
    }
    return Math.sqrt(sum / n);
  }
  function loudnessFromRms(rms) {
    var db = 20 * Math.log10(rms || 1e-6);
    var out = (db - DB_FLOOR) / DB_SPAN * 100 * sensitivity;
    return out < 0 ? 0 : (out > 100 ? 100 : out);
  }

  function tick(now) {
    if (!running) return;
    var level = loudnessFromRms(readRms());
    smoothed += (level - smoothed) * (level > smoothed ? ATTACK : RELEASE);
    if (!reducedMotion) setIndicator(smoothed);

    var target = smoothed >= THRESH_UP[1] ? 3 : (smoothed >= THRESH_UP[0] ? 2 : 1);
    if (target > current.state) {
      showState(target);
      belowSince[current.state] = 0;
    } else if (target < current.state) {
      var th = THRESH_UP[current.state - 2] - DOWN_MARGIN;
      if (smoothed < th) {
        if (!belowSince[current.state]) belowSince[current.state] = now;
        else if (now - belowSince[current.state] >= DOWN_HOLD_MS) {
          belowSince[current.state] = 0;
          showState(current.state - 1);
        }
      } else belowSince[current.state] = 0;
    } else belowSince[current.state] = 0;

    rafId = requestAnimationFrame(tick);
  }

  /* ---------- tab hidden / resume ---------- */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !running) return;
    if (ctx && ctx.state !== 'running') ctx.resume().catch(function () {});
    smoothed = 0;
    requestWakeLock();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  });

  /* ---------- wake lock ---------- */
  var wakeLock = null;
  function requestWakeLock() {
    if (!('wakeLock' in navigator) || wakeLock || document.hidden) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () {});
  }
  function releaseWakeLock() {
    if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
  }

  /* ---------- controls: fullscreen button, settings panel, mic row ---------- */
  // Panel (bouncyballs-style): translucent dark panel over the right of the scene (bottom sheet under
  // 700 px). Visible whenever the meter is stopped or paused, hidden while running. No toggle button.
  var fsBtn, fsText, styleBtn, panel, panelBody, sheetClosed = false, sheetResumeBtn, interestCard, unlockLine, legend, charGrid, sceneGrid;
  var micSelects = [], sensSlider, sensDefaultBtn;

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;   // trusted constants only (ICON.*) and fixed labels
    return n;
  }
  function button(cls, label, html) {
    var b = el('button', cls, html);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    return b;
  }
  // Device labels as the OS reports them are noisy ("Default - MacBook Pro Microphone (Built-in)",
  // "USB Audio (0d8c:0014)"); strip the prefix and the hardware id, keep the name.
  function cleanMicLabel(label, i) {
    var t = (label || '').replace(/^(default|communications)\s*-\s*/i, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/ig, '').replace(/\s+/g, ' ').trim();
    return t || ('Microphone ' + (i + 1));
  }
  function makeMicSelect() {
    var s = document.createElement('select');
    s.className = 'nm-select';
    s.setAttribute('aria-label', 'Microphone');
    var o = document.createElement('option'); o.value = ''; o.textContent = 'Default microphone';
    s.appendChild(o);
    s.addEventListener('change', function () { switchMic(s.value); signal('setting-change', { what: 'mic' }); });
    micSelects.push(s);
    return s;
  }

  function buildControls() {
    // fullscreen button, top-left, all states: pill with text (fresh/paused), round icon while running (CSS)
    fsBtn = button('nm-fs', 'Fullscreen', ICON.full);
    fsText = el('span', 'nm-fs-text', 'Fullscreen');
    fsBtn.appendChild(fsText);
    fsBtn.addEventListener('click', toggleFullscreen);
    // "🎨 Style" pill, top-right of the stage (mirror of Fullscreen), every state since 2026-11-09 (was welcome screen only): toggles the
    // settings panel — before the first start without starting the meter, while running over the running meter (closed again by the ×
    // or Style; Start / Resume / Pause reset it). Round icon while running, icon only ≤ 560 px (CSS, same rules as Timer).
    styleBtn = button('nm-fs nm-style', 'Style: customize characters and backgrounds', '<span class="nm-style-ico" aria-hidden="true">\uD83C\uDFA8</span>');
    var styleText = el('span', 'nm-fs-text', 'Style');
    styleBtn.appendChild(styleText);
    addStyleFaces(styleBtn, styleText);   // visitors without a key: three faces in place of the 🎨 (STYLE_FACES)
    styleBtn.setAttribute('aria-controls', 'nm-panel');
    styleBtn.setAttribute('aria-expanded', 'false');
    styleBtn.addEventListener('click', function () {
      if (timerOpen) { closeTimerSheet(false); openPanelByStyle(); return; }   // sheet → panel (never both)
      if (root.classList.contains('is-panel-open')) closePanel(false);
      else openPanelByStyle();
    });
    // top-right row: "⏱ Timer" then "🎨 Style" — both in every state, round while running like Fullscreen, hidden while a sheet is open (CSS)
    var topRight = el('div', 'nm-tr');
    timerBtn = button('nm-fs nm-timer', 'Quiet-time timer', ICON.timer);
    timerBtn.appendChild(el('span', 'nm-fs-text', 'Timer'));
    timerBtn.setAttribute('aria-controls', 'nm-timer-sheet');
    timerBtn.setAttribute('aria-expanded', 'false');
    timerBtn.addEventListener('click', function () { if (timerOpen) closeTimerSheet(true); else openTimerSheet(); });
    topRight.appendChild(timerBtn);
    topRight.appendChild(styleBtn);
    stage.appendChild(fsBtn);
    stage.appendChild(topRight);
    trialRight = topRight;
    buildTrialLine();   // free time: the countdown line between Fullscreen and this row
    buildTimerSheet();

    panel = el('div', 'nm-panel');
    panel.id = 'nm-panel';
    panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'Settings');
    panelBody = el('div', 'nm-panel-body');
    panel.appendChild(panelBody);
    // phone sheet only (CSS hides both ≥ 700 px): × closes the sheet, sticky bar resumes directly
    panelCloseBtn = button('nm-sheet-close', 'Close settings', ICON.close);
    panelCloseBtn.addEventListener('click', function () { closePanel(true); });   // focus back on the Style pill (visible in every state)
    panel.appendChild(panelCloseBtn);
    var resumeBar = el('div', 'nm-sheet-resume');
    sheetResumeBtn = button('nm-sheet-resume-btn', 'Resume the noise meter', '\u25B6 Resume');
    sheetResumeBtn.addEventListener('click', function () { if (!running) start(); });
    resumeBar.appendChild(sheetResumeBtn);
    panel.appendChild(resumeBar);
    stage.appendChild(panel);
    buildPanel();

    if (micRow) {
      var lab = el('label', 'nm-microw-label');
      lab.appendChild(el('span', 'nm-microw-text', 'Microphone'));
      lab.appendChild(makeMicSelect());
      micRow.appendChild(lab);
    }
    applyPanel();
    updateTrialLine();
  }

  // Panel = paused state only (after the first start; CSS slides it out via .is-panel-open).
  // On phones the × closes it for the current pause (sheetClosed is reset by the next pause).
  var panelForced = false;   // the Style pill and unlock.js (return from Stripe, ?k= result) open the panel before the first start
  var panelWhileRunning = false;   // Style pressed while the meter runs: the panel shows over the running meter until closed, paused or resumed
  var panelCloseBtn = null;
  // panel-open {by: style|pause|other}: once per page load, the first time the panel / phone sheet becomes visible.
  // by = who asked for this applyPanel(): the Style pill, a pause (stop()), anything else (unlock.js, a closed timer sheet)
  var panelOpenSent = false, panelBy = 'other';
  var warmAsked = false, warmKeep = [], warmHooked = false;   // warmOffer(): once per page load; the Image objects are kept until they have loaded or failed
  function focusPanelClose() { if (panelCloseBtn) { try { panelCloseBtn.focus({ preventScroll: true }); } catch (e) {} } }
  // Style: open the panel in the current state; the top-right row hides while it is open, so the focus moves to its ×
  function openPanelByStyle() {
    panelForced = true; panelWhileRunning = running; sheetClosed = false;
    panelBy = 'style';
    applyPanel(); focusPanelClose();
  }
  // × / Style / Escape (before the first start): close the panel for now — fresh: back to the welcome screen; paused: until the
  // next pause reopens it; running: until Style is pressed again. focusStyle = the Style pill takes the focus back
  function closePanel(focusStyle) {
    sheetClosed = true; panelWhileRunning = false; applyPanel();
    if (focusStyle && styleBtn) { try { styleBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function applyPanel() {
    // paused (after the first start) or requested by Style / unlock.js; while running only when Style asked for it; never with the timer sheet
    var vis = (running ? panelWhileRunning : (everStarted || panelForced)) && !sheetClosed && !timerOpen;
    root.classList.toggle('is-panel-open', vis);
    if (vis && !panelOpenSent) { panelOpenSent = true; signal('panel-open', { by: panelBy }); }
    // the offer dialog's pictures, before a locked thumb is tapped: at once when the visitor asked for the panel (Style);
    // a panel that opened by itself (pause) waits for the first pointer / touch / focus inside it
    if (vis && panelBy === 'style') warmOffer();
    else if (vis && panel && !warmHooked) {
      warmHooked = true;
      ['pointerover', 'touchstart', 'focusin'].forEach(function (t) { panel.addEventListener(t, warmOffer, { once: true, passive: true }); });
    }
    panelBy = 'other';
    if (panel) { panel.setAttribute('aria-hidden', vis ? 'false' : 'true'); try { panel.inert = !vis; } catch (e) {} }
    if (sheetResumeBtn) sheetResumeBtn.textContent = everStarted ? '\u25B6 Resume' : '\u25B6 Start';
    if (styleBtn) styleBtn.setAttribute('aria-expanded', vis ? 'true' : 'false');
    if (vis && unlockActive()) loadUnlock();
    if (!vis && unlockUI && unlockUI.panelClosed) unlockUI.panelClosed();
  }

  function buildPanel() {
    var panel = panelBody;   // sections live in the scrolling body
    panel.appendChild(el('h3', 'nm-h', 'Character'));
    charGrid = el('div', 'nm-grid'); charGrid.setAttribute('role', 'group'); charGrid.setAttribute('aria-label', 'Character');
    fillGrid(charGrid, 'char', CHARACTERS);
    panel.appendChild(charGrid);

    panel.appendChild(el('h3', 'nm-h', 'Background'));
    sceneGrid = el('div', 'nm-grid'); sceneGrid.setAttribute('role', 'group'); sceneGrid.setAttribute('aria-label', 'Background');
    fillGrid(sceneGrid, 'scene', SCENES);
    panel.appendChild(sceneGrid);
    // free time: what the clock marks on the paid thumbs mean, and the time left (filled by updateTrialLine)
    trialCap = el('p', 'nm-trial-cap'); trialCap.hidden = true;
    trialCap.appendChild(el('span', 'nm-trial-cap-ico', ICON.clock));
    trialCapText = el('span', '');
    trialCap.appendChild(trialCapText);
    panel.appendChild(trialCap);
    // legend only without the unlock UI (interest mode); with it the Unlock button below says it all (removed 2026-11-03)
    if (!unlockActive()) {
      legend = el('p', 'nm-legend', '\uD83D\uDD12 = locked \u2014 tap one to tell us you\u2019re interested');
      legend.hidden = isUnlocked();
      panel.appendChild(legend);
    }

    // unlock UI: the one-line entry (filled by unlock.js) + a hidden card slot used only by browsers without
    // <dialog>.showModal; without the unlock UI (tool-test.html without kq-dev) today's interest card
    interestCard = el('div', 'nm-card');
    interestCard.hidden = true;
    if (unlockActive()) {
      unlockLine = el('div', 'nm-unlock-line');
      unlockLine.hidden = true;
      panel.appendChild(unlockLine);
      interestCard.className = 'nm-card nm-unlock';
      interestCard.setAttribute('role', 'region'); interestCard.setAttribute('aria-label', 'Unlock');
    } else {
      interestCard.setAttribute('role', 'region'); interestCard.setAttribute('aria-label', 'More characters and backgrounds');
      interestCard.appendChild(el('p', '', 'Want more characters and backgrounds? If enough teachers ask, we\u2019ll build them.'));
      var interestBtn = button('nm-pill', '', 'I\u2019m interested');
      interestBtn.addEventListener('click', function () {
        signal('pro-click', { item: 'interest', from: 'panel' });
        var thanks = el('p', 'nm-card-thanks', 'Thanks \u2014 counted!'); thanks.setAttribute('role', 'status');
        interestCard.innerHTML = ''; interestCard.appendChild(thanks);
      });
      interestCard.appendChild(interestBtn);
    }
    panel.appendChild(interestCard);

    panel.appendChild(el('h3', 'nm-h', 'Indicator'));
    var indGrid = el('div', 'nm-grid nm-ind'); indGrid.setAttribute('role', 'group'); indGrid.setAttribute('aria-label', 'Indicator');
    [['dial', 'Dial', ICON.miniDial], ['bar', 'Bar', ICON.miniBar]].forEach(function (opt) {
      var b = el('button', 'nm-thumb nm-ind-opt', opt[2]);   // preview only; the name is the aria-label
      b.type = 'button';
      b.setAttribute('aria-label', opt[1]);
      b.setAttribute('aria-pressed', indicatorKind === opt[0] ? 'true' : 'false');
      b.addEventListener('click', function () {
        var changed = indicatorKind !== opt[0];
        applyIndicator(opt[0]);
        var all = indGrid.querySelectorAll('[aria-pressed]');
        for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-pressed', 'true');
        if (changed) signal('setting-change', { what: 'indicator' });
      });
      indGrid.appendChild(b);
    });
    panel.appendChild(indGrid);

    // Microphone and Sensitivity need the stream: before the first start (.is-fresh) CSS shows the muted note
    // "Available after Start" instead of their controls (Style pill, decided 2026-11-02)
    panel.appendChild(el('h3', 'nm-h', 'Microphone'));
    panel.appendChild(el('p', 'nm-prestart', 'Available after Start'));
    var micSel = makeMicSelect(); micSel.classList.add('nm-needs-stream');
    panel.appendChild(micSel);
    if (running) fillMicList();

    var sensId = 'nm-sens';
    var sensHead = el('div', 'nm-h nm-h-row');
    var sensLab = el('label', '', 'Sensitivity'); sensLab.setAttribute('for', sensId);
    sensDefaultBtn = button('nm-reset nm-needs-stream', 'Back to the default sensitivity', 'Default');   // hidden while already at the default
    sensDefaultBtn.addEventListener('click', function () {
      if (sensitivity === 1) return;
      sensitivity = 1; lsSet(LS_SENS, '1'); sensSlider.value = '100';
      updateSensDefault();
      signal('setting-change', { what: 'sensitivity', value: sensBucket() });
    });
    sensHead.appendChild(sensLab); sensHead.appendChild(sensDefaultBtn);
    panel.appendChild(sensHead);
    sensSlider = document.createElement('input');
    sensSlider.type = 'range'; sensSlider.id = sensId; sensSlider.className = 'nm-range nm-needs-stream';
    sensSlider.min = '50'; sensSlider.max = '200'; sensSlider.step = '5';
    sensSlider.value = String(Math.round(sensitivity * 100));
    sensSlider.addEventListener('input', function () {        // live while dragging
      sensitivity = parseInt(sensSlider.value, 10) / 100;
      lsSet(LS_SENS, String(sensitivity));
      updateSensDefault();
    });
    sensSlider.addEventListener('change', function () {       // once per drag end
      signal('setting-change', { what: 'sensitivity', value: sensBucket() });
    });
    panel.appendChild(el('p', 'nm-prestart', 'Available after Start'));
    panel.appendChild(sensSlider);
    updateSensDefault();
    // sticky copy of the Unlock button (filled by unlock.js): last node of the scrolling body, fixed height while locked
    if (unlockActive()) { unlockSticky = el('div', 'nm-unlock-sticky'); unlockSticky.hidden = true; panel.appendChild(unlockSticky); }
    unlockLineSlot = interestCard;   // locked entry sits before this node; the unlocked row moves to the panel's end
  }
  // unlock.js: the unlocked row ("✓ Unlocked · KQ-… Show · Manage") goes to the bottom of the panel, after Sensitivity,
  // in small muted text; the locked entry (button + caption + Restore) and the free-window line stay above the cards
  var unlockLineSlot = null, unlockSticky = null;
  function placeUnlockLine(atEnd) {
    if (!unlockLine || !panelBody) return;
    unlockLine.classList.toggle('nm-unlock-foot', !!atEnd);
    if (atEnd) { if (unlockLine !== panelBody.lastChild) panelBody.appendChild(unlockLine); }
    else if (unlockLineSlot && unlockLine.nextSibling !== unlockLineSlot) panelBody.insertBefore(unlockLine, unlockLineSlot);
  }
  function updateSensDefault() { if (sensDefaultBtn) sensDefaultBtn.hidden = (sensitivity === 1); }
  function sensBucket() { return sensitivity < 1 ? 'lower' : (sensitivity > 1 ? 'higher' : 'default'); }   // where the slider ended, against the default

  /* ---------- returning-visitor card (2026-11-24): one short question on the start screen ---------- */
  // Replaces the feedback thumbs line in the panel (3 votes in 30 days). Who sees it: a browser on its 2nd+ page load AND
  // at least 1 day after its first visit (kq-visits / kq-first-seen), no key stored, not a ?unlock= / ?k= load, storage
  // works, not a bot. When: after the page is idle, once the stage is >= 50 % in view, only on the fresh start screen
  // with no sheet or dialog open. localStorage kq-about {n, done, dismissed}: n = page loads on which the card really
  // showed (at most ABOUT_MAX); an answer or the × ends it for good. START removes it (no signal).
  // Step 1: where the meter is used; step 2: does it help (thumbs). Fixed values only, no text from the visitor.
  // Signals: about-shown {load}, about-place {place}, about-help {vote, place}, about-dismiss {step}; tool-start carries
  // back (returning browser) and about (shown | none on this page load).
  var ABOUT_MAX = 2, aboutCard = null, aboutShown = false, returning = false, aboutTimer = 0, aboutLive = null;
  var ABOUT_PLACES = [['classroom', 'In my classroom'], ['home', 'At home with kids'], ['therapy', 'Therapy / sensory'], ['other', 'Somewhere else']];
  function aboutState() { try { return JSON.parse(localStorage.getItem(LS_ABOUT) || 'null') || {}; } catch (e) { return null; } }
  function aboutSave(st) { try { localStorage.setItem(LS_ABOUT, JSON.stringify(st)); } catch (e) {} }
  function aboutEligible() {
    if (BOT || !returning || window.__kqUnlock || lsGet(LS_LICENSE)) return false;
    var st = aboutState();
    return !!st && !st.done && !st.dismissed && (st.n || 0) < ABOUT_MAX;
  }
  function aboutFreeScreen() {
    return !everStarted && !running && !root.classList.contains('is-panel-open') && !root.classList.contains('is-timer-open') && !document.querySelector('dialog[open]');
  }
  function removeAbout() {
    clearTimeout(aboutTimer);
    if (!aboutCard) return;
    aboutLive = null;
    window.removeEventListener('resize', aboutFit);
    var hadFocus = aboutCard.contains(document.activeElement);
    if (aboutCard.parentNode) aboutCard.parentNode.removeChild(aboutCard);
    aboutCard = null;
    if (hadFocus && startBtn && !running) { try { startBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function aboutDismiss(step) {
    var st = aboutState() || {}; st.dismissed = true; aboutSave(st);
    signal('about-dismiss', { step: step });
    removeAbout();
  }
  function aboutSay(text) { if (aboutLive) aboutLive.textContent = text; }   // one live region kept from the start: screen readers announce each change
  function aboutBody() {   // removes everything in the card except the live region
    while (aboutCard.firstChild && aboutCard.firstChild !== aboutLive) aboutCard.removeChild(aboutCard.firstChild);
  }
  function rectsMeet(a, b) { return a.width > 0 && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }
  function aboutText(tag, cls, text) { var n = el(tag, cls); n.textContent = text; return n; }
  function aboutHead(text, step) {
    var h = el('div', 'nm-ask-head');
    h.appendChild(aboutText('p', 'nm-ask-q', text));
    var x = button('nm-ask-x', 'No thanks, close', '×');
    x.addEventListener('click', function () { aboutDismiss(step); });
    h.appendChild(x);
    return h;
  }
  function focusFirst(box) { var b = box.querySelector('.nm-ask-opt'); if (b) { try { b.focus({ preventScroll: true }); } catch (e) {} } }
  function aboutStep2(place, moveFocus) {
    aboutBody();
    aboutCard.setAttribute('data-step', '2');
    aboutCard.insertBefore(aboutHead('Does the noise meter help you?', '2'), aboutLive);
    aboutSay('Thank you. Next question: does the noise meter help you?');
    var row = el('div', 'nm-ask-opts nm-ask-votes');
    [['up', 'Yes, it helps', '👍'], ['down', 'Not really', '👎']].forEach(function (v) {
      var b = button('nm-ask-opt nm-ask-vote', v[1]); b.textContent = v[2];
      b.addEventListener('click', function () {
        signal('about-help', { vote: v[0], place: place });
        var had = aboutCard.contains(document.activeElement);
        aboutBody();
        aboutCard.setAttribute('data-step', 'done');
        var t = aboutText('p', 'nm-ask-thanks', 'Thank you! This helps us make it better.');
        t.setAttribute('aria-hidden', 'true');
        aboutCard.insertBefore(t, aboutLive);
        aboutSay('Thank you! This helps us make it better.');
        if (had) { aboutCard.tabIndex = -1; try { aboutCard.focus({ preventScroll: true }); } catch (e) {} }
        aboutTimer = setTimeout(removeAbout, 2500);
      });
      row.appendChild(b);
    });
    aboutCard.insertBefore(row, aboutLive);
    if (moveFocus) focusFirst(aboutCard);
  }
  // phones: the card sits 8 px above the privacy line, whatever its height; returns false when the card would cover
  // START, the top row or the Fullscreen button (a resize then removes a card that is already shown)
  function aboutFit() {
    if (!aboutCard) return false;
    var overlay = aboutCard.parentNode, priv = root.querySelector('.nm-privacy');
    if (overlay && priv) {
      var ob = overlay.getBoundingClientRect(), pb = priv.getBoundingClientRect();
      if (pb.height > 0 && ob.height > 0) aboutCard.style.setProperty('--nm-ask-bottom', Math.round(ob.bottom - pb.top + 8) + 'px');
    }
    var cr = aboutCard.getBoundingClientRect();
    var blockers = [startBtn, root.querySelector('.nm-tr'), fsBtn].filter(Boolean);
    var ok = !blockers.some(function (b) { return rectsMeet(cr, b.getBoundingClientRect()); });
    if (!ok && aboutShown) removeAbout();
    return ok;
  }
  function showAbout() {
    if (aboutCard || aboutShown || !aboutEligible() || !aboutFreeScreen()) return;
    var overlay = root.querySelector('.nm-overlay');
    if (!overlay) return;
    aboutCard = el('div', 'nm-ask'); aboutCard.setAttribute('role', 'group'); aboutCard.setAttribute('aria-label', 'Quick question');
    aboutCard.setAttribute('data-step', '1');
    aboutLive = el('span', 'sr-only'); aboutLive.setAttribute('role', 'status');
    aboutCard.appendChild(aboutLive);
    aboutCard.insertBefore(aboutHead('Quick question: where do you use this meter?', '1'), aboutLive);
    aboutCard.addEventListener('keydown', function (e) {   // Escape = the ×
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      e.stopPropagation();
      var step = aboutCard.getAttribute('data-step');
      if (step === 'done') removeAbout(); else aboutDismiss(step);
    });
    var grid = el('div', 'nm-ask-opts');
    ABOUT_PLACES.forEach(function (p) {
      var b = button('nm-ask-opt'); b.textContent = p[1];
      b.addEventListener('click', function () {
        var s2 = aboutState() || {}; s2.done = true; aboutSave(s2);
        signal('about-place', { place: p[0] });
        aboutStep2(p[0], aboutCard.contains(document.activeElement));
      });
      grid.appendChild(b);
    });
    aboutCard.insertBefore(grid, aboutLive);
    overlay.appendChild(aboutCard);
    // never over START or the top row (small or zoomed screens): then not on this page load, and the load does not count
    if (!aboutFit()) { overlay.removeChild(aboutCard); aboutCard = null; aboutLive = null; return; }
    window.addEventListener('resize', aboutFit);   // a turned phone or a resized window: measured again; if it no longer fits it goes, without a signal
    var st = aboutState(); st.n = (st.n || 0) + 1; aboutSave(st);
    aboutShown = true;
    signal('about-shown', { load: String(st.n) });
  }
  function scheduleAbout() {
    if (!aboutEligible()) return;
    var whenVisible = function () {
      if (!stage || !('IntersectionObserver' in window)) { showAbout(); return; }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && en.intersectionRatio >= 0.5) { io.disconnect(); showAbout(); }
        });
      }, { threshold: [0.5] });
      io.observe(stage);
    };
    var idle = function () {
      if (window.requestIdleCallback) window.requestIdleCallback(whenVisible, { timeout: 3000 });
      else setTimeout(whenVisible, 1500);
    };
    if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle);
  }

  function thumbPicture(kind, item) {
    var base = ASSETS + 'thumb/' + item.id + (item.free ? '-1' : '');
    var pic = makePicture(base, kind === 'char' ? 'png' : 'jpg', '', 160, 160, 'nm-thumb-pic', false);
    pic.querySelector('img').loading = 'lazy';
    return pic;
  }
  // offer dialog (unlock.js, 2026-11-21): 3 small scenes, quiet → loud — what "reacts to the noise" means: each tile is
  // a character state on the background level of the same step. A tapped character shows itself on the first paid
  // background (JG 2026-11-23; until then always the cat); a tapped background shows the free character (the cat) on it.
  // Built when that dialog opens: the 500 px character files over the scene files; the files most taps need are warmed
  // up when the panel opens (warmOffer). itemId = "char-<id>" | "scene-<id>"; anything else → null. One image for
  // screen readers: role="img" + aria-label with both names and "quiet, getting loud, too loud"; the pictures' alt is
  // empty. No visible text.
  function firstPaid(list) { for (var i = 0; i < list.length; i++) if (!list[i].free) return list[i]; return list[0]; }   // list[0] only if a list had no paid item
  function itemStates(itemId) {
    var m = /^(char|scene)-([a-z]+)$/.exec(itemId || '');
    if (!m) return null;
    var list = m[1] === 'char' ? CHARACTERS : SCENES, item = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === m[2]) item = list[i];
    if (!item) return null;
    var chr = m[1] === 'char' ? item : CHARACTERS[0], scene = m[1] === 'scene' ? item : firstPaid(SCENES);   // CHARACTERS[0] = the free character
    var wrap = el('div', 'kq-states');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', scene.name + ', with the ' + chr.name.toLowerCase() + ': ' + LEVEL_TEXT.slice(1).join(', ').toLowerCase());   // "Beach, with the cat: quiet, getting loud, too loud"
    for (var n = 1; n <= 3; n++) {
      var sKey = fileKey(scene, n), cKey = fileKey(chr, n);
      var back = makePicture(ASSETS + 'scene/' + sKey, 'jpg', '', 1024, 1024, 'kq-state-scene', !!JPEG_FIRST[sKey]);
      var pic = document.createElement('picture');
      pic.className = 'kq-state-char';
      var src = document.createElement('source'), img = document.createElement('img');
      src.type = 'image/webp'; src.srcset = ASSETS + 'char/' + cKey + '-500.webp';
      img.src = ASSETS + 'char/' + cKey + '-500.png';
      img.alt = ''; img.width = 500; img.height = 600; img.decoding = 'async';
      pic.appendChild(src); pic.appendChild(img);
      var cell = el('span', 'kq-state');
      cell.appendChild(back); cell.appendChild(pic);
      wrap.appendChild(cell);
    }
    return wrap;
  }
  // Warm-up for the offer dialog (2026-11-23): its tiles were still grey seconds after the tap. The first time the panel
  // is used by a visitor without a key (opened by Style, or the first pointer / touch / focus in a panel that opened
  // after a pause), the browser fetches the files most taps need — the 3 levels of the first
  // paid background and the 3 states of the characters in the Style pill (STYLE_FACE_LIST) — so they come from the
  // cache when a locked thumb is tapped. Primary files only (never a PNG / JPEG fallback), after the page is idle,
  // not with Save-Data, once per page load. No request before the panel opens.
  function offerWarmFiles() {
    var out = [], scene = firstPaid(SCENES), n, k;
    for (n = 1; n <= 3; n++) { k = fileKey(scene, n); out.push(ASSETS + 'scene/' + k + (JPEG_FIRST[k] ? '.jpg' : '.webp')); }
    STYLE_FACE_LIST.forEach(function (f) {
      for (var i = 0; i < CHARACTERS.length; i++) if (CHARACTERS[i].id === f[0] && !CHARACTERS[i].free) {
        for (n = 1; n <= 3; n++) out.push(ASSETS + 'char/' + fileKey(CHARACTERS[i], n) + '-500.webp');
      }
    });
    return out;
  }
  function warmFiles(list) { list.forEach(function (u) { var im = new Image(); im.decoding = 'async'; im.onload = im.onerror = function () { var i = warmKeep.indexOf(im); if (i >= 0) warmKeep.splice(i, 1); }; warmKeep.push(im); im.src = u; }); }
  // the files of one item's row in the dialog (itemStates): free time, shortly before its end
  function itemWarmFiles(itemId) {
    var m = /^(char|scene)-([a-z]+)$/.exec(itemId || ''), out = [], n, k;
    if (!m) return out;
    var chr = m[1] === 'char' ? findItem(CHARACTERS, m[2]) : CHARACTERS[0], scene = m[1] === 'scene' ? findItem(SCENES, m[2]) : firstPaid(SCENES);
    for (n = 1; n <= 3; n++) { k = fileKey(scene, n); out.push(ASSETS + 'scene/' + k + (JPEG_FIRST[k] ? '.jpg' : '.webp')); out.push(ASSETS + 'char/' + fileKey(chr, n) + '-500.webp'); }
    return out;
  }
  function warmOffer() {
    if (warmAsked || !unlockActive() || canUsePaid()) return;   // nothing is locked with a key or during the free time
    warmAsked = true;
    var c = navigator.connection;
    if (c && c.saveData) return;
    var go = function () { warmFiles(offerWarmFiles()); };
    if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 2000 }); else setTimeout(go, 300);
  }
  function fillGrid(grid, kind, items) {
    var open = canUsePaid(), trial = open && !isUnlocked();   // trial: free time (states 1 and 2) — selectable, clock mark
    items.forEach(function (item) {
      var locked = !item.free && !open;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'nm-thumb' + (locked ? ' is-locked' : '');
      var selected = (kind === 'char' ? current.character : current.scene) === item.id;
      b.setAttribute('aria-pressed', selected ? 'true' : 'false');
      b.setAttribute('aria-label', item.name + (locked ? ' (locked)' : (trial && !item.free ? ' (free to try)' : '')));
      b.setAttribute('data-item', kind + '-' + item.id);
      b.appendChild(thumbPicture(kind, item));
      if (locked) b.appendChild(el('span', 'nm-lock', ICON.lock));
      else if (trial && !item.free) b.appendChild(el('span', 'nm-lock nm-clock', ICON.clock));
      b.addEventListener('click', function () {
        if (!locked && !item.free && !canUsePaid()) { refreshGrids(); proClick(kind + '-' + item.id); return; }   // the free time ran out since this grid was built
        if (locked) {   // never becomes "selected": brief white focus flash, then the unlock / interest card
          proClick(kind + '-' + item.id);
          b.classList.add('is-flash');
          setTimeout(function () { b.classList.remove('is-flash'); try { b.blur(); } catch (e) {} }, 700);
          return;
        }
        var changed = selectItem(kind, item.id);
        var all = grid.querySelectorAll('[aria-pressed]');
        for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-pressed', 'true');
        if (changed) signal('setting-change', { what: kind === 'char' ? 'character' : 'scene' });
      });
      grid.appendChild(b);
    });
  }
  // after an unlock (or a FREE_UNTIL window): rebuild both grids without badges, hide the legend
  function refreshGrids() {
    if (charGrid) { charGrid.innerHTML = ''; fillGrid(charGrid, 'char', CHARACTERS); }
    if (sceneGrid) { sceneGrid.innerHTML = ''; fillGrid(sceneGrid, 'scene', SCENES); }
    if (legend) legend.hidden = isUnlocked();
    if (isUnlocked()) dropStyleFaces();   // the faces go with the lock badges
    updateTrialLine();
  }

  /* ---------- locked tap → counted + the unlock dialog (or, without the unlock UI, the inline interest card) ---------- */
  function proClick(item) {
    signal('pro-click', { item: item });
    if (unlockActive()) loadUnlock().then(function (ui) { if (ui) ui.show('thumb', item); });
    else if (interestCard) { interestCard.hidden = false; scrollPanelTo(interestCard); }
    try { root.dispatchEvent(new CustomEvent('kq:pro-click', { bubbles: true, detail: { item: item } })); } catch (e) {}
  }
  // bring an element into the PANEL's view (the panel scrolls itself; the page never moves)
  function scrollPanelTo(node) {
    if (!panelBody || !node) return;
    var bottom = node.offsetTop + node.offsetHeight;
    if (bottom > panelBody.scrollTop + panelBody.clientHeight) {
      var top = Math.max(0, Math.min(node.offsetTop - 12, bottom - panelBody.clientHeight + 12));
      try { panelBody.scrollTo({ top: top, behavior: reducedMotion ? 'auto' : 'smooth' }); } catch (e) { panelBody.scrollTop = top; }
    }
  }

  /* ---------- unlock.js: lazy loader + the API it receives (window.__kqTool) ---------- */
  var unlockPromise = null, unlockUI = null;
  var toolApi = {
    root: root, signal: signal, el: el, button: button, lsGet: lsGet, lsSet: lsSet, lsDel: lsDel,
    isTestMode: isTestMode, reducedMotion: reducedMotion,
    freeUntil: FREE_UNTIL, freeWindow: freeWindow,
    trialMs: TRIAL_MS,                                    // length of the free time (tool-test.html dev buttons)
    mount: function () { return { line: unlockLine, card: interestCard, sticky: unlockSticky, scroller: panelBody }; },   // panel line, fallback card slot, sticky CTA slot, the panel's scroll area (IntersectionObserver root)
    itemStates: itemStates,                               // the offer dialog's row: 3 tiles, quiet → loud (tapped character, or the cat on the tapped background)
    offerWarmFiles: offerWarmFiles,                       // what the first panel open fetches ahead for that row (tests)
    itemIds: CHARACTERS.map(function (c) { return 'char-' + c.id; }).concat(SCENES.map(function (s) { return 'scene-' + s.id; })),   // the fixed list for {item} in unlock.js signals
    placeLine: placeUnlockLine,                           // true = unlocked row at the panel's end (small, muted)
    scrollPanelTo: scrollPanelTo,
    setUnlocked: refreshGrids,                            // key stored → badges off, every item selectable
    openPanel: function () { closeTimerSheet(false); panelForced = true; sheetClosed = false; applyPanel(); },
    showCharacters: function () {                         // thank-you "Choose a character →": panel open at its top (= the character
      closeTimerSheet(false);                             // grid, phones too), focus on the selected character, no page scroll
      panelForced = true; sheetClosed = false; applyPanel();
      if (panelBody) panelBody.scrollTop = 0;
      var b = charGrid && (charGrid.querySelector('[aria-pressed="true"]') || charGrid.querySelector('button'));
      if (b) { try { b.focus({ preventScroll: true }); } catch (e) { try { b.focus(); } catch (x) {} } }
    },
    isPanelOpen: function () { return root.classList.contains('is-panel-open'); },
    pricingJump: function () { notePricingJump('dialog'); },   // the dialog's "See what's included ↓" was pressed (pro-view {via})
    isFullscreen: function () { return expanded || isFullscreen(); },   // the dialog hides its "See what's included" link then
    pauseForRedirect: function () {                       // before location.assign(Stripe)
      if (running) stop('', 'checkout');
      if (expanded) leaveExpanded(false); else if (isFullscreen()) exitFullscreen();
    }
  };
  window.__kqTool = toolApi;
  function loadUnlock() {
    if (!unlockPromise) {
      unlockPromise = import('./unlock-next.js?v=' + UNLOCK_V).then(function (mod) {
        unlockUI = mod.default(toolApi);
        return unlockUI;
      }).catch(function (e) { try { console.error('[kq] unlock.js failed to load', e); } catch (x) {} return null; });
    }
    return unlockPromise;
  }
  // price card in the pricing section (index.html #pro-card[data-kq-unlock-card]): Unlock → /checkout directly,
  // "Already unlocked? Restore" → the dialog; unlock.js loads on the first interaction and, once a key is stored,
  // rewrites the card's actions block to "✓ Unlocked · Manage"
  var proCardEl = document.getElementById('pro-card');
  if (proCardEl && unlockActive()) {
    var preload = function () { loadUnlock(); };
    proCardEl.addEventListener('pointerenter', preload, { once: true });
    proCardEl.addEventListener('focusin', preload, { once: true });
    proCardEl.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-kq-unlock],[data-kq-restore]') : null;
      if (!t) return;
      ev.preventDefault();
      loadUnlock().then(function (ui) { if (ui) ui.cardAction(t); });
    });
  }
  // the card below the fold: same text, same button, from:"card"
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-kq-interest]') : null;
    if (!t) return;
    ev.preventDefault();
    signal('pro-click', { item: 'interest', from: 'card' });
    t.disabled = true;
    var thanks = document.querySelector('[data-kq-interest-thanks]');
    if (thanks) { thanks.hidden = false; thanks.setAttribute('role', 'status'); }
  });

  /* ---------- microphone list (all selects stay in sync) ---------- */
  function fillMicList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (devices) {
      var inputs = devices.filter(function (d) { return d.kind === 'audioinput'; });
      var currentId = (track && track.getSettings && track.getSettings().deviceId) || lsGet(LS_MIC) || '';
      micSelects.forEach(function (sel) {
        sel.innerHTML = '';
        if (!inputs.length) {
          var o = document.createElement('option'); o.value = ''; o.textContent = 'No microphone found'; sel.appendChild(o); return;
        }
        inputs.forEach(function (d, i) {
          var o = document.createElement('option');
          o.value = d.deviceId;
          o.textContent = cleanMicLabel(d.label, i);
          if (d.deviceId === currentId || (!currentId && d.deviceId === 'default')) o.selected = true;
          sel.appendChild(o);
        });
      });
    }).catch(function () {});
  }
  function switchMic(id) {
    lsSet(LS_MIC, id);
    micSelects.forEach(function (sel) { if (sel.value !== id) sel.value = id; });
    if (!running || !ctx) return;          // applied on the next start
    getMic(id).then(function (s) {
      attachStream(s);
      smoothed = 0;
      setMessage('');
      signal('mic-switch', {});
      fillMicList();
    }).catch(function (err) {
      var e = errorText(err);
      setMessage(e.text, 'error');
      micError(e.reason);
    });
  }
  if (navigator.mediaDevices && 'ondevicechange' in navigator.mediaDevices) {
    navigator.mediaDevices.addEventListener('devicechange', function () { if (running) fillMicList(); });
  }

  /* ---------- fullscreen: native API, or "expanded" mode where it is missing (iPhone Safari) ---------- */
  var expanded = false, expandedHistory = false, fsHint = null;
  function fullscreenSupported() { return !!(stage.requestFullscreen || stage.webkitRequestFullscreen); }
  function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function updateFsBtn() {
    var on = isFullscreen() || expanded;
    root.classList.toggle('is-fullscreen', on);
    if (fsBtn) fsBtn.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
    if (fsText) fsText.textContent = on ? 'Exit' : 'Fullscreen';
  }
  function toggleFullscreen() {
    if (!fullscreenSupported()) { if (expanded) leaveExpanded(false); else enterExpanded(); return; }
    if (isFullscreen()) { exitFullscreen(); return; }
    var p;
    try { p = stage.requestFullscreen ? stage.requestFullscreen() : stage.webkitRequestFullscreen(); } catch (e) { return; }
    if (p && p.catch) p.catch(function () {});
    signal('fullscreen', { mode: 'native' });
  }
  function exitFullscreen() {
    try {
      var p = document.exitFullscreen ? document.exitFullscreen() : (document.webkitExitFullscreen && document.webkitExitFullscreen());
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  document.addEventListener('fullscreenchange', updateFsBtn);
  document.addEventListener('webkitfullscreenchange', updateFsBtn);

  // expanded mode: the stage is fixed over the whole page, body scroll locked; Escape or the back button exits
  function enterExpanded() {
    expanded = true;
    root.classList.add('is-expanded');
    document.documentElement.classList.add('nm-lock');
    try { history.pushState({ nmExpanded: true }, ''); expandedHistory = true; } catch (e) { expandedHistory = false; }
    updateFsBtn();
    showFsHintOnce();
    signal('fullscreen', { mode: 'expanded' });
  }
  function leaveExpanded(fromHistory) {
    if (!expanded) return;
    expanded = false;
    root.classList.remove('is-expanded');
    document.documentElement.classList.remove('nm-lock');
    removeFsHint();
    updateFsBtn();
    if (!fromHistory && expandedHistory) { expandedHistory = false; try { history.back(); } catch (e) {} }
    expandedHistory = false;
  }
  window.addEventListener('popstate', function () { if (expanded) leaveExpanded(true); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var dialogOpen = !!document.querySelector('dialog[open]');   // an open unlock dialog handles its own Escape
    if (timerOpen && !dialogOpen) { closeTimerSheet(true); return; }   // timer sheet = Cancel
    // panel opened by the Style pill before the first start: Escape closes it first
    if (!everStarted && root.classList.contains('is-panel-open') && !dialogOpen) { closePanel(true); return; }
    if (expanded) leaveExpanded(false);
  });
  function removeFsHint() { if (fsHint && fsHint.parentNode) fsHint.parentNode.removeChild(fsHint); fsHint = null; }
  function showFsHintOnce() {
    if (lsGet(LS_FS_HINT) === '1' || fsHint) return;
    lsSet(LS_FS_HINT, '1');
    fsHint = el('div', 'nm-hint'); fsHint.setAttribute('role', 'status');
    fsHint.appendChild(el('span', '', 'For a true full screen, add this page to your Home Screen.'));
    var x = button('nm-hint-x', 'Dismiss', ICON.close);
    x.addEventListener('click', removeFsHint);
    fsHint.appendChild(x);
    stage.appendChild(fsHint);
  }

  /* ---------- quiet-time timer: button (top-right row), sheet, pill (2026-11-07; bound to the meter 2026-11-09) ---------- */
  // States: none → set (waiting, pill shows the full length) → running (counts only while the meter runs) → paused
  // (meter paused: remaining ms frozen) → done (0:00: the meter pauses itself, no sound). Meter Start/Resume → running, meter Pause → paused.
  var timerBtn, timerSheet, timerSaveBtn, timerRemoveBtn, timerChips = [], timerInput, timerOpen = false, timerSeconds = TIMER_DEFAULT;
  var timerPill = null, timerTime = null, timerLive = null, timerFill = null, timerLastLive = '';
  var timerState = 'none', timerLen = 0, timerRemaining = 0, timerTarget = 0, timerInterval = 0, timerStartSent = false;

  function savedTimerSeconds() {
    var v = parseInt(lsGet(LS_TIMER), 10);
    return (v >= 60 && v <= TIMER_MAX_MIN * 60 && v % 60 === 0) ? v : TIMER_DEFAULT;
  }
  function customMinutes() {   // the Custom field: a valid 1–90 number, 0 = empty, -1 = out of range
    if (!timerInput || timerInput.value === '') return 0;
    var m = parseInt(timerInput.value, 10);
    return (m >= 1 && m <= TIMER_MAX_MIN && String(m) === timerInput.value.trim()) ? m : -1;
  }
  // Same look as the settings sheet: grey round × top-right (same class and position), section heading, one white Save pill
  function buildTimerSheet() {
    timerSheet = el('div', 'nm-tsheet');
    timerSheet.id = 'nm-timer-sheet';
    timerSheet.setAttribute('role', 'dialog'); timerSheet.setAttribute('aria-label', 'Timer'); timerSheet.setAttribute('aria-modal', 'false');
    timerSheet.hidden = true;
    var x = button('nm-sheet-close', 'Close timer settings', ICON.close);
    x.addEventListener('click', function () { closeTimerSheet(true); });
    timerSheet.appendChild(x);
    timerSheet.appendChild(el('h3', 'nm-h', 'Timer'));
    // presets: a radio group with a roving tabindex — arrow keys move AND select, like native radios
    var chips = el('div', 'nm-tchips'); chips.setAttribute('role', 'radiogroup'); chips.setAttribute('aria-label', 'Minutes');
    TIMER_PRESETS.forEach(function (m, i) {
      var c = el('button', 'nm-tchip', m + ' min'); c.type = 'button';
      c.setAttribute('role', 'radio'); c.setAttribute('data-min', String(m));
      c.addEventListener('click', function () { setTimerSelection(m * 60, true); });
      c.addEventListener('keydown', function (e) {
        var d = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : ((e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 0);
        var to = d ? (i + d + TIMER_PRESETS.length) % TIMER_PRESETS.length : (e.key === 'Home' ? 0 : (e.key === 'End' ? TIMER_PRESETS.length - 1 : -1));
        if (to < 0) return;
        e.preventDefault();
        setTimerSelection(TIMER_PRESETS[to] * 60, true);
        try { timerChips[to].focus({ preventScroll: true }); } catch (x) {}
      });
      chips.appendChild(c); timerChips.push(c);
    });
    timerSheet.appendChild(chips);
    var custom = el('label', 'nm-tcustom');
    custom.appendChild(el('span', '', 'Custom'));
    timerInput = document.createElement('input');
    timerInput.type = 'number'; timerInput.className = 'nm-tinput';
    timerInput.min = '1'; timerInput.max = String(TIMER_MAX_MIN); timerInput.step = '1';
    timerInput.placeholder = 'e.g. 45';
    timerInput.setAttribute('inputmode', 'numeric');
    timerInput.setAttribute('aria-label', 'Custom length in minutes, 1 to ' + TIMER_MAX_MIN);
    timerInput.setAttribute('aria-describedby', 'nm-timer-hint');
    timerInput.addEventListener('input', function () {
      var m = customMinutes();
      if (m > 0) setTimerSelection(m * 60, false);
      else updateTimerSave();   // empty or out of range: chips keep their state, Save follows the validity
    });
    timerInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!timerSaveBtn.disabled) saveTimer(); } });
    custom.appendChild(timerInput);
    custom.appendChild(el('span', '', 'min'));
    timerSheet.appendChild(custom);
    var hint = el('p', 'nm-thint', '1–90 minutes'); hint.id = 'nm-timer-hint';
    timerSheet.appendChild(hint);
    timerSaveBtn = button('nm-pill nm-tsave', '', 'Save');
    timerSaveBtn.addEventListener('click', saveTimer);
    timerSheet.appendChild(timerSaveBtn);
    // "Remove timer": text link under Save, shown only while a timer exists — same as the pill's ✕, then the sheet closes
    timerRemoveBtn = button('nm-tremove', '', 'Remove timer');
    timerRemoveBtn.hidden = true;
    timerRemoveBtn.addEventListener('click', function () { closeTimerSheet(false); closeTimer(); });   // closeTimer() focuses the Timer button
    timerSheet.appendChild(timerRemoveBtn);
    stage.appendChild(timerSheet);
  }
  // seconds → chips (the matching preset is checked, else none; the checked or first chip is the tab stop); fromChip clears Custom
  function setTimerSelection(seconds, fromChip) {
    timerSeconds = seconds;
    var checkedAt = -1;
    timerChips.forEach(function (c, i) {
      var on = parseInt(c.getAttribute('data-min'), 10) * 60 === seconds;
      if (on) checkedAt = i;
      c.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    timerChips.forEach(function (c, i) { c.tabIndex = i === (checkedAt < 0 ? 0 : checkedAt) ? 0 : -1; });
    if (timerInput && fromChip) timerInput.value = '';
    else if (timerInput && checkedAt < 0 && timerInput.value !== String(seconds / 60)) timerInput.value = String(seconds / 60);
    updateTimerSave();
  }
  function updateTimerSave() { if (timerSaveBtn) timerSaveBtn.disabled = customMinutes() < 0; }   // disabled only while Custom is out of 1–90
  function openTimerSheet() {
    if (timerOpen) return;
    timerOpen = true;
    setTimerSelection(timerState !== 'none' ? timerLen : savedTimerSeconds(), false);   // an existing timer: its length is preselected
    if (timerInput && timerChips.some(function (c) { return c.getAttribute('aria-checked') === 'true'; })) timerInput.value = '';
    timerRemoveBtn.hidden = timerState === 'none';
    timerSheet.hidden = false;
    root.classList.add('is-timer-open');
    timerBtn.setAttribute('aria-expanded', 'true');
    applyPanel();   // hides the settings panel while the sheet is open
    var first = timerChips.filter(function (c) { return c.tabIndex === 0; })[0];
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) {} }
  }
  // ×, Escape, the button again (no change), or after Save; focusBtn = the Timer button takes the focus back
  function closeTimerSheet(focusBtn) {
    if (!timerOpen) return;
    timerOpen = false;
    timerSheet.hidden = true;
    root.classList.remove('is-timer-open');
    timerBtn.setAttribute('aria-expanded', 'false');
    applyPanel();   // the panel comes back where it was (paused, or opened by Style)
    if (focusBtn) { try { timerBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
  // Save: a new timer of the chosen length (replaces an existing one, no cancel signal). Meter running → counts at once,
  // otherwise it waits ("set") until the meter starts.
  function saveTimer() {
    var m = customMinutes();
    if (m < 0) return;
    var seconds = m > 0 ? m * 60 : timerSeconds;
    if (!(seconds >= 60 && seconds <= TIMER_MAX_MIN * 60)) seconds = TIMER_DEFAULT;
    lsSet(LS_TIMER, String(seconds));
    closeTimerSheet(true);
    if (!timerPill) buildTimerPill();
    timerLen = seconds;
    timerStartSent = false;
    signal('timer-set', { seconds: String(seconds) });
    resetTimer();
    setTimerState(running ? 'running' : 'set');
  }
  // ↻ and Save: remaining back to the full length; a running timer gets a fresh target
  function resetTimer() {
    timerRemaining = timerLen * 1000;
    timerTarget = Date.now() + timerRemaining;
    timerLastLive = '';
  }
  function setTimerState(state) {
    timerState = state;
    clearInterval(timerInterval); timerInterval = 0;
    if (state === 'running') {
      timerTarget = Date.now() + timerRemaining;
      timerInterval = setInterval(renderTimer, 250);
      if (!timerStartSent) { timerStartSent = true; signal('timer-start', { seconds: String(timerLen) }); }
    }
    root.classList.toggle('is-timer', state !== 'none');
    root.classList.toggle('is-timer-running', state === 'running');          // green ring on the Timer button; CSS hides the pill's ↻ ✕
    root.classList.toggle('is-timer-set', state === 'set' || state === 'paused');   // amber ring
    if (timerPill) {
      timerPill.classList.toggle('is-waiting', state === 'set');
      timerPill.classList.toggle('is-paused', state === 'paused');
      timerPill.classList.toggle('is-done', state === 'done');
      timerPill.setAttribute('aria-label', state === 'paused' ? 'Timer paused' : 'Quiet-time timer');
    }
    renderTimer();
  }
  // the meter's start() and stop() call these: the timer counts only while the meter runs
  function onMeterStart() { if (timerState === 'set' || timerState === 'paused') setTimerState('running'); }
  function onMeterStop() {
    if (timerState !== 'running') return;
    timerRemaining = Math.max(0, timerTarget - Date.now());
    setTimerState('paused');
  }
  function buildTimerPill() {
    timerPill = el('div', 'nm-tpill'); timerPill.setAttribute('role', 'group'); timerPill.setAttribute('aria-label', 'Quiet-time timer');
    var pauseGlyph = el('span', 'nm-tpause', '⏸'); pauseGlyph.setAttribute('aria-hidden', 'true');   // shown by CSS in .is-paused only
    timerTime = el('span', 'nm-ttime'); timerTime.setAttribute('aria-hidden', 'true');   // ticks every 250 ms: never read aloud itself
    timerLive = el('span', 'sr-only'); timerLive.setAttribute('aria-live', 'polite'); timerLive.setAttribute('aria-atomic', 'true');
    var bar = el('span', 'nm-tbar'); bar.setAttribute('aria-hidden', 'true');
    timerFill = el('span', 'nm-tfill'); bar.appendChild(timerFill);
    var re = button('nm-tbtn nm-trestart', 'Restart timer', '↻');
    re.addEventListener('click', restartTimer);
    var x = button('nm-tbtn nm-tclose', 'Close timer', '✕');
    x.addEventListener('click', closeTimer);
    timerPill.appendChild(pauseGlyph); timerPill.appendChild(timerTime); timerPill.appendChild(timerLive); timerPill.appendChild(bar); timerPill.appendChild(re); timerPill.appendChild(x);
    stage.appendChild(timerPill);
  }
  function timerLeftSeconds() {
    var ms = timerState === 'running' ? timerTarget - Date.now() : timerRemaining;
    return Math.max(0, Math.ceil(ms / 1000));
  }
  function renderTimer() {
    if (!timerPill) return;
    var left = timerLeftSeconds();
    var m = Math.floor(left / 60), s = left % 60;
    timerTime.textContent = m + ':' + (s < 10 ? '0' : '') + s;
    timerFill.style.width = (timerLen ? left / timerLen * 100 : 0).toFixed(1) + '%';
    if (timerState === 'running' || timerState === 'done') {
      var live = '';   // the live region speaks only at full minutes, in the last 10 s and at the end
      if (left === 0) live = 'Time is up';
      else if (left <= 10) live = left + (left === 1 ? ' second left' : ' seconds left');
      else if (s === 0) live = m + (m === 1 ? ' minute left' : ' minutes left');
      if (live && live !== timerLastLive) { timerLastLive = live; timerLive.textContent = live; }
    }
    if (left === 0 && timerState === 'running') finishTimer();
  }
  // 0:00: done first (so stop()'s onMeterStop() sees no running timer), then the meter pauses through the Pause button's
  // own path — mic and wake lock released, Resume shown, the settings panel as after a manual pause. No sound: the red
  // pill with the empty bar is the signal (chime removed 2026-11-09; a sound with an on/off switch is in the GEO-PLAN backlog).
  function finishTimer() {
    timerRemaining = 0;
    setTimerState('done');   // CSS: red pill, ↻ ✕ back
    signal('timer-done', {});
    if (running) stop('', 'timer');
  }
  // ↻: remaining back to the full length, the state stays (running keeps counting, set / paused keep waiting);
  // after 0:00 it is a new run in the waiting state (the meter is paused then): Resume starts the count and sends
  // timer-start again. If the meter was resumed before ↻, the new run counts at once.
  function restartTimer() {
    if (!timerLen || timerState === 'none') return;
    resetTimer();
    if (timerState === 'done') { timerStartSent = false; setTimerState(running ? 'running' : 'set'); }
    else setTimerState(timerState);
  }
  // ✕ on the pill or "Remove timer" in the sheet: remove the timer entirely (timer-cancel unless it was done)
  function closeTimer() {
    if (!timerPill) return;
    if (timerState !== 'done') signal('timer-cancel', { remaining: minutesBucket(timerLeftSeconds() * 1000) });
    if (timerPill.parentNode) timerPill.parentNode.removeChild(timerPill);
    timerPill = timerTime = timerLive = timerFill = null;
    timerRemaining = 0;
    setTimerState('none');
    try { timerBtn.focus({ preventScroll: true }); } catch (e) {}
  }
  // background tabs throttle timers: re-read the clock as soon as the tab is visible again
  document.addEventListener('visibilitychange', function () { if (!document.hidden && timerState === 'running') renderTimer(); });

  /* ---------- hash → open the targeted FAQ <details> (privacy link on the overlay) ---------- */
  function openHashDetails() {
    var id = (location.hash || '').slice(1);
    if (!id) return;
    var d = document.getElementById(id);
    if (d && d.tagName === 'DETAILS') d.open = true;
  }
  window.addEventListener('hashchange', openHashDetails);

  /* ---------- init ---------- */
  buildControls();
  openHashDetails();
  playBtn.addEventListener('click', function () { if (running) stop(); });
  if (startBtn) startBtn.addEventListener('click', function () { if (!running) start(); });
  setPlayState(false);
  if (indicator) {
    indicator.setAttribute('role', 'meter'); indicator.setAttribute('aria-label', 'Room loudness');
    indicator.setAttribute('aria-valuemin', '0'); indicator.setAttribute('aria-valuemax', '100');
    indicator.setAttribute('aria-valuetext', LEVEL_TEXT[1]);
  }
  applyIndicator(indicatorKind);
  root.setAttribute('data-level', '1');
  measureAbove();
  root.classList.add('is-ready');
  reportVisit();
  if (trialOn() && trialLeftMs() <= 0) trialEndOnce('load');   // free time used up before its pause happened (page closed while running): counted once
  lsDel(LS_FEEDBACK);   // the feedback thumbs line was removed 2026-11-24: its old note is not kept
  scheduleAbout();
  watchProCard();
  if (unlockActive() && (window.__kqUnlock || lsGet(LS_LICENSE) || (document.body && document.body.hasAttribute('data-kq-unlock-gate')))) loadUnlock();
  window.addEventListener('pagehide', function () { if (running) stop('', 'leave'); });
})();
