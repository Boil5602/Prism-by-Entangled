/*
  PRISM - popup interception (spec section 30), MAIN world, document_start.

  A popup is code, so it is intercepted UNEXECUTED: window.open returns a stub
  WindowProxy (focus(), closed, ...) so the launching page's scripts carry on
  without "disable your popup blocker" nagging - and no window exists, no
  navigation occurs, no impression is fabricated.

  Policy is prism-core's (src/core-popups.js, bundled from
  packages/core/src/popups.ts) evaluated here synchronously against a
  snapshot the isolated-world UI pushes in (its store is the authority). This
  file decides nothing itself: it observes the human's last click (for the
  click-consistency rule), counts windows per gesture (burst rule), asks
  core, and reports every interception to the UI over a DOM event.
*/
(function () {
  "use strict";
  // read once and taken away (2026-12-29, masking): the page finds no PrismPopups on its window
  var core = window.PrismPopups;
  try { delete window.PrismPopups; } catch (x0) {}
  if (window.__prismPopupHook) return;
  window.__prismPopupHook = true;
  if (!core) return;

  var policy = new core.PopupPolicy(null);
  var site = location.hostname;

  // ---- the human's last gesture: which URL did they visibly activate?
  var gesture = { url: "", at: 0, windows: 0 };
  var press = window.__prismPress;
  try { delete window.__prismPress; } catch (x) {}   // read once: the page cannot swap it after this
  function noteGesture(e) {
    var t = e.target, href = "";
    try {
      var a = t && t.closest ? t.closest("a[href]") : null;
      if (a) href = a.href;
    } catch (x) {}
    // what the press was on (a link's text, a link with no address, plain ground) is read by src/press.js, the same reading the
    // isolated world makes for the new-tab check (src/popups-ui.js), so the two never judge one press differently
    var r = press ? press.read(t, href) : { names: "", bare: false, plain: false };
    gesture = { url: href, names: r.names, bare: r.bare, at: Date.now(), windows: 0, plain: r.plain };
  }
  ["pointerdown", "mousedown", "keydown", "touchstart"].forEach(function (ev) {
    addEventListener(ev, noteGesture, true);
  });
  function currentGesture() {
    // a gesture is "current" for a second; after that an open has no click behind it. On a page that is busy (still loading) the
    // site's own handler can run later than that, and a new tab the person asked for was blocked (B-494, 2026-11-18): the press
    // also counts while the browser itself still holds it as active, which it does for about five seconds.
    var age = Date.now() - gesture.at, held = false;
    try { held = !!(navigator.userActivation && navigator.userActivation.isActive); } catch (x) {}
    if (age > 1000 && !(held && age <= 5500)) return null;
    gesture.windows += 1;
    return { url: gesture.url, names: gesture.names, bare: gesture.bare, windowsThisGesture: gesture.windows };
  }

  // (Input isolation for the PRISM button lives in src/popups-guard.js - the
  // isolated world owns the closed shadow root, so only it can route an event
  // to the element inside; from here composedPath() ends at the host.)

  // ---- policy snapshot from the isolated world (the store of record)
  document.addEventListener("prism-popup-policy", function (e) {
    try { if (e.detail && e.detail.state) policy.replace(JSON.parse(e.detail.state)); } catch (x) {}
    try { if (e.detail && e.detail.stoppedHere) stoppedHere = true; } catch (x) {}
  });
  // ask for the current snapshot (the UI may already be up)
  try { document.dispatchEvent(new CustomEvent("prism-popup-ready")); } catch (x) {}

  // ---- the stub WindowProxy: enough surface for launcher error handling
  function stubWindow(url, late) {
    // an address given to the stub after it was made (location = ..., location.href = ..., assign, replace) is kept and, for a
    // blank window a press asked for, passed on to be judged (lateWindow below)
    var href = url || "about:blank";
    function setHref(u) { href = String(u); if (late) { try { late(href); } catch (x) {} } }
    var loc = { assign: setHref, replace: setHref, reload: function () {}, toString: function () { return href; } };
    try { Object.defineProperty(loc, "href", { get: function () { return href; }, set: setHref, enumerable: true }); } catch (x) { loc.href = href; }
    var stub = {
      closed: false, name: "", opener: window,
      document: { write: function () {}, writeln: function () {}, close: function () {}, body: null, title: "" },
      focus: function () {}, blur: function () {}, close: function () { stub.closed = true; },
      postMessage: function () {}, addEventListener: function () {}, removeEventListener: function () {},
      moveTo: function () {}, resizeTo: function () {}, alert: function () {}, print: function () {},
    };
    try { Object.defineProperty(stub, "location", { get: function () { return loc; }, set: setHref, enumerable: true }); } catch (x) { stub.location = loc; }
    return stub;
  }

  function report(attempt, decision) {
    try { document.dispatchEvent(new CustomEvent("prism-popup", { detail: { attempt: attempt, decision: decision } })); } catch (x) {}
  }

  function resolveUrl(u) {
    if (!u) return "";
    try { return new URL(String(u), location.href).href; } catch (x) { return String(u); }
  }
  /** Decide one open() for this page (whichever frame's open() it is). */
  function decide(url) {
    var abs = resolveUrl(url);
    var g = currentGesture();
    var attempt = { site: site, url: abs };
    if (g) attempt.gesture = g;
    var decision;
    try { decision = policy.evaluate(attempt); } catch (x) { decision = { action: "intercept", reason: "policy error" }; }
    return { attempt: attempt, decision: decision, abs: abs };
  }
  // ---- the tab itself sent to another site (2026-11-25, aether.bar: a press anywhere on the page asked for a window and, with
  // or without it, sent the tab to an advertiser's address). A page's script cannot be kept from setting the address, but the
  // browser says so before it goes (the Navigation API's navigate event, where a browser has it) and the going can be refused.
  // Refused only when all of these hold: a script did it (not the person's own press on a link, not Back, not a reload, not a
  // form being sent); it leaves this site; core's policy would stop a window to the same address (so a destination allowed by
  // the person, a sign-in, a payment page, the link that was pressed and a link that names the site all go); and there is a sign
  // of the trick. The signs: the host is on a named list; a window was asked for within the last 3 s; a window or a redirect to
  // the same host was stopped on this page; another redirect was stopped within the last 5 s; the press before it was on no link
  // and no button (measured on aether.bar: a press on the heading, 555 ms, the tab sent away, and no window asked for); or the
  // PRISM has stopped a pop on this page in this visit (popups-ui.js says so), with a press or with none (2026-11-26, aether.ist
  // on an iPhone: about 10 s after the load, with no press at all, the page's ad script sent the tab to an advertiser; two of its
  // pops were held by then). A redirect with no press before it and none of the other signs goes as it always did (a page that
  // moves to its new address, a sign-in that sends the person on). A browser without the event: nothing is done.
  // Decision 2026-11-26: with no press at all, a script's move of the tab to another site is stopped on any site, sign or no sign,
  // once the page is more than 3 s old. In its first 3 s a page may still pass the person on (a short link, a page that moved, a
  // sign-in that starts by itself); there the other signs alone decide.
  function sincePageStart() { try { return performance.now(); } catch (x) { return 0; } }
  var lastOpenAt = 0, lastStopAt = 0, stoppedHosts = {}, stoppedHere = false;
  function hostOf(u) { try { return new URL(u, location.href).hostname; } catch (x) { return ""; } }
  try {
    if (window.navigation && typeof navigation.addEventListener === "function") navigation.addEventListener("navigate", function (e) {
      try {
        if (!e.cancelable || e.userInitiated || e.hashChange || e.downloadRequest != null || e.formData) return;
        if (e.navigationType === "traverse" || e.navigationType === "reload") return;
        var url = (e.destination && e.destination.url) || "";
        if (!/^https?:/i.test(url)) return;
        var h = hostOf(url);
        if (!h || h === location.hostname) return;
        var attempt = { site: site, url: url, redirect: true };
        var age = Date.now() - gesture.at, held = false;
        try { held = !!(navigator.userActivation && navigator.userActivation.isActive); } catch (x) {}
        // the press, as an open() would see it, but a redirect is not a window and is not counted as one
        var pressed = age <= 1000 || (held && age <= 5500);
        if (pressed) attempt.gesture = { url: gesture.url, names: gesture.names, bare: gesture.bare, windowsThisGesture: 1 };
        var decision = policy.evaluate(attempt);
        if (decision.action !== "intercept") return;
        var now = Date.now();
        var sign = decision.list ? "on a named list" : (now - lastOpenAt < 3000) ? "a window was asked for with it" : stoppedHosts[h] ? "it was stopped here before"
          : (now - lastStopAt < 5000) ? "another was stopped just before" : (pressed && gesture.plain) ? "your press was not on a link or a button"
          : stoppedHere ? "pops were stopped on this page" : (!pressed && sincePageStart() > 3000) ? "nothing was pressed" : "";
        if (!sign) return;
        e.preventDefault();
        stoppedHosts[h] = 1; lastStopAt = now;
        report(attempt, { action: "intercept", reason: "this tab was being sent there (" + sign + ")", list: decision.list });
      } catch (x) {}
    });
  } catch (x) {}

  // A blank window that a press asked for (2026-12-06). A page that has to ask its server where a link leads opens a blank
  // window in the press and gives it the address when the answer comes; stopped as a blank window, the link went nowhere and
  // the list had nothing to open. The blank window is still not opened. When the page gives it an address, that address is
  // judged as an open() from the same press would have been (one window for the press, the lists, the names, all as before):
  // allowed, the window is opened then; stopped, it is listed under its real address, so the person can open it from the list.
  // A browser that refuses the late window (the press too old for it) leaves it in the list the same way. No address in 4 s,
  // or the page closes it: it is counted as the blank window it was. After 5.5 s the press no longer counts.
  function lateWindow(win, native, d, name, features) {
    var g = d.attempt.gesture, at = Date.now(), real = null, used = false, told = false;
    function tellBlank() { if (!told && !used) { told = true; report(d.attempt, d.decision); } }
    var timer = setTimeout(tellBlank, 4000);
    function go(u) {
      if (real) { try { real.location.href = u; } catch (x) {} return; }
      var abs = resolveUrl(u);
      if (used || !/^(https?:|blob:|data:)/i.test(abs)) return;
      used = true; clearTimeout(timer);
      var attempt = { site: site, url: abs };
      if (Date.now() - at <= 5500) attempt.gesture = { url: g.url, names: g.names, bare: g.bare, windowsThisGesture: 1 };
      var decision;
      try { decision = policy.evaluate(attempt); } catch (x) { decision = { action: "intercept", reason: "policy error" }; }
      if (decision.action === "allow") {
        try { real = native.call(win, abs, name, features); } catch (x) { real = null; }
        if (real) return;
        decision = { action: "intercept", reason: "the browser did not open it" };
      }
      try { var sh = hostOf(abs); if (sh) stoppedHosts[sh] = 1; } catch (x) {}
      report(attempt, decision);
    }
    var stub = stubWindow("", go);
    stub.close = function () { stub.closed = true; if (real) { try { real.close(); } catch (x) {} return; } clearTimeout(timer); tellBlank(); };
    return stub;
  }

  /** Replace `win.open` with the policy-checked version (top window, or a same-origin frame's). */
  function wrapOpen(win) {
    var native = win.open;
    var wrapped = function (url, name, features) {
      var d = decide(url);
      lastOpenAt = Date.now();
      if (d.decision.action === "allow") return native.call(win, url, name, features);
      if (d.attempt.gesture && d.decision.reason === "blank window (bounce)") return lateWindow(win, native, d, name, features);
      try { var sh = hostOf(d.abs); if (sh) stoppedHosts[sh] = 1; } catch (x) {}
      report(d.attempt, d.decision);
      return stubWindow(d.abs);
    };
    try { Object.defineProperty(wrapped, "toString", { value: function () { return "function open() { [native code] }"; } }); } catch (x) {}
    win.open = wrapped;
  }
  wrapOpen(window);

  // Popunder scripts (measured on aether.ist: createElement("iframe") ->
  // iframe.contentWindow.open(url) -> frame removed) call a FRAME's open(),
  // a different function from the page's. Wrap it the moment the frame's
  // window is handed out. Same-origin (about:blank) frames only; a
  // cross-origin frame throws here and is left to the tab backstop (bg.js).
  try {
    var cwDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow");
    if (cwDesc && cwDesc.get) {
      Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        configurable: true, enumerable: cwDesc.enumerable,
        get: function () {
          var w = cwDesc.get.call(this);
          try { if (w && !w.__prismPopupHook) { w.__prismPopupHook = true; wrapOpen(w); } } catch (x) { /* cross-origin: backstop */ }
          return w;
        },
      });
    }
  } catch (x) {}
})();
