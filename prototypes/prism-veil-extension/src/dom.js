/*
  PRISM Veil - DOM helpers shared by every module. Loaded first (after art.js).

  All modules run as classic content scripts in the same isolated world and
  talk through one namespace, PV (window.__prismVeilNS). Each file exports the
  functions it owns onto PV; cross-module calls go through PV.<name> at call
  time, so load order only matters for top-level execution (main.js, last).
*/
(function () {
  // THE NAMES PRISM PUTS ON A PAGE (third-party services policy, rule 7, decided 2026-12-29: masking is allowed). An attribute
  // that PRISM writes on the page's elements, or on its own, has no fixed name: PV.A("veil") gives the name for this load of
  // this page, "data-" and five to nine letters taken at random, another for each name and at each load. So a page cannot find
  // PRISM's covers, or take them away with one rule of its stylesheet, by a name it knows. Every file asks PV.A for the name and
  // none writes it out. A frame of the page's own site takes the names of the page over it, where the browser lets one copy
  // read the other's, so the two agree on what is PRISM's.
  // Not masked yet: the five names the page-world scripts share with this world (ad, adpod, adrem, ytv, ytv-seen: ima-hook.js,
  // src/ytv-cues.js), and the readouts written for a development install alone.
  // For the checks: a development install (bg.js keeps pv:dev; a store install never has it) writes the names of this load on
  // <html data-prism-names>, so a test tool can find the covers. The tests run with the old fixed names
  // (window.__prismPlainNames, set in this world, which no page can reach).
  var NS0 = window.__prismVeilNS || (window.__prismVeilNS = {});
  if (!NS0.A) {
    var NAMES = {}, USED = {}, PLAIN = false, namesOut = false;
    try { PLAIN = window.__prismPlainNames === true; } catch (eP) {}
    try { var up = window.parent !== window && window.parent.__prismVeilNS; if (up && up.A && up.__names) NAMES = up.__names; } catch (eU) {}   // another site's frame throws here, or gives nothing
    var KNOWN = ["veil", "ui", "held", "why", "own", "ai", "marked", "hidden", "app-seen", "mark", "errors", "settings-h", "look", "cc"];
    var rndName = function () {
      var n = 5, out = "", buf = null;
      try { buf = new Uint8Array(10); crypto.getRandomValues(buf); } catch (eR) { buf = null; }
      var at = function (i) { return buf ? buf[i] : Math.floor(Math.random() * 256); };
      n += at(9) % 5;
      for (var i = 0; i < n; i++) out += String.fromCharCode(97 + at(i) % 26);
      return "data-" + out;
    };
    var writeNames = function () { if (!namesOut) return; try { document.documentElement.setAttribute("data-prism-names", JSON.stringify(NAMES)); } catch (eW) {} };
    NS0.A = function (k) {
      var v = NAMES[k]; if (v) return v;
      if (PLAIN) v = "data-prism-" + k;
      else { do { v = rndName(); } while (USED[v] || /^data-(prism|ad)/.test(v)); }
      USED[v] = 1; NAMES[k] = v; writeNames();
      return v;
    };
    // The name of PRISM's one element on the page, the button's host (2026-12-29): a custom element's name of this load, two
    // runs of three to six letters with a hyphen, for the same reason. Kept with the names, so the checks read it there ("tag").
    NS0.TAG = function () {
      var v = NAMES.tag; if (v) return v;
      if (PLAIN) v = "prism-popup-button";
      else { var a = rndName().slice(5), b = rndName().slice(5); v = a.slice(0, 3 + a.length % 4) + "-" + b.slice(0, 3 + b.length % 4); }
      NAMES.tag = v; writeNames();
      return v;
    };
    NS0.__names = NAMES;
    // What an attribute says can name PRISM as well as its name can (a rule's name on a cover, the trace on the root). On a store
    // install such a value is kept in this world and the attribute says "1" or is not written; a development install and the
    // tests have the words on the page, where the checks read them.
    NS0.plainValues = function () { return PLAIN || namesOut; };
    NS0.__errs = "";
    for (var kn = 0; kn < KNOWN.length; kn++) NS0.A(KNOWN[kn]);
    NS0.TAG();
    try { chrome.storage.local.get("pv:dev", function (r) { try { void chrome.runtime.lastError; } catch (e0) {} if (r && r["pv:dev"]) { namesOut = true; writeNames(); } }); } catch (eD) {}
  }
  // Diagnostics: content-script exceptions are invisible to the page console.
  // Record them on <html data-prism-errors> so they can be read from any tab
  // (Report ad includes them too). No page data, no network - local only.
  try {
    var _errs = [];
    var _relayT = 0;
    var _relay = function () {   // an embed FRAME's ring is invisible to the top page's report: relay it to bg (throttled)
      if (window === window.top || _relayT) return;
      _relayT = setTimeout(function () {
        _relayT = 0;
        try { chrome.runtime.sendMessage({ type: "prism-frame-trace", href: location.href.slice(0, 120), errs: _errs.slice() }); } catch (e) {}
        // and straight to the parent page as well (no background involved)
        try { window.parent.postMessage({ __prismFrameTrace: 1, href: location.href.slice(0, 120), errs: _errs.slice() }, "*"); } catch (e) {}
      }, 800);
    };
    var _rec = function (msg) { try { _errs.push(String(msg).slice(0, 300)); if (_errs.length > 12) _errs.shift(); NS0.__errs = JSON.stringify(_errs); if (NS0.plainValues()) document.documentElement.setAttribute(NS0.A("errors"), NS0.__errs); _relay(); } catch (e) {} };
    addEventListener("error", function (e) { if (e && e.filename && /chrome-extension:|moz-extension:/.test(e.filename)) _rec(e.filename.replace(/^.*\//, "") + ":" + e.lineno + " " + (e.message || e.error)); }, true);
    addEventListener("unhandledrejection", function (e) { var r = e && e.reason; if (r && (r.stack || "").match(/chrome-extension:|moz-extension:/)) _rec("promise: " + (r.message || r)); }, true);
    window.__prismVeilNS = window.__prismVeilNS || {}; window.__prismVeilNS.recordError = _rec;
    // An embed frame announces itself to the parent the moment it loads, so a
    // top-page report can say whether PRISM is present in each iframe at all
    // (Firefox + Google's YouTube embed: no frame trace by any route, 2026-08-29).
    if (window !== window.top) { try { window.parent.postMessage({ __prismFrameHello: 1, href: location.href.slice(0, 120) }, "*"); } catch (e) {} }
    // top page: keep embed frames' rings (diagnostic text only; shape-checked)
    if (window === window.top) {
      window.__prismVeilNS.frameTraces = {};
      window.__prismVeilNS.frameHello = [];
      addEventListener("message", function (ev) {
        try { var h = ev.data; if (h && h.__prismFrameHello === 1) window.__prismVeilNS.frameHello.push(String(ev.origin) + " " + String(h.href || "").slice(0, 80)); } catch (e) {}
      });
      addEventListener("message", function (ev) {
        try {
          var m = ev.data; if (!m || m.__prismFrameTrace !== 1 || !Array.isArray(m.errs)) return;
          window.__prismVeilNS.frameTraces[String(ev.origin) + " " + String(m.href || "").slice(0, 80)] = { at: Date.now(), href: String(m.href || "").slice(0, 120), errs: m.errs.slice(0, 12).map(function (x) { return String(x).slice(0, 300); }) };
        } catch (e) {}
      });
    }
  } catch (e) {}

  "use strict";
  var PV = window.__prismVeilNS || (window.__prismVeilNS = {});

  /** An element that is rendered and at least ad-sized (40x30). */
  function isVisible(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 30) return false;
    var cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
  }
  /** Rendered, non-transparent, and at least partly inside the viewport vertically. */
  function elVisible(e) {
    var cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.1) return false;
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  }

  /** parentElement that crosses a shadow boundary (jumps to the host). */
  function parentAcross(el) {
    if (el.parentElement) return el.parentElement;
    var root = el.getRootNode && el.getRootNode();
    return (root && root.host) ? root.host : null;
  }
  /** parentNode that crosses a shadow boundary (ShadowRoot fragment -> host). */
  function deepParent(n) {
    var pn = n.parentNode;
    if (!pn) return null;
    if (pn.nodeType === 11 && pn.host) return pn.host;
    return pn;
  }
  /** contains() that crosses shadow boundaries: true when `a` is above `b`, never for `a` itself.
   *  The browser's own contains() answers inside one tree in a single call; only a shadow boundary costs a step (from the tree's
   *  root to its host). Until 2026-11-27 this climbed one parent at a time: the survey's profile of cbssports.com in Firefox had
   *  1600 calls a look (the innermost-only pass asks for every pair of targets) at half of all the time the looks took. */
  function deepContains(a, b) {
    if (!a || !b || a === b || a.nodeType === 11 || b.nodeType === 11 || typeof a.contains !== "function") return deepContainsWalk(a, b);
    var n = b;
    for (var hop = 0; hop < 64; hop++) {
      if (a.contains(n)) return true;   // n is b (not a, by the test above) or a shadow host, and a host that is `a` itself counts
      var root = n.getRootNode ? n.getRootNode() : null;
      if (!root || root.nodeType !== 11 || !root.host) return false;
      n = root.host;
    }
    return deepContainsWalk(a, b);
  }
  function deepContainsWalk(a, b) {
    if (!b) return false;
    var n = deepParent(b);
    while (n) { if (n === a) return true; n = deepParent(n); }
    return false;
  }

  /**
   * The document plus every reachable OPEN shadow root, so ads rendered inside
   * web components (MSN's feed) are scanned too - querySelectorAll never
   * crosses shadow boundaries. Bounded so it can't run away. Newly found roots
   * are handed to main.js to observe (a MutationObserver on the light DOM is
   * blind to mutations inside shadow roots).
   */
  var observedRoots = (typeof WeakSet !== "undefined") ? new WeakSet() : null;
  function collectRoots() {
    // Walk every open shadow root (BFS). The cap is a runaway backstop, not a
    // budget: MSN puts a shadow root on every feed card, so a long scrolled
    // channel feed easily passes 900 - and an ad beyond the cap never gets a
    // detection pass. The per-root work is bounded by the page's element count
    // (querySelectorAll("*") returns only that root's own elements), so a higher
    // cap costs more only on pages that genuinely have that many roots - the
    // long feeds where the coverage is needed.
    var roots = [document], i = 0;
    while (i < roots.length && roots.length < 6000) {
      var els;
      try { els = roots[i++].querySelectorAll("*"); } catch (e) { continue; }
      for (var j = 0; j < els.length; j++) {
        var sr = els[j].shadowRoot;
        if (!sr) continue;
        roots.push(sr);
        if (observedRoots && !observedRoots.has(sr)) {
          observedRoots.add(sr);
          if (PV.observeRoot) { try { PV.observeRoot(sr); } catch (e) {} }
        }
      }
    }
    return roots;
  }

  /** elementFromPoint that descends through OPEN shadow roots. */
  function deepElementFromPoint(x, y) {
    var el = document.elementFromPoint(x, y), guard = 0;
    if (!el) return null;
    while (el.shadowRoot && guard++ < 24) {
      var inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  /** Own text of an element (its first text node), trimmed - "" if none. */
  function ownText(e) {
    return (e.firstChild && e.firstChild.nodeType === 3) ? (e.textContent || "").trim() : "";
  }
  function classStr(e) {
    return (e && e.className && e.className.toString) ? e.className.toString() : "";
  }
  /** Largest <video> on the page - the main player, not a preview clip. */
  // The answer is kept for 120 ms while that video is in the page (2026-11-26, B-567: one look at the page asked four times and
  // each measure of a large page costs; 580 asks in 20 s took 1.5 s).
  var mvAt = 0, mvBest = null;
  function mainVideo() {
    var n = Date.now();
    if (mvBest && n - mvAt < 120 && mvBest.isConnected && !PV.noMemo) return mvBest;
    mvBest = mainVideoNow(); mvAt = n; return mvBest;
  }
  function mainVideoNow() {
    var vs = document.querySelectorAll("video"), best = null, bestA = 0;
    for (var i = 0; i < vs.length; i++) {
      var r = vs[i].getBoundingClientRect(), a = r.width * r.height;
      if (a > bestA) { bestA = a; best = vs[i]; }
    }
    return best;
  }

  // A glowing ring around each hole cut in a cover (2026-10-25). Drawn ON the cover,
  // just outside the hole's edge: it is clipped with the cover, moves with it
  // and goes when it goes, and it never takes a click. boxes are
  // cover-relative {x, y, w, h, r} (r: the hole's corner radius); [] clears.
  // How strong the ring is (pv:ui.ringGlow, 2026-11-20, asked for: the Skip button's opening easy to miss, the default kept and a
  // stronger ring as a choice for the whole extension). "strong": a thicker line set further out, a wider and brighter glow.
  var GLOWS = {
    normal: { gap: 3, border: 2, still: "0 0 12px 3px rgba(240,168,60,.75)", from: "0 0 6px 1px rgba(240,168,60,.45)", to: "0 0 18px 5px rgba(240,168,60,.95)" },
    strong: { gap: 6, border: 4, still: "0 0 26px 9px rgba(240,168,60,.95)", from: "0 0 16px 5px rgba(240,168,60,.75), 0 0 2px 1px #FFD58A", to: "0 0 40px 14px rgba(240,168,60,1), 0 0 4px 2px #FFD58A" }
  };
  PV.ringGlows = GLOWS;   // the menu shows the ring itself as its sample
  function glowNow() { var g = PV.uiPrefs && PV.uiPrefs.ringGlow; return GLOWS[g] ? g : "normal"; }
  var liveRings = [];   // every ring on a page, so a change of the choice reaches the ones already up
  function styleRing(el, b) {
    var name = glowNow(), G = GLOWS[name];
    if (el.__glow !== name) {
      el.__glow = name;
      el.style.borderWidth = G.border + "px"; el.style.boxShadow = G.still;
      try { if (el.__anim) el.__anim.cancel(); } catch (e) {}
      el.__anim = null;
      var still = false;
      try { still = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
      if (!still && el.animate) {
        try { el.__anim = el.animate([{ boxShadow: G.from }, { boxShadow: G.to }], { duration: 1100, iterations: Infinity, direction: "alternate", easing: "ease-in-out" }); } catch (e) {}
      }
    }
    if (b) el.__box = b; else b = el.__box;
    if (!b) return;
    var gap = G.gap;
    el.style.left = (b.x - gap) + "px"; el.style.top = (b.y - gap) + "px";
    el.style.width = (b.w + 2 * gap) + "px"; el.style.height = (b.h + 2 * gap) + "px";
    el.style.borderRadius = Math.max(4, (b.r || 0) + gap) + "px";
  }
  PV.restyleRings = function () {
    liveRings = liveRings.filter(function (el) { return el.isConnected; });
    liveRings.forEach(function (el) { styleRing(el, null); });
  };
  function ringHoles(cover, boxes) {
    if (!cover) return;
    var rings = cover.__rings || (cover.__rings = []);
    while (rings.length > boxes.length) { var old = rings.pop(); try { old.remove(); } catch (e) {} }
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i], el = rings[i];
      if (!el) {
        el = document.createElement("div");
        el.setAttribute(PV.A("veil"), "1"); el.setAttribute("aria-hidden", "true");
        el.style.cssText = "position:absolute;box-sizing:border-box;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:2px solid #F0A83C";
        rings[i] = el; liveRings.push(el);
      }
      if (el.parentNode !== cover) { try { cover.appendChild(el); } catch (e) {} }
      styleRing(el, b);
    }
  }

  PV.ringHoles = ringHoles;
  PV.isVisible = isVisible;
  PV.elVisible = elVisible;
  PV.parentAcross = parentAcross;
  PV.deepParent = deepParent;
  PV.deepContains = deepContains;
  PV.collectRoots = collectRoots;
  PV.deepElementFromPoint = deepElementFromPoint;
  PV.ownText = ownText;
  PV.classStr = classStr;
  PV.mainVideo = mainVideo;

  // Keep a PRISM UI element (the pill, the Report chip) a top-most child of
  // <html>, above the page's own content AND any ad that appends itself late -
  // some floating video ads sit at the maximum z-index (2147483647), and at
  // equal z-index the LATER DOM sibling wins. Re-asserted on every <html>
  // mutation (synchronously, before the next input event) and on a slow timer.
  // A PRISM element only jumps ahead of NON-PRISM nodes, so our own UI elements
  // and covers never shuffle each other into a loop.
  // PV.releaseOnTop(el) stops the watcher so the element can actually be
  // removed (the Report chip toggle); without it, fix() would re-append it.
  // what the browser gives a popover that PRISM's element must not have: a box, a ground, a place in the middle of the window
  var LIFT_CSS = [["border", "0"], ["padding", "0"], ["margin", "0"], ["background", "transparent"], ["overflow", "visible"], ["inset", "auto"], ["width", "auto"], ["height", "auto"], ["max-width", "none"], ["max-height", "none"], ["color", "inherit"]];
  PV.keepOnTop = function (el) {
    if (!el) return;
    try { el.setAttribute(PV.A("ui"), "1"); } catch (e) {}
    var root = document.documentElement, keep = { mo: null, timer: 0, released: false };
    el.__prismKeep = keep;
    function fix() {
      if (keep.released) return;
      if (!el.isConnected) { try { root.appendChild(el); } catch (e) {} return; }
      var n = el.nextElementSibling, need = false;
      while (n) { if (!(n.hasAttribute && (n.hasAttribute(PV.A("ui")) || n.hasAttribute(PV.A("veil"))))) { need = true; break; } n = n.nextElementSibling; }
      if (need) { try { root.appendChild(el); } catch (e) {} }
      lift();
    }
    // THE BROWSER'S TOP LAYER (2026-12-01, a picture from linkedin.com in Safari on an iPhone: the site's sheet for its app lay
    // over PRISM's open menu). A page's modal <dialog> or open popover is drawn in the browser's top layer, which no z-index
    // reaches. While the page has one, the PRISM element is shown there too, as a popover of its own, and shown again when the
    // page opens another one after it (the last one shown is on top). When the page has none, it is as it was. An element that
    // is a popover by its own doing (the Report catcher) is left alone.
    function ours(n) { return n === el || (n.hasAttribute && (n.hasAttribute(PV.A("ui")) || n.hasAttribute(PV.A("veil")))); }
    function lift() {
      var tops = [];
      try { tops = Array.prototype.filter.call(document.querySelectorAll("dialog:modal, :popover-open"), function (n) { return !ours(n); }); } catch (e) { return; }
      try {
        if (tops.length) {
          if (!keep.lifted && el.hasAttribute("popover")) return;
          var fresh = !keep.lifted || tops.some(function (n) { return keep.seen.indexOf(n) < 0; });
          keep.seen = tops;
          if (!fresh || !el.showPopover) return;
          if (keep.lifted) { try { el.hidePopover(); } catch (e1) {} }
          else LIFT_CSS.forEach(function (kv) { el.style.setProperty(kv[0], kv[1], "important"); });
          el.setAttribute("popover", "manual"); el.showPopover(); keep.lifted = true;
        } else if (keep.lifted) unlift();
      } catch (e2) {}
    }
    function unlift() {
      keep.lifted = false; keep.seen = [];
      try { el.hidePopover(); } catch (e) {}
      try { el.removeAttribute("popover"); LIFT_CSS.forEach(function (kv) { el.style.removeProperty(kv[0]); }); } catch (e2) {}
    }
    keep.seen = []; keep.lifted = false; keep.unlift = unlift; keep.fix = fix;
    fix();
    try { keep.mo = new MutationObserver(fix); keep.mo.observe(root, { childList: true }); } catch (e) {}
    // a dialog or a popover that opens anywhere in the page: its `open` attribute, or the toggle event where the browser sends it
    try { keep.mo2 = new MutationObserver(fix); keep.mo2.observe(root, { subtree: true, attributes: true, attributeFilter: ["open", "popover"] }); } catch (e) {}
    try { document.addEventListener("toggle", fix, true); } catch (e) {}
    keep.timer = setInterval(fix, 2000);
  };
  PV.releaseOnTop = function (el) {
    var keep = el && el.__prismKeep; if (!keep) return;
    keep.released = true;
    try { if (keep.mo) keep.mo.disconnect(); } catch (e) {}
    try { if (keep.mo2) keep.mo2.disconnect(); } catch (e) {}
    try { document.removeEventListener("toggle", keep.fix, true); } catch (e) {}
    try { if (keep.lifted && keep.unlift) keep.unlift(); } catch (e) {}
    if (keep.timer) clearInterval(keep.timer);
    el.__prismKeep = null;
  };
})();
