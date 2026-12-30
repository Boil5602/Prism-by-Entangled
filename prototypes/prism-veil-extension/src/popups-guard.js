/*
  PRISM - input guard for the PRISM button (spec section 30). Isolated world,
  document_start, so its window-capture listeners are registered BEFORE any
  page script's - a popunder's document-level mousedown catcher included.

  Any pointer/mouse/click/key event whose path crosses the button's host is
  stopped dead here, then handed to the real element inside the (closed)
  shadow root via ShadowRoot.elementFromPoint - which only this world, the
  root's owner, can do. Native defaults still run (a checkbox still toggles),
  and no page listener ever sees the event. Form controls are stop-only: a
  synthetic click on them would activate a second time.

  Also the dev reload hook: a page on 127.0.0.1 / localhost may dispatch
  "prism-dev-reload" to have the extension reload itself (nothing else can).
*/
(function () {
  "use strict";
  var PV = window.__prismVeilNS || (window.__prismVeilNS = {});
  // the button's element has a name of this load (src/dom.js, PV.TAG, which is there by the time a press comes)
  function uiTag() { try { return String((PV.TAG && PV.TAG()) || "prism-popup-button"); } catch (e) { return "prism-popup-button"; } }

  // A PRISM panel that closes with the finger still down leaves nothing under the finger but the page (B-626, 2026-11-28, a report
  // from Safari on an iPhone that a tap off the quick bar or the menu opened the link under it; in headless Firefox a finger that
  // moved 14 px before it lifted closed the bar as a drag, the clear layer went with it, and the page got the lift). Every closer
  // of a panel calls PV.pressShield: the press that is going on, or that ended a moment ago, is taken to its end here and its
  // click with it, and a clear layer handed over stays where it is for that long (it also covers frames, which this window's
  // listeners do not see). The next press is the page's. A mouse closes on the click itself and needs none of this.
  var SHIELD_MS = 350, fingerDown = false, liftAt = 0, shield = false, kept = [], keptT = 0;
  function fingerOf(e) { return e.type.indexOf("touch") === 0 || e.pointerType === "touch" || e.pointerType === "pen"; }
  function shieldOn() {
    if (!shield) return false;
    if (fingerDown || Date.now() - liftAt < SHIELD_MS) return true;
    shieldOff(); return false;
  }
  function shieldOff() {
    shield = false; if (keptT) { clearInterval(keptT); keptT = 0; }
    kept.splice(0).forEach(function (l) { try { l.remove(); } catch (e) {} });
  }
  PV.pressShield = function (layer) {
    if (!(fingerDown || Date.now() - liftAt < SHIELD_MS)) { if (layer) { try { layer.remove(); } catch (e) {} } return false; }
    shield = true; if (layer) kept.push(layer);
    if (!keptT) keptT = setInterval(shieldOn, 100);
    return true;
  };
  ["touchcancel", "pointercancel"].forEach(function (type) {
    addEventListener(type, function (e) { if (fingerOf(e)) { fingerDown = false; liftAt = Date.now(); } }, { capture: true, passive: true });
  });
  ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick", "touchstart", "touchend", "keydown", "keyup", "keypress"].forEach(function (type) {
    addEventListener(type, function (e) {
      if ((type === "touchstart" || type === "pointerdown") && fingerOf(e)) { if (shield) shieldOn(); fingerDown = true; }   // a shield past its time is ended before a new press begins
      else if ((type === "touchend" || type === "pointerup") && fingerOf(e)) { fingerDown = false; liftAt = Date.now(); }
      if (PV.__buzz && type === "click") { e.stopImmediatePropagation(); return; }   // the turn of the unseen switch that gives the tick in the hand (popups-ui.js, buzz): nobody's click
      if (e.__prismInner) return;
      if (e.key === "Escape") return;   // Escape always reaches the UI's own closers
      var path = e.composedPath ? e.composedPath() : [];
      var direct = false;
      for (var i = 0; i < path.length; i++) { if (path[i] && path[i].localName === uiTag()) { direct = true; break; } }
      // Not in the path? The site may have painted an invisible layer over the
      // button. Claim by coordinates instead (the UI knows its own boxes).
      var ours = direct;
      if (!ours) { try { ours = !!(PV.uiHit && PV.uiHit(e)); } catch (x) {} }
      // A report pick is on: every press is the pick's, wherever it lands, so a page's own catcher over everything (aether.ist adds one
      // again at every pointer move, 2026-11-22) never takes it. The press is stopped here, its default too, and the pick reads what is
      // under it on the click. Keys go on (Escape ends the pick).
      if (!ours && PV.inReportPick && PV.inReportPick() && PV.reportPickPress && !/^key/.test(type)) {
        e.stopImmediatePropagation();
        if (e.cancelable && /^(click|auxclick|dblclick|mousedown)$/.test(type)) e.preventDefault();
        if (type === "click") { try { PV.reportPickPress(e.clientX, e.clientY); } catch (x) {} }
        return;
      }
      // The PRISM panel is open and the press is off it: the press closes the panel and goes no further, so it opens no link under
      // it (2026-11-22). Stopped here before any page script; the click's default is stopped too, and the click closes the panel.
      // A drag still scrolls, since only the click is prevented. Keys go on.
      if (!ours && PV.panelIsOpen && PV.panelIsOpen() && PV.panelClose && !/^key/.test(type)) {
        e.stopImmediatePropagation();
        if (e.cancelable && /^(click|auxclick|dblclick)$/.test(type)) e.preventDefault();
        if (type === "click") { try { PV.panelClose(); } catch (x) {} }
        return;
      }
      if (!ours && !/^key/.test(type) && shieldOn()) {
        e.stopImmediatePropagation();
        if (e.cancelable && /^(click|auxclick|dblclick)$/.test(type)) e.preventDefault();
        if (type === "click") shieldOff();   // the press's own click: taken, and the shield is done
        return;
      }
      if (!ours) return;
      e.stopImmediatePropagation();
      var inner = null;
      try { inner = PV.uiPick ? PV.uiPick(e) : null; } catch (x) {}
      if (!inner) return;
      // A form control that REALLY received the event keeps its native
      // activation (the checkbox already toggled) - a synthetic click would
      // toggle it back. Claimed-by-coordinates events never reached it, so
      // those are re-dispatched (a synthetic click toggles exactly once).
      try { if (direct && inner.closest && inner.closest("input,label,select,textarea")) return; } catch (x) {}
      // Rebuild the event from THIS realm's constructors with an explicit field
      // list. Firefox hands content scripts Xray-wrapped events: e.constructor
      // and a for-in copy do not survive the wrapper there, so the pill never
      // got its click and the panel could not be closed (2026-08-29).
      try {
        var init = { bubbles: true, cancelable: true, composed: false, view: window,
          clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
          button: e.button, buttons: e.buttons, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, detail: e.detail };
        var re;
        if (/^key/.test(type)) re = new KeyboardEvent(type, { bubbles: true, cancelable: true, composed: false, key: e.key, code: e.code, keyCode: e.keyCode, which: e.which, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat });
        else if (/^pointer/.test(type) && typeof PointerEvent === "function") { init.pointerId = e.pointerId; init.pointerType = e.pointerType; init.isPrimary = e.isPrimary; re = new PointerEvent(type, init); }
        else if (/^touch/.test(type)) return;   // touch: the pointer/mouse events that follow carry the intent
        else re = new MouseEvent(type, init);
        re.__prismInner = true;
        inner.dispatchEvent(re);
      } catch (x) {
        // last resort: a plain click still toggles the pill / presses a button
        try { if (type === "click") { var re2 = new MouseEvent("click", { bubbles: true, cancelable: true, composed: false }); re2.__prismInner = true; inner.dispatchEvent(re2); } } catch (y) {}
      }
    }, true);
  });

  // dev: self-reload on request from a local page, for an unpacked (development) install alone (bg.js keeps pv:dev; a store install never
  // listens)
  if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
    try {
      chrome.storage.local.get("pv:dev", function (r) {
        if (!(r && r["pv:dev"])) return;
        document.addEventListener("prism-dev-reload", function () {
          try { chrome.runtime.sendMessage({ type: "prism-dev-reload" }); } catch (e) {}
        });
      });
    } catch (e0) {}
  }
})();
