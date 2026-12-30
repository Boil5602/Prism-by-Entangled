/*
  PRISM Veil - the "Report ad" tool. Report an ad in the PRISM button's
  panel (one button on the page since 2026-10-27, "the report ad and the
  PRISM buttons should be combined into the PRISM button"), then click an
  ad (or a veil). Produces a compact, PII-free description of the element,
  its ancestry across shadow boundaries, any nearby ad label, and - when the
  pick lands on a veil - WHICH rule placed it. Copied to the clipboard.
*/
(function () {
  "use strict";
  var PV = window.__prismVeilNS || (window.__prismVeilNS = {});
  if (!PV.A) PV.A = function (k) { return "data-prism-" + k; }; if (!PV.TAG) PV.TAG = function () { return "prism-popup-button"; };   // src/dom.js gives the names of this load; without it (a test of this file alone) the fixed ones

  function prismReport(el, pt) {
    var out_card = null;
    function inVeil(n) { while (n) { if (n.hasAttribute && n.hasAttribute(PV.A("veil"))) return true; n = PV.parentAcross(n); } return false; }
    function host(n) { try { return (n.tagName === "IFRAME" && n.src) ? new URL(n.src).host : ""; } catch (e) { return ""; } }
    function desc(n) {
      var r = n.getBoundingClientRect(), attrs = [];
      try { for (var i = 0; i < n.attributes.length; i++) { var a = n.attributes[i]; if (/^(data-ad|data-google|data-slot|data-adunit|data-t|aria-label|role|name|is-ads-overlay|aria-posinset)$/i.test(a.name)) attrs.push(a.name + "=" + ("" + a.value).slice(0, 48)); } } catch (e) {}
      var txt = "";
      try { if (n.childElementCount === 0) txt = (n.textContent || "").trim().slice(0, 40); } catch (e) {}
      return { tag: n.tagName, id: (n.id || "").slice(0, 48), cls: PV.classStr(n).slice(0, 120), text: txt, w: Math.round(r.width), h: Math.round(r.height), kids: n.childElementCount, shadow: !!n.shadowRoot, iframeHost: host(n), attrs: attrs };
    }
    var chain = [], n = el, d = 0;
    while (n && n !== document.body && n !== document.documentElement && d < 24) { chain.push(desc(n)); n = PV.parentAcross(n); d++; }
    var label = null, p = el, k = 0;
    while (p && k < 8) {
      var hit = (p.querySelectorAll ? [].slice.call(p.querySelectorAll("*")) : []).find(function (x) {
        var tx = PV.ownText(x);
        return tx.length < 28 && /^(ad|advertisement|sponsored|ad\s*\d+\s*of\s*\d+|paid partner content|promoted stories|sponsored stories)$/i.test(tx);
      });
      if (hit) { label = (hit.textContent || "").trim().slice(0, 28); break; }
      p = PV.parentAcross(p); k++;
    }
    var veil = null;
    if (inVeil(el)) {
      PV.veils.forEach(function (cover, target) {
        if (veil) return;
        var m = el; while (m && m !== cover) m = PV.parentAcross(m);
        if (m === cover) veil = { rule: PV.whyFor(target) || "?", mode: cover.__mode || "video", covers: desc(target) };
      });
      var vv = PV.vidVeil();
      if (!veil && vv) veil = { rule: "video-ad-break", mode: "video", covers: desc(vv.box || vv.video) };
    }
    // The enclosing CARD's interior, label-grade only (the chain above is
    // ancestors; a "Sponsored" tag, a data-a-target, or an ad-CDN media host
    // lives BELOW the target's card - Twitch front page, 2026-08-28). Own
    // text only when short and label-like (<= 20 chars, <= 3 words); URLs
    // reduced to their hostname. Never titles, never body copy.
    var card = null;
    try {
      var th = Math.max(1, el.getBoundingClientRect().height), c = PV.parentAcross(el), lvl = 0;
      // Never for our own veil (its card would be <html>); never past <body>.
      if (inVeil(el)) c = null;
      while (c && c !== document.body && c !== document.documentElement && lvl < 8) {
        var ch = c.getBoundingClientRect().height;
        if (ch > th * 4 || ch > 900) break;
        card = c; c = PV.parentAcross(c); lvl++;
      }
      if (!card && !inVeil(el)) { card = PV.parentAcross(el); lvl = 1; }   // the height cap tripped at once: still show the parent
      // A pager of screens (2026-11-22, three reports from Facebook's Reels pages: the card was the whole screen and its forty
      // lines were the tab bar, so nothing of the reel was sent). The card is then the one screen in view.
      var shown = card ? PV.reportPagerItem(card.contains(el) ? card : el) || PV.reportPagerItem(el) : null;
      if (shown) { card = shown; lvl = -1; }
      if (card) {
        var lines = [], all = card.querySelectorAll("*");
        for (var q = 0; q < all.length && lines.length < 40; q++) {
          var x = all[q], bits = [];
          if (/^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/.test(x.tagName)) continue;
          try { for (var ai = 0; ai < x.attributes.length; ai++) { var at = x.attributes[ai]; if (/^(data-|aria-)/.test(at.name) && !/^(data-prism)/.test(at.name)) bits.push(at.name + "=" + ("" + at.value).slice(0, 40)); } } catch (e6) {}
          var hsrc = ""; try { var u = x.getAttribute("src") || x.getAttribute("href") || x.getAttribute("poster") || ""; if (/^https?:/i.test(u)) hsrc = new URL(u).host; else if (x.currentSrc) hsrc = new URL(x.currentSrc).host; } catch (e7) {}
          if (hsrc) bits.push("host=" + hsrc);
          var ot = PV.ownText(x); if (ot && ot.length <= 20 && ot.split(/\s+/).length <= 3) bits.push("\"" + ot + "\"");
          if (bits.length) lines.push(x.tagName + " " + PV.classStr(x).slice(0, 40) + " " + bits.join(" "));
        }
        out_card = { tag: card.tagName, cls: PV.classStr(card).slice(0, 80), levelsUp: lvl, lines: lines };
      }
    } catch (e8) { out_card = { err: "" + e8 }; }
    var out = { site: location.hostname, url: location.href.slice(0, 120), version: PV.VERSION || "", coveredByPrism: inVeil(el), veil: veil, nearbyAdLabel: label, target: desc(el), chain: chain, card: out_card };
    // Everything UNDER the click, top to bottom (the same label-grade shape):
    // a player's full-size click-cover is what the pick lands on, and the ad
    // it hides is a sibling beneath (SOOP, 2026-08-29). PRISM's own layers skipped.
    try {
      if (pt) {
        var st = document.elementsFromPoint(pt.x, pt.y), stack = [];
        for (var si = 0; si < st.length && stack.length < 10; si++) {
          var sn = st[si]; if (sn === document.documentElement || sn === document.body) continue;
          if (sn.hasAttribute(PV.A("veil")) || sn.hasAttribute(PV.A("ui")) || (sn.closest && sn.closest("[" + PV.A("veil") + "],[" + PV.A("ui") + "]"))) continue;
          var sd = desc(sn); try { var ss = sn.currentSrc || sn.src || sn.getAttribute("src") || ""; if (ss) sd.srcHost = /^data:/.test(ss) ? "data:" : new URL(ss, location.href).host; } catch (e9) {}
          stack.push(sd);
        }
        out.stack = stack;
      }
    } catch (e10) {}
    // Facebook: what the post's top band actually says, glyph-exact, so a
    // missed label is measurable (non-ASCII shown as \u escapes).
    try {
      var post = el.closest && el.closest("[aria-posinset]");
      if (post && /(^|\.)facebook\.com$/i.test(location.hostname)) {
        var top = post.getBoundingClientRect().top, band = [], seen = 0;
        var cand = post.querySelectorAll("span,div,a,b,h2,h3,h4");
        var esc = function (x) { return x.replace(/[^\x20-\x7E]/g, function (ch) { return "\\u" + ("000" + ch.charCodeAt(0).toString(16)).slice(-4); }); };
        for (var i = 0; i < cand.length && band.length < 40 && seen < 1500; i++, seen++) {
          var c = cand[i]; if (c.childElementCount > 2) continue;
          var tx = (c.textContent || "").trim(); if (!tx || tx.length > 24) continue;
          var r = c.getBoundingClientRect(); if (r.height <= 0 || r.top - top > 160 || r.top - top < -50) continue;   // skip offscreen a11y text
          band.push({ tag: c.tagName, text: esc(tx).slice(0, 48), dy: Math.round(r.top - top), kids: c.childElementCount, al: (c.getAttribute("aria-label") || "").slice(0, 20) });
        }
        // raw text of the header row (name heading's ancestor just below the body)
        var hdr = post.querySelector("h2,h3,h4"), row = hdr, rowText = "";
        while (hdr && row.parentElement && row.parentElement !== post && row.parentElement.getBoundingClientRect().height <= 120) row = row.parentElement;
        if (row) rowText = esc((row.innerText || "").replace(/\n+/g, " | ")).slice(0, 300);
        // header links: text after invisible chars, size, pseudo content, svg
        var hlinks = [];
        post.querySelectorAll("a").forEach(function (a2) {
          var r3 = a2.getBoundingClientRect(); if (hlinks.length >= 10 || r3.height <= 0 || r3.top - top > 160 || r3.top - top < -50) return;
          var pa = "", pb = ""; try { pa = getComputedStyle(a2, "::after").content; pb = getComputedStyle(a2, "::before").content; } catch (e) {}
          hlinks.push({ text: esc((a2.textContent || "").slice(0, 30)), w: Math.round(r3.width), h: Math.round(r3.height), dy: Math.round(r3.top - top), href: (a2.getAttribute("href") || "").slice(0, 60), after: pa, before: pb, svg: a2.querySelectorAll("svg,use").length, aria: (a2.getAttribute("aria-label") || "").slice(0, 20) });
        });
        var labels = [];
        post.querySelectorAll("[aria-label]").forEach(function (x) { var r2 = x.getBoundingClientRect(); if (labels.length < 12 && r2.top - top < 200 && r2.top - top > -50) labels.push(esc(x.getAttribute("aria-label")).slice(0, 30)); });
        var pr = post.getBoundingClientRect();
        out.fb = { posinset: post.getAttribute("aria-posinset"), postH: Math.round(pr.height), postW: Math.round(pr.width), viewH: innerHeight, viewW: innerWidth,
                   headings: post.querySelectorAll("h2,h3,h4").length, names: post.querySelectorAll('[data-ad-rendering-role="profile_name"]').length,
                   labelFound: !!(PV.fbLabelElement && PV.fbLabelElement(post)), headerRow: rowText, headerLinks: hlinks, ariaLabels: labels, band: band };
        // How this post differs from its neighbours (2026-11-16: a post from a page the person does not follow, with no Follow button
        // and no label, was reported and the report could not say what set it apart). Shapes only: which of Facebook's own role
        // marks the post carries, the kind of address each header link has (never the address), the short words on its buttons,
        // and the same counts for the two posts before it, to compare.
        try {
          var hrefKind = function (h) { h = String(h || ""); try { h = new URL(h, location.href).pathname; } catch (eU) {} return /^\/groups\//.test(h) ? "group" : /^\/profile\.php/.test(h) ? "profile" : /^\/people\//.test(h) ? "people" : /^\/(reel|watch|videos?)\b/.test(h) ? "video" : /^\/(ads|business)\b/.test(h) ? "ads" : /^\/l\.php/.test(h) ? "out" : /^\/[^\/]+\/posts\//.test(h) ? "page-post" : /^\/[^\/]+\/?$/.test(h) ? "name" : "other"; };
          // Facebook's own words only: any other short text on a button or link could be a person's name, and it is sent as "other".
          var FB_WORDS = /^(Follow|Following|Join|Joined|Like|Comment|Share|Send|Interested|Not interested|Sponsored|Suggested for you|See more|See less|Learn more|Shop now|Sign up|Book now|Subscribe|Message|Save|Hide|Reels)$/;
          var shape = function (po) {
            var t0 = po.getBoundingClientRect().top, roles = {}, kinds = [], btn = [];
            po.querySelectorAll("[data-ad-rendering-role]").forEach(function (x) { var v = x.getAttribute("data-ad-rendering-role"); roles[v] = (roles[v] || 0) + 1; });
            po.querySelectorAll("a").forEach(function (a3) { var r4 = a3.getBoundingClientRect(); if (kinds.length < 8 && r4.height > 0 && r4.top - t0 < 160 && r4.top - t0 > -50) kinds.push(hrefKind(a3.getAttribute("href")) + ":" + Math.round(r4.width) + "x" + Math.round(r4.height)); });
            po.querySelectorAll('[role="button"],a[role="link"]').forEach(function (x) { if (btn.length >= 14 || x.childElementCount > 6) return; var w = (PV.ownText ? PV.ownText(x) : "") || (x.innerText || "").trim(); if (w && w.length <= 18 && w.split(/\s+/).length <= 3 && !/\d/.test(w)) btn.push(FB_WORDS.test(w) ? esc(w) : "other"); });
            var ids = []; ["aria-labelledby", "aria-describedby"].forEach(function (n2) { var art = po.querySelector("[" + n2 + "]"); ids.push(n2 + ":" + (art ? (art.getAttribute(n2) || "").split(/\s+/).length : 0)); });
            return { roles: roles, links: kinds, buttons: btn, ids: ids, h: Math.round(po.getBoundingClientRect().height), media: po.querySelectorAll("img").length + "i/" + po.querySelectorAll("video").length + "v" };
          };
          out.fb.shape = shape(post);
          var near = [], all2 = document.querySelectorAll("[aria-posinset]");
          for (var ni = 0; ni < all2.length; ni++) if (all2[ni] === post) { for (var nj = ni - 1; nj >= 0 && near.length < 2; nj--) near.push(shape(all2[nj])); break; }
          out.fb.near = near;
        } catch (eS) { out.fb.shapeErr = ("" + eS).slice(0, 80); }
      }
    } catch (e) { out.fbErr = "" + e; }
    // Instagram: how the post around the reported element is built (B-633, 2026-11-28: a report of a bare ad carried the host of
    // the post's button link and nothing of its header, so how Instagram marks the post there could not be read). The first two
    // parts of the path of each link to facebook.com (never the query), and the header's short texts as their length, tag and
    // whether they are links, with the text itself only where it is one of Instagram's own words. No names.
    try {
      if (/(^|\.)instagram\.com$/i.test(location.hostname)) {
        var ip = el.closest ? el.closest("article") : null;
        if (ip) {
          var IG_WORDS = /^(ad|sponsored|paid partnership|follow|following|suggested for you|ai info|made with ai|learn more|sign up|shop now|install now|see more|more)$/i;
          var it = ip.getBoundingClientRect().top, links = [], head = [];
          ip.querySelectorAll("a[href]").forEach(function (a) {
            if (links.length >= 6) return;
            var u = null; try { u = new URL(a.href, location.href); } catch (eU) {}
            if (u && /(^|\.)facebook\.com$/i.test(u.hostname)) links.push(u.hostname + "/" + u.pathname.split("/").filter(Boolean).slice(0, 2).join("/"));
          });
          var iw = document.createTreeWalker(ip, NodeFilter.SHOW_TEXT), tn, n = 0;
          while ((tn = iw.nextNode()) && n++ < 400 && head.length < 14) {
            var tx = (tn.nodeValue || "").trim(), pe = tn.parentElement; if (!tx || !pe) continue;
            var tr = pe.getBoundingClientRect(); if (tr.height <= 0 || tr.top - it > 90) continue;
            head.push(tx.length + " " + pe.tagName + (pe.closest("a") ? " link" : "") + " y" + Math.round(tr.top - it) + (IG_WORDS.test(tx) ? " " + tx : ""));
          }
          var ir = ip.getBoundingClientRect();
          out.ig = { postW: Math.round(ir.width), postH: Math.round(ir.height), viewW: innerWidth, links: links, head: head,
                     labels: [].slice.call(ip.querySelectorAll("[aria-label]"), 0, 40).map(function (x) { var v = x.getAttribute("aria-label") || ""; return IG_WORDS.test(v) ? v : ""; }).filter(Boolean).slice(0, 6) };
        }
      }
    } catch (eIg) {}
    // Engine diagnostics (any site): did detection see this element, and why not.
    try {
      var d = { ua: /Firefox\/(\d+)/.test(navigator.userAgent) ? "firefox" : "chromium", errors: PV.__errs || document.documentElement.getAttribute(PV.A("errors")) || "",
                veils: PV.veils ? PV.veils.size : -1, roots: PV.collectRoots ? PV.collectRoots().length : -1,
                isVisible: !!(PV.isVisible && PV.isVisible(el)), inViewport: (function () { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })(),
                slotMatch: null, inTargets: null, targetsTotal: null };
      if (PV.SLOT_SELECTORS) for (var si = 0; si < PV.SLOT_SELECTORS.length; si++) { try { if (el.matches(PV.SLOT_SELECTORS[si])) { d.slotMatch = PV.SLOT_SELECTORS[si]; break; } } catch (e2) { d.slotMatch = "ERR " + PV.SLOT_SELECTORS[si] + ": " + e2.message; break; } }
      try { document.querySelectorAll(PV.SLOT_SELECTORS.join(",")); d.slotQueryOk = true; } catch (e3) { d.slotQueryOk = "ERR " + e3.message; }
      if (PV.collectTargets) { var ct = PV.collectTargets(); d.targetsTotal = ct.targets.size; d.inTargets = ct.targets.has(el); var anc = el, up = 0; while (anc && up < 24 && !ct.targets.has(anc)) { anc = PV.parentAcross(anc); up++; } d.ancestorTargetLevels = (anc && ct.targets.has(anc)) ? up : null; if (anc && ct.targets.has(anc)) d.ancestorWhy = ct.why.get(anc); }
      // cover-side: the veil for this element (or its nearest covered ancestor)
      try {
        var ct2 = null, a2 = el, up2 = 0;
        while (a2 && up2 < 24) { if (PV.veils && PV.veils.has(a2)) { ct2 = PV.veils.get(a2); break; } a2 = PV.parentAcross(a2); up2++; }
        if (ct2) {
          var cr = ct2.getBoundingClientRect(), ccs = getComputedStyle(ct2);
          d.cover = { levelsUp: up2, mode: ct2.__mode, fixed: !!ct2.__fixed, connected: ct2.isConnected, rect: { x: Math.round(cr.left), y: Math.round(cr.top), w: Math.round(cr.width), h: Math.round(cr.height) },
                      display: ccs.display, opacity: ccs.opacity, clipPath: ct2.style.clipPath || ccs.clipPath, z: ccs.zIndex, position: ccs.position, parent: ct2.parentElement && ct2.parentElement.tagName,
                      bg: (ccs.backgroundImage || "").slice(0, 40), atPoint: (function () { var m = document.elementFromPoint(cr.left + cr.width / 2, cr.top + Math.min(cr.height / 2, innerHeight / 2)); return m ? (m.tagName + (m.hasAttribute(PV.A("veil")) ? "#veil" : "")) : null; })() };
          d.cover.look = ct2.__lookDiag || null;   // the last small view of this cover: what it scaled and where (covers.js)
        } else d.cover = null;
        // Every PRISM cover that lies over the reported element, whoever's it is (B-630, 2026-11-28, a report of a cover stuck on
        // Reuters' player after Safari had been in the background: the report said no video cover was up and no display cover
        // was on that element, so which cover it was could not be read). For each: its rule, its place and look, whether this
        // copy of PRISM knows it (its video cover, one of its display covers, or neither: a cover left behind), and what it
        // covers, with a video's own state. Tags, classes and numbers only.
        try {
          var er = el.getBoundingClientRect(), over = [], vvc = null;
          try { var vvn = PV.vidVeil && PV.vidVeil(); vvc = vvn ? vvn.cover : null; } catch (eVv) {}
          var mine = []; try { PV.veils.forEach(function (cv) { mine.push(cv); }); } catch (eMi) {}
          var all = document.querySelectorAll("[" + PV.A("veil") + "]");
          for (var oi = 0; oi < all.length && over.length < 6; oi++) {
            var oc = all[oi], or = oc.getBoundingClientRect();
            if (or.width < 100 || or.height < 50 || oc.parentElement && oc.parentElement.closest && oc.parentElement.closest("[" + PV.A("veil") + "]")) continue;
            var ix = Math.min(er.right, or.right) - Math.max(er.left, or.left), iy = Math.min(er.bottom, or.bottom) - Math.max(er.top, or.top);
            if (!(ix > 0 && iy > 0 && ix * iy >= er.width * er.height * 0.3)) continue;
            var os = getComputedStyle(oc), ot = oc.__target || null, o = { why: (PV.coverWhyOf ? PV.coverWhyOf(oc) : String(oc.getAttribute(PV.A("why")) || "")).slice(0, 60), mode: oc.__mode || "",
              rect: Math.round(or.left) + "," + Math.round(or.top) + " " + Math.round(or.width) + "x" + Math.round(or.height), opacity: os.opacity, z: os.zIndex, position: os.position,
              known: oc === vvc ? "video cover" : mine.indexOf(oc) >= 0 ? "display cover" : "none", own: oc.getAttribute(PV.A("own")) || "" };
            if (ot && ot.getBoundingClientRect) {
              var tr = ot.getBoundingClientRect(), ts = getComputedStyle(ot);
              o.on = ot.tagName + "." + String(ot.className && ot.className.baseVal !== undefined ? ot.className.baseVal : ot.className || "").slice(0, 50) + " " + Math.round(tr.width) + "x" + Math.round(tr.height) +
                " o" + ts.opacity + " " + ts.visibility + " " + ts.display + " z" + ts.zIndex + (ot.isConnected ? "" : " gone");
              var tv = ot.tagName === "VIDEO" ? ot : (ot.querySelector ? ot.querySelector("video") : null);
              if (tv) o.video = (tv.paused ? "paused" : "playing") + (tv.ended ? " ended" : "") + " t" + Math.round(tv.currentTime || 0) + "/" + Math.round(tv.duration || 0) + " ready" + tv.readyState + (tv.muted ? " muted" : "");
            }
            over.push(o);
          }
          if (over.length) d.coversOver = over;
        } catch (eOv) {}
        try { if (PV.__lastLook) d.lastLook = PV.__lastLook; } catch (eLk) {}   // the page's last small view (covers.js)
        try { if (PV.coverLog) d.coverLog = PV.coverLog(); } catch (eCL) {}
        try { if (PV.perfDiag) d.perf = PV.perfDiag(); } catch (ePf) {}
        try { if (PV.inpageDiag) { var pops = PV.inpageDiag(); if (pops.length) d.pops = pops; } } catch (ePD) {}
        try { if (PV.scrollDiag) d.scroll = PV.scrollDiag(); } catch (eSD) {}
        try { var wn = PV.popupVisitDiag && PV.popupVisitDiag(); if (wn && wn.length) d.wins = wn; } catch (eWN) {}   // the windows stopped here: site, count, why
        try { var tp = PV.tapDiag && PV.tapDiag(); if (tp && tp.length) d.taps = tp; } catch (eTP) {}   // the presses at a video ad's Skip opening (B-643)
        try { if (PV.whyNot && !d.inTargets) { d.whyNot = PV.whyNot(el); var er = JSON.parse(d.errors || "[]"); var kept = []; er.forEach(function (x) { var m = /^cover (?:grew|dropped [(]grew[)]) [0-9]+x[0-9]+(?: mode=[a-z]+)?(?: why=[a-z-]+)?/.exec(String(x)); if (m) kept.push(m[0]); }); if (kept.length) d.errs = kept.slice(-4); } } catch (eWN) {}   // why a bare ad is no target (B-642); of the error list (an attribute the page could write) only a dropped cover's size, mode and rule name are sent, never an id, a class or an address
        try { var bd = PV.bannerDiag && PV.bannerDiag(); if (bd) d.banner = bd; } catch (eBD) {}   // the app banner's tag (B-640)   // what bears on the page's scroll (B-636)
        d.topBar = PV.topBar ? { top: PV.topBar.top, from: PV.topBar.from || 0, el: PV.topBar.el && (PV.topBar.el.tagName + "." + PV.classStr(PV.topBar.el).slice(0, 40)), containsTarget: !!(PV.topBar.el && PV.deepContains(PV.topBar.el, el)) } : null;
        try { if (PV.barsDiag) d.bars = PV.barsDiag(); } catch (eBR) {}   // the strips and what is drawn at the top (B-716)
        if (PV.bottomBar && PV.bottomBar.el) d.bottomBar = { top: Math.round(PV.bottomBar.top), el: PV.bottomBar.el.tagName + "#" + String(PV.bottomBar.el.id || "").slice(0, 30) + "." + PV.classStr(PV.bottomBar.el).slice(0, 40) };   // what cuts a cover at the foot (B-697)
      } catch (e5) { d.coverErr = "" + e5; }
      // iframes on the page (host + path only) and which of them said hello
      try {
        d.iframes = Array.prototype.slice.call(document.querySelectorAll("iframe")).filter(function (f) { return f.getBoundingClientRect().width > 200; }).slice(0, 8).map(function (f) { var u = null; try { u = new URL(f.src); } catch (e) {} return (u ? u.host + u.pathname.slice(0, 40) : "(no src)") + " " + Math.round(f.getBoundingClientRect().width) + "x" + Math.round(f.getBoundingClientRect().height); });
        d.frameHello = (PV.frameHello || []).slice(0, 8);
      } catch (eI) {}
      // A picked frame with no address of its own (its document written by a script): the domains of what it holds, read where the
      // browser lets the page read it, so a report names the ad's source (2026-11-22: three Fox News reports from an iPhone showed
      // only "(no src)"). Domains only, as the card's lines carry them; never text.
      try {
        var pf = el.tagName === "IFRAME" ? el : null, ps = pf ? (pf.getAttribute("src") || "").trim() : "x";
        if (pf && (!ps || /^about:blank/i.test(ps))) {
          var fd = null; try { fd = pf.contentDocument; } catch (eD) {}
          if (!fd || !fd.body) d.frameHosts = ["(not readable)"];
          else {
            var hs = [], seenH = {};
            Array.prototype.slice.call(fd.querySelectorAll("iframe[src], img[src], video, a[href], script[src]"), 0, 300).forEach(function (n) {
              var u = n.tagName === "A" ? n.getAttribute("href") : (n.currentSrc || n.getAttribute("src") || "");
              var h = ""; try { h = new URL(u, fd.baseURI || location.href).hostname; } catch (eU) {}
              var key = n.tagName.toLowerCase() + " " + h;
              if (h && !seenH[key] && hs.length < 16) { seenH[key] = 1; hs.push(key); }
            });
            d.frameHosts = hs.length ? hs : ["(none)"];
          }
        }
      } catch (eH) {}
      try { d.family = PV.playerFamily ? PV.playerFamily() : null; } catch (eF) {}
      try { d.adStack = PV.adStackHere ? PV.adStackHere() : null; } catch (eS) {}
      try { d.prefs = PV.uiPrefs ? { srcMarks: !!PV.uiPrefs.srcMarks, aiVeil: !!PV.prefHere("aiVeil"), promotedVeil: !!PV.prefHere("promotedVeil"), veilPaused: PV.uiPrefs.veilPaused !== false, hud: PV.uiPrefs.hud || "interactive", pauseAfter: !!(PV.pauseAfterPref && PV.pauseAfterPref()) } : null; } catch (e9) {}
      // The video veil's state at the pick (a Paramount+ show sat "Paused"
      // under the veil with nothing in the report saying why, 2026-09-12).
      try {
        var vv = PV.vidVeil ? PV.vidVeil() : null;
        d.vidVeil = vv ? { mode: vv.mode, ageMs: vv.artAt ? Date.now() - vv.artAt : null, pauseAfter: !!vv.pauseAfter, byPrism: !!vv.byPrism, videoPaused: !!(vv.video && vv.video.paused), videoT: vv.video ? Math.round(vv.video.currentTime || 0) : null } : null;
      } catch (e10) {}
      // The players in view (B-686, 2026-12-24: two ads played bare in CNN's live player on an iPhone, and the report could not say
      // what the player or its stream knew of them). For at most three: size, clock, how the stream comes, and its tracks with what
      // the last cues of a metadata track say (cueSays: allowed words only). Read as the page left them; no track is switched on.
      try { d.players = playersDiag(); } catch (eVd) {}
      out.diag = d;
    } catch (e4) { out.diagErr = "" + e4; }
    return out;
  }

  // What a stream's cue says, by a list of allowed words and never the cue's own text (2026-12-24, a review of the first cut, which
  // took out what looked like an id and let a name or an address in plain letters through). What leaves: the name of the field when
  // it has the form of a format's own field name, the words of this list found in the cue (as they stand here), and its length.
  var CUE_MARKS = ["adbreakstart", "adbreakend", "adbreak", "adstart", "adend", "adpod", "adslot", "advertisement", "scte35-out", "scte35-in", "scte35-cmd", "scte35", "splice", "cue-out", "cue-in",
    "breakstart", "breakend", "breakevent", "breakid", "sparx", "interstitial", "asset-list", "preroll", "midroll", "postroll", "impression", "firstquartile", "midpoint", "thirdquartile", "complete", "commercial", "promo", "program", "slate"];
  var CUE_TYPES = /^(com\.apple\.quicktime\.(HLS|udta|mdta)|com\.apple\.itunes|org\.mp4ra|org\.id3)$/;
  function cueSays(q) {
    var v = q && q.value, key = "", body = "";
    try { key = String((v && v.key) || ""); } catch (e) {}
    try { var b = v !== undefined && v !== null ? (v.data !== undefined ? v.data : v) : q.text; body = typeof b === "string" ? b : b && b.byteLength !== undefined ? "" : JSON.stringify(b) || ""; } catch (e) {}
    var all = (key + " " + body).toLowerCase(), hit = [];
    CUE_MARKS.forEach(function (w) { if (all.indexOf(w) >= 0 && !hit.some(function (h) { return h.indexOf(w) >= 0; })) hit.push(w); });
    return { type: CUE_TYPES.test(q.type || "") ? q.type : q.type ? "other" : "", key: /^(X-[A-Z-]{1,30}|[A-Z][A-Z0-9]{3})$/.test(key) ? key : key ? "other" : "",
      at: Math.round(q.startTime), to: isFinite(q.endTime) ? Math.round(q.endTime) : "open", says: hit.slice(0, 6), len: body.length };
  }
  function playersDiag() {
    var seen = Array.prototype.slice.call(document.querySelectorAll("video")).filter(function (v) {
      var r = v.getBoundingClientRect(); return r.width >= 120 && r.height >= 60 && r.bottom > 0 && r.top < innerHeight;
    }).slice(0, 3);
    return seen.map(function (v) {
      var r = v.getBoundingClientRect(), src = v.currentSrc || v.src || "", o = { w: Math.round(r.width), h: Math.round(r.height), t: Math.round(v.currentTime || 0), dur: isFinite(v.duration) ? Math.round(v.duration) : String(v.duration), paused: v.paused, muted: v.muted, size: v.videoWidth + "x" + v.videoHeight };
      o.src = v.srcObject ? "object" : !src ? "none" : /^(blob|data|mediastream):/.test(src) ? src.split(":")[0] : /\.m3u8/i.test(src) ? "hls" : "file";
      try { var sd = v.getStartDate && v.getStartDate(); o.dated = !!(sd && !isNaN(sd.getTime())); } catch (e) {}
      o.tracks = Array.prototype.slice.call(v.textTracks || []).slice(0, 6).map(function (tk) {
        var c = tk.cues, k = { kind: tk.kind, mode: tk.mode, n: c ? c.length : null };
        if (tk.kind === "metadata" && c && c.length) k.last = Array.prototype.slice.call(c, -4).map(cueSays);
        return k;
      });
      return o;
    });
  }
  PV.playersDiag = playersDiag;   // tests

  var pick = null;
  // One toast at a time: a new one replaces the old, cancelling a pick clears
  // the prompt at once (it lingered after Cancel, 2026-08-29), and a click on
  // a toast dismisses it.
  var curToast = null;
  function clearToast() { if (curToast) { try { curToast.remove(); } catch (e) {} curToast = null; } }
  function toast(msg, color) {
    clearToast();
    var t = document.createElement("div"); curToast = t;
    t.setAttribute(PV.A("ui"), "1");
    t.textContent = msg;
    t.addEventListener("click", function (e) { e.stopPropagation(); if (curToast === t) curToast = null; t.remove(); }, true);
    t.style.cssText = "position:fixed;left:12px;bottom:46px;z-index:2147483647;background:#12131aee;color:" +
      (color || "#F0A83C") + ";font:600 12px/1.45 system-ui,sans-serif;padding:8px 12px;border-radius:8px;" +
      "border:1px solid #ffffff22;max-width:62vw;pointer-events:auto;cursor:pointer;box-shadow:0 4px 18px #0009";
    document.documentElement.appendChild(t);
    setTimeout(function () { try { t.remove(); } catch (e) {} if (curToast === t) curToast = null; }, 4600);
  }
  // A cover on the page's top layer sits at the highest z-index there is, above the catcher, so a click on it never reached the pick
  // (2026-11-04, Reddit: a veil near the top of the screen could not be reported). While picking, covers take no clicks; the click falls
  // through the catcher to the ad itself, which is what the report wants (the stack skips PRISM's own layers anyway).
  var pickStyle = null;
  function coversClickThrough(on) {
    if (on) {
      if (pickStyle) return;
      pickStyle = document.createElement("style"); pickStyle.setAttribute(PV.A("ui"), "1");
      pickStyle.textContent = "[" + PV.A("why") + "],[" + PV.A("why") + "] *{pointer-events:none!important}";
      (document.head || document.documentElement).appendChild(pickStyle);
    } else if (pickStyle) { try { pickStyle.remove(); } catch (e) {} pickStyle = null; }
  }
  function exitPick() {
    clearToast();
    coversClickThrough(false);
    if (pick) { try { if (PV.releaseOnTop) PV.releaseOnTop(pick); } catch (e0) {} try { if (pick.hidePopover && pick.matches(":popover-open")) pick.hidePopover(); } catch (e2) {} try { pick.remove(); } catch (e) {} pick = null; }
    if (PV.onReportPick) { try { PV.onReportPick(false); } catch (e1) {} }
  }
  function doReport(el, pt) {
    var report;
    try { report = prismReport(el, pt); } catch (x) { report = { error: "" + x }; }
    // Ask every iframe under the click what IT has at that point (the IMA
    // bridge frame answers into its trace ring, which the send attaches).
    // The person's confirm click comes well after the answer.
    try {
      if (pt) document.querySelectorAll("iframe").forEach(function (fr) {
        var fb = fr.getBoundingClientRect();
        if (pt.x < fb.left || pt.x > fb.right || pt.y < fb.top || pt.y > fb.bottom) return;
        try { fr.contentWindow.postMessage({ __prismProbe: 1, x: pt.x - fb.left, y: pt.y - fb.top }, "*"); } catch (e) {}
      });
    } catch (eP) {}
    var json = JSON.stringify(report, null, 2);
    console.log("%cPRISM AD REPORT:", "color:#F0A83C;font-weight:bold;font-size:13px");
    console.log(json);
    var lbl = (report && report.nearbyAdLabel) ? (" “" + report.nearbyAdLabel + "”") : "";
    offerSend(report, json, (covered(report) ? "✓ Cover captured" : "✓ Ad captured") + lbl);
  }
  // Sending is a per-report choice (spec section 19/22: nothing leaves the
  // machine unasked). What is sent matches what the panel says, and nothing more
  // (2026-09-26). Copy to clipboard still gives the whole local report:
  // it never leaves the machine unless the person pastes it somewhere.
  // What the report is about (2026-11-12, asked for categories that also take a fault of PRISM's own, such as a missing small view):
  // an ad PRISM missed, by its kind, or a problem with a cover PRISM made. The values are the server's list (prism-veil-reports).
  // 2026-12-09: a choice for each of the Feeds switches made since (AI-made, Suggested, Paid promotions, App banners), for a cover
  // over part of an ad and for a page that stopped working; the small view is named the peek, as the store pictures name it.
  var AD_KINDS = [
    ["An ad PRISM missed", [["video", "Video ad"], ["display", "Banner or display ad"], ["sponsored", "Sponsored post or result"], ["popup", "Pop-up"], ["sound", "Sound ad"],
      ["ai-post", "AI-made post"], ["suggested", "Suggested post"], ["paid-promotion", "Paid promotion in a video"], ["app-banner", "App banner"]]],
    ["A problem with a cover", [["not-an-ad", "This is not an ad"], ["partial-cover", "The cover hides only part of the ad"], ["cover-stayed", "The cover stayed after the ad"],
      ["small-view", "The peek at the ad is missing or wrong"], ["page-broke", "The page stopped working"],
      ["sound-wrong", "The sound is wrong"], ["player", "The video stopped or did not come back"]]],
    ["", [["other", "Something else"]]]
  ];
  PV.reportKinds = AD_KINDS;   // tests
  // a pick goes through a cover to the ad under it (coversClickThrough), so the cover is known by the element's diagnostics
  function covered(r) { return !!(r && (r.coveredByPrism || (r.diag && r.diag.cover))); }
  function guessKind(r) {
    try {
      if (covered(r)) return "other";   // a cover is reported for many reasons: the person says which
      if ((r.veil && r.veil.mode === "video") || (r.diag && r.diag.vidVeil) || (r.target && r.target.tag === "VIDEO")) return "video";
      if (/sponsor|promot|paid/i.test(r.nearbyAdLabel || "")) return "sponsored";
    } catch (e) {}
    return "display";
  }
  // The element's own diagnostics that say nothing about the page beyond the ad itself.
  // lastLook and coversOver were built and never sent (found 2026-11-28: the list below is what leaves, and neither was on it, so
  // no report could carry the small view's facts asked for under B-617). Both are tags, classes, sizes and states only.
  var DIAG_KEEP = ["isVisible", "inViewport", "slotMatch", "slotQueryOk", "targetsTotal", "inTargets", "ancestorTargetLevels", "ancestorWhy", "cover", "topBar", "bottomBar", "bars", "family", "vidVeil", "frameHosts", "coverLog", "pops", "wins", "perf", "lastLook", "coversOver", "scroll", "banner", "whyNot", "errs", "taps", "players"];
  function sendable(report, opt, version) {
    var d = (report && report.diag) || {}, diag = {};
    DIAG_KEEP.forEach(function (k) { if (d[k] !== undefined) diag[k] = d[k]; });
    var p = {
      site: report.site, kind: opt.kind, veil: version,
      rule: (report.veil && report.veil.rule) ? (report.veil.rule + " [" + (report.veil.mode || "?") + "]") : undefined,
      coveredByPrism: !!report.coveredByPrism, nearbyAdLabel: report.nearbyAdLabel,
      target: report.target, chain: report.chain, card: report.card, stack: report.stack, diag: diag,
    };
    // Facebook: the shapes of the post and the two before it (report 2026-11-16: the block was built and never sent, so a missed
    // post could not be compared). Counts, link kinds and Facebook's own button words only; the header's text stays on the PC.
    if (report.fb && (report.fb.shape || report.fb.shapeErr)) p.fb = { shape: report.fb.shape, near: report.fb.near, shapeErr: report.fb.shapeErr, posinset: report.fb.posinset, postH: report.fb.postH };
    if (report.fbErr) p.fbErr = String(report.fbErr).slice(0, 120);
    // Instagram: the post's build (link paths to facebook.com, the header's shape; no names). It rides in the diagnostics: the
    // inbox keeps only the fields it knows, and the first report with a block of its own came in without it (2026-11-28).
    if (report.ig) diag.ig = report.ig;
    if (opt.note) p.note = opt.note.slice(0, 280);
    // which of the page's frames PRISM runs in (B-595, 2026-11-26: a report of a video ad in a YouTube frame on a search page could
    // not say whether PRISM was in that frame at all). The frames' origins only; their addresses stay with the ticked box.
    try { diag.framesWithPrism = (d.frameHello || []).map(function (x) { return String(x).split(" ")[0].replace(/^https?:\/\//, ""); }).slice(0, 8); diag.framesOnPage = document.querySelectorAll("iframe").length; } catch (eFH) {}
    // The inbox drops diagnostics of more than 8000 characters whole. The parts that can be long go first, the newest facts last.
    try { ["perf", "lastLook", "pops", "coverLog", "coversOver", "ig"].forEach(function (k) { if (JSON.stringify(diag).length > 7600) delete diag[k]; }); } catch (eSz) {}
    if (opt.full) {
      p.url = location.href.slice(0, 200);
      if (d.iframes) diag.iframes = d.iframes;   // the embedded players' addresses (host + path)
    }
    return p;
  }
  PV.reportSendable = sendable;   // tests
  function whatSent(site, full) {
    return "Sends the site (" + (site || "this site") + "), the ad's element details (its tags, classes and sizes, and the short labels and domains inside it), what you chose above, your note if you write one, the sites of the windows PRISM stopped on this page, the state of the video players in view (size, time, kind of stream, and ad words from a fixed list found in the stream's own marks), and PRISM's version" +
      (/(^|\.)facebook\.com$/i.test(site || "") ? ", how the post and the two before it are built (counts and Facebook's own button words, no names)" : "") +
      (/(^|\.)instagram\.com$/i.test(site || "") ? ", how the post is built (the first parts of its links to facebook.com, and Instagram's own words in its header, no names)" : "") +
      (full ? ", plus the full page address and the addresses of the video players embedded in the page" : "") + ". No page text, no account, no cookies.";
  }
  PV.__offerSend = offerSend;   // tests
  // THE REPORT WINDOW'S FIELDS ARE OUT OF THE PAGE'S REACH (B-706, 2026-12-26, reddit.com on an iPhone with a sheet of the page's
  // open: nothing could be typed in the note and the checkbox did not take a press; Send did). A page that has a sheet open keeps
  // the focus in it, and refuses the presses beside it, by listeners of its own on the document. These listeners are put on the
  // window as this script starts, before the page's, and an event on the window's fields goes no further: the browser's own
  // action (the caret, the tick, the letter) still comes, for it is refused by nobody. The buttons are left as they are.
  var formUp = null;
  ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click", "focusin", "focusout", "focus", "blur", "keydown", "keyup", "keypress", "beforeinput"].forEach(function (type) {
    addEventListener(type, function (e) {
      var f = formUp; if (!f) return;
      if (!f.el.isConnected) { formUp = null; return; }
      if (type === "focusout" || type === "blur") {   // the page's field loses the focus to ours: not the page's to take back
        if (e.relatedTarget && e.relatedTarget.nodeType === 1 && f.el.contains(e.relatedTarget)) e.stopImmediatePropagation();
        return;
      }
      if (e.target === window || !(e.target && e.target.nodeType === 1 && f.el.contains(e.target))) return;
      if (type === "pointerdown" || type === "touchstart") f.press(e);
      if (e.key === "Escape") return;
      if (type !== "focusin" && type !== "focus" && e.target.closest("button")) return;
      f.hold(); e.stopImmediatePropagation();
    }, true);
  });
  function offerSend(report, json, headline) {
    var t = document.createElement("div");
    t.setAttribute(PV.A("ui"), "1");
    t.style.cssText = "position:fixed;left:12px;bottom:46px;z-index:2147483647;background:#12131aee;color:#c9cbd6;font:12px/1.45 system-ui,sans-serif;padding:10px 12px;border-radius:8px;border:1px solid #ffffff22;max-width:62vw;min-width:320px;";
    var h = document.createElement("div"); h.style.cssText = "color:#7fd08a;font-weight:600;margin-bottom:6px"; h.textContent = headline;
    var ctl = "background:#1c1e27;color:#e8ecf2;border:1px solid #ffffff33;border-radius:6px;padding:4px 6px;font:12px system-ui,sans-serif;";
    var kindRow = document.createElement("label"); kindRow.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:6px";
    kindRow.appendChild(document.createTextNode("What is it"));
    // On a touch screen the fields are 16 px: Safari on the iPhone zooms the page in on a field with smaller type and does not zoom
    // back out when the form closes (2026-11-22, the page left zoomed in after a report). A mouse keeps the small type.
    var touchUi = false; try { touchUi = matchMedia("(pointer: coarse)").matches; } catch (e0) {}
    var field = ctl + (touchUi ? "font-size:16px;" : "");
    var kind = document.createElement("select"); kind.style.cssText = field;
    AD_KINDS.forEach(function (g) {
      var into = kind; if (g[0]) { into = document.createElement("optgroup"); into.label = g[0]; kind.appendChild(into); }
      g[1].forEach(function (k) { var o = document.createElement("option"); o.value = k[0]; o.textContent = k[1]; into.appendChild(o); });
    });
    kind.value = guessKind(report);
    kindRow.appendChild(kind);
    var note = document.createElement("input"); note.type = "text"; note.maxLength = 280; note.placeholder = "A note (optional)";
    note.style.cssText = field + "width:100%;box-sizing:border-box;margin-bottom:6px";
    // typing here is ours, never the page's shortcuts
    ["keydown", "keyup", "keypress"].forEach(function (ev) { note.addEventListener(ev, function (e) { if (e.key !== "Escape") e.stopPropagation(); }, true); });
    var fullRow = document.createElement("label"); fullRow.style.cssText = "display:flex;gap:6px;align-items:center;margin-bottom:6px;cursor:pointer";
    var full = document.createElement("input"); full.type = "checkbox";
    fullRow.appendChild(full); fullRow.appendChild(document.createTextNode("Include the full page address"));
    var p = document.createElement("div"); p.style.cssText = "opacity:.85;margin-bottom:8px";
    var say = function () { p.textContent = whatSent(report.site, full.checked); };
    say(); full.addEventListener("change", say);
    var row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px";
    var send = document.createElement("button"); send.textContent = "Send to PRISM";
    send.style.cssText = "background:#F0A83C;color:#12131a;border:0;border-radius:6px;padding:6px 10px;font:600 12px system-ui,sans-serif;cursor:pointer";
    var no = document.createElement("button"); no.textContent = "Copy to clipboard";
    no.style.cssText = "background:transparent;color:#c9cbd6;border:1px solid #ffffff33;border-radius:6px;padding:6px 10px;font:12px system-ui,sans-serif;cursor:pointer";
    var timer = setTimeout(function () { try { t.remove(); } catch (e) {} }, 60000);
    var hold = function () { clearTimeout(timer); };   // a person filling it in keeps it up
    [kind, note, full].forEach(function (x) { x.addEventListener("focus", hold, true); x.addEventListener("input", hold, true); });
    // WHERE A PRESS BEGAN DECIDES, NOT WHERE ITS CLICK LANDS (B-703, 2026-12-26, an iPhone: a tap beside the checkbox closed the window
    // and lost the report). With the keyboard up, a tap in the window that is on no field closes the keyboard, the window moves
    // under the finger, and the click that follows lands on the layer beside it. So a press that began in the window, or within a
    // finger's width of it, never closes it; and a press outside while the note is being written only puts the keyboard away.
    var began = "";
    var press = function (e) {
      var q = e.touches && e.touches[0] ? e.touches[0] : e, r = t.getBoundingClientRect(), typing = false;
      if (t.contains(e.target)) { began = "in"; hold(); return; }
      if (e.type === "touchstart" && began) return;   // the same press, already read at its pointerdown
      try { typing = document.activeElement === note; } catch (eT) {}
      var near = q.clientX >= r.left - 24 && q.clientX <= r.right + 24 && q.clientY >= r.top - 24 && q.clientY <= r.bottom + 24;
      began = near && r.width > 0 ? "in" : (typing ? "typing" : "out");
      if (began === "typing") { try { note.blur(); } catch (eB) {} }
    };
    var kept = function () { var b = began; began = ""; return b === "in" || b === "typing"; };   // asked once, by the click
    no.addEventListener("click", function () {
      clearTimeout(timer); t.remove();
      try { navigator.clipboard.writeText(json).then(function () { toast("✓ Copied to clipboard.", "#7fd08a"); }, function () { toast("Couldn't copy - the report is in the console (F12).", "#F0A83C"); }); }
      catch (x) { toast("Couldn't copy - the report is in the console (F12).", "#F0A83C"); }
    }, true);
    // Firefox asks for its own permission before the first report (2026-11-14): the background says if it is still owed; the settings
    // page, opened as a tab, asks for it from a press there, and Send is pressed again here afterwards. No answer = nothing owed.
    // A send that fails leaves the window up with the report in it (B-687, 2026-12-24: it stood at Sending, and a failure closed the
    // window and lost the report). It says so in one line; Send tries again and Copy still has the report.
    var failed = function (why) {
      if (!t.isConnected) return;
      send.disabled = false; send.textContent = "Try again";
      p.textContent = why + " Your report is still here."; p.style.color = "#F0A83C";
    };
    var NO_LINK = "Not sent. PRISM was probably updated while this page was open. Copy the report, reload the page and report again.";
    var consent = function (then) {
      var answered = false, ask = setTimeout(function () { if (!answered) { answered = true; failed(NO_LINK); } }, 5000);
      try {
        chrome.runtime.sendMessage({ type: "prism-report-consent" }, function (c) {
          var bad = !!chrome.runtime.lastError;
          if (answered) return; answered = true; clearTimeout(ask);
          if (bad || !c) { failed(NO_LINK); return; }
          if (!c.need) { then(); return; }
          send.disabled = false; send.textContent = "Send to PRISM";
          p.textContent = "Firefox asks once before PRISM may send a report. A PRISM tab has opened for that. Allow it there, then come back and press Send to PRISM again.";
          try { chrome.runtime.sendMessage({ type: "pv:open-options", highlight: "report" }); } catch (eO) {}
        });
      } catch (eC) { if (!answered) { answered = true; clearTimeout(ask); failed(NO_LINK); } }
    };
    send.addEventListener("click", function () {
      if (send.disabled) return;
      clearTimeout(timer); send.disabled = true; send.textContent = "Sending\u2026"; say(); p.style.color = "";
      consent(function () {
        if (!t.isConnected) return;   // discarded meanwhile: nothing is sent
        // a page whose PRISM was replaced throws on the first chrome.runtime call, or gets no answer (2026-08-29)
        var payload, wantFull = full.checked;
        try { payload = sendable(report, { kind: kind.value, note: (note.value || "").trim(), full: wantFull }, (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || ""); }
        catch (eCtx) { failed(NO_LINK); return; }
        var done = false, to = setTimeout(function () { if (done) return; done = true; failed(NO_LINK); }, 12000);
        var went = false, go = function () {
          if (went || done) return; went = true;
          if (!t.isConnected) { done = true; clearTimeout(to); return; }   // the last look before it leaves
          try {
            chrome.runtime.sendMessage({ type: "prism-report-send", report: payload }, function (r) {
              var bad = !!chrome.runtime.lastError;
              if (done) return; done = true; clearTimeout(to);
              if (bad) { failed(NO_LINK); return; }
              if (r && r.ok) { t.remove(); toast("\u2713 Sent. Thank you.", "#7fd08a"); }
              else failed("Not sent (" + ((r && r.error) || "offline") + ").");
            });
          } catch (e) { if (!done) { done = true; clearTimeout(to); failed(NO_LINK); } }
        };
        // the embedded players' traces carry their video addresses: only with the box ticked, and the report does not wait long for them
        if (!wantFull) { go(); return; }
        setTimeout(go, 1500);
        try {
          chrome.runtime.sendMessage({ type: "prism-frame-traces-get" }, function (fr) {
            void chrome.runtime.lastError; if (went) return;
            try { if (fr && Object.keys(fr).length) payload.frames = fr; } catch (eF) {}
            try { var ft = PV.frameTraces; if (ft && Object.keys(ft).length) payload.framesDirect = ft; } catch (eG) {}
            go();
          });
        } catch (e) { go(); }
      });
    }, true);
    row.appendChild(send); row.appendChild(no);
    t.appendChild(h); t.appendChild(kindRow); t.appendChild(note); t.appendChild(fullRow); t.appendChild(p); t.appendChild(row);
    // A press off the window closes it and goes no further (B-632, 2026-11-28, asked for on an iPhone: with the send window up
    // there was no way to tap away from it as from PRISM's other panels). The listener on the window below never heard that tap:
    // Safari on an iPhone sends no click for a tap on plain page content, and a tap on a link went to the link. A clear layer of
    // PRISM's own under the window, over the page, takes the press; it goes with the window however the window closes, and stays
    // to the end of a press still going on (the guard's press shield).
    var scrim = document.createElement("div");
    scrim.setAttribute(PV.A("ui"), "1"); scrim.setAttribute("aria-hidden", "true");
    scrim.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483646;background:transparent;cursor:pointer;margin:0;padding:0;border:0;-webkit-tap-highlight-color:transparent";
    scrim.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!t.isConnected) return;
      if (e.__prismKept || kept()) return;
      if (t.__off) t.__off();
      t.remove(); toast("Report discarded", "#A3ABB7");
    });
    var rm = t.remove.bind(t);
    t.remove = function () { rm(); clearTimeout(timer); if (scrim) { var sc = scrim; scrim = null; try { if (PV.pressShield) PV.pressShield(sc); else sc.remove(); } catch (eSc) { try { sc.remove(); } catch (eSc2) {} } } };
    addEventListener("pointerdown", press, true); addEventListener("touchstart", press, true);
    formUp = { el: t, press: press, hold: hold };
    document.documentElement.appendChild(scrim);
    document.documentElement.appendChild(t);
    // Click anywhere outside the panel, or Esc, to dismiss it (nothing sent).
    setTimeout(function () {
      var away = function (e) { if (!t.isConnected) { off(); return; } if (t.contains(e.target)) { began = ""; return; } if (kept()) { try { e.__prismKept = true; } catch (eK) {} return; } off(); t.remove(); toast("Report discarded", "#A3ABB7"); };
      var esc = function (e) { if (e.key === "Escape") { off(); t.remove(); toast("Report discarded", "#A3ABB7"); } };
      var off = function () { removeEventListener("click", away, true); removeEventListener("keydown", esc, true); removeEventListener("pointerdown", press, true); removeEventListener("touchstart", press, true); };
      addEventListener("click", away, true); addEventListener("keydown", esc, true);
      t.__off = off;
    }, 0);
  }
  // While picking, a full-viewport transparent catcher receives the click even
  // over a cross-origin iframe; we briefly drop its pointer-events and read
  // elementFromPoint under the click to get the real element.
  // What a pick at (x, y) is about: the topmost element there that is not PRISM's own and not an invisible layer over the whole
  // screen (aether.ist puts a clear click-catcher over everything again at every pointer move, 2026-11-22; a report on it would name
  // the catcher, not the ad under it). Its shadow root is walked as deepElementFromPoint does.
  // Inside (or at) root: an element with five children or more, three of them most of a screen tall, is a pager of screens; the
  // child across the middle of the screen is the one in view. null when there is none.
  PV.reportPagerItem = function (root) {
    try {
      var list = [root].concat([].slice.call(root.querySelectorAll("*"), 0, 3000)), mid = innerHeight / 2;
      for (var i = 0; i < list.length; i++) {
        var p = list[i]; if (p.children.length < 5) continue;
        var tall = 0, at = null;
        for (var k = 0; k < p.children.length && k < 400; k++) {
          var r = p.children[k].getBoundingClientRect();
          if (r.height < innerHeight * 0.6) continue;
          tall++; if (!at && r.top < mid && r.bottom > mid) at = p.children[k];
        }
        if (tall >= 3 && at) return at;
      }
    } catch (e) {}
    return null;
  };
  function clearLayer(el) {
    try {
      var r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (parseFloat(cs.opacity) < 0.05) return true;
      if (r.width * r.height < innerWidth * innerHeight * 0.9) return false;
      return el.childElementCount === 0 && cs.backgroundImage === "none" && /^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor);
    } catch (e) { return false; }
  }
  function pickTarget(x, y) {
    var list = [];
    try { list = document.elementsFromPoint(x, y) || []; } catch (e) {}
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === document.documentElement || el === document.body) break;
      if (el.closest && el.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "]")) {
        if (el.localName === PV.TAG() || (el.closest(PV.TAG()))) return el;   // PRISM's button: a way out
        continue;
      }
      if (clearLayer(el)) continue;
      var g = 0;
      while (el.shadowRoot && g++ < 24) { var inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; }
      return el;
    }
    return PV.deepElementFromPoint(x, y);
  }
  // A pick, from the catcher's own click or from the guard (src/popups-guard.js), which claims every press while a pick is on,
  // before any page script sees it.
  function pickPress(x, y) {
    if (!pick) return;
    var c = pick;
    c.style.pointerEvents = "none";
    var el = pickTarget(x, y);
    c.style.pointerEvents = "";
    exitPick();
    // A click on PRISM's own UI (pill, chip, panel) is a way OUT, not a pick.
    if (el && el.closest && el.closest("[" + PV.A("ui") + "]," + PV.TAG())) { toast("Report cancelled", "#A3ABB7"); return; }
    if (el) doReport(el, { x: x, y: y }); else toast("Couldn't read that spot - try again", "#F0A83C");
  }
  PV.reportPickPress = pickPress;
  // While picking, a full-viewport transparent catcher receives the click even
  // over a cross-origin iframe; we briefly drop its pointer-events and read
  // what is under the click to get the real element.
  function enterPick() {
    if (pick) { exitPick(); return; }
    var c = document.createElement("div");
    c.setAttribute(PV.A("ui"), "1");
    // Above everything the page draws, three ways (2026-11-22): in the browser's top layer as a popover, which no z-index reaches;
    // where that is missing, the highest z-index, kept last on the page by keepOnTop so a layer added later loses the tie (Fox News on
    // an iPhone: GumGum's banner at 2147483647 took the tap; aether.ist adds its click-catcher again at every move); and the guard
    // claims the press by where it lands in any case. A press on PRISM's own pill still cancels.
    c.style.cssText = "position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:#0b0c1410;margin:0;padding:0;border:0;" +
      "width:100vw;height:100vh;max-width:none;max-height:none;overflow:hidden;";
    c.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      pickPress(e.clientX, e.clientY);
    }, true);
    // Right-click cancels (an accidental Report needs a way out that is not a pick).
    c.addEventListener("contextmenu", function (e) { e.preventDefault(); e.stopPropagation(); exitPick(); toast("Report cancelled", "#A3ABB7"); }, true);
    coversClickThrough(true);
    document.documentElement.appendChild(c);
    try { if (c.showPopover) { c.setAttribute("popover", "manual"); c.showPopover(); } } catch (e2) {}
    if (PV.keepOnTop) { try { PV.keepOnTop(c); } catch (e3) {} }
    pick = c;
    if (PV.onReportPick) { try { PV.onReportPick(true); } catch (e1) {} }
    // a touch screen has no click and no Esc key (2026-12-09): there the words are a tap, and the way out is PRISM's own button
    var touch = false; try { touch = matchMedia("(hover: none)").matches; } catch (e4) {}
    toast(touch ? "Tap the ad to report it · Tap PRISM to cancel" : "Click the ad to report it · Esc to cancel", "#F0A83C");
  }
  // The PRISM button's panel starts a report; the button itself (reading meanwhile), Esc or a right-click ends it.
  PV.enterReportPick = enterPick;
  PV.inReportPick = function () { return !!pick; };
  PV.cancelReportPick = function () { if (!pick) return false; exitPick(); toast("Report cancelled", "#A3ABB7"); return true; };
  addEventListener("keydown", function (e) { if (e.key === "Escape" && pick) exitPick(); }, true);

  // PRISM-wide UI prefs (chrome.storage.local "pv:ui"). Live-toggled: the
  // main switch and the intermission layout apply the moment they change.
  PV.uiPrefs = {};
  // The veil off on one site (pv:ui.veilOffSites, 2026-11-18): the switch in the PRISM button's menu is for the site the person is
  // on, the one in the settings for every site. A frame inside a page goes by the page's site, not its own.
  PV.veilSite = function () {
    try { if (window.top === window) return location.hostname; } catch (e) {}
    try { return window.top.location.hostname; } catch (e1) {}
    try { var ao = location.ancestorOrigins; if (ao && ao.length) return new URL(ao[ao.length - 1]).hostname; } catch (e2) {}
    return location.hostname;
  };
  PV.veilOffHere = function () { var m = PV.uiPrefs && PV.uiPrefs.veilOffSites; return !!(m && m[PV.veilSite()] === true); };
  PV.setVeilOffHere = function (off) {
    var m = {}, old = (PV.uiPrefs && PV.uiPrefs.veilOffSites) || {};
    Object.keys(old).forEach(function (k) { if (old[k] === true) m[k] = true; });
    if (off) m[PV.veilSite()] = true; else delete m[PV.veilSite()];
    PV.setUiPref("veilOffSites", m);
  };
  // A setting for every site that one site may answer for itself (pv:ui.siteChoice, 2026-11-25, decided: the setting for all
  // sites comes first, and a site's own choice, where the person made one, wins on that site). Kept as
  // { "<site>": { aiVeil: true|false, suggestedVeil: true|false } }, the site named as the per-site switch names it
  // (PV.veilSite). Only the settings listed in SITE_CHOICES can be answered by a site. PV.prefHere is what holds on this page;
  // PV.siteChoice is the site's own answer (true, false, or null for none); PV.setSiteChoice(k, null) takes the answer away, so
  // the site follows the setting for all sites again.
  // promotedVeil (a shop's paid products, rules.js) is the one that is on until switched off: PV.prefAll is the setting for all sites
  // with that read in.
  var SITE_CHOICES = { aiVeil: 1, suggestedVeil: 1, promotedVeil: 1, appBannerHide: 1, quietButton: 1 }, ON_UNLESS_OFF = { promotedVeil: 1 };
  PV.prefAll = function (k) { var v = PV.uiPrefs ? PV.uiPrefs[k] : undefined; return ON_UNLESS_OFF[k] === 1 ? v !== false : !!v; };
  PV.siteChoice = function (k) {
    try {
      var m = PV.uiPrefs && PV.uiPrefs.siteChoice, s = m && m[PV.veilSite()];
      if (SITE_CHOICES[k] === 1 && s && typeof s[k] === "boolean") return s[k];
    } catch (e) {}
    return null;
  };
  PV.prefHere = function (k) { var c = PV.siteChoice(k); return c === null ? PV.prefAll(k) : c; };
  PV.setSiteChoice = function (k, v) {
    if (SITE_CHOICES[k] !== 1) return;
    var old = (PV.uiPrefs && PV.uiPrefs.siteChoice) || {}, m = {}, site = PV.veilSite();
    Object.keys(old).forEach(function (h) { var o = old[h], c = {}; if (!o) return; Object.keys(o).forEach(function (kk) { if (SITE_CHOICES[kk] === 1 && typeof o[kk] === "boolean") c[kk] = o[kk]; }); if (Object.keys(c).length) m[h] = c; });
    var mine = m[site] || {};
    if (typeof v === "boolean") mine[k] = v; else delete mine[k];
    if (Object.keys(mine).length) m[site] = mine; else delete m[site];
    PV.setUiPref("siteChoice", m);
  };
  // APP BANNERS, A TRIAL (B-615, 2026-11-27, asked for: a way to keep off, site by site, the banner Safari puts over a page to
  // open or get the site's app). Safari on an iPhone draws that banner itself, from a tag the site puts in its page
  // (`<meta name="apple-itunes-app">`, Apple's Smart App Banner); nothing of it is in the page to cover. With the setting on
  // (pv:ui.appBannerHide, off unless switched on, and one a site may answer for itself) the tag is taken out of the page as the
  // page loads, and put back when the setting goes off. Top frame only; never while PRISM is off for the site. NOT KNOWN: whether
  // Safari has read the tag before the settings are read (they come a moment after the page starts), and whether it takes its
  // banner down when the tag goes. Only the phone can tell. The banner an App Clip brings is another tag and is not touched.
  var BANNER_TAG = "meta[name='apple-itunes-app' i]", bannerHeld = [], bannerObs = null, bannerSeen = false;
  function bannerWanted(prefs) {
    try {
      if (window !== window.top || !prefs) return false;
      var site = PV.veilSite();
      if (prefs.veilOff || (prefs.veilOffSites && prefs.veilOffSites[site] === true)) return false;
      var sc = prefs.siteChoice && prefs.siteChoice[site];
      return (sc && typeof sc.appBannerHide === "boolean") ? sc.appBannerHide : !!prefs.appBannerHide;
    } catch (e) { return false; }
  }
  function bannerTake() {
    try {
      document.querySelectorAll(BANNER_TAG).forEach(function (m) { bannerSeen = true; bannerHeld.push({ el: m, parent: m.parentNode }); m.remove(); });
    } catch (e) {}
  }
  var bannerEarly = null, bannerWant = null;
  function applyAppBanner(prefs) {
    // what the script at the page's start took (banner-off.js, B-640) is this function's from here on
    try {
      var early = window.__prismBannerEarly;
      if (early) {
        if (!bannerEarly) bannerEarly = { ran: early.ran, at: early.at, state: early.state, n: early.held.length };
        if (early.held.length) bannerSeen = true;
        early.held.splice(0).forEach(function (h) { bannerHeld.push(h); });
        if (early.obs) { try { early.obs.disconnect(); } catch (eO) {} early.obs = null; }
      }
    } catch (eE) {}
    bannerWant = bannerWanted(prefs);
    try { if (PV.appPrehide) PV.appPrehide(!!bannerWant); } catch (ePh) {}   // the known app prompts are kept from being drawn (inpage-pops.js, B-710)
    try { if (!bannerSeen && document.querySelector(BANNER_TAG)) bannerSeen = true; } catch (e0) {}
    if (bannerWanted(prefs)) {
      bannerTake();
      if (!bannerObs && typeof MutationObserver === "function") {
        bannerObs = new MutationObserver(function () { bannerTake(); });
        try { bannerObs.observe(document.documentElement, { childList: true, subtree: true }); } catch (e1) { bannerObs = null; }
        // the tag is in the page's head: once the page has loaded, only the head is watched
        addEventListener("load", function () { if (!bannerObs) return; try { bannerObs.disconnect(); if (document.head) bannerObs.observe(document.head, { childList: true }); } catch (e2) {} }, { once: true });
      }
    } else {
      if (bannerObs) { try { bannerObs.disconnect(); } catch (e3) {} bannerObs = null; }
      bannerHeld.splice(0).forEach(function (h) { try { (h.parent && h.parent.isConnected ? h.parent : document.head || document.documentElement).appendChild(h.el); } catch (e4) {} });
    }
  }
  PV.applyAppBanner = applyAppBanner;   // tests
  PV.appBannerWant = function () { return !!bannerWant; };   // the page's own app prompts go by the same setting (inpage-pops.js, B-644)
  // for a report: whether the page had the tag, whether the setting asks for it to go, and when the early script ran and took it
  PV.bannerDiag = function () {
    var left = 0; try { left = document.querySelectorAll(BANNER_TAG).length; } catch (e) {}
    return (bannerSeen || bannerEarly || bannerWant) ? { seen: bannerSeen, want: bannerWant, held: bannerHeld.length, left: left, early: bannerEarly } : null;
  };
  PV.appBannerSeen = function () { return bannerSeen; };   // the menu shows the row where the page carries the tag
  // read at once, as the page starts: the rest of the settings are read later (main.js, start)
  try { if (window === window.top) chrome.storage.local.get("pv:ui", function (r) { if (chrome.runtime.lastError || !r) return; applyAppBanner(r["pv:ui"] || {}); }); } catch (eB) {}
  function applyUiPrefs() {
    try { applyAppBanner(PV.uiPrefs); } catch (eA) {}
    if (PV.setVeilOff) { try { PV.setVeilOff(!!PV.uiPrefs.veilOff || PV.veilOffHere()); } catch (e0) {} }
    if (PV.applyHud) { try { PV.applyHud(); } catch (e) {} }
    if (PV.restyleRings) { try { PV.restyleRings(); } catch (e) {} }   // the button glow's choice reaches rings already up
    if (PV.relookCovers) { try { PV.relookCovers(); } catch (e) {} }   // black or frosted reaches covers already up
    if (PV.applyPillPos) { try { PV.applyPillPos(); } catch (e) {} }   // the place the button was moved to
    if (PV.applyPillQuiet) { try { PV.applyPillQuiet(); } catch (e) {} }   // the quiet button's choice (popups-ui.js)
  }
  var pendingUi = null;
  PV.setUiPref = function (k, v) {
    PV.uiPrefs[k] = v; applyUiPrefs();
    // Not read yet: merge into what is stored rather than write our defaults.
    if (!PV.uiPrefsLoaded) {
      if (!pendingUi) pendingUi = {};
      pendingUi[k] = v;
      try {
        chrome.storage.local.get("pv:ui", function (r) {
          if (chrome.runtime.lastError || !r || !pendingUi) return;
          var cur = r["pv:ui"] || {};
          Object.keys(pendingUi).forEach(function (pk) { cur[pk] = pendingUi[pk]; });
          chrome.storage.local.set({ "pv:ui": cur });
        });
      } catch (e0) {}
      return;
    }
    try { chrome.storage.local.set({ "pv:ui": PV.uiPrefs }); } catch (e) {}
  };
  function loadUiPrefs() {
    try {
      // One key per read, and a failed read is retried, never taken as "no
      // prefs". On YouTube in Firefox a get of a key LIST fails every load
      // ("An unexpected error occurred", r undefined; a single-key get at the
      // same moment works) - the prefs read as defaults, so the pause veil
      // came up with "Veil the screen while paused" off (2026-09-23), and a
      // setUiPref from that tab would have written the defaults back.
      var tries = 0;
      (function readUi() {
        chrome.storage.local.get("pv:ui", function (r) {
          if (chrome.runtime.lastError || !r) {
            if (PV.recordError) PV.recordError("ui prefs read failed: " + ((chrome.runtime.lastError && chrome.runtime.lastError.message) || "no result"));
            if (++tries < 6) setTimeout(readUi, 250 * tries);
            return;
          }
          if (!PV.uiPrefsLoaded) {
            PV.uiPrefs = r["pv:ui"] || {};
            if (pendingUi) Object.keys(pendingUi).forEach(function (pk) { PV.uiPrefs[pk] = pendingUi[pk]; });
          }
          PV.uiPrefsLoaded = true;
          var dirty = false;
          if (pendingUi) { pendingUi = null; dirty = true; }
          // Stamp first use once (local-only) so the one-time Quiet button suggestion waits 30 days (2026-12-30).
          if (window === window.top && !(typeof PV.uiPrefs.firstUsedAt === "number" && PV.uiPrefs.firstUsedAt > 0)) {
            PV.uiPrefs.firstUsedAt = Date.now();
            dirty = true;
          }
          if (dirty) { try { chrome.storage.local.set({ "pv:ui": PV.uiPrefs }); } catch (eD) {} }
          // One-time (0.7.164): the "Corner chip" HUD had been switched on by a
          // click on the card's glyph and read as a regression (
          // 2026-09-12). Back to the full card once; the popup's Intermission
          // setting still offers the corner chip deliberately.
          chrome.storage.local.get("pv:hudReset164", function (h) {
            if (chrome.runtime.lastError || !h || h["pv:hudReset164"]) return;
            try { chrome.storage.local.set({ "pv:hudReset164": 1 }); } catch (e0) {}
            if (PV.uiPrefs.hud === "minimal") { PV.uiPrefs.hud = "interactive"; try { chrome.storage.local.set({ "pv:ui": PV.uiPrefs }); } catch (e1) {} applyUiPrefs(); }
          });
          applyUiPrefs();
        });
      })();
      chrome.storage.onChanged.addListener(function (ch, area) { if (area === "local" && ch["pv:ui"]) { PV.uiPrefs = ch["pv:ui"].newValue || {}; PV.uiPrefsLoaded = true; pendingUi = null; applyUiPrefs(); } });
    } catch (e) {}
  }

  PV.prismReport = prismReport;
  PV.loadUiPrefs = loadUiPrefs;
  PV.toast = toast;
})();
