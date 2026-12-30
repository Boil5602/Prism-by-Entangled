/*
  PRISM Veil - ad DETECTION. Every rule here traces to a named source (spec
  section 5) and answers one question: which elements on this page are ads?

  Two kinds of rule:
    - SLOT_SELECTORS: ad-tech markup (networks, slot containers) - one pass.
    - SITE_RULES: per-site structural rules, each { id, host?, run(root, ctx) }.
      `host` gates by hostname; `run` adds targets through ctx.add(el, why,
      whole) - `whole` = this element must WIN over anything nested inside it.
  Then a generic "Ad"/"Sponsored" label walker, then innermost-only dedupe.

  Nothing in here touches the page: detection only. covers.js paints.
*/
(function () {
  "use strict";
  var PV = window.__prismVeilNS || (window.__prismVeilNS = {});
  if (!PV.A) PV.A = function (k) { return "data-prism-" + k; };   // src/dom.js gives the names of this load; without it (a test of this file alone) the fixed ones
  // a setting as it holds on this page: the site's own answer where there is one (report.js, PV.prefHere), else the setting for
  // all sites; read straight from the settings where report.js is not loaded
  function prefHere(k) { return PV.prefHere ? PV.prefHere(k) : (k === "promotedVeil" ? !(PV.uiPrefs && PV.uiPrefs[k] === false) : !!(PV.uiPrefs && PV.uiPrefs[k])); }

  // "Page-sized": an element that is (about) the page, never an ad - MSN's
  // .ad-banner-wrapper spanning the viewport for a moment at load. It was
  // "area >= half the viewport", which also threw out a full-width 1897x475
  // header ad on a ~900px-tall window (CNN's Wunderkind/Celtra header, report
  // 2026-09-12: 11 veils, the big one not among them). A banner is wide, not
  // tall: page-sized needs the height too - at least 70% of the viewport's.
  PV.pageSized = function (r) {
    return r.width * r.height >= innerWidth * innerHeight * 0.5 && r.height >= innerHeight * 0.7;
  };
  // The ad server's own frame is the creative, never a wrapper or the page, whatever share of the screen it takes (2026-11-22, two
  // reports from Fox News on an iPhone: google_ads_iframe frames of 440x618 and 398x796 on a 440x760 screen read as page-sized
  // and were left bare; on a phone an ad is often most of the screen). A frame in a fixed layer is left to the page-size rule: a
  // full-screen interstitial has its own close and its own handling.
  PV.creativeFrame = function (el) {
    try {
      if (celtraScroller(el)) return true;
      // A frame in a sticky box is not in a layer over the page: the box holds for a stretch of the scroll and then goes with the
      // page (B-619, 2026-11-27, a report from a video page on usatoday.com on an iPhone: the ad server's frame of 300x600 in a
      // sticky box, on a screen of 440x796, read as page-sized and stood bare). Only a fixed layer is left to the page-size rule.
      if (!el || fixedLayer(el, true)) return false;
      if (el.tagName === "IFRAME") return el.matches(SLOT_QUERY);
      // The ad server's own container round its frame is the creative's box too (B-598, 2026-11-26, three reports from
      // reuters.com on an iPhone: an ad the height of the screen was drawn by the ad's own elements beside the server's frame,
      // in the server's container, 402x836 on a 440x796 screen, and stood bare). Its id is the server's, never a page's wrapper.
      if (el.tagName === "DIV" && /^google_ads_iframe_.+__container__$/.test(el.id || "")) return true;
      // the window of Freestar's "flying carpet" is the ad's box in the page (B-700; see AD_STACKS)
      if (el.tagName === "DIV" && /(^|\s)fs-flying-carpet-v3-content(\s|$)/.test(PV.classStr(el))) return true;
      // Outbrain's widget of one paid item is that item's box (B-653, 2026-11-30, a report from dailymail.com on an iPhone: a
      // sponsored upright video, 406x722 on a 440x796 screen, in `#outbrain_widget_1009`; it was covered, read as page-sized
      // when it grew, and stood bare). Only a widget that holds one item and whose item carries Outbrain's own paid mark
      // (`ob-p`); a widget of many items, or of the site's own stories, is still a wrapper.
      if (el.tagName === "DIV" && /^outbrain_widget_/.test(el.id || "")) {
        // Outbrain now draws the item in the widget's shadow root (B-695, 2026-12-25, dailymail.com on a phone: 406x703, only the
        // strip with its label was covered).
        var recs = (el.shadowRoot || el).querySelectorAll(".ob-dynamic-rec-container");
        return recs.length === 1 && /(^|\s)ob-p(\s|$)/.test(PV.classStr(recs[0]));
      }
      return false;
    } catch (e) { return false; }
  };
  // Celtra's "Interscroller" (B-712, 2026-12-26, a report from theguardian.com on an iPhone): the ad is as high as the screen and is
  // drawn at the top level of the page, `.celtra-unit-wrapper`; the ad's slot in the story holds only the empty window it shows
  // through. The two carry one number (`gci-...`), and only a unit whose window is on the page is read this way: a full-screen ad
  // of Celtra's with no window is an overlay, with a close control of its own.
  function celtraScroller(el) {
    if (el.tagName !== "DIV" || !/(^|\s)celtra-clipper(\s|$)/.test(PV.classStr(el))) return false;
    var box = el.closest("[class*='interstitial-banner'][class*='gci-']"), id = box && /gci-\d+/.exec(PV.classStr(box));
    return !!(id && document.querySelector("[class*='celtra-inline-placement-element-" + id[0] + "']"));
  }
  PV.pageSizedEl = function (el, r) {
    r = r || el.getBoundingClientRect();
    if (!PV.pageSized(r)) return false;
    return !(PV.creativeFrame(el) && r.height <= innerHeight * 3);
  };
  // The outermost ancestor still (about) the element's own box - within 15%
  // (or 12px) in both dimensions, up to `levels` up, never <body>. An ad unit
  // is often a stack of same-size wrappers with the ad's overlays as SIBLINGS
  // of the covered element (X's event hero: the veiled placementTracking box
  // and a caption overlay side by side, the caption on top, 2026-09-12): the
  // cover must go on the box that holds them all. covers.js uses it to find
  // an ad's X in the wrappers above the covered element.
  PV.unitAround = function (el, levels) {
    var u = el, r0 = el.getBoundingClientRect(), n = levels || 6;
    for (var d = 0; d < n && u.parentElement && u.parentElement !== document.body && u.parentElement !== document.documentElement; d++) {
      var pr = u.parentElement.getBoundingClientRect();
      if (Math.abs(pr.height - r0.height) > Math.max(12, r0.height * 0.15) || Math.abs(pr.width - r0.width) > Math.max(12, r0.width * 0.15)) break;
      u = u.parentElement;
    }
    return u;
  };

  var SLOT_SELECTORS = [
    "ins.adsbygoogle",
    "iframe[id^='google_ads_iframe']",
    "div[id^='google_ads_iframe']",
    // Magnite's Apex wrapper (prebid): a second creative rendered INSIDE a GAM slot's container above the google_ads_iframe, as its own
    // iframe with a srcdoc and no src (Fox's right rail, 2026-11-04: an OutKick ad with an AdChoices badge sat bare over a covered slot,
    // found by the release gate walked by machine)
    "iframe[id^='MagniteApex-iframe']",
    // GumGum's creative frame (traceable source: GumGum's own markup - its frame carries data-gg-moat-ifr, beside c.gumgum.com pixels
    // and an AdChoices link; Fox News on an iPhone, 2026-11-22: the in-screen banner at the foot of the page, 440x120, bare)
    "iframe[data-gg-moat-ifr]",
    "div[id^='div-gpt-ad']",
    "iframe[src*='doubleclick.net']",
    "iframe[src*='googlesyndication.com']",
    "iframe[src*='adnxs.com']",
    "iframe[src*='amazon-adsystem.com']",
    "iframe[src*='criteo.com']",
    "iframe[src*='rubiconproject.com']",
    "iframe[src*='pubmatic.com']",
    "iframe[src*='openx.net']",
    "iframe[src*='taboola.com']",
    // Taboola's display frame (survey 2026-11-27: nbcnews.com, foxnews.com, independent.co.uk on a phone, and three reports from
    // usatoday.com the day before): a video or display ad in a frame of cdn.taboola-display.com, class taboola-connect-iframe, the
    // one item of its widget, often with no paid label beside it for the item rule to read.
    "iframe[src*='taboola-display.com']", "iframe.taboola-connect-iframe",
    // Media.net (survey 2026-11-27: forbes.com, businessinsider.com on a phone): its frames have an id that starts _mN_
    // (_mN_main_<n>, title "MediaNetIframe" or "Media.net Bytes"), with no address to read a host from.
    "iframe[id^='_mN_']",
    // Big Happy (survey 2026-11-27: independent.co.uk and foodnetwork.com on a phone): a strip of 375x150 whose creative is a
    // frame of cdn.bighappy.co (iframe#bh-div in div#bh-wrapper-iframe, a child of the body).
    "iframe[src*='bighappy.co']",
    // A list item the site itself marks as paid (survey 2026-11-27, dailymail.com on a phone: `li[data-is-sponsored="true"]`
    // 436x115 in the story lists, with the site's own "Ad Feature" tag on it).
    "li[data-is-sponsored='true']",
    // Newsweek's list of paid stories on its home page, under its own heading "Sponsored", each marked "Sponsor Insight" (B-693,
    // 2026-12-25: `x3Vpsa_sponsorInsightsSection` 408x366 on a phone; the letters before the _ change with the site's build).
    "[class*='_sponsorInsightsSection']",
    // The Daily Mail's shopping box between its stories, marked "Affiliate Content" by the site (B-694, 2026-12-25: 440x145 on a
    // phone, five on the home page): the site's own module for these, so the whole box and nothing beside it.
    "[data-mol-fe-xpmodule-commerce-articles]",
    // Ad servers and ad platforms whose creative is a frame from their own serving host (survey pass 2, 2026-11-27). Each host
    // is the platform's own; the first three were in the walk, the others are named by the platform's public serving domain
    // and wait to be seen:
    "iframe[src*='flashtalking.com']",        // Flashtalking (polygon.com: iframe#ftframe<n> from cdn.flashtalking.com, 440x836)
    "iframe[src*='postrelease.com']",         // Nativo (thehill.com: its links go through jadserve.postrelease.com)
    "iframe[id^='gfp_ad_']",                  // Naver's ad platform (m.naver.com: div#gfp_ad_m_naver_home_feed_1 holds a frame with that id and _tgt)
    "iframe[src*='serving-sys.com']",         // Sizmek (Amazon Ad Server)
    "iframe[src*='celtra.com']",              // Celtra
    "iframe[src*='adform.net']",              // Adform
    "iframe[src*='gumgum.com']",              // GumGum
    "iframe[src*='jivox.com']",               // Jivox
    "iframe[src*='sharethrough.com']",        // Sharethrough
    "iframe[src*='undertone.com']",           // Undertone
    "iframe[src*='kargo.com']",               // Kargo
    "iframe[src*='seedtag.com']",             // Seedtag
    "iframe[src*='contextual.media.net']",    // Media.net, where its frame has an address
    "iframe[src*='adfox.ru']", "iframe[src*='an.yandex.ru']", "iframe[src*='yandexadexchange.net']",   // Yandex's ad network and AdFox
    "iframe[src*='syndicatedsearch.goog']",   // Google's search ads on a site (snopes.com: iframe#master-1 from syndicatedsearch.goog/afs/ads, 410x688)
    "iframe[src*='ssp.im.cz']",               // Seznam's ad system (seznam.cz: a frame from ssp.im.cz in div.ssp-advert, 440x440)
    // Survey pass 3 (2026-11-27): the networks a site places itself, each by its own published markup or serving host.
    "iframe[id$='_tgtLREC']",                 // Naver on a computer (naver.com home: nine frames, most with no address, ids <slot>_tgtLREC, title "AD", 830x130 to 420x240)
    "iframe[src*='veta.naver.com']",          // Naver's ad server (naver.com: siape.veta.naver.com/fxshow)
    "ins[data-revive-zoneid]",                // Revive Adserver's own tag (its async tag: ins data-revive-zoneid data-revive-id); from the tag's published form, not seen on a walk
    "iframe[src*='servedbyadbutler.com']",    // AdButler's serving host; from the host, not seen on a walk
    "iframe[data-aa]",                        // A-ADS's own tag (iframe data-aa=<unit> from ad.a-ads.com); from the tag's published form
    "iframe[src*='a-ads.com']",
    "ins.kakao_ad_area",                      // Kakao AdFit's own tag; from the tag's published form
    "ins.mrg-tag",                            // VK's myTarget tag (rbc.ru: one unit)
    "iframe[src*='pos.baidu.com']",           // Baidu's ad serving host; from the host
    // Survey pass 4 (2026-11-27): portals of other countries at a computer's size.
    "iframe[src*='mradx.net']",               // VK's myTarget serving host (mail.ru: a floating strip 1366x150 from r.mradx.net)
    "iframe[src*='newpolong.detik.com']",     // detik's own ad server (detik.com home: six frames)
    // Survey pass 5 (2026-11-27): each from the network's own serving host or published tag; none seen on a walk (the pages walked
    // had every unit covered already).  A frame is covered only at a size a person can see.
    "iframe[src*='exosrv.com']",                // ExoClick
    "iframe[src*='exoclick.com']",              // ExoClick
    "iframe[src*='juicyads.com']",              // JuicyAds
    "iframe[src*='trafficjunky.net']",          // TrafficJunky
    "iframe[src*='highperformanceformat.com']", // Adsterra's banner frames
    "iframe[src*='coinzilla.io']",              // Coinzilla
    "iframe[src*='bitmedia.io']",               // Bitmedia
    "iframe[src*='i-mobile.co.jp']",            // i-mobile (Japan)
    "iframe[src*='microad.jp']",                // MicroAd (Japan)
    "iframe[src*='lijit.com']",                 // Sovrn
    "iframe[src*='creativecdn.com']",           // RTB House
    "iframe[src*='omnitagjs.com']",             // Adyoulike
    "iframe[src*='sonobi.com']",                // Sonobi
    "iframe[src*='33across.com']",              // 33Across
    "ins[class^='eas6a97888e']",             // ExoClick's own tag
    "div.coinzilla",                         // Coinzilla's own tag (div class coinzilla data-zone)
    "iframe[src*='outbrain.com']",
    // native "Sponsored Stories" / recommendation widgets (cover the WHOLE
    // widget, not the nested header/text - so use the widget-level container).
    "[id^='outbrain_widget']",
    "[class*='outbrain-unit']",
    "[id^='taboola-']",
    "[class*='trc_rbox']",
    "[class*='trc_related']",
    "[data-widget-id*='taboola']",
    // Infolinks units (2026-11-23, a report from CBS News on an iPhone: a strip fixed to the foot of the screen, #IL_INSEARCH,
    // class IL_BASE, its picture from an ad server). The class is on each unit's own container.
    "div.IL_BASE",
    // more ad-serving iframe origins (incl. video/outstream networks)
    "iframe[src*='2mdn.net']",
    "iframe[src*='imasdk.googleapis']",
    "iframe[src*='moatads.com']",
    "iframe[src*='adsafeprotected']",
    "iframe[src*='innovid.com']",
    "iframe[src*='springserve.com']",
    "iframe[src*='spotx']",
    "iframe[src*='teads.tv']",
    "iframe[src*='indexww.com']",
    "iframe[src*='casalemedia.com']",
    "iframe[src*='3lift.com']",
    "iframe[src*='smartadserver']",
    "iframe[src*='yieldmo.com']",
    // Opti Digital's own creative (B-689, 2026-12-25, a report from soapcentral.com on an iPhone: an ad of 120x240 floating over the
    // story stood bare). Its frame is served from scripts.opti-digital.com and named after its slot. Its slot boxes in a story are
    // as wide as the page around a smaller Google ad that is covered on its own, so the boxes are not named here.
    "iframe[src*='opti-digital.com']",
    "iframe[id^='optidigital-adslot']",
    // slot containers / attributes (high-confidence, never bare "ad")
    "[data-ad-slot]",
    "[data-google-query-id]",
    "[data-ad-unit]",
    "[data-adunit]",
    "[data-ad-type]",
    "[aria-label='Advertisement']",
    "[class*='celtra-ad']",
    "[class*='celtra-banner']",
    "[class*='advertisement']",
    "[class*='ad-unit']",
    "[class*='ad-slot']",
    "[class*='ad_slot']",
    "[class*='ad-container']",
    "[class*='ad__container']",
    "[class*='adfuel']",
    "[class*='outstream']",
    "[class*='video-ad']",
    "[class*='videoAd']",
    "[class*='ad-video']",
    // MSN / Microsoft Start display ad containers (rendered inside web components)
    "[class*='displayAd']",
    "[class*='display-ads']",
    "[class*='ad-banner']",
    // Pandora's display units (traceable source: Pandora's own container -
    // div.region-adBanner.region-adBanner--active[data-qa=display_ad_container_N]
    // holding a first-party displayAdFrame iframe, 300x600 beside Now Playing;
    // report 2026-09-12). Camel-case "adBanner" is not "ad-banner".
    "[class*='adBanner']",
    "[data-qa^='display_ad_container']",
    "[id*='ad_bnr']",
    "[id*='ad_rect']",
    "[id*='ad-slot']",
    "[id^='div-gpt']",
    // filezilla-project.org house ad slots (traceable source: FileZilla site):
    // a 728x90 leaderboard in div.TopAd > div (the .TopAd itself is the
    // page-wide band around it), 130x100 tiles in #leftad / #rightad.
    ".TopAd > div",
    "#leftad",
    "#rightad",
    // reuters.com's banner for LSEG Workspace (B-719, 2026-12-28, a report from an article on an iPhone: a picture of 402x117
    // among the story's ad slots, bare). Traceable source: the site's own module for it, `workspace-article-banner`, in a link
    // out to lseg.com, another company's paid product.
    "a[href*='lseg.com'] > [class*='workspace-article-banner']",
    // Wunderkind / BounceX VPAID video ad (bx-*), seen in CNN ad-slot-header
    "[class*='bx-vpaid']",
    "[class*='bx-creative']",
  ];
  // ONE QUERY FOR MANY SELECTORS, GROUPED (2026-11-27, the survey's profile, B-601). A list of 90 selectors joined by commas is
  // tried in full against every element of the page: 15 to 20 ms a look on a page of 6000 elements in Firefox. Most of them
  // share a first test that most elements fail, so they are grouped under it with :is(): the 48 frame selectors under `iframe`
  // (one tag test for an element that is no frame), the class selectors with "ad" in their text under `[class*='ad' i]`, the
  // other class selectors under `[class]`, the id selectors under `[id]`. The grouped query matches exactly the elements the
  // plain list matches, in the same order (tests/platforms.test.mjs holds the two to each other); measured, 4 to 6 ms in place
  // of 11 to 15 on cbssports.com and 9 to 11 in place of 16 to 18 on yahoo.com. A browser that does not know :is() or the `i`
  // flag throws on the first try and gets the plain list. The names in SLOT_SELECTORS and the rule names made from them do not
  // change: only the search is grouped.
  function splitSelectors(sel) {
    var out = [], depth = 0, quote = "", cur = "";
    for (var i = 0; i < sel.length; i++) {
      var ch = sel.charAt(i);
      if (quote) { if (ch === quote) quote = ""; cur += ch; continue; }
      if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
      if (ch === "(" || ch === "[") depth++; else if (ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  var RX_CLASS_HAS = /^\[class\*='([^']+)'\]$/, RX_ID_HAS = /^\[id[*^]='[^']+'\]$/, RX_TAGGED = /^(iframe|div)((?:\[[^\]]+\]|\.[A-Za-z0-9_-]+)+)$/;
  function groupedQuery(list) {
    var plain = list.join(",");
    try {
      var parts = [];
      list.forEach(function (x) { splitSelectors(x).forEach(function (y) { parts.push(y); }); });
      var ad = [], cls = [], ids = [], rest = [], tags = {}, tagOrder = [];
      parts.forEach(function (x) {
        var m = RX_CLASS_HAS.exec(x);
        if (m) { (/ad/i.test(m[1]) ? ad : cls).push(x); return; }
        if (RX_ID_HAS.test(x)) { ids.push(x); return; }
        m = RX_TAGGED.exec(x);
        if (m) { if (!tags[m[1]]) { tags[m[1]] = []; tagOrder.push(m[1]); } tags[m[1]].push(m[2]); return; }
        rest.push(x);
      });
      var out = rest.slice();
      tagOrder.forEach(function (t) { out.push(tags[t].length > 1 ? t + ":is(" + tags[t].join(",") + ")" : t + tags[t][0]); });
      if (ad.length > 1) out.push("[class*='ad' i]:is(" + ad.join(",") + ")"); else out = out.concat(ad);
      if (cls.length > 1) out.push("[class]:is(" + cls.join(",") + ")"); else out = out.concat(cls);
      if (ids.length > 1) out.push("[id]:is(" + ids.join(",") + ")"); else out = out.concat(ids);
      var q = out.join(",");
      document.querySelector(plain);   // a list with a selector the browser refuses stays the plain list, and fails as it did
      document.querySelector(q);
      return q;
    } catch (e) { return plain; }
  }
  PV.groupedQuery = groupedQuery;   // tests
  var SLOT_QUERY = groupedQuery(SLOT_SELECTORS);
  // The paid items of recommendation feeds (collectTargets): the item's own class, and the host its paid links go through.
  var PAID_ITEMS = [
    { item: ".mgline", host: "mgid.com", why: "mgid-item: MGID's own click address on the item" },
    { item: ".rc-item", host: "revcontent.com", why: "revcontent-item: Revcontent's own click address on the item" },
    // `box` names the network's widget where it has a cover of its own (an ad-stack entry): its items are named only when the
    // widget is page-sized and so gets none.
    { item: ".zergentity", host: "zergnet.com", box: "[id^='zergnet-widget']", why: "zergnet-item: ZergNet's own click address on the item" },
  ];
  var PAID_ITEM_QUERY = PAID_ITEMS.map(function (x) { return x.item; }).join(",");

  // AD STACKS - the banner analogue of the video player families: mid-size
  // publishers don't call GPT themselves, they run an ad-management wrapper
  // that owns the slot elements, and each wrapper has stable markers. A
  // matched element is covered as "ad-stack: <name>" so a report names the
  // stack, not a bare class. Each entry's markers are the vendor's documented
  // tags (traceable source: the vendor). Wrapper slots are usually EMPTY
  // placeholders until filled - only a slot with rendered content (an
  // iframe/img/video/canvas/link inside, at a real size) is covered.
  var AD_STACKS = [
    { stack: "Mediavine", sel: ".mv-ad-box" },
    { stack: "Raptive (AdThrive)", sel: ".adthrive-ad, [id^='AdThrive_']" },
    { stack: "Ezoic", sel: "[id^='ezoic-pub-ad-placeholder-'], .ezoic-ad" },
    { stack: "Opti Digital", sel: ".opd_adsticky" },   // soapcentral.com (B-689): its floating unit, div#opd_sticky_<slot>, fixed over the story, 120x240 on a phone
    { stack: "Playwire", sel: "[data-pw-desk], [data-pw-mobi]" },
    { stack: "Freestar", sel: "[data-freestar-ad], [id^='freestar-']" },
    { stack: "AMP", sel: "amp-ad" },   // alternet.org (B-709, 2026-12-26): AMP's own tag for an ad, of any ad network, 320x50 and 336x280 there
    // Freestar's "flying carpet" (B-700, 2026-12-26, a report from themirror.com on an iPhone; the markup is in its published code):
    // the ad is a fixed box that stands still behind the page and shows through a window of 300x500 in the story, which has
    // clip-path: inset(0). The window is the ad's place, whatever size the ad behind it is, and is covered whole.
    { stack: "Freestar (flying carpet)", sel: ".fs-flying-carpet-v3-content", whole: true },
    { stack: "Celtra (interscroller)", sel: ".celtra-unit-wrapper .celtra-clipper", whole: true },   // theguardian.com (B-712), see celtraScroller
    { stack: "Snigel (AdEngine)", sel: "[id^='adngin-'], [class*='adngin-']" },
    { stack: "Publift (Fuse)", sel: "[data-fuse]" },
    { stack: "Hashtag Labs", sel: ".htl-ad" },
    { stack: "Sharethrough", sel: "[data-str-native-key]" },
    { stack: "MGID", sel: "[id*='ScriptRootC']" },
    { stack: "Revcontent", sel: "[id^='rcjsload_'], [data-rc-widget]" },
    { stack: "Carbon", sel: "#carbonads" },
    { stack: "BuySellAds", sel: "[id^='bsa-zone_'], .bsa-cpc, .bsa_it_ad" },
    { stack: "EthicalAds", sel: "[data-ea-publisher]" },
    // The ad platform survey of 2026-11-27 (headless Firefox as a phone and as a computer over some 170 sites: each entry names
    // the site its markers were read on).
    { stack: "Polar (MediaVoice)", sel: ".mediavoice-native-ad, [data-mediavoice-render-injection-id]" },   // cnbc.com: a paid post in the home page's river, its own "Paid Post For" line under it
    { stack: "Future (Bordeaux)", sel: ".bordeaux-filled-slot" },   // pcgamer.com: Future's own ad system; a sponsored card is a Google ad drawn into the page beside its frame, 424x297
    { stack: "ZergNet", sel: "[id^='zergnet-widget']" },   // tmz.com: a box of paid links 408x604 under the story, its own "Powered by ZergNet" line, every link to zergnet.com
    { stack: "OpenWeb", sel: "[data-openweb-ad]" },   // nypost.com: OpenWeb's (Spot.IM's) ad unit in the story, 420x300, its frames with no address
    { stack: "Nativo", sel: "[data-ntv-id]" },   // thehill.com (div.ntv-rr 400x139 in the story, links through jadserve.postrelease.com) and chicagotribune.com (article.ntv-rail 300x355 in the side column, links that open through Nativo's script): Nativo's own attribute on its paid unit, each with its "Sponsored Content" line
    { stack: "Amazon (APE)", sel: "[id^='ape_'][id$='_placement']" },   // imdb.com (B-637, 2026-11-28, a report from a phone: the banner fixed to the bottom, 320x50, stood bare): the placement of Amazon's own ad system, id ape_<slot>_placement, around a frame it labels "Sponsored Content"
    { stack: "Seznam SSP", sel: ".ssp-advert" },   // seznam.cz: the slot of Seznam's own ad system, links to ssp.seznam.cz
    { stack: "VDO.AI", sel: "vdo.vdo_video_unit, [id^='_vdo_ads_player']" },   // news18.com: VDO.AI's floating ad player (its own element `vdo`, id _vdo_ads_player_ai_<n>), 256x192 fixed
    { stack: "Dable", sel: "[id^='dablewidget_']" },   // Dable's widget (its published code: div id dablewidget_<id> data-widget_id); not seen on a walk
    { stack: "popIn", sel: "._popIn_recommend" },   // popIn's widget (its published code); not seen on a walk
    { stack: "Engageya", sel: "[id^='ENGAGEYA_WIDGET']" },   // Engageya's widget (its published code); not seen on a walk
    { stack: "Begun", sel: "[id^='begun_block_']" },   // rambler.ru: Rambler's ad system (Begun), eight blocks 970x240 and 300x600, each a frame from imgredirect.rambler.ru
    { stack: "AdFox", sel: "[id^='adfox_']" },   // ria.ru: AdFox's container (its published code: div id adfox_<n>), 300x600, a picture that links through yandex.ru/adfox
    { stack: "NetEase", sel: ".mod_js_ad" },   // 163.com: NetEase's own ad module (data-adid, its own ad label beside it), 1200x125, 860x125, 300x250
    { stack: "Tencent", sel: ".gdt-ad-container, .banner_ad-item, .ad-cell-common" },   // Tencent's ad network container (163.com: div.gdt-ad-container data-placementid) and the paid cells of qq.com (1229x79 and 389x60, each with its own ad label)
    { stack: "Stroeer", sel: ".sdgSlotContainer" },   // t-online.de: Stroeer's slot container; seen empty behind the consent wall, not seen filled
    { stack: "Sina", sel: "ins.sinaads" },   // sina.com.cn: Sina's own ad tag (ins.sinaads data-ad-pdps), 25 units on the home page from 1000x97 to 340x26 text lines
    { stack: "Yandex", sel: "[id^='yandex_rtb_']" },   // Yandex's ad block container (its published code: div id yandex_rtb_R-A-<n>-<m>); not seen on a walk
    { stack: "Kevel", sel: "div[id^='azk']" },   // Kevel (Adzerk): its ad div (id azk<n>); from its published code
    { stack: "Venatus", sel: ".vm-placement" },   // Venatus: its placement div; from its published code
    { stack: "AdPushup", sel: "._ap_apex_ad" },   // AdPushup: its ad div; from its published code
    { stack: "Monumetric", sel: "div[id^='mmt-']" },   // Monumetric: its ad div (id mmt-<uuid>); from its published code
  ];
  var STACK_QUERY = groupedQuery(AD_STACKS.map(function (a) { return a.sel; }));

  // RULE UPDATES (0.9.0, src/rules-pack.js): with "Get ad cover updates" on, a signed rule file the background has verified and
  // stored joins the packaged rules here, and so do the person's own rules (pv:rules:mine), which an update never writes and which
  // always win. Data only: a selector from a file goes to querySelectorAll / matches / closest and nowhere else, a word is compared
  // with a label's text, a hostname with this page's. Each selector is tried once on an empty fragment first; one this browser
  // refuses is dropped alone. The packaged lists are kept (BASE_*) so the rules can be put back as they came.
  var BASE_SLOTS = SLOT_SELECTORS.slice(), BASE_STACKS = AD_STACKS.map(function (a) { return { stack: a.stack, sel: a.sel }; });
  var UPD = { badge: Object.create(null), section: Object.create(null), noAds: [], labelOff: [], sites: [], kill: Object.create(null) };
  var updSlow = 0;   // passes in a row in which the update's site entries took too long: after three they are dropped on this page
  function selLive(sel) { try { document.createDocumentFragment().querySelector(sel); return true; } catch (e) { return false; } }
  PV.rulesInfo = { serial: "", own: false, dropped: [] };
  PV.applyRules = function (update, mine) {
    var RP = PV.rulesPack;
    if (!RP) return;
    var eff = RP.effective({ slots: BASE_SLOTS, stacks: BASE_STACKS }, update ? update.display : null, mine || null), dropped = [];
    var live = function (sel) { if (selLive(sel)) return true; dropped.push(sel); return false; };
    SLOT_SELECTORS.length = 0; eff.slots.forEach(function (x) { if (live(x)) SLOT_SELECTORS.push(x); });
    AD_STACKS.length = 0; eff.stacks.forEach(function (x) { if (live(x.sel)) AD_STACKS.push(x); });
    SLOT_QUERY = groupedQuery(SLOT_SELECTORS); STACK_QUERY = groupedQuery(AD_STACKS.map(function (a) { return a.sel; }));
    eff.sites.forEach(function (st) {
      st.cover = st.cover.filter(live); st.never = st.never.filter(live);
      if (st.closest && !live(st.closest)) { st.cover = []; }
      if (st.text && !live(st.text.sel)) { st.cover = []; }
    });
    UPD = { badge: eff.badge, section: eff.section, noAds: eff.noAds, labelOff: eff.labelOff, sites: eff.sites, kill: eff.kill };
    updSlow = 0;
    PV.rulesInfo = { serial: update ? update.serial : "", own: !!mine, dropped: dropped };
  };
  // What is in storage, as a page may use it: nothing of the download while the switch is off (the packaged rules alone, with the
  // person's own), nothing that fails the schema or the version check.
  PV.applyRulesFromStore = function (switchOn, held, mine, version) {
    var RP = PV.rulesPack;
    if (!RP) return;
    var upd = RP.fromStore(held, version, switchOn), own = mine ? RP.validateMine(mine) : null;
    PV.applyRules(upd, own && own.ok ? own.display : null);
  };
  function updHost(list) { return list.length ? PV.rulesPack.hostIn(location.hostname, list) : false; }
  function updSites() { return UPD.sites.filter(function (st) { return PV.rulesPack.hostIn(location.hostname, st.hosts); }); }
  function stackMatch(el) {
    for (var i = 0; i < AD_STACKS.length; i++) { try { if (el.matches(AD_STACKS[i].sel)) return AD_STACKS[i].stack; } catch (e) {} }
    return null;
  }
  // A wrapper's slot with something rendered in it (filled), at a real size.
  function stackFilled(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 60 || r.height < 40) return false;
    if (/celtra-clipper/.test(PV.classStr(el)) && !celtraScroller(el)) return false;
    if (el.querySelector("iframe,img,video,canvas,ins,a,svg")) return true;
    // between two ads the carpet's slot is empty for a moment; Google's mark on it says an ad was served there (B-700)
    return /fs-flying-carpet-v3-content/.test(PV.classStr(el)) && !!el.querySelector("[data-google-query-id]");
  }
  // The stack whose markers are on the page (first in order) - for reports.
  var stackAt = 0, stackName = null;
  PV.adStackHere = function () {
    if (Date.now() - stackAt < 2000) return stackName;
    stackAt = Date.now(); stackName = null;
    for (var i = 0; i < AD_STACKS.length; i++) { try { if (document.querySelector(AD_STACKS[i].sel)) { stackName = AD_STACKS[i].stack; break; } } catch (e) {} }
    return stackName;
  };

  // Facebook "Sponsored" detector. Returns the signal name or "". Scoped to the
  // post's header region (everything above the story body) so a comment or
  // caption containing the word never counts.
  var FB_INVIS = /[\u034F\u200B-\u200D\u2060\uFEFF\u00AD]/g;
  function fbVisible(el) {
    var cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.fontSize) === 0 || cs.opacity === "0") return false;
    if (cs.position === "absolute" && (parseFloat(cs.left) < -1000 || parseFloat(cs.top) < -1000 || cs.clipPath === "inset(50%)" || cs.width === "1px")) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    return true;
  }
  // Primary detector: any small element in the post's top band (where the
  // name / time / label row lives) whose visible text, once Facebook's
  // invisible joiners are removed, is exactly "Ad" or "Sponsored". Independent
  // of headings, roles or class names. Returns the element or null.
  var FB_BLANK = /[͏​-‍⁠﻿­ \s·.]/g;   // joiners, nbsp, the " · " separator
  function fbLabelElement(post) {
    var top = post.getBoundingClientRect().top, n = 0, i, el, r;
    // (1) Measured 2026-08-28 (Verizon, Litter-Robot, Fios, NYT, Prked): the
    // ad label is NOT in the DOM text. The header's time/label slot is an <a>
    // whose only text is U+2060 (word joiner); the visible "Ad" is painted by
    // CSS/SVG. Organic posts put a real timestamp there ("1͏3͏h").
    // So: a header link with visible size but no visible characters = ad label.
    var links = post.querySelectorAll("a");
    // An ad's label link REPLACES the timestamp. If any header link outside
    // the name heading has a digit in its visible text ("13h", "August 20 at
    // 6:54 PM", "Yesterday at 9:12"), this is an organic post - stop here.
    // (Reported 2026-08-28: without this, 10+ organic posts in a row veiled.)
    for (i = 0; i < links.length && i < 60; i++) {
      el = links[i]; r = el.getBoundingClientRect();
      if (r.height <= 0 || r.top - top > 160 || r.top - top < -50) continue;
      if (el.closest("h2,h3,h4,strong")) continue;
      if (/\d/.test((el.textContent || "").replace(FB_INVIS, ""))) return null;
    }
    for (i = 0; i < links.length && n < 600; i++, n++) {
      el = links[i];
      r = el.getBoundingClientRect();
      // Measured (Hulu, Verizon): the label link is ~45x17, text = U+2060,
      // no aria-label, href = the post permalink query, and the "Ad" glyphs
      // are SVG INSIDE the link. Icon-only links (avatar 40x40, "Hide post"
      // 36x36) are square and carry an aria-label; the timestamp link has
      // real text. So: blank text + text-shaped box + no aria-label + no media.
      if (r.width < 16 || r.height < 8 || r.width > 160 || r.height > 30 || r.top - top > 160 || r.top - top < -50) continue;
      if (r.width / r.height < 1.5) continue;                          // square = icon
      var raw = el.textContent || "";
      if (raw.replace(FB_BLANK, "") !== "") continue;                  // has visible characters
      // Measured 2026-08-28 across 5 ads + 2 organic posts: timestamps are
      // ALSO svg glyphs now, with a truly EMPTY link text. The ad label link
      // is the one whose text is a U+2060 word joiner. Empty = timestamp.
      if (raw.indexOf("⁠") < 0) continue;
      if (el.getAttribute("aria-label")) continue;                     // icon buttons/links are labelled
      if (el.querySelector("img,video,canvas")) continue;              // avatar / thumbnail links
      if (!fbVisible(el)) continue;
      var pc = fbPseudoText(el);
      if (pc && !/^(ad|sponsored)$/i.test(pc)) continue;               // painted text says something else
      return el;
    }
    // (2) pseudo-element or SVG text that literally says Ad / Sponsored
    var cands = post.querySelectorAll("a,span,div,text");
    for (i = 0; i < cands.length && n < 1500; i++, n++) {
      el = cands[i];
      r = el.getBoundingClientRect();
      if (r.height <= 0 || r.top - top > 160 || r.top - top < -50) continue;
      var t = el.tagName === "text" ? (el.textContent || "").replace(FB_INVIS, "").trim() : fbPseudoText(el);
      if (t && /^(ad|sponsored)$/i.test(t) && fbVisible(el)) return el;
    }
    // (3) plain / joiner-scrambled text label. Reported 2026-08-29 (Verizon):
    // the label text is now "⁠-͏-͏-͏A͏-͏d͏-" -
    // HYPHENS interleaved with the joiners (drawn invisibly). Keep letters only.
    var els = post.querySelectorAll("span,div,a,b");
    for (var i = 0; i < els.length && n < 900; i++, n++) {
      var el = els[i];
      if (el.childElementCount > 24) continue;   // one span per glyph/filler is 2-20 children
      var t = (el.textContent || "").replace(FB_INVIS, "").replace(/[^a-z]/gi, "");
      if (t.length > 9 || !/^(ad|sponsored)$/i.test(t)) continue;
      var r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0 || r.top - top > 160 || r.top - top < -50) continue;
      if (!fbVisible(el)) continue;
      return el;
    }
    return null;
  }
  function fbPseudoText(el) {
    try {
      var a = getComputedStyle(el, "::after").content, b = getComputedStyle(el, "::before").content;
      var pick = function (c) { return (c && c !== "none" && c !== "normal") ? c.replace(/^["']|["']$/g, "").replace(FB_INVIS, "").trim() : ""; };
      return pick(a) || pick(b);
    } catch (e) { return ""; }
  }
  PV.fbLabelElement = fbLabelElement;
  function fbSponsoredSignal(post) {
    try {
      var lab = fbLabelElement(post);
      if (lab) return { why: "label-" + lab.textContent.replace(FB_INVIS, "").trim().toLowerCase(), el: lab };
      var link = post.querySelector('a[href*="/ads/about"],a[href*="ads/about/"],a[href*="ad_preferences"]');
      if (link) return { why: "ads-about-link", el: link };
      var la = post.querySelectorAll("[aria-label]");
      for (var i = 0; i < la.length; i++) if (/^(sponsored|ad)$/i.test((la[i].getAttribute("aria-label") || "").trim())) return { why: "aria-label", el: la[i] };
      // header = the post's first h2/h3/h4 block's enclosing row(s); fall back
      // to the first 3 element rows of the post.
      // header row = climb from the name heading until the next ancestor is
      // the story body (tall, or contains the message) - measured: the
      // "13h ·" / "Sponsored" line joins the name 4 levels up, body at 8.
      var hdr = post.querySelector("h2,h3,h4"), scope = hdr || post;
      while (hdr && scope.parentElement && scope.parentElement !== post) {
        var pa = scope.parentElement;
        if (pa.getBoundingClientRect().height > 90 || pa.querySelector('[data-ad-rendering-role="story_message"],[data-ad-preview="message"]')) break;
        scope = pa;
      }
      var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT), n, buf = "", count = 0;
      while ((n = walker.nextNode()) && count++ < 400) {
        var el = n.parentElement; if (!el) continue;
        if (el.closest("h2,h3,h4,strong")) continue;   // the name itself
        var cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.fontSize) === 0 || cs.opacity === "0") continue;
        if (cs.position === "absolute" && (parseFloat(cs.left) < -1000 || parseFloat(cs.top) < -1000 || cs.clipPath === "inset(50%)" || cs.width === "1px")) continue;
        if (el.getAttribute("aria-hidden") === "true") continue;
        buf += n.nodeValue;
      }
      // Facebook interleaves invisible joiners (U+034F, zero-width chars)
      // between glyphs: "A͏d". Drop those first so they never split a word.
      buf = buf.replace(/[͏​-‍⁠﻿­]/g, "");
      var words = buf.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
      for (var w = 0; w < words.length; w++) {
        var word = words[w];
        if (word === "sponsored") return { why: "label", el: scope };
        // Video / Reels-style ads say "Ad" instead (reported: HBO video ad,
        // header "Ad", CTA "Subscribe"). Header scope only, so a post body
        // that mentions an ad never counts.
        if (word === "ad" && words.length <= 12) return { why: "label-ad", el: scope };
        if (word.length >= 9 && word.length <= 10 && word.split("").sort().join("") === "denoopsrss") return { why: "label-scrambled", el: scope };
      }
      // letters split across spans without spaces: check the run
      var run = buf.toLowerCase().replace(/[^a-z]/g, "");
      if (run.length <= 40 && run.indexOf("sponsored") >= 0) return { why: "label-split", el: scope };
      if (run.length <= 12 && /^ad/.test(run)) return { why: "label-ad-split", el: scope };
    } catch (e) {}
    return null;
  }
  // Smallest ancestor of `from` (within `post`) whose subtree holds exactly one
  // profile name and the story body; null if none. Keeps a cover to one post.
  function fbSinglePost(post, from) {
    var NAME = '[data-ad-rendering-role="profile_name"]', BODY = '[data-ad-rendering-role="story_message"],[data-ad-preview="message"],[data-ad-rendering-role="image"],[data-ad-rendering-role="title"]';
    var names = post.querySelectorAll(NAME).length;
    if (names <= 1) return post;
    var el = from, d = 0;
    while (el && el !== post && d++ < 24) {
      var n = el.querySelectorAll(NAME).length;
      if (n > 1) return null;
      if (n === 1 && el.querySelector(BODY) && el.getBoundingClientRect().height >= 120) return el;
      el = el.parentElement;
    }
    return null;
  }

  // The Follow button in a Facebook post's header: an element with no children whose visible text is exactly "Follow" or "Join",
  // on the line of the post's first name (the page that posted). Returns the element or null.
  function fbFollowButton(post) {
    var name = post.querySelector('[data-ad-rendering-role="profile_name"], h2, h3, h4');
    if (!name) return null;
    var nr = name.getBoundingClientRect(); if (nr.height <= 0) return null;
    var cands = post.querySelectorAll("span,div[role=button],a[role=button]");
    for (var i = 0; i < cands.length && i < 400; i++) {
      var el = cands[i];
      if (el.children.length) continue;
      var t = (el.textContent || "").replace(FB_INVIS, "").trim();
      if (t !== "Follow" && t !== "Join") continue;   // Join: a group Facebook suggests (2026-11-11, asked for it with the suggested posts)
      var r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0 || r.width > 160) continue;
      if (r.bottom < nr.top - 12 || r.top > nr.bottom + 12) continue;   // not on the name's line
      if (!fbVisible(el)) continue;
      return el;
    }
    return null;
  }

  // Who posted, as a key that is the same on every post of that page: the path of the link on the post's first name
  // ("/forbes", "/groups/123", "id:123" for profile.php). "" when the header has no such link.
  function fbPageKey(post) {
    try {
      var name = post.querySelector('[data-ad-rendering-role="profile_name"], h2, h3, h4');
      if (!name) return (post.closest && post.closest("#screen-root")) ? fbmKey(post) : "";   // the mobile layout: the name is the key
      var a = name.querySelector("a[href]") || (name.closest && name.closest("a[href]"));
      if (!a) return "";
      var u = new URL(a.getAttribute("href"), location.href);
      if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return "";
      var p = u.pathname.replace(/\/+$/, "").toLowerCase();
      if (p === "/profile.php") { var id = u.searchParams.get("id"); return id ? "id:" + id : ""; }
      var g = /^\/groups\/[^\/]+/.exec(p); if (g) return g[0];
      var pe = /^\/people\/[^\/]+\/[^\/]+/.exec(p); if (pe) return pe[0];
      return /^\/[^\/]+$/.test(p) ? p : "";
    } catch (e) { return ""; }
  }
  PV.fbPageKey = fbPageKey;
  // A post with no button is never covered because another post of the same name carried Follow (2026-11-23, decided by the owner;
  // the rule of 2026-11-16 is removed in both layouts). It covered posts that showed no reason, a friend's among them. A suggested
  // post is one that carries Facebook's Follow or Join itself, or the pair Interested and Not interested. The two lists the
  // rule kept in this browser are removed.
  try { chrome.storage.local.remove(["pv:fb:follow-seen", "pv:fb:follow-seen:2", "pv:fb:followed"]); } catch (eOld) {}

  // Facebook's mobile layout: the feed item around an element, the ancestor whose parent holds many items and is several screens
  // tall (the feed itself). null when there is no such parent within 14 levels.
  var fbmFeed = null;   // the feed found last, so the walk below measures nothing for a post inside it
  // Facebook's home feed, the one place Facebook chooses what comes next (2026-11-22, a report on 0.9.64: a news page the person
  // opened was covered, its header and its posts). A page, a group or a search the person opened is theirs to read.
  function fbHome() { var p = location.pathname; return p === "/" || p === "/home.php"; }
  function fbmPost(el) {
    if (fbmFeed && fbmFeed.isConnected && fbmFeed.contains(el) && fbmFeed !== el) {
      var m = el; while (m.parentElement && m.parentElement !== fbmFeed) m = m.parentElement;
      return m.parentElement === fbmFeed ? m : null;
    }
    var n = el;
    for (var d = 0; d < 14 && n && n.parentElement; d++) {
      var p = n.parentElement;
      if (p.id === "screen-root" || p === document.body) return null;
      if (p.children.length >= 5 && p.getBoundingClientRect().height >= innerHeight * 2) { fbmFeed = p; return n; }
      n = p;
    }
    return null;
  }

  // Facebook's mobile layout, the Reels pages: the reel an element is in, the child of the pager that snaps a screen at a time
  // (class vscroller-snap, read from the reports of 2026-11-22: the pager is one screen tall and held 40 to 81 reels, each as
  // tall as the pager). null anywhere else, so a tall post of the feed is never taken for one.
  function fbmReel(el) {
    var sc = null;
    try { sc = el.closest(".vscroller-snap"); } catch (e) {}
    if (!sc || !sc.closest("#screen-root")) return null;
    var n = el; while (n.parentElement && n.parentElement !== sc) n = n.parentElement;
    if (n.parentElement !== sc || n === el) return null;
    var r = n.getBoundingClientRect(), s = sc.getBoundingClientRect();
    if (s.height > innerHeight * 1.1) return null;
    return r.height >= innerHeight * 0.6 && r.height <= innerHeight * 1.1 && r.width >= innerWidth * 0.8 ? n : null;
  }

  // Facebook's mobile layout, the story viewer (2026-12-09, a report from Safari on an iPhone, 0.9.133: a story labelled Sponsored
  // was covered in part, by the general label rule, whose unit stops at a third of the screen). The viewer shows one story as
  // tall and as wide as the screen at an address under /stories/; the unit is the nearest block around the label that fills the
  // screen. null at any other address, and null when no block around the label is that size.
  function fbmStory(el) {
    // 2026-12-29, a report from Safari on an iPhone (0.9.142): a story labelled Sponsored had a cover on its header alone, made
    // by the general label rule. The report did not carry the address. So the viewer is also known by the page itself: a page of
    // the mobile layout that is one screen tall and is not the pager of the reels, with the label in the top band of the block.
    var byPath = /^\/stories\//.test(location.pathname);
    var root = document.getElementById("screen-root"), n = el.parentElement;
    if (!root || !root.contains(el)) return null;
    if (!byPath) {
      try { var sh = document.documentElement.scrollHeight; if (!(sh > 0) || sh > innerHeight * 1.1 || el.closest(".vscroller-snap")) return null; } catch (e) { return null; }
    }
    while (n && n !== root) {
      var r = n.getBoundingClientRect();
      if (r.width >= innerWidth * 0.8 && r.height >= innerHeight * 0.6) {
        if (r.height > innerHeight * 1.1) return null;
        if (!byPath && el.getBoundingClientRect().top - r.top > 150) return null;
        n.__prismStory = true;   // covers.js: openings over the viewer's own next, previous and close
        return n;
      }
      n = n.parentElement;
    }
    return null;
  }

  // Facebook's mobile layout: inside a row that scrolls sideways (the story bar, a row of reels), the tile an element is in, the
  // child of the row; the post itself when the element is in no such row; null when the row holds it some other way.
  function fbmTile(el, post) {
    var sc = null;
    try { sc = el.closest('[data-is-h-scrollable="true"], .hscroller'); } catch (e) {}
    if (!sc || !post.contains(sc)) return post;
    var n = el; while (n.parentElement && n.parentElement !== sc) n = n.parentElement;
    return n.parentElement === sc && n !== el ? n : null;
  }
  function fbmTileOk(tile) { var r = tile.getBoundingClientRect(); return r.width >= 60 && r.height >= 60 && r.width <= innerWidth * 0.9; }

  // Facebook's mobile layout: who posted, as a key. The layout has no link on the name, so the key is the name itself: the first
  // pressable leaf in the post's top band ("m:gizmodo"). "" when there is none.
  function fbmKey(post, out) {
    try {
      var pr = post.getBoundingClientRect(), c = post.querySelectorAll("span[data-action-id]");
      for (var i = 0; i < c.length && i < 40; i++) {
        var el = c[i]; if (el.children.length) continue;
        var t = (el.textContent || "").replace(FB_INVIS, "").replace(/[\u200E\u200F\u202A-\u202E]/g, "").replace(/\s+/g, " ").trim();
        if (!t || t.length > 80 || /^(Follow|Join|Ad|Sponsored)$/.test(t) || !/[A-Za-z0-9]/.test(t)) continue;
        var r = el.getBoundingClientRect();
        if (r.height <= 0 || r.top - pr.top > 150) return "";
        if (out) out.el = el;
        return "m:" + t.toLowerCase();
      }
    } catch (e) {}
    return "";
  }

  // The pair of buttons Facebook puts on a group it suggests: one element that reads exactly "Interested" and one that reads
  // exactly "Not interested", on one line (report 2026-11-12: such a post has no Join button, so it came through). Both must
  // be there: one word alone could be a post's own text. Returns the first of the pair or null.
  function fbInterestPair(post) {
    var cands = post.querySelectorAll("span,div[role=button],a[role=button]"), yes = [], no = [];
    for (var i = 0; i < cands.length && i < 600; i++) {
      var el = cands[i];
      if (el.children.length) continue;
      var t = (el.textContent || "").replace(FB_INVIS, "").trim();
      if (t !== "Interested" && t !== "Not interested") continue;
      var r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0 || r.width > 260 || !fbVisible(el)) continue;
      (t === "Interested" ? yes : no).push({ el: el, mid: (r.top + r.bottom) / 2 });
    }
    for (var a = 0; a < yes.length; a++) for (var b = 0; b < no.length; b++) if (Math.abs(yes[a].mid - no[b].mid) <= 24) return yes[a].el;
    return null;
  }

  // "Promoted" joined 2026-09-12 (LinkedIn feed: a promoted post's header
  // reads "Promoted" beside the follower count; X's older layout and Reddit
  // say the same) - trusted on its own like "Sponsored": a lone leaf reading
  // exactly "Promoted" is the platform's disclosure, not content.
  var BADGE = /^(ad|ads|advertisement|sponsored|promoted|ad\s*\d+\s*of\s*\d+)$/i;
  // Bare "ad"/"ads" is ambiguous - real ad badges carry an ad-labelish class,
  // but content metadata (MSN tiles have a subtitle "ad") does not. Require the
  // class for bare matches; "Advertisement"/"Sponsored"/"Ad N of M" are trusted
  // on their own.
  var AD_LABEL_CLS = /ad-?label|ad-?slug|adchoic|ad-?badge|ad-?tag|sponsor|display-?ad/i;
  // Section headers of native "sponsored content" blocks (Taboola/Outbrain and
  // house equivalents). A definite ad signal: cover the whole widget.
  var SECTION_AD = /^(paid partner content|paid content|paid partner|promoted stories|sponsored stories|promoted content|recommended by|from around the web)$/i;
  // Hosts where the generic "Sponsored"/"Ad" label walker is OFF: the label
  // marks SHOPPING content (Amazon tags in-results sponsored PRODUCTS "Sponsored"),
  // not an ad unit, and covering it buries the products the user is browsing.
  // The true ad-network slot selectors (amazon-adsystem iframes, etc.) still run,
  // so real ad banners are still veiled - just not sponsored product tiles.
  // PROMOTED ITEMS (pv:ui.promotedVeil, 2026-11-27, decided: they stay covered, and the person can leave them in view for all
  // sites or for one site, as with suggested posts and AI-made items). A promoted item is an item of the site's own list or
  // feed that the site itself labels as promoted or sponsored: a product a seller paid a shop to place, a promoted post in a
  // feed. The sites named are the ones where a rule reads that label: the shops where the survey of 2026-11-27 saw it read and
  // the product covered (B-606), and the feeds with a rule of their own or a label the label search reads. The setting holds
  // for the covers whose reason is in PROMOTED_WHY and for no other: the site's ad frames, its sections of paid content and its
  // video ads are not this setting's and stay covered. On unless switched off.
  var PROMOTED_HOSTS = /(^|\.)((walmart|bestbuy|newegg|linkedin|facebook|instagram|reddit|x|twitter)\.com|amazon\.[a-z]{2,3}(\.[a-z]{2})?)$/i;
  var PROMOTED_WHY = /^(facebook-sponsored|x-promoted|instagram-label|instagram-ad-link|reddit:shreddit-ad-post|badge-label: (sponsored|promoted)$)/i;
  PV.promotedHost = function (h) { return PROMOTED_HOSTS.test(h || location.hostname); };
  // Amazon (2026-11-27, decided: the setting for paid promotions holds there too). Until then the label search was off on Amazon
  // whole, so its sponsored products stood in view. Now the search runs there for the one word "Sponsored" and nothing else,
  // and the setting decides; with the setting off the search does not run there at all, as before.
  var LABEL_WALKER_OFF = /(^|\.)amazon\.[a-z]{2,3}(\.[a-z]{2})?$/i;

  // Hosts with no ad inventory, where no display cover is ever drawn. The
  // Azure portal (report 2026-11-09, portal.azure.com/#home, 0.7.275) names
  // its own row of Azure service tiles div.fxs-home-ad-container >
  // a.fxs-home-ad-link ("Microsoft Defender for Cloud"), which the generic
  // [class*='ad-container'] slot matched; the portal is a signed-in admin
  // console that serves no ads, so the whole page is left alone.
  var NO_ADS_HOSTS = /(^|\.)portal\.azure\.(com|us|cn)$/i;

  function hostIs(re) { return re.test(location.hostname); }

  // Hulu labels its home page's high-emphasis tile "ADVERTISEMENT" when it
  // promotes one of HULU'S OWN titles (report 2026-09-24: a Hulu show's
  // hero tile, the play button plays it on Hulu). That is the service's own
  // shelf, not an ad unit. The label counts only when the tile's action
  // leaves Hulu (a real sponsor's placement); a tile with no action, or one
  // that plays on Hulu, is house promotion and is left alone.
  function huluHousePromo(host) {
    if (!/(^|\.)hulu\.com$/i.test(location.hostname)) return false;
    var tile = null, n = host, d = 0;
    while (n && d < 6 && !tile) {
      var tid = n.getAttribute && n.getAttribute("data-testid") || "";
      if (/^high-emphasis-tile/.test(tid) && n.querySelector && n.querySelector('[data-testid="playback-action"]')) tile = n;
      n = n.parentElement; d++;
    }
    if (!tile) {
      // the label's own box sits beside the action, one or two levels up
      n = host; d = 0;
      while (n && d < 4 && !tile) { if (n.querySelector && n.querySelector('[data-testid^="high-emphasis-tile"]') && n.querySelector('[data-testid="playback-action"]')) tile = n; n = n.parentElement; d++; }
    }
    if (!tile) return false;
    var act = tile.querySelector('[data-testid="playback-action"]');
    var href = act && act.getAttribute && act.getAttribute("href") || "";
    if (!href || href.charAt(0) === "/" || href.charAt(0) === "#") return true;
    try { return /(^|\.)hulu\.com$/i.test(new URL(href, location.href).hostname); } catch (e) { return false; }
  }

  // ---------------------------------------------------------------- label -> unit
  // Walk up (across shadow boundaries) to the enclosing MSN feed card element.
  function enclosingCard(el) {
    var n = el, d = 0;
    while (n && d < 14) { if (n.tagName === "CS-RESPONSIVE-CARD") return n; n = PV.parentAcross(n); d++; }
    return null;
  }
  // The ad CARD is a shadow host: its offsetParent is often null, so a cover on
  // it falls back to OVERLAY mode, which drifts when the ad sits in an inner
  // scroller (MSN's article reader). Its light-DOM wrapper has a real
  // offsetParent, so covering THAT rides the page layout (parent mode) and stays
  // locked to the ad. Return the OUTERMOST such wrapper within a few hops.
  var MSN_AD_WRAP = /(^|\s)(responsive-views-ad-container|native-ad-container|views-linear-feed-native-ad-container|in-feed-native-card|linear-feed-ad-warpper|ad-slot-placeholder)(\s|$)/i;
  function msnAdWrap(el) {
    var n = el, d = 0, best = null;
    while (n && d < 10) { if (n.nodeType === 1 && n.parentElement && MSN_AD_WRAP.test(PV.classStr(n))) best = n; n = PV.parentAcross(n); d++; }
    return best;
  }
  // A component-feed ad CARD: a custom element (tag has a hyphen) that sits among
  // SAME-TAG sibling cards of comparable size - one item in a feed of many.
  // Siblings are read from the true parentNode (for MSN that is the parent
  // component's shadow root, where the peer cards actually live). Same tagName
  // means a card's own image+text are never mistaken for peers, and a lone row
  // wrapper is never mistaken for a card.
  function isFeedCard(el, r, cap) {
    // A card is a custom element (YouTube, MSN), an <article> / <li>, or a
    // role=listitem|article box (LinkedIn's feed: div[role=listitem] posts
    // in a div[role=list], 2026-09-12 - the promoted post is 918px tall on an
    // 867px window, past the size caps, so only the card path reaches it).
    if (!el.tagName) return false;
    var role = (el.getAttribute && el.getAttribute("role")) || "";
    var semantic = el.tagName === "ARTICLE" || role === "article" ||
      (el.tagName === "LI" && el.parentElement && /^(UL|OL)$/.test(el.parentElement.tagName)) ||
      (role === "listitem" && !!(el.closest && el.closest("[role='list']")));
    // A cell of a grid on a phone (B-611, 2026-11-27, a report from newegg.com's search in iOS Safari: the cover took a sponsored
    // product's text and left its photo). The product is a plain `div.grid-col` in `div.product-list` (display: grid), 440 x 351
    // on a 440-wide window: no tag or role names it a card, and it is past the label's area cap for a narrow window, so the cover
    // fell back to the text column beside the photo (`.goods-info`). On a narrow window, a plain element whose parent lays its
    // children out as a grid or a row, and that has two or more siblings of its own tag and class and about its size, is the card.
    // Amazon's search on a phone (B-612, the same day, a report on 0.9.97: the photo of a sponsored product stood bare beside the
    // cover): the item is `div.s-result-item[role=listitem]` 432 x 357 in `div.s-main-slot`, which has no role of a list, and
    // the items' classes differ (the paid one carries `AdHolder`); siblings that share the role of a list item count as like.
    var cell = false;
    if (el.tagName.indexOf("-") <= 0 && !semantic) {
      if (innerWidth > 700 || r.width < 200 || r.height < 100 || r.width > innerWidth || (r.width * r.height) > cap) return false;
      var gp = el.parentElement, cls = PV.classStr(el);
      if (!gp || (!cls && role !== "listitem") || gp.children.length < 3) return false;
      var gd = ""; try { gd = getComputedStyle(gp).display; } catch (eG) {}
      if (!/grid|flex/.test(gd)) return false;
      var like = 0, ga = r.width * r.height;
      for (var gi = 0; gi < gp.children.length && gi < 60 && like < 2; gi++) {
        var gc = gp.children[gi];
        if (gc === el || gc.tagName !== el.tagName) continue;
        if (!(cls && PV.classStr(gc) === cls) && !(role === "listitem" && gc.getAttribute("role") === "listitem")) continue;
        var gr = gc.getBoundingClientRect(), gs = gr.width * gr.height;
        if (gs >= ga * 0.4 && gs <= ga * 2.5) like++;
      }
      if (like < 2) return false;
      cell = true;
    }
    // A phone (2026-11-23, two reports from LinkedIn's feed in iOS Safari: only the promoted post's header line was covered). The
    // cap is a share of the window, and on a narrow screen a post is the window's width and a screen or more tall (440 x 655 and
    // 440 x 765 on a 440 x 747 window), so every promoted post was past it and the cover fell back to the label's small box. An
    // item of a list on a narrow window may be up to two and a half windows tall.
    var listItem = (role === "listitem" || el.tagName === "LI") && semantic;
    if (listItem && innerWidth <= 700) cap = Math.max(cap, innerWidth * innerHeight * 2.5);
    if (r.width < 200 || r.height < 100 || r.width > innerWidth || (r.width * r.height) > cap) return false;
    // A semantic card IS a card; the sibling test below is for custom elements
    // only (a lone wrapper is not a card). LinkedIn nests each listitem in
    // its own single-child wrappers under display:contents boxes, so the
    // listitem's parent has one child and the siblings measure 0x0 - the
    // 1025px promoted document post fell back to the size caps and got a
    // partial cover (report 2026-09-12).
    if (semantic || cell) return true;
    var parent = el.parentNode;
    if (!parent || !parent.children || parent.children.length < 2) return false;
    var ca = r.width * r.height; if (ca <= 0) return false;
    for (var i = 0; i < parent.children.length; i++) {
      var ce = parent.children[i];
      if (ce === el || ce.tagName !== el.tagName) continue;
      if (ce.hasAttribute && ce.hasAttribute(PV.A("veil"))) continue;
      var s = ce.getBoundingClientRect(), sa = s.width * s.height;
      if (s.width >= 150 && s.height >= 80 && sa >= ca * 0.5 && sa <= ca * 2.2) return true;
    }
    return false;
  }
  // Grow a small "Ad"/"Sponsored" label into the ad UNIT it labels, then STOP at
  // that unit's boundary: structurally at the first feed card on the way up
  // (a row of sibling cards means the ad is the child we already have), and
  // by size caps as a backstop. `section` = a labeled sponsored-content block,
  // covered whole with larger caps (CNN's Dianomi zone runs ~1.6 screens).
  // A label inside a SEARCH control is a query, not a disclosure: YouTube's
  // search history suggested "ai generated" under the search box, the AI
  // walker read it as the platform's label and covered the whole box
  // (report 2026-10-26). Search boxes, their suggestion
  // lists and any typed field are skipped by every label walker. Narrow on
  // purpose: not <form> (WebForms sites wrap the whole page in one).
  var SEARCH_UI = "[role='search'],[role='searchbox'],[role='combobox'],[role='listbox'],[aria-autocomplete],input,textarea,[contenteditable='true'],ytd-masthead";
  function inSearchUi(el) { try { return !!(el && el.closest && el.closest(SEARCH_UI)); } catch (e) { return false; } }
  PV.inSearchUi = inSearchUi;
  // A link in the page's own menu (B-680, 2026-12-22, a report from nydailynews.com in Safari on an iPhone, read again in Firefox
  // as a phone: the site's menu has a link `Paid Partner Content`; its words read as the label of a paid section, the section
  // found was the site's whole header, and the header, fixed over the page, was tucked away as a pop). A link whose whole text
  // is the label, inside the page's header, footer or menu, names a place to go to and labels nothing.
  var MENU = "nav, header, footer, [role='navigation'], [role='menu'], [role='menubar'], [role='banner'], [role='contentinfo']";
  function menuLink(el, t) {
    try { var a = el && el.closest ? el.closest("a[href]") : null; return !!a && !!a.closest(MENU) && (a.textContent || "").replace(/\s+/g, " ").trim() === t; } catch (e) { return false; }
  }

  // Amazon's search: the result the Sponsored label is in (2026-12-10, a report from a computer, 0.9.134: a featured sponsored
  // result ran 1497 px wide, the picture on the left and the words on the right; the label's unit stops at 1100 px, so only the
  // words were covered). The result is Amazon's own list item (.s-result-item, the same element B-612 covers on a phone): it is
  // the unit whatever its width, up to the window's, and no taller than the window.
  function amazonItem(label) {
    var it = null;
    try { it = label.closest(".s-result-item"); } catch (e) {}
    if (!it) return null;
    var r = it.getBoundingClientRect();
    if (r.width < 100 || r.height < 60 || r.width > innerWidth || r.height > innerHeight * 0.92 || PV.pageSized(r)) return null;
    return it;
  }
  function badgeUnit(badge, strong, section) {
    var el = badge, depth = 0;
    var vpA = innerWidth * innerHeight;
    var maxW = (strong || section) ? innerWidth : Math.min(1100, innerWidth * 0.9);
    var maxH = section ? innerHeight * 2.6 : (strong ? innerHeight * 0.92 : Math.min(900, innerHeight * 0.9));
    var areaCap = (section ? 1.8 : (strong ? 0.6 : 0.35)) * vpA;
    var cardCap = 0.85 * vpA;
    var best = null, card = null;
    // A label that is a section's HEADING (Facebook's right rail: <h3>Sponsored</h3>, then <h3>Birthdays</h3>) names the block up to
    // the next heading of the same level and no further: the climb stops at an ancestor that holds another such heading (2026-11-11,
    // reported: the cover over the rail's Sponsored block took the Birthdays block with it on a large screen, where both fit the caps).
    var head = null, hn = badge, hd = 0;
    while (hn && hd < 4) { if (/^H[1-6]$/.test(hn.tagName || "")) { head = hn; break; } hn = hn.parentElement; hd++; }
    // how far the climb goes: 18 levels, and 26 on a narrow window (B-612: on Amazon's search on a phone the item of the list is 21
    // levels over its `Sponsored` label, so the climb stopped inside the text column and never met the item)
    var maxDepth = innerWidth <= 700 ? 26 : 18;
    while (el && el !== document.body && el !== document.documentElement && depth < maxDepth) {
      if (head && el !== head && el.contains(head)) {
        var hs = el.querySelectorAll(head.tagName), other = false;
        for (var hi = 0; hi < hs.length && hi < 40; hi++) if (hs[hi] !== head) { var hb = hs[hi].getBoundingClientRect(); if (hb.width > 0 && hb.height > 0) { other = true; break; } }
        if (other) break;
      }
      var r = el.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 50 && r.width <= maxW && r.height <= maxH &&
          (r.width * r.height) <= areaCap) best = el;
      if (!section && isFeedCard(el, r, cardCap)) { card = el; break; }
      el = PV.parentAcross(el); depth++;
    }
    return (!section && card) ? card : best;
  }

  // A <video> whose source is an ad-network host is an ad video (e.g. Fox News's
  // masthead plays an ad straight from ads.jetpackdigital.com - no IMA flag, no
  // player ad-mode class, just an ad served as the video). Traceable source: the
  // video URL's own host. Covers only while that src is the ad; when the player
  // returns to real content (a first-party host) it stops matching and uncovers.
  function isAdVideoSrc(s) {
    var h; try { h = new URL(s, location.href).hostname.toLowerCase(); } catch (e) { return false; }
    if (/^ad[sx]?[0-9-]*\./.test(h)) return true;   // ads. / ad. / adx. / ads2. subdomain
    // flashtalking / sizmek / celtra: ad servers whose creatives play as the
    // video (AP News's outstream ad came from cdn.flashtalking.com, 2026-09-13)
    return /(^|\.)(jetpackdigital|doubleclick|googlesyndication|2mdn|adnxs|adsafeprotected|moatads|springserve|spotx|teads|innovid|yieldmo|adform|smartadserver|serverbid|adtelligent|adtng|flashtalking|sizmek|celtra|extremereach)\.[a-z]+$/.test(h);
  }
  // What a written frame holds that names an ad server (the written-ad-frame rule): "" when nothing does, or when the browser does
  // not let the page read the frame. The hosts are ad servers and ad-verification services (their own domains, as in the slot
  // selectors); AdChoices is the industry's ad marker. One nested written frame is read too. The answer is kept three seconds.
  var AD_SERVER_HOST = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|2mdn\.net|adnxs\.com|amazon-adsystem\.com|criteo\.(com|net)|rubiconproject\.com|pubmatic\.com|openx\.net|gumgum\.com|moatads\.com|adsafeprotected\.com|doubleverify\.com|flashtalking\.com|sizmek\.com|celtra\.com|teads\.tv|yieldmo\.com|3lift\.com|casalemedia\.com|smartadserver\.com|adform\.net|innovid\.com|springserve\.com|jetpackdigital\.com|taboola\.com|outbrain\.com)$/i;
  var ADCHOICES_HOST = /(^|\.)(youradchoices\.com|aboutads\.info|youronlinechoices\.(com|eu))$/i;
  function hostOf(u, base) { try { return new URL(u, base).hostname.toLowerCase(); } catch (e) { return ""; } }
  function writtenFrameAd(f, depth) {
    var c = f.__prismWfa; if (c && Date.now() - c.at < 3000) return c.v;
    var v = "";
    try {
      var d = f.contentDocument;
      if (d && d.body) {
        var sized = function (n) { var r = n.getBoundingClientRect(); return r.width >= 20 && r.height >= 20; };
        var base = d.baseURI || location.href;
        var s = d.querySelector(SLOT_QUERY);
        if (s && sized(s)) v = "slot " + slotMatch(s);
        var list = v ? [] : d.querySelectorAll("iframe[src], img[src], video, a[href]");
        for (var i = 0; i < list.length && i < 300 && !v; i++) {
          var n = list[i], tag = n.tagName;
          var h = hostOf(tag === "A" ? n.getAttribute("href") : (n.currentSrc || n.getAttribute("src") || ""), base);
          if (!h) continue;
          if (tag === "A" && ADCHOICES_HOST.test(h)) v = "AdChoices link";
          else if (AD_SERVER_HOST.test(h) && sized(n)) v = tag.toLowerCase() + " from " + h;
        }
        if (!v && !(depth > 0)) {
          var inner = d.querySelectorAll("iframe");
          for (var j = 0; j < inner.length && j < 10 && !v; j++) {
            var is = (inner[j].getAttribute("src") || "").trim();
            if (!is || /^about:blank/i.test(is)) v = writtenFrameAd(inner[j], 1);
          }
        }
      }
    } catch (e) { v = ""; }
    f.__prismWfa = { at: Date.now(), v: v };
    return v;
  }
  // The display rules' named ad signal in an element (for src/inpage-pops.js, 2026-11-22): the element or something in it matches
  // a slot selector, or holds a visible frame, picture, video or link from an ad server's host, or an AdChoices link, or a written
  // frame that holds one of those (writtenFrameAd). "" when none.
  PV.adSignalIn = function (el) {
    try {
      var sized = function (n) { var r = n.getBoundingClientRect(); return r.width >= 20 && r.height >= 20; };
      if (el.matches(SLOT_QUERY)) return "slot " + slotMatch(el);
      var s = el.querySelector(SLOT_QUERY);
      if (s && sized(s)) return "slot " + slotMatch(s);
      var list = el.querySelectorAll("iframe, img[src], video, a[href]");
      for (var i = 0; i < list.length && i < 300; i++) {
        var n = list[i], tag = n.tagName;
        if (tag === "IFRAME") {
          var fs = (n.getAttribute("src") || "").trim();
          if (!fs || /^about:blank/i.test(fs)) { var w = writtenFrameAd(n); if (w) return w; continue; }
        }
        var h = hostOf(tag === "A" ? n.getAttribute("href") : (n.currentSrc || n.getAttribute("src") || ""), location.href);
        if (!h) continue;
        if (tag === "A" && ADCHOICES_HOST.test(h)) return "AdChoices link";
        if (AD_SERVER_HOST.test(h) && sized(n)) return tag.toLowerCase() + " from " + h;
      }
    } catch (e) {}
    return "";
  };
  // the element or one of its ancestors is laid out fixed or sticky: a layer over the page, not a part of it
  function fixedLayer(el, fixedOnly) {
    for (var n = el, d = 0; n && n !== document.documentElement && d < 12; n = n.parentElement, d++) {
      try { var p = getComputedStyle(n).position; if (p === "fixed" || (p === "sticky" && !fixedOnly)) return true; } catch (e) {}
    }
    return false;
  }
  // The small, corner-anchored, fixed/sticky player a video sits in - a
  // "floating video". Returns that player box, else null. The video itself is
  // fine (content); the caller decides whether it's an AD right now.
  function floatingPlayerBox(v) {
    var n = v, d = 0;
    while (n && d < 8) {
      try {
        var cs = getComputedStyle(n);
        if (cs.position === "fixed" || cs.position === "sticky") {
          var r = n.getBoundingClientRect();
          if (r.width > 120 && r.height > 80 && r.width < innerWidth * 0.6 && r.height < innerHeight * 0.6 &&
              r.bottom > innerHeight * 0.35 && (r.right > innerWidth * 0.55 || r.left < innerWidth * 0.2)) return n;
        }
      } catch (e) {}
      n = n.parentElement; d++;
    }
    return null;
  }

  // ---------------------------------------------------------------- site rules
  var SITE_RULES = [
    {
      // Ad served AS the video (not an ad break inside a player you chose).
      id: "ad-video-src",
      run: function (root, ctx) {
        // A player that says itself that it plays an ad (B-592, 2026-11-26, a report and a recording from an article on
        // usatoday.com on an iPhone: the cover on the video at the head of the article came and went several times in six
        // seconds, the ad bare in between). The player there (`[data-pbs-root]`) plays one ad after another, each from a new
        // address, some from hosts the list below does not hold (redirector.gvt1.com in the test browser), with a moment of
        // no address between them, so a cover that follows the address goes each time. The player keeps its own state in
        // `data-pbs-player="ads"` and `data-pbs-ads="playing"` for the whole run of ads: that state is the source, and the
        // player's box is covered while it holds. The address rule below leaves such a player to this one.
        var PBS_AD = "[data-pbs-root][data-pbs-player='ads'], [data-pbs-root][data-pbs-ads='playing']";
        try {
          root.querySelectorAll(PBS_AD).forEach(function (pb) {
            var pr = pb.getBoundingClientRect();
            if (pr.width < 80 || pr.height < 60 || pr.height > innerHeight * 0.95) return;
            if (PV.videoTakesPlayer && PV.videoTakesPlayer(pb)) return;   // the video cover has it, with its countdown and controls (B-618)
            pb.__prismForceOverlay = true;
            ctx.add(pb, "player-ad-state: the player's own ad state (data-pbs-ads)", true);
          });
        } catch (eP) {}
        root.querySelectorAll("video").forEach(function (v) {
          var s = v.currentSrc || v.src || "";
          if (!s || !isAdVideoSrc(s)) return;
          try { if (v.closest(PBS_AD)) return; } catch (eP2) {}
          // Cover the player WRAPPER (a div), never the <video> itself: a cover
          // can't be a child of <video>, and covering the wrapper lets the sweep
          // mute the video under it. The immediate parent is the player box.
          var box = v.parentElement;
          if (!box || box === document.body || box === document.documentElement) return;
          // The ad may be a rich-media unit WIDER than its video - Fox's masthead
          // is a video beside more ad content, one click-layer over both. Climb
          // to the full ad unit: the widest ancestor still the SAME HEIGHT as the
          // video box (a taller ancestor is the page, not the ad).
          // Same HEIGHT is the guard (a taller ancestor is the page); width
          // climbs freely to the full-width unit - the ad stage can be a hair
          // wider than the viewport (overflow / scrollbar), so no width cap here.
          var h0 = box.getBoundingClientRect().height;
          for (var up = 0; up < 6 && box.parentElement && box.parentElement !== document.body && box.parentElement !== document.documentElement; up++) {
            var pr = box.parentElement.getBoundingClientRect();
            if (h0 > 0 && Math.abs(pr.height - h0) <= Math.max(12, h0 * 0.15)) box = box.parentElement;
            else break;
          }
          var r = box.getBoundingClientRect();
          if (r.width < 80 || r.height < 60 || r.height > innerHeight * 0.95) return;
          // These rich-media units stack their video + a click-layer ABOVE a
          // normal inside cover's low z-index, so force a top-level overlay.
          box.__prismForceOverlay = true;
          ctx.add(box, "ad-video: " + s.replace(/^https?:\/\//, "").slice(0, 40), true);
        });
        // A FLOATING video player (Daily Mail's corner sticky video) is content
        // sometimes, an ad other times. Cover it ONLY while it is actually an ad:
        // the IMA/DAI flag is active (ima-hook.js), or its own src is an ad host.
        // A first-party content video in the same float is left visible.
        var imaOn = document.documentElement.getAttribute("data-prism-ad") === "active";
        root.querySelectorAll("video").forEach(function (v) {
          var s = v.currentSrc || v.src || "";
          if (!imaOn && !(s && isAdVideoSrc(s))) return;
          var box = floatingPlayerBox(v);
          if (!box) return;
          box.__prismForceOverlay = true;
          ctx.add(box, "floating-video-ad", true);
        });
      }
    },
    {
      // An ad drawn in a WRITTEN frame (no address of its own, or about:blank): the ad's script writes the frame's document, so the
      // frame has no host to match and the slot pass never saw it (Fox News on an iPhone, 2026-11-22: a 440x796 frame over the whole
      // screen, in a body-level div, uncovered). Traceable source: what the frame holds, read where the browser lets the page read
      // its own frame - an element of an ad server's (one of the slot selectors, or a visible frame, picture, video or link from an
      // ad server's host) or an AdChoices link; the reason names it. Pixels alone never count (a written frame holding only a
      // tracking pixel is no ad). A frame the size of the screen is taken only when it sits in a fixed layer (an interstitial over
      // the page); the cover is then the layer, and the ad's own close control is cut out of it (covers.js, the close holes).
      id: "written-ad-frame",
      run: function (root, ctx) {
        root.querySelectorAll("iframe").forEach(function (f) {
          var src = (f.getAttribute("src") || "").trim();
          if (src && !/^about:blank/i.test(src)) return;
          if (f.closest && f.closest("[" + PV.A("veil") + "], [" + PV.A("ui") + "]")) return;
          try { if (f.matches(SLOT_QUERY) || (f.parentElement && f.parentElement.closest(SLOT_QUERY))) return; } catch (eQ) {}   // the slot pass has it
          var r = f.getBoundingClientRect();
          if (r.width < 100 || r.height < 40) return;
          var src2 = writtenFrameAd(f);
          if (!src2) return;
          var unit = PV.unitAround(f, 4), ur = unit.getBoundingClientRect();
          if (PV.pageSized(ur) || PV.pageSized(r)) {
            if (!fixedLayer(unit)) return;
          }
          unit.__prismForceOverlay = true;
          ctx.add(unit, "written-ad-frame: " + src2, true);
        });
      },
    },
    {
      // MSN / Microsoft Start feed (traceable source: Microsoft Start feed). The
      // ad is a <cs-responsive-card role=article>: a NATIVE ad carries data-t
      // {"n":"NativeAd"} and no ad class; a DISPLAY ad holds a .displayAd*
      // container whose id (rectangle1_<hash>) CHANGES every rotation - so
      // cover the stable card above it, never the volatile inner container.
      id: "msn-card",
      run: function (root, ctx) {
        var addCard = function (card) { if (card) ctx.add(card, "msn-card", true); };
        root.querySelectorAll("[data-t*='NativeAd']").forEach(function (el) { addCard(msnAdWrap(el) || enclosingCard(el) || el); });
        root.querySelectorAll("display-ads,[class*='displayAdContainer'],[class*='displayAdWCContainer']").forEach(function (el) { addCard(enclosingCard(el)); });
        // On a phone the top carousel keeps each slide's picture apart from its text (2026-11-26, three reports from MSN in Safari
        // on an iPhone: the ad's text was covered and its picture stood bare). The ad slide's picture is MSN's own
        // img#nativead-infopane-<n>-img; each is covered where it lies, so the cover rides with its slide.
        root.querySelectorAll("img[id^='nativead-infopane-'][id$='-img']").forEach(function (im) { ctx.add(im, "msn-card", true); });
        // Top "me-stripe" quick-link tiles mix ads with the user's own sites;
        // both carry meStripe.* markers. MSN's own disclosure - an "Ad" /
        // "Sponsored" SUBTITLE under the tile name - is the discriminator.
        root.querySelectorAll("[data-t*='LeadGen']").forEach(function (el) { ctx.add(el, "msn-leadgen"); });
        root.querySelectorAll(".me-stripe-title-subtitle").forEach(function (sub) {
          var tx = (sub.textContent || "").trim();
          // "Ad", "Ad ·", "Sponsored", "Advertisement" - but not "Adventure".
          if (!(/^(advertisement|sponsored)\b/i.test(tx) || /^ad([^a-z]|$)/i.test(tx))) return;
          ctx.add((sub.closest && sub.closest("a.me-stripe-tile-button")) || sub, "msn-stripe-subtitle");
        });
      },
    },
    {
      // Dianomi sponsored-content units (traceable source: Dianomi) - a
      // <iframe class="dianomi-parent-iframe"> in a .bizdev-dianomi wrapper.
      // Labeled ones are covered whole by the section walker; a bare one in
      // a content zone (CNN) is covered here.
      id: "dianomi",
      run: function (root, ctx) {
        // Never a page-sized or column-long box: AP News wraps a whole
        // 13042px column in.dianomi_context (trace 2026-09-13). A widget is at most ~2.6 screens (the
        // section cap); past that the class is on a wrapper, not the unit.
        root.querySelectorAll(".bizdev-dianomi,.dianomi_context").forEach(function (el) {
          var r = el.getBoundingClientRect();
          if (r.height > innerHeight * 2.6) return;
          // On a phone the widget is most of the screen (2026-11-23, three reports from CNN in Safari on an iPhone: units of
          // 408 by 630 and 408 by 891 on a 440 by 747 screen read as page-sized and stood bare). There the box is the unit
          // when Dianomi's own frame fills it; a wrapper around more than the frame is still left.
          if (PV.pageSized(r)) {
            var fr = innerWidth <= 700 ? el.querySelector("iframe.dianomi-parent-iframe") : null, fb = fr ? fr.getBoundingClientRect() : null;
            if (!fb || fb.height < r.height * 0.8 || fb.width < r.width * 0.8) return;
          }
          ctx.add(el, "dianomi");
        });
      },
    },
    {
      // SOOP / afreecatv (traceable source: SOOP's own #chat_ad.chat_banner -
      // the banner unit standing in the chat column, 252x448, reported
      // 2026-08-29). The element IS the unit.
      id: "soop-chat-ad",
      host: /(^|\.)(sooplive\.com|sooplive\.co\.kr|afreecatv\.com)$/i,
      run: function (root, ctx) {
        root.querySelectorAll("#chat_ad, .chat_banner, [id$='_ad'].chat_banner").forEach(function (el) { ctx.add(el, "soop-chat-ad"); });
      },
    },
    {
      // Reddit (traceable source: Reddit "Promoted" posts). Feed ads - video
      // included - are <shreddit-ad-post promoted>; sidebar units are
      // <shreddit-sidebar-ad>. The element IS the whole ad card.
      id: "reddit",
      run: function (root, ctx) {
        root.querySelectorAll("shreddit-ad-post,shreddit-sidebar-ad,shreddit-comments-page-ad,shreddit-dynamic-ad-link").forEach(function (el) {
          ctx.add(el, "reddit:" + el.tagName.toLowerCase());
        });
      },
    },
    {
      // Facebook (traceable source: Facebook's own "Sponsored" label + ad
      // markup). data-ad-preview / data-ad-comet-preview /
      // data-ad-rendering-role used to appear only on ads; as of Aug 2026
      // Facebook puts them on EVERY feed post (measured: organic page posts and
      // a family photo carried profile_name/story_message/meta/...), so they
      // are now only a pre-filter. A post is an ad only if it also carries a
      // real sponsored signal: the "/ads/about" link, an aria-label saying
      // Sponsored, or the header label reconstructed from its VISIBLE glyphs
      // (Facebook scrambles "Sponsored" with hidden / reordered spans, so we
      // compare the sorted letters). Cover the [aria-posinset] wrapper ONLY.
      id: "facebook",
      host: /(^|\.)facebook\.com$/i,
      run: function (root, ctx) {
        var seen = new Set();
        root.querySelectorAll("[aria-posinset]").forEach(function (post) {
          if (seen.has(post) || post.querySelector("[aria-posinset]")) return;   // innermost posts only
          seen.add(post);
          var why = fbSponsoredSignal(post);
          if (!why) return;
          // Bound the cover to ONE post: a post has exactly one profile-name
          // element; a wrapper that holds several posts (reported: the cover
          // spilled over the previous and following posts) has several. Walk
          // down to the smallest block around the signal with one name.
          var target = fbSinglePost(post, why.el);
          if (!target) return;
          var pr = target.getBoundingClientRect();
          if (pr.width > innerWidth * 0.7 || pr.height > innerHeight * 1.6 || pr.height < 120) return;
          ctx.add(target, "facebook-sponsored: " + why.why, true);
        });
      },
    },
    {
      // Facebook's suggested posts (OPT-IN, pv:ui.suggestedVeil, off by default; 2026-11-11, asked for the posts the feed
      // puts in from pages the person does not follow). Traceable source: Facebook's own Follow button in the post's
      // header, on the line of the page's name. Facebook shows it only for an account the person does not follow, so the
      // post was put in the feed by Facebook, not by a friend or a followed page. It is not an ad label and the cover
      // does not call the post an ad. A friend's share of a page's post keeps its Follow button lower down, beside the
      // shared page's name; only the first name's line counts, so a share is left alone. A group Facebook suggests can carry
      // the pair Interested / Not interested in place of Join (2026-11-12); the pair is the source then.
      id: "facebook-suggested",
      host: /(^|\.)facebook\.com$/i,
      run: function (root, ctx) {
        if (!prefHere("suggestedVeil") || !fbHome()) return;
        var seen = new Set(), now = Date.now(), posts = [];
        root.querySelectorAll("[aria-posinset]").forEach(function (post) {
          if (seen.has(post) || post.querySelector("[aria-posinset]")) return;   // innermost posts only
          seen.add(post);
          var b = fbFollowButton(post);
          posts.push([post, b]);
        });
        posts.forEach(function (pb) {
          var post = pb[0];
          var el = pb[1], pair = el ? null : fbInterestPair(post);
          el = el || pair;
          if (!el) return;
          var target = fbSinglePost(post, el);
          if (!target) return;
          var pr = target.getBoundingClientRect();
          if (pr.width > innerWidth * 0.7 || pr.height > innerHeight * 1.6 || pr.height < 120) return;
          ctx.add(target, "facebook-suggested: " + (pair ? "Interested and Not interested buttons" : ((el.textContent || "").indexOf("Join") >= 0 ? "Join" : "Follow") + " button in the header"), true);
        });
      },
    },
    {
      // Facebook's mobile layout (2026-11-22, six reports from Safari on an iPhone, none covered): the page Facebook serves a phone
      // draws the feed as #screen-root with data-mcomponent blocks, no [aria-posinset] and posts as wide as the screen, so the two
      // rules above find nothing there. The same sources, read in that layout: the header's own label, a leaf that reads exactly
      // "Ad" or "Sponsored" (Facebook's label; always on), and Facebook's Follow or Join button in the header (a suggested post;
      // the opt-in pv:ui.suggestedVeil). The post is the block the label sits in that is one item of the feed (its parent holds
      // many and is several screens tall); the label counts only in the post's top band, so a word in a caption or a friend's
      // share of a page lower down never does.
      id: "facebook-mobile",
      host: /(^|\.)facebook\.com$/i,
      run: function (root, ctx) {
        if (!document.getElementById("screen-root")) return;
        var home = fbHome(), sug = home && prefHere("suggestedVeil"), done = new Set(), now = Date.now();
        var leaves = root.querySelectorAll("#screen-root span");
        // every leaf is read: a feed scrolled far holds well over 6000 spans, and a count stopped there left the posts below it
        // bare (the reports' feeds ran to 115 posts); the test on each is its text alone
        for (var i = 0; i < leaves.length && i < 80000; i++) {
          var el = leaves[i];
          if (el.children.length) continue;
          var t = (el.textContent || "").replace(FB_INVIS, "").replace(/[\u200E\u200F\u202A-\u202E]/g, "").trim();   // direction marks off too: this layout wraps some labels in U+200E
          var ad = t === "Ad" || t === "Sponsored", fol = t === "Follow" || t === "Join";
          if (!ad && !(fol && sug)) continue;
          var story = ad ? fbmStory(el) : null;
          if (story) {
            if (!done.has(story) && fbVisible(el)) { done.add(story); ctx.add(story, "facebook-sponsored: " + t + " label on a story (mobile layout)", true); }
            continue;
          }
          var post = fbmPost(el);
          if (!post) {
            // 2026-11-22, two reports from the Reels pages (0.9.61): an ad among the reels stood bare, because a reel is in no
            // feed. The unit there is the one reel, and its label sits low on it, so no header band is asked for.
            var reel = ad ? fbmReel(el) : null;
            if (reel && !done.has(reel) && fbVisible(el)) { done.add(reel); ctx.add(reel, "facebook-sponsored: " + t + " label on a reel (mobile layout)", true); }
            continue;
          }
          if (done.has(post)) continue;
          // in a row that scrolls sideways (the story bar, a row of reels) the unit is the one tile, never the row
          var tile = fbmTile(el, post);
          if (tile !== post) {
            if (ad && tile && !done.has(tile) && fbmTileOk(tile) && fbVisible(el)) { done.add(tile); ctx.add(tile, "facebook-sponsored: " + t + " label on a tile (mobile layout)", true); }
            continue;
          }
          var pr = post.getBoundingClientRect(), r = el.getBoundingClientRect();
          if (r.height <= 0 || r.top - pr.top > 150 || r.top < pr.top - 2) continue;   // the header band alone (the label sits 70 to 115 px down)
          if (pr.height < 120 || pr.height > innerHeight * 2.2) continue;
          if (!fbVisible(el)) continue;
          // Follow is Facebook's word about the account whose name it stands beside (2026-11-23, a report: a friend's posts were
          // covered as suggested). When a friend shares a page's post, the friend's name is the post's first and the page's name
          // and its Follow button come lower, inside the band read here: the post was taken for a suggested one, and the button
          // was noted under the friend's name, so the friend's other posts were covered for three days. The button counts only
          // on the line of the post's first name, as in the desktop layout.
          var nameAt = {}; if (fol) fbmKey(post, nameAt);
          if (fol && nameAt.el) {
            var nr = nameAt.el.getBoundingClientRect(), mid = r.top + r.height / 2;
            if (mid < nr.top - 12 || mid > nr.bottom + 12) continue;
          }
          done.add(post);
          ctx.add(post, ad ? "facebook-sponsored: " + t + " label in the header (mobile layout)" : "facebook-suggested: " + t + " button in the header (mobile layout)", true);
        }
        // The element with data-tracking-image-id is no source for an ad (2026-11-22, three reports: it was taken as one from a
        // reading of twelve reports, and then covered the story bar, a page the person opened, and in the home feed a link post
        // from a page the person follows, its header carrying the time and no label). Facebook puts it on pictures it counts
        // views of, paid or not. An ad is known by its Ad or Sponsored label alone.
        // A post Facebook asks about: the pair Interested and Not interested under it (2026-11-22, a report of a group's post; the
        // desktop rule of 2026-11-12). Both must be there; in this layout they are labels on the buttons, not text.
        if (sug) {
          var yes = root.querySelectorAll('#screen-root [aria-label="Interested"]');
          for (var q = 0; q < yes.length && q < 200; q++) {
            var pq = fbmPost(yes[q]);
            if (pq && fbmTile(yes[q], pq) !== pq) continue;   // a tile of a row is not a post
            if (!pq || done.has(pq) || !pq.querySelector('[aria-label="Not interested"]')) continue;
            var rq = pq.getBoundingClientRect();
            if (rq.height < 120 || rq.height > innerHeight * 2.2) continue;
            done.add(pq);
            ctx.add(pq, "facebook-suggested: Interested and Not interested buttons", true);
          }
        }
      },
    },
    {
      // LinkedIn's suggested posts (the same opt-in, pv:ui.suggestedVeil; 2026-11-18, a report from the feed asked for them).
      // Traceable source: LinkedIn's own Follow button at the top of a feed item, named for the account ("Follow <name>").
      // LinkedIn shows it only for an account the person does not follow, so the item was put in the feed by LinkedIn: a
      // post from a stranger, or its Recommended for you list. The feed is a list of items (role=list / listitem; the
      // class names are scrambled and never read). A connection's repost keeps the Follow button lower down, under the
      // connection's own name and words; only a button within the item's first 90 px counts, so a repost is left alone
      // (read live 2026-11-18: 1 to 55 px on suggested items, 121 px on a repost). It is not an ad label and the cover
      // does not call the item an ad.
      id: "linkedin-suggested",
      host: /(^|\.)linkedin\.com$/i,
      run: function (root, ctx) {
        if (!prefHere("suggestedVeil")) return;
        if (!/^\/feed(\/|$)/.test(location.pathname)) return;
        root.querySelectorAll('[role="listitem"]').forEach(function (item) {
          if (item.parentElement && item.parentElement.closest('[role="listitem"]')) return;   // the feed's own items only, not a list inside one
          var ir = item.getBoundingClientRect();
          if (ir.width < 400 || ir.width > innerWidth * 0.7 || ir.height < 150 || ir.height > innerHeight * 1.6) return;
          var bs = item.querySelectorAll("button[aria-label]");
          for (var i = 0; i < bs.length; i++) {
            var b = bs[i];
            if (!/^Follow\s+\S/.test(b.getAttribute("aria-label") || "") || (b.textContent || "").trim() !== "Follow") continue;
            var br = b.getBoundingClientRect();
            if (br.height > 0 && br.top - ir.top <= 90) ctx.add(item, "linkedin-suggested: Follow button at the top of the item", true);
            return;   // the first Follow button decides: one lower down is a connection's repost
          }
        });
      },
    },
    {
      // CNN Underscored among CNN's news (B-685, 2026-12-24, a report from cnn.com's front page on a phone). Underscored is CNN's
      // shopping section: product lists that earn a commission, set in the same cards as the news and with no ad label. The source
      // is the site's own address: a group of cards is the unit when every card in it leads to /cnn-underscored/. A group that
      // mixes one such card with news is left, and so are the section's own pages, where a person went to read it.
      id: "cnn-underscored",
      host: /(^|\.)cnn\.com$/i,
      run: function (root, ctx) {
        if (/^\/cnn-underscored(\/|$)/i.test(location.pathname)) return;
        var groups = new Set();
        root.querySelectorAll('.container li.card a[href*="/cnn-underscored/"]').forEach(function (a) { groups.add(a.closest(".container")); });
        groups.forEach(function (g) {
          var cards = g.querySelectorAll("li.card"), r = g.getBoundingClientRect();
          if (cards.length < 2 || r.width < 200 || r.height < 100 || r.height > innerHeight * 2.6) return;
          for (var i = 0; i < cards.length; i++) {
            var l = cards[i].querySelector("a[href]");
            if (!l || !/^(https?:\/\/([\w-]+\.)*cnn\.com)?\/cnn-underscored\//i.test(l.getAttribute("href") || "")) return;
          }
          ctx.add(g, "cnn-underscored: every card leads to CNN Underscored, CNN's shopping section", true);
        });
      },
    },
    {
      // cybernews.com (B-722, 2026-12-29, two reports from its home page on an iPhone, 0.9.142, and a walk of eight kinds of its
      // pages the same day: every paid block the site sells itself stood bare). Each is known by the site's own name for it:
      //   a card with the site's label "Partner content" (the home page's `home-hero__card_partner`, a `category-article-card`
      //     of a list), covered as one card; the section's own pages under /partner-content/ are left, a person went there
      //   `section.partner-content`, headed "Sponsored topics" with the sponsor's logo (440x440 on a phone)
      //   `section.sponsored-content`, a sponsor's block of the home page whose button is a rel="sponsored" link (440x530)
      //   `.direct-ad`, a banner the site sells itself, with its own line "ADVERTISEMENT" and a rel="sponsored" link (408x302)
      //   `.cta-badge.a-label__wrapper`, an offer box with the site's label "Ad" and a rel="sponsored" button
      // An article marked as sponsored is the page a person opened, and its lists of products are the site's own writing: left.
      id: "cybernews",
      host: /(^|\.)cybernews\.com$/i,
      run: function (root, ctx) {
        var own = /^\/([a-z]{2}\/)?partner-content(\/|$)/i.test(location.pathname);
        var box = function (el, why, minW, minH) {
          var r = el.getBoundingClientRect();
          if (r.width < minW || r.height < minH || r.height > innerHeight * 2.6) return;
          ctx.add(el, why, true);
        };
        if (!own) {
          root.querySelectorAll("article [class$='__category'], article [class$='__label']").forEach(function (lb) {
            if (lb.children.length || (lb.textContent || "").trim().toLowerCase() !== "partner content") return;
            var card = lb.closest("article");
            if (card) box(card, "cybernews: the site's own label Partner content on a card", 120, 60);
          });
          root.querySelectorAll("article.home-hero__card_partner").forEach(function (c) { box(c, "cybernews: the site's own label Partner content on a card", 120, 60); });
          // an article's side column at desktop width: `section.editorial-partner-content`, one paid piece with the same label (300x259)
          root.querySelectorAll("section.editorial-partner-content").forEach(function (c) { box(c, "cybernews: the site's own label Partner content on a card", 120, 60); });
        }
        root.querySelectorAll("section.partner-content").forEach(function (b) { box(b, "cybernews: the site's block of sponsored topics", 200, 100); });
        root.querySelectorAll("section.sponsored-content").forEach(function (b) {
          if (!b.querySelector("a[rel~='sponsored']")) return;
          box(b, "cybernews: the site's block of sponsored content", 200, 100);
        });
        root.querySelectorAll(".direct-ad").forEach(function (b) { box(b, "cybernews: a banner the site sells itself, marked ADVERTISEMENT", 120, 50); });
        root.querySelectorAll(".cta-badge.a-label__wrapper").forEach(function (b) {
          if (!b.querySelector("a[rel~='sponsored']")) return;
          box(b, "cybernews: an offer box the site marks Ad", 120, 50);
        });
        // takeover campaign (B-724, 2026-12-30, desktop): aside[aria-label="Advertisement"].a-takeover holds the top banner plus
        // fixed left and right side rails (140-200x600) outside the aside's 240 px box, while body carries the campaign's own
        // background color in the outer margins. Covering each slot supersedes the outer aside; the side rails keep their art
        // covers (__prismKeepCover) rather than being tucked away as popups, and each takeover slot bleeds into its empty outer
        // campaign margin (__prismBleed) while staying clear of the page column, header and footer.
        root.querySelectorAll("aside.a-takeover .a-takeover__slot").forEach(function (b) {
          var aside = b.closest("aside.a-takeover");
          if (!aside || (aside.getAttribute("aria-label") !== "Advertisement" && !b.querySelector("a[rel~='sponsored']"))) return;
          var cls = PV.classStr(b), rail = b.getAttribute("data-rail") || (/a-takeover__slot_left/.test(cls) ? "left" : (/a-takeover__slot_right/.test(cls) ? "right" : ""));
          if (rail) {
            b.__prismKeepCover = true;
            b.__prismBleed = function (tr) {
              var topBound = aside.isConnected ? Math.max(0, aside.getBoundingClientRect().bottom) : 0;
              var ftSel = aside.getAttribute("data-footer") || ".home-page-footer, footer";
              var ft = null; try { ft = document.querySelector(ftSel); } catch (eF) {}
              var botBound = ft ? Math.min(innerHeight, Math.max(topBound, ft.getBoundingClientRect().top)) : innerHeight;
              return {
                l: rail === "left" ? Math.max(0, tr.left) : 0,
                r: rail === "right" ? Math.max(0, innerWidth - tr.right) : 0,
                t: Math.max(0, tr.top - topBound),
                b: Math.max(0, botBound - tr.bottom),
              };
            };
          } else {
            b.__prismBleed = function (tr) { return { l: Math.max(0, tr.left), r: Math.max(0, innerWidth - tr.right), t: 0, b: 0 }; };
          }
          box(b, "cybernews: a takeover ad slot (aside.a-takeover)", 120, 50);
        });
      },
    },
    {
      // Sam's Club and Walmart, one shop platform (B-684, 2026-12-23, a report from samsclub.com's search on a phone: a video ad
      // played above a product marked Sponsored; the label rule covered the product's tile alone). Traceable source: the shop's
      // own Sponsored tag. The unit is the first box around the shop's video player that also holds that tag, and it is covered
      // whole. A video with no tag in its unit (a product's own video on its page) is left.
      id: "walmart-sponsored-video",
      host: /(^|\.)(samsclub|walmart)\.com$/i,
      run: function (root, ctx) {
        if (PROMOTED_HOSTS.test(location.hostname) && !prefHere("promotedVeil")) return;   // promoted items left in view by the person
        root.querySelectorAll('[data-testid="VideoPlayerWrapper"]').forEach(function (w) {
          for (var n = w.parentElement, d = 0; n && n !== document.body && d < 8; n = n.parentElement, d++) {
            var r = n.getBoundingClientRect();
            if (r.height > innerHeight * 1.6) return;
            // the unit is one player and its products: a box that holds a second player, or a product with no tag, is the list
            if (n.querySelectorAll('[data-testid="VideoPlayerWrapper"]').length > 1) return;
            var tags = 0; n.querySelectorAll('[data-test-id="gpt-sponsored-tag-container"], [data-testid="gpt-sponsored-tag-container"]').forEach(function (t) { if (/^\s*Sponsored\s*$/.test(t.textContent || "")) tags++; });
            if (n.querySelectorAll("[data-item-id]").length > tags) return;
            if (!tags) continue;
            if (r.width >= 200 && r.height >= 100) ctx.add(n, "walmart-sponsored-video: Sponsored tag in the video's unit", true);
            return;
          }
        });
      },
    },
    {
      // YouTube Shorts (traceable source: YouTube's own ad markup). An ad reel
      // is <ytd-reel-video-renderer is-ads-overlay> holding ytd-ad-slot-renderer
      // and an ad-badge "Sponsored". Shorts moves ONE <ytd-player> from reel to
      // reel, so cover the reel's own #short-video-container, never the player.
      id: "youtube-shorts",
      host: /(^|\.)youtube\.com$/i,
      run: function (root, ctx) {
        root.querySelectorAll("ytd-reel-video-renderer[is-ads-overlay]").forEach(function (reel) {
          var box = reel.querySelector("#short-video-container") || reel.querySelector("#player-container") || reel;
          ctx.add(box, "youtube-shorts-ad-reel", true);
        });
        // The phone site (2026-11-23, a report from m.youtube.com/shorts in iOS Safari: only the strip with the advertiser's name and
        // the Sponsored badge was covered, by the label rule, and the ad's video played above it). There an ad Short is an item of
        // the carousel whose controls layer holds YouTube's own <ad-slot-renderer>, the size of the screen. The item is covered
        // whole: it is what moves when the person swipes, so the cover goes with it.
        root.querySelectorAll("shorts-video ad-slot-renderer, .carousel-item ad-slot-renderer").forEach(function (slot) {
          // an empty or unseen slot left in the layer names nothing: the slot must hold the ad's own overlay and take room
          var sr = slot.getBoundingClientRect();
          if (!slot.firstElementChild || sr.width < 100 || sr.height < 100) return;
          var item = slot.closest(".carousel-item") || slot.closest("shorts-video");
          if (item) ctx.add(item, "youtube-shorts-ad-reel", true);
        });
      },
    },
    {
      // YouTube DISPLAY ad units (traceable source: YouTube's own ad renderer
      // custom elements - the ad is in the TAG name, which class selectors
      // never see; Autotrader masthead on the home page, Firefox report
      // 2026-08-29). Whole units, like in-feed ads.
      id: "youtube-ad-renderers",
      host: /(^|\.)youtube\.com$/i,
      run: function (root, ctx) {
        var sel = "ytd-video-masthead-ad-v3-renderer, ytd-page-top-ad-layout-renderer, ytd-display-ad-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-sparkles-text-search-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-video-renderer, ytd-ad-slot-renderer, ytd-action-companion-ad-renderer, ytd-companion-slot-renderer";
        root.querySelectorAll(sel).forEach(function (el) {
          if (el.closest && el.closest(".html5-video-player")) return;   // the player's own ad chrome is the video veil's
          // innermost renderer wins (a page-top layout holds the masthead)
          if (el.querySelector(sel)) return;
          // The Shorts ad reel rule owns an ad inside a reel: stay out.
          if (el.querySelector("ytd-reel-video-renderer")) return;
          // A layout renderer can have NO box of its own (ytd-in-feed-ad-layout-
          // renderer: an inside cover came out 0px wide, Firefox 2026-08-29) -
          // or a box spanning the whole pane (Shorts: 1584x851, a second photo
          // over the first). Either way the renderer is a WRAPPER: cover its
          // sized content element instead, never the wrapper.
          var box = el, r = el.getBoundingClientRect();
          var huge = PV.pageSized(r);
          if (r.width < 120 || r.height < 60 || huge) {
            var kids = el.querySelectorAll("yt-lockup-view-model, ytd-rich-item-renderer, ytd-video-renderer, #content, #contents, .ytd-in-feed-ad-layout-renderer"), best = null, bestA = 0;
            for (var i = 0; i < kids.length; i++) { var kr = kids[i].getBoundingClientRect(), a = kr.width * kr.height; if (kr.width >= 120 && kr.height >= 60 && a > bestA && a < innerWidth * innerHeight * 0.5) { bestA = a; best = kids[i]; } }
            if (!best) return;
            box = best;
          }
          ctx.add(box, "youtube-ad-renderer: " + el.tagName.toLowerCase(), true);
        });
      },
    },
    {
      // Instagram (traceable source: Instagram's own "Ad"/"Sponsored" label).
      // Classes are obfuscated, so from a leaf reading exactly "Ad"/"Sponsored"
      // walk up to the first ancestor that HOLDS THE MEDIA (video, or an image
      // >= 200px - not the avatar) and is post-sized. Feed: the <article>.
      // Reels: the ~465x827 reel box beside the caption column. A reel box is
      // remembered even before its media mounts (Instagram unmounts video for
      // reels more than a couple away) so an ad reel is covered before it
      // scrolls in and stays covered after.
      id: "instagram",
      host: /(^|\.)instagram\.com$/i,
      run: function (root, ctx) {
        var tw = document.createTreeWalker((root === document) ? document.body : root, NodeFilter.SHOW_TEXT), tn, seen = 0, sugOn = prefHere("suggestedVeil");
        while ((tn = tw.nextNode()) && seen++ < 40000) {
          var tt = tn.nodeValue && tn.nodeValue.trim();
          if (!tt || tt.length > 17) continue;
          // A SUGGESTED POST (the opt-in pv:ui.suggestedVeil, as on Facebook and LinkedIn; B-656, 2026-12-01, a report from the
          // feed asked for the setting on Instagram). The source is Instagram's own label in the post's header, `Suggested for
          // you`, read from the report: it stands under the account's name, beside a Follow button. The post is found as an ad's
          // is, from the label up to the box that holds the media.
          var isSug = sugOn && /^suggested for you$/i.test(tt);
          if (!isSug && !/^(ad|sponsored|paid partnership)$/i.test(tt)) continue;
          var rg = document.createRange(); rg.selectNodeContents(tn);
          var lr = rg.getBoundingClientRect();
          if (lr.width <= 0 || lr.width > 160 || lr.height > 40) continue;
          var unit = igUnit(tn.parentElement);
          if (unit) ctx.add(unit, isSug ? "instagram-suggested: Suggested for you label in the header" : "instagram-label: " + tt, true);
        }
        // An ad's own button leads through Meta's ad address, `facebook.com/ads/...` (B-633, 2026-11-28, a report of a bare ad in
        // the feed in Safari on an iPhone: no rule had matched, so the label was not read as text there, and the post's button,
        // `Sign up`, was a link to www.facebook.com). A post's own links stay on instagram.com or go through its link shim, so a
        // link to that address inside a post is the platform's own mark of a paid post. Whether the path is the same for every
        // ad is not known: the report carries the host alone, and now carries the path's first parts for the next one.
        try {
          root.querySelectorAll("a[href*='facebook.com/ads/']").forEach(function (a) {
            var u = null; try { u = new URL(a.href, location.href); } catch (eU) {}
            if (!u || !/(^|\.)facebook\.com$/i.test(u.hostname) || u.pathname.indexOf("/ads/") !== 0) return;
            var au = igUnit(a);
            if (au) ctx.add(au, "instagram-ad-link: Meta's ad address", true);
          });
        } catch (eA) {}
      },
    },
    {
      // Twitch front-page / shelf MINI players (traceable source: Twitch's own
      // "Ad (0:16)" badge, <span data-a-target="video-ad-countdown">, report
      // 2026-08-28: a 308x173 <video> in a .tw-tower card, no marker above it).
      // The main channel player (>= 400x200) is the video veil's (video.js);
      // this rule covers only the small ones, sized to the box that holds the
      // <video> - the .tw-aspect frame - like a display ad.
      id: "twitch-mini-player",
      host: /(^|\.)twitch\.tv$/i,
      run: function (root, ctx) {
        // Two shapes (both observed): the channel player's badge "Ad (0:16)"
        // in <span data-a-target="video-ad-countdown">; and the FRONT-PAGE
        // video-ad unit (2026-08-29, 314x177 in the shelf): a <p> reading
        // "Ad 0:00", buttons aria-labelled "Pause Ad" / "Unmute Ad" / "Leave
        // feedback for this Ad", a hidden "Video Advertisement" span.
        var marks = [].slice.call(root.querySelectorAll("[data-a-target='video-ad-countdown'], [aria-label='Pause Ad'], [aria-label='Unmute Ad'], [aria-label='Mute Ad'], [aria-label^='Leave feedback for this Ad']"));
        var tw = document.createTreeWalker((root === document) ? document.body : root, NodeFilter.SHOW_TEXT), tn, seen = 0;
        while ((tn = tw.nextNode()) && seen++ < 40000) {
          var tt = tn.nodeValue && tn.nodeValue.trim();
          if (tt && tt.length <= 24 && (/^ad\s*\(?\d{1,2}:\d{2}\)?$/i.test(tt) || /^video advertisement$/i.test(tt))) marks.push(tn.parentElement);
        }
        marks.forEach(function (m) {
          if (!m) return;
          var an = m.parentElement, box = null;
          for (var d = 0; an && d < 12; d++, an = an.parentElement) {
            var vid = an.querySelector("video"); if (!vid) continue;
            var r = an.getBoundingClientRect();
            if (r.width >= 400 && r.height >= 200) return;          // the main player: video.js owns it
            if (r.width < 120 || r.height < 60) continue;
            box = an.classList.contains("tw-aspect") ? an : (an.closest(".tw-aspect") || an);
            break;
          }
          if (box) ctx.add(box, "twitch-mini-ad", true);
        });
      },
    },
    {
      // Twitch's stream display ad, the PUSHDOWN banner (traceable source: Twitch's own markup - an iframe of class
      // stream-display-ad__iframe_pushdown, marked --visible while it shows, beside Twitch's Ad label and its button for feedback
      // on the ad; a report 2026-11-21, a 728x90 banner from a cloudfront.net frame under the stream's title, bare). The
      // squeezeback around the player is the video veil's business and is left to it; only the visible pushdown frame is covered.
      id: "twitch-pushdown",
      host: /(^|\.)twitch\.tv$/i,
      run: function (root, ctx) {
        root.querySelectorAll("iframe.stream-display-ad__iframe_pushdown--visible").forEach(function (f) {
          var r = f.getBoundingClientRect();
          if (r.width < 100 || r.height < 40 || r.height > 400) return;
          ctx.add(f, "twitch-pushdown");
        });
      },
    },
    {
      // AI-labelled content (OPT-IN, pv:ui.aiVeil, off by default). Traceable
      // source: the PLATFORM's own disclosure label - Meta "AI info" / "Made
      // with AI", TikTok/Threads "AI-generated", YouTube "Altered or synthetic
      // content". A short on-screen label grows to its post/card like a
      // "Sponsored" tag does; on a YouTube watch page the label sits in the
      // watch metadata, so the player itself is veiled. Nothing is inferred:
      // no label, no veil.
      id: "ai-label",
      run: function (root, ctx) {
        if (!prefHere("aiVeil")) return;
        var AI = /^(ai info|made with ai|ai[- ]generated|ai[- ]generated content|generated with ai|created with ai|altered or synthetic content|contains ai[- ]generated content|synthetic content|ai content)$/i;
        var base = (root === document) ? document.body : root;
        // YouTube watch page (observed 2026-08-29, /watch?v=IYKFXmQBLy0): the
        // disclosure is a "How this was made" section in the STRUCTURED
        // DESCRIPTION - <how-this-was-made-section-view-model> reading "Made
        // with AI" / "Sounds or visuals were altered or fully generated" - and
        // it is hidden until the description is expanded. Read it regardless
        // of visibility; the player is the unit.
        // YouTube tiles judged by src/ai-tiles.js (the watch page's own "How
        // this was made" disclosure, looked up per video id and cached): the
        // whole tile, like an in-feed ad - art over it, link not clickable.
        root.querySelectorAll("[" + PV.A("ai") + "='1']").forEach(function (t) { ctx.add(t, "ai-lookup: YouTube How this was made", true); });
        // YouTube's watch page is video.js's (a full intermission with the
        // position readout and "Watch anyway"); the walker below still serves
        // Shorts reels and any other on-screen label.
        if (/(^|\.)youtube\.com$/i.test(location.hostname) && document.querySelector("#movie_player") && !location.pathname.startsWith("/shorts")) return;
        var tw = document.createTreeWalker(base, NodeFilter.SHOW_TEXT), tn, seen = 0;
        while ((tn = tw.nextNode()) && seen++ < 40000) {
          // direction marks taken off first: Facebook's mobile layout writes its label "AI content" between two U+200E (2026-11-22,
          // a report pointed at the label)
          var tt = tn.nodeValue && tn.nodeValue.replace(/[\u200E\u200F\u202A-\u202E]/g, "").trim();
          if (!tt || tt.length > 34 || !AI.test(tt)) continue;
          var host = tn.parentElement; if (!host) continue;
          var hr = host.getBoundingClientRect();
          if (hr.width <= 0 || hr.height <= 0 || hr.width > 400) continue;
          if (host.closest && host.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "]")) continue;
          if (inSearchUi(host)) continue;
          if (/(^|\.)youtube\.com$/i.test(location.hostname)) {
            var meta = host.closest("ytd-watch-metadata, #description, ytd-watch-info-text, #info-container, ytd-reel-video-renderer");
            if (meta) {
              var reel = host.closest("ytd-reel-video-renderer");
              var box = reel ? (reel.querySelector("#short-video-container") || reel) : document.querySelector("#movie_player");
              if (box) ctx.add(box, "ai-label: " + tt, true);
              continue;
            }
          }
          // Facebook's mobile layout: the label is in the post's header, and the post is the feed item around it
          if (/(^|\.)facebook\.com$/i.test(location.hostname) && host.closest && host.closest("#screen-root")) {
            var mp = fbmPost(host), mr = mp ? mp.getBoundingClientRect() : null;
            if (mp && mr.height >= 120 && mr.height <= innerHeight * 2.2 && hr.top - mr.top <= 150) ctx.add(mp, "ai-label: " + tt, true);
            // on the Reels pages the unit is the one reel (2026-11-22, a report of a reel that carried the label and stood bare)
            else if (!mp) { var rl = fbmReel(host); if (rl) ctx.add(rl, "ai-label: " + tt, true); }
            continue;
          }
          // Instagram: the post the label stands on, as for its ads (B-633: the label's own line was all that was covered)
          if (/(^|\.)instagram\.com$/i.test(location.hostname)) { var ig = igUnit(host); if (ig) { ctx.add(ig, "ai-label: " + tt, true); continue; } }
          var unit = badgeUnit(host, false, false);
          if (unit) ctx.add(unit, "ai-label: " + tt);
        }
      },
    },
    {
      // Pause-screen ad (traceable source: the player's own "Advertisement"
      // label inside its pause panel; Paramount+ .pause-panel.show, report
      // 2026-08-29). Cover the AD UNIT only - the half-screen creative - not
      // the player: the show is merely paused. The panel's return button stays
      // usable. (With the pause veil on, video.js additionally veils the
      // player with that button cut out.)
      id: "pause-panel-ad",
      host: /(^|\.)(paramountplus\.com|cbs\.com|pluto\.tv)$/i,
      run: function (root, ctx) {
        root.querySelectorAll(".pause-panel.show, .pause-panel[class*='show']").forEach(function (panel) {
          var els = panel.querySelectorAll("span,div,p"), label = null;
          for (var i = 0; i < els.length && !label; i++) { var t = PV.ownText(els[i]); if (t && t.length < 20 && /^(advertisement|ad|sponsored)$/i.test(t) && PV.elVisible(els[i])) label = els[i]; }
          if (!label) return;
          // the unit: climb from the label to the largest block that is NOT
          // the panel itself and holds media (img/video/iframe)
          var an = label.parentElement, unit = null;
          for (var d = 0; an && an !== panel && d < 10; d++, an = an.parentElement) {
            var r = an.getBoundingClientRect();
            if (r.width < 200 || r.height < 120) continue;
            if (r.width > innerWidth * 0.95 && r.height > innerHeight * 0.9) break;
            if (an.querySelector("img,video,iframe,canvas")) unit = an;
          }
          if (unit) ctx.add(unit, "pause-panel-ad: " + PV.ownText(label));
        });
      },
    },
    {
      // Small in-feed video-ad players (CNN bolt players showing "Ad 1 of N"):
      // covered like a display ad; the MAIN player gets the full veil.
      id: "fave-player",
      run: function (root, ctx) {
        root.querySelectorAll(".fave-player-container").forEach(function (pl) {
          var r = pl.getBoundingClientRect();
          if (r.width < 120 || r.width > 520 || r.height < 80) return;
          // "fave-ad" (2026-08) and now "fave-ad-playing" (CNN home, 2026-08-29):
          // any fave-ad state class - the badge alone leaves with the scroll.
          var adInd = /(^| )fave-ad(-[a-z]+)?( |$)/.test(pl.className + "") ||
                      PV.hasAdBadge(pl, /^(ad|advertisement|ad\s*\d+\s*of\s*\d+)$/i, null);
          if (adInd) ctx.add(pl, "fave-player-ad");
        });
      },
    },
    {
      // Jetpack Digital's ad in a Google slot (B-648, 2026-11-29, a report from cnn.com's front page on an iPhone, 0.9.121). The
      // source is the two vendors' own markup: Google's container of the slot (`google_ads_iframe_..._container__`) holds the
      // slot's frame and, beside it, Jetpack's platform box (`jpplatform_<n>`, with `jpbanner` and `jppanel` in it), where the
      // ad is drawn in the page. The cover stood on the frame alone: part of the ad showed, and the small view showed the frame
      // and not the ad. The container is the unit, whole, so one cover holds the frame and the ad.
      id: "jetpack-in-slot",
      run: function (root, ctx) {
        root.querySelectorAll("div[id^='google_ads_iframe'] > [class*='jpplatform']").forEach(function (jp) {
          var box = jp.parentElement, r = jp.getBoundingClientRect();
          if (!box || r.width < 100 || r.height < 40) return;
          try { if (isOutOfPageSlot(box) || PV.pageSizedEl(box)) return; } catch (e) { return; }
          ctx.add(box, "jetpack-in-slot: Jetpack's ad in a Google slot", true);
        });
      },
    },
    {
      // Jetpack Digital rich-media masthead (traceable source: Jetpack's own
      // markup - a body-level #jpmasthead holding a .jpstage of jp_* modules
      // whose media loads from ads.jetpackdigital.com; Fox News home, three
      // reports 2026-09-11). Expanded (478px) it sits over the top of the
      // page; on scroll or its own X it collapses to a 212px position:fixed
      // strip (.jpfixed) - still the ad, which findTopBar had been taking for
      // the site's header. The GAM out-of-page slot that loads it is only a
      // spacer (skipped in the slot pass). Cover the masthead whole as a
      // top-level overlay: its click-layer stacks above an inside cover, and a
      // fixed target gets a fixed cover (covers.js). The earlier ad-video-src
      // rule still covers it while it plays video; the whole-cover dedupe
      // folds the two into one.
      id: "jetpack-masthead",
      run: function (root, ctx) {
        var seen = new Set();
        root.querySelectorAll("#jpmasthead, .jpstage").forEach(function (el) {
          var unit = (el.id === "jpmasthead") ? el : ((el.closest && el.closest("#jpmasthead")) || el);
          if (seen.has(unit)) return;
          seen.add(unit);
          var media = unit.querySelectorAll("img,video,iframe"), fromJp = false;
          for (var i = 0; i < media.length && !fromJp; i++) {
            try { fromJp = /(^|\.)jetpackdigital\.com$/i.test(new URL(media[i].currentSrc || media[i].getAttribute("src") || "", location.href).hostname); } catch (e) {}
          }
          if (!fromJp) return;
          var r = unit.getBoundingClientRect();
          if (r.width < 200 || r.height < 40 || r.height > innerHeight * 0.95) return;
          unit.__prismForceOverlay = true;
          ctx.add(unit, "jetpack-masthead", true);
        });
      },
    },
    {
      // Jetpack Digital's top unit on a phone (B-658, 2026-12-01, foxnews.com read in Safari on an iPhone from the Mac: a banner of
      // the window's width stood bare over the site's header). The source is Jetpack's own markup: `#jp_peakwrapper`, a box in
      // the page's flow at the very top, holds `#jp_peak_<n>` fixed behind the page with the panels (`jppanel`) of jp_* modules
      // whose pictures load from ads.jetpackdigital.com. Its `.jpstage` is empty and of no size, and there is no `#jpmasthead`,
      // so the masthead rule passed it by; the Google slot that loads it is out of page and a spacer. The wrapper is the unit:
      // it is the part of the page the ad shows through, and it scrolls away with the page.
      id: "jetpack-peak",
      run: function (root, ctx) {
        root.querySelectorAll("#jp_peakwrapper").forEach(function (unit) {
          var media = unit.querySelectorAll("img,video,iframe"), fromJp = false;
          for (var i = 0; i < media.length && !fromJp; i++) {
            try { fromJp = /(^|\.)jetpackdigital\.com$/i.test(new URL(media[i].currentSrc || media[i].getAttribute("src") || "", location.href).hostname); } catch (e) {}
          }
          if (!fromJp) return;
          var r = unit.getBoundingClientRect();
          if (r.width < 200 || r.height < 40 || r.height > innerHeight * 0.95) return;
          ctx.add(unit, "jetpack-peak: Jetpack's ad at the top of the page", true);
        });
      },
    },
    {
      // Primis outstream player (traceable source: Primis's own ad markup -
      // the player [id^='primis_player'] holds #adContainerDiv with #adVpaid /
      // #adIma slots, and its ad video is video#adVideoElement; AP News
      // 2026-09-13, 340x191: a VPAID ad from cdn1.extremereach.io with no IMA
      // iframe on the page, so neither the IMA rule nor the host list had it).
      // An ad is playing when the ad container holds a video with a source
      // or a visible IMA iframe, or the player shows its own "Skip Ad"; cover
      // the player box whole. Editorial playback (the site's own video in
      // #videoContainerDiv) never lights this.
      id: "primis-outstream",
      run: function (root, ctx) {
        root.querySelectorAll("[id^='primis_player'], .prms-player").forEach(function (pl) {
          var box = (pl.id && pl.id.indexOf("primis_player") === 0) ? pl : (pl.querySelector("[id^='primis_player']") || pl);
          var r = box.getBoundingClientRect();
          if (r.width < 120 || r.height < 60 || PV.pageSized(r)) return;
          if (r.width >= 400 && r.height >= 200) return;   // player-sized: the video veil's (its 400px floor)
          var adc = box.querySelector("#adContainerDiv, [id^='adContainerDiv']");
          if (!adc) return;
          var on = false;
          try {
            adc.querySelectorAll("video").forEach(function (v) { if (on) return; var s = v.currentSrc || v.getAttribute("src") || ""; if (s && !v.ended && v.getBoundingClientRect().width >= 100) on = true; });
            if (!on) adc.querySelectorAll("iframe").forEach(function (f) { if (!on && /imasdk\.googleapis/.test(f.src || "") && f.getBoundingClientRect().width >= 100) on = true; });
            if (!on) { var els = box.querySelectorAll("div,span,button"); for (var i = 0; i < els.length && !on; i++) { var t = PV.ownText(els[i]); if (t && /^skip ad$/i.test(t) && PV.elVisible(els[i])) on = true; } }
          } catch (e) {}
          if (on) ctx.add(box, "primis-outstream", true);
        });
      },
    },
    {
      // The platform's own AD MENU (traceable source: the "Ad Options" /
      // "Report this ad" / "Why am I seeing this ad?" / "Hide this ad" controls
      // a platform hangs on an ad unit and nothing else). LinkedIn's right-rail
      // 300x250 (report 2026-09-12): a src-less iframe in hashed classes, no
      // "Ad" text - only its "Ad Options" dialog ("Report this ad") says what
      // it is, and that dialog is in the DOM hidden until opened. So: from the
      // menu text (visible or not) climb to the first modest ancestor holding
      // a piece of media at least 200px wide (iframe, img, video), then cover
      // that media's own wrapper (the same-size box around it) - not the
      // ancestor, which on LinkedIn also holds the footer links.
      id: "ad-menu",
      run: function (root, ctx) {
        var AD_MENU = /^(ad options|report (this )?ad|why (am i seeing )?this ad\??|hide (this )?ad|stop seeing this ad|about this ad|this ad is not relevant)$/i;
        var base = (root === document) ? document.body : root;
        // First ask the page's whole text, in one call, whether any of these words is in it at all: a text node that reads one
        // of them is part of that text, so a page without them has nothing for the walk to find and the walk is not made
        // (2026-11-27, the survey's profile, B-601: on cbssports.com this walk took 14 ms of each look and found nothing).
        try { if (!/ad options|report (this )?ad|why (am i seeing )?this ad|hide (this )?ad|stop seeing this ad|about this ad|this ad is not relevant/i.test(base.textContent || "")) return; } catch (eT) {}
        var tw = document.createTreeWalker(base, NodeFilter.SHOW_TEXT), tn, seen = 0, done = new Set();
        while ((tn = tw.nextNode()) && seen++ < 40000) {
          var tt = tn.nodeValue && tn.nodeValue.trim();
          if (!tt || tt.length > 32 || !AD_MENU.test(tt)) continue;
          var host = tn.parentElement; if (!host) continue;
          if (host.closest && host.closest("[" + PV.A("ui") + "],[" + PV.A("veil") + "]")) continue;
          var an = host.parentElement, media = null;
          for (var d = 0; an && d < 10 && an !== document.body && an !== document.documentElement; d++, an = an.parentElement) {
            var ar = an.getBoundingClientRect();
            if (PV.pageSized(ar) || ar.width * ar.height > innerWidth * innerHeight * 0.35) break;
            var ms = an.querySelectorAll("iframe,img,video"), best = null, bestW = 0;
            for (var i = 0; i < ms.length; i++) { var mr = ms[i].getBoundingClientRect(); if (mr.width >= 200 && mr.height >= 100 && mr.width > bestW) { bestW = mr.width; best = ms[i]; } }
            if (best) { media = best; break; }
          }
          if (!media || done.has(media)) continue;
          done.add(media);
          ctx.add(PV.unitAround(media, 6), "ad-menu: " + tt);
        }
      },
    },
    {
      id: "x-promoted",
      // X / Twitter (traceable source: X's own ad markup). A promoted post,
      // and the Explore page's promoted event hero, sit in X's ad-placement
      // tracking wrapper <div data-testid="placementTracking"> (report
      // 2026-09-12:, data-testid=eventHero >
      // placementTracking > videoPlayer, 598x336 - X's classes are hashed, so
      // no selector could name it and the bare "Ad" label has no ad-ish class
      // around it). The unit is the enclosing <article> (a promoted post) when
      // it is about the wrapper's size, else the wrapper itself (the hero).
      // Promoted trends carry X's own "Promoted by ..." line in a
      // [data-testid="trend"] cell.
      host: /(^|\.)(x\.com|twitter\.com)$/i,
      run: function (root, ctx) {
        // placementTracking is NOT ad-only: X wraps EVERY embedded video
        // player in one (four reports 2026-09-12, organic video posts veiled:
        // placementTracking > videoPlayer > videoComponent > video, 0:05 to
        // 3:03 long, no "Ad" anywhere). It marks an ad only when it wraps the
        // whole post - the <article> is inside it - or sits in the Explore
        // event hero, X's promoted spotlight.
        root.querySelectorAll("[data-testid='placementTracking']").forEach(function (pt) {
          var r = pt.getBoundingClientRect();
          if (r.width < 120 || r.height < 60) return;
          var artIn = pt.querySelector("article");
          if (artIn) {
            var ar = artIn.getBoundingClientRect();
            if (ar.height < innerHeight * 1.6) ctx.add(artIn, "x-promoted: placementTracking around the post", true);
            return;
          }
          var hero = pt.closest && pt.closest("[data-testid='eventHero']");
          if (!hero) return;   // a video player's own tracking box: not an ad
          // The hero: the wrapper is one absolute-fill child of the hero, its
          // caption overlay ("Spend $5 & Get $200 in Bonuses!") a SIBLING on
          // top of it (second report 2026-09-12: the link text clickable over
          // the veil). Cover the outermost same-size box, which holds both.
          ctx.add(PV.unitAround(hero, 8), "x-promoted: event hero", true);
        });
        // X's own disclosure on a promoted post: a short leaf reading "Ad"
        // (header, top right) or "Promoted" (older layout, bottom left) -
        // never inside the post's own text (data-testid=tweetText).
        root.querySelectorAll("article").forEach(function (art) {
          var ar = art.getBoundingClientRect();
          if (ar.width < 200 || ar.height < 80 || ar.height > innerHeight * 1.6) return;
          var spans = art.querySelectorAll("span,div"), hit = null;
          for (var i = 0; i < spans.length && !hit; i++) {
            var s = spans[i], t = PV.ownText(s);
            if (!t || t.length > 8 || !/^(ad|promoted)$/i.test(t)) continue;
            if (s.closest && s.closest("[data-testid='tweetText'],[data-testid='placementTracking']")) continue;
            var sr = s.getBoundingClientRect();
            if (sr.width <= 0 || sr.width > 90 || sr.height > 30) continue;
            hit = t;
          }
          if (hit) ctx.add(art, "x-promoted: " + hit + " label", true);
        });
        root.querySelectorAll("[data-testid='trend']").forEach(function (tr) {
          var els = tr.querySelectorAll("span,div"), hit = false;
          for (var i = 0; i < els.length && !hit; i++) { var t = PV.ownText(els[i]); if (t && t.length < 40 && /^(promoted( by\b.*)?|ad)$/i.test(t)) hit = true; }
          if (hit) ctx.add(tr, "x-promoted: trend");
        });
      },
    },
    {
      // YouTube's inline HOVER preview (traceable source: YouTube's own
      // ytd-video-preview / #video-preview, a page-level box that opens over
      // the tile under the mouse and plays it). Over a veiled ad tile it is
      // the ad again, above the cover (2026-09-12). Cover the preview while at least 60% of it lies on
      // a veiled target; over an ordinary tile it is left alone.
      id: "youtube-hover-preview",
      host: /(^|\.)youtube\.com$/i,
      run: function (root, ctx) {
        if (!PV.veils || !PV.veils.size) return;
        root.querySelectorAll("ytd-video-preview, #video-preview").forEach(function (pv) {
          var pr = pv.getBoundingClientRect();
          if (pr.width < 120 || pr.height < 60) return;
          var over = false;
          PV.veils.forEach(function (c, t) {
            if (over || t === pv || !t.isConnected) return;   // never itself: YouTube moves ONE preview box from tile to tile
            var tr = t.getBoundingClientRect();
            var w = Math.min(pr.right, tr.right) - Math.max(pr.left, tr.left), h = Math.min(pr.bottom, tr.bottom) - Math.max(pr.top, tr.top);
            if (w > 0 && h > 0 && w * h >= pr.width * pr.height * 0.6) over = true;
          });
          if (!over) return;
          // An INSIDE cover, never a forced overlay: YouTube animates the
          // preview box open (it grows past the tile's edges), and an overlay
          // placed at sweep time stayed where the box started - "the veil
          // moves to the left and overlaps the ad veil next to it", report
          // 2026-09-12. A child cover rides the box through the animation.
          ctx.add(pv, "youtube-hover-preview", true);
        });
      },
    },
  ];

  // ---------------------------------------------------------------- collect
  function slotMatch(el) {
    for (var i = 0; i < SLOT_SELECTORS.length; i++) { try { if (el.matches(SLOT_SELECTORS[i])) return SLOT_SELECTORS[i]; } catch (e) {} }
    return "?";
  }
  // A [class*='ad…'] substring selector also matches classes where "ad" is
  // merely the tail of a word: Hulu's hero banner is "Masthead__container"
  // (reported 2026-08-29), and Thread/Download/Broadcast/Head/Load/Read are
  // all waiting. The "ad" must start a word: the character before it in the
  // class token must not be a letter.
  // A GAM OUT-OF-PAGE unit paints its creative OUTSIDE the slot's own box
  // (traceable source: GPT's out-of-page slots - interstitials, anchors, and
  // Fox's Jetpack masthead at ".../hp/oop_0"). The slot's container is a
  // spacer: Fox's sat 1897x212 inside a 0px-tall `.gam-inst` slot while the
  // ad itself was a body-level #jpmasthead, so the art landed on page content
  // once the person closed the ad, and rode the scroll into where the ad had
  // been (reports 2026-09-11). Skip the container / iframe when its GPT unit
  // path says out-of-page, or when the publisher's slot element around it has
  // no height (the box overflows a collapsed slot: nothing is laid out there).
  function isOutOfPageSlot(el) {
    var id = el.id || "";
    if (!/^google_ads_iframe/.test(id)) return false;
    if (/\/oop([_\/]|$)|out-?of-?page|interstitial/i.test(id)) return true;
    var slot = el.parentElement;
    if (el.tagName === "IFRAME" && slot) slot = slot.parentElement;   // iframe -> __container__ -> the publisher's slot
    try {
      if (slot && slot !== document.body && slot !== document.documentElement &&
          slot.getBoundingClientRect().height === 0 && el.getBoundingClientRect().height > 0) return true;
    } catch (e) {}
    return false;
  }
  // A slot whose ad is drawn in a frame of the site's own (Pandora: div.region-adBanner holding a pandora.com frame in which
  // Google's tag draws the creative; reports 2026-09-12 and 2026-11-18) is covered only while that frame holds something.
  // Pandora keeps the slot and its frame on the page with nothing in them, and a cover there covers nothing. Read only where
  // the browser lets a page read its own frame (same origin, a real address, loaded); every other frame is judged as before,
  // and any doubt reads as filled. An empty slot is looked at again on every sweep, so one that fills is covered then.
  function emptyOwnFrameSlot(el) {
    try {
      var frames = el.tagName === "IFRAME" ? [el] : el.querySelectorAll("iframe");
      if (frames.length !== 1) return false;
      var f = frames[0], src = f.getAttribute("src") || "";
      if (!/^(https?:)?\//i.test(src)) return false;               // a written frame (about:blank, no address) is not judged here
      if (new URL(src, location.href).origin !== location.origin) return false;
      var d = f.contentDocument;
      if (!d || d.readyState !== "complete" || !d.body) return false;
      var sized = function (n) { var r = n.getBoundingClientRect(); return r.width >= 20 && r.height >= 20; };
      var MEDIA = "iframe, img, video, canvas, object, embed, svg, a";
      if ([].some.call(d.body.querySelectorAll(MEDIA), sized)) return false;
      if (String(d.body.innerText || "").trim()) return false;
      // nothing of the page's own beside the frame either (PRISM's cover and button are not the page's)
      if (el !== f && [].some.call(el.querySelectorAll(MEDIA), function (n) { return n !== f && !(n.closest && n.closest("[" + PV.A("veil") + "], [" + PV.A("ui") + "]")) && sized(n); })) return false;
      return true;
    } catch (e) { return false; }
  }
  function isSlotWrapper(el, sel) {
    if ((el.getAttribute("role") || "") === "banner") return true;
    var m = /^\[class\*='([^']*)'\]$/i.exec(sel); if (!m) return false;
    var needle = m[1].toLowerCase(), toks = PV.classStr(el).split(/\s+/);
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i].toLowerCase();
      if (t.indexOf(needle) >= 0 && /(^|[-_])(wrapper|outer|region|zone)$/.test(t)) return true;
    }
    return false;
  }
  function adWordFalse(el, sel) {
    var m = /^\[class\*='(ad[^']*)'\]$/i.exec(sel); if (!m) return false;
    var needle = m[1].toLowerCase(), toks = PV.classStr(el).split(/\s+/);
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i].toLowerCase(), at = t.indexOf(needle);
      while (at >= 0) {
        if (at === 0 || !/[a-z]/.test(t.charAt(at - 1))) return false;   // a real "ad…" token
        at = t.indexOf(needle, at + 1);
      }
    }
    return true;   // every occurrence was mid-word
  }

  /**
   * All ad elements on the page right now, deduped innermost-only (a container
   * holding another target is not the ad) except for `whole` targets, which
   * win over anything nested inside them. Returns { targets:Set, why:Map }.
   */
  // AN AD SLOT UNDER A VIDEO THAT IS PLAYING IS NOT ON SHOW (B-630, 2026-11-28, a report from reuters.com in Safari on an iPhone:
  // a cover stayed on the player while the story's own video played; the player keeps its ad parts, Connatix's `cnx-ad-slot`
  // video and link, in place at the player's size after the ad, under the story's video, and each matched a slot selector).
  // Asked of the page itself: a video beside the slot, in the same box, that is playing and lies over most of the slot, and
  // that the browser names before any part of the slot at the slot's middle. During an ad the story's video is not playing,
  // so the ad keeps its cover. Only a slot with a video beside it pays for the question.
  function underPlayingVideo(el) {
    try {
      if (typeof document.elementsFromPoint !== "function") return false;
      var r = el.getBoundingClientRect(), over = null;
      if (!(r.width > 0 && r.height > 0)) return false;
      for (var box = el.parentElement, lv = 0; box && lv < 6 && box !== document.body && !over; lv++, box = box.parentElement) {
        var vids = box.getElementsByTagName("video");
        for (var i = 0; i < vids.length && i < 12 && !over; i++) {
          var v = vids[i];
          if (v === el || el.contains(v) || v.paused || v.ended || !(v.readyState >= 2) || !(v.currentTime > 0)) continue;
          var vr = v.getBoundingClientRect();
          var ix = Math.min(r.right, vr.right) - Math.max(r.left, vr.left), iy = Math.min(r.bottom, vr.bottom) - Math.max(r.top, vr.top);
          if (ix > 0 && iy > 0 && ix * iy >= r.width * r.height * 0.8) over = v;
        }
      }
      if (!over) return false;
      var x = Math.max(1, Math.min(innerWidth - 2, r.left + r.width / 2)), y = Math.max(1, Math.min(innerHeight - 2, r.top + r.height / 2));
      if (!(y > r.top && y < r.bottom && x > r.left && x < r.right)) return false;   // its middle is off the screen: not asked
      var at = document.elementsFromPoint(x, y) || [];
      for (var j = 0; j < at.length; j++) {
        var n = at[j];
        if (n.hasAttribute && (n.hasAttribute(PV.A("veil")) || n.hasAttribute(PV.A("ui")))) continue;
        if (n === over) return true;
        if (n === el || el.contains(n)) return false;
      }
      return false;
    } catch (e) { return false; }
  }
  PV.underPlayingVideo = underPlayingVideo;
  // Instagram: from a label up to the post it stands on, the first box around it that holds the media (a video, or a picture of
  // 200 px or more, not the avatar) and is the size of a post. On a wide window a box wider than four fifths of it is the page,
  // not a post. On a phone every post is as wide as the window (B-633, 2026-11-28, two reports from instagram.com in Safari on
  // an iPhone: an ad stood bare, as the walk stopped at the first box of the window's width; and a post with the AI label had
  // only its header line covered), so there the stop is a box taller than three windows, which is the feed.
  // In the feed the post is the <article>, header and words and all (2026-11-28, a second report on 0.9.111: the cover made
  // from the ad's link took the picture alone and left the advertiser's name above it and the words under it in view, and being
  // the inner of two it put out the cover of the whole post that the label had asked for). The walk is for the pages with no
  // <article>, the reels.
  function igUnit(from) {
    try {
      var art = from && from.closest ? from.closest("article") : null;
      if (art) { var rr = art.getBoundingClientRect(); if (rr.width >= 300 && rr.height >= 300 && rr.height <= innerHeight * 3) return art; }
    } catch (eA) {}
    var an = from, unit = null, box = null, wide = innerWidth >= 700;
    for (var ad = 0; an && ad < 16; ad++, an = an.parentElement) {
      var ar = an.getBoundingClientRect();
      if (ar.width < 300 || ar.height < 300) continue;
      if (wide ? ar.width > innerWidth * 0.8 : ar.height > innerHeight * 3) break;
      if (!box && ar.width >= 400 && ar.height >= 500) box = an;
      if (an.querySelector("video,[aria-label='Video player']")) { unit = an; break; }
      var bigImg = Array.prototype.some.call(an.querySelectorAll("img"), function (im) { return im.getBoundingClientRect().width >= 200; });
      // A box found by its picture is not yet the unit when a box close above it holds the video (B-647, 2026-11-29, a report
      // from a reel opened out of a message in Safari on an iPhone: the layer of buttons and words over a reel holds a picture
      // and stands beside the video, not around it; the cover on that layer left the video outside it, and its sound went on).
      // The box above is taken when it is within eight levels and no more than a quarter taller: the same reel, not a list.
      if (bigImg) {
        unit = an;
        for (var up = an.parentElement, ud = 0; up && ud < 8; ud++, up = up.parentElement) {
          var ur = up.getBoundingClientRect();
          if (ur.height > ar.height * 1.25 || ur.width > ar.width * 1.25) break;
          if (ur.width >= 300 && ur.height >= 300 && up.querySelector("video")) { unit = up; break; }
        }
        break;
      }
    }
    return unit || box;
  }
  function collectTargets() {
    var targets = new Set(), why = new Map(), wholeCovers = new Set();
    var inUnit = [];   // [the ad server's container, the unit named in it]: nothing else of the container is a target (B-717)
    if (!document.body) return { targets: targets, why: why };
    if (hostIs(NO_ADS_HOSTS) || updHost(UPD.noAds)) return { targets: targets, why: why };
    var mySites = UPD.sites.length ? updSites() : [], never = [];
    mySites.forEach(function (st) { never = never.concat(st.never); });
    var neverQuery = never.join(",");
    var promotedShown = PROMOTED_HOSTS.test(location.hostname) && !prefHere("promotedVeil");   // promoted items left in view by the person
    var ctx = {
      add: function (el, reason, whole) {
        if (!el || !PV.isVisible(el)) return;
        if (promotedShown && PROMOTED_WHY.test(reason)) return;
        // an update's (or the person's) "never cover this here": the element, or anything inside one that matches
        if (neverQuery) { try { if (el.closest && el.closest(neverQuery)) return; } catch (eN) {} }
        if (el.closest && el.closest("[" + PV.A("ui") + "]")) return;   // PRISM's own cards: the look under a cover holds a copy of the covered element (covers.js)
        // an in-page pop held clear (src/inpage-pops.js, spec section 30): nothing in it is covered, so a cover made before it was held goes
        if (el.closest && el.closest("[" + PV.A("held") + "='clear']")) return;
        if (underPlayingVideo(el)) return;   // a player's ad part left under its story's playing video (B-630)
        if (el.__prismTooBigAt && Date.now() - el.__prismTooBigAt < 15000) return;   // a cover the sweep just dropped for growing to page/column size (any rule)
        targets.add(el); why.set(el, reason);
        if (whole) {
          wholeCovers.add(el);
          targets.forEach(function (t) { if (t !== el && PV.deepContains(el, t)) targets.delete(t); });
        }
      },
    };
    // 120000 text nodes (was 45000): a long LinkedIn feed is one document
    // that only grows as you scroll, and a promoted post far down was covered
    // (2026-09-12) - the budget ran out above it.
    var roots = PV.collectRoots(), budget = 120000;
    var active = SITE_RULES.filter(function (r) { return !UPD.kill[r.id] && (!r.host || hostIs(r.host)); });
    // The selector and site passes are cheap and run for EVERY root; only the
    // text walker below is budget-limited, else deep feed ads get no pass.
    for (var ri = 0; ri < roots.length; ri++) {
      var root = roots[ri];
      try {
        root.querySelectorAll(SLOT_QUERY).forEach(function (el) {
          // Inside a main video player (YouTube's #movie_player, any
          // .html5-video-player) the ad chrome is the VIDEO veil's business:
          // YouTube keeps an empty div.video-ads.ytp-ad-module there at all
          // times, and covering it veils the whole player at page load.
          if (el.closest && el.closest(".html5-video-player")) return;
          var sm = slotMatch(el);
          if (adWordFalse(el, sm)) return;
          // The heading of a Taboola widget is no slot (B-646, 2026-11-28, a report from usatoday.com on an iPhone: a cover of
          // 64x32 on the widget's heading, beside the cover of its paid item). Its classes, trc_rbox_header and
          // trc_rbox_header_span, hold the widget's name, so the widget's selector finds them; the heading is the widget's
          // title and holds no ad.
          if (sm === "[class*='trc_rbox']" && /(^|\s)trc_rbox_header/.test(PV.classStr(el)) && !/(^|\s)trc_rbox(\s|$)/.test(PV.classStr(el))) return;
          // An ad SLOT is never the whole page: MSN's .ad-banner-wrapper spans
          // the viewport for a moment at load (reported 2026-08-29: full-screen
          // veil, then gone). Skip page-sized elements, and any element a
          // cover just had to abandon for growing that big (covers.js).
          // (an IMA ad iframe is player-sized by nature - it belongs to the video veil, not here)
          try {
            if (el.tagName === "IFRAME" && /imasdk\.googleapis/.test(el.src || "")) {
              // Player-sized: the video veil's. A SMALL player is below that
              // veil's 400px floor - an OUTSTREAM unit (AP News's Primis
              // player, 340x191, IMA iframe + a Flashtalking creative, report
              // 2026-09-13): cover its box like a display ad, whole. The IMA
              // iframe is the traceable signal (Google IMA SDK = an ad is
              // playing there); it goes when the ad does, and so does the cover.
              // A player that says itself what it plays keeps this frame in place, shown, while the story's own video plays
              // (B-618, 2026-11-27, usatoday.com as a phone: a cover of 300 by 158 lay on the story's video for all of its
              // 46 s, the player's state "content"). There the player's state is the signal, and it has its own rule.
              try { if (el.closest("[data-pbs-root]")) return; } catch (ePb) {}
              // Connatix keeps its ads' frames in place too, clear (opacity 0) while no ad is on (B-709, 2026-12-26, alternet.org: with
              // the story's video paused three covers of 306x159 lay on it). Its ad on show is found by its own slot.
              try { if (getComputedStyle(el).opacity === "0" && el.closest("[class*='cnx-']")) return; } catch (eCx) {}
              var ir = el.getBoundingClientRect();
              if (ir.width >= 120 && ir.height >= 60 && (ir.width < 400 || ir.height < 200)) {
                var ou = PV.unitAround(el, 8);
                if (!PV.pageSized(ou.getBoundingClientRect())) ctx.add(ou, "outstream-ima", true);
              }
              return;
            }
          } catch (eI) {}
          try { if (PV.pageSizedEl(el)) return; } catch (eS) {}
          if (el.__prismTooBigAt && Date.now() - el.__prismTooBigAt < 15000) return;
          // A WRAPPER around a slot is not the slot (MSN .ad-banner-wrapper,
          // role=banner, holds display-ads which are covered on their own).
          if (isSlotWrapper(el, sm)) return;
          // An out-of-page GAM container is a spacer; its ad paints elsewhere.
          if (isOutOfPageSlot(el)) return;
          // a slot whose own-site frame holds nothing yet is no ad (Pandora, 2026-11-18)
          if (emptyOwnFrameSlot(el)) return;
          // Outbrain's widget of one paid item is covered whole: the strip with its own "Sponsored" label, inside it, is no smaller ad (B-695)
          ctx.add(el, "slot-selector: " + sm, el.tagName === "DIV" && /^outbrain_widget_/.test(el.id || "") && PV.creativeFrame(el));
        });
      } catch (e) {}
      // ad-stack slots (publisher ad-management wrappers), filled ones only
      try {
        root.querySelectorAll(STACK_QUERY).forEach(function (el) {
          if (el.closest && el.closest(".html5-video-player")) return;
          if (!stackFilled(el)) return;
          try { if (PV.pageSizedEl(el)) return; } catch (eS2) {}
          if (el.__prismTooBigAt && Date.now() - el.__prismTooBigAt < 15000) return;
          var sk = stackMatch(el);
          ctx.add(el, "ad-stack: " + sk, AD_STACKS.some(function (s) { return s.whole && s.stack === sk; }));
        });
      } catch (e2) {}
      // A Taboola widget taller than the screen is skipped above as page-sized (2026-11-23, four reports from CBS News on an
      // iPhone: a column of paid items 400x1233 on a 440x796 screen stood bare). There the unit is each paid item: a .videoCube
      // that carries Taboola's own disclosure link. An item of a smaller widget was left to the widget's cover until B-591
      // (2026-11-26, cnbc.com): there the widgets of one paid item each got no cover at any size, so the paid item of a
      // one-item widget is named whatever the widget's size. A smaller widget of several items is still left to its own cover.
      try {
        root.querySelectorAll(".videoCube").forEach(function (it) {
          // The label may stand outside the item, at the foot of its widget (survey 2026-11-27, cbssports.com on a phone: cards of
          // one paid item 414x866 to 414x999 on a 440x836 screen stood bare). Taboola's own class trc-content-sponsored on the
          // widget says every item in it is paid; a widget of mixed items has trc-content-hybrid and is not read this way.
          if (!it.querySelector("[class*='disclosure_link']") && !it.closest(".trc_rbox.trc-content-sponsored")) return;
          var w = it.parentElement, inWidget = false;
          for (var d = 0; w && w !== document.body && d < 14; d++, w = w.parentElement) {
            if (!w.matches("[id^='taboola-'], [class*='trc_rbox'], [class*='trc_related'], [data-widget-id*='taboola']")) continue;
            inWidget = true;
            // a smaller widget of several items keeps its own cover; a widget of this one item is the item
            if (!PV.pageSizedEl(w) && w.querySelectorAll(".videoCube").length > 1) return;
          }
          if (!inWidget) return;
          var tr = it.getBoundingClientRect();
          // One paid item may itself be most of a phone's screen (B-591, 2026-11-26, four reports from an article on cnbc.com on an
          // iPhone: items with an upright picture, 400x824 on a 440x796 screen, kept the picture bare and had a cover on the text
          // alone, from the label's own search). The item carries Taboola's own label, so it is no wrapper and not the page: it is
          // covered whole up to 2.2 screens tall.
          if (tr.width < 100 || tr.height < 50 || tr.height > innerHeight * 2.2) return;
          ctx.add(it, "taboola-item: Taboola's paid label on the item", true);
        });
      } catch (eT) {}
      // Mobkoi's screen-high creative (B-598, 2026-11-26, reuters.com on an iPhone): the ad's own element `mbk-container` stands in
      // the ad server's container beside the server's frame and is wider than it, the whole width of the screen where the
      // container keeps the page's margins. The unit is that element, so no edge of the ad shows beside the cover.
      try {
        root.querySelectorAll("div[id^='google_ads_iframe'] > mbk-container").forEach(function (mb) {
          // A sticky box above it is no fixed layer (B-642, 2026-11-28, two reports from usatoday.com on an iPhone, the second
          // with the report's new lines: the ad stood bare because the site's label box around the slot, `aside.gnt_x__lbl`, is
          // sticky, and this rule left everything in a fixed or sticky box to the pop guard). The ad moves with the page there.
          // Only a box fixed to the window is the pop guard's.
          if (fixedLayer(mb, true)) return;
          var br = mb.getBoundingClientRect();
          if (br.width < 100 || br.height < 50 || br.height > innerHeight * 3) return;
          // Its cover is laid over the page, never put into the ad (2026-11-27, reuters.com in Safari on an iPhone on 0.9.95: the ad
          // stood bare all the same, with only the cover of the server's small frame at its top, and the page failed again and
          // again). The element is a shadow host with no slot, so its cover went into the ad server's container at a layer under
          // the ad's own, which draws at the top layer number; and a new element in that container is a change the ad's script
          // can answer. Over the page the cover is above every layer and nothing in the ad's tree is touched.
          mb.__prismForceOverlay = true; mb.__prismTuckable = true;   // in the page, not over it: its cover may go under the site's header (covers.js, B-645)
          ctx.add(mb, "mobkoi-creative: the ad's own element in the ad server's container", true);
        });
      } catch (eK) {}
      // ClipCentric's screen-high creative (B-717, 2026-12-28, five reports from an article on reuters.com on an iPhone: a still ad
      // and a video ad, each the height of the screen, stood bare, and on the video a cover came and went again and again). The
      // source is the vendor's own mark, `data-cc-id`, on the elements it puts in the ad server's container beside the server's
      // frame; its media comes from aka.clipcentric.com. The container is 300 wide; the ad's box in it is the width of the screen
      // and is a window onto a layer fixed to the screen. The cover went by turns on the server's frame and on the container, for
      // the frame is inside the container and the inner of two wins. The unit is the ad's box at its widest outside the fixed
      // layer, covered over the page as Mobkoi's is; the container and the frame beside the box are then no targets of their own.
      try {
        root.querySelectorAll("div[id^='google_ads_iframe'] > div").forEach(function (own) {
          var box = own.parentElement;
          if (own.hasAttribute(PV.A("why")) || own.hasAttribute(PV.A("ui")) || own.hasAttribute("data-ura-button")) return;
          if (!(own.hasAttribute("data-cc-id") || own.querySelector("[data-cc-id]"))) return;
          if (fixedLayer(own, true)) return;
          var unit = own, ur = unit.getBoundingClientRect();
          if (ur.width < 100 || ur.height < 250 || ur.height > innerHeight * 3) return;
          for (var d = 0; d < 5; d++) {
            var wider = null, wr = null;
            for (var k = 0; k < unit.children.length; k++) {
              var c = unit.children[k], cr = c.getBoundingClientRect();
              if (cr.width > ur.width + 4 && cr.width <= innerWidth + 4 && cr.height >= ur.height * 0.9 && cr.height <= ur.height * 1.1 && getComputedStyle(c).position !== "fixed") { wider = c; wr = cr; break; }
            }
            if (!wider) break;
            unit = wider; ur = wr;
          }
          unit.__prismForceOverlay = true; unit.__prismTuckable = true;
          ctx.add(unit, "clipcentric-creative: the ad's own box in the ad server's container", true);
          if (targets.has(unit)) inUnit.push([box, unit]);
        });
      } catch (eCc) {}
      // Paid items of a recommendation feed that is taller than the screen, so no cover takes the feed whole. Each network marks
      // an item with a class of its own and sends its paid links through its own click address; that address is the source, so an
      // item that links elsewhere (the site's own story in the same feed) is never covered. One search of the page for all of them.
      //   MGID (B-594, 2026-11-26, four reports from futurism.com on an iPhone: `.mgbox` 408x2887, items `.mgline`, links to
      //     clck.mgid.com)
      //   ZergNet (survey 2026-11-27, tmz.com on a phone: `#zergnet-widget-<id>` 408x604 on a 440x836 screen reads as page-sized,
      //     items `.zergentity` 196x259, links to www.zergnet.com)
      //   Revcontent (survey 2026-11-27, tasteofhome.com on a phone: `#rc-widget-<id>` 398x3605, items `.rc-item`, links to
      //     smeagol.revcontent.com and trends.revcontent.com)
      try {
        root.querySelectorAll(PAID_ITEM_QUERY).forEach(function (it) {
          var net = null;
          for (var k = 0; k < PAID_ITEMS.length && !net; k++) { if (it.matches(PAID_ITEMS[k].item)) net = PAID_ITEMS[k]; }
          if (!net) return;
          var a = it.querySelector("a[href*='" + net.host + "']");
          if (!a) return;
          try { var ah = new URL(a.href, location.href).hostname; if (ah !== net.host && ah.slice(-net.host.length - 1) !== "." + net.host) return; } catch (eU) { return; }
          if (net.box) { var bx = it.closest(net.box); if (bx && !PV.pageSized(bx.getBoundingClientRect())) return; }
          var mr = it.getBoundingClientRect();
          if (mr.width < 100 || mr.height < 50 || mr.height > innerHeight * 2.2) return;
          ctx.add(it, net.why, true);
        });
      } catch (eM) {}
      // A label the page draws from an attribute, with no text of its own in the page (B-584, CBS News, 2026-11-26: the picture of a
      // paid item carries `data-asset-label="Sponsored"` and the style sheet draws the word from it, so the search of the page's text
      // below never met it). The unit is the item's article, or what the label's own search finds around it.
      try {
        root.querySelectorAll("[data-asset-label]").forEach(function (lb) {
          var v = (lb.getAttribute("data-asset-label") || "").trim();
          if (!v || v.length > 28 || !BADGE.test(v) || /^(ad|ads)$/i.test(v)) return;
          var lr = lb.getBoundingClientRect(); if (lr.width <= 0 || lr.height <= 0) return;
          var unit = lb.closest ? lb.closest("article") : null;
          if (unit) { var ur = unit.getBoundingClientRect(); if (ur.width < 100 || ur.height < 50 || PV.pageSized(ur)) unit = null; }
          if (!unit) unit = badgeUnit(lb, false, false);
          if (unit) ctx.add(unit, "badge-label: " + v, true);
        });
      } catch (eA) {}
      for (var si = 0; si < active.length; si++) {
        try { active[si].run(root, ctx); } catch (e) {}
      }
      // Site entries from a rule update or the person's own rules: data only. Each `cover` selector's elements are covered (or the
      // nearest ancestor that matches `closest`), when `text` is given only where an element inside reads exactly one of its words.
      if (mySites.length) {
        var t0 = Date.now();
        mySites.forEach(function (st) {
          st.cover.forEach(function (sel) {
            try {
              root.querySelectorAll(sel).forEach(function (el) {
                var target = st.closest ? (el.closest ? el.closest(st.closest) : null) : el;
                if (!target || target === document.body || target === document.documentElement) return;
                if (st.text) {
                  var hit = false, cands = target.matches(st.text.sel) ? [target] : Array.prototype.slice.call(target.querySelectorAll(st.text.sel), 0, 20);
                  for (var ci = 0; ci < cands.length && !hit; ci++) { if (st.text.equals.indexOf((cands[ci].textContent || "").trim().toLowerCase()) >= 0) hit = true; }
                  if (!hit) return;
                }
                try { if (PV.pageSized(target.getBoundingClientRect())) return; } catch (eP) {}
                ctx.add(target, (st.own ? "own-rule: " : "update: ") + st.id, st.whole);
              });
            } catch (eU) {}
          });
        });
        // a page these entries slow down goes without them: three passes in a row over 30 ms and they are dropped until the next load
        if (Date.now() - t0 > 30) { if (++updSlow >= 3) { UPD.sites = []; PV.rulesInfo.dropped.push("(site entries: too slow on this page)"); } } else updSlow = 0;
      }
      // Generic "Ad"/"Sponsored" label walker within this root's light tree.
      // Skipped on LABEL_WALKER_OFF hosts (Amazon), where "Sponsored" tags
      // shopping results rather than ad units.
      var base = (root === document) ? document.body : root;
      var sponsoredOnly = LABEL_WALKER_OFF.test(location.hostname);
      var walker = ((sponsoredOnly && promotedShown) || updHost(UPD.labelOff)) ? null : document.createTreeWalker(base, NodeFilter.SHOW_TEXT), n;
      while (walker && (n = walker.nextNode()) && budget > 0) {
        budget--;
        var t = n.nodeValue && n.nodeValue.trim();
        if (!t || t.length > 28) continue;
        var tl = t.toLowerCase(), isSection = SECTION_AD.test(t) || UPD.section[tl] === true;
        if (sponsoredOnly) { if (tl !== "sponsored") continue; isSection = false; }
        if (!BADGE.test(t) && UPD.badge[tl] !== true && !isSection) continue;
        var host = n.parentElement;
        if (!host) continue;
        if (inSearchUi(host)) continue;
        if (menuLink(host, t)) continue;
        // YouTube TV's "Sponsored" tray sits outside the player but is the video's ad chrome: the video veil's (2026-11-06, a small
        // second cover at the top left during its ad slots)
        if (host.closest && host.closest("ytu-ads-title-tray")) continue;
        if (/^(ad|ads)$/i.test(t)) {
          var okBare = false, hn = host, hd = 0;
          while (hn && hd < 3) { if (AD_LABEL_CLS.test(PV.classStr(hn))) { okBare = true; break; } hn = hn.parentElement; hd++; }
          if (!okBare) continue;
        }
        var hr = host.getBoundingClientRect();
        if (hr.width <= 0 || hr.height <= 0) continue;
        if (huluHousePromo(host)) continue;
        // cybernews.com's line under the title of a sponsored article ("This article is sponsored and contains advertising",
        // `.compliance-note`): the word is a link in a sentence about the page a person opened, not a label on a unit (B-722: at
        // desktop width the article's top, 980x182, was covered for it)
        if (host.closest && host.closest(".compliance-note")) continue;
        // Facebook's story viewer, mobile layout: a label its own rule did not read (not in a span, or marked hidden from
        // readers) still takes the whole story, not the header around the label (2026-12-29)
        if (/(^|\.)facebook\.com$/i.test(location.hostname)) {
          var fst = null; try { fst = fbmStory(host); } catch (eFs) {}
          if (fst) { ctx.add(fst, "facebook-sponsored: " + t + " label on a story (mobile layout)", true); continue; }
        }
        var unit = sponsoredOnly ? amazonItem(host) : null;
        unit = unit || badgeUnit(host, false, isSection);
        if (unit) ctx.add(unit, (isSection ? "section-label: " : "badge-label: ") + t, isSection);
      }
    }
    // In-page pops held by a cover (src/inpage-pops.js): a unit over a page that stopped scrolling is covered whole, with its close
    // cut out, since a clear one would leave the page looking frozen
    if (PV.inpageCovers) PV.inpageCovers.forEach(function (rec, el) {
      if (!el.isConnected) { PV.inpageCovers.delete(el); return; }
      el.__prismForceOverlay = true;
      ctx.add(el, "in-page pop: " + rec.reason, true);
    });
    inUnit.forEach(function (bu) { targets.forEach(function (t) { if (t !== bu[1] && (t === bu[0] || bu[0].contains(t)) && !bu[1].contains(t)) targets.delete(t); }); });
    // Innermost-only dedupe, whole-covers winning.
    // Every pair is asked, so the question is kept to one call of the browser's own contains() where it can be: a target that is
    // in no shadow tree is inside another only if that one contains it (2026-11-27, the survey's profile).
    var arr = Array.from(targets), inShadow = new Map();
    arr.forEach(function (t) { var sh = true; try { var rt = t.getRootNode ? t.getRootNode() : null; sh = !rt || rt.nodeType === 11; } catch (eR) {} inShadow.set(t, sh); });
    // An ad stack's box with one ad lying over another in it is one ad to a person, and gets one cover (B-696, 2026-12-25, a report
    // from soapspoiler.com on an iPhone: in Mediavine's box of 378x250 a video ad of 378x213 lay over a banner of 320x50, each
    // with its own cover, one on the other, and the covers changed places as the ads did). Only when the box holds them both.
    arr.forEach(function (a) {
      if (!/^ad-stack: /.test(why.get(a) || "") || wholeCovers.has(a)) return;
      var held = arr.filter(function (b) { return b !== a && (inShadow.get(b) ? PV.deepContains(a, b) : a.contains(b)); });
      if (held.length < 2) return;
      var ar = a.getBoundingClientRect(), rs = held.map(function (b) { return b.getBoundingClientRect(); });
      if (!rs.every(function (r) { return r.left >= ar.left - 8 && r.top >= ar.top - 8 && r.right <= ar.right + 8 && r.bottom <= ar.bottom + 8; })) return;
      for (var i = 0; i < held.length; i++) for (var j = i + 1; j < held.length; j++) {
        if (held[i].contains(held[j]) || held[j].contains(held[i])) continue;
        var x = rs[i], y = rs[j], w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
        if (w > 0 && h > 0 && w * h >= 0.5 * Math.min(x.width * x.height, y.width * y.height)) { wholeCovers.add(a); return; }
      }
    });
    arr.forEach(function (a) {
      arr.forEach(function (b) {
        if (a === b || !targets.has(a) || !targets.has(b)) return;
        if (inShadow.get(b) || typeof a.contains !== "function" ? !PV.deepContains(a, b) : !a.contains(b)) return;
        if (wholeCovers.has(a)) targets.delete(b); else targets.delete(a);
      });
    });
    why.forEach(function (v, k) { if (!targets.has(k)) why.delete(k); });
    return { targets: targets, why: why };
  }

  PV.SLOT_SELECTORS = SLOT_SELECTORS;
  PV.AD_STACKS = AD_STACKS;
  PV.SITE_RULES = SITE_RULES;
  PV.BADGE = BADGE;
  PV.SECTION_AD = SECTION_AD;
  PV.badgeUnit = badgeUnit;
  PV.collectTargets = collectTargets;
  // Why an element and the boxes around it are no target, for a report of a bare ad (B-642, 2026-11-28, a report from
  // usatoday.com on an iPhone: a screen-high creative in the ad server's container stood bare, the same page built in the tests
  // is covered, and the report could not say which test turned the live one away). One line for each box that fails a test
  // or matches a rule's search, from the element up: tags, sizes and the tests' names, never the page's text.
  PV.whyNot = function (el) {
    var out = [];
    try {
      for (var n = el, i = 0; n && n !== document.documentElement && i < 16 && out.length < 12; n = PV.parentAcross(n), i++) {
        var f = [], cs = getComputedStyle(n), r = n.getBoundingClientRect();
        try { if (n.matches(SLOT_QUERY)) f.push("slot"); } catch (e1) {}
        try { if (n.matches(STACK_QUERY)) f.push("stack"); } catch (e2) {}
        if (!PV.isVisible(n)) f.push("unseen");
        if (cs.position === "fixed" || cs.position === "sticky") f.push(cs.position);
        if (cs.opacity !== "1") f.push("o" + cs.opacity);
        if (cs.display === "contents") f.push("contents");
        if (n.getAttribute && n.getAttribute(PV.A("held"))) f.push("held-" + n.getAttribute(PV.A("held")));
        if (n.__prismTooBigAt) f.push("big " + Math.round((Date.now() - n.__prismTooBigAt) / 1000) + "s");
        try { if (PV.pageSizedEl(n, r)) f.push("page"); } catch (e3) {}
        try { if (underPlayingVideo(n)) f.push("video"); } catch (e4) {}
        if (f.length) out.push(i + " " + n.tagName + " " + Math.round(r.width) + "x" + Math.round(r.height) + " " + f.join(","));
      }
    } catch (e) {}
    return out;
  };

  // The stored rules, read once as the page starts (one key a read: Firefox refuses a list of keys on some pages). Until they are
  // read, and whenever anything here fails, the packaged rules stand. Turning the switch off is seen at the next page load.
  try {
    chrome.storage.local.get("pv:ui", function (r1) {
      if (chrome.runtime.lastError) return;
      var on = !!(r1 && r1["pv:ui"] && r1["pv:ui"].packUpdates);
      chrome.storage.local.get("pv:rules", function (r2) {
        var held = (!chrome.runtime.lastError && r2 && r2["pv:rules"]) || null;
        chrome.storage.local.get("pv:rules:mine", function (r3) {
          var mine = (!chrome.runtime.lastError && r3 && r3["pv:rules:mine"]) || null;
          if (!held && !mine) return;
          try { PV.applyRulesFromStore(on, held, mine, chrome.runtime.getManifest().version); } catch (eA) {}
        });
      });
    });
  } catch (eS) {}
})();
