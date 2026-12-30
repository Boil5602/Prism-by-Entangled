/*
  PRISM - in-page pops (spec section 30), isolated world, top frame.

  A pop ad on a phone often opens no window: the same script draws its unit in the page (a full-screen interstitial, a box in a
  corner, a strip that slides up) at the top of the page's stack, over everything and over the PRISM button (2026-11-21, aether.ist
  in Safari on an iPhone; on a computer its popups are windows and were held). Decision 2026-11-21: such a unit is treated as a
  popup, counted on the PRISM button and listed in the settings with the popups, judged by the same policy (src/core-popups.js)
  with the unit's destination as the popup's address. The person's Always allow for that destination puts it back at once, and the
  panel's Open opens its link in a tab of its own.

  Held means TUCKED AWAY, never hidden (decisions 2026-11-22): a site that walls off ad blockers checks whether its ad is missing,
  hidden, of no size or failed to load, so the unit stays loaded, laid out at its own size, displayed, opaque and on the screen. It
  is drawn small, the keyhole's way (covers.js lookOpen scales the page's own element into a view): a transform shrinks its box to
  a speck of 6 px at most and moves it under the PRISM button at the bottom right, where the button paints over it. A transform
  changes neither the layout size (offsetWidth, offsetHeight, clientHeight) nor opacity, display or visibility, and the speck lies
  wholly on the screen, so IntersectionObserver, on the page and inside the ad's own frame, still reads the ad as fully in view
  (measured in Chrome 2026-11-22: 1.0 both, as unchanged). Opacity 0 measured the same but made the ad itself transparent; a
  clip-path window read 0% in view; a move off the screen reads 0% too. Every press reaches the page where the ad was, and presses
  are switched off on the unit and everything inside it, its frames too, so the speck takes none. Two cases are covered instead (src/rules.js takes them from PV.inpageCovers; the display covers cut the unit's close out):
  a page that stopped scrolling while the unit is up, which would look frozen under a clear unit, and a unit with a video that
  plays with sound, which the covers mute.

  What counts as a unit: a child of <body> or <html>, or a fixed box a few levels inside a child that has no size of its own, laid
  out fixed, at a z-index of 2147483600 or more (pop units sit at 2147483646 to 2147483648), on the screen and larger than 30 px
  each way, that holds a link or a frame to another site. Its reason names what was found: the display rules' named ad signal
  (PV.adSignalIn: an ad server's element, an AdChoices link, a slot selector), else PRISM's own rule "at the top of the stack" (pop
  networks serve from throwaway domains, aether.ist's two among them, so no list of hosts can name them). Left alone, by their own
  markers: consent dialogs, sign-in and payment frames, accessibility tools, a page in full screen, PRISM's own; and, unless an ad
  signal is in them, chat and help widgets, surveys, app banners and video players. A notification prompt is
  tucked away by a rule of its own (B-698).
  Observe-only otherwise: nothing is clicked, removed or loaded.
*/
(function () {
  "use strict";
  if (window !== window.top) return;
  var PV = window.__prismVeilNS || (window.__prismVeilNS = {});
  if (!PV.A) PV.A = function (k) { return "data-prism-" + k; }; if (!PV.TAG) PV.TAG = function () { return "prism-popup-button"; };   // src/dom.js gives the names of this load; without it (a test of this file alone) the fixed ones
  var site = location.hostname;
  if (!site) return;

  var Z_MIN = 2147483600, MIN_SIDE = 30, MAX_INNER = 400;
  // never held, whatever is in them
  var LEAVE_HARD = /consent|cookie|gdpr|ccpa|\bcmp\b|qc-cmp|onetrust|didomi|usercentrics|trustarc|truste|sp_message|privacy|recaptcha|hcaptcha|turnstile|challenge|paypal|stripe|applepay|apple-pay|klarna|affirm|accounts\.google|appleid|login|signin|sign-in|userway|accessibe|acsb|equalweb|audioeye|recite|eye-able|accessib|\ba11y\b/i;
  // left alone unless an ad signal is in them: the services' own widgets that also sit at the top of the stack
  var LEAVE_SOFT = /\bchat|launcher|helpdesk|intercom|hubspot|drift|zendesk|zopim|crisp|tawk|livechat|olark|freshchat|helpscout|beacon|messenger|qualtrics|\bQSI|hotjar|_hj|survicate|usabilla|medallia|kampyle|typeform|onesignal|pushengage|webpushr|smartbanner|smart-banner|app-banner|branch-banner|branch-journeys|jwplayer|jw-|brightcove|video-js|\bvjs|plyr|youtube\.com\/embed|player\.vimeo/i;

  var held = [];               // [{ el, url, mode: "clear" | "cover", saved }]
  var seen = new WeakMap();    // element -> its record, so a unit is counted once however often it shows itself again
  PV.inpageCovers = PV.inpageCovers || new Map();   // element -> { reason }: units held by a cover (src/rules.js)

  function sameSite(a, b) {
    var cut = function (h) { var p = String(h || "").toLowerCase().split("."); return p.slice(-2).join("."); };
    return cut(a) === cut(b);
  }
  function hostOf(u) { try { return new URL(u, location.href).hostname; } catch (e) { return ""; } }
  // The marks of a box: its names, and of an address only the host and the path. What comes after ? or # is data the page hands
  // a frame, not a name (B-593, 2026-11-26, futurism.com on an iPhone: the ad player's frame carries a long list of settings in
  // its address, one of them held the letters of a word in the leave-alone list, and a video ad floating in a corner was left as
  // a pop and covered in place of being tucked away).
  // The same holds for a frame's name (B-691, 2026-12-25): an ad server hands its frame the whole of its data there, the click
  // addresses in it; a name is read up to the first { < or ;.
  // JW Player's own line of hidden text, class jw-hidden-accessibility, is no tool for accessibility (B-708): it excused every one
  // of its players from being tucked away.
  function marks(el) {
    var s = "";
    try { s = (el.id || "") + " " + (typeof el.className === "string" ? el.className.replace(/\bjw-hidden-accessibility\b/g, "") : "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "") + " " + String(el.getAttribute("name") || "").split(/[{<;?#]/)[0] + " " + String(el.getAttribute("src") || "").split(/[?#]/)[0]; } catch (e) {}
    return s;
  }
  function anyMark(el, re) {
    if (re.test(marks(el))) return true;
    try { var inner = el.querySelectorAll("[id],[class],[aria-label],[title],iframe"); for (var i = 0; i < inner.length && i < 80; i++) if (re.test(marks(inner[i]))) return true; } catch (e) {}
    return false;
  }
  // the first link or frame in the unit that goes to another site: the popup's address
  function destOf(el) {
    var found = "", look = function (root, depth) {
      if (found || !root || depth > 2) return;
      var list = [];
      try { list = [root].concat(Array.prototype.slice.call(root.querySelectorAll ? root.querySelectorAll("a[href],iframe,area[href]") : [], 0, 60)); } catch (e) {}
      for (var i = 0; i < list.length && !found; i++) {
        var n = list[i]; if (!n || !n.tagName) continue;
        var t = n.tagName, u = "";
        if (t === "A" || t === "AREA") u = n.href;
        else if (t === "IFRAME") {
          u = n.src;
          if (!u || /^about:|^javascript:/i.test(u)) { try { look(n.contentDocument, depth + 1); } catch (e2) {} continue; }   // a frame of its own drawing: read inside
        }
        if (!u || !/^https?:/i.test(u)) continue;
        var h = hostOf(u);
        if (h && !sameSite(h, site)) found = u;
      }
      try { if (!found && root.shadowRoot) look(root.shadowRoot, depth + 1); } catch (e3) {}
      try { if (!found && root.querySelectorAll) Array.prototype.slice.call(root.querySelectorAll("*"), 0, 200).forEach(function (c) { if (!found && c.shadowRoot) look(c.shadowRoot, depth + 1); }); } catch (e4) {}
    };
    look(el, 0);
    return found;
  }
  // The site's own message that asks the person to allow ads (2026-11-25, a report from allrecipes.com on an iPhone with another
  // ad blocker installed: the message filled the screen, linked to its vendor's help pages, and was covered as an ad). It is the
  // site's word to the person, not an ad, and the page does not go on until it is answered: never held and never covered. Read
  // from the words the box shows, in its own tree, its shadow trees and the frames the page may read, and from the vendors' marks.
  var ASK_WORDS = /allow(ing)? ads|(disable|turn off|pause|deactivate|switch off)[^.]{0,40}ad[\s-]?block|(using|use|detected)[^.]{0,30}ad[\s-]?block|ad[\s-]?block(er)?[^.]{0,20}detected|whitelist (us|this site|our site)/i;
  var ASK_MARKS = /fc-ab-root|fundingchoices|getadmiral|blockthrough|anti-?adblock|adblock-?(wall|detect|notice|modal|message|warning)/i;
  function adsAsk(el) {
    try {
      if (anyMark(el, ASK_MARKS)) return true;
      var text = "", add = function (root, depth) {
        if (!root || depth > 2 || text.length > 6000) return;
        try { text += " " + String(root.textContent || "").slice(0, 3000); } catch (e) {}
        var all = [];
        try { all = Array.prototype.slice.call(root.querySelectorAll ? root.querySelectorAll("*") : [], 0, 300); } catch (e1) {}
        if (root.shadowRoot) add(root.shadowRoot, depth + 1);
        all.forEach(function (n) {
          try { if (n.shadowRoot) add(n.shadowRoot, depth + 1); } catch (e2) {}
          try { if (n.tagName === "IFRAME" && n.contentDocument && n.contentDocument.body) add(n.contentDocument.body, depth + 1); } catch (e3) {}
        });
      };
      add(el, 0);
      return ASK_WORDS.test(text.replace(/\s+/g, " "));
    } catch (e4) { return false; }
  }
  function zOf(cs) { var z = parseInt(cs.zIndex, 10); return isNaN(z) ? -Infinity : z; }
  function onScreen(el) {
    var r = el.getBoundingClientRect();
    return !(r.width < MIN_SIDE || r.height < MIN_SIDE || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight);
  }
  // A unit is a page-level child, or a fixed box up to three levels inside a child that has no size of its own (GumGum on Fox News
  // keeps its unit in a 0 by 0 div). The z-index that counts is the highest on the way down from the child.
  function unitIn(child) {
    var cs; try { cs = getComputedStyle(child); } catch (e) { return null; }
    if (cs.position === "fixed" && zOf(cs) >= Z_MIN && onScreen(child)) return child;
    var r = child.getBoundingClientRect();
    if (r.width >= MIN_SIDE && r.height >= MIN_SIDE) return null;
    var walk = function (el, depth, zTop) {
      if (depth > 3) return null;
      var kids = el.children || [];
      for (var i = 0; i < kids.length && i < 20; i++) {
        var k = kids[i], ks; try { ks = getComputedStyle(k); } catch (e) { continue; }
        var z = Math.max(zTop, zOf(ks));
        if (ks.position === "fixed" && z >= Z_MIN && onScreen(k)) return k;
        var deeper = walk(k, depth + 1, z); if (deeper) return deeper;
      }
      return null;
    };
    return walk(child, 1, zOf(cs));
  }
  // a unit at the top of the stack, or null: { dest, reason }
  PV.inpagePopOf = function (el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.hasAttribute(PV.A("ui")) || el.hasAttribute(PV.A("veil")) || el.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "]")) return null;
    var cs; try { cs = getComputedStyle(el); } catch (e) { return null; }
    if (cs.position !== "fixed") return null;
    if (cs.display === "none" || cs.visibility === "hidden" || (parseFloat(cs.opacity) < 0.05 && el.getAttribute(PV.A("held")) !== "clear")) return null;
    if (!onScreen(el)) return null;
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === el || el.contains(fs) || fs.contains(el))) return null; } catch (e5) {}
    if (anyMark(el, LEAVE_HARD) || adsAsk(el)) return null;
    var signal = PV.adSignalIn ? PV.adSignalIn(el) : "";
    if (!signal && anyMark(el, LEAVE_SOFT)) return null;
    var dest = destOf(el);
    if (dest) return { dest: dest, reason: signal || "at the top of the stack" };
    // No link at all (2026-11-22, aether.ist on a phone: two corner units at z-index 2147483646, each a frame with no address and a
    // close control, the frame taking the press by a script). Such a unit counts when a frame fills most of it: the frame is the
    // creative. It is listed under the host its picture, video or script comes from, read where the browser lets the page read the
    // frame, else under a reserved name that never resolves, so Always allow has an address to keep.
    var cr = creativeFrame(el);
    if (cr) return { dest: cr, reason: (signal || "at the top of the stack") + ", a frame with no link" };
    if (!asked(el) && ownOffer(el)) return { dest: OFFER, reason: "the site's own offer over the page, with a close control", kind: "offer" };
    return null;
  };
  // What the person opened themselves is theirs (a press on Subscribe, on Share): a box first seen within 2.5 s of a click is never
  // held as an offer or a dialog. A drag to scroll makes no click, so a box that comes up as the page scrolls is not excused.
  var lastClick = -1e9, firstSeen = new WeakMap(), askedFor = new WeakSet();
  try { addEventListener("click", function (e) { if (e.isTrusted !== false) lastClick = Date.now(); }, true); } catch (eC) {}
  function asked(el) {
    if (askedFor.has(el)) return true;
    if (!firstSeen.has(el)) { firstSeen.set(el, Date.now()); if (Date.now() - lastClick < 2500) { askedFor.add(el); return true; } }
    return false;
  }
  // A dialog over the page below the top of the stack (2026-11-24, a report from AP News on an iPhone: a marketing dialog with an
  // ad frame in it and a close control, not held). The same judgement as at the top of the stack, for a box the page itself marks
  // as a dialog: held when it leads to another site or is the site's own offer, and the person did not open it.
  function dialogBoxes() {
    var out = [], ds = [];
    try { ds = document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']"); } catch (e) {}
    var fixedBox = function (n) { try { return getComputedStyle(n).position === "fixed" && onScreen(n); } catch (e) { return false; } };
    for (var i = 0; i < ds.length && i < 10; i++) {
      var d = ds[i], box = null;
      try {
        if (d.hasAttribute(PV.A("ui")) || d.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "],[" + PV.A("held") + "]")) continue;
        if (fixedBox(d)) box = d;
        if (!box) { var q = [[d, 0]]; while (q.length && !box) { var it = q.shift(), kids = it[0].children || []; for (var k = 0; k < kids.length && k < 12 && !box; k++) { if (fixedBox(kids[k])) box = kids[k]; else if (it[1] < 2) q.push([kids[k], it[1] + 1]); } } }
        if (!box) { for (var n = d.parentElement, u = 0; n && u < 3 && n !== document.body && n !== document.documentElement; n = n.parentElement, u++) { if (fixedBox(n)) { box = n; break; } } }
        if (!box || box.getAttribute(PV.A("held"))) continue;
        var r = box.getBoundingClientRect();
        if (r.width * r.height < innerWidth * innerHeight * 0.25) continue;
        if (out.indexOf(box) < 0) out.push(box);
      } catch (e2) {}
    }
    return out;
  }
  // The site's own offer in a frame (B-590, 2026-11-26, a report from an article on cnbc.com on an iPhone: an offer for the
  // site's paid plan over the whole window). It was a fixed frame at z-index 9999, a child of <body>, from a host of the site's
  // own, so the page cannot read a close control in it and no rule above saw it. Such a frame counts when it is fixed, takes
  // most of the window, comes from the site's own hosts, and its own class or address names an offer and no wall; the name in
  // the address is the source. The person did not open it (asked). It is tucked away like any offer, listed, and shown on Show.
  function offerFrames() {
    var out = [], fs = [];
    try { fs = document.querySelectorAll("iframe[src]"); } catch (e) {}
    for (var i = 0; i < fs.length && i < 40 && out.length < 3; i++) {
      var f = fs[i];
      try {
        if (f.getAttribute(PV.A("held")) || f.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "],[" + PV.A("held") + "]")) continue;
        var cs = getComputedStyle(f);
        if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) continue;
        var r = f.getBoundingClientRect();
        if (Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) < innerWidth * innerHeight * 0.7) continue;
        out.push(f);
      } catch (e2) {}
    }
    return out;
  }
  function framePop(f) {
    try { var fse = document.fullscreenElement || document.webkitFullscreenElement; if (fse && (fse === f || fse.contains(f))) return null; } catch (e) {}
    if (asked(f)) return null;
    var h = hostOf(f.getAttribute("src") || ""), m = marks(f) + " " + String(f.getAttribute("src") || "").slice(0, 600);   // the whole address here: the offer is named in it
    if (!h || !sameSite(h, site)) return null;
    if (LEAVE_HARD.test(m) || WALL_WORDS.test(m) || !/offer|promo|discount/i.test(m)) return null;   // narrower than a dialog's words: nothing in the frame can be read
    return { dest: OFFER, reason: "the site's own offer in a frame over the page", kind: "offer" };
  }
  // A MESSAGE THE SITE SENDS THROUGH BRAZE (B-690, 2026-12-25, a report from an article on foxnews.com in Safari on an iPhone: a
  // window over the whole page, and the page could not be scrolled). Braze is a service that sends a site's own marketing
  // messages. Its published code (Web SDK 6.2) draws one in a fixed box `.ab-iam-root` at z-index 9011: a frame whose words the
  // code writes into it, with no address, or a dialog. No rule above saw it: the frame has no address and no name, and a close
  // control in it is not the page's. The box counts when its message is one that takes the page over (Braze's own mark
  // `ab-modal-interactions`; a strip that slides in has none). It is read first, and left when it is a wall, a sign-in, a
  // question about cookies or a request to allow ads, when it cannot be read, and when the person opened it (asked).
  var WALL_SAYS = /(subscribe|sign in|log ?in|register|create an? (free )?account|join)[^.!?]{0,60}\bto (continue|keep|finish|read|watch|unlock)|(continue|keep) (reading|watching)|we use cookies|accept (all )?cookies/i;
  function messageBoxes() {
    var out = [], bs = [];
    try { bs = document.querySelectorAll(".ab-iam-root"); } catch (e) {}
    for (var i = 0; i < bs.length && i < 4; i++) {
      var b = bs[i];
      try {
        if (b.getAttribute(PV.A("held")) || seen.has(b)) continue;
        if (!b.querySelector(".ab-in-app-message.ab-modal-interactions")) continue;
        var cs = getComputedStyle(b);
        if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden" || !onScreen(b)) continue;
        out.push(b);
      } catch (e2) {}
    }
    return out;
  }
  function messagePop(b) {
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === b || b.contains(fs) || fs.contains(b))) return null; } catch (e) {}
    if (asked(b)) return null;
    try {
      var f = b.querySelector("iframe.ab-in-app-message"), box = b;
      if (f) { box = f.contentDocument && f.contentDocument.body; if (!box || !box.children.length || /ab-start-hidden/.test(f.className)) return null; }   // not filled yet: read at the next look
      if (anyMark(b, LEAVE_HARD) || anyMark(b, WALL_WORDS) || anyMark(box, WALL_WORDS) || adsAsk(b)) return null;
      if (box.querySelector("input[type='password']")) return null;
      var c = box.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll("style,script,template,noscript"), function (n) { n.remove(); });
      if (WALL_SAYS.test(String(c.textContent || "").slice(0, 4000).replace(/\s+/g, " "))) return null;
    } catch (e2) { return null; }
    return { dest: OFFER, reason: "the site's own message over the page, sent through Braze", kind: "offer" };
  }
  function dialogPop(el) {
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === el || el.contains(fs) || fs.contains(el))) return null; } catch (e) {}
    if (asked(el)) return null;
    if (anyMark(el, LEAVE_HARD) || anyMark(el, WALL_WORDS) || adsAsk(el)) return null;
    var signal = PV.adSignalIn ? PV.adSignalIn(el) : "";
    if (!signal && anyMark(el, LEAVE_SOFT)) return null;
    if (!closeControl(el)) return null;
    var dest = destOf(el);
    if (dest) return { dest: dest, reason: signal || "a dialog over the page that leads to another site", kind: "offer" };
    if (ownOffer(el)) return { dest: OFFER, reason: "the site's own offer over the page, with a close control", kind: "offer" };
    return null;
  }
  // The site's own offer (2026-11-24, USA Today: a subscribe offer in a dialog over the whole page, the page's scroll stopped
  // under it; asked that it go the way a pop goes). It links nowhere else, so the rules above pass it. It counts when it is a
  // dialog or takes most of the window, names an offer in its own marks, and carries a close control: a thing the page lets a
  // person close. A wall in front of what is read (a paywall, a sign-in wall) has no close control or names itself, and is left.
  var OFFER = "https://site-offer.invalid/", PLAYER = "https://floating-video.invalid/";
  var OFFER_WORDS = /offer|subscri|newsletter|sign[\s-]?up|promo|discount|membership|\bsale\b|\bdeal/i, WALL_WORDS = /paywall|regwall|reg-wall|pay-wall|metered|\bgate\b|gateway/i;
  var CLOSE_WORDS = /^\s*(close|dismiss|no,? thanks|not now|maybe later|skip)\b|^\s*[x\u00d7\u2715\u2716]\s*$/i;
  function closeControl(el) {
    try {
      var list = el.querySelectorAll("button,[role='button'],a[aria-label],[aria-label^='Close'],[aria-label^='close']");
      for (var i = 0; i < list.length && i < 60; i++) {
        var n = list[i], t = (n.getAttribute("aria-label") || n.getAttribute("title") || n.textContent || "").slice(0, 60);
        if (CLOSE_WORDS.test(t)) return n;
      }
    } catch (e) {}
    return null;
  }
  function ownOffer(el) {
    try {
      var r = el.getBoundingClientRect();
      var dialog = /dialog/.test(el.getAttribute("role") || "") || el.getAttribute("aria-modal") === "true" || !!el.querySelector("[role='dialog'],[role='alertdialog'],[aria-modal='true']");
      if (!dialog && r.width * r.height < innerWidth * innerHeight * 0.6) return false;
      if (anyMark(el, WALL_WORDS)) return false;
      if (!closeControl(el)) return false;
      return anyMark(el, OFFER_WORDS);
    } catch (e) { return false; }
  }
  // A video the page floats in a corner (2026-11-24, USA Today: its player leaves the article and docks at the bottom right as the
  // page scrolls, playing without sound). Held when it is a fixed box of a third of the window or less, with a close control, and
  // its video is one the person did not start: without sound, or paused. A video that sounds is the person's own and is left; so is
  // a camera or a call (a stream, not a file), a page in full screen and picture in picture.
  // INSIDE A COMPONENT (B-680, 2026-12-22, a report from nydailynews.com in Safari on an iPhone, 0.9.139: the `Top Videos` player
  // docked as a strip across the top of the window, 440 by 116, the video beside its title, and stayed over the article). The
  // player is a component: its own video and the fixed strip are inside the component's tree, and an ad's video is a child of
  // the component drawn through a slot. A search of the page alone met neither, and the way up by parents never reached the
  // strip. The videos of every tree are looked at, and the way up follows the slot a video is drawn in. In a strip the video
  // is less than 40% of the box: there it counts when it takes most of the strip's height and a quarter of its box.
  // A SIGN-UP FOR A NEWSLETTER OVER THE PAGE (B-702, 2026-12-26, a report from elhayat-life.com in Safari on an iPhone: a box of
  // 270x360 in the middle of the screen). It was drawn by the WordPress plugin Brave (`.brave_popup`), with no mark of a dialog and
  // a quarter of the screen in size, so ownOffer passed it. Read from what such a box must have: a field for an e-mail address in
  // a box fixed over the page, words that offer a newsletter, news or a discount, and a way to close it; the person did not open
  // it. Left alone: a sign-in or a sign-up for an account (a password field, its words), a wall, a question about cookies, the
  // page's header or menu, and a box that can be scrolled away with the page.
  var MAIL_FIELD = "input[type='email'],input[name*='email' i],input[id*='email' i],input[placeholder*='email' i],input[placeholder*='e-mail' i]";
  var MAIL_OFFER = /newsletter|subscri|sign up|signup|inbox|mailing list|\d ?% off|discount|coupon|stay (up to date|informed|in the loop)|never miss|don.t miss/i;
  var ACCOUNT_SAYS = /\b(log ?in|sign ?in|password|create (an |your |my )?(free )?account|check ?out|your order)\b/i;
  function mailBoxes() {
    var out = [], fs = [];
    try { fs = document.querySelectorAll(MAIL_FIELD); } catch (e) {}
    for (var i = 0; i < fs.length && i < 40 && out.length < 3; i++) {
      try {
        if (fs[i].type === "hidden" || fs[i].closest("[" + PV.A("ui") + "],[" + PV.A("held") + "]")) continue;
        var box = null;
        for (var n = fs[i].parentElement, d = 0; n && d < 24 && n !== document.body && n !== document.documentElement; n = n.parentElement, d++) if (getComputedStyle(n).position === "fixed") box = n;   // the outermost: its dark ground goes with it
        if (!box || seen.has(box) || out.indexOf(box) >= 0 || !onScreen(box)) continue;
        var fr = fs[i].getBoundingClientRect(), r = box.getBoundingClientRect();
        if (fr.width < 40 || fr.height < 10 || fr.bottom <= 0 || fr.top >= innerHeight || r.width * r.height < innerWidth * innerHeight * 0.08) continue;
        out.push(box);
      } catch (e2) {}
    }
    return out;
  }
  function mailPop(el) {
    try { var fse = document.fullscreenElement || document.webkitFullscreenElement; if (fse && (fse === el || el.contains(fse) || fse.contains(el))) return null; } catch (e) {}
    if (asked(el)) return null;
    try {
      if (/^(HEADER|NAV|FOOTER)$/.test(el.tagName) || el.querySelector("nav,header,[role='navigation'],input[type='password']")) return null;
      if (anyMark(el, LEAVE_HARD) || anyMark(el, WALL_WORDS) || adsAsk(el) || !closeControl(el)) return null;
      var w = wordsOf(el);
      if (w.length > 1200 || !MAIL_OFFER.test(w) || WALL_SAYS.test(w) || ACCOUNT_SAYS.test(w)) return null;
    } catch (e2) { return null; }
    return { dest: OFFER, reason: "a sign-up for the site's e-mails over the page, with a close control", kind: "offer" };
  }
  // A PLAYER WITH NO CLOSE CONTROL THAT DOCKS AS THE PAGE IS SCROLLED (B-708, 2026-12-26, a report from nbcnewyork.com in Safari on an
  // iPhone: the story's player, 440x248, held under the header, its ad playing with no sound). A close control told a floating
  // player from a page that keeps its one player fixed, as YouTube's phone site does. The page's own move says it too: the same
  // video stood in the page, in no fixed box, and is in one now that the page is scrolled.
  var inPlace = new WeakSet();
  function inFixed(v) {
    for (var n = flatUp(v), d = 0; n && d < 24 && n !== document.body && n !== document.documentElement; n = flatUp(n), d++) if (n.nodeType === 1 && n.tagName !== "SLOT" && getComputedStyle(n).position === "fixed") return true;
    return false;
  }
  function floatingPlayers() {
    var out = [], roots = [];
    try { roots = PV.collectRoots ? PV.collectRoots() : [document]; } catch (e) { roots = [document]; }
    for (var ri = 0, left = 12; ri < roots.length && left > 0; ri++) {
      var vs = []; try { vs = roots[ri].querySelectorAll("video"); } catch (e0) {}
      for (var i = 0; i < vs.length && left > 0; i++, left--) {
        var v = vs[i];
        try {
          if (!inFixed(v)) { var fr = v.getBoundingClientRect(); if (fr.width >= 120 && fr.height >= 60) inPlace.add(v); }
          if (v.srcObject || !(v.muted || v.paused || v.volume === 0)) continue;
          if (document.pictureInPictureElement === v) continue;
          var vr = v.getBoundingClientRect(); if (vr.width < 120 || vr.height < 60) continue;
          for (var n = flatUp(v), d = 0; n && d < 16 && n !== document.body && n !== document.documentElement; n = flatUp(n), d++) {
            if (n.nodeType !== 1 || n.tagName === "SLOT" || getComputedStyle(n).position !== "fixed") continue;
            var r = n.getBoundingClientRect(), a = r.width * r.height, va = vr.width * vr.height;
            var fills = va >= a * 0.4 || (vr.height >= r.height * 0.7 && va >= a * 0.25);
            if (onScreen(n) && a <= innerWidth * innerHeight * 0.34 && va <= innerWidth * innerHeight * 0.34 && fills && (closeControl(n) || (inPlace.has(v) && scrollY > 0)) && out.indexOf(n) < 0) out.push(n);
            break;
          }
        } catch (e2) {}
      }
    }
    return out;
  }
  // The page's own prompt for its app (B-644, 2026-11-28, asked for with a picture from msn.com in Safari on an iPhone: a sheet
  // fixed to the foot of the window with one button, `Add MSN to Home Screen`; it goes with the App banners setting). Safari's
  // own banner is a tag in the page (report.js, banner-off.js); this one the page draws itself. It counts when the App banners
  // setting asks for it (PV.appBannerWant), and the box is fixed, on the screen, at the window's top or foot, half the window
  // high at most, short of text, and holds a button or link whose own words name the app or the Home Screen. Those words are
  // the source. Tucked away like an offer, counted and listed with the popups under a name of its own; nothing is pressed.
  var APP = "https://app-prompt.invalid/";
  var APP_WORDS = /^\s*(add .{0,30}to (your )?home ?screen|open (in|with) (the |our )?.{0,24}app|get (the|our) .{0,20}app|install( the| our)? .{0,20}app|use (the|our) .{0,20}app|continue in (the |our )?.{0,20}app|download (the|our) .{0,20}app|view in (the |our )?.{0,20}app|switch to (the |our )?.{0,20}app)\s*$/i;
  // THE WORDS BESIDE THE BUTTON, AND THE ADDRESS BEHIND IT (B-706, 2026-12-26, a report from reddit.com in Safari on an iPhone with
  // the setting on): the sheet says `View in Reddit App` in words of its own, and its button says only `Open`, a link to
  // reddit.onelink.me. So a button of a plain word counts when the few words round it name the app, and a link counts by its
  // address when that is a service that opens or gets an app, in any language. The box must still be a prompt as above.
  // A PROMPT IN THE MIDDLE OF THE WINDOW (B-723, 2026-12-30, a report from x.com in Safari on an iPhone with the setting on: the box
  // `Get the full app experience` with the one button `Open X` came back each time it was closed). The page draws it as a dialog
  // the size of the window, a dark ground with a small panel in its middle. So a button of a plain word and one short name counts
  // as a thing to press, and a fixed box the size of the window counts when the page has more words behind it than the box holds.
  var APP_PRESS = /^\s*(open|get|install|download|continue|view|use|go to|launch)( (the )?app| [^\s]{1,16})?\s*$/i;
  var APP_SAYS = /\b(add .{0,30}to (your )?home ?screen|(open|view|see|get|use|install|download|continue|read|watch|try|better|best|faster|more)\b[^.!?]{0,40}\bapp)\b/i;
  var APP_HOSTS = /(^|\.)(onelink\.me|app\.link|page\.link|adj\.st|bnc\.lt|smart\.link|sng\.link|apps\.apple\.com|itunes\.apple\.com|play\.google\.com)$/i;
  function appLink(b) { try { return b.tagName === "A" && (/^itms-apps?:/i.test(b.getAttribute("href") || "") || APP_HOSTS.test(b.hostname || "")); } catch (e) { return false; } }
  // A PROMPT DRAWN BY A SERVICE FOR APP BANNERS (B-707, 2026-12-26, a report from nbcnewyork.com in Safari on an iPhone with the
  // setting on): Branch draws its banner in a frame of its own, `iframe#branch-banner-iframe`, 440x76 at the foot, and no button of
  // it is in the page. Known by the service's own mark: Branch's, and the two common scripts named smartbanner. The room such a
  // banner takes on <body> (a margin of its height at the top) is given back while it is tucked away.
  // Singular's banner too (B-718, 2026-12-28, a report from reuters.com in Safari on an iPhone with the setting on: `#singular-banner`,
  // 440x91 at the foot, stayed; the id is the service's own).
  var APP_BOXES = "iframe#branch-banner-iframe,#branch-banner,#smartbanner,.smartbanner,#singular-banner";
  function appRoom(rec) {
    try {
      var b = document.body, h = rec.el.offsetHeight, m = parseFloat(b.style.getPropertyValue("margin-top"));
      if (!rec.saved || !(h > 0) || !(m > 0) || Math.abs(m - h) > 2) return;
      if (!rec.saved.has(b)) rec.saved.set(b, {});
      var s = rec.saved.get(b); if (!s["margin-top"]) s["margin-top"] = [b.style.getPropertyValue("margin-top"), b.style.getPropertyPriority("margin-top")];
      b.style.setProperty("margin-top", "0px", "important");
    } catch (e) {}
  }
  // A KNOWN PROMPT IS NEVER DRAWN (B-710, 2026-12-26, asked whether Reddit's sheets can be stopped before they show: they slid in and
  // went, and the page moved). With the setting on, a style put in as the page starts keeps the known ones unseen (visibility, so
  // the page still lays them out and finds them): Reddit's by the name it gives them, xpromo, and the banner services above. The
  // guard then takes it as before, counts and lists it, and lifts the style from it (`data-prism-app-seen`), so Show and Preview
  // have something to show. A known sheet that stops the page's scroll and that the guard does not take within 1.2 s is let be
  // seen: a page must never stand still for a thing nobody sees. Not used where the person always allows this site's prompts.
  var XPROMO = "[id*='xpromo'][id*='sheet'],[id*='xpromo'][id*='modal']", PREHIDE = XPROMO + "," + APP_BOXES;
  var preStyle = null, preSheet = null, preAt = new WeakMap();
  PV.appPrehide = function (on) {
    try {
      if (on && PV.popupPolicy) { var d = PV.popupPolicy.evaluate({ site: site, url: APP }); if (d && d.action !== "intercept") on = false; }
      if (!on) {
        if (preStyle) { preStyle.remove(); preStyle = null; }
        if (preSheet) { document.adoptedStyleSheets = Array.prototype.filter.call(document.adoptedStyleSheets, function (s) { return s !== preSheet; }); preSheet = null; }
        return;
      }
      if (preStyle || preSheet) return;
      var css = PREHIDE.split(",").map(function (s) { return s + ":not([" + PV.A("app-seen") + "])"; }).join(",") + "{visibility:hidden !important}";
      preStyle = document.createElement("style"); preStyle.setAttribute(PV.A("ui"), "1"); preStyle.textContent = css;
      (document.head || document.documentElement).appendChild(preStyle);
      if (!preStyle.sheet) { var sh = new CSSStyleSheet(); sh.replaceSync(css); document.adoptedStyleSheets = Array.prototype.slice.call(document.adoptedStyleSheets || []).concat([sh]); preSheet = sh; }   // a page whose policy refuses the style
    } catch (e) {}
  };
  function preSeen(el) { try { for (var n = el, i = 0; n && i < 20; n = PV.parentAcross ? PV.parentAcross(n) : n.parentElement, i++) if (n.nodeType === 1 && n.matches(PREHIDE)) { n.setAttribute(PV.A("app-seen"), "1"); return; } } catch (e) {} }
  // Reddit's sheets by their name: the box around the panel, as soon as it is laid out and before the panel has slid in
  function xpromoBoxes(out) {
    try {
      Array.prototype.forEach.call(document.querySelectorAll(XPROMO), function (h) {
        if (out.length >= 2 || !h.shadowRoot || !(Array.prototype.some.call(h.querySelectorAll("a"), appLink) || APP_SAYS.test(wordsOf(h).slice(0, 400)))) return;
        var box = null; Array.prototype.some.call(h.shadowRoot.querySelectorAll("*"), function (n) { if (getComputedStyle(n).position === "fixed" && onScreen(n)) box = n; return !!box; });
        if (box) { if (!box.getAttribute(PV.A("held"))) { box.__prismAppWords = "Reddit's own sheet for its app"; out.push(box); } return; }
      });
      if (scrollLocked()) Array.prototype.forEach.call(document.querySelectorAll(PREHIDE), function (h) {
        if (h.hasAttribute(PV.A("app-seen"))) return;
        if (!preAt.has(h)) preAt.set(h, Date.now()); else if (Date.now() - preAt.get(h) > 1200) h.setAttribute(PV.A("app-seen"), "1");
      });
    } catch (e) {}
  }
  var appAt = 0;
  // A PROMPT INSIDE A COMPONENT'S SHEET (B-650, 2026-11-29, a report from reddit.com in Safari on an iPhone: with the page still
  // for a moment a sheet `Get the best of Reddit in the app` came over its foot, with the button `Get the Reddit App`, and
  // the page's scroll was stopped). Seen on the live page in Firefox as a phone: the button is a child of a card that the
  // page hands to a sheet component through a slot; the fixed box (the sheet's panel) is inside that component's own tree,
  // which is no parent of the button. So the way up from the button follows the slot it is drawn in. The panel has a fixed
  // box of the window's size around it, with the sheet's dark ground beside the panel: that box is held, so the ground goes
  // with the panel and nothing is left over the page to take a press. The scroll the page stopped is put back as it is for
  // an offer. The search took the first 600 buttons and links of the page; a feed has more than that before its sheet, so
  // it takes 3000.
  function flatUp(n) { try { if (n.assignedSlot) return n.assignedSlot; } catch (e) {} return PV.parentAcross ? PV.parentAcross(n) : n.parentElement; }
  // THE WORDS OF A BOX, WITHOUT ITS STYLE SHEET (B-655, 2026-11-30, foxnews.com in Firefox as a phone: the sheet `Fox News App`
  // with the button `View in App` stayed). The box holds 71 characters of words and a <style> of 650 more, so it read as long
  // of text and was no prompt. The text of style, script and template elements is not counted.
  function wordsLen(n) {
    var len = (n.textContent || "").length;
    try { var xs = n.querySelectorAll("style,script,template,noscript"); for (var i = 0; i < xs.length; i++) len -= (xs[i].textContent || "").length; } catch (e) {}
    return len;
  }
  function sheetAround(n) {
    try {
      for (var p = flatUp(n), d = 0; p && d < 3 && p !== document.body && p !== document.documentElement; p = flatUp(p), d++) {
        if (p.tagName === "SLOT") continue;
        if (getComputedStyle(p).position !== "fixed") break;
        var r = p.getBoundingClientRect();
        if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9 && wordsLen(p) <= 400 && !appBar(p)) return p;
        break;
      }
    } catch (e) {}
    return n;
  }
  function appPrompts() {
    var out = [];
    if (!(PV.appBannerWant && PV.appBannerWant())) return out;
    xpromoBoxes(out);
    if (Date.now() - appAt < 900) return out;
    appAt = Date.now();
    var roots = []; try { roots = PV.collectRoots ? PV.collectRoots() : [document]; } catch (e) { roots = [document]; }
    var left = 3000;
    try {
      Array.prototype.forEach.call(document.querySelectorAll(APP_BOXES), function (n) {
        if (n.getAttribute(PV.A("held")) || n.closest("[" + PV.A("ui") + "],[" + PV.A("held") + "]") || getComputedStyle(n).position !== "fixed" || !onScreen(n)) return;
        var r = n.getBoundingClientRect(); if (r.width < innerWidth * 0.5 || r.height < 30 || r.height > innerHeight * 0.6) return;
        n.__prismAppWords = "an app banner service"; out.push(n);
      });
    } catch (eA) {}
    for (var ri = 0; ri < roots.length && left > 0 && out.length < 2; ri++) {
      var bs = []; try { bs = roots[ri].querySelectorAll("button,a,[role='button']"); } catch (e1) {}
      for (var i = 0; i < bs.length && left > 0 && out.length < 2; i++, left--) {
        var b = bs[i];
        try {
          var t = b.textContent || ""; if (t.length > 300) continue; t = t.replace(/\s+/g, " ").trim();
          // A BUTTON OF A COMPONENT HAS ITS WORDS ON THE COMPONENT (B-654, 2026-11-30, msn.com in Firefox as a phone: the sheet of
          // B-644 came and stayed). The button is inside the component's own tree and holds only a slot; the words `Add MSN to
          // Home Screen` are a child of the component (`fluent-button`), drawn through that slot. A button with no words of its
          // own takes the words of the component it is the inside of.
          if (!t) { var rn = b.getRootNode ? b.getRootNode() : null; if (rn && rn.host) { t = rn.host.textContent || ""; if (t.length > 300) continue; t = t.replace(/\s+/g, " ").trim(); } }
          var named = t.length <= 60 && APP_WORDS.test(t), linked = appLink(b), said = named || linked;
          if (!said && !(t.length <= 30 && APP_PRESS.test(t))) continue;   // the words without the blank space the markup puts around them (B-650: 72 characters for 18 of words)
          for (var n = b, d = 0; n && d < 14 && n !== document.body && n !== document.documentElement; n = flatUp(n), d++) {
            if (n.getAttribute && (n.hasAttribute(PV.A("ui")) || n.getAttribute(PV.A("held")))) break;
            if (!said && d && wordsLen(n) <= 400) { var ws = wordsOf(n); if (ws.length <= 400 && APP_SAYS.test(ws)) { said = true; t = APP_SAYS.exec(ws)[0]; } }
            if (n.tagName === "SLOT" || getComputedStyle(n).position !== "fixed") continue;
            var r = n.getBoundingClientRect();
            var edge = r.top <= 8 || r.bottom >= innerHeight - 8;
            var whole = r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9 && wordsLen(document.body) > wordsLen(n) + 200;
            if (said && onScreen(n) && edge && r.width >= innerWidth * 0.5 && r.height >= 40 && (r.height <= innerHeight * 0.5 || whole) && wordsLen(n) <= 400 && !appBar(n)) { var box = sheetAround(n); if (out.indexOf(box) < 0 && !box.getAttribute(PV.A("held"))) { box.__prismAppWords = t.replace(/\s+/g, " ").trim().slice(0, 60); out.push(box); } }
            break;
          }
        } catch (e2) {}
      }
    }
    return out;
  }
  // the site's own header or menu with a link to its app in it is no prompt: a prompt has the one thing to press, a way to
  // close it, and little else (four things to press at most), and is no header, footer or menu by its tag or role
  function appBar(n) {
    try {
      if (/^(HEADER|NAV|FOOTER)$/.test(n.tagName) || /banner|navigation|contentinfo|menu/.test(n.getAttribute("role") || "")) return true;
      if (n.querySelector("nav,header,[role='navigation'],[role='menu'],input,select,textarea")) return true;
      return n.querySelectorAll("a,button,[role='button']").length > 4;
    } catch (e) { return true; }
  }
  function appPop(el) {
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === el || el.contains(fs) || fs.contains(el))) return null; } catch (e) {}
    if (anyMark(el, LEAVE_HARD)) return null;
    return { dest: APP, reason: "the page's own prompt for its app: " + (el.__prismAppWords || ""), kind: "app" };
  }
  // THE PAGE'S OWN QUESTION TO SEND NOTIFICATIONS (B-698, decision 2026-12-26: tucked away on every site). A box fixed over the
  // page asks for it with a button to agree and one to refuse, before the browser's own question; OneSignal's slides in at the
  // top or the foot (`#onesignal-slidedown-container`, soapspoiler.com and newsweek.com). It counts when a button in it refuses
  // or closes, its few words speak of notifications and ask, and the person did not open it. Read from the button up, as an app
  // prompt is; a button whose words are not such is read once. OneSignal's box is known by its own id too, for a page in another
  // language. Left alone: a header or menu, a wall, a sign-in, a question about cookies, a page's own form of settings. The
  // browser's own question is the browser's, and nothing here answers either one.
  var NOTIFY = "https://notify-prompt.invalid/", ONESIGNAL = "#onesignal-slidedown-container,#onesignal-popover-container";
  var REFUSE = /^(no\b|not (now|yet|interested)|later|maybe later|remind me later|cancel|dismiss|close|block|never|deny|decline|disallow|don.?t allow|skip|[x\u00d7\u2715\u2716]$)/i;
  var NOTIFY_SAYS = /\bnotifications?\b/i, NOTIFY_ASKS = /\b(allow|send|show|get|receive|enable|turn on|subscribe|sign up|like to|want|stay|never miss|don.t miss|be the first)\b/i;
  var notRefuse = new WeakSet(), notifyAt = 0;
  function wordsOf(n) {
    var c = n.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll("style,script,template,noscript"), function (x) { x.remove(); });
    return String(c.textContent || "").replace(/\s+/g, " ").trim();
  }
  function notifyPrompts() {
    var out = [];
    var take = function (n) { if (n && out.indexOf(n) < 0 && !n.getAttribute(PV.A("held")) && getComputedStyle(n).position === "fixed" && onScreen(n)) out.push(n); };
    try { Array.prototype.forEach.call(document.querySelectorAll(ONESIGNAL), take); } catch (e0) {}
    if (Date.now() - notifyAt < 900) return out;
    notifyAt = Date.now();
    var bs = []; try { bs = document.querySelectorAll("button,a,[role='button'],input[type='button']"); } catch (e1) {}
    for (var i = bs.length - 1, left = 3000; i >= 0 && left > 0 && out.length < 2; i--, left--) {
      var b = bs[i];
      if (notRefuse.has(b)) continue;
      try {
        var t = (b.textContent || "").slice(0, 200).trim() || b.value || b.getAttribute("aria-label") || b.getAttribute("title") || "";
        if (!t) continue;   // may get its words later
        if (t.length > 40 || !REFUSE.test(t)) { notRefuse.add(b); continue; }
        for (var n = b, d = 0; n && d < 12 && n !== document.body && n !== document.documentElement; n = n.parentElement, d++) {
          if (n.hasAttribute(PV.A("ui")) || n.getAttribute(PV.A("held"))) break;
          if (getComputedStyle(n).position !== "fixed") continue;
          if (onScreen(n) && wordsLen(n) <= 900 && !appBar(n)) { var w = wordsOf(n); if (w.length <= 400 && NOTIFY_SAYS.test(w) && NOTIFY_ASKS.test(w) && !WALL_SAYS.test(w)) take(n); }
          break;
        }
      } catch (e2) {}
    }
    return out;
  }
  function notifyPop(el) {
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === el || el.contains(fs) || fs.contains(el))) return null; } catch (e) {}
    if (asked(el)) return null;
    if (anyMark(el, LEAVE_HARD) || anyMark(el, WALL_WORDS) || adsAsk(el)) return null;
    return { dest: NOTIFY, reason: "the page's own question to send notifications", kind: "notify" };
  }
  function playerPop(el) {
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === el || el.contains(fs) || fs.contains(el))) return null; } catch (e) {}
    if (anyMark(el, LEAVE_HARD)) return null;
    return { dest: PLAYER, reason: "a video the page floats in a corner, without sound", kind: "player" };
  }
  // The scroll the offer stopped is put back while the offer is tucked away (overflow on <html> and <body>, as an inline style
  // that is taken off again when the offer goes or is allowed). A body pinned in place is not undone: such an offer is covered.
  // The presses the offer stopped are put back too (B-588, 2026-11-26, USA Today on an iPhone: with the offer tucked away no
  // story could be pressed). The page sets pointer-events: none on <html> while its offer is open, so nothing under the offer
  // takes a press; with the offer tucked away that left a page that scrolls and answers nothing. While the offer is held,
  // <html> and <body> take presses again, by an inline style that is taken off with the rest.
  var unlock = null;
  function freePress() {
    if (!unlock) return;
    [document.documentElement, document.body].forEach(function (n) {
      try {
        if (!n || getComputedStyle(n).pointerEvents !== "none") return;
        if (!unlock.saved.some(function (x) { return x[0] === n && x[3] === "pointer-events"; })) unlock.saved.push([n, n.style.getPropertyValue("pointer-events"), n.style.getPropertyPriority("pointer-events"), "pointer-events"]);
        n.style.setProperty("pointer-events", "auto", "important");
      } catch (e) {}
    });
  }
  // The stop on the scroll is looked for again at every look while an offer is held (B-629, 2026-11-28, ebaumsworld.com in Safari
  // on an iPhone: with its offer tucked away the page could not be scrolled; the report shows the offer held clear and the bottom
  // ad covered, which is what a stopped scroll gives). An offer is held the moment it comes, and the page may stop its scroll a
  // moment after that, or again later: looked for once, at the hold, that stop was never undone.
  function freeScroll() {
    if (!unlock) return;
    [document.documentElement, document.body].forEach(function (n) {
      try {
        if (!n) return;
        var cs = getComputedStyle(n), y = cs.overflowY || String(cs.overflow || "").split(" ").pop();
        // a style that takes the finger's moves away stops the scroll too (B-690: Braze puts touch-action: none on <body>)
        if (cs.touchAction === "none") {
          if (!unlock.saved.some(function (x) { return x[0] === n && x[3] === "touch-action"; })) unlock.saved.push([n, n.style.getPropertyValue("touch-action"), n.style.getPropertyPriority("touch-action"), "touch-action"]);
          n.style.setProperty("touch-action", "auto", "important");
        }
        if (!/hidden|clip/.test(y)) return;
        if (!unlock.saved.some(function (x) { return x[0] === n && x[3] === "overflow-y"; })) unlock.saved.push([n, n.style.getPropertyValue("overflow-y"), n.style.getPropertyPriority("overflow-y"), "overflow-y"]);
        n.style.setProperty("overflow-y", "auto", "important");
      } catch (e) {}
    });
  }
  function unlockOn(rec) {
    try {
      var b = document.body, bs = b ? getComputedStyle(b) : null;
      if (bs && bs.position === "fixed") return false;
      if (!unlock) unlock = { saved: [], rec: rec };
      freeScroll();
      freePress();
      return true;
    } catch (e) { return false; }
  }
  // An offer let through (Show, Always allow) gets the page's own stop on the scroll back only when it is there to be seen and
  // closed (2026-11-24, on an iPhone: after Always allow the page could not be scrolled until it was loaded again; not reproduced,
  // and which unit it was is not known). An offer that is not on the screen then, or has no close control left, would leave a
  // page that cannot move and nothing to press: there the scroll stays free for the rest of the visit.
  function handBack(rec) {
    if (!unlock || unlock.rec !== rec) return;
    var there = false;
    try { var cs = getComputedStyle(rec.el); there = shown(rec.el) && onScreen(rec.el) && !(parseFloat(cs.opacity) < 0.1) && !!closeControl(rec.el); } catch (e) {}
    if (there) unlockOff(); else unlock.keep = true;
  }
  function unlockOff() {
    if (!unlock) return;
    unlock.saved.forEach(function (x) { try { if (x[1]) x[0].style.setProperty(x[3], x[1], x[2]); else x[0].style.removeProperty(x[3]); } catch (e) {} });
    unlock = null;
  }
  function shown(el) { try { var cs = getComputedStyle(el); return el.isConnected && cs.display !== "none" && cs.visibility !== "hidden"; } catch (e) { return false; } }
  var NO_LINK = "https://in-page-ad.invalid/";
  function creativeFrame(el) {
    var r = el.getBoundingClientRect(), area = r.width * r.height, frames = [];
    try { frames = el.querySelectorAll("iframe"); } catch (e) {}
    for (var i = 0; i < frames.length && i < 10; i++) {
      var f = frames[i], fr = f.getBoundingClientRect();
      if (!(fr.width * fr.height >= area * 0.5)) continue;
      var src = (f.getAttribute("src") || "").trim();
      if (src && !/^about:|^javascript:/i.test(src)) { var h = hostOf(src); return h && !sameSite(h, site) ? f.src : NO_LINK; }
      try {
        var d = f.contentDocument;
        var media = d ? d.querySelectorAll("img[src], video, source[src], script[src], iframe[src]") : [];
        for (var j = 0; j < media.length && j < 60; j++) {
          var u = media[j].currentSrc || media[j].getAttribute("src") || "", hh = hostOf(u);
          if (hh && /^https?:/i.test(new URL(u, location.href).href) && !sameSite(hh, site)) return new URL(u, location.href).href;
        }
      } catch (e2) {}
      return NO_LINK;
    }
    return null;
  }

  // the page no longer scrolls: overflow hidden on <html> or <body>, or a body pinned in place (the usual scroll locks)
  function scrollLocked() {
    try {
      var h = getComputedStyle(document.documentElement), b = document.body ? getComputedStyle(document.body) : null;
      // up and down alone: a page that hides its sideways overflow (Fox News, 2026-11-22: the bottom banner got a cover that stayed on the
      // screen in place of being tucked away) still scrolls, and the two-word overflow value read "hidden" for it
      var stops = function (cs) { var y = cs.overflowY || String(cs.overflow || "").split(" ").pop(); return /hidden|clip/.test(y); };
      return stops(h) || (b && (stops(b) || b.position === "fixed"));
    } catch (e) { return false; }
  }
  // A video ad PRISM's own cover has silenced does not sound (B-705, 2026-12-26, a report from newsweek.com on an iPhone: the page's
  // player docks in the corner as its ad plays, and stayed there over the story). The page takes the ad's mute off and sets its
  // volume to 0, and an iPhone gives a page no say in the volume: it reads 1, so the ad read as one with sound and was covered in
  // its place in the corner, not tucked away. While the video cover is up on that video, its sound is PRISM's to hold.
  function silenced(v) { try { var vv = PV.vidVeil && PV.vidVeil(); return !!(vv && vv.mode === "ad" && vv.video === v); } catch (e) { return false; } }
  function silencedIn(el) { try { return Array.prototype.some.call(el.querySelectorAll("video"), silenced); } catch (e) { return false; } }
  // the story's own video, inside the player's component, playing with sound: the player is the person's, not a pop
  function storySounds(el) {
    try {
      return Array.prototype.some.call(el.querySelectorAll("*"), function (n) {
        return !!n.shadowRoot && Array.prototype.some.call(n.shadowRoot.querySelectorAll("video"), function (v) { return !v.paused && !v.muted && v.volume > 0 && !silenced(v); });
      });
    } catch (e) { return false; }
  }
  function soundingVideo(el) {
    try {
      var vs = el.querySelectorAll("video, audio");
      for (var i = 0; i < vs.length; i++) if (!vs[i].paused && !vs[i].muted && vs[i].volume > 0 && !silenced(vs[i])) return true;
    } catch (e) {}
    return false;
  }

  // tucked: the unit drawn as a speck under the PRISM button (a transform from its own layout box), presses off on the unit and
  // everything inside it; what was there is kept to be put back. The numbers are worked out again at each look (a turned phone).
  var SPECK = 6;
  // Each tucked unit has a place of its own behind the button (B-593, 2026-11-26, futurism.com on an iPhone: a video ad in the
  // corner jumped up and down without end). That page keeps its corner video clear of its bottom banner by measuring the two;
  // with both tucked to the same point they always met, the page moved the video away, they no longer met, it moved it back, and
  // so on twice a second. Nine places 10 px apart, each speck 6 px, so no two tucked units meet.
  var SLOTS = [[0, 0], [0, -10], [0, 10], [-10, 0], [10, 0], [-10, -10], [10, -10], [-10, 10], [10, 10]];
  function slotOf(rec) {
    if (typeof rec.slot === "number") return rec.slot;
    var used = {}; held.forEach(function (r) { if (r !== rec && typeof r.slot === "number" && r.held && r.el.isConnected) used[r.slot] = 1; });
    var i = 0; while (used[i] && i < SLOTS.length - 1) i++;
    return (rec.slot = i);
  }
  function tuck(el, slot) {
    var w = el.offsetWidth, h = el.offsetHeight, x = el.offsetLeft, y = el.offsetTop;   // its layout box, before any transform
    if (!(w > 0 && h > 0)) return "";
    var k = Math.min(SPECK / w, SPECK / h, 1), at = SLOTS[slot || 0] || SLOTS[0];
    var spot = PV.pillSpot ? PV.pillSpot() : null;   // where the button is now, if it was moved
    var cx = (spot ? spot.x : innerWidth - 34) + at[0], cy = (spot ? spot.y : innerHeight - 29) + at[1];   // the middle of the PRISM button (popups-ui.js: 14 px from the corner, 30 px tall; 44 px on a touch screen, and the point is inside both)
    var tx = cx - (w * k) / 2 - x, ty = cy - (h * k) / 2 - y;
    return { tx: tx, ty: ty, k: k, w: w, h: h, left: cx - (w * k) / 2, top: cy - (h * k) / 2, text: "translate(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px) scale(" + k.toFixed(5) + ")" };
  }
  // Drawn where it was meant to be (2026-11-25, a preview that showed only with the page at its top, in Safari on an iPhone): the
  // move is worked out from the unit's layout place, and browsers do not agree on that place for a fixed box once the page has
  // scrolled, nor does it hold under an ancestor that is itself moved. So the move is written, the unit is measured, and what is
  // off is added. Only a measure that shows the unit at the size asked for is believed.
  function settle(el, tx, ty, k, w, h, left, top) {
    var text = function () { return "translate(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px) scale(" + k.toFixed(5) + ")"; };
    el.style.setProperty("transform", text(), "important");
    try {
      var br = el.getBoundingClientRect();
      if (Math.abs(br.width - w * k) <= Math.max(1, w * k * 0.05) && (Math.abs(br.left - left) > 1 || Math.abs(br.top - top) > 1)) {
        tx += left - br.left; ty += top - br.top;
        el.style.setProperty("transform", text(), "important");
      }
    } catch (e) {}
    return el.style.getPropertyValue("transform");
  }
  function clearOn(rec) {
    var el = rec.el;
    if (!rec.saved) rec.saved = new Map();
    var keep = function (n, p) { if (!rec.saved.has(n)) rec.saved.set(n, {}); var s = rec.saved.get(n); if (!(p in s)) s[p] = [n.style.getPropertyValue(p), n.style.getPropertyPriority(p)]; };
    try {
      var tk = rec.previewing ? "" : tuck(el, slotOf(rec));
      // written only when it changes: a box that is watched for changes would be looked at again for each write, without end
      if (tk && !(rec.tfFrom === tk.text && el.style.getPropertyValue("transform") === rec.tfDone)) {
        ["transform", "transform-origin", "transition", "translate", "scale", "rotate"].forEach(function (p) { keep(el, p); });
        el.style.setProperty("transition", "none", "important");
        ["translate", "scale", "rotate"].forEach(function (p) { el.style.setProperty(p, "none", "important"); });
        el.style.setProperty("transform-origin", "0 0", "important");
        rec.tfDone = settle(el, tk.tx, tk.ty, tk.k, tk.w, tk.h, tk.left, tk.top); rec.tfFrom = tk.text;
      }
      var all = [el].concat(Array.prototype.slice.call(el.querySelectorAll("*"), 0, MAX_INNER));
      all.forEach(function (n) { if (n.style && n.style.getPropertyValue("pointer-events") !== "none") { keep(n, "pointer-events"); n.style.setProperty("pointer-events", "none", "important"); } });
      el.setAttribute(PV.A("held"), "clear");
      // the unit's dark sheet goes with it (B-616)
      mattesOf(el).forEach(function (m) {
        if (m.style.getPropertyValue("transform") === MATTE_TF && m.style.getPropertyValue("pointer-events") === "none") return;
        ["transform", "transform-origin", "transition", "pointer-events"].forEach(function (p) { keep(m, p); });
        m.style.setProperty("transition", "none", "important"); m.style.setProperty("transform-origin", "100% 100%", "important");
        m.style.setProperty("transform", MATTE_TF, "important"); m.style.setProperty("pointer-events", "none", "important");
      });
    } catch (e) {}
  }
  // THE DARK SHEET UNDER A HELD UNIT (B-616, 2026-11-27, a report from reuters.com in Safari on an iPhone: the page dark and no
  // press taken). The unit was Wunderkind's (Bounce Exchange): its box `.bx-slab` was held and tucked away, and its sheet
  // `.bx-shroud.bx-matte`, a fixed box of the window's size with nothing in it, beside the slab in the campaign's element, stayed
  // over the page and took every press. A sheet is found by its shape, never by a vendor's name: next to the held unit or next
  // to one of the two boxes around it, fixed, the size of the window, and empty (no element in it, no text). It is drawn as a
  // speck in the bottom right corner and takes no press, the way the unit is; it comes back with the unit (clearOff).
  var MATTE_TF = "scale(0.004)";
  function mattesOf(el) {
    var out = [], n = el;
    try {
      for (var up = 0; n && n.parentElement && up < 3; up++, n = n.parentElement) {
        var sibs = n.parentElement.children;
        for (var i = 0; i < sibs.length && i < 40; i++) {
          var m = sibs[i];
          if (m === n || m.children.length || !m.style || (m.hasAttribute && (m.hasAttribute(PV.A("veil")) || m.hasAttribute(PV.A("ui"))))) continue;
          if (/^(SCRIPT|STYLE|LINK|META|IFRAME|IMG|VIDEO|CANVAS)$/.test(m.tagName) || (m.textContent || "").trim()) continue;
          if (m.style.getPropertyValue("transform") === MATTE_TF) { out.push(m); continue; }   // one already put away
          if (getComputedStyle(m).position !== "fixed") continue;
          var r = m.getBoundingClientRect();
          if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) out.push(m);
        }
        if (n.parentElement === document.body || n.parentElement === document.documentElement) break;
      }
    } catch (e) {}
    return out;
  }
  function clearOff(rec) {
    try {
      if (rec.saved) rec.saved.forEach(function (props, n) {
        for (var p in props) { try { if (props[p][0]) n.style.setProperty(p, props[p][0], props[p][1]); else n.style.removeProperty(p); } catch (e) {} }
      });
      rec.saved = null;
      rec.el.removeAttribute(PV.A("held"));
    } catch (e2) {}
  }
  function coverOn(rec) { clearOff(rec); rec.lockCover = scrollLocked() && !soundingVideo(rec.el); rec.mode = "cover"; rec.el.setAttribute(PV.A("held"), "cover"); PV.inpageCovers.set(rec.el, { reason: rec.reason }); }
  function coverOff(rec) { PV.inpageCovers.delete(rec.el); try { rec.el.removeAttribute(PV.A("held")); } catch (e) {} }
  function hold(rec) {
    if (rec.kind === "offer") {
      // tucked away with the page's scroll put back; covered where the scroll cannot be put back
      var locked = scrollLocked(), free = unlockOn(rec);
      if (!locked || free) {
        rec.mode = "clear"; clearOn(rec);
        // the offer had taken the keyboard: given back to the page, so its keys scroll again (B-690)
        try { var on = document.activeElement; if (on && on !== document.body && rec.el.contains(on)) on.blur(); } catch (e) {}
      } else coverOn(rec);
      return;
    }
    if (rec.kind === "player") { rec.mode = "clear"; rec.parked = false; clearOn(rec); return; }
    if (rec.kind === "app" || rec.kind === "notify") { if (scrollLocked()) unlockOn(rec); rec.mode = "clear"; clearOn(rec); return; }
    // Decision 2026-12-23 (B-683, asked that an ad over the whole screen be kept away, not covered): an ad that stops the page's
    // scroll is tucked away with the scroll put back, as an offer is. It is covered only where the scroll cannot be put back, or
    // while its video sounds.
    if (soundingVideo(rec.el) || (scrollLocked() && !unlockOn(rec))) coverOn(rec);
    else { rec.mode = "clear"; clearOn(rec); }
  }
  // a held unit, looked at again: its inside may have grown (a new frame that takes presses), the page may have locked its scroll
  function keepHeld(rec) {
    if (rec.kind === "player") {
      // back in the article (no longer fixed) or given sound by the person: it is theirs again, and is tucked away once more only
      // when it docks without sound
      var docked = false; try { docked = getComputedStyle(rec.el).position === "fixed"; } catch (e) {}
      var mine = !docked || soundingVideo(rec.el) || storySounds(rec.el);
      if (mine && !rec.parked) { clearOff(rec); rec.parked = true; }
      else if (!mine && rec.parked) { rec.parked = false; clearOn(rec); }
      else if (!mine) clearOn(rec);
      return;
    }
    // the setting switched off: the prompt is the page's again, and is judged anew if the setting comes back
    if (rec.kind === "app") { if (PV.appBannerWant && !PV.appBannerWant()) { clearOff(rec); rec.held = false; seen.delete(rec.el); } else if (rec.mode === "clear") { clearOn(rec); appRoom(rec); if (unlock) { freeScroll(); freePress(); } else if (scrollLocked()) unlockOn(rec); } return; }
    // B-657: a stop on the scroll that comes with no owner of the put-back left (the unit that had it went) is undone by this offer
    if (rec.kind === "offer" || rec.kind === "notify") { if (rec.mode === "clear") { clearOn(rec); if (unlock) { freeScroll(); freePress(); } else if (scrollLocked()) unlockOn(rec); } return; }
    // covered for the sound of an ad that PRISM's video cover has silenced since (B-705): tucked away
    if (rec.mode === "cover" && !scrollLocked() && !soundingVideo(rec.el) && silencedIn(rec.el)) { coverOff(rec); rec.mode = "clear"; clearOn(rec); return; }
    // the page's docked player, its ad over and its story playing with sound: from here on it is judged as a floating player is
    if (!rec.kind && !rec.ad && closeControl(rec.el) && storySounds(rec.el)) { if (rec.mode === "cover") coverOff(rec); rec.mode = "clear"; rec.kind = "player"; rec.parked = false; clearOff(rec); rec.parked = true; return; }
    // covered only because the page had stopped scrolling, and it scrolls again (an offer that stopped it has gone): tucked away
    if (rec.mode === "cover" && rec.lockCover && !scrollLocked() && !soundingVideo(rec.el)) { coverOff(rec); rec.mode = "clear"; clearOn(rec); return; }
    if (rec.mode === "clear") {
      if (soundingVideo(rec.el)) { coverOn(rec); return; }
      if (unlock) { freeScroll(); freePress(); } else if (scrollLocked() && !unlockOn(rec)) { coverOn(rec); return; }
      // an ad that grew or scrolled back into the place the page keeps for it: put back there, for the display cover
      if (rec.ad && !rec.previewing) {
        var home = inOwnPlace(rec.el, !rec.parked);
        if (home && !rec.parked) { clearOff(rec); rec.parked = true; return; }
        if (rec.parked) { if (home) return; rec.parked = false; }
      }
      clearOn(rec);
    }
  }

  // An ad fixed over the page at any z-index (2026-11-22, Fox News on an iPhone, 0.9.66: the banner fixed to the bottom of the
  // screen, `.ad-container` at z-index 999, kept a cover on it over what the person read; asked that it go like any pop). The pop
  // guard looked only at the top of the stack. A box the display rules have already covered as an ad, when it sits in a fixed
  // layer that is mostly that ad and takes half the screen or less, is a pop too: tucked away, counted and listed, and its cover
  // goes with it. The source is the display rule that named the ad; the same things are left alone as for any pop.
  // In its own place (2026-11-25, a report from CNN on an iPhone: a black space where the ad at the head of the page is). CNN's
  // head ad is a fixed box, and the page keeps a box of the same size for it in the flow, black, right under it. Tucked away, the
  // ad left that black box bare. A fixed ad whose parent keeps its place, at its size and on the screen, lies in the page and not
  // over it: it is covered like any ad in the page, and tucked away only while that place is off the screen and the ad is not.
  // Seen only through a window of its own size (B-586, 2026-11-26, CNN in Safari on an iPhone: Preview brought its buttons and
  // no preview). CNN's head ad is a fixed box, and the box that keeps its place has clip-path: inset(0), which cuts a fixed box
  // too. So the ad shows only inside that place: with the place off the screen nothing of the ad is drawn, wherever its fixed
  // box is, and a preview that moves the ad is cut the same way. Such an ad lies in the page and never over it, and is not a pop.
  function clipWindow(el, w, h) {
    try {
      for (var n = el.parentElement, i = 0; n && i < 10 && n !== document.body && n !== document.documentElement; n = n.parentElement, i++) {
        var cp = getComputedStyle(n).clipPath;
        if (!cp || cp === "none") continue;
        var r = n.getBoundingClientRect();
        return r.width * r.height <= w * h * 1.5 + 2000;
      }
    } catch (e) {}
    return false;
  }
  function inOwnPlace(el, tucked) {
    try {
      if (el.__prismKeepCover) return true;   // fixed side-rail ad in the page's own gutter, never over content (B-724): keep PRISM's picture on it
      var p = el.parentElement;
      if (!p || p === document.body || p === document.documentElement) return false;
      if (clipWindow(el, el.offsetWidth, el.offsetHeight)) return true;
      if (getComputedStyle(p).position === "fixed") return false;
      var w = el.offsetWidth, h = el.offsetHeight, pr = p.getBoundingClientRect();
      if (!(w >= MIN_SIDE && h >= MIN_SIDE)) return false;
      if (pr.width < w * 0.9 || pr.height < h * 0.9 || pr.width > w * 1.3 + 20 || pr.height > h * 1.3 + 20) return false;
      var over = function (a, b) { return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)); };
      var win = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      if (over(pr, win) < w * h * 0.7) return false;                    // the place is off the screen: the ad floats over the page
      return tucked ? true : over(pr, el.getBoundingClientRect()) >= w * h * 0.7;
    } catch (e) { return false; }
  }
  // A clear holder (B-688, 2026-12-25, a report from soapspoiler.com on an iPhone: a small video ad in the corner kept its cover and
  // was not tucked away). Mediavine puts its floating units, the corner video and the bottom banner, in one fixed box of 440 by 400
  // that draws nothing and lets every press through. The holder was judged in place of the ad, and the ad fills a tenth of it. A
  // fixed box with no background and `pointer-events: none` is no layer of the page's: the unit is the ad's own box inside it, the
  // outermost one that is still mostly the ad.
  function clearHolder(cs) {
    return cs.pointerEvents === "none" && /^(transparent|rgba\(0, 0, 0, 0\))?$/.test(cs.backgroundColor || "") && /^(none)?$/.test(cs.backgroundImage || "");
  }
  function unitInHolder(t, path) {
    var tr = t.getBoundingClientRect(), ta = tr.width * tr.height, unit = null;
    for (var i = 0; i < path.length; i++) {
      var r = path[i].getBoundingClientRect(), a = r.width * r.height;
      if (path[i].getAttribute(PV.A("held"))) return null;
      if (a > 0 && a <= innerWidth * innerHeight * 0.5 && ta >= a * 0.3 && onScreen(path[i])) unit = path[i];
    }
    return unit && !inOwnPlace(unit, false) ? unit : null;
  }
  function fixedOver(t) {
    var n = t, path = [];
    for (var i = 0; n && n.nodeType === 1 && i < 8 && n !== document.body && n !== document.documentElement; i++, n = n.parentElement) {
      var cs; try { cs = getComputedStyle(n); } catch (e) { return null; }
      if (cs.position !== "fixed") { path.push(n); continue; }
      if (n.hasAttribute(PV.A("ui")) || n.hasAttribute(PV.A("veil")) || n.getAttribute(PV.A("held"))) return null;
      if (path.length && clearHolder(cs)) return unitInHolder(t, path);
      if (!onScreen(n)) return null;
      var r = n.getBoundingClientRect(), tr = t.getBoundingClientRect(), a = r.width * r.height;
      if (a > innerWidth * innerHeight * 0.5 || tr.width * tr.height < a * 0.3) return null;
      if (inOwnPlace(n, false)) return null;
      return n;
    }
    return null;
  }
  // AN AD SERVER'S FRAME OVER THE WHOLE SCREEN, AT ANY Z-INDEX (B-691, 2026-12-25, a report from newsweek.com in Safari on an
  // iPhone: a video ad of the screen's size with its own CLOSE X stood bare over the stories). It was Flashtalking's: a fixed box
  // `#ftdiv<n>`, a child of <body>, with a frame from cdn.flashtalking.com. The display rules know the frame, and leave one that
  // is the size of the screen in a fixed layer to this guard; the guard looked at the top of the stack and at boxes marked as
  // dialogs, and this box was neither. The unit is the outermost fixed box that is mostly the frame. It must be what a person
  // sees over the page: the middle of the screen and most of five places on it are the unit's, so an ad that lies behind the
  // page and shows through a gap in it is left. The source is the ad server's name the display rules read.
  function screenAds() {
    var out = [], fs = [], win = innerWidth * innerHeight;
    try { fs = document.querySelectorAll("iframe"); } catch (e) {}
    for (var i = 0; i < fs.length && i < 80 && out.length < 2; i++) {
      var f = fs[i];
      try {
        var r = f.getBoundingClientRect();
        if (r.width * r.height < win * 0.5 || !onScreen(f)) continue;
        if (f.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "],[" + PV.A("held") + "]")) continue;
        var unit = null;
        for (var n = f, d = 0; n && d < 10 && n !== document.body && n !== document.documentElement; n = n.parentElement, d++) {
          if (getComputedStyle(n).position !== "fixed") continue;
          var nr = n.getBoundingClientRect();
          if (nr.width * nr.height > 0 && r.width * r.height >= nr.width * nr.height * 0.5) unit = n;
        }
        if (!unit || seen.has(unit) || !shown(unit) || parseFloat(getComputedStyle(unit).opacity) < 0.05) continue;
        if (unit.querySelector("video")) continue;   // a player the page draws over the window, with its ad's frame in it, is the person's
        // the big frame itself must be the ad, never a small ad beside a map or a tool; a frame with no address is read by its box
        var why = PV.adSignalIn ? PV.adSignalIn(f) || (/^(about:blank.*)?$/i.test((f.getAttribute("src") || "").trim()) && f.parentElement !== document.body ? PV.adSignalIn(f.parentElement) : "") : "";
        if (!why || inOwnPlace(unit, false)) continue;
        var on = function (x, y) { var t = document.elementFromPoint(innerWidth * x, innerHeight * y); return !!t && (t === unit || unit.contains(t)); };
        if (!on(0.5, 0.5) || [[0.5, 0.25], [0.5, 0.75], [0.2, 0.5], [0.8, 0.5]].filter(function (p) { return on(p[0], p[1]); }).length < 2) continue;
        out.push([unit, why]);
      } catch (e2) {}
    }
    return out;
  }
  function adPop(el, why) {
    try { var fs = document.fullscreenElement || document.webkitFullscreenElement; if (fs && (fs === el || el.contains(fs) || fs.contains(el))) return null; } catch (e) {}
    if (anyMark(el, LEAVE_HARD) || adsAsk(el)) return null;
    return { dest: destOf(el) || creativeFrame(el) || NO_LINK, reason: "fixed over the page, " + String(why || "an ad").split(":")[0] };
  }
  function judge(el, adWhy, popIn) {
    var policy = PV.popupPolicy; if (!policy) return;
    var rec = seen.get(el);
    if (rec) { if (rec.held) keepHeld(rec); return; }
    var pop = popIn || PV.inpagePopOf(el) || (adWhy ? adPop(el, adWhy) : null); if (!pop) return;
    var attempt = { site: site, url: pop.dest }, d;
    try { d = policy.evaluate(attempt); } catch (e) { return; }
    rec = { el: el, url: pop.dest, reason: pop.reason, held: d.action === "intercept", mode: "", ad: !!adWhy, kind: pop.kind || "" };
    seen.set(el, rec);
    if (rec.kind === "app") preSeen(el);
    if (!rec.held) return;
    hold(rec); held.push(rec);
    try { policy.record(attempt, { action: "intercept", reason: "in the page: " + pop.reason + " (" + d.reason + ")" }); } catch (e2) {}
  }
  function scan() {
    if (window.__prismVeilNS !== PV) return;   // a newer copy took the namespace over (a reload of the scripts): it does the looking
    var kids = [];
    try { kids = Array.prototype.slice.call(document.documentElement.children); } catch (e) {}
    try { if (document.body) kids = kids.concat(Array.prototype.slice.call(document.body.children)); } catch (e2) {}
    kids.forEach(function (k) {
      if (k === document.body || k === document.head) return;
      var u = null; try { u = unitIn(k); } catch (e3) {}
      if (u) judge(u);
      var w = u || k;
      if (!seen.has(w) && (u || maybeUnit(k))) watch(w);
    });
    try {
      (PV.coveredEls ? PV.coveredEls() : []).forEach(function (t) {
        var w = PV.whyFor ? PV.whyFor(t) || "" : "";
        if (/^in-page pop/.test(w)) return;   // a pop this guard holds by a cover already
        var f = fixedOver(t); if (f) judge(f, w || "an ad");
      });
      held.forEach(function (rec) { if (rec.ad && rec.el.isConnected) keepHeld(rec); });
    } catch (e4) {}
    try {
      floatingPlayers().forEach(function (f) { if (!seen.has(f)) { var pp = playerPop(f); if (pp) judge(f, "", pp); } });
      dialogBoxes().forEach(function (b) { if (!seen.has(b)) { var dp = dialogPop(b); if (dp) judge(b, "", dp); } });
      screenAds().forEach(function (x) { judge(x[0], x[1]); });
      messageBoxes().forEach(function (b) { var mp = messagePop(b); if (mp) judge(b, "", mp); });
      offerFrames().forEach(function (f) { if (!seen.has(f)) { var op = framePop(f); if (op) judge(f, "", op); } });
      appPrompts().forEach(function (b) { if (!seen.has(b)) { var ap = appPop(b); if (ap) judge(b, "", ap); } });
      mailBoxes().forEach(function (b) { var mb = mailPop(b); if (mb) judge(b, "", mb); });
      notifyPrompts().forEach(function (b) { if (!seen.has(b)) { var np = notifyPop(b); if (np) judge(b, "", np); } });
      // every held unit is looked at again, of any kind (B-657: a unit tucked away as a plain pop was looked at again only when found anew at the top of the stack)
      held.forEach(function (rec) { if (!rec.ad && rec.held && rec.el.isConnected) keepHeld(rec); });
      held = held.filter(function (rec) { return rec.held; });
      if (unlock && !unlock.keep && !(unlock.rec.held && shown(unlock.rec.el))) {
        // another offer or prompt still tucked away takes the put-back over (B-657): the scroll is not stopped again under it
        var heir = null; held.forEach(function (r) { if (!heir && r !== unlock.rec && r.held && r.mode === "clear" && r.kind !== "player" && shown(r.el)) heir = r; });
        if (heir) unlock.rec = heir; else unlockOff();
      }   // the offer has gone, by the page or by the person's Always allow
    } catch (e5) {}
    held = held.filter(function (rec) { if (rec.el.isConnected) return true; coverOff(rec); return false; });
    tidyWatch();
  }
  // A unit that is not yet a pop is watched closely for a short time (2026-11-22, a report from aether.ist on an iPhone: a pop
  // showed for a second or two before it was held; measured in Firefox as a phone, two units stood in view for 991 and 609 ms).
  // The page puts the box in first and fills or shows it after, by a change inside it or a style that fades in, and neither is a
  // change to the page's own children, so only the look once a second found it. Watched: a page-level box at the top of the
  // stack, or one of no size (the kind that carries a unit). While one is watched every change in it brings a look before the next
  // frame, and a look is taken every 100 ms for a fade. At most 8 boxes, 20 seconds each; the page's own content is never watched.
  var watching = new Map(), fast = 0, WATCH_MS = 20000, WATCH_MAX = 8;
  function maybeUnit(k) {
    try {
      if (k.hasAttribute(PV.A("ui")) || k.hasAttribute(PV.A("veil")) || /^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/.test(k.tagName)) return false;
      var cs = getComputedStyle(k);
      if (cs.position === "fixed" && zOf(cs) >= Z_MIN) return true;
      var r = k.getBoundingClientRect();
      return (r.width < MIN_SIDE || r.height < MIN_SIDE) && k.children.length > 0;
    } catch (e) { return false; }
  }
  function watch(el) {
    if (watching.has(el) || watching.size >= WATCH_MAX || watchedOnce.has(el)) return;
    var mo = null;
    try { mo = new MutationObserver(function () { scanWatched(); }); mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "src", "hidden"] }); } catch (e) {}
    watching.set(el, { mo: mo, until: Date.now() + WATCH_MS }); watchedOnce.add(el);
    if (!fast) fast = setInterval(scanWatched, 100);
  }
  // The close watch looks at the watched boxes alone (2026-11-26, B-567: it ran the whole look, every page-level box, the dialogs
  // and the players, ten times a second and on every change in a watched box, 1.6 s of a large news page's first 20 s). The whole
  // look stays once a second and on a change to the page's own children.
  function scanWatched() {
    if (window.__prismVeilNS !== PV) return;
    watching.forEach(function (w, el) {
      if (!el.isConnected) return;
      var u = null; try { u = unitIn(el); } catch (e) {}
      if (u) judge(u);
    });
    tidyWatch();
  }
  var watchedOnce = new WeakSet();   // a box that was watched its time and never became a pop is not watched again
  function tidyWatch() {
    if (!watching.size) return;
    var now = Date.now();
    watching.forEach(function (w, el) {
      if (!seen.has(el) && el.isConnected && now < w.until) return;
      try { if (w.mo) w.mo.disconnect(); } catch (e) {}
      watching.delete(el);
    });
    if (!watching.size && fast) { clearInterval(fast); fast = 0; }
  }
  // the person's Always allow (or a removed one) is read again over the units already held
  function rejudge() {
    var policy = PV.popupPolicy; if (!policy) return;
    held = held.filter(function (rec) {
      if (!rec.el.isConnected) { coverOff(rec); return false; }
      var d; try { d = policy.evaluate({ site: site, url: rec.url }); } catch (e) { return true; }
      if (d.action !== "intercept") { rec.held = false; if (rec.mode === "cover") coverOff(rec); else clearOff(rec); handBack(rec); return false; }
      return true;
    });
  }

  // ---- for the panel (popups-ui.js, 2026-11-24, asked that a held unit can be let through and looked at before that). A row of
  // the panel names a destination; the units held under it are found by that name.
  function heldFor(dest) { return held.filter(function (rec) { return rec.held && rec.el.isConnected && hostOf(rec.url) === dest; }); }
  // Held and out of the page now. An ad put back in its own place (parked) is in the page under a display cover: there is nothing
  // to preview, and its row leaves the list until it is tucked away again (B-589, 2026-11-26, CNN on an iPhone: Preview on such
  // a row did nothing).
  PV.inpageHeld = function (dest) { return heldFor(dest).some(function (r) { return !r.parked; }); };
  // Show: the unit is put back for this visit and is not held again on this page; nothing is remembered (Always allow remembers)
  PV.inpageShow = function (dest) {
    previewOff();
    var list = heldFor(dest);
    list.forEach(function (rec) { rec.held = false; if (rec.mode === "cover") coverOff(rec); else clearOff(rec); handBack(rec); });
    held = held.filter(function (rec) { return rec.held; });
    return list.length;
  };
  // Preview: the keyhole's way. The unit is tucked away by a transform that draws it as a speck; for a preview the same transform
  // draws it small but readable, in the upper part of the window, over the page, for a few seconds. It takes no press, and the first
  // press or scroll anywhere ends it. Only a unit that is tucked away has one (a covered unit is on the screen already).
  var preview = null, PREVIEW_MS = 6000;
  function previewOff() {
    if (!preview) return;
    var pv = preview; preview = null;
    clearTimeout(pv.timer);
    try { removeEventListener("pointerdown", pv.end, true); removeEventListener("scroll", pv.end, true); removeEventListener("keydown", pv.end, true); } catch (e) {}
    pv.props.forEach(function (x) { try { if (x[1]) pv.rec.el.style.setProperty(x[0], x[1], x[2]); else pv.rec.el.style.removeProperty(x[0]); } catch (e) {} });
    (pv.raised || []).forEach(function (x) { try { if (x[1]) x[0].style.setProperty("z-index", x[1], x[2]); else x[0].style.removeProperty("z-index"); } catch (e) {} });
    pv.rec.previewing = false;
    if (pv.rec.held && pv.rec.mode === "clear" && pv.rec.el.isConnected) clearOn(pv.rec);   // back to the speck
    if (pv.onEnd) { try { pv.onEnd(); } catch (e) {} }
  }
  PV.inpagePreviewEnd = function () { previewOff(); };
  // onEnd: told when the preview ends, however it ends. ms: how long it stays (the panel's own, with buttons under it, stays longer).
  // The answer is the place the unit is drawn at, or false.
  PV.inpagePreview = function (dest, onEnd, ms) {
    var was = preview && hostOf(preview.rec.url) === dest;
    previewOff();
    if (was) return false;   // a second press on the same row ends it
    var rec = heldFor(dest).filter(function (r) { return r.mode === "clear" && !r.parked; })[0];
    if (!rec) return false;
    var el = rec.el, w = el.offsetWidth, h = el.offsetHeight;
    if (!(w > 0 && h > 0)) return false;
    var maxW = Math.min(innerWidth - 28, 360), maxH = Math.min(innerHeight * 0.4, 280);
    var k = Math.min(maxW / w, maxH / h, 1);
    var left = (innerWidth - w * k) / 2, top = Math.max(14, Math.round(innerHeight * 0.18));
    var tx = left - el.offsetLeft, ty = top - el.offsetTop;   // below a page's own top bar, which a unit low in the page's stack would be drawn under
    var props = ["transform", "z-index", "outline", "outline-offset", "box-shadow"].map(function (n) { return [n, el.style.getPropertyValue(n), el.style.getPropertyPriority(n)]; });
    rec.previewing = true;
    settle(el, tx, ty, k, w, h, left, top);
    el.style.setProperty("z-index", "2147483646", "important");
    // The unit's own z-index counts only inside the layer it lies in (2026-11-25, CNN in Safari on an iPhone: the preview's buttons
    // came and no preview; the head ad lies in the page's sticky header, a layer the stories paint over). Every layer on the way
    // up is lifted for the time of the preview and put back after.
    var raised = [];
    try {
      for (var up = el.parentElement, lv = 0; up && lv < 12 && up !== document.documentElement; up = up.parentElement, lv++) {
        if (getComputedStyle(up).position === "static") continue;
        raised.push([up, up.style.getPropertyValue("z-index"), up.style.getPropertyPriority("z-index")]);
        up.style.setProperty("z-index", "2147483646", "important");
      }
    } catch (eR) {}
    el.style.setProperty("outline", Math.max(2, Math.round(2 / k)) + "px solid #F2B14C", "important");
    el.style.setProperty("box-shadow", "0 0 0 " + Math.round(8 / k) + "px rgba(8,10,14,.72)", "important");
    // a press on PRISM's own controls (the buttons under the preview) is theirs to answer and does not end it here
    var end = function (e) {
      try { if (e && e.type === "pointerdown" && e.composedPath && e.composedPath().some(function (n) { return n && n.localName === PV.TAG(); })) return; } catch (e2) {}
      previewOff();
    };
    preview = { rec: rec, props: props, raised: raised, end: end, onEnd: onEnd, timer: setTimeout(function () { previewOff(); }, ms > 0 ? ms : PREVIEW_MS) };
    // the press that asked for the preview is over before these listen
    setTimeout(function () { if (preview && preview.rec === rec) { addEventListener("pointerdown", end, true); addEventListener("scroll", end, true); addEventListener("keydown", end, true); } }, 0);
    var at = null; try { var br = el.getBoundingClientRect(); at = { top: br.top, bottom: br.bottom, left: br.left, width: br.width }; } catch (e3) {}
    return at || true;
  };

  // For a report (2026-11-25): what is held in the page and how it lies, so a preview that shows nothing can be read from one
  // report. Tags, class names, boxes and styles only.
  // A SWIPE THE PAGE STOPS UNDER A HELD OFFER (B-636, 2026-11-28, a second report from ebaumsworld.com in Safari on an iPhone,
  // on 0.9.113: with the offer tucked away the page still could not be swiped, though neither <html> nor <body> had its scroll
  // stopped by a style, for the offer was held clear). The cause is NOT known. A page can also stop a swipe from a script (a
  // listener for the finger's move that prevents its default) or by a style that takes the finger's gestures away. While a unit
  // that is an offer, or is laid out over half the window or more, is held clear, the finger's move and the wheel are not handed
  // to the page's listeners, so none can stop the scroll; a move that began on PRISM's own parts is left alone. And a report
  // now says what it finds: the styles of <html> and <body> that bear on a scroll, and how many of the finger's last moves the
  // page had stopped.
  var bigAt = 0, bigIs = false, movesSeen = 0, movesStopped = 0, movesKept = 0;
  function bigHeld() {
    var now = Date.now();
    if (now - bigAt < 400) return bigIs;
    bigAt = now; bigIs = false;
    try {
      bigIs = held.some(function (rec) {
        if (rec.mode !== "clear" || rec.parked || rec.previewing || rec.kind === "player" || !rec.el.isConnected) return false;
        return rec.kind === "offer" || rec.el.offsetWidth * rec.el.offsetHeight >= innerWidth * innerHeight * 0.5;
      });
    } catch (e) {}
    return bigIs;
  }
  function oursIn(e) {
    try {
      var path = e.composedPath ? e.composedPath() : [e.target];
      for (var i = 0; i < path.length && i < 12; i++) { var n = path[i]; if (n && n.hasAttribute && (n.hasAttribute(PV.A("ui")) || n.hasAttribute(PV.A("veil")) || n.localName === PV.TAG())) return true; }
    } catch (x) {}
    return false;
  }
  ["touchmove", "wheel"].forEach(function (type) {
    try {
      addEventListener(type, function (e) { if (!bigHeld() || oursIn(e)) return; movesKept++; e.stopImmediatePropagation(); }, { capture: true, passive: true });
      addEventListener(type, function (e) { movesSeen++; if (e.defaultPrevented) movesStopped++; if (movesSeen > 400) { movesSeen = Math.round(movesSeen / 2); movesStopped = Math.round(movesStopped / 2); } }, { passive: true });
    } catch (e) {}
  });
  PV.scrollDiag = function () {
    var one = function (n) {
      try {
        if (!n) return "";
        var g = getComputedStyle(n);
        return "ov " + g.overflowX + "/" + g.overflowY + " " + g.position + " h" + Math.round(n.getBoundingClientRect().height) + " ta " + g.touchAction + " pe " + g.pointerEvents + " os " + (g.overscrollBehaviorY || "") +
          " cls " + String(n.className || "").slice(0, 80);
      } catch (e) { return "?"; }
    };
    return { html: one(document.documentElement), body: one(document.body), y: Math.round(scrollY), docH: document.documentElement.scrollHeight, winH: innerHeight,
             moves: movesSeen, stopped: movesStopped, kept: movesKept, big: bigHeld(), unlock: unlock ? unlock.saved.map(function (x) { return x[0].tagName + " " + x[3]; }) : null,
             kinds: held.slice(0, 6).map(function (rec) { return rec.kind + " " + rec.mode + (rec.parked ? " parked" : ""); }) };
  };
  PV.inpageDiag = function () {
    var d = function (n) {
      try {
        var r = n.getBoundingClientRect(), g = getComputedStyle(n);
        return n.tagName + "." + String(n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className || "").slice(0, 40) + " " + Math.round(r.left) + "," + Math.round(r.top) + " " + Math.round(r.width) + "x" + Math.round(r.height) + " lay " + n.offsetLeft + "," + n.offsetTop + " " + n.offsetWidth + "x" + n.offsetHeight +
          " " + g.position + " z" + g.zIndex + " o" + g.opacity + " " + g.visibility + " " + g.display + (g.transform !== "none" ? " tf" + String(g.transform).slice(0, 48) : "") + (/hidden|clip/.test(g.overflow) ? " ov" : "") + (g.clipPath && g.clipPath !== "none" ? " clip" : "");
      } catch (e) { return "?"; }
    };
    return held.slice(0, 4).map(function (rec) {
      var o = { mode: rec.mode, parked: !!rec.parked, previewing: !!rec.previewing, why: String(rec.reason || "").slice(0, 60), win: innerWidth + "x" + innerHeight + " y" + Math.round(scrollY), el: d(rec.el), inside: [], up: [] };
      try { Array.prototype.slice.call(rec.el.children, 0, 3).forEach(function (c) { o.inside.push(d(c)); if (c.firstElementChild) o.inside.push(d(c.firstElementChild)); }); } catch (e) {}
      try { for (var n = rec.el.parentElement, i = 0; n && i < 5 && n !== document.documentElement; n = n.parentElement, i++) o.up.push(d(n)); } catch (e2) {}
      return o;
    });
  };

  var queued = false;
  function soon() { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; scan(); }); }
  // A PROMPT IS LOOKED FOR THE MOMENT THE PAGE STOPS ITS SCROLL (B-651, 2026-11-29, reddit.com in Safari on an iPhone: the app
  // sheet stood for two to three seconds before it was put away). The look for a prompt came every other look of the page,
  // two seconds apart. Now it comes at every look (a second apart), and at once when the class or the style of <html> or
  // <body> changes and leaves the scroll stopped, which is what a page does as it opens a sheet: three looks, at the change,
  // 150 ms and 450 ms after it (a sheet that slides in is not in its place at the first). Two elements are watched, for
  // those two attributes only. PRISM's own write that puts the scroll back leaves it free, so it brings no look.
  var appQueued = false;
  function appSoon() {
    try { if (appQueued || !((PV.appBannerWant && PV.appBannerWant()) || document.querySelector(".ab-iam-root")) || !scrollLocked()) return; } catch (e) { return; }   // Braze stops the scroll as it shows its message (B-690)
    appQueued = true;
    [0, 150, 450].forEach(function (ms, i) { setTimeout(function () { appAt = 0; if (i === 2) appQueued = false; scan(); }, ms); });
  }
  function start() {
    try {
      var mo = new MutationObserver(soon);
      mo.observe(document.documentElement, { childList: true });
      if (document.body) mo.observe(document.body, { childList: true });
      var lockMo = new MutationObserver(appSoon), lockOn = { attributes: true, attributeFilter: ["class", "style"] };
      lockMo.observe(document.documentElement, lockOn);
      if (document.body) lockMo.observe(document.body, lockOn);
    } catch (e) {}
    // a unit put in place empty or hidden and filled or shown later by a change of its style is found by the next look (no watch on
    // every style change of the page: a busy page makes thousands)
    setInterval(scan, 1000);
    try { if (PV.popupPolicy) PV.popupPolicy.on(function (ev) { if (ev.type === "policy") { rejudge(); PV.appPrehide(!!(PV.appBannerWant && PV.appBannerWant())); } }); } catch (e2) {}
    scan();
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
