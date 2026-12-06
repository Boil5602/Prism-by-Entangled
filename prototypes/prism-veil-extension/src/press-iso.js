/*
  PRISM - what a press was on (spec section 30). Loaded in BOTH worlds: before popup-hook.js in the page's world, and (as its
  copy src/press-iso.js) before src/popups-ui.js in the isolated world. One reading for the two judges of a window: the hook
  that judges window.open, and the new-tab check that judges the tab the browser then makes (bg.js asks the page). Until
  2026-12-06 the new-tab check read only the pressed link's address, so a window the hook had allowed for the link's text
  (a card that shows its site, a link with no address of its own) was closed as it opened in a browser that names a tab's
  opener (seen in Firefox on a stand-in page).

  It decides nothing: it reads the pressed thing and hands back text and two facts for core's policy.
  src/press-iso.js is a byte copy (Chromium injects a file listed in two content_scripts entries once); edit this file and
  copy it over (tests/popup-hook.test.mjs holds the two equal).
*/
(function () {
  "use strict";
  // What the pressed link shows (2026-11-23): the text of the link a person can see, so a link card that shows the site it leads to
  // opens that site. Core reads it only to find the destination's name. The page writes this text, so it is kept to what the person
  // could read for themselves: a real link (a[href] or role=link), text pieces alone and never an attribute, each piece taken only
  // when it is drawn (not hidden, not clear, not too small to read), and a bound on the whole.
  var NAMES_MAX = 600, PIECES_MAX = 40;
  function seenText(el) {
    try {
      if (!el || el.nodeType !== 1) return false;
      if (typeof el.checkVisibility === "function" && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
      if (cs.opacity !== "" && parseFloat(cs.opacity) < 0.5) return false;
      var fs = parseFloat(cs.fontSize);
      if (fs === fs && fs < 8) return false;
      if (/rgba\([^)]*,\s*0(\.0+)?\s*\)|^transparent$/.test(cs.color || "")) return false;
      return true;
    } catch (x) { return false; }
  }
  // The control that was pressed (2026-12-06, a report from a post's comments on facebook.com in Safari on an iPhone, 0.9.131: the
  // link in a comment is a span with Facebook's `data-action-id` inside a div whose spoken name is the whole address, and the
  // link's card under it is a div with `data-action-id`; neither is an a[href], a role=link or a button, so the press named
  // nothing, was not a link, and its window was stopped). Three kinds, the first that is found:
  //   link      an a[href], a role=link, a button or a role=button around the press, as before
  //   address   the pressed element or one of the three around it has a spoken name that is a web address: the page itself
  //             says where the thing leads, and its window is held to that site (the name is read, nothing more is given)
  //   pressable the pressed element or one of the three around it is marked as a thing to press (an onclick, a tab stop,
  //             Facebook's `data-action-id`), or else is drawn with the hand pointer; no more than 40% of the window, so the
  //             page's ground is never one. Read for the site's name only, as a button is.
  var LINKISH = "a[href], [role=link], button, [role=button]";
  var MARKED = "[onclick], [tabindex]:not([tabindex='-1']), [data-action-id]";
  function spokenAddress(el) {
    try { var al = el.getAttribute("aria-label"); return !!al && /^https?:\/\/[^\s/]+\.[^\s/]+/i.test(String(al).trim()); } catch (x) { return false; }
  }
  function smallEnough(el) {
    try { var r = el.getBoundingClientRect(); return r.width * r.height <= 0.4 * innerWidth * innerHeight; } catch (x) { return false; }
  }
  function controlOf(t) {
    try {
      if (!t) return null;
      if (t.nodeType !== 1) t = t.parentElement;
      if (!t || !t.closest) return null;
      var link = t.closest(LINKISH);
      if (link) return { el: link, kind: "link" };
      var p, i, top = document.documentElement;
      for (p = t, i = 0; p && i < 4 && p !== document.body && p !== top; p = p.parentElement, i++) if (spokenAddress(p)) return { el: p, kind: "address" };
      for (p = t, i = 0; p && i < 4 && p !== document.body && p !== top; p = p.parentElement, i++) if (p.matches(MARKED)) return smallEnough(p) ? { el: p, kind: "pressable" } : null;
      var hand = null;
      for (p = t, i = 0; p && i < 4 && p !== document.body && p !== top; p = p.parentElement, i++) { if (getComputedStyle(p).cursor !== "pointer") break; if (smallEnough(p)) hand = p; }
      return hand ? { el: hand, kind: "pressable" } : null;
    } catch (x) { return null; }
  }
  function namesOf(t, textOnly) {
    var out = "", whole = "";
    try {
      var ctl = controlOf(t), link = ctl && ctl.el;
      if (!link) return "";
      // the control's own spoken name, where the page gives one: what a screen reader says of it to the person, so a control
      // drawn as a picture can name where it leads (2026-12-05, a report from a story on facebook.com in Safari on an iPhone:
      // the sticker `See on Instagram`, a role=button with no text, pressed, and its window to instagram.com stopped)
      try { var al = link.getAttribute("aria-label"); if (al && !textOnly && seenText(link)) out += " " + String(al).slice(0, 120); } catch (xa) {}
      // each piece of text by itself: two pieces side by side read as one word otherwise, and a name at the end of one is lost
      var tw = document.createTreeWalker(link, 4, null), tn, seen = 0;
      while ((tn = tw.nextNode()) && seen++ < PIECES_MAX && out.length < NAMES_MAX) {
        if (!seenText(tn.parentElement)) continue;
        var v = String(tn.nodeValue || "").slice(0, 200);
        out += " " + v;
        // an address the page wrapped onto two lines inside one piece of text (Facebook's phone layout breaks it after a dot,
        // B-539 again 2026-11-23): read it once more with the line breaks and the unseen break marks taken out
        var joined = v.replace(/[\r\n\u200B\u00AD]+/g, "");
        if (joined !== v) out += " " + joined;
        whole += joined;
      }
      // an address the page cut into pieces of text of their own (a break mark between two parts of a host): the pieces read
      // once more as one word, as the eye reads them (2026-12-05)
      if (seen > 1 && out.length < NAMES_MAX) out += " " + whole.slice(0, 300);
    } catch (x) {}
    return out.replace(/\s+/g, " ").slice(0, NAMES_MAX);
  }
  function read(t, href) {
    var out = { names: "", bare: false, plain: false };
    try { if (t && t.nodeType !== 1) t = t.parentElement; } catch (x) {}
    out.names = namesOf(t);
    // was the press on a thing a person presses to go somewhere (a link, a button, a thing drawn with the hand pointer)? A press on
    // plain text, a text box or the page's ground is not, and a page that leaves its site on one has taken the press (below)
    try {
      out.plain = !(t && t.closest && t.closest("a[href], button, summary, [role=button], [role=link], [role=menuitem], [role=tab], [onclick], input[type=submit], input[type=button], input[type=image], input[type=reset]"));
      if (out.plain && t && t.nodeType === 1 && getComputedStyle(t).cursor === "pointer") out.plain = false;
      if (out.plain && controlOf(t)) out.plain = false;
    } catch (x) { out.plain = false; }
    // a link with no address of its own (role=link and no a[href] around it) that shows text: only the page's script can open it,
    // so there is nothing to hold its window against, and the person pressed it (decision 2026-12-05, asked again that a link in
    // a comment on Facebook, pressed by the person, opens)
    // (the text a person can see alone decides this: a spoken name is read for the site's name, never for this)
    try { out.bare = !href && !!(t && t.closest && t.closest("[role=link]")) && /\S/.test(namesOf(t, true)); } catch (x) {}
    return out;
  }
  window.__prismPress = { read: read, namesOf: namesOf, controlOf: controlOf };
})();
