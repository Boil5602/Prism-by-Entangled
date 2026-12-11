/*
  PRISM Veil - VIDEO AD BREAKS (spec sections 26/27). One fixed cover over the
  main player while a break runs: art with a slow drift, an Intermission card
  with the player's own countdown, a hole over a reachable Skip, muted
  underneath, and the show back the instant the break ends.

  Two ad signals, both measured, never guessed:
    1. The IMA / DAI SDK's own events, published by ima-hook.js to
       <html data-prism-ad="active"> (+ data-prism-adpod / data-prism-adrem).
    2. SSAI_AD_SOURCES - a registry of players whose ads are server-stitched:
       each row names the source and the player's OWN ad-mode marker.

  The veil is a small state machine with ONE invariant, re-asserted every tick:
    mode "ad"    -> an ad is on: opaque cover over the whole player + muted.
    mode "pause" -> the show is deliberately paused: same cover, Paused card.
    (no veil)    -> nothing.
  Detection drives everything. We never poke the player except two deliberate,
  single (never looped) actions a human asked for: Resume, and the one pause at
  a break's end when "Pause after break" is set.
*/
(function () {
  "use strict";
  var PV = window.__prismVeilNS || (window.__prismVeilNS = {});

  var SKIP_UI = /^\s*skip(\s*(ad|ads|intro|recap))?\s*$/i;
  var MAX_VIDEO_BREAK_MS = 300000;  // 5 min: no break is trusted past this
  var AD_END_GRACE_MS = 2500;       // hold the ad veil this long after the marker drops
  var AD_MIN_HOLD_MS = 1500;        // a fresh ad veil never drops sooner (player re-layout at ad start)
  var AD_GAP_HOLD_MS = 10000;
  var PLAYER_GONE_MS = 700;         // a collapsed or detached player with no ad marker this long is a player gone, not a pod gap
  var holdTraceAt = 0, pauseWhyAt = 0;
  var skipAt = 0;   // the human clicked Skip through the hole: no end-grace, no gap hold - uncover as the marker drops
  // The clip-path hole lets a real click reach the control directly (0.7.98),
  // bypassing the cover's forwarder: notice it here.
  addEventListener("click", function (e) {
    try {
      if (!vidVeil || vidVeil.mode !== "ad" || !vidVeil.cover || !vidVeil.cover.__holeEl) return;
      var el = vidVeil.cover.__holeEl, t = e.target;
      if (t === el || (el.contains && el.contains(t))) { skipAt = Date.now(); trace("skip clicked (direct)" + (e.isTrusted === false ? " by PRISM" : "")); }
    } catch (x) {}
  }, true);
  var SOFT_CONTENT_S = 4;           // a soft (selector-only) ad signal over content dies after this much content playback
  var spottedSrc = false;           // this tick's ad veil is a spotted one (the break watch's), not marked (the service's own)
  var softT0 = -1;                  // content time when the soft signal began        // between two ads in a pod the player loads (paused/buffering, marker off): hold, not uncover
  var PAUSE_SETTLE_MS = 1800;       // let a pause-after-break pause take effect
  var RESUME_GRACE_MS = 2500;       // after Resume, ignore lingering ad labels

  // ---------------------------------------------------------------- registry
  // Fields:
  //   host          - hostname gate (RegExp); required for generic containers
  //   container     - the player root (must be on screen and >400x200)
  //   adClass       - exact class the container gains during an ad
  //   adSelector    - OR: a selector inside the container present only during an ad
  //   adBadge       - OR: the player's own on-screen "Ad"/"Advertisement" label text
  //   pausePanel    - class regex: a label inside such a panel is a PAUSE AD,
  //                   never an ad break: the ad unit gets a display cover
  //                   (rules.js pause-panel-ad); the pause veil, if on, covers
  //                   the player with the panel's return button cut out
  //   authoritative - this signal REPLACES the SDK flag (which lingers on some players)
  //   displayWins   - the player's on-screen countdown beats the SDK clock
  //   breakTimer    - that countdown spans the whole break (no per-ad self-count)
  //   veilTarget    - element to size the veil to (default: the largest <video>)
  //   pauseVeil     - false: never show the pause intermission on this player
  //   endGraceMs    - per-player end-of-ad grace (default AD_END_GRACE_MS)
  //   resumeVia     - "control": Resume clicks the player's own play control
  //                   first (raw play() leaves its UI thinking it is paused);
  //                   default: raw play() first, control only if still paused
  //   adInfo(cont)  - { count: "N of M" | null, remaining: seconds | null }
  // Pluto TV's stream (traceable source: the addresses Pluto's own web player fetches, 2026-11-07). A programme's segments come from a
  // clip path (<n>_pluto/clip/<id>/.../dash/...), and each ad creative from an address that names it (<n>_ad/creative/<id>_ad/...),
  // one 30 s creative after another through a break. Read from the page's resource timings, nothing fetched or blocked. A segment is
  // fetched ahead of its play by the player's buffer, so each change is dated by the buffer's lead at that moment.
  var plutoStream = {
    on: false, adFrom: 0, showFrom: 0,
    lead: function () {
      try { var v = PV.mainVideo(); if (v && v.buffered && v.buffered.length) return Math.max(0, Math.min(20, v.buffered.end(v.buffered.length - 1) - v.currentTime)) * 1000; } catch (e) {}
      return 6000;
    },
    take: function (name) {
      var path = String(name || "").split("?")[0];
      if (!/plutotv\.net\/|pluto\.tv\//i.test(path)) return;
      var now = Date.now();
      if (/_ad%2Fcreative%2F|_ad\/creative\//i.test(path)) { if (this.adFrom <= this.showFrom) this.adFrom = now + this.lead(); }
      // any other media segment of Pluto's (a programme's clip folder, whoever owns it; its just-in-time packager; Pluto's own promos)
      // is the show: on the first live try the programme came from a studio's clip folder, not Pluto's, and the veil never ended
      else if (/siloh[^/]*\.plutotv\.net\//i.test(path) && /\/(clip|jit|dash|hls|mp4)\//i.test(path)) { if (this.showFrom <= this.adFrom) this.showFrom = now + this.lead(); }
    },
    start: function () {
      if (this.on) return;
      this.on = true;
      var self = this;
      try { performance.getEntriesByType("resource").slice(-60).forEach(function (e) { self.take(e.name); }); } catch (e) {}
      try {
        if (typeof PerformanceObserver === "undefined") return;
        var o = new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { self.take(e.name); }); });
        o.observe({ type: "resource" });
      } catch (e2) {}
    },
    adNow: function () {
      this.start();
      var now = Date.now();
      return this.adFrom > 0 && this.adFrom > this.showFrom && now >= this.adFrom;
    }
  };
  // YouTube: the length of the video the person pressed (2026-11-23, a recording from the phone site in iOS Safari: after an ad a
  // video of under three minutes kept its cover and a countdown for twelve seconds). Reached from a list, the page's own data
  // about the video is still the last video's, and the phone site's player has no clock to read, so a short video could not be
  // told from an ad clip by its length. YouTube writes each video's length on its picture in a list (21:13). When a link to a
  // video is pressed, that length is read from the link (or another link on the page to the same video) and kept by the video's
  // id. Observe-only: text the page shows, read at the press.
  var ytLen = {}, ytLenIds = [];
  function ytNoteLink(e) {
    try {
      if (!/(^|\.)youtube\.com$/i.test(location.hostname)) return;
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null; if (!a) return;
      var id = (/[?&]v=([\w-]{11})/.exec(a.getAttribute("href") || "") || [])[1]; if (!id) return;
      var links = document.querySelectorAll("a[href*='v=" + id + "']"), secs = -1;
      for (var i = 0; i < links.length && i < 8 && secs < 0; i++) {
        var tw = document.createTreeWalker(links[i], 4, null), tn, n = 0;
        while ((tn = tw.nextNode()) && n++ < 80) {
          var t = (tn.nodeValue || "").trim();
          if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) { secs = parseClockLong(t); break; }
        }
      }
      if (!(secs > 0)) return;
      if (!(id in ytLen)) { ytLenIds.push(id); if (ytLenIds.length > 40) delete ytLen[ytLenIds.shift()]; }
      ytLen[id] = secs;
    } catch (x) {}
  }
  ["pointerdown", "click"].forEach(function (t) { addEventListener(t, ytNoteLink, { capture: true, passive: true }); });
  // The content's length where the page says it for THIS video: its own data when that is for the video in the address (a page
  // loaded afresh), else the length read from the link that was pressed. 0 when neither says.
  var lastAdDur = 0;   // the length of the last clip seen under a player's ad signal
  function ytKnownLen() {
    var cur = (/[?&]v=([\w-]{11})/.exec(location.search) || [])[1] || "", L = 0;
    if (!cur) return 0;
    var m = document.querySelector("meta[itemprop='duration']");
    var mv = document.querySelector("meta[itemprop='identifier'], meta[itemprop='videoId']");
    if (m && mv && (mv.getAttribute("content") || "") === cur) { var mm = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(m.getAttribute("content") || ""); if (mm) L = (+mm[1] || 0) * 3600 + (+mm[2] || 0) * 60 + (+mm[3] || 0); }
    if (!(L > 0) && ytLen[cur] > 0) L = ytLen[cur];
    return L > 0 ? L : 0;
  }
  PV.ytNoteLink = ytNoteLink;   // tests
  PV.findSkip = function () { return findSkip(); };   // tests

  var SSAI_AD_SOURCES = [
    {
      // Pluto TV (traceable source: the addresses its web player fetches, read from resource timings; see plutoStream above).
      source: "Pluto TV web player stream",
      host: /(^|\.)pluto\.tv$/i,
      container: "#alwaysOnPlayerContainer, .aa-player-skin",
      authoritative: true,
      adNow: function () { return plutoStream.adNow(); },
      adInfo: function () { return { count: "", remaining: null }; }
    },
    {
      // Hulu (traceable source: Hulu web player, also the Store PWA). Regular
      // breaks are server-stitched into the CONTENT stream
      // (#content-video-player) and the player shows an "Ad" badge; VPAID
      // units play in a separate <video id="ad-video-player"> inside
      // div.AdPlayer, which drops AdPlayer--hidden for the duration. Either
      // signal means an ad.
      // A regular break is server-stitched into #content-video-player and shows
      // an "Ad" badge; the .AdUnitView__adBar (with the M:SS countdown) fades
      // out with the controls, so the badge is the signal that persists for the
      // whole ad. The catch: Hulu also paints "Ad" break MARKERS on the seek bar
      // (shown on hover during CONTENT), so the badge is IGNORED when it sits in
      // a scrubber/seek/timeline container (badgeExclude) - that stops mere
      // mouse-over from raising the intermission.
      // A PAUSE ad (.PauseAd--expanded) only shows while paused, so it is left
      // to the pause veil (which covers the whole player and offers Resume).
      source: "Hulu web player",
      host: /(^|\.)hulu\.com$/i,
      container: ".Player__container",
      adSelector: ".AdUnitView__adBar, .AdPlayer:not(.AdPlayer--hidden)",
      adBadge: /^(ad|advertisement)$/i,
      // seek-bar break markers (hover, during content) and the pause-ad overlay
      // both carry "Ad" text but are not an ad BREAK - leave them to hover/pause.
      badgeExclude: /seek|scrub|timeline|progress|marker|cue|slider|rail|pausead/i,
      veilTarget: ".Player__container",
      authoritative: true,
      displayWins: true,
      breakTimer: true,   // the timer counts the WHOLE break, not one ad
      adInfo: function (cont) {
        var t = cont.querySelector(".AdUnitView__adBar__timer");
        var rem = parseClock(t && t.textContent);
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Peacock (traceable source: Peacock web player). Server-stitched, no
      // IMA. During a break the player overlay carries a hashed
      // "adBreakActive-<hash>" class and shows a seconds countdown in a
      // "numericDisplay-<hash>" span. Hashes rotate per build, so match prefix.
      source: "Peacock web player",
      host: /(^|\.)peacocktv\.com$/i,
      container: "#mainContainer",
      adSelector: "[class*='adBreakActive']",
      authoritative: true,
      displayWins: true,
      adInfo: function (cont) {
        var n = cont.querySelector("[class*='adBreakActive'] [class*='numericDisplay'], [class*='numericDisplay']");
        var rem = parseClock(n && n.textContent);
        // Reported 2026-08-29: no time for the first ~30s of a break; the real
        // countdown sits BOTTOM-LEFT of the player. Read it by position.
        if (rem < 0) rem = regionClock(cont, { top: 0.6, left: 0, width: 0.45, height: 0.4 });
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // CNN / Warner Bros Discovery "bolt" player: the container gains fave-ad
      // during an ad; the badge shows ":SS" and "N of M".
      source: "CNN / Warner Bros Discovery bolt player",
      container: ".fave-player-container",
      adClass: "fave-ad",
      adClassRe: /(^|\s)fave-ad(-[a-z]+)?(\s|$)/,   // fave-ad-playing (2026-08-29)
      adBadge: /^(ad|advertisement|ad\s*\d+\s*of\s*\d+)$/i,
      authoritative: true,
      adInfo: function (cont) {
        var rem = null, els = cont.querySelectorAll("span,div,p");
        for (var i = 0; i < els.length; i++) {
          var t = PV.ownText(els[i]);
          if (/^:\d{1,2}$/.test(t)) { rem = parseClock(t); break; }
        }
        return { count: adCountText(cont), remaining: rem };
      }
    },
    {
      // YouTube (traceable source: YouTube's own player; report 2026-08-29 -
      // the display-ad pass had matched the EMPTY, always-present
      // div.video-ads.ytp-ad-module and veiled the whole player at page load).
      // No IMA here. During a break #movie_player carries "ad-showing" (and
      // "ad-interrupting"); the ad module fills with the badge/countdown and
      // the Skip button, which the veil's own Skip passthrough picks up.
      source: "YouTube player",
      host: /(^|\.)youtube\.com$/i,
      container: "#movie_player",
      adClass: "ad-showing",
      // The ad module is EMPTY between breaks (0 children, observed) and is
      // populated for the next ad before the class flips: a second, earlier
      // signal that also bridges the content beat between two ads.
      adSelector: ".video-ads.ytp-ad-module > *",
      // YouTube TV's own inserted ad slot also shows a "Sponsored" tray at the page's top left, outside the player (2026-11-06; PRISM's
      // YouTube TV adapter reads the same tray): visible with that text, it is an ad slot as the player's class is.
      adPage: { host: /(^|\.)tv\.youtube\.com$/i, sel: "ytu-ads-title-tray", text: /sponsored|\bad\b/i },
      // Trace 2026-08-29: ad 1 -> content for ~3s (marker off, content clip
      // playing) -> ad 2. 2.5s grace uncovered into that beat.
      endGraceMs: 4000,
      veilTarget: "#movie_player",
      // pauseVeil was off here (hover previews / scrolling flashed it, 0.7.10);
      // the main video is now pinned to #movie_player and a pause must follow
      // the human's input (0.7.93), so YouTube gets the pause veil like everyone.
      // Between two ads of a pod the marker is off while the <video> already
      // plays ad 2 (trace 2026-08-29: down @12.9s, up at once; the element was
      // playing with a duration). The page declares the CONTENT length
      // (<meta itemprop="duration" content="PT4M13S">); a clip whose duration
      // is anything else is an ad, whatever the marker says.
      isAdClip: function (v) {
        var d; try { d = v.duration; } catch (e) { return false; }
        if (!isFinite(d) || d <= 0) return false;
        // A Short is a short clip by nature, and the phone site plays each one in #movie_player with no clock and no ?v=: every
        // Short read as an ad clip and was covered for its first seconds (report 2026-11-23, m.youtube.com). On a Shorts page the
        // clip's length says nothing; the player's own ad class still does.
        if (/^\/shorts(\/|$)/.test(location.pathname)) return false;
        // The page's declared length counts only if its metadata is for THIS
        // video (SPA navigation leaves the previous video's meta for a while:
        // an 8-minute video was judged an ad clip, 2026-08-29); the length on
        // the link that was pressed counts too (ytKnownLen above).
        var L = ytKnownLen(), lab = null;
        // The meta is stale after SPA navigation, but the player's own clock
        // (.ytp-time-duration, "2:31") names the content's length and is
        // current: a clip as long as the clock says is the content, however
        // short. Report 2026-10-27: a trailer under 3 minutes, reached from the feed, was veiled
        // as an ad clip the moment its preroll ended.
        if (!(L > 0)) {
          lab = document.querySelector("#movie_player .ytp-time-duration"); var lt = lab ? parseClockLong((lab.textContent || "").trim()) : -1;
          if (lt > 0 && Math.abs(d - lt) <= 2) return false;
          // nothing says the content's length and the player has no clock (the phone site): a clip's length alone names no
          // ad, and a short video is not held as one (2026-11-23). The player's own ad class still covers an ad.
          if (!lab) return false;
        }
        // Known content length: an ad is anything else that is ad-length.
        // Unknown: only a genuinely ad-length clip (<= 3 min) counts.
        return L > 0 ? (Math.abs(d - L) > 2 && d <= 180) : d <= 180;
      },
      // The clip is the video itself, for certain: its length is the one the page gives for this video (never the clock, which
      // an ad may fill with its own length). With the ad class off, a cover has nothing to wait for (2026-11-23).
      isContent: function (v) {
        var d; try { d = v.duration; } catch (e) { return false; }
        if (!isFinite(d) || d <= 0 || /^\/shorts(\/|$)/.test(location.pathname)) return false;
        var L = ytKnownLen();
        if (L > 0) return Math.abs(d - L) <= 2;
        // An embed frame has no page to give the video's length (B-597, 2026-11-26, the video box of a Google search on an iPhone:
        // the cover stayed 3 to 4 s into a trailer of 2:22 after its ad, the wait meant for the gap between two ads). There the
        // clip is the video when the player's ad module is empty again, the player draws its own seek bar (measured: none while
        // an ad plays, there from the video's first 0.2 s) or its clock shows this clip's length, and the clip's length is not
        // the length of the ad clip that was just covered.
        if (!/^\/embed/.test(location.pathname)) return false;
        var mod = document.querySelector("#movie_player .video-ads.ytp-ad-module");
        if (mod && mod.children.length) return false;
        if (lastAdDur > 0 && Math.abs(d - lastAdDur) <= 1) return false;
        if (document.querySelector("[class*='ProgressBarDragContainer'], #movie_player .ytp-progress-bar[aria-valuemax]")) return true;
        var lab = document.querySelector("#movie_player .ytp-time-duration"), lt = lab ? parseClockLong((lab.textContent || "").trim()) : -1;
        return lt > 0 && Math.abs(d - lt) <= 2;
      },
      authoritative: true,
      displayWins: true,
      adInfo: function (cont) {
        var rem = -1, t;
        var d = cont.querySelector(".ytp-ad-duration-remaining, [class*='ad-duration-remaining']");
        if (d) rem = parseClock((d.textContent || "").trim());
        if (rem < 0) {   // "Ad 1 of 2 · 0:15", "Ad · 0:15", or the preview countdown "5"
          var els = cont.querySelectorAll(".ytp-ad-text, [class*='ad-badge'], [class*='ad-info'] span, .ytp-ad-preview-text, [class*='ad-preview-text']");
          for (var i = 0; i < els.length && rem < 0; i++) {
            t = (els[i].textContent || "").trim(); var m = t.match(/(\d{1,2}:\d{2})/);
            if (m) rem = parseClock(m[1]); else if (/^\d{1,2}$/.test(t) && /preview/.test(els[i].className + "")) rem = parseInt(t, 10);
          }
        }
        if (rem < 0) {   // "clean player" chrome (2026): "Sponsored" badge, the time on hover -
          // read any M:SS in the ad module's text, aria-label or title, hidden or not
          var mod = cont.querySelector(".video-ads") || cont, nodes = mod.querySelectorAll("*");
          for (var k = 0; k < nodes.length && rem < 0; k++) {
            var n = nodes[k], cands = [PV.ownText(n), n.getAttribute("aria-label") || "", n.getAttribute("title") || ""];
            for (var c = 0; c < cands.length && rem < 0; c++) { var mc = cands[c] && cands[c].length < 80 && cands[c].match(/(\d{1,2}:\d{2})/); if (mc) rem = parseClock(mc[1]); }
          }
        }
        if (rem < 0) {
          // YouTube ads are NOT stitched: during ad-showing the <video> IS the
          // ad clip, so its own clock is exact. Short, finite = an ad unit.
          var v = cont.querySelector("video");
          try { if (v && isFinite(v.duration) && v.duration > 0 && v.duration < 600 && clockLive(v)) rem = Math.max(0, v.duration - v.currentTime); } catch (e0) {}
        }
        var count = adCountText(cont);
        if (!count) { var all = cont.querySelectorAll(".ytp-ad-text, [class*='ad-badge'], [class*='ad-info']"); for (var j = 0; j < all.length; j++) { var mm = (all[j].textContent || "").match(/(\d+)\s*of\s*(\d+)/i); if (mm) { count = mm[1] + " of " + mm[2]; break; } } }
        return { count: count, remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Kick (traceable source: Kick's own ad chrome, reported 2026-08-30 on
      // a VOD - data-testid="ad-learn-more" / "ad-fullscreen", a "26s left"
      // tabular-nums span, an "Ad 1 of 1" label, "Why this ad?"). Ads are
      // stitched into the stream; the chrome is the signal. Both the live
      // channel player and VOD pages use #injected-channel-player.
      source: "Kick player",
      host: /(^|\.)kick\.com$/i,
      container: "#injected-channel-player",
      adSelector: "[data-testid='ad-learn-more'], [data-testid='ad-fullscreen'], [data-testid^='ad-overlay'], button[aria-label^='Why this ad']",
      authoritative: true,
      displayWins: true,
      resumeVia: "control",
      adInfo: function (cont) {
        var rem = -1, count = null, els = cont.querySelectorAll("span,div,p");
        for (var i = 0; i < els.length && (rem < 0 || !count); i++) {
          var t = PV.ownText(els[i]); if (!t || t.length > 20) continue;
          var m1 = t.match(/^(?:(\d{1,2}):)?(\d{1,2})s?\s*left$/i);
          if (m1 && rem < 0 && adElVisible(els[i])) rem = m1[1] ? (+m1[1]) * 60 + (+m1[2]) : +m1[2];
          var m2 = t.match(/^ad\s*(\d+)\s*of\s*(\d+)$/i);
          if (m2 && !count) count = m2[1] + " of " + m2[2];
        }
        if (rem < 0) rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: count || adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // SOOP (sooplive) web player (traceable source: SOOP's stitched-ad chrome
      // #player .da_area - display:none during content; during an ad it holds
      // #da_btn_click "View ad page - 00:00" (the ad's clock) and #da_btn_skip
      // "NN seconds until ad SKIP" that becomes the Skip control; measured
      // 2026-08-29. NOT #videoLayerCover: that click-cover also shows outside
      // ads (false veil reported 0.7.131). IMA units draw the imasdk iframe.
      source: "SOOP web player",
      host: /(^|\.)(sooplive\.com|sooplive\.co\.kr|afreecatv\.com)$/i,
      container: "#player",
      adSelector: ".da_area, iframe[src*='imasdk.googleapis.com']",
      authoritative: true,
      displayWins: false,
      resumeVia: "control",
      adInfo: function (cont) {
        var rem = -1, b = cont.querySelector("#da_btn_click");
        if (b && adElVisible(b)) { var mm = (b.textContent || "").match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/); if (mm) rem = mm[3] != null ? (+mm[1]) * 3600 + (+mm[2]) * 60 + (+mm[3]) : (+mm[1]) * 60 + (+mm[2]); }
        if (rem < 0) rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Twitch (traceable source: Twitch web player, report 2026-08-28 from
      // /choc: a 1316x740 .video-player__overlay presentation layer with an
      // "Ad" label beside it, no cover). Breaks are server-stitched
      // (SureStream) into the one <video>; the overlay carries the player's
      // "Ad" / "Ad N of M" label and a countdown (data-a-target
      // video-ad-label / video-ad-countdown, ad-banner-* test selectors).
      // The squeezeback DISPLAY ad (.stream-display-ad__*, present in the DOM
      // during content) is a banner beside the stream, not a break: excluded.
      source: "Twitch web player",
      host: /(^|\.)twitch\.tv$/i,
      container: ".video-player",
      resumeVia: "control",   // a torn-down live stream ignores a raw play() (2026-08-29)
      adSelector: "[data-a-target='video-ad-label'], [data-a-target='video-ad-countdown'], [data-test-selector^='ad-banner']",
      // "Ad", "Ad 2 of 3", or the label with the clock riding in the same
      // element ("Ad · 0:14"): all count.
      adBadge: /^(ad|advertisement|ad\s*\d+\s*of\s*\d+)(\s*[·•|:\-]?\s*\d{1,2}:\d{2})?$/i,
      badgeExclude: /seek|scrub|timeline|progress|marker|slider|stream-display-ad|sda-/i,
      veilTarget: ".video-player",
      authoritative: true,
      displayWins: true,
      breakTimer: true,
      adInfo: function (cont) {
        // The countdown sits at the top of the player next to "Ad". Its
        // element/format are not pinned (Twitch rebuilds hashed classes), so:
        // any short text in the overlay that reads like a clock - "0:14",
        // ":14", "14", "14s", "14 sec" - nearest to the Ad badge wins.
        // Observed 2026-08-28 (DevTools, /kaicenat): <span data-a-target=>Ad (0:16)</span> next to a <p>Ad</p>. The clock
        // is embedded in the label text, so pull M:SS out of it.
        var c = cont.querySelector("[data-a-target='video-ad-countdown']");
        var cm = c && (c.textContent || "").match(/(\d{1,2}:\d{2})/);
        var rem = cm ? parseClock(cm[1]) : -1;
        if (rem < 0) {
          var overlay = cont.querySelector(".video-player__overlay") || cont;
          var els = overlay.querySelectorAll("*"), badge = null, cands = [];
          for (var i = 0; i < els.length; i++) {
            var t = PV.ownText(els[i]); if (!t || t.length > 24) continue;
            if (/^(ad|advertisement)(\s*\d+\s*of\s*\d+)?\b/i.test(t) && !badge) badge = els[i];
            var m = t.match(/(\d{1,2}:\d{2})/) || t.match(/^:?(\d{1,3})\s*(s|sec|seconds?)?\s*$/i) || t.match(/\b(\d{1,3})\s*(s|sec|seconds?)$/i);
            if (m) cands.push({ el: els[i], v: m[1].indexOf(":") >= 0 ? parseClock(m[1]) : parseInt(m[1], 10) });
          }
          var best = null;
          cands.forEach(function (k) {
            if (!(k.v >= 0 && k.v < 600)) return;
            var d = 99;
            if (badge) { var a = k.el, n = 0; while (a && n < 6) { if (a.contains(badge)) { d = n; break; } a = a.parentElement; n++; } }
            if (!best || d < best.d) best = { d: d, v: k.v };
          });
          if (best && (badge ? best.d < 99 : true)) rem = best.v;
        }
        var count = adCountText(cont);
        if (!count) { var l = cont.querySelector("[data-a-target='video-ad-label']"); var mm = l && (l.textContent || "").match(/(\d+)\s*of\s*(\d+)/i); if (mm) count = mm[1] + " of " + mm[2]; }
        return { count: count, remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Paramount+: DAI fires events for regular breaks; self-promo ads only
      // show an "Advertisement" label, so the badge SUPPLEMENTS the SDK flag.
      // The pause-ad label lingers after resume: count it only while paused.
      source: "Paramount+ player (self-promo / house ads labeled Advertisement)",
      container: ".aa-player-skin",
      resumeVia: "control",   // 2026-08-29: raw play() resumed the video but the skin stayed "paused"
      breakTimer: true,       // the top-left clock counts the WHOLE break
      adBadge: /^advertisement$/i,
      pausePanel: /pause-panel/i,
      authoritative: false,
      displayWins: true,
      // Paramount's ad panel (.ad-info-manager): seconds in the ring
      // (.ad-info-manager-circular-loader-copy), "Ad N of M" in the copy.
      // NEVER fall back to another clock when the ring is momentarily blank -
      // hold the last ring value and count it down locally for a few seconds.
      adInfo: function (cont) {
        // Whole-break clock first (top-left), the per-ad ring only as a
        // fallback: the ring counted "30 -> 0" for the first ad before the HUD
        // switched to the right figure (2026-08-29).
        var rem = -1;
        {
          // The break countdown sits TOP-LEFT of the player (reported
          // 2026-08-29). Among all visible
          // clock-like texts in the skin, prefer one in the top-left region;
          // otherwise the largest value (a whole-break clock beats a per-ad one).
          var cr = cont.getBoundingClientRect(), all = cont.querySelectorAll("span,div,p,b,strong,time"), best = null;
          for (var ti = 0; ti < all.length; ti++) {
            var tt = PV.ownText(all[ti]); if (!tt || tt.length > 24) continue;
            var rr = all[ti].getBoundingClientRect(); if (rr.width <= 0 || rr.height <= 0) continue;
            if (all[ti].closest && all[ti].closest("[data-prism-veil],[data-prism-ui]")) continue;
            var topLeft = (rr.top - cr.top) < cr.height * 0.25 && (rr.left - cr.left) < cr.width * 0.35;
            // Reported 2026-08-29: the top-left break counter is a BARE number
            // ("90, 89, 88"); a colon clock elsewhere read a static "0:30".
            // Bare numbers count only in the top-left region; there they win.
            var pc = -1, bare = /^\d{1,3}$/.test(tt);
            if (bare) { if (!topLeft) continue; pc = parseInt(tt, 10); }
            else { var mm2 = tt.match(/(?:^|\s)(:?\d{1,2}:\d{2}|:\d{2})\s*$/); if (!mm2) continue; pc = parseClock(mm2[1]); }
            if (!(pc >= 0 && pc < 900)) continue;
            var score = (topLeft ? (bare ? 200000 : 100000) : 0) + pc;
            if (!best || score > best.score) best = { score: score, v: pc };
          }
          if (best) rem = best.v;
        }
        if (rem < 0) { var ring = cont.querySelector(".ad-info-manager-circular-loader-copy"); rem = parseClock(ring && ring.textContent); }
        var now = Date.now();
        if (rem >= 0) { this.__hold = { v: rem, t: now }; }
        else if (this.__hold && now - this.__hold.t < 6000) { rem = Math.max(0, this.__hold.v - (now - this.__hold.t) / 1000); }
        else { this.__hold = null; }
        var count = adCountText(cont);
        if (!count) { var cp = cont.querySelector(".ad-info-manager-copy"); var m = cp && (cp.textContent || "").match(/(\d+)\s*of\s*(\d+)/i); if (m) count = m[1] + " of " + m[2]; }
        return { count: count, remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // MSN's article video (B-676, 2026-12-10, a report from an MSN article in Edge on a PC: a video ad played bare, with its
      // Skip button). The player is Video.js (.video-js.vjs-msn) but it sits three shadow roots down (cp-article > video-card >
      // content-video-player), where the page-wide look for a player family never reaches. The ad plays in the player's own
      // #ad_iframe (Bing's ad SDK, adsdk.bing.net, which no hook reads); while it plays, the player's wrapper
      // .content-video-container has the class ad-shown. Read on the live page (2026-12-10, Edge, sound off): the ad frame's box
      // #ad_iframe_container is in the player all the time, with no size while the show plays; it takes the player's size when the
      // ad comes, about 4 s before the show pauses and ad-shown is set, and has no size again when the ad ends and the show plays
      // on. The signal is that box at a size, the class ad-shown, or Video.js's own vjs-ad-playing on the root.
      source: "MSN video player",
      host: /(^|\.)msn\.com$/i,
      container: "(the .video-js inside MSN's shadow roots)",
      find: function () { return msnPlayer(); },
      adNow: function () {
        var c = msnPlayer(); if (!c) return false;
        var w = c.closest(".content-video-container"), f = c.querySelector("#ad_iframe_container");
        return !!((w && w.classList.contains("ad-shown")) || (f && adElVisible(f)) || /(^|\s)vjs-ad-(playing|loading)(\s|$)/.test(c.className + ""));
      },
      authoritative: true,
      displayWins: true,
      resumeVia: "control",
      adInfo: function (cont) {
        var rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    }
  ];
  // The MSN player: looked for through the open shadow roots at most every 1.5 s, and kept while it is in the page.
  var msnAt = 0, msnEl = null;
  function msnPlayer() {
    if (!PV.noMemo) {
      if (msnEl && msnEl.isConnected) return msnEl;
      if (Date.now() - msnAt < 1500) return null;
    }
    msnAt = Date.now(); msnEl = null;
    var roots; try { roots = PV.collectRoots(); } catch (e) { return null; }
    var best = null, ba = 0;
    for (var i = 0; i < roots.length; i++) {
      var all; try { all = roots[i].querySelectorAll(".video-js"); } catch (e2) { continue; }
      for (var j = 0; j < all.length; j++) { var r = all[j].getBoundingClientRect(), a = r.width * r.height; if (a > ba) { ba = a; best = all[j]; } }
    }
    msnEl = best; return best;
  }

  // GENERIC PLAYER - the last row, for every video service not listed above.
  // Its container is the main video's player root (resolved on the fly). Ad
  // signal: the player's own on-screen "Ad" / "Advertisement" / "Ad N of M"
  // badge (same exclusions as Hulu's), plus the IMA/DAI SDK flag which the
  // hook raises on any site. Countdown: any clock-like text in the player,
  // else the SDK clock. Not authoritative: it never overrides a listed row.
  // Registry rows above exist ONLY for a service's non-standard quirks.
  var GENERIC_ROW = {
    source: "generic player",
    generic: true,
    container: "(main video's player)",
    adBadge: /^(ad|advertisement|ad\s*\d+\s*of\s*\d+|sponsored)$/i,
    badgeExclude: /seek|scrub|timeline|progress|marker|cue|slider|rail|pausead|pause-panel|stream-display-ad|sda-/i,
    // Google IMA renders its ad UI in an imasdk.googleapis.com iframe laid over
    // the player (SOOP live, 2026-08-29: 1257x707, no SDK flag reached us):
    // a visible one inside the player IS the break.
    adSelector: "iframe[src*='imasdk.googleapis.com']",
    authoritative: false,
    displayWins: false,
    adInfo: function (cont) {
      var rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
      return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
    }
  };
  // PLAYER FAMILIES - one tier finer than the generic row, one coarser than a
  // site row. Most video sites don't roll their own player: they embed one of
  // a few frameworks, each with stable class fingerprints and its own ad-state
  // markers. A family row applies on ANY host whose page carries the
  // fingerprint (no host gate), sits above the generic row (so it owns the
  // player) and below site rows (registry order: a site row's container wins).
  // Each family's markers are the framework's documented UI classes
  // (traceable source: the framework); a site row exists only for what the
  // family default can't see.
  var PBS_AD_SEL = "[data-pbs-root][data-pbs-player='ads'], [data-pbs-root][data-pbs-ads='playing']", SMALL_W = 280, SMALL_H = 150;
  // THE SMALLEST PLAYER THE VIDEO COVER TAKES (B-618, 2026-11-27: a video player gets the video cover, on a phone too). The
  // sizes were a desktop's: wider than 400 px (480 for a player with no row of its own), and a phone's window is 390 to 440 px
  // wide, so a player there with a margin each side was never taken. In a window narrower than 572 px the least width is 70%
  // of the window (308 px in a window of 440) and the least height half of that; in a wider window nothing changes.
  function minPlayerW(base) { var w = base || 400; try { return Math.min(w, Math.round(innerWidth * 0.7)); } catch (e) { return w; } }
  function minPlayerH(base) { var h = base || 200; return Math.min(h, Math.round(minPlayerW() / 2)); }
  var PLAYER_FAMILIES = [
    {
      // THEOplayer (traceable source: cdn.theoplayer.com/dash/theoplayer/ui.css,
      // read 2026-08-29). The container is Video.js-skinned
      // (.theoplayer-container.video-js.theoplayer-skin) - this row precedes
      // the Video.js one so THEO's own markers win: theo-ad-playing /
      // theo-dai-ad-playing on the container, .theo-ad-remaining-container
      // for the clock, .theoplayer-ad-skip-button (+ -countdown) for Skip.
      family: "THEOplayer", fingerprint: ".theoplayer-container, .theoplayer-skin", container: ".theoplayer-container, .theoplayer-skin",
      adClassRe: /(^|\s)theo-(dai-)?ad-playing(\s|$)/,
      adSelector: ".theoplayer-ad-skip-button, .theo-ad-remaining-container",
      authoritative: false, displayWins: true, resumeVia: "control",
      adInfo: function (cont) {
        var rem = -1, r = cont.querySelector(".theo-ad-remaining-container");
        if (r && adElVisible(r)) { var mm = (r.textContent || "").match(/(\d{1,2}):(\d{2})/); if (mm) rem = (+mm[1]) * 60 + (+mm[2]); }
        if (rem < 0) rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Video.js + videojs-contrib-ads (also videojs-ima, Brightcove Player -
      // Video.js underneath): the player root gains vjs-ad-playing for the
      // ad (vjs-ad-loading while it loads). videojs-ima paints
      // .ima-countdown-div "Ad: 0:15" / "Ad (1 of 2): 0:15"; IMA's own Skip
      // sits in the imasdk iframe (src/ima-frame.js).
      family: "Video.js", fingerprint: ".video-js", container: ".video-js",
      adClassRe: /(^|\s)vjs-ad-(playing|loading)(\s|$)/,
      authoritative: false, displayWins: true, resumeVia: "control",
      adInfo: function (cont) {
        var rem = -1, count = null, cd = cont.querySelector(".ima-countdown-div, .vjs-ad-countdown, [class*='ad-countdown']");
        if (cd && adElVisible(cd)) {
          var t = cd.textContent || "", mm = t.match(/(\d{1,2}):(\d{2})/), cc = t.match(/(\d+)\s*of\s*(\d+)/i);
          if (mm) rem = (+mm[1]) * 60 + (+mm[2]); if (cc) count = cc[1] + " of " + cc[2];
        }
        if (rem < 0) rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: count || adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // JW Player 8: .jwplayer gains jw-flag-ads (jw-flag-ads-vpaid for VPAID)
      // for the whole break; its Skip is .jw-skip (jw-skippable when live),
      // the countdown text sits in the ad's control bar.
      family: "JW Player", fingerprint: ".jwplayer", container: ".jwplayer",
      adClassRe: /(^|\s)jw-flag-ads(-[a-z]+)?(\s|$)/,
      authoritative: false, displayWins: true, resumeVia: "control",
      adInfo: function (cont) {
        var rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Akamai Media Player (2026-11-22, a report from Fox News on an iPhone: a video ad in the site's own player stood bare. The
      // player is in a frame of its own, static.foxnews.com/static/orion/html/video/iframe/, which the manifest now names beside the
      // other player frames). Read in that frame in headless Firefox as a phone, three videos, none with an ad: the root is
      // .amp-player, and it keeps .amp-ads, .amp-ad-container, .amp-ad-info, .amp-ad-count and .amp-ad-time in the page at no size
      // and display none while the show plays; the root's classes then are amp-playing, amp-active, amp-inactive, amp-waiting,
      // amp-ready and the like, never one that starts amp-ad-. The ad signal is the player's own ad container shown, or a root
      // class that starts amp-ad-. Not seen with an ad on: if the player marks its ad another way, nothing is covered.
      family: "Akamai Media Player", fingerprint: ".amp-player", container: ".amp-player",
      adClassRe: /(^|\s)amp-ad-[a-z-]+(\s|$)/,
      adSelector: ".amp-ad-container, .amp-ads.amp-overlay",
      authoritative: false, displayWins: true, resumeVia: "control",
      adInfo: function (cont) {
        var rem = -1, count = null;
        try { var t = cont.querySelector(".amp-ad-time"), tm = t && (t.textContent || "").match(/(\d{1,2}:\d{2})/); if (tm) rem = parseClock(tm[1]); } catch (e) {}
        try { var c = cont.querySelector(".amp-ad-count"), cm = c && (c.textContent || "").match(/(\d+)\s*of\s*(\d+)/i); if (cm) count = cm[1] + " of " + cm[2]; } catch (e2) {}
        return { count: count || adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // Bitmovin Player UI (traceable source: bitmovin-player-ui CSS on npm,
      // read 2026-08-29): the ads UI variant .bmpui-ui-ads is shown for the
      // break (bmpui-hidden otherwise) with .bmpui-ui-label-ad-counter
      // ("Ad 1 of 2"), .bmpui-ui-ad-message-label ("... ends in 10 seconds")
      // and .bmpui-ui-button-ad-skip.
      family: "Bitmovin", fingerprint: ".bitmovinplayer-container", container: ".bitmovinplayer-container",
      adSelector: ".bmpui-ui-ads, .bmpui-ui-ad-status-overlay, .bmpui-ui-button-ad-skip",
      authoritative: false, displayWins: true, resumeVia: "control",
      adInfo: function (cont) {
        var rem = -1, count = null, cnt = cont.querySelector(".bmpui-ui-label-ad-counter"), msg = cont.querySelector(".bmpui-ui-ad-message-label");
        if (cnt && adElVisible(cnt)) { var cc = (cnt.textContent || "").match(/(\d+)\s*(?:of|\/)\s*(\d+)/i); if (cc) count = cc[1] + " of " + cc[2]; }
        if (msg && adElVisible(msg)) { var t = msg.textContent || "", mm = t.match(/(\d{1,2}):(\d{2})/), ss = t.match(/(\d+)\s*s(ec)?/i); if (mm) rem = (+mm[1]) * 60 + (+mm[2]); else if (ss) rem = +ss[1]; }
        if (rem < 0) rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: count || adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    },
    {
      // The player that marks itself with data-pbs-* (USA Today's article video, B-592 and B-618). Its own state is the source:
      // `data-pbs-player="ads"` and `data-pbs-ads="playing"` on its root for the whole run of ads. Until 2026-11-27 a display
      // cover lay on it (rules.js, `player-ad-state`), with no countdown and none of the video cover's controls (2026-11-27,
      // asked for the cover a video ad has elsewhere). On a phone the player is 400 px wide, under the size the other rows need,
      // so the row says it may be small.
      // exact: the state is the player's own word, held for the whole run of ads, so when it goes the break is over and the cover
      // goes at once, with no wait for a next ad (B-622, 2026-11-27: the cover stayed a few seconds over the story's video).
      family: "PBS", fingerprint: "[data-pbs-root]", container: "[data-pbs-root]", veilTarget: PBS_AD_SEL, small: true, exact: true,
      adNow: function () { return !!document.querySelector(PBS_AD_SEL); },
      authoritative: false, displayWins: true,
      adInfo: function (cont) {
        var rem = regionClock(cont, { top: 0, left: 0, width: 1, height: 1 });
        return { count: adCountText(cont), remaining: rem >= 0 ? rem : null };
      }
    }
  ];
  // true when the video cover takes this player's ads, so the display rule leaves it (rules.js)
  PV.videoTakesPlayer = function (el) { try { var r = el.getBoundingClientRect(); return el.matches("[data-pbs-root]") && r.width > SMALL_W && r.height > SMALL_H; } catch (e) { return false; } };
  for (var fi = 0; fi < PLAYER_FAMILIES.length; fi++) { PLAYER_FAMILIES[fi].source = PLAYER_FAMILIES[fi].family + " player"; SSAI_AD_SOURCES.push(PLAYER_FAMILIES[fi]); }
  SSAI_AD_SOURCES.push(GENERIC_ROW);
  // The family whose fingerprint is on the page (first in order), for reports
  // and the pill. Cached briefly: srcHere runs on every tick.
  var famAt = 0, famName = null;
  PV.playerFamily = function () {
    if (Date.now() - famAt < 1000) return famName;
    famAt = Date.now(); famName = null;
    for (var i = 0; i < PLAYER_FAMILIES.length; i++) { try { if (document.querySelector(PLAYER_FAMILIES[i].fingerprint)) { famName = PLAYER_FAMILIES[i].family; break; } } catch (e) {} }
    return famName;
  };
  // Resolve a row's container: a selector for listed rows; the main video's
  // player root for the generic row (only when that video is a real player).
  function rowContainer(s) {
    if (!s) return null;
    if (s.family) return familyContainer(s);
    if (s.find) { var fc = null; try { fc = s.find(); } catch (eF) {} return fc; }
    if (!s.generic) return document.querySelector(s.container);
    var v = PV.mainVideo(); if (!v || !genericPlayer(v)) return null;
    // a listed row already owns this player? then the generic row stays out
    for (var i = 0; i < SSAI_AD_SOURCES.length; i++) { var r = SSAI_AD_SOURCES[i]; if (r.generic || !srcHere(r)) continue; var c = rowContainer(r); if (c && (c === v || c.contains(v))) return null; }
    return controlRoot(v);
  }
  // A family's container: pages embed several players (a hero plus thumbnails)
  // - take the one holding the main video, else the largest on screen.
  function familyContainer(s) {
    var all; try { all = document.querySelectorAll(s.container); } catch (e) { return null; }
    if (!all.length) return null;
    var v = null; try { v = PV.mainVideo(); } catch (e2) {}
    if (v) for (var i = 0; i < all.length; i++) if (all[i].contains(v)) return all[i];
    var best = null, ba = 0;
    for (var j = 0; j < all.length; j++) { var r = all[j].getBoundingClientRect(); var a = r.width * r.height; if (a > ba && r.bottom > 0 && r.top < innerHeight) { ba = a; best = all[j]; } }
    return best;
  }
  function srcHere(s) {
    // a family's mark is looked for in the whole page; the answer is kept for 700 ms (2026-11-26, B-567: asked 14,000 times in
    // 20 s on a large news page, 1.7 s of the page's time). A player that has just come is seen that much later, once.
    if (s.family) {
      var n = Date.now();
      if (s.__hereAt && n - s.__hereAt < 700 && !PV.noMemo) return s.__here;
      var here = false; try { here = !!document.querySelector(s.fingerprint); } catch (e) {}
      s.__hereAt = n; s.__here = here; return here;
    }
    return !s.host || s.host.test(location.hostname);
  }
  // The player's on-screen countdown, found by POSITION: among visible short
  // texts inside the container that read like a clock ("1:23", ":45") or, in
  // the preferred region only, a bare number ("90"), take the one in the
  // region (Paramount+: top-left, Peacock: bottom-left); else the largest
  // clock anywhere. region = { top, left, width, height } as fractions.
  function regionClock(cont, region) {
    var cr = cont.getBoundingClientRect(), all = cont.querySelectorAll("span,div,p,b,strong,time"), best = null;
    for (var i = 0; i < all.length; i++) {
      var el = all[i], tt = PV.ownText(el); if (!tt || tt.length > 24) continue;
      var rr = el.getBoundingClientRect(); if (rr.width <= 0 || rr.height <= 0) continue;
      if (el.closest && el.closest("[data-prism-veil],[data-prism-ui]")) continue;
      var fx = (rr.left - cr.left) / Math.max(1, cr.width), fy = (rr.top - cr.top) / Math.max(1, cr.height);
      var inRegion = fx >= region.left && fx < region.left + region.width && fy >= region.top && fy < region.top + region.height;
      var pc = -1, bare = /^\d{1,3}$/.test(tt);
      if (bare) { if (!inRegion) continue; pc = parseInt(tt, 10); }
      else { var m = tt.match(/(?:^|\s)(:?\d{1,2}:\d{2}|:\d{2})\s*$/); if (!m) continue; pc = parseClock(m[1]); }
      if (!(pc >= 0 && pc < 900)) continue;
      var score = (inRegion ? (bare ? 200000 : 100000) : 0) + pc;
      if (!best || score > best.score) best = { score: score, v: pc };
    }
    return best ? best.v : -1;
  }
  // The "main" video: when a registry player is on the page, the largest
  // <video> INSIDE it - never a hover preview or a feed autoplay that happens
  // to be bigger on screen while the player is scrolled away (YouTube).
  (function () {
    var domMain = PV.mainVideo;
    PV.mainVideo = function () {
      for (var i = 0; i < SSAI_AD_SOURCES.length; i++) {
        var s = SSAI_AD_SOURCES[i]; if (s.generic || !srcHere(s)) continue;   // listed rows only: the generic row derives FROM the main video
        var cont = s.find ? rowContainer(s) : document.querySelector(s.container); if (!cont) continue;
        var vs = cont.querySelectorAll("video"), best = null, bestA = -1;
        for (var j = 0; j < vs.length; j++) { var r = vs[j].getBoundingClientRect(), a = r.width * r.height; if (a > bestA) { bestA = a; best = vs[j]; } }
        if (best) return best;
      }
      return domMain();
    };
  })();
  function authoritativeSsaiPresent() {
    for (var i = 0; i < SSAI_AD_SOURCES.length; i++) {
      var s = SSAI_AD_SOURCES[i];
      if (s.authoritative && srcHere(s) && rowContainer(s)) return true;
    }
    return false;
  }
  function isPausedNow() { var v = PV.mainVideo(); try { return v ? !!v.paused : false; } catch (e) { return false; } }
  // A short, leaf-level, ON-SCREEN element inside the player whose whole text
  // is exactly the ad label. On-screen matters: Paramount parks its label at
  // y=-480 during content.
  function hasAdBadge(cont, re, pausePanelRe, excludeRe) {
    var els = cont.querySelectorAll("span,div,p,button");
    for (var i = 0; i < els.length; i++) {
      var e = els[i], own = PV.ownText(e);
      if (!own || own.length >= 20 || !re.test(own)) continue;
      var vis; try { vis = e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) : true; } catch (x) { vis = true; }
      if (!vis) continue;
      var r = e.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth)) continue;
      // Ancestor-class gates. excludeRe: the label sits in a seek bar / scrubber
      // (Hulu paints "Ad" break MARKERS there, shown on hover during CONTENT) -
      // never a real ad. pausePanelRe: counts only while paused.
      if (excludeRe || pausePanelRe) {
        var pcls = "", a = e;
        for (var d = 0; d < 6 && a; d++) { pcls += " " + PV.classStr(a); a = a.parentElement; }
        if (excludeRe && excludeRe.test(pcls)) continue;
        // A pause-panel ad is not a break (Paramount+, 2026-08-29: the whole
        // player went fullscreen-veiled for what was just a paused show).
        if (pausePanelRe && pausePanelRe.test(pcls)) continue;
      }
      return true;
    }
    return false;
  }
  // Rendered and on-screen: a hidden (display:none / 0-box / off-screen)
  // element does not count as an active ad.
  function adElVisible(el) {
    try {
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.1) return false;
      var r = el.getBoundingClientRect();
      return r.width > 20 && r.height > 20 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    } catch (e) { return true; }
  }
  // Provisional ad (YouTube, 2026-08-29): the <video> swaps to an ad clip
  // (durationchange to a short duration that is not the page's declared
  // content length) BEFORE the player flips ad-showing; four traces showed a
  // perfect cover from its first frame and the flash before it. Cover on the
  // swap at once, as a SOFT signal, and drop it unless the class confirms
  // within EARLY_AD_MS.
  var EARLY_AD_MS = 1500, earlyUntil = 0;
  function noteClipSwap(v) {
    for (var i = 0; i < SSAI_AD_SOURCES.length; i++) {
      var s = SSAI_AD_SOURCES[i];
      if (!s.isAdClip || !srcHere(s)) continue;
      var cont = rowContainer(s); if (!cont || !cont.contains(v)) continue;
      var ad = false; try { ad = s.isAdClip(v) && v.duration < 600; } catch (e) {}
      if (ad) { earlyUntil = Date.now() + EARLY_AD_MS; }
    }
  }
  // A row's page-wide ad mark (adPage: { host, sel, text }): an element anywhere on the page, shown (not [hidden], visible) and saying so.
  function pageAdMark(p) {
    if (p.host && !p.host.test(location.hostname)) return false;
    try {
      var els = document.querySelectorAll(p.sel);
      for (var i = 0; i < els.length; i++) {
        var e = els[i];
        if (!e.hasAttribute("hidden") && adElVisible(e) && (!p.text || p.text.test(e.textContent || ""))) return true;
      }
    } catch (x) {}
    return false;
  }
  /** The registry row whose ad signal is on right now, else null. */
  function ssaiActiveSource() {
    for (var i = 0; i < SSAI_AD_SOURCES.length; i++) {
      var s = SSAI_AD_SOURCES[i];
      if (!srcHere(s)) continue;
      var cont = rowContainer(s);
      if (!cont) continue;
      var r = cont.getBoundingClientRect();
      if (s.small ? (r.width <= SMALL_W || r.height <= SMALL_H) : (r.width <= minPlayerW() || r.height <= minPlayerH())) continue;
      if ((s.adClass && cont.classList.contains(s.adClass)) || (s.adClassRe && s.adClassRe.test(cont.className + ""))) { s.__soft = false; s.__early = false; s.__via = "class"; return s; }
      if (s.adPage && pageAdMark(s.adPage)) { s.__soft = false; s.__early = false; s.__via = "page:" + s.adPage.sel; return s; }
      // a source that reads its signal elsewhere than the player's DOM (Pluto TV: the stream's addresses), asked each look
      if (s.adNow) { var an = false; try { an = !!s.adNow(); } catch (eN) {} if (an) { s.__soft = false; s.__early = false; s.__via = "stream"; return s; } }
      // The ad-mode element must be VISIBLE, not merely present: players keep
      // hidden ad containers in the DOM during playback (Hulu's .PauseAd),
      // and matching a hidden one veils the show mid-play.
      // A selector/badge match while the row's adClass is OFF is a SOFT signal
      // (YouTube leaves ad chrome in .ytp-ad-module ~10s into content, trace
      // 2026-08-29): it bridges a pod gap but cannot hold over playing content.
      if (s.adSelector) { var m = cont.querySelector(s.adSelector); if (m && adElVisible(m)) { s.__soft = !!s.adClass; s.__early = false; s.__via = "selector:" + m.tagName + "." + PV.classStr(m).slice(0, 40); return s; } }
      if (s.adBadge && hasAdBadge(cont, s.adBadge, s.pausePanel, s.badgeExclude)) { s.__soft = !!s.adClass; s.__early = false; s.__via = "badge"; return s; }
      // provisional: the clip just swapped to an ad-length clip, class not yet on
      if (earlyUntil > Date.now() && s.isAdClip) {
        var ev = cont.querySelector("video"), isAd = false; try { isAd = !!(ev && s.isAdClip(ev) && ev.duration < 600); } catch (e) {}
        if (isAd) { s.__soft = true; s.__early = true; s.__via = "early-swap"; return s; }
      }
    }
    return null;
  }
  /** The registry row whose player is on the page (for progress readout). */
  function activeAdSource() {
    for (var i = 0; i < SSAI_AD_SOURCES.length; i++) {
      var s = SSAI_AD_SOURCES[i];
      if (s.adInfo && srcHere(s) && rowContainer(s)) return s;
    }
    return null;
  }
  /** The raw ad signal right now: authoritative SSAI, else the SDK flag or any SSAI. */
  function adSignalOn(ssai) {
    return authoritativeSsaiPresent()
      ? !!ssai
      : (document.documentElement.getAttribute("data-prism-ad") === "active" || !!ssai);
  }

  // ---------------------------------------------------------------- progress
  function parseClock(s) {
    if (!s) return -1; s = ("" + s).trim();
    var m = s.match(/^:?(\d{1,2})(?::(\d{2}))?$/);
    if (!m) return -1;
    return m[2] != null ? (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) : parseInt(m[1], 10);
  }
  function fmtSecs(sec) {
    sec = Math.max(0, Math.round(sec));
    var hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
    var m = (hh ? (mm < 10 ? "0" : "") : "") + mm;
    return (hh ? hh + ":" : "") + m + ":" + (ss < 10 ? "0" + ss : ss);
  }
  // Parse H:MM:SS / MM:SS / M:SS / SS to seconds (-1 if not a clock).
  function parseClockLong(s) {
    if (!s) return -1;
    var p = ("" + s).trim().split(":");
    for (var i = 0; i < p.length; i++) { if (!/^\d+$/.test(p[i])) return -1; }
    if (p.length === 3) return (+p[0]) * 3600 + (+p[1]) * 60 + (+p[2]);
    if (p.length === 2) return (+p[0]) * 60 + (+p[1]);
    if (p.length === 1) return +p[0];
    return -1;
  }
  // The CONTENT position from the player's own seek scrubber. On a stitched
  // (SSAI) stream the video element's currentTime counts ad time too, so it
  // overcounts vs the visible scrubber - but the scrubber is a standard
  // role="slider" whose aria-valuetext is a clock ("0:31 of 42:15"), which is
  // exactly the content time the viewer sees. Trust ONLY a slider whose
  // valuetext carries a clock (so a volume slider - "50%" - is never mistaken
  // for the timeline). { t, d } in seconds, or null.
  function scrubberPosition(box) {
    var root = (box && box.querySelectorAll) ? box : document;
    var sliders = root.querySelectorAll('[role="slider"]');
    for (var i = 0; i < sliders.length; i++) {
      var s = sliders[i];
      // (a) a clock in aria-valuetext ("0:31 of 42:15") - unambiguous, any player.
      var vtext = s.getAttribute("aria-valuetext") || "";
      var clocks = vtext.match(/\d{1,2}:\d{2}(?::\d{2})?/g);
      if (clocks && clocks.length) {
        var tc = parseClockLong(clocks[0]);
        if (tc >= 0) { var dc = clocks.length > 1 ? parseClockLong(clocks[1]) : NaN; return { t: tc, d: (isFinite(dc) && dc > 0) ? dc : NaN }; }
      }
      // (b) numeric aria-valuenow/max, but ONLY on a slider clearly labeled a
      // TIME line (Hulu's .Timeline__slider, aria-label "Timeline") so a volume
      // slider's 0-100 is never read as seconds. A media seek slider expresses
      // these in seconds and reflects the VISIBLE scrubber (content time), which
      // on a stitched stream is what we want - not the element's ad-inclusive clock.
      var label = ((s.getAttribute("aria-label") || "") + " " + PV.classStr(s)).toLowerCase();
      if (!/timeline|seek|scrub|progress|playhead|position/.test(label)) continue;
      var now = parseFloat(s.getAttribute("aria-valuenow"));
      var max = parseFloat(s.getAttribute("aria-valuemax"));
      var min = parseFloat(s.getAttribute("aria-valuemin"));
      if (!isFinite(min)) min = 0;
      if (isFinite(now) && isFinite(max) && max - min >= 30 && now >= min && now <= max) {
        return { t: now - min, d: max - min };
      }
    }
    return null;
  }
  // The player's own VISIBLE time text - the surest content clock, because it
  // is literally what the viewer sees on the scrubber. Players show elapsed as
  // a plain clock ("7:15") and remaining as a NEGATIVE one ("-11:49", Hulu's
  // .Timeline__remainingTimestamp). Scan leaf elements in the player box for
  // both. On a stitched stream this is content time (ads excluded), unlike the
  // element's currentTime. { t, r } in seconds (either may be NaN), or null.
  function timestampReadout(box) {
    var root = (box && box.querySelectorAll) ? box : document;
    var els = root.querySelectorAll("div,span,p,time");
    var elapsed = NaN, remaining = NaN;
    for (var i = 0; i < els.length && i < 5000; i++) {
      var e = els[i];
      if (e.childElementCount || (e.hasAttribute && e.hasAttribute("data-prism-veil"))) continue;
      var txt = PV.ownText(e); if (!txt || txt.length > 9) continue;
      var m = txt.match(/^(-)?(\d{1,2}:\d{2}(?::\d{2})?)$/);
      if (!m) continue;
      var secs = parseClockLong(m[2]); if (secs < 0) continue;
      if (!PV.elVisible(e)) continue;
      if (m[1]) { if (!isFinite(remaining)) remaining = secs; }   // "-11:49"
      else if (!isFinite(elapsed)) elapsed = secs;                // "7:15"
    }
    return (isFinite(elapsed) || isFinite(remaining)) ? { t: elapsed, r: remaining } : null;
  }
  // While paused, the show's position: elapsed and remaining. Prefer the
  // player's visible timestamps, then the scrubber ARIA (both content time,
  // matching what the viewer sees); fall back to the element clock only when
  // neither is available (which on a stitched stream includes ad time).
  // A LIVE stream's running time, when the page shows one: an HH:MM:SS clock
  // visible within the player's horizontal span and up to 320px below it
  // (SOOP: <span id="time">04:46:46</span> in the broadcast-info strip,
  // 2026-08-29; Twitch/Kick uptime displays are shaped the same). Prefer an
  // element whose id/class says time/uptime/duration.
  function liveUptime(box) {
    try {
      var b = (box || document.body).getBoundingClientRect();
      var els = document.querySelectorAll("span,div,p,time,b,strong,li"), best = null, bestScore = -1;
      for (var i = 0; i < els.length && i < 6000; i++) {
        var e = els[i]; if (e.childElementCount > 1) continue;
        var t = PV.ownText(e) || (e.textContent || "").trim(); if (!/^\d{1,2}:\d{2}:\d{2}$/.test(t)) continue;
        var r = e.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) continue;
        if (r.right < b.left - 20 || r.left > b.right + 20) continue;
        if (r.top < b.top || r.top > b.bottom + 320) continue;
        if (e.closest && e.closest("[data-prism-veil],[data-prism-ui]")) continue;
        var score = (/time|uptime|duration|elapsed|live/i.test((e.id || "") + " " + PV.classStr(e) + " " + PV.classStr(e.parentElement)) ? 10 : 0) + (r.top > b.bottom ? 1 : 0);
        if (score > bestScore) { bestScore = score; best = t; }
      }
      return best;
    } catch (e) { return null; }
  }
  function positionLine(v, box) {
    // The player's own visible clock ("0:08 / 3:00") beats the element's
    // arithmetic (duration 174 vs Kick's displayed 3:00, 2026-08-29). Look for
    // it where the CONTROLS are, not inside the video element.
    var root = box; try { root = controlRoot(box || v) || box; } catch (eR) {}
    var ts = timestampReadout(root);
    if (ts) {
      if (isFinite(ts.t) && isFinite(ts.r)) return fmtSecs(ts.t) + " elapsed · " + fmtSecs(ts.r) + " remaining";
      if (isFinite(ts.t)) return fmtSecs(ts.t) + " elapsed";
      return fmtSecs(ts.r) + " remaining";
    }
    var sp = scrubberPosition(root);
    if (sp && sp.t >= 0) {
      return isFinite(sp.d) && sp.d > 0
        ? fmtSecs(sp.t) + " elapsed · " + fmtSecs(Math.max(0, sp.d - sp.t)) + " remaining"
        : fmtSecs(sp.t) + " elapsed";
    }
    try {
      var t = v.currentTime, d = v.duration;
      if (!isFinite(t)) return "";
      if (isFinite(d) && d > 0) return fmtSecs(t) + " elapsed · " + fmtSecs(Math.max(0, d - t)) + " remaining";
      return fmtSecs(t) + " elapsed";
    } catch (e) { return ""; }
  }
  function adCountText(cont) {
    var els = cont.querySelectorAll("span,div,p");
    for (var i = 0; i < els.length; i++) {
      var t = PV.ownText(els[i]);
      if (/^\d+\s*of\s*\d+$/i.test(t)) return t.replace(/\s+/g, " ");
    }
    return null;
  }
  function sdkRemaining() {
    var a = document.documentElement.getAttribute("data-prism-adrem");
    if (a == null || a === "") return null;
    var n = parseFloat(a); return isFinite(n) ? n : null;
  }
  var lastRead = { v: null, at: 0 };
  // Is the element's clock actually moving? (currentTime advanced within the
  // last 1.5 s). A number derived from a clock that is not moving is not a
  // countdown: the card showed "0:30 left" frozen (YouTube embed, Firefox,
  // 2026-08-29). No live clock -> no time on the card.
  var clockSeen = { v: null, t: -1, at: 0, live: false };
  function clockLive(v) {
    try {
      if (!v) return false;
      var t = v.currentTime, now = Date.now();
      if (clockSeen.v !== v) { clockSeen.v = v; clockSeen.t = t; clockSeen.at = now; clockSeen.live = false; return false; }
      if (Math.abs(t - clockSeen.t) > 0.05) { clockSeen.t = t; clockSeen.at = now; clockSeen.live = true; }
      else if (now - clockSeen.at > 1500) clockSeen.live = false;
      return clockSeen.live;
    } catch (e) { return false; }
  }
  PV.clockLive = clockLive;
  function adInfoLine() {
    var num = null, total = null, remaining = null;
    var pod = document.documentElement.getAttribute("data-prism-adpod");
    if (pod) { var pp = pod.split("/"); var pos = parseInt(pp[0], 10), tot = parseInt(pp[1], 10); if (pos > 0) { num = pos; total = (tot > 0) ? tot : null; } }
    var s = activeAdSource();
    var sdkRem = sdkRemaining();
    if (sdkRem != null && !(s && s.displayWins)) remaining = sdkRem;
    if (s) { var cont = rowContainer(s); if (cont) {
      var info; try { info = s.adInfo(cont); } catch (e) {}
      if (info) {
        if (info.remaining != null && (remaining == null || s.displayWins)) remaining = info.remaining;
        // displayWins means the display beats the SDK when BOTH exist - an
        // empty display readout still falls back to the SDK clock
        // (Paramount+ 2026-08-29: SDK-flagged ad, no ring on screen, no time).
        if (remaining == null && sdkRem != null) remaining = sdkRem;
        if (num == null && info.count) { var m = ("" + info.count).match(/(\d+)\s*of\s*(\d+)/i); if (m) { num = parseInt(m[1], 10); total = parseInt(m[2], 10); } }
      }
    } }
    // Only show a count line when the player or SDK actually reports one - a
    // self-count guessed from a timer jump is not trustworthy.
    var countStr = (num != null && total != null) ? ("Ad " + num + " of " + total) : null;
    // The TIME, however, keeps counting on its own between reads: a source
    // that reports the same value while the ad plays (YouTube embed in
    // Firefox stuck at 0:27, 2026-08-29) is interpolated from the last read
    // by wall clock; any fresh value from the source snaps it back.
    if (remaining != null) {
      var nowT = Date.now(), playing = false; try { var mv = vidVeil && vidVeil.video; playing = !!(mv && !mv.paused && clockLive(mv)); } catch (eP) {}
      if (lastRead.v !== remaining) { lastRead.v = remaining; lastRead.at = nowT; }
      else if (playing) remaining = Math.max(0, remaining - (nowT - lastRead.at) / 1000);
    } else { lastRead.v = null; }
    return { time: remaining != null ? fmtSecs(remaining) + " left" : "", count: countStr || "" };
  }

  // ---------------------------------------------------------------- the card
  function miniCover(c) {
    try { if (inFullscreen()) return false; var r = c.getBoundingClientRect(); return r.width > 0 && (r.width < 480 || r.height < 270); } catch (e) { return false; }
  }
  PV.__miniCover = miniCover;   // tests
  function updateCard() {
    if (!vidVeil || !vidVeil.cover.__info) return;
    var c = vidVeil.cover;
    try { paintFullscreen(c); } catch (eF) {}
    if (c.__sub) c.__sub.style.display = "";
    if (vidVeil.mode === "pause") {
      // Paused intermission: the show's own position + a Resume button.
      if (c.__sub) c.__sub.textContent = "Paused";
      var pos = isLive(vidVeil.video) ? ("LIVE" + (function () { var u = liveUptime(vidVeil.box || vidVeil.video); return u ? " · " + u + " elapsed" : ""; })()) : positionLine(vidVeil.video, vidVeil.box);
      if (c.__time.textContent !== pos) c.__time.textContent = pos;
      c.__count.textContent = ""; c.__count.style.display = "none";
      c.__time.style.display = pos ? "block" : "none";
      c.__info.style.display = pos ? "block" : "none";
      if (c.__resume) { c.__resume.style.display = "inline-block"; c.__resume.textContent = "\u25B6 Resume"; }
      if (c.__pauseAfter) c.__pauseAfter.style.display = "none";
      if (c.__chip) {
        c.__popResume.textContent = "\u25B6 Resume";
        c.__chipLbl.textContent = " Paused";
        c.__popPos.textContent = pos; c.__popPos.style.display = pos ? "block" : "none";
        c.__popPause.style.display = "none"; c.__popResume.style.display = "inline-block";
      }
      return;
    }
    if (vidVeil.mode === "hold") {
      if (c.__sub) c.__sub.textContent = "Break over · the live stream continues underneath";
      var held = "Held " + fmtSecs(Math.max(0, (Date.now() - (vidVeil.holdAt || Date.now())) / 1000)) + " · LIVE" + (function () { var u = liveUptime(vidVeil.box || vidVeil.video); return u ? " · " + u + " elapsed" : ""; })();
      if (c.__time.textContent !== held) c.__time.textContent = held;
      c.__count.textContent = ""; c.__count.style.display = "none";
      c.__time.style.display = "block"; c.__info.style.display = "block";
      if (c.__resume) { c.__resume.style.display = "inline-block"; c.__resume.textContent = "▶ Resume"; }
      if (c.__pauseAfter) c.__pauseAfter.style.display = "none";
      if (c.__chip) {
        c.__chipLbl.textContent = " " + held;
        c.__popPos.textContent = held; c.__popPos.style.display = "block";
        c.__popPause.style.display = "none"; c.__popResume.style.display = "inline-block";
      }
      return;
    }
    if (vidVeil.mode === "ai") {
      var ai = vidVeil.ai || { label: "AI-generated", source: "" };
      if (c.__sub) c.__sub.textContent = "Labeled \u201c" + ai.label + "\u201d by " + (ai.source || "the platform");
      var apos = positionLine(vidVeil.video, vidVeil.box);
      if (c.__time.textContent !== apos) c.__time.textContent = apos;
      c.__count.textContent = ""; c.__count.style.display = "none";
      c.__time.style.display = apos ? "block" : "none";
      c.__info.style.display = apos ? "block" : "none";
      if (c.__resume) { c.__resume.style.display = "inline-block"; c.__resume.textContent = "\u25B6 Watch anyway"; }
      if (c.__pauseAfter) c.__pauseAfter.style.display = "none";
      if (c.__chip) {
        c.__chipLbl.textContent = " AI \u00b7 " + (apos || "veiled");
        c.__popPos.textContent = apos; c.__popPos.style.display = apos ? "block" : "none";
        // The corner chip's popover says the same as the card:,
        // not "Resume" (the 0.8.0 walk, YT-5).
        c.__popPause.style.display = "none"; c.__popResume.style.display = "inline-block"; c.__popResume.textContent = "\u25B6 Watch anyway";
      }
      return;
    }
    if (c.__resume) c.__resume.textContent = "\u25B6 Resume";
    // Ad break: the player's / SDK's own countdown, and "Pause after break".
    if (c.__sub) c.__sub.textContent = vidVeil.pauseAfter ? "Your show will be paused after the break" : "Your show returns after the break";
    if (c.__spotted && c.__sub) c.__sub.textContent = "Looks like a commercial break";
    if (c.__resume) c.__resume.style.display = "none";
    var info = adInfoLine();
    // A live stream with no usable countdown: say LIVE, never "0:00 left".
    if (isLive(vidVeil.video) && (!info.time || /^0:00\b/.test(info.time))) info.time = "LIVE";
    // THE SHORT CARD ON A SMALL PLAYER (B-620, 2026-11-27, decided: on a small player the card is the countdown and the count of
    // ads on one line, and the Skip opening and the symbol stay; no Play and Pause for after the break, no Full screen, no first
    // line). Small is a cover narrower than 480 px or lower than 270 px, out of full screen: a player in a phone's page. Such a
    // player starts on its own without sound, and the full card is taller than it. The first line stays where it says something
    // the person has to know: a pause after the break already chosen, or a break that was spotted and not marked.
    var mini = miniCover(c);
    var timeLine = mini && info.time && info.count ? info.time + " · " + info.count : info.time, countLine = mini && info.time ? "" : info.count;
    if (c.__time.textContent !== timeLine) c.__time.textContent = timeLine;
    if (c.__count.textContent !== countLine) c.__count.textContent = countLine;
    c.__time.style.display = timeLine ? "block" : "none";
    c.__count.style.display = countLine ? "block" : "none";
    c.__info.style.display = (timeLine || countLine) ? "block" : "none";
    c.__info.style.marginTop = mini ? "0" : "10px";
    if (mini) {
      if (c.__sub && !vidVeil.pauseAfter && !c.__spotted && (timeLine || countLine)) c.__sub.style.display = "none";
      if (c.__fs) c.__fs.style.display = "none";
      if (c.__pauseAfter) c.__pauseAfter.style.display = "none";
    }
    // "Pause after break" only makes sense while a break with a countdown runs.
    else if (c.__pauseAfter) { c.__pauseAfter.style.display = "flex"; paintPauseAfter(); }   // every ad veil, countdown or not (Peacock had none for 30s)
    // The glyph names WHAT is veiled (user ask 2026-08-31): ◐ = an ad
    // break, ✦ = platform-labelled AI content ("Watch anyway" applies).
    var aiMode = vidVeil.mode === "ai";
    var glyph = aiMode ? "✦" : "◐";
    var title = aiMode ? " AI content" : " Intermission";
    if (c.__moon && c.__moon.textContent !== glyph) c.__moon.textContent = glyph;
    if (c.__title && c.__title.textContent !== title) c.__title.textContent = title;
    if (c.__chipMoon && c.__chipMoon.textContent !== glyph) c.__chipMoon.textContent = glyph;
    if (c.__chip) {
      var chipText = " " + (info.time ? info.time : (aiMode ? "AI content" : "Intermission")) + (info.count ? " · " + info.count : "");
      if (c.__chipLbl.textContent !== chipText) c.__chipLbl.textContent = chipText;
      c.__popPos.style.display = "none"; c.__popResume.style.display = "none";
      c.__popPause.style.display = "flex";
    }
  }

  // ---------------------------------------------------------------- art
  // A spotted veil (2026-11-06): the same opaque veil, its card naming who decided (PRISM's break watch) and offering Not a break. Its
  // art stays still (no pan, no crossfade): the tab's stream records the veil, and under it the break watch reads only that still
  // picture and the captions, as the bench replays it (COVERSIGHT=art). A see-through veil was tried and dropped the same day: a still
  // picture with the show moving behind it is hard to look at.
  function setSource(src) {
    if (!vidVeil || vidVeil.source === src) return;
    vidVeil.source = src;
    styleSpotted(vidVeil.cover, src === "spotted");
    trace("source " + src);
  }
  function styleSpotted(cover, on) {
    if (!cover || !!cover.__spotted === !!on) return;
    cover.__spotted = !!on;
    var art = cover.__art;
    if (art) {
      try { art.getAnimations().forEach(function (a) { a.cancel(); }); } catch (e) {}
      art.style.transform = "none";
      if (!on) kenBurns(art);
    }
    var card = cover.__card;
    if (card && !cover.__showAd) {
      var sa = document.createElement("button");
      sa.setAttribute("data-prism-veil", "1"); sa.type = "button"; sa.textContent = "Show ad";
      sa.title = "Shows this break as it plays. The veil can be brought back from the corner.";
      sa.style.cssText = "pointer-events:auto;cursor:pointer;margin:12px 0 0 10px;font:600 14px -apple-system,Segoe UI,Roboto,sans-serif;color:#D7DCE3;background:transparent;border:1.5px solid #5A6270;border-radius:9px;padding:7px 14px";
      sa.addEventListener("click", function (ev) { ev.stopPropagation(); try { PV.dismissVideo(0); } catch (e) {} });
      card.appendChild(sa); cover.__showAd = sa;
    }
    if (card) {
      card.title = on ? "Spotted by PRISM's break watch, which reads the picture. The service did not mark this break." : "";
      var nb = cover.__notBreak;
      if (!nb && on) {
        nb = document.createElement("button");
        nb.setAttribute("data-prism-veil", "1"); nb.type = "button"; nb.textContent = "Not a break";
        nb.title = "Lifts the cover now. PRISM's break watch takes it as the show.";
        nb.style.cssText = "pointer-events:auto;cursor:pointer;margin-top:12px;font:600 14px -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;background:transparent;border:1.5px solid #F0A83C;border-radius:9px;padding:7px 14px";
        nb.addEventListener("click", function (ev) { ev.stopPropagation(); try { if (PV.spottedDismiss) PV.spottedDismiss(); } catch (e) {} uncover("not a break"); });
        card.appendChild(nb); cover.__notBreak = nb;
        // the way out (2026-11-07): a spotted veil is PRISM's own judgement, so its card links straight to the two switches that turn the
        // live TV detection off, opened in the panel's page with those rows lit
        var off = document.createElement("button");
        off.setAttribute("data-prism-veil", "1"); off.type = "button"; off.textContent = "Turn this detection off";
        off.title = "Opens PRISM's options at the live TV switches";
        off.style.cssText = "pointer-events:auto;cursor:pointer;margin:12px 0 0 10px;font:500 13px -apple-system,Segoe UI,Roboto,sans-serif;color:#9AA4B2;background:transparent;border:1.5px solid #5A6270;border-radius:9px;padding:7px 12px";
        off.addEventListener("click", function (ev) { ev.stopPropagation(); try { chrome.runtime.sendMessage({ type: "pv:open-options", highlight: "live" }, function () { void chrome.runtime.lastError; }); } catch (e) {} });
        card.appendChild(off); cover.__detectOff = off;
      }
      if (nb) nb.style.display = on ? "inline-block" : "none";
      if (cover.__detectOff) cover.__detectOff.style.display = on ? "inline-block" : "none";
    }
  }
  function breakLook() { var l = PV.uiPrefs && PV.uiPrefs.breakLook; return l === "mute" || l === "show" ? l : "veil"; }
  // The mute look: the cover stays as the mute's holder but shows nothing over the ad but a small box (the ad muted, Unmute); Unmute is
  // the reveal (the sound back, and the restore chip offers the veil again for the rest of the break)
  function styleLook(cover, look) {
    if (!cover || cover.__look === look) return;
    cover.__look = look;
    var mute = look === "mute", art = cover.__art;
    cover.style.background = mute ? "transparent" : "#0A0C0F";
    cover.style.pointerEvents = mute ? "none" : "auto";
    if (art) art.style.display = mute ? "none" : "";
    var box = cover.__muteBox;
    if (!box && mute) {
      box = document.createElement("div");
      box.setAttribute("data-prism-veil", "1");
      box.style.cssText = "position:absolute;left:14px;top:14px;display:flex;align-items:center;gap:10px;pointer-events:auto;font:600 14px -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;background:rgba(10,12,15,.85);padding:8px 10px 8px 14px;border-radius:10px";
      var lbl = document.createElement("span"); lbl.setAttribute("data-prism-veil", "1"); lbl.textContent = "Ad muted";
      var un = document.createElement("button"); un.setAttribute("data-prism-veil", "1"); un.type = "button"; un.textContent = "Unmute";
      un.style.cssText = "pointer-events:auto;cursor:pointer;font:600 13px -apple-system,Segoe UI,Roboto,sans-serif;color:#0A0C0F;background:#F0A83C;border:0;border-radius:8px;padding:6px 12px";
      un.addEventListener("click", function (ev) { ev.stopPropagation(); try { PV.dismissVideo(0); } catch (e) {} }, true);
      box.appendChild(lbl); box.appendChild(un);
      cover.appendChild(box); cover.__muteBox = box;
    }
    if (box) box.style.display = mute ? "flex" : "none";
    applyHud(cover);
    if (!mute && cover.__card) { cover.__card.style.display = ""; applyHud(cover); }
  }
  // for the offscreen page: a spotted veil fully up (its still picture is what the break watch reads under it), or fading
  PV.spottedCoverInfo = function () {
    try {
      if (!vidVeil || !vidVeil.cover || !vidVeil.cover.__spotted) return null;
      var op = parseFloat(getComputedStyle(vidVeil.cover).opacity);
      return op > 0.99 ? { spotted: true } : { fading: true };
    } catch (e) { return null; }
  };
  function kenBurns(layer) {
    var s0 = 1 + Math.random() * 0.02, s1 = 1.09 + Math.random() * 0.04;
    var tx = (Math.random() * 2 - 1) * 2.2, ty = (Math.random() * 2 - 1) * 2.2;
    try {
      layer.animate(
        [{ transform: "scale(" + s0 + ") translate(0,0)" }, { transform: "scale(" + s1 + ") translate(" + tx + "%," + ty + "%)" }],
        { duration: 28000, easing: "ease-out", fill: "forwards" }
      );
    } catch (e) {}
  }
  function maybeCrossfadeArt() {
    if (!vidVeil || !vidVeil.artAt || (Date.now() - vidVeil.artAt) < 22000) return;
    if (vidVeil.cover && vidVeil.cover.__spotted) return;   // a spotted veil keeps one picture (Veil's offscreen page subtracts it)
    vidVeil.artAt = Date.now();
    var cover = vidVeil.cover, prev = cover.__art;
    var nl = document.createElement("div");
    nl.setAttribute("data-prism-veil", "1");
    nl.style.cssText = "position:absolute;inset:0;background:#0A0C0F center/cover no-repeat;opacity:0;transition:opacity 1.6s ease;will-change:transform";
    if (PV.artOnto) PV.artOnto(nl, PV.pickArt()); else nl.style.backgroundImage = "url('" + PV.pickArt() + "')";
    cover.insertBefore(nl, cover.__card || null);
    kenBurns(nl);
    requestAnimationFrame(function () { nl.style.opacity = "1"; });
    cover.__art = nl;
    setTimeout(function () { if (prev && prev.parentNode) prev.remove(); }, 1800);
  }

  // ---------------------------------------------------------------- skip
  // IMA's Skip button lives inside the cross-origin imasdk iframe; the script
  // there (src/ima-frame.js) reports its rect. A proxy element is kept at
  // frame position + rect so the cutter and the click-through work unchanged.
  var imaSkip = { rect: null, at: 0, source: null }, imaProxy = null;
  addEventListener("message", function (ev) {
    try {
      var m = ev.data; if (!m || m.__prismSkipRect !== 1) return;
      if (!/^https:\/\/imasdk\.googleapis\.com$/.test(ev.origin)) return;
      imaSkip = { rect: m.rect || null, at: Date.now(), source: ev.source };
    } catch (e) {}
  });
  function imaSkipProxy() {
    if (!imaSkip.rect || Date.now() - imaSkip.at > 1500) { if (imaProxy) { imaProxy.remove(); imaProxy = null; } return null; }
    var frames = document.querySelectorAll("iframe[src*='imasdk.googleapis.com']"), fr = null;
    for (var i = 0; i < frames.length; i++) { try { if (frames[i].contentWindow === imaSkip.source) { fr = frames[i]; break; } } catch (e) {} }
    if (!fr) fr = frames[0]; if (!fr) return null;
    var fb = fr.getBoundingClientRect(), r = imaSkip.rect;
    if (!imaProxy) {
      imaProxy = document.createElement("div"); imaProxy.setAttribute("data-prism-ui", "1"); imaProxy.className = "prism-ima-skip-proxy";
      imaProxy.style.cssText = "position:fixed;pointer-events:none;opacity:0;z-index:0;font-size:0";
      imaProxy.textContent = "Skip";
      (document.fullscreenElement || document.documentElement).appendChild(imaProxy);
    }
    imaProxy.style.left = (fb.left + r.x) + "px"; imaProxy.style.top = (fb.top + r.y) + "px";
    imaProxy.style.width = r.w + "px"; imaProxy.style.height = r.h + "px"; imaProxy.style.borderRadius = (r.radius || 0) + "px";
    return imaProxy;
  }
  function findSkip() {
    var ip = imaSkipProxy(); if (ip) return ip;
    // SOOP: #da_btn_skip counts "NN seconds until ad SKIP", then reads SKIP
    var soop = document.querySelector("#player #da_btn_skip");
    if (soop && PV.elVisible(soop) && !/\d\s*sec/i.test(soop.textContent || "") && /skip/i.test(soop.textContent || "")) return soop;
    var s = document.querySelectorAll("[class*='skip-button'],[class*='skipButton'],[class*='skip_ad'],[class*='ad-skip'],.jw-skip,[class*='adskipbutton'],[class*='skip-ad']");
    var bestSkip = null, bestArea = Infinity;
    for (var i = 0; i < s.length; i++) {
      var se = s[i];
      if (se.hasAttribute("data-prism-veil") || !PV.elVisible(se)) continue;
      if (/(^|[\s_-])disabled([\s_-]|$)/i.test(PV.classStr(se)) || se.disabled || se.getAttribute("aria-disabled") === "true") continue;
      var sre = se.getBoundingClientRect();
      if (sre.width <= 0 || sre.width > 300 || sre.height <= 0 || sre.height > 160) continue;
      var sa = sre.width * sre.height;
      if (sa < bestArea) { bestArea = sa; bestSkip = se; }
    }
    // The smallest match can be a piece of the button, not the button (2026-11-23, YouTube's phone site in iOS Safari: Skip took
    // four or five presses; measured on a real ad, the button is 67 by 32 and its text, the match, 27 by 17, so the opening
    // in the cover was the size of the word and a press beside it reached nothing). The opening is the button's: the nearest
    // button around the match, when it is one of a control's size.
    if (bestSkip) {
      try {
        var outer = bestSkip.closest ? bestSkip.closest("button,[role='button'],a[href]") : null;
        if (outer && outer !== bestSkip && !outer.hasAttribute("data-prism-veil") && PV.elVisible(outer) && !outer.disabled && outer.getAttribute("aria-disabled") !== "true") {
          var orc = outer.getBoundingClientRect();
          if (orc.width > 0 && orc.width <= 300 && orc.height > 0 && orc.height <= 160) bestSkip = outer;
        }
      } catch (eO) {}
      return bestSkip;
    }
    var all = document.body.querySelectorAll("button,[role=button],[aria-label]");
    for (var j = 0; j < all.length && j < 3000; j++) {
      var e = all[j];
      if (e.hasAttribute("data-prism-veil") || e.children.length > 2) continue;
      var t = (e.innerText || e.getAttribute("aria-label") || "").trim();
      if (SKIP_UI.test(t)) { var r = e.getBoundingClientRect(); if (r.width > 0 && r.width < 260 && PV.elVisible(e)) return e; }
    }
    return null;
  }
  // Cut a hole over Skip only if a click through it would REACH Skip
  // (Paramount+ lays a full-frame click overlay over the player during an ad;
  // a hole there exposed a box of the ad and a click opened the advertiser).
  function applySkipHole(c, vr, sk) {
    // No hole in the veil's first second: players mount the skip SLOT before
    // the button is real (YouTube), and a hole at that moment shows the ad's
    // corner through it (reported flash, 2026-08-29). Skip never appears
    // that early anyway. And the control must actually READ "Skip".
    if (sk && vidVeil && vidVeil.mode === "ad" && vidVeilStart && Date.now() - vidVeilStart < 1000) sk = null;
    if (sk) { var st = ((sk.innerText || sk.textContent || "") + " " + (sk.getAttribute("aria-label") || "")).trim(); if (!/skip/i.test(st) && !RETURN_UI.test(st) && !/pause-panel-return/.test(PV.classStr(sk))) sk = null; }
    if (!sk) { clearHole(c); return; }
    var sr = sk.getBoundingClientRect(), reachable = false;
    // A control that plainly IS the skip button (reads Skip, or YouTube's
    // .ytp-skip-ad-button) needs no hit-test: YouTube stacks ad chrome over
    // the player and the centre-pixel test flapped frame to frame - the hole
    // showed (2026-08-29). The hit-test stays for
    // controls matched only by a vague class.
    var plainSkip = /skip/i.test(((sk.innerText || sk.textContent || "") + " " + (sk.getAttribute("aria-label") || "")).trim()) || /ytp-skip-ad-button|skip-ad-button/i.test(PV.classStr(sk));
    if (plainSkip && sr.width > 0 && sr.height > 0) reachable = true;
    else if (sr.width > 0 && sr.height > 0) {
      try {
        var stack = document.elementsFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2);
        for (var si = 0; si < stack.length; si++) {
          var se2 = stack[si];
          if (se2.hasAttribute && se2.hasAttribute("data-prism-veil")) continue;
          reachable = (se2 === sk || sk.contains(se2));
          break;
        }
      } catch (e) {}
    }
    if (!reachable || sr.width > 300 || sr.height > 160) { if (!c.__noHoleLogged) { c.__noHoleLogged = true; trace("hole refused " + sk.tagName + "." + PV.classStr(sk).slice(0, 40) + " " + Math.round(sr.width) + "x" + Math.round(sr.height) + (reachable ? "" : " unreachable")); } }
    if (reachable && sr.width <= 300 && sr.height <= 160) {
      // The hole follows the button's own shape: its rect plus a 5px margin,
      // corners fully rounded (radius = half the height: a true pill), and a
      // ~1px feathered edge so it sits in the art rather than looking punched
      // out. An SVG alpha mask (evenodd path) does what clip-path polygons
      // cannot: curves and soft edges.
      // A button that draws its own edge or ground gets a margin of 1 px, not 4 (B-621, 2026-11-27, a recording from usatoday.com
      // on an iPhone: the ad showed in the margin round the player's Skip button, which has a white edge of its own). The wider
      // margin stays for a control that is only its text.
      var pad = 4;
      try { var ks = getComputedStyle(sk); if (parseFloat(ks.borderTopWidth) > 0 || !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(ks.backgroundColor)) pad = 1; } catch (eK) {}
      var bar = c.__bar || 0;
      var hx = sr.left - vr.left - pad, hy = sr.top - vr.top - pad, hw = sr.width + 2 * pad, hh = sr.height + 2 * pad;
      if (hx > -1 && hy > -1 && hy >= bar) {
        // The hole takes the control's OWN corner radius (+ the margin), so a
        // pill (YouTube's Skip) stays a pill and a rectangle (Paramount+'s
        // "Click to return to the video") stays a rectangle; capped at a pill.
        var W = Math.max(1, Math.round(vr.width)), H = Math.max(1, Math.round(vr.height)), rr = hh / 2;
        try {
          var cs = getComputedStyle(sk), br = parseFloat(cs.borderTopLeftRadius);
          if (isFinite(br)) { if (/%$/.test(cs.borderTopLeftRadius)) br = br / 100 * Math.min(sr.width, sr.height); rr = Math.min(hh / 2, Math.max(2, br + pad)); }
        } catch (eR) {}
        c.__hole = { left: sr.left - pad, top: sr.top - pad, width: sr.width + 2 * pad, height: sr.height + 2 * pad }; c.__holeEl = sk;
        var key = [W, H, Math.round(hx), Math.round(hy), Math.round(hw), Math.round(hh), Math.round(rr), Math.round(bar)].join(",");
        // THE OPENING STAYS AS IT IS WHILE A FINGER PRESSES IT (B-652, 2026-11-30, a report from YouTube's phone site in Safari on
        // an iPhone, 0.9.125: Skip took two presses again; the first press landed on the button and brought no click, the click
        // PRISM then sent for it did not skip, and the second press brought a click). The trace shows the opening 69x34 at the
        // first press and 75x40 at the second: the button grows when it is pressed, and PRISM cut the opening again to match,
        // between the finger's touch and the click Safari owed. Safari gives no click for a press when the page changes what
        // is shown under the finger in that moment (a known rule of that browser for a first press; that this redraw is what
        // sets it off is likely, not proven). So from a touch on the button until its click, or 900 ms, the cut is not
        // redrawn; it follows the button after that.
        if (c.__holeKey !== key && c.__holeKey !== undefined && Date.now() < holeStill) { if (!c.__stillSaid) { c.__stillSaid = true; trace("hole kept still during a press"); } }
        else if (c.__holeKey !== key) {
          if (c.__holeKey === undefined) trace("hole open " + sk.tagName + "." + PV.classStr(sk).slice(0, 40) + " " + Math.round(sr.width) + "x" + Math.round(sr.height));
          c.__holeKey = key;
          var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + W + "' height='" + H + "' viewBox='0 0 " + W + " " + H + "'>" +
            "<filter id='f' x='-2%' y='-2%' width='104%' height='104%'><feGaussianBlur stdDeviation='0.6'/></filter>" +
            "<path filter='url(#f)' fill='white' fill-rule='evenodd' d='M0 0H" + W + "V" + H + "H0Z " +
            "M" + (hx + rr) + " " + hy + "h" + (hw - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 " + rr + " " + rr + "v" + (hh - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 -" + rr + " " + rr + "h-" + (hw - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 -" + rr + " -" + rr + "v-" + (hh - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 " + rr + " -" + rr + "z'/></svg>";
          var url = "url(\"data:image/svg+xml," + encodeURIComponent(svg) + "\")";
          c.style.webkitMaskImage = url; c.style.maskImage = url;
          c.style.webkitMaskSize = "100% 100%"; c.style.maskSize = "100% 100%";
          c.style.webkitMaskRepeat = "no-repeat"; c.style.maskRepeat = "no-repeat";
          // Hit-testing: a mask paints a hole but does not hit-test, and a
          // forwarded synthetic click is untrusted (YouTube's Skip ignored it,
          // 2026-08-29). A clip-path hole DOES hit-test: cut one just inside
          // the rounded mask hole so the human's own click reaches the button.
          var ix = Math.min(rr * 0.3, 6) + 1, cx0 = hx + ix, cy0 = hy + ix, cx1 = hx + hw - ix, cy1 = hy + hh - ix;
          c.style.clipPath = "polygon(0 " + bar + "px, 100% " + bar + "px, 100% 100%, 0 100%, 0 " + cy0 + "px, " + cx0 + "px " + cy0 + "px, " + cx0 + "px " + cy1 + "px, " + cx1 + "px " + cy1 + "px, " + cx1 + "px " + cy0 + "px, 0 " + cy0 + "px)";
          // The cut that takes a press is the opening's own shape, whole (2026-11-23, YouTube's phone site in iOS Safari: Skip went
          // grey on the first press and skipped on the second). The rectangle above is cut inside the rounded opening, about 3 px
          // inside the button on each side, so a finger at the button's edge met the cover; the cover then passed on a click of
          // its own, which YouTube does not take, and the button only took the focus. Where the browser cuts by a path, the cut
          // is the rounded opening itself: the button and its margin.
          try {
            var pth = "path(evenodd, 'M-9 " + (bar > 0 ? bar : -9) + "H" + (W + 9) + "V" + (H + 9) + "H-9Z M" + (hx + rr) + " " + hy + "h" + (hw - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 " + rr + " " + rr + "v" + (hh - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 -" + rr + " " + rr + "h-" + (hw - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 -" + rr + " -" + rr + "v-" + (hh - 2 * rr) + "a" + rr + " " + rr + " 0 0 1 " + rr + " -" + rr + "z')";
            if (typeof CSS !== "undefined" && CSS.supports && CSS.supports("clip-path", pth)) c.style.clipPath = pth;
          } catch (eP) {}
          // and a glowing ring around it, so the opening is seen (2026-10-25)
          if (PV.ringHoles) PV.ringHoles(c, [{ x: hx, y: hy, w: hw, h: hh, r: rr }]);
        }
        return;
      }
    }
    clearHole(c);
  }
  function clearHole(c) {
    if (c.__holeKey === undefined && !c.style.maskImage && !c.style.webkitMaskImage) return;
    if (c.__holeKey !== undefined) trace("hole close");
    c.__holeKey = undefined; c.__hole = null; c.__holeEl = null;
    c.style.webkitMaskImage = ""; c.style.maskImage = ""; c.style.clipPath = "";
    if (PV.ringHoles) PV.ringHoles(c, []);
  }

  // ---------------------------------------------------------------- state
  // vidVeil: null, or { cover, video, box, mode:"ad"|"pause", wasMuted,
  //   pauseAfter, pauseAt, reclaimAt, artAt }. Exactly one veil at a time.
  var vidVeil = null, vidVeilStart = 0, vidBreakExpired = false, vidLastAd = 0, resumedAt = 0;
  var goneSince = 0;   // since when the main video has been collapsed / detached with no ad marker (PLAYER_GONE_MS)

  // "Pause after break" is remembered per site (chrome.storage.local
  // "pv:pauseAfter:<host>") so the next visit starts with the same choice.
  // "After the break" is a choice for THIS break only. It used to persist per
  // site (pv:pauseAfter:<host>), so one press of Pause on Paramount+ - at any
  // time, for any reason - made every later break there hold the show on a
  // Paused card: (2026-09-12). Now it resets
  // to Play when the veil comes down; the stored values are cleared once.
  var pauseAfterPref = false, PAUSE_KEY = "pv:pauseAfter:" + location.hostname;
  try { chrome.storage.local.remove(PAUSE_KEY); } catch (e) {}
  function savePauseAfter(on) { pauseAfterPref = !!on; }
  PV.pauseAfterPref = function () { return pauseAfterPref; };
  PV.__savePauseAfter = savePauseAfter;   // tests

  // instant: true = opaque from the first paint (ad breaks - spec section 16
  // "cover fast"; the fade-in from a late rAF showed the ad's first frame
  // through the cover, YouTube 2026-08-29). false = the pause veil's soft fade. control: a two-way Play / Pause button (was a checkbox),
  // sized for a glance across the room, with the explanation in its tooltip.
  var AFTER_TIP = "What happens when the break ends. Play: your show carries on by itself. Pause: PRISM holds it on a Paused card until you press Resume - handy if you stepped away.";
  function buildAfterControl(scale) {
    var k = scale || 1, wrap = document.createElement("div");
    wrap.setAttribute("data-prism-veil", "1"); wrap.title = AFTER_TIP;
    wrap.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:" + Math.round(6 * k) + "px;pointer-events:auto";
    var cap = document.createElement("div"); cap.textContent = "After the break";
    cap.style.cssText = "font:500 " + Math.round(13 * k) + "px -apple-system,Segoe UI,Roboto,sans-serif;color:#D7DCE3;letter-spacing:.02em";
    var seg = document.createElement("div");
    seg.style.cssText = "display:flex;border:1.5px solid #F0A83C;border-radius:" + Math.round(12 * k) + "px;overflow:hidden";
    function btn(txt, on) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = txt; b.title = AFTER_TIP;
      b.setAttribute("aria-pressed", "false");
      b.style.cssText = "cursor:pointer;border:0;margin:0;font:600 " + Math.round(16 * k) + "px -apple-system,Segoe UI,Roboto,sans-serif;padding:" + Math.round(11 * k) + "px " + Math.round(22 * k) + "px;min-width:" + Math.round(118 * k) + "px;background:transparent;color:#F0A83C;transition:background .15s,color .15s";
      b.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); if (!vidVeil) return; vidVeil.pauseAfter = on; savePauseAfter(on); paintPauseAfter(); });
      return b;
    }
    var play = btn("\u25B6 Play", false), pause = btn("\u23F8 Pause", true);
    seg.appendChild(play); seg.appendChild(pause);
    wrap.appendChild(cap); wrap.appendChild(seg);
    wrap.__play = play; wrap.__pause = pause;
    return wrap;
  }
  function paintAfter(wrap, on) {
    if (!wrap) return;
    var A = "#F0A83C", D = "#0A0C0F";
    wrap.__pause.style.background = on ? A : "transparent"; wrap.__pause.style.color = on ? D : A; wrap.__pause.setAttribute("aria-pressed", on ? "true" : "false");
    wrap.__play.style.background = on ? "transparent" : A; wrap.__play.style.color = on ? A : D; wrap.__play.setAttribute("aria-pressed", on ? "false" : "true");
  }
  function buildCover(instant) {
    var cover = document.createElement("div");
    cover.setAttribute("data-prism-veil", "1");
    cover.style.cssText = "position:fixed;z-index:2147483000;overflow:hidden;background:#0A0C0F;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .45s ease;pointer-events:auto";
    var art = document.createElement("div");
    art.setAttribute("data-prism-veil", "1");
    art.style.cssText = "position:absolute;inset:0;background:#0A0C0F center/cover no-repeat;will-change:transform";
    if (PV.artOnto) PV.artOnto(art, PV.pickArt()); else art.style.backgroundImage = "url('" + PV.pickArt() + "')";
    cover.appendChild(art);
    cover.__art = art;
    kenBurns(art);
    var msg = document.createElement("div");
    msg.setAttribute("data-prism-veil", "1");
    msg.style.cssText = "position:relative;font:600 26px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;text-align:center;text-shadow:0 2px 12px #000;padding:18px 28px;background:rgba(10,12,15,.5);border-radius:16px;backdrop-filter:blur(3px);box-shadow:0 8px 40px rgba(0,0,0,.4)";
    // The card's own glyph + "Intermission" title row is HIDDEN (kept in the
    // DOM so the mode painter's text updates stay harmless): the corner glyph
    // already names the veil, and the card keeps the rest - (2026-09-12). The HUD switch lives in the popup.
    msg.innerHTML = "<span class=\"__prismmoon\" style=\"display:none\">&#x25D0;</span><span class=\"__prismtitle\" style=\"display:none\"> Intermission</span>"
      + "<div class=\"__prismsub\" style=\"font-size:15px;color:#D7DCE3;font-weight:400;margin-top:6px\">Your show returns after the break</div>"
      + "<div class=\"__prisminfo\" style=\"font-size:14px;color:#9AA4B2;font-weight:500;margin-top:10px;font-variant-numeric:tabular-nums;display:none\">"
      +   "<div class=\"__prismtime\" style=\"font-size:18px;color:#D7DCE3\"></div><div class=\"__prismcount\" style=\"margin-top:4px\"></div></div>"
      + "<button class=\"__prismresume\" style=\"pointer-events:auto;cursor:pointer;margin-top:14px;font:600 15px -apple-system,Segoe UI,Roboto,sans-serif;color:#0A0C0F;background:#F0A83C;border:0;border-radius:9px;padding:9px 20px;display:none\">&#x25B6; Resume</button>"
      + "<button class=\"__prismfs\" title=\"Uses the player\u2019s own full-screen control\" style=\"pointer-events:auto;cursor:pointer;margin:14px 0 0 10px;font:600 15px -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;background:transparent;border:1.5px solid #F0A83C;border-radius:9px;padding:8px 16px;display:none\">&#x26F6; Full screen</button>"
      + "<div class=\"__prismpauseafter\" style=\"pointer-events:auto;display:none;flex-direction:column;align-items:center;gap:7px;margin-top:16px\"></div>";
    cover.appendChild(msg);
    cover.__card = msg;
    cover.__moon = msg.querySelector(".__prismmoon");
    cover.__title = msg.querySelector(".__prismtitle");
    // Minimal HUD: a chip top-left over the art; click expands a small
    // popover holding only what is actionable right now.
    var chip = document.createElement("div");
    chip.setAttribute("data-prism-veil", "1");
    chip.style.cssText = "position:absolute;left:14px;top:14px;display:none;align-items:center;gap:6px;pointer-events:auto;cursor:pointer;font:600 14px -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;text-shadow:0 1px 8px #000;background:rgba(10,12,15,.55);padding:7px 12px;border-radius:10px;backdrop-filter:blur(3px);font-variant-numeric:tabular-nums";
    // The ◐ glyph is itself a HUD-mode toggle (full card ↔ corner chip); the
    // rest of the chip opens the popover.
    var chipMoon = document.createElement("span"); chipMoon.textContent = "◐"; chipMoon.title = "Switch HUD: full card ↔ corner chip"; chipMoon.style.cursor = "pointer";
    var chipLbl = document.createElement("span"); chipLbl.textContent = " Intermission";
    chip.appendChild(chipMoon); chip.appendChild(chipLbl);
    cover.__chipMoon = chipMoon;
    var pop = document.createElement("div");
    pop.setAttribute("data-prism-veil", "1");
    pop.style.cssText = "position:absolute;left:14px;top:52px;display:none;flex-direction:column;gap:10px;pointer-events:auto;font:500 14px -apple-system,Segoe UI,Roboto,sans-serif;color:#D7DCE3;background:rgba(20,23,28,.92);padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 30px rgba(0,0,0,.5);min-width:220px";
    var popPos = document.createElement("div"); popPos.setAttribute("data-prism-veil", "1"); popPos.style.cssText = "color:#9AA4B2;font-size:13px;display:none";
    var popPause = buildAfterControl(0.8); popPause.style.display = "none";
    var popBox = null;
    var popResume = document.createElement("button"); popResume.setAttribute("data-prism-veil", "1"); popResume.type = "button";
    popResume.style.cssText = "display:none;cursor:pointer;font:600 14px -apple-system,Segoe UI,Roboto,sans-serif;color:#0A0C0F;background:#F0A83C;border:0;border-radius:9px;padding:8px 16px";
    popResume.textContent = "▶ Resume";
    var popFs = document.createElement("button"); popFs.setAttribute("data-prism-veil", "1"); popFs.type = "button";
    popFs.style.cssText = "display:none;cursor:pointer;font:600 13px -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;background:transparent;border:1.5px solid #F0A83C;border-radius:9px;padding:7px 12px;margin-left:8px";
    popFs.textContent = "\u26F6 Full screen"; popFs.title = "Uses the player\u2019s own full-screen control";
    popFs.addEventListener("click", function (ev) { ev.stopPropagation(); toggleFullscreen(); });
    cover.__popFs = popFs;
    pop.appendChild(popPos); pop.appendChild(popPause); pop.appendChild(popResume); pop.appendChild(popFs);
    cover.appendChild(chip); cover.appendChild(pop);
    cover.__chip = chip; cover.__chipLbl = chipLbl; cover.__pop = pop; cover.__popPos = popPos; cover.__popPause = popPause; cover.__popBox = popBox; cover.__popResume = popResume;
    // The peep (2026-11-07): resting on the corner glyph opens a small panel under it with the video as it plays behind the veil,
    // sound off, and a Reveal 15 s button below it (what press-and-hold does). The picture is a copy of the video's stream where the
    // page allows one (captureStream); a protected video cannot be copied, so for it the veil opens a keyhole at the panel and the
    // page's own video is drawn small inside it, put back as it was when the pointer leaves. data-prism-ui: pressing the panel is
    // not the press-and-hold on the veil.
    var peep = document.createElement("div");
    peep.setAttribute("data-prism-ui", "1");
    peep.style.cssText = "position:absolute;left:14px;top:52px;display:none;flex-direction:column;gap:8px;pointer-events:auto;font:500 13px -apple-system,Segoe UI,Roboto,sans-serif;color:#D7DCE3;background:rgba(20,23,28,.92);padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 30px rgba(0,0,0,.5)";
    var peepVideo = document.createElement("video");
    peepVideo.setAttribute("data-prism-ui", "1"); peepVideo.muted = true; peepVideo.autoplay = true; peepVideo.playsInline = true;
    peepVideo.style.cssText = "display:none;width:320px;height:180px;background:#000;border-radius:6px;object-fit:contain";
    var peepHole = document.createElement("div");
    peepHole.setAttribute("data-prism-ui", "1");
    peepHole.style.cssText = "display:none;width:320px;height:180px;border-radius:6px;background:transparent";
    var peepNote = document.createElement("div"); peepNote.setAttribute("data-prism-ui", "1"); peepNote.style.cssText = "color:#9AA4B2;font-size:12px;max-width:320px";
    var peepReveal = document.createElement("button"); peepReveal.setAttribute("data-prism-ui", "1"); peepReveal.type = "button";
    peepReveal.style.cssText = "cursor:pointer;font:600 13px -apple-system,Segoe UI,Roboto,sans-serif;color:#0A0C0F;background:#F0A83C;border:0;border-radius:9px;padding:7px 14px;align-self:flex-start";
    peepReveal.textContent = "Reveal 15 s"; peepReveal.title = "Shows the video for fifteen seconds, then the veil comes back";
    peepReveal.addEventListener("click", function (ev) { ev.stopPropagation(); peepStop(cover); try { PV.dismissVideo(15000); } catch (e) {} });
    peep.appendChild(peepVideo); peep.appendChild(peepHole); peep.appendChild(peepNote); peep.appendChild(peepReveal);
    cover.appendChild(peep);
    cover.__peep = peep; cover.__peepVideo = peepVideo; cover.__peepHole = peepHole; cover.__peepNote = peepNote;
    chipMoon.title = "Rest here for a peep at the video";
    var peepLeave = 0;
    function peepOpen() { if (peepLeave) { clearTimeout(peepLeave); peepLeave = 0; } if (cover.__pop && cover.__pop.style.display !== "none") return; peepStart(cover); }
    function peepClose() { if (peepLeave) clearTimeout(peepLeave); peepLeave = setTimeout(function () { peepLeave = 0; peepStop(cover); }, 250); }
    // A touch screen (2026-11-23, a report from iOS Safari on YouTube's phone site: no small view could be had on a video cover). A
    // phone has no hover; the browser makes one up from a tap, and that opened the peep in one browser and not in another, switched
    // the label's mode with the same tap, and closed the peep at the next tap anywhere. A tap with a finger or a pen on the glyph
    // now opens and closes the peep itself (the display covers' way, covers.js), a tap elsewhere on the cover closes it, and the
    // made-up mouse events that follow a tap are let pass.
    var touchAt = 0;
    function touched() { return Date.now() - touchAt < 1000; }
    function onChip(ev) {
      if (chip.contains(ev.target)) return true;
      try { var r = chip.getBoundingClientRect(); return r.width > 0 && ev.clientX >= r.left - 12 && ev.clientX <= r.right + 12 && ev.clientY >= r.top - 12 && ev.clientY <= r.bottom + 12; } catch (e) { return false; }
    }
    cover.addEventListener("pointerup", function (ev) {
      if (ev.pointerType !== "touch" && ev.pointerType !== "pen") return;
      touchAt = Date.now();
      if (peepLeave) { clearTimeout(peepLeave); peepLeave = 0; }
      if (peep.contains(ev.target)) return;
      if (cover.__peepOn) { peepStop(cover); return; }
      if (hudMode() !== "minimal" && cover.__look !== "mute" && onChip(ev)) peepStart(cover);
    }, true);
    cover.__peepKeep = function (touch) { if (touch) touchAt = Date.now(); else if (touched()) return; if (peepLeave) { clearTimeout(peepLeave); peepLeave = 0; } };
    cover.__peepLeave = function () { if (!touched()) peepClose(); };
    chip.addEventListener("mouseenter", function () { if (!touched()) peepOpen(); }); chip.addEventListener("mouseleave", function () { if (!touched()) peepClose(); });
    peep.addEventListener("mouseenter", function () { if (!touched()) peepOpen(); }); peep.addEventListener("mouseleave", function () { if (!touched()) peepClose(); });
    peep.addEventListener("click", function (ev) { ev.stopPropagation(); });
    // the pointer resting elsewhere on the veil closes the peep too (a leave event the browser never delivered left it open on the first
    // live try, 2026-11-07), and it closes by itself after twenty seconds: the keyhole is a look, not a window
    cover.addEventListener("mousemove", function (ev) { if (touched()) return; if (cover.__peepOn && !chip.contains(ev.target) && !peep.contains(ev.target)) peepClose(); });
    cover.__cardMoon = msg.querySelector(".__prismmoon");
    // a tap on the glyph is the peep's on a touch screen (above); the label's mode is still switched from the minimal one and in the popup
    chipMoon.addEventListener("click", function (ev) { ev.stopPropagation(); if (touched() && hudMode() !== "minimal") return; toggleHud(); });
    if (cover.__cardMoon) cover.__cardMoon.addEventListener("click", function (ev) { ev.stopPropagation(); toggleHud(); });
    chip.addEventListener("click", function (ev) { ev.stopPropagation(); if (hudMode() !== "minimal") return; peepStop(cover); pop.style.display = (pop.style.display === "none") ? "flex" : "none"; });
    pop.addEventListener("click", function (ev) { ev.stopPropagation(); });
    popResume.addEventListener("click", function (ev) { ev.stopPropagation(); resumePlayback(); });
    applyHud(cover);
    cover.__sub = msg.querySelector(".__prismsub");
    cover.__info = msg.querySelector(".__prisminfo");
    cover.__time = msg.querySelector(".__prismtime");
    cover.__count = msg.querySelector(".__prismcount");
    cover.__resume = msg.querySelector(".__prismresume");
    cover.__fs = msg.querySelector(".__prismfs");
    cover.__fs.addEventListener("click", function (ev) { ev.stopPropagation(); toggleFullscreen(); });
    cover.__pauseAfter = msg.querySelector(".__prismpauseafter");
    cover.__afterCtl = buildAfterControl(1);
    cover.__pauseAfter.appendChild(cover.__afterCtl);
    cover.__pauseAfter.addEventListener("click", function (ev) { ev.stopPropagation(); });
    cover.__resume.addEventListener("click", function (ev) { ev.stopPropagation(); resumePlayback(); });
    // The cutout is a mask (paint only) - clicks in it still land on the cover.
    // Forward them to the control behind the hole (Skip, "Click to return to
    // the video"), and show a pointer over it.
    function inHole(ev) { var h = cover.__hole; return !!(h && cover.__holeEl && ev.clientX >= h.left && ev.clientX <= h.left + h.width && ev.clientY >= h.top && ev.clientY <= h.top + h.height); }
    cover.addEventListener("mousemove", function (ev) { cover.style.cursor = inHole(ev) ? "pointer" : ""; });
    cover.addEventListener("click", function (ev) {
      if (!inHole(ev)) return;
      ev.preventDefault(); ev.stopPropagation();
      var el = cover.__holeEl;
      if (vidVeil && vidVeil.mode === "ad" && /skip/i.test(((el.innerText || el.textContent || "") + " " + (el.getAttribute("aria-label") || "") + " " + PV.classStr(el)))) { skipAt = Date.now(); trace("skip clicked"); }
      try { el.focus && el.focus(); } catch (e) {}
      try { el.click(); } catch (e) {}
    }, true);
    veilHost().appendChild(cover);
    if (instant) { cover.style.transition = "none"; cover.style.opacity = "1"; }
    else requestAnimationFrame(function () { cover.style.opacity = "1"; });
    try { msg.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 520, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" }); } catch (e) {}
    return cover;
  }

  function paintPauseAfter() {
    if (!vidVeil) return;
    var on = !!vidVeil.pauseAfter, c = vidVeil.cover;
    paintAfter(c.__afterCtl, on);
    paintAfter(c.__popPause, on);
  }
  // HUD mode (PRISM-wide pref "hud": "interactive" | "minimal"), live-switched.
  function hudMode() { return (PV.uiPrefs && PV.uiPrefs.hud === "minimal") ? "minimal" : "interactive"; }
  function toggleHud() {
    var next = (hudMode() === "minimal") ? "interactive" : "minimal";
    PV.uiPrefs = PV.uiPrefs || {};
    PV.uiPrefs.hud = next;
    applyHud();
    if (PV.setUiPref) PV.setUiPref("hud", next);
  }
  // Full card: the centred card (title, clock, controls) AND the glyph alone
  // in the top-left corner as a mark - inert, the same mark a display cover
  // wears (2026-09-12). Corner chip: the chip carries the
  // label and clock and opens the popover; the card is hidden.
  function applyHud(cover) {
    var c = cover || (vidVeil && vidVeil.cover); if (!c || !c.__chip) return;
    if (c.__look === "mute") { c.__card.style.display = "none"; c.__chip.style.display = "none"; c.__pop.style.display = "none"; return; }
    var min = hudMode() === "minimal";
    c.__card.style.display = min ? "none" : "block";
    c.__chip.style.display = "flex";
    c.__chip.style.pointerEvents = "auto";   // the peep opens from the glyph in both modes (2026-11-07); the popover only in the minimal one
    c.__chip.style.cursor = min ? "pointer" : "default";
    if (c.__chipMoon) c.__chipMoon.style.cursor = min ? "pointer" : "default";
    if (c.__chipLbl) c.__chipLbl.style.display = min ? "" : "none";
    if (!min) c.__pop.style.display = "none";
  }
  PV.applyHud = function () { applyHud(); };

  // The peep's picture (2026-11-07). First a copy of the video's own stream, which a page allows for its own unprotected video;
  // refused (a protected video, or one from another origin), the veil opens a keyhole where the panel's picture box sits and the
  // page's video is drawn small inside it: scaled to the box with its top-left corner moved there, the cover cut out over the box
  // (an even-odd polygon), everything put back by peepStop.
  function peepStart(c) {
    if (!c || !c.__peep || !vidVeil || vidVeil.cover !== c || c.__look === "mute") return;
    // the video to show is the one PLAYING now: on Tubi and other SDK players an ad plays in its own element while the show's video
    // waits paused, and the first live try peeped at the paused show (2026-11-07); the veil's own video when none is playing
    var v = vidVeil.video;
    try {
      var vs = document.querySelectorAll("video"), bestA = 0;
      for (var i = 0; i < vs.length; i++) {
        var cand = vs[i]; if (cand.paused || cand.readyState < 2) continue;
        var cr0 = cand.getBoundingClientRect(), a = cr0.width * cr0.height;
        if (a > bestA && a > 10000) { bestA = a; v = cand; }
      }
    } catch (e0) {}
    if (!v) return;
    var pv = c.__peepVideo, hole = c.__peepHole, note = c.__peepNote;
    // the panel fits the cover: a phone's player is some 250 px high, and the 180 px picture with its note and button ran off the
    // cover's lower edge (2026-11-23). The picture takes what height the cover leaves under the glyph, 16:9, and the note is left
    // out when there is no room for it
    if (!c.__peepOn) {
      try {
        var fr = c.getBoundingClientRect(), room = fr.height - 52 - 20 - 44, ph = Math.max(72, Math.min(180, Math.floor(room))), pw = Math.round(ph * 16 / 9);
        if (pw > fr.width - 48) { pw = Math.max(96, Math.floor(fr.width - 48)); ph = Math.round(pw * 9 / 16); }
        pv.style.width = hole.style.width = pw + "px"; pv.style.height = hole.style.height = ph + "px";
        note.style.maxWidth = pw + "px"; note.style.display = room < 180 ? "none" : "";
      } catch (eF) {}
    }
    c.__peep.style.display = "flex";
    if (c.__peepOn) return;
    c.__peepOn = true;
    if (c.__peepTimer) clearTimeout(c.__peepTimer);
    c.__peepTimer = setTimeout(function () { peepStop(c); }, 20000);
    // the small view switched off in the popup (pv:ui.smallView, 2026-11-11): the panel keeps its Reveal button, the video is not shown small
    if (PV.uiPrefs && PV.uiPrefs.smallView === false) { pv.style.display = "none"; hole.style.display = "none"; note.textContent = ""; return; }
    try {
      if (typeof v.captureStream !== "function") throw new Error("no captureStream");
      var s = v.captureStream();
      if (!s || !s.getVideoTracks().length) throw new Error("no video track");
      c.__peepStream = s; pv.srcObject = s; pv.style.display = "block"; hole.style.display = "none"; note.textContent = "";
      try { var pr = pv.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e0) {}
      return;
    } catch (e) { c.__peepStream = null; pv.style.display = "none"; }
    // the keyhole
    try {
      hole.style.display = "block";
      var cr = c.getBoundingClientRect(), hr = hole.getBoundingClientRect(), vr = v.getBoundingClientRect();
      if (!vr.width || !vr.height) throw new Error("no video box");
      var k = Math.min(hr.width / vr.width, hr.height / vr.height);
      var tx = hr.left + (hr.width - vr.width * k) / 2 - vr.left, ty = hr.top + (hr.height - vr.height * k) / 2 - vr.top;
      c.__peepSaved = { transform: v.style.getPropertyValue("transform"), transformP: v.style.getPropertyPriority("transform"), origin: v.style.getPropertyValue("transform-origin"), originP: v.style.getPropertyPriority("transform-origin"), opacity: v.style.getPropertyValue("opacity"), opacityP: v.style.getPropertyPriority("opacity"), hidden: v.hasAttribute("data-prism-hidden") };
      v.style.setProperty("transform-origin", "0 0", "important");
      v.style.setProperty("transform", "translate(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px) scale(" + k.toFixed(4) + ")", "important");
      // the veil keeps YouTube's video at opacity 0 (video[data-prism-hidden]) and sets that again every look: an inline opacity, marked
      // important, outranks it while the peep is open (seen black on the first live try, 2026-11-07)
      v.style.setProperty("opacity", "1", "important");
      var x1 = (hr.left - cr.left).toFixed(1) + "px", y1 = (hr.top - cr.top).toFixed(1) + "px", x2 = (hr.right - cr.left).toFixed(1) + "px", y2 = (hr.bottom - cr.top).toFixed(1) + "px";
      c.style.clipPath = "polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, " + x1 + " " + y1 + ", " + x1 + " " + y2 + ", " + x2 + " " + y2 + ", " + x2 + " " + y1 + ", " + x1 + " " + y1 + ")";
      // the display covers (covers.js) over the ad's own element sit under the keyhole and would show their art in it (seen on Tubi,
      // 2026-11-07): every other veil element over the player's box is hidden while the peep is open, put back after
      c.__peepHidden = [];
      try {
        var pr = cr; document.querySelectorAll("[data-prism-veil]").forEach(function (el) {
          if (el === c || c.contains(el)) return;
          var er = el.getBoundingClientRect(); if (!er.width || !er.height) return;
          if (er.right < pr.left || er.left > pr.right || er.bottom < pr.top || er.top > pr.bottom) return;
          c.__peepHidden.push([el, el.style.getPropertyValue("visibility"), el.style.getPropertyPriority("visibility")]);
          el.style.setProperty("visibility", "hidden", "important");
        });
      } catch (e3) {}
      // The cover is cut away at the keyhole, so a press there went to the page: on YouTube's phone site each tap brought the
      // player's own buttons up over the small picture and took them away (2026-11-23), and a pointer moving into it left the
      // panel and closed the peep. A clear layer of PRISM's own sits over the keyhole and takes those; the peep closes when the
      // page scrolls, as the layer does not move with it.
      try {
        var sh = document.createElement("div");
        sh.setAttribute("data-prism-ui", "1");
        sh.style.cssText = "position:fixed;z-index:2147483001;background:transparent;pointer-events:auto;left:" + hr.left.toFixed(1) + "px;top:" + hr.top.toFixed(1) + "px;width:" + hr.width.toFixed(1) + "px;height:" + hr.height.toFixed(1) + "px";
        ["click", "auxclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "contextmenu"].forEach(function (ty) {
          sh.addEventListener(ty, function (e) { try { if (c.__peepKeep) c.__peepKeep(e.type !== "contextmenu" && (e.pointerType === "touch" || e.pointerType === "pen" || e.type.indexOf("touch") === 0)); if (e.cancelable) e.preventDefault(); e.stopPropagation(); } catch (x) {} }, true);
        });
        sh.addEventListener("mouseenter", function () { if (c.__peepKeep) c.__peepKeep(false); });
        sh.addEventListener("mouseleave", function () { if (c.__peepLeave) c.__peepLeave(); });
        veilHost().appendChild(sh);
        c.__peepShield = sh;
        if (PV.dragCloses) PV.dragCloses(sh, function () { peepStop(c); });   // a drag on the shield closes the small view, as a scroll does
        c.__peepScroll = function () { peepStop(c); };
        addEventListener("scroll", c.__peepScroll, { capture: true, passive: true });
      } catch (eS) {}
      c.__peepKeyhole = v; note.textContent = "A protected video: shown through a keyhole";
    } catch (e2) { hole.style.display = "none"; note.textContent = "No peep here"; }
  }
  function peepStop(c) {
    if (!c || !c.__peep) return;
    c.__peep.style.display = "none";
    if (c.__peepTimer) { clearTimeout(c.__peepTimer); c.__peepTimer = 0; }
    if (!c.__peepOn) return;
    c.__peepOn = false;
    try { if (c.__peepStream) c.__peepStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    c.__peepStream = null;
    try { c.__peepVideo.srcObject = null; } catch (e1) {}
    var v = c.__peepKeyhole, sv = c.__peepSaved;
    if (v && sv) {
      try {
        if (sv.transform) v.style.setProperty("transform", sv.transform, sv.transformP); else v.style.removeProperty("transform");
        if (sv.origin) v.style.setProperty("transform-origin", sv.origin, sv.originP); else v.style.removeProperty("transform-origin");
        if (sv.opacity) v.style.setProperty("opacity", sv.opacity, sv.opacityP); else v.style.removeProperty("opacity");
      } catch (e2) {}
    }
    c.__peepKeyhole = null; c.__peepSaved = null;
    try { if (c.__peepShield && c.__peepShield.parentNode) { if (PV.pressShield) PV.pressShield(c.__peepShield); else c.__peepShield.parentNode.removeChild(c.__peepShield); } } catch (e5) {}   // kept to the end of a press still going on (B-626)
    c.__peepShield = null;
    if (c.__peepScroll) { try { removeEventListener("scroll", c.__peepScroll, { capture: true }); } catch (e6) {} c.__peepScroll = null; }
    try { (c.__peepHidden || []).forEach(function (h) { if (h[1]) h[0].style.setProperty("visibility", h[1], h[2]); else h[0].style.removeProperty("visibility"); }); } catch (e4) {}
    c.__peepHidden = null;
    // the keyhole wrote over the cut that lets a press reach Skip; forgetting the opening's key has it cut again at the next look
    try { c.style.clipPath = ""; c.__holeKey = undefined; } catch (e3) {}
  }

  // ---------------------------------------------------------------- controls
  // The player's own TRANSPORT play/pause control - and only that. A loose
  // match ("Play ...") also hits recommendation / up-next poster buttons, and
  // clicking one starts a DIFFERENT show. So the accessible name must be exactly
  // a transport verb, or the class must name a play-pause control; anything that
  // reads like a title or "next" is out.
  // The player's own full-screen control: offered on the card only when one
  // exists (no control = no offer). Clicking it keeps the player's state right
  // and the veil follows into the fullscreen element (0.7.75).
  // Where a player's CONTROLS live: the registry container when the box is
  // inside one (Pluto/Paramount: the control bar is a sibling of the video's
  // .player-wrapper, under .aa-player-skin - the nearest "player" ancestor
  // missed it, 2026-08-29); else the OUTERMOST player-classed ancestor.
  function controlRoot(box) {
    if (!box) return document.body;
    try {
      // listed rows only here - the generic row's container is derived FROM controlRoot (no recursion)
      var cont = null; for (var ri = 0; ri < SSAI_AD_SOURCES.length && !cont; ri++) { var rr = SSAI_AD_SOURCES[ri]; if (!rr.generic && srcHere(rr)) cont = rr.find ? rowContainer(rr) : document.querySelector(rr.container); }
      if (cont && (cont === box || cont.contains(box))) return cont;
    } catch (e) {}
    var n = box, best = null, d = 0;
    while (n && n !== document.body && d < 10) { if (/layer|player/i.test(PV.classStr(n))) best = n; n = n.parentElement; d++; }
    if (best) return best;
    // No "player" wrapper (aether.ist: a Tailwind div.h-screen, 2026-08-29):
    // the nearest ancestor that actually holds buttons is the player.
    n = box; d = 0;
    while (n && n !== document.body && d < 8) { if (n !== box && n.querySelector && n.querySelector("button,[role=button]")) return n; n = n.parentElement; d++; }
    return box;
  }
  function findFullscreenControl(box) {
    var root = controlRoot(box);
    var cands = root.querySelectorAll("button,[role=button]");
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (c.hasAttribute("data-prism-veil") || c.hasAttribute("data-prism-ui")) continue;
      var name = (c.getAttribute("aria-label") || c.getAttribute("title") || "").trim();
      var cls = PV.classStr(c) + " " + (c.getAttribute("data-a-target") || "") + " " + (c.getAttribute("data-testid") || "");
      if (/full\s*-?screen|fullscreen/i.test(name) || /fullscreen|full-screen/i.test(cls)) return c;
      if (fullscreenIcon(c)) return c;
    }
    return null;
  }
  // Unlabelled icon buttons (aether.ist: Tailwind button, SVG only, 2026-08-29):
  // recognise the stock full-screen glyphs by their path data - Font Awesome
  // 5/6 expand / compress, Material fullscreen / fullscreen_exit - or a
  // <use href="#…fullscreen…">.
  var FS_ICON_PATHS = [
    "M32 32C14.3 32 0 46.3 0 64v96",                    // FA6 expand
    "M160 64c0-17.7-14.3-32-32-32s-32 14.3-32 32v64",   // FA6 compress
    "M0 180V56c0-13.3 10.7-24 24-24h124",               // FA5 expand
    "M436 192H312c-13.3 0-24-10.7-24-24V44",            // FA5 compress
    "M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5z",           // Material fullscreen
    "M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3z"              // Material fullscreen_exit
  ];
  function fullscreenIcon(btn) {
    try {
      var u = btn.querySelector("svg use"); if (u) { var h = u.getAttribute("href") || u.getAttribute("xlink:href") || ""; if (/fullscreen|full-screen|expand|compress/i.test(h)) return true; }
      var paths = btn.querySelectorAll("svg path");
      for (var i = 0; i < paths.length; i++) {
        var d = (paths[i].getAttribute("d") || "").replace(/\s+/g, " ").trim();
        for (var j = 0; j < FS_ICON_PATHS.length; j++) if (d.indexOf(FS_ICON_PATHS[j]) === 0) return true;
      }
    } catch (e) {}
    return false;
  }
  function inFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function toggleFullscreen() {
    if (!vidVeil) return;
    var was = inFullscreen();
    var ctl = findFullscreenControl(vidVeil.box || vidVeil.video);
    if (ctl) { try { ctl.click(); } catch (e) {} }
    // Exiting needs no user gesture - so if the player's control ignored the
    // synthetic click (YouTube on the way OUT, 2026-08-30: enter works, exit
    // only via Escape), leave fullscreen ourselves once the click has had
    // its chance. Entering has no such fallback (requestFullscreen needs the
    // gesture and would skip the player's own layout switch anyway).
    if (was) setTimeout(function () { if (inFullscreen()) { try { document.exitFullscreen(); } catch (e) {} } }, 400);
    else if (!ctl && inFullscreen()) { try { document.exitFullscreen(); } catch (e) {} }
  }
  function paintFullscreen(c) {
    var ctl = findFullscreenControl(vidVeil.box || vidVeil.video), on = inFullscreen();
    var label = on ? "\u26F6 Exit full screen" : "\u26F6 Full screen";
    [c.__fs, c.__popFs].forEach(function (b) {
      if (!b) return;
      b.style.display = ctl ? "inline-block" : "none";
      if (b.textContent !== label) b.textContent = label;
    });
  }
  function findPlayControl(box) {
    // A pause panel's own way back ("Click to return to the video") is the
    // player's canonical resume - prefer it while it is on screen.
    try { var rb = findReturn(); if (rb) return rb; } catch (e) {}
    var root = controlRoot(box);
    var cands = root.querySelectorAll("button,[role=button]");
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (c.hasAttribute("data-prism-veil")) continue;
      var name = (c.getAttribute("aria-label") || c.getAttribute("title") || "").trim();
      var cls = (c.className && c.className.toString) ? c.className.toString() : "";
      var exact = /^(play|pause|play\/pause|play or pause|play\/pause toggle|resume|pause or play)(\s*\(.*\))?$/i.test(name);   // "Play (space/k)" - Twitch
      var classCtl = /play-?pause|playpause|(^|[-_ ])control-play|toggle-play/i.test(cls) || /player-play-pause-button/.test(c.getAttribute("data-a-target") || "");
      if (!exact && !classCtl) continue;
      if (/playlist|episode|next|up-?next|recommend|poster|title|trailer|preview|watch\s|autoplay/i.test(name + " " + cls)) continue;
      return c;
    }
    return null;
  }
  // Resume: unmute AND play together, then lift the veil. The transport is a
  // TOGGLE, so only click it when the show is actually paused; a raw play() is
  // the fallback (verified once, 450ms later). An explicit Resume also clears
  // "Pause after break" - the human wants to watch now.
  function resumePlayback() {
    if (!vidVeil) return;
    if (vidVeil.mode === "ai") { aiWatchAnyway = aiKey(); restoreMute(); uncover("ai-watch-anyway"); return; }
    if (vidVeil.mode === "hold") { restoreMute(); uncover("hold-resume"); return; }
    vidVeil.pauseAfter = false; paintPauseAfter();
    var v = vidVeil.video, box = vidVeil.box || v;
    resumedAt = Date.now();
    restoreMute();
    // Play the EXACT element the human paused FIRST. A control click can land on
    // the wrong button behind a pause-ad overlay (Hulu's PauseAd) and start a
    // DIFFERENT show in the background while the real player stays paused. Only
    // if the element is still paused a beat later - some players ignore a raw
    // play() in an ad state - forward to the transport control, then retry.
    var src = activeAdSource();
    if (src && src.resumeVia === "control") {
      // Control-first players: the skin's own state machine must see the
      // click, or the video runs while the controls still show "paused".
      var ctl0 = findPlayControl(box);
      if (ctl0) { try { ctl0.click(); } catch (e) {} }
      setTimeout(function () {
        var still0 = true; try { still0 = !!v.paused; } catch (e) {}
        if (!still0) return;
        try { var pr0 = v.play(); if (pr0 && pr0.catch) pr0.catch(function () {}); } catch (e) {}
      }, 350);
      uncover("resume-click");
      return;
    }
    try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
    setTimeout(function () {
      var still = true; try { still = !!v.paused; } catch (e) {}
      if (!still) return;
      var ctl = findPlayControl(box);
      if (ctl) { try { ctl.click(); } catch (e) {} }
      try { v.play(); } catch (e) {}
    }, 350);
    uncover("resume-click");
  }
  // Pause the show ONCE (mirror of resume). Control-first (Hulu ignores a raw
  // pause()), but never looped - a single click at the break's end, when the
  // transport is a real play/pause. If it does not take, the show just plays on.
  // Another sizeable <video> on the page that is playing right now (the show
  // handed to a second element after a break), else null.
  function playingElsewhere(v) {
    var vids = document.querySelectorAll("video");
    for (var i = 0; i < vids.length; i++) {
      var o = vids[i]; if (o === v) continue;
      try {
        if (o.paused || o.ended || o.readyState < 2) continue;
        var r = o.getBoundingClientRect(); if (r.width < 400 || r.height < 150) continue;
        return o;
      } catch (e) {}
    }
    return null;
  }
  function pauseShow(v, box) {
    var already = false; try { already = !!v.paused; } catch (e) {}
    if (already) return;                // already paused - a toggle-click would PLAY it
    var ctl = findPlayControl(box);
    if (ctl) { try { ctl.click(); } catch (e) {} }
    else { try { v.pause(); } catch (e) {} }
    setTimeout(function () {
      var playing = false; try { playing = !v.paused; } catch (e) {}
      if (playing) { try { v.pause(); } catch (e) {} }
    }, 400);
  }

  // ---------------------------------------------------------------- geometry
  /** The element the veil is sized to: a registry veilTarget, else the main video. */
  function veilBox(src, v) {
    // No ad signal right now (pause / AI veils) still means the registry
    // player's veilTarget: YouTube shifts its <video> far off-frame while the
    // player initialises, and a cover sized to that element showed only a
    // sliver at the top of the viewport (screenshot 2026-08-29).
    if (!src) src = activeAdSource();
    if (src && src.veilTarget) { var t = document.querySelector(src.veilTarget); if (t) return t; }
    // a row whose player is found in shadow roots (MSN): the cover is sized to that player, not to the video, which an ad hides
    if (src && src.find) { var ft = rowContainer(src); if (ft) return ft; }
    return v;
  }
  // The rect to paint the cover at. The registry veilTarget (e.g. Hulu's
  // .Player__container) can COLLAPSE during a VPAID/house-ad unit that plays in
  // a different element - a zero/tiny rect would leave the ad visible with only
  // the corner chip showing. So fall back: box -> the main video -> the whole
  // viewport. An ad is ALWAYS fully covered; better too much veil than a
  // visible ad.
  function coverRect(box, video) {
    function ok(r) { return r && r.width > 200 && r.height > 150; }
    var r; try { r = box && box.getBoundingClientRect(); } catch (e) {}
    if (ok(r)) return r;
    try { r = video && video.getBoundingClientRect(); } catch (e) {}
    if (ok(r)) return r;
    // A listed player's CONTAINER before the whole viewport: SOOP's IMA ad
    // video is removed the moment the ad ends, and during the end-grace hold
    // the collapsed box sent the cover full-screen (reported 2026-08-30).
    // The container is where the player lives - the right size for the veil.
    try { var src = activeAdSource(), cont = src && rowContainer(src); if (cont) { r = cont.getBoundingClientRect(); if (ok(r)) return r; } } catch (e2) {}
    // On a phone a player is small (2026-11-22, Fox News on an iPhone: a cover over an ad video in the page went to the whole
    // screen). A video of 256 by 144 is under the sizes above, which were set for a computer's screen. On a narrow screen a
    // box or video that is really there is covered at its own size; the whole screen is for a player with no size at all.
    if (innerWidth < 700) {
      var real = function (q) { return q && q.width >= 60 && q.height >= 34; };
      try { r = box && box.getBoundingClientRect(); } catch (e3) {}
      if (real(r)) return r;
      try { r = video && video.getBoundingClientRect(); } catch (e4) {}
      if (real(r)) return r;
    }
    // A player PRISM itself has put away is small because PRISM made it so (2026-11-27, the survey, salon.com on a computer:
    // the site's floating video was tucked to a speck of 6 px behind the PRISM button, an ad played in it, and the cover took
    // the whole window for as long as the ad ran, over the story being read). Its cover is the speck, never the window.
    try {
      var put = (video && video.closest && video.closest("[data-prism-held]")) || (box && box.closest && box.closest("[data-prism-held]"));
      if (put) { r = (video || box).getBoundingClientRect(); if (r && r.width > 0 && r.height > 0) return r; }
    } catch (e5) {}
    return { left: 0, top: 0, width: innerWidth, height: innerHeight };
  }
  PV.__coverRect = coverRect;   // for the tests
  PV.__veilBox = veilBox;   // tests: what the cover is sized to
  /** Size the cover to the player. withSkip cuts the Skip hole (ad mode only). */
  // The FULLSCREEN top layer paints only the fullscreen element's subtree
  // (Hulu fullscreen: veil missing, 2026-08-29). While an element is
  // fullscreen, the cover and chip live inside it; otherwise on <html>.
  function veilHost() { return document.fullscreenElement || document.webkitFullscreenElement || document.documentElement; }
  function rehost(el) { if (!el) return; var h = veilHost(); if (el.parentNode !== h) { try { h.appendChild(el); } catch (e) {} } }
  ["fullscreenchange", "webkitfullscreenchange"].forEach(function (t) {
    document.addEventListener(t, function () { if (vidVeil) { rehost(vidVeil.cover); positionCover(false); } rehost(restoreChip); }, true);
  });
  // Does the player move with the page? Not in full screen, not where the cover is the whole window, and not where the player
  // or a box around it is pinned (fixed or sticky). The look up the tree is kept for a second.
  function coverInPage(vr) {
    if (!vidVeil) return false;
    if (veilHost() !== document.documentElement) return false;
    if (vr.left === 0 && vr.top === 0 && vr.width === innerWidth && vr.height === innerHeight) return false;
    // A PLAYER THE PAGE HOLDS IN PLACE BY SCRIPT (B-639, 2026-11-28, a recording from si.com in Safari on an iPhone: the cover of
    // the ad in the small player docked under the header rode up over the header and the bar above it at every scroll, and came
    // back). Read on the live site: the ad's video stands in `#ad-container`, an absolute box in the story's own figure, with no
    // fixed or sticky box around it; the page's script puts it where the docked player is. By its boxes it moves with the page,
    // so the cover was placed in the page, went with every scroll, and was put back a picture later. So it is also measured:
    // when the page has scrolled 12 px or more and the player, at the same size, stands where it stood, it is held in place,
    // and the cover is fixed to the window; when it moved by what the page scrolled, it moves with the page.
    try {
      var sy = window.scrollY || 0, mv = vidVeil.__mv;
      if (!mv) vidVeil.__mv = mv = { y: sy, top: vr.top, w: vr.width, held: null };
      else if (Math.abs(sy - mv.y) >= 12) {
        if (Math.abs(vr.width - mv.w) < 2) {
          var dTop = vr.top - mv.top, dS = sy - mv.y;
          if (Math.abs(dTop) <= 2) mv.held = true;
          else if (Math.abs(dTop + dS) <= Math.max(3, Math.abs(dS) * 0.15)) mv.held = false;
        }
        mv.y = sy; mv.top = vr.top; mv.w = vr.width;
      }
      if (mv.held === true) return false;
    } catch (eM) {}
    var now = Date.now(), k = vidVeil.__pin;
    if (k && now - k.at < 1000) return !k.pinned;
    var pinned = false, n = vidVeil.video || vidVeil.box, d = 0;
    try {
      while (n && n !== document.documentElement && d++ < 40) {
        if (n.nodeType === 1) { var ps = getComputedStyle(n).position; if (ps === "fixed" || ps === "sticky") { pinned = true; break; } }
        n = PV.parentAcross ? PV.parentAcross(n) : n.parentElement;
      }
    } catch (e) { pinned = true; }
    vidVeil.__pin = { at: now, pinned: pinned };
    return !pinned;
  }
  // a scroll moves a cover that is fixed to the window (a pinned player in a box that scrolls) at the next frame, not the next look
  var scrollRaf = 0;
  try {
    addEventListener("scroll", function () {
      if (!vidVeil || scrollRaf) return;
      scrollRaf = requestAnimationFrame(function () { scrollRaf = 0; try { if (vidVeil) positionCover(false); } catch (e) {} });
    }, { capture: true, passive: true });
  } catch (eS) {}
  function positionCover(withSkip) {
    if (!vidVeil) return null;
    rehost(vidVeil.cover);
    var vr = coverRect(vidVeil.box, vidVeil.video), c = vidVeil.cover;
    // a big jump in the painted size is always worth a trace line (a report
    // 2026-08-30 showed a fullscreen SOOP veil with no sizing history at all)
    if (c.__pw && (Math.abs(vr.width - c.__pw) > c.__pw * 0.3 || Math.abs(vr.height - c.__ph) > c.__ph * 0.3)) trace("cover resize " + c.__pw + "x" + c.__ph + " -> " + Math.round(vr.width) + "x" + Math.round(vr.height));
    c.__pw = Math.round(vr.width); c.__ph = Math.round(vr.height);
    // THE COVER SCROLLS WITH THE PAGE (B-613, 2026-11-27, a screen recording from reuters.com in Safari on an iPhone: while the
    // page was scrolled the cover of a video ad stood still and then jumped after the player, a few times a second). The cover
    // was fixed to the window and moved only when PRISM next looked. Now, where the player moves with the page, the cover is
    // placed in the page (absolute, at the player's place in the document), so the browser itself moves it with the scroll and
    // no script has to. It stays fixed to the window where the player does: full screen, a player pinned by the page (fixed or
    // sticky, or inside such a box), and the cover of the whole window.
    var inPage = coverInPage(vr);
    if (c.__inPage !== inPage) { c.__inPage = inPage; c.style.position = inPage ? "absolute" : "fixed"; }
    var ox = inPage ? (window.scrollX || 0) : 0, oy = inPage ? (window.scrollY || 0) : 0;
    c.style.left = (vr.left + ox) + "px"; c.style.top = (vr.top + oy) + "px";
    c.style.width = vr.width + "px"; c.style.height = vr.height + "px";
    if (inPage) {
      // where the page's root is not the origin of an absolute box (a margin, a transform), the cover is put right by what it missed
      try {
        var got = c.getBoundingClientRect(), dx = vr.left - got.left, dy = vr.top - got.top;
        if (got.width > 0 && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) { c.style.left = (vr.left + ox + dx) + "px"; c.style.top = (vr.top + oy + dy) + "px"; }
      } catch (eO) {}
    }
    // the card is made smaller where the player is lower or narrower than it (B-618: 258 px of card in a player of 225 on a phone)
    try {
      var cd = c.__card, chh = cd ? cd.offsetHeight : 0, cww = cd ? cd.offsetWidth : 0;
      if (chh > 0 && cww > 0) { var fit = Math.min(1, (vr.height - 8) / chh, (vr.width - 8) / cww); cd.style.transform = fit < 0.995 && fit > 0.3 ? "scale(" + fit.toFixed(3) + ")" : ""; }
    } catch (eFit) {}
    // Only ad veils get a cutout (Skip). The pause veil's own Resume is the
    // way back; a cut-out "Click to return to the video" did nothing when
    // clicked through the hole (Paramount+, 2026-08-29), so it is gone.
    // THE COVER GOES UNDER THE PAGE'S TOP BAR (B-621, 2026-11-27, a recording from usatoday.com on an iPhone: scrolled up, the
    // cover of the video ad rode over the site's header). A cover placed in the page is cut at the foot of the bar the display
    // covers already know (covers.js, PV.topBar), unless the player is inside that bar. The Skip opening is cut in the same
    // shape, and is left out while it lies under the bar.
    var bar = 0;
    try {
      var tb = PV.topBar, be = tb && tb.el;
      if (inPage && be && be.isConnected && !(vidVeil.box && be.contains(vidVeil.box)) && !(vidVeil.video && be.contains(vidVeil.video))) {
        var br0 = be.getBoundingClientRect();
        if (br0.height > 0 && br0.top <= (tb.from || 0) + 4 && br0.bottom > vr.top) bar = Math.min(vr.height, Math.round((br0.bottom - vr.top) * 10) / 10);
      }
    } catch (eB) {}
    // UNDER THE BAR BY THE PAGE'S OWN STACKING, where that can be had (B-622, 2026-11-27, a recording from usatoday.com on an iPhone:
    // on a fast scroll the top of the ad showed for a few pictures; asked for what the picture covers have). A cut made by script
    // comes a picture or more after the scroll that called for it. The picture covers take a z-index one under the bar's, so the
    // browser itself draws the bar over them in the same picture as the scroll (covers.js, tuckUnderBar). The video cover does the
    // same while it is placed in the page: one under the bar's lowest z-index, kept only if the cover is still the top thing at six
    // points of its own box below the bar, and, where it reaches under the bar, the bar is the top thing there. Then no cut is
    // made. Where the bar has no z-index of its own, or the proof fails, the cut by script above stays, and the try is made again.
    try {
      var tb2 = PV.topBar, be2 = tb2 && tb2.el, okBar = inPage && be2 && be2.isConnected && PV.barLowZ && !(vidVeil.box && be2.contains(vidVeil.box)) && !(vidVeil.video && be2.contains(vidVeil.video));
      if (!okBar) { if (c.__tuckBar) { c.style.zIndex = c.__lift ? "2147483647" : "2147483000"; c.__tuckBar = null; c.__tuckOk = false; } }
      else {
        var nowT2 = Date.now(), bb = be2.getBoundingClientRect().bottom, yTop = Math.max(vr.top, bb) + 3, yBot = Math.min(vr.top + vr.height, innerHeight) - 3;
        var hitCover = function (x, y) { var e = document.elementFromPoint(Math.min(Math.max(x, 1), innerWidth - 2), y); return !!e && (e === c || c.contains(e) || (!!c.__holeEl && (e === c.__holeEl || c.__holeEl.contains(e)))); };
        if ((c.__tuckBar !== be2 || (!c.__tuckOk && nowT2 >= (c.__tuckRetry || 0))) && yBot - yTop > 12) {
          c.__tuckBar = be2; c.__tuckOk = false; c.__tuckRetry = nowT2 + 1000;
          var low = PV.barLowZ();
          if (isFinite(low) && low >= 2) {
            c.style.zIndex = String(low - 1);
            var whole = true;
            [0.2, 0.5, 0.8].forEach(function (fx) { [(yTop + yBot) / 2, yBot].forEach(function (yy) { if (whole && !hitCover(vr.left + vr.width * fx, yy)) whole = false; }); });
            if (whole) { c.__tuckOk = true; c.__tuckZ = c.style.zIndex; trace("under the bar by z " + c.__tuckZ); }
            else c.style.zIndex = c.__lift ? "2147483647" : "2147483000";
          } else c.__tuckRetry = nowT2 + 4000;
        }
        if (c.__tuckOk) {
          if (c.style.zIndex !== c.__tuckZ) c.style.zIndex = c.__tuckZ;
          // where the cover reaches under the bar, the bar must be what is drawn there
          if (vr.top < bb - 6 && bb > 6) { var eb = document.elementFromPoint(Math.min(Math.max(vr.left + vr.width / 2, 1), innerWidth - 2), Math.max(1, bb - 4)); if (eb && (eb === c || c.contains(eb))) { c.__tuckOk = false; c.__tuckRetry = nowT2 + 4000; c.style.zIndex = c.__lift ? "2147483647" : "2147483000"; } }
        }
        if (c.__tuckOk) bar = 0;
      }
    } catch (eT) {}
    // OVER A PLAYER AT THE TOP OF THE STACK (B-659, 2026-12-01, si.com read in Safari on an iPhone from the Mac: the player docked
    // in a fixed box at z-index 2147483647, the cover's box was the player's, and the ad showed bare). The cover stands a little
    // under the top of the stack, for PRISM's own controls, so a player at the very top was drawn over it. Where the thing drawn
    // at a point of the cover is the page's and not the cover, the cover goes to the top of the stack; it stays there only if
    // the same point is then the cover's. Not while the cover is under the page's bar by the page's own stacking.
    try {
      var nowL = Date.now();
      if (!c.__tuckOk && !c.__lift && nowL >= (c.__liftAt || 0)) {
        c.__liftAt = nowL + 700;
        var lx = vr.left + vr.width * 0.5, ly = vr.top + Math.max(bar + 6, vr.height * 0.3);
        if (lx > 1 && ly > 1 && lx < innerWidth - 1 && ly < innerHeight - 1 && ly < vr.top + vr.height - 2) {
          var oursAt = function () {
            var e = document.elementFromPoint(lx, ly);
            return !e || e === c || c.contains(e) || (!!c.__holeEl && (e === c.__holeEl || c.__holeEl.contains(e))) || !!(e.closest && e.closest("[data-prism-ui],[data-prism-veil]"));
          };
          if (!oursAt()) {
            c.style.zIndex = "2147483647";
            if (oursAt()) { c.__lift = true; trace("to the top of the stack, over the player"); }
            else c.style.zIndex = "2147483000";
          }
        }
      }
    } catch (eL) {}
    var barWas = c.__bar || 0; c.__bar = bar;
    if (vidVeil.mode === "ad") { if (withSkip) applySkipHole(c, vr, findSkip()); else if (bar !== barWas && c.__holeKey !== undefined && c.__holeEl) applySkipHole(c, vr, c.__holeEl); }
    else clearHole(c);
    if (c.__holeKey === undefined) { var want = bar > 0 ? "inset(" + bar + "px 0 0 0)" : ""; if ((c.__barClip || "") !== want) { c.__barClip = want; c.style.clipPath = want; } }
    else c.__barClip = null;
    return vr;
  }
  // The pause panel's own way back ("Click to return to the video" on
  // Paramount+): shown through the pause veil like a Skip button.
  var RETURN_UI = /return to (the )?video|back to (the )?video|resume video|continue watching/i;
  function findReturn() {
    var cands = document.querySelectorAll(".pause-panel-return-button, button, [role=button]");
    for (var i = 0; i < cands.length && i < 3000; i++) {
      var e = cands[i]; if (e.hasAttribute("data-prism-veil") || e.hasAttribute("data-prism-ui")) continue;
      var t = (e.innerText || e.textContent || e.getAttribute("aria-label") || "").trim();
      if (!RETURN_UI.test(t) && !/pause-panel-return/.test(PV.classStr(e))) continue;
      var r = e.getBoundingClientRect();
      if (r.width > 0 && r.width <= 400 && r.height <= 120 && PV.elVisible(e)) return e;
    }
    return null;
  }

  // ---------------------------------------------------------------- mute
  // Hide the VIDEO ELEMENT itself while it is veiled (2026-08-29, YouTube:
  // every trace showed a perfect cover from frame 1, yet a flash of the ad at
  // the start persisted). Chromium can hand a <video> to a hardware overlay
  // plane and, during a stream swap, composite that plane OVER the page for a
  // frame or more - nothing in DOM stacking can prevent it. A video at
  // opacity 0 paints nothing on any plane. Restored the moment the veil goes.
  // YouTube only: the overlay-plane flash was seen there alone, and a hidden
  // <video> is a state other players may not tolerate (Hulu load timeouts
  // reported 2026-08-29; YouTube itself answers it with a page reload).
  var HIDE_VIDEO_HOSTS = /(^|\.)youtube\.com$/i;
  function hideVideo(v) { try { if (v && v.tagName === "VIDEO" && HIDE_VIDEO_HOSTS.test(location.hostname)) v.setAttribute("data-prism-hidden", "1"); } catch (e) {} }
  function showVideos() { try { document.querySelectorAll("video[data-prism-hidden]").forEach(function (o) { o.removeAttribute("data-prism-hidden"); }); } catch (e) {} }
  (function () {
    try {
      var st = document.createElement("style"); st.setAttribute("data-prism-ui", "1");
      // opacity:0 (0.7.40) is the only thing that stopped the ad's first
      // frames showing; a tiny rotation (0.7.42) did not. KNOWN ISSUE: YouTube
      // occasionally treats the transparent ad video as hidden and recovers
      // with a full page reload mid-ad. Chosen over the flash (2026-08-29).
      st.textContent = "video[data-prism-hidden]{opacity:0 !important}";
      (document.head || document.documentElement).appendChild(st);
    } catch (e) {}
  })();
  // Every OTHER media element too, <audio> included: an audio platform plays
  // its ad through the same <audio> that plays the music - Pandora's video
  // ad ("Get My Skips") ran silent in its paused <video> while the ad's audio
  // came out of the station's element (2026-09-12). Restored on uncover, like the videos.
  // ---- muting under the veil. TAB-level first (bg.js
  // 2026-09-12): the page cannot observe a tab mute - no `muted` flip, no
  // volumechange - so a player watching its own media state (Pandora paused
  // its rewarded ad at ~7s with "Resume your video" once its <audio> was
  // muted) sees nothing, and everything in the tab is silent, iframes
  // included ((the owner's point: an overlay means the page should not know the ad is not being watched)). The element mutes are applied FIRST, synchronously,
  // so not a frame of ad sound gets out while the background answers, and
  // taken back the moment the tab mute is confirmed; they remain the
  // fallback when it is not (no background answer).
  var tabMuted = false, tabMuteSeq = 0;
  function tabMute(on, cb) {
    var seq = ++tabMuteSeq;
    try {
      chrome.runtime.sendMessage({ type: "prism-tab-mute", muted: !!on }, function (r) {
        var ok = !!(r && r.ok); try { if (chrome.runtime.lastError) ok = false; } catch (e0) {}
        if (cb && seq === tabMuteSeq) cb(ok);
      });
    } catch (e) { if (cb) cb(false); }
  }
  function tabMuteStart() {
    tabMuted = false;
    tabMute(true, function (ok) {
      if (!ok || !vidVeil) return;
      tabMuted = true;
      elementRestore();   // the tab is silent: the elements' own state goes back to the page
      trace("tab muted");
    });
  }
  function tabMuteEnd() {
    if (!tabMuteSeq) return;   // never asked
    tabMuted = false;
    // a sound ad still on (src/sound-ads.js) holds the same mute and gives it back at its own end
    try { if (PV.soundAdOn && PV.soundAdOn()) { tabMuteSeq++; return; } } catch (e) {}
    tabMute(false, null);      // bumps the sequence: a mute still in flight cannot land after this
  }
  function muteOthers(v) {
    if (tabMuted) return;
    document.querySelectorAll("video,audio").forEach(function (o) { if (o !== v) { try { if (o.__prismWas === undefined) o.__prismWas = o.muted; o.muted = true; } catch (e) {} } });
  }
  function elementRestore() {
    if (vidVeil) { try { vidVeil.video.muted = vidVeil.wasMuted; } catch (e) {} }
    document.querySelectorAll("video,audio").forEach(function (o) { if (o.__prismWas !== undefined) { try { o.muted = o.__prismWas; } catch (e) {} delete o.__prismWas; } });
  }
  function restoreMute() {
    showVideos();
    if (!vidVeil) return;
    elementRestore();
    tabMuteEnd();
  }

  // Track real playback so a pause veil can tell a deliberate pause from the
  // paused states at launch / seeking / buffering.
  // Page-level too: Twitch tears the stream down on pause and hands over a
  // FRESH <video> with no play/pause history (pause veil never came,
  // 2026-08-29), so "was playing" and "paused when" are also remembered for
  // the page, not just the element.
  var lastPlayingAt = 0, lastPauseAt = 0, lastInputAt = 0, lastPauseByUser = false;
  // A DELIBERATE pause follows the human's input (click / tap / key) within a
  // moment. A preview or hero trailer that stops by itself has none behind it
  // (Paramount+ home page: 90s autoplay trailer paused -> full veil,
  // 2026-08-29). Media keys are the one blind spot, accepted.
  ["pointerdown", "mousedown", "keydown", "touchstart"].forEach(function (t) { addEventListener(t, function () { lastInputAt = Date.now(); }, true); });
  addEventListener("playing", function (e) { var t = e.target; if (t && t.tagName === "VIDEO") { t.__prismPlayed = true; t.__prismPausedAt = 0; lastPlayingAt = Date.now(); lastPauseAt = 0; } }, true);
  addEventListener("pause", function (e) { var t = e.target; if (t && t.tagName === "VIDEO") { var byUser = Date.now() - lastInputAt < 1500; t.__prismPausedByUser = byUser; if (t.__prismPlayed) t.__prismPausedAt = Date.now(); if (lastPlayingAt) { lastPauseAt = Date.now(); lastPauseByUser = byUser; } } }, true);
  // Seeking (clicking the scrubber to jump) makes players pause the element
  // while they buffer to the new spot - that transient pause is NOT deliberate.
  // Stamp the last seek activity so pausedDeliberately can wait it out.
  addEventListener("seeking", function (e) { var t = e.target; if (t && t.tagName === "VIDEO") t.__prismSeekAt = Date.now(); }, true);
  addEventListener("seeked", function (e) { var t = e.target; if (t && t.tagName === "VIDEO") t.__prismSeekAt = Date.now(); }, true);

  // A DELIBERATE pause of a playing show - not the paused states at launch,
  // buffering, or a SEEK. Requires the video to have played (__prismPlayed) and
  // then been paused for a beat (>600ms so scrubbing does not trigger it), and
  // not to be seeking or freshly sought, never merely paused === true.
  // Live: Chrome reports a live MSE stream's duration as Infinity; Firefox
  // reports a large finite number (Twitch pause veil never came there,
  // 2026-08-29: "seeking" rejected it with the live exemption unapplied).
  // So also: a Twitch channel page (not /videos/), YouTube's live badge, or a
  // duration beyond any real video.
  function isLive(v) {
    try {
      if (!v) return false;
      if (v.duration === Infinity || v.duration > 172800) return true;
      if (/(^|\.)twitch\.tv$/i.test(location.hostname) && !/^\/(videos|clip)\//.test(location.pathname) && document.querySelector(".video-player")) return true;
      if (/(^|\.)youtube\.com$/i.test(location.hostname)) {
        // .ytp-live-badge exists on EVERY watch page (hidden when not live) -
        // Firefox showed LIVE on a normal video (2026-08-29). Live = the badge
        // actually painted, or the time display carrying ytp-live.
        var lb = document.querySelector("#movie_player .ytp-live-badge"), ld = document.querySelector("#movie_player .ytp-time-display.ytp-live");
        if (ld) return true;
        if (lb && lb.getClientRects().length && getComputedStyle(lb).display !== "none" && getComputedStyle(lb).visibility !== "hidden") return true;
        return false;
      }
      return false;
    } catch (e) { return false; }
  }
  function pausedDeliberately(v) {
    try {
      if (!v || !v.paused || v.ended) return false;
      var now = Date.now();
      // Page-level memory is for LIVE streams only (they swap elements on
      // pause). A VOD element that never played is just loading - Hulu showed
      // the Paused card while the next episode loaded (2026-08-29).
      var live = isLive(v);
      var played = v.__prismPlayed || (lastPlayingAt && now - lastPlayingAt < (live ? 300000 : 5000));
      var pausedAt = v.__prismPausedAt || (live && !v.__prismPlayed && lastPauseAt) || v.__prismSeenPausedAt || 0;
      if (!played || !pausedAt) return false;
      var byUser = v.__prismPausedAt ? !!v.__prismPausedByUser : (v.__prismSeenPausedAt ? !!v.__prismSeenPausedByUser : lastPauseByUser);
      if (!byUser) return false;   // the player stopped itself (preview, trailer, end of loop)
      // A paused LIVE stream is torn down into a seeking state at t=0 (Twitch,
      // measured 2026-08-29: paused=true seeking=true rs=1) - that is the
      // pause, not a scrub. The seek guards apply to VOD only.
      if (!live) {
        if (v.seeking) return false;                                           // mid-seek
        if (v.__prismSeekAt && now - v.__prismSeekAt < 1500) return false;     // buffering to the new spot
      }
      return (now - pausedAt > 600) && v.getBoundingClientRect().width > 400;
    } catch (e) { return false; }
  }
  // Veil-while-paused is allowed only on a page with a registered streaming
  // player (so a clean pause shows the intermission, not an arbitrary paused
  // <video> elsewhere), and not right after a Resume.
  // Any page's MAIN player qualifies for the pause veil (aether.ist report,
  // 2026-08-29), not only the
  // registry: a large video, mostly in view, that played and was paused on
  // purpose. Feed autoplays pause when scrolled OUT of view, so "mostly in
  // view" keeps them out; the size floor keeps previews and thumbnails out.
  function genericPlayer(v) {
    try {
      if (!v) return false;
      var r = v.getBoundingClientRect();
      if (r.width < minPlayerW(480) || r.height < minPlayerH(240)) return false;
      if (r.width * r.height < innerWidth * innerHeight * 0.18) return false;
      var vis = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
      return vis >= r.width * r.height * 0.6;
    } catch (e) { return false; }
  }
  // The "Veil the screen while paused" pref. Until pv:ui has been read it is
  // OFF: the in-memory default ({}) read as on, so a pause in that window
  // veiled for someone who had switched it off (Firefox report, 2026-09-23).
  // The pause intermission is gone (2026-09-28): the cover is for ads
  // alone; a pause is a pause. (The setting it read, veilPaused, is no longer offered.)
  function pauseVeilPref() { return false; }
  function pauseVeilAllowed() {
    var src = activeAdSource();
    if (src && src.pauseVeil === false) return false;
    return pauseVeilPref()
      && (src || authoritativeSsaiPresent() || genericPlayer(PV.mainVideo()))
      && !(resumedAt && Date.now() - resumedAt < RESUME_GRACE_MS);
  }

  // Is a break / deliberate pause active right now? Used by the restore chip.
  function breakActiveNow() {
    var ssai = ssaiActiveSource();
    if (adSignalOn(ssai)) return true;
    if (pauseVeilAllowed() && pausedDeliberately(PV.mainVideo())) return true;
    return false;
  }

  // After the human clears a break, it STAYS cleared (no auto-return); a small
  // corner chip brings the intermission back on demand, and clears itself when
  // the break ends.
  var vidDismissed = false, restoreChip = null;
  // AI-labelled video (opt-in pv:ui.aiVeil; spec section 5 - the platform's
  // own disclosure is the source). YouTube: the "How this was made" section of
  // the structured description ("Made with AI" / "altered or fully
  // generated"), present even while the description is collapsed. The veil is
  // a full video intermission (position readout, "Watch anyway"), not a
  // display cover, so it reads like every other intermission.
  var aiWatchAnyway = "";   // location key the human chose to watch anyway
  function aiKey() { try { return location.pathname + location.search; } catch (e) { return ""; } }
  // The section must be THIS video's. YouTube keeps the previous watch page's
  // DOM through a navigation, so a document-wide query found the last video's
  // "Made with AI" section under the new video's URL - an unlabelled video
  // was veiled on arrival and, worse, cached as AI for its tile (VIATMOS,
  // 2026-09-12; YouTube's own next response for it has no such section). So:
  // the section is looked for inside <ytd-watch-flexy video-id=...> matching
  // the URL; YouTube's per-video verdict (ai-tiles.js, looked up once) wins
  // over the DOM either way and is the only thing that writes the cache.
  // A player that is not the watch page's (B-408, 2026-10-26: the video playing in a channel page's header, labelled AI, played unveiled):
  // its video id from the player's own renderer - the header's title link - and YouTube's per-video verdict, looked up as a tile's is.
  // The page carries no "How this was made" section for it, so the verdict alone decides; until it is in, nothing is covered.
  var AI_PLAYER_HOSTS = "ytd-channel-video-player-renderer";
  function playerVideoId(v) {
    var host = v && v.closest ? v.closest(AI_PLAYER_HOSTS) : null;
    var a = host ? host.querySelector("a[href*='/watch?v=']") : null;
    var m = a ? /[?&]v=([\w-]{11})/.exec(a.getAttribute("href") || "") : null;
    return m ? m[1] : "";
  }
  function aiLabeled(v) {
    if (!(PV.prefHere ? PV.prefHere("aiVeil") : (PV.uiPrefs && PV.uiPrefs.aiVeil))) return null;
    if (!/(^|\.)youtube\.com$/i.test(location.hostname)) return null;
    var vid = ""; try { var vm = /[?&]v=([\w-]{11})/.exec(location.search); vid = vm ? vm[1] : ""; } catch (e) {}
    if (!vid) {
      var pid = playerVideoId(v);
      if (!pid) return null;
      var pv = PV.aiVerdict ? PV.aiVerdict(pid) : undefined;
      if (pv === 1) return { label: "Made with AI", source: "YouTube" };
      if (pv === undefined && PV.aiLookup) { try { PV.aiLookup(pid); } catch (e3) {} }
      return null;
    }
    var verdict = (vid && PV.aiVerdict) ? PV.aiVerdict(vid) : undefined;
    if (verdict === 0) return null;
    var flexy = document.querySelector("ytd-watch-flexy");
    var scope = flexy || document;
    if (vid && flexy && (flexy.getAttribute("video-id") || "") !== vid) scope = null;   // the old video's page still on screen
    var hw = scope ? scope.querySelector("how-this-was-made-section-view-model, [class*='how-this-was-made']") : null;
    var t = hw ? (hw.textContent || "") : "";
    var m = t.match(/made with ai|ai[- ]generated|altered or synthetic content|altered or fully generated/i);
    if (verdict === 1) return { label: m ? (m[0].charAt(0).toUpperCase() + m[0].slice(1)) : "Made with AI", source: "YouTube" };
    if (!m) return null;
    if (vid && PV.aiLookup) { try { PV.aiLookup(vid); } catch (e2) {} }   // settle it by the video's own data; a stale match drops on the next tick
    return { label: m[0].charAt(0).toUpperCase() + m[0].slice(1), source: "YouTube" };
  }
  PV.__aiLabeled = aiLabeled;   // tests
  // YouTube TV's own ad slots (opt-in pv:ui.ytvVeil): the page-world reader (src/ytv-cues.js) acts only while this says "on", so
  // turning the switch off stops it in a page that is already open. It sets the same SDK ad flag the veil follows.
  // YouTube TV is covered only while it is watched live (2026-11-06, PRISM and Veil alike): rewound, paused behind or a recording, the
  // viewer can skip an ad themselves, and a wrong cover is undone by scanning back. The page shows no state for it (its LIVE button is
  // the same either way, read 2026-11-06), but the video's own clock does: at the live edge it runs in step with the real clock, and
  // scanning back or a pause leaves it behind by exactly that much (two readings matched the scrub bar to the second: 79 s, 159 s).
  // So the smallest gap seen in this playback is the live edge, and more than YTV_BEHIND_S past it is behind. A stream shorter than
  // six hours is a recording, not a channel (PRISM's adapter rule for live).
  var YTV_BEHIND_S = 45;
  var ytvClock = { v: null, base: Infinity };
  function ytvBehindLive(v) {
    if (!/(^|\.)tv\.youtube\.com$/i.test(location.hostname) || !v) return false;
    try {
      if (ytvClock.v !== v) {
        ytvClock.v = v; ytvClock.base = Infinity;
        var reset = function () { ytvClock.base = Infinity; };
        v.addEventListener("emptied", reset); v.addEventListener("loadstart", reset);   // a channel change starts a new clock
      }
      var d = v.duration;
      if (isFinite(d) && d > 0 && d <= 21600) return true;   // a recording
      if (v.readyState < 2) return false;
      var off = performance.now() / 1000 - v.currentTime;
      if (off < ytvClock.base) ytvClock.base = off;
      return off - ytvClock.base > YTV_BEHIND_S;
    } catch (e) { return false; }
  }
  PV.ytvBehindLive = ytvBehindLive;
  if (/(^|\.)tv\.youtube\.com$/i.test(location.hostname) && window === window.top) {
    var ytvMirror = function () {
      try {
        var want = (PV.uiPrefs && PV.uiPrefs.ytvVeil !== false) ? "on" : "off";   // on unless switched off (decision 2026-11-07: safe detection on by default)
        if (document.documentElement.getAttribute("data-prism-ytv") !== want) document.documentElement.setAttribute("data-prism-ytv", want);
      } catch (e) {}
    };
    ytvMirror(); setInterval(function () { ytvMirror(); try { ytvBehindLive(PV.mainVideo()); } catch (e) {} }, 1000);
  }
  function enterAi(v, ssai, ai) {
    if (!vidVeil) {
      vidVeilStart = Date.now();
      var wasMuted = false; try { wasMuted = !!v.muted; v.muted = true; } catch (e) {}
      trace("up(ai) " + ai.label);
      vidVeil = { cover: buildCover(true), video: v, wasMuted: wasMuted, artAt: Date.now(), box: veilBox(ssai, v), mode: "ai", pauseAfter: false, pauseAt: 0, reclaimAt: 0 };
      muteOthers(v); tabMuteStart();
    } else if (vidVeil.mode !== "ai") {
      vidVeil.mode = "ai"; vidVeil.pauseAfter = false; vidVeil.pauseAt = 0;
      if (PV.reclaimVideoEnd && vidVeil.reclaimAt) { PV.reclaimVideoEnd(vidVeil.reclaimAt); vidVeil.reclaimAt = 0; }
      trace("mode ad->ai " + ai.label);
    }
    vidVeil.ai = ai;
    if (vidVeil.video !== v) { if (!tabMuted) { try { v.muted = true; } catch (e) {} } showVideos(); vidVeil.video = v; muteOthers(v); }
    hideVideo(v);
    vidVeil.box = veilBox(ssai, v);
    positionCover(false);
    updateCard();
  }
  function showRestoreChip() {
    if (restoreChip) return;
    restoreChip = document.createElement("div");
    restoreChip.setAttribute("data-prism-veil", "1");
    restoreChip.textContent = String.fromCharCode(0x25D0) + " Intermission";
    restoreChip.title = "Bring the PRISM intermission back";
    restoreChip.style.cssText = "position:fixed;left:14px;top:14px;z-index:2147483000;pointer-events:auto;cursor:pointer;font:600 13px -apple-system,Segoe UI,Roboto,sans-serif;color:#F0A83C;background:rgba(10,12,15,.7);padding:7px 12px;border-radius:10px;border:1px solid rgba(240,168,60,.5);box-shadow:0 4px 18px rgba(0,0,0,.5);backdrop-filter:blur(3px)";
    restoreChip.addEventListener("click", function (e) { e.stopPropagation(); vidDismissed = false; hideRestoreChip(); videoAdBreak(); }, true);
    veilHost().appendChild(restoreChip);
  }
  function hideRestoreChip() { if (restoreChip) { try { restoreChip.remove(); } catch (e) {} restoreChip = null; } }
  // Called by main.js when the human dismisses (Escape / hold-to-reveal).
  // A TIMED reveal (Reveal 15 s, hold-to-reveal, Esc) re-veils by itself when
  // its time is up; before 2026-08-29 a dismissed break stayed cleared until
  // the restore chip was tapped.
  var reVeilAt = 0;
  PV.dismissVideo = function (ms) {
    var had = !!vidVeil;
    trace("reveal " + (ms || 0) + "ms had=" + had);
    if (vidVeil && vidVeil.mode === "ai") aiWatchAnyway = aiKey();   // Escape / hold-to-reveal on an AI veil = watch anyway
    PV.uncoverVideo();
    if (had && breakActiveNow()) { vidDismissed = true; reVeilAt = ms ? Date.now() + ms : 0; showRestoreChip(); }
    else { vidDismissed = false; reVeilAt = 0; hideRestoreChip(); }
  };

  // ---------------------------------------------------------------- machine
  function enterAd(v, ssai) {
    if (!vidVeil) {
      vidVeilStart = Date.now();
      var wasMuted = false; try { wasMuted = !!v.muted; v.muted = true; } catch (e) {}   // mute FIRST
      var vst = ""; try { vst = " t=" + v.currentTime.toFixed(2) + " dur=" + Math.round(v.duration) + (v.paused ? " paused" : "") + " rs=" + v.readyState; } catch (eU) {}
      trace("up(ad" + (ssai && ssai.__early ? "-early" : "") + ") src=" + (ssai ? ssai.source : "sdk") + " v=" + Math.round(v.getBoundingClientRect().width) + vst + " via=" + (lastTrigger || "poll") + (lastTriggerAt ? "+" + (Date.now() - lastTriggerAt) + "ms" : ""));
      vidVeil = { cover: buildCover(true), video: v, wasMuted: wasMuted, artAt: Date.now(), box: veilBox(ssai, v), mode: "ad", early: !!(ssai && ssai.__early), pauseAfter: pauseAfterPref, pauseAt: 0, reclaimAt: (PV.reclaimVideoStart ? PV.reclaimVideoStart() : 0) };
      muteOthers(v); tabMuteStart();
      veilLog("up", ssai);
    } else if (vidVeil.mode !== "ad") {
      // a pause intermission overtaken by a real break: switch to ad, count reclaimed time
      vidVeil.mode = "ad"; vidVeil.pauseAfter = pauseAfterPref; vidVeil.pauseAt = 0;
      vidVeilStart = Date.now();
      if (!vidVeil.reclaimAt && PV.reclaimVideoStart) vidVeil.reclaimAt = PV.reclaimVideoStart();
      veilLog("up", ssai);
    }
    if (vidVeil && !spottedSrc) vidVeil.__logSrc = "marked";   // a marked break takes a spotted veil over: the log says what it ended as
    if (vidVeil.video !== v) { if (!tabMuted) { try { v.muted = true; } catch (e) {} } showVideos(); vidVeil.video = v; muteOthers(v); }
    setSource(spottedSrc ? "spotted" : "marked");
    styleLook(vidVeil.cover, breakLook());
    ambient(breakLook() === "veil");
    if (vidVeil.cover.__look === "mute") showVideos(); else hideVideo(v);
    vidVeil.box = veilBox(ssai, v);
    positionCover(true);
    if (!vidVeil.__firstFrames) {
      // The first three painted frames of a new ad veil (the flash is "at the
      // beginning"): computed opacity, rect, clip, and whatever is on top.
      vidVeil.__firstFrames = true;
      var cv = vidVeil.cover, n = 0;
      (function ff() {
        if (!vidVeil || vidVeil.cover !== cv || n++ >= 3) return;
        try {
          var cs = getComputedStyle(cv), r = cv.getBoundingClientRect();
          var top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          trace("frame" + n + " op=" + cs.opacity + " " + Math.round(r.left) + "," + Math.round(r.top) + " " + Math.round(r.width) + "x" + Math.round(r.height) + " clip=" + (cs.clipPath === "none" ? "-" : "yes") + " top=" + (top ? top.tagName + (top === cv || cv.contains(top) ? "(cover)" : "#" + (top.id || "") + "." + PV.classStr(top).slice(0, 30)) : "none"));
        } catch (e) { trace("frame err " + e); }
        requestAnimationFrame(ff);
      })();
    }
    updateCard();
    hideRestoreChip();
  }
  function enterPause(v, ssai) {
    vidVeilStart = Date.now();
    trace("up(pause) v=" + Math.round(v.getBoundingClientRect().width) + " generic=" + !(ssai || activeAdSource() && !activeAdSource().generic));
    var wasMuted = false; try { wasMuted = !!v.muted; v.muted = true; } catch (e) {}
    vidVeil = { cover: buildCover(false), video: v, wasMuted: wasMuted, artAt: Date.now(), box: veilBox(ssai, v), mode: "pause", pauseAfter: false, pauseAt: 0, reclaimAt: 0 };
    muteOthers(v); tabMuteStart();
    positionCover(false);
    updateCard();
  }
  // Trace: every raise and drop of the video veil, with the reason and the
  // veil's age, into the report diagnostics (dom.js data-prism-errors ring).
  // What a press at the Skip opening reached (2026-11-24, on an iPhone Skip still took two presses after B-551, and the cause is
  // not known: the press may land on the cover, or reach the button and bring no click). Observe-only: each press and each click
  // near the opening is written to the trace a report carries, with what it landed on. At most twelve lines a cover.
  ["touchstart", "pointerdown", "click"].forEach(function (t) {
    try {
      addEventListener(t, function (ev) {
        try {
          var c = vidVeil && vidVeil.mode === "ad" ? vidVeil.cover : null, h = c && c.__hole;
          if (!h || !c.__holeEl) return;
          var pt = ev.touches && ev.touches[0] ? ev.touches[0] : ev, x = pt.clientX, y = pt.clientY;
          if (!(x >= h.left - 24 && x <= h.left + h.width + 24 && y >= h.top - 24 && y <= h.top + h.height + 24)) return;
          c.__tapN = (c.__tapN || 0) + 1; if (c.__tapN > 12) return;
          var tg = ev.target, on = !tg || !tg.tagName ? "?" : (tg === c || (c.contains && c.contains(tg))) ? "cover" : (tg === c.__holeEl || c.__holeEl.contains(tg)) ? "skip" : tg.tagName + "." + PV.classStr(tg).slice(0, 24);
          var inside = x >= h.left && x <= h.left + h.width && y >= h.top && y <= h.top + h.height;
          trace("tap " + t + " on " + on + (inside ? " in" : " near") + " the opening dx=" + Math.round(x - h.left) + " dy=" + Math.round(y - h.top) + " of " + Math.round(h.width) + "x" + Math.round(h.height) + (ev.isTrusted === false ? " untrusted" : ""));
        } catch (e) {}
      }, { capture: true, passive: true });
    } catch (e0) {}
  });
  // A PRESS ON SKIP THAT BRINGS NO CLICK IS COMPLETED (B-643, 2026-11-29). Three reports from YouTube's phone site in Safari on
  // an iPhone (0.9.122) show the same thing: the finger's touchstart and pointerdown land on the Skip button in the opening, and
  // no click follows; a later press brings the click and the ad goes. Why Safari holds the click back is not known. So the
  // person's own press is carried through: a short press with one finger that starts and ends on the button, with no move, and
  // brings no click within 450 ms while the same cover still stands, is given to the button as a click. One press, one click:
  // a click that does come is never doubled. The end of each press is written to the trace too, with what lay at the point.
  var skipPress = null, skipClickAt = 0, holeStill = 0;
  function skipHoleEl() { var c = vidVeil && vidVeil.mode === "ad" ? vidVeil.cover : null; return c && c.__hole && c.__holeEl ? c.__holeEl : null; }
  function onSkip(t) { var el = skipHoleEl(); return !!(el && t && (t === el || (el.contains && el.contains(t)))); }
  function nameAt(x, y) { try { var n = document.elementFromPoint(x, y); return !n ? "nothing" : onSkip(n) ? "skip" : (vidVeil && vidVeil.cover && (n === vidVeil.cover || vidVeil.cover.contains(n))) ? "cover" : n.tagName + "." + PV.classStr(n).slice(0, 24); } catch (e) { return "?"; } }
  try {
    addEventListener("click", function (e) { if (onSkip(e.target)) { skipClickAt = Date.now(); holeStill = 0; } }, true);
    addEventListener("touchstart", function (e) {
      skipPress = null;
      if (!e.touches || e.touches.length !== 1 || !onSkip(e.target)) return;
      skipPress = { at: Date.now(), x: e.touches[0].clientX, y: e.touches[0].clientY, cover: vidVeil.cover, el: skipHoleEl() };
      holeStill = Date.now() + 900; vidVeil.cover.__stillSaid = false;
    }, { capture: true, passive: true });
    addEventListener("touchmove", function (e) {
      var p = skipPress, t = e.touches && e.touches[0];
      if (p && t && (Math.abs(t.clientX - p.x) > 10 || Math.abs(t.clientY - p.y) > 10)) { skipPress = null; holeStill = 0; trace("tap moved off: no click owed"); }
    }, { capture: true, passive: true });
    addEventListener("touchcancel", function () { if (skipPress) { skipPress = null; holeStill = 0; trace("tap touchcancel"); } }, { capture: true, passive: true });
    addEventListener("touchend", function (e) {
      var p = skipPress; skipPress = null;
      if (!p) return;
      var ms = Date.now() - p.at;
      trace("tap touchend after " + ms + "ms, at the point: " + nameAt(p.x, p.y) + (e.defaultPrevented ? ", default stopped" : ""));
      if (ms > 700) return;
      setTimeout(function () {
        try {
          if (skipClickAt >= p.at) return;                                              // the click came
          if (!vidVeil || vidVeil.mode !== "ad" || vidVeil.cover !== p.cover || !p.el.isConnected) return;   // the ad went, or another cover
          trace("skip clicked (carried through: the press brought no click)");
          skipAt = Date.now();
          try { p.el.click(); } catch (e2) {}
        } catch (e1) {}
      }, 450);
    }, { capture: true, passive: true });
  } catch (eSP) {}
  PV.__vidVeilForTest = function (v) { vidVeil = v; };   // tests
  PV.__applySkipHole = applySkipHole;   // tests
  // The presses at the Skip opening, kept by this script for a report (B-643, 2026-11-28: on YouTube's phone site Skip took two
  // presses again, and the lines written since 2026-11-24 had never left the phone, as the error list is not among what a
  // report sends). The last sixteen lines about the opening and the presses near it, each with its time; a report made on the
  // page after the ad carries them with their ages.
  var tapLog = [];
  PV.tapDiag = function () { var now = Date.now(); return tapLog.map(function (x) { return Math.round((now - x[0]) / 100) / 10 + "s " + x[1]; }); };
  function trace(msg) {
    try { if (/^(tap |hole |hold |skip clicked|up[(]|down[(])/.test(msg)) { tapLog.push([Date.now(), String(msg).slice(0, 260)]); if (tapLog.length > 16) tapLog.shift(); } } catch (eT) {}
    try { if (PV.recordError) PV.recordError("veil " + msg + (vidVeilStart ? " @" + (Date.now() - vidVeilStart) + "ms" : "")); } catch (e) {}
  }
  // The veil log (2026-11-07): every video veil over an ad break, as it goes up and as it comes down, kept in the extension's storage
  // (bg.js, pv:veil-log) the way the PRISM app keeps its calls.log: when, on which site and channel, marked or spotted, the break
  // watch's chance and the rule that called it, and at the drop the reason and how long it stood. Copied from the panel.
  function veilLog(ev, ssai, why) {
    try {
      var rec = { ev: ev, at: Date.now(), site: location.hostname };
      if (ev === "up") {
        rec.src = spottedSrc ? "spotted" : "marked";
        if (vidVeil) vidVeil.__logSrc = rec.src;
        if (spottedSrc) { var si = PV.spottedInfo ? PV.spottedInfo() : null; rec.p = si ? Math.round((si.p || 0) * 100) / 100 : 0; rec.why = (si && si.why) || "learned"; }
        else rec.why = ssai ? String(ssai.source || "") : "sdk";
      } else {
        rec.src = (vidVeil && vidVeil.__logSrc) || (spottedSrc ? "spotted" : "marked");
        rec.why = String(why || "?"); rec.s = vidVeilStart ? Math.round((Date.now() - vidVeilStart) / 1000) : 0;
      }
      var chan = PV.liveChannelName ? PV.liveChannelName() : ""; if (chan) rec.chan = chan;
      chrome.runtime.sendMessage({ type: "pv:veil-log", rec: rec }, function () { void chrome.runtime.lastError; });
    } catch (e) {}
  }
  // The soundscape (2026-11-06, the PRISM app's opt-in ambient audio): while a veil covers an ad break, the chosen loop plays from the
  // extension's own page (the tab itself is muted), faded in and out; off by default
  var ambientOn = false;
  function ambient(on) {
    var snd = PV.uiPrefs && PV.uiPrefs.breakSound;
    if (on && !snd) on = false;
    if (on === ambientOn) return;
    ambientOn = on;
    try { chrome.runtime.sendMessage({ type: "pv:ambient", on: on, sound: snd || "" }, function () { void chrome.runtime.lastError; }); } catch (e) {}
  }
  PV.ambientOff = function () { ambient(false); };
  function uncover(why) {
    pauseAfterPref = false;   // the "After the break" choice was for the break that just ended
    ambient(false);
    if (!vidVeil) return;
    trace("down(" + (why || "?") + ") mode=" + vidVeil.mode);
    if (vidVeil.mode === "ad") veilLog("down", null, why);
    peepStop(vidVeil.cover);
    if (PV.reclaimVideoEnd && vidVeil.reclaimAt) { PV.reclaimVideoEnd(vidVeil.reclaimAt); vidVeil.reclaimAt = 0; }
    restoreMute();
    var dying = vidVeil.cover;
    dying.style.transition = "opacity .5s ease";
    dying.style.opacity = "0";
    setTimeout(function () { if (dying && dying.parentNode) dying.remove(); }, 520);
    vidVeil = null;
    goneSince = 0;
  }

  /** Evaluate the ad/pause signal and cover / transition / uncover. Returns true while covered. */
  function videoAdBreak() {
    if (lastTriggerAt && Date.now() - lastTriggerAt > 100) { lastTrigger = ""; lastTriggerAt = 0; }
    // Dismissed by the human: keep the intermission off, show the restore chip
    // while the break lasts, and clear both when it ends.
    if (vidDismissed) {
      if (reVeilAt && Date.now() >= reVeilAt) { vidDismissed = false; reVeilAt = 0; hideRestoreChip(); trace("re-veil after timed reveal"); }
      else if (breakActiveNow()) { showRestoreChip(); return false; }
      else { vidDismissed = false; reVeilAt = 0; hideRestoreChip(); }
    }

    var v = PV.mainVideo();
    var now = Date.now();
    // Some players stop a stream without a "pause" event (SOOP live: the
    // element is reset, 2026-08-29): note the moment a playing element is
    // first SEEN paused, and whether the human's input preceded it.
    try {
      if (v) {
        if (v.paused && !v.__prismSeenPausedAt && (v.__prismPlayed || (lastPlayingAt && now - lastPlayingAt < 5000))) { v.__prismSeenPausedAt = now; v.__prismSeenPausedByUser = (now - lastInputAt) < 3000; }
        if (!v.paused) { v.__prismSeenPausedAt = 0; v.__prismSeenPausedByUser = false; }
      }
    } catch (eS) {}
    var ssai = ssaiActiveSource();
    var adRaw = adSignalOn(ssai);
    // A spotted break (2026-11-06): PRISM's break watch, reading the live TV picture (src/live-picture.js, offscreen.js), says a
    // commercial break is on. It counts only while nothing of the service's own says so: a marked break wins and takes the veil over.
    spottedSrc = false;
    if (!adRaw && PV.spottedNow && PV.spottedNow()) { adRaw = true; spottedSrc = true; }
    // How an ad break looks (2026-11-06, the PRISM app's three looks): veil (the cover and the mute), mute (the ad's picture with its sound
    // off and an Unmute), show (the ad as it plays, nothing done). Pauses and AI-labelled content keep their own veils.
    if (adRaw && breakLook() === "show") adRaw = false;
    if (adRaw && ytvBehindLive(v)) { if (!vidVeil || vidVeil.mode === "ad") trace("ytv behind live: no ad cover"); adRaw = false; }
    // Soft signal (see ssaiActiveSource) over CONTENT: allow it only until the
    // content has played SOFT_CONTENT_S seconds; then it is stale ad chrome.
    if (adRaw && ssai && ssai.__soft && v) {
      var isAd = false; try { isAd = !!(ssai.isAdClip && ssai.isAdClip(v)); } catch (eS) {}
      var isShow = false; try { isShow = !isAd && !!(ssai.isContent && ssai.isContent(v)) && !v.paused && v.readyState >= 3; } catch (eC) {}
      if (isAd) { softT0 = -1; }
      // the clip playing is the video itself by its length: what is left of the ad's chrome is stale, at once
      else if (isShow) { adRaw = false; vidLastAd = 0; }
      // The person paused the SHOW: the content clock above stops with it, so
      // a soft signal (YouTube's ad module, never emptied or filled while
      // paused) held an AD veil over a paused video for good - with "Veil the
      // screen while paused" off (Firefox, 2026-09-23). A soft signal is not
      // an ad over a deliberate pause; the pause veil's own pref decides.
      else if (pausedDeliberately(v)) { adRaw = false; vidLastAd = 0; }
      else {
        var ct = 0; try { ct = v.currentTime || 0; } catch (eT) {}
        if (softT0 < 0 || ct < softT0) softT0 = ct;
        if (ct - softT0 >= SOFT_CONTENT_S) { adRaw = false; vidLastAd = 0; }
      }
    } else softT0 = -1;
    if (adRaw) vidLastAd = now;
    // The player left the view with its ad veil up (report 2026-10-29, YouTube, 0.7.192): the watch page hid, its <video> collapsed to 0x0 paused at 0 with the marker off, and the end-grace then the
    // pod-gap hold ("loading") kept the cover over the home feed for 14 s. A collapsed or detached element with no ad marker for more
    // than a beat is a player gone, not a pod gap: nothing of an ad can play in it, and the cover would stand over something else.
    // The veil drops now (uncover-fast, spec section 26). A fresh veil keeps its AD_MIN_HOLD_MS; the marker on keeps it (branch 1b).
    var collapsed = false;
    try { collapsed = !v || !v.isConnected || (function () { var r = v.getBoundingClientRect(); return r.width < 2 || r.height < 2; })(); } catch (eG) { collapsed = false; }
    if (collapsed && !adRaw) { if (!goneSince) goneSince = now; } else goneSince = 0;
    if (vidVeil && vidVeil.mode === "ad" && goneSince && now - goneSince >= PLAYER_GONE_MS && (!vidVeilStart || now - vidVeilStart >= AD_MIN_HOLD_MS)) {
      uncover("player-gone" + (v ? (v.isConnected ? " collapsed" : " detached") : " v=none"));
      return false;
    }
    // Every 10s while an ad veil is up: what is holding it (a stuck veil on
    // Hulu during content, 2026-08-29 - which signal, and the player state).
    function srcNow0() { try { return activeAdSource(); } catch (e0) { return null; } }
    if (vidVeil && vidVeil.mode === "ad" && now - holdTraceAt > 10000) {
      holdTraceAt = now;
      var hs = ""; try { hs = v ? " t=" + Math.round(v.currentTime) + " dur=" + Math.round(v.duration) + (v.paused ? " paused" : "") + " rs=" + v.readyState : " v=none"; } catch (eH) {}
      // ... and the player's own state words with it (B-649, 2026-11-29, a report from reuters.com on an iPhone: the cover stood on
      // the story's video ten seconds after its ad, and the report did not say what held it). Only class names of the player's
      // box that are plain words with "ad", "flag" or "state" in them, eight at most; the line now leaves with a report.
      var pf = ""; try { var pc = ssai ? rowContainer(ssai) : (srcNow0() ? rowContainer(srcNow0()) : null); if (pc) pf = " flags=" + (pc.className + "").split(/\s+/).filter(function (k) { return /^[a-z0-9_-]{3,32}$/i.test(k) && /ad|flag|state/i.test(k); }).slice(0, 8).join(","); } catch (eF) {}
      trace("hold adRaw=" + adRaw + " via=" + (ssai ? (ssai.__via || "?") : (document.documentElement.getAttribute("data-prism-ad") === "active" ? "sdk" : "none")) + (ssai && ssai.__soft ? " soft" : "") + " sdk=" + (document.documentElement.getAttribute("data-prism-ad") || "-") + hs + pf);
    }

    // Debounce the END of an ad. Between two ads in a pod, and at the
    // ad->content handoff, the player drops its ad marker for a beat; hold the
    // ad veil for a short grace after the LAST ad sighting so it does not
    // flicker off. A real end uncovers within AD_END_GRACE_MS. (The grace keys
    // only off a VISIBLE ad marker - a hidden/stale ad bar never extends it.)
    var srcNow = activeAdSource(), graceMs = (srcNow && srcNow.endGraceMs) || AD_END_GRACE_MS;
    // A provisional (clip-swap) veil confirmed by a hard signal becomes a
    // normal ad veil; one whose window closed unconfirmed drops NOW - never
    // into the end-grace or the gap hold (8s over a short content video).
    if (vidVeil && vidVeil.mode === "ad" && vidVeil.early && adRaw && ssai && !ssai.__early) vidVeil.early = false;
    if (vidVeil && vidVeil.mode === "ad" && vidVeil.early && !adRaw) { uncover("early-unconfirmed"); return false; }
    try { if (adRaw && v && isFinite(v.duration) && v.duration > 0) lastAdDur = v.duration; } catch (eD) {}   // the length of the ad clip on now
    var skipped = !!(skipAt && now - skipAt < 6000);
    // After a human skip, leftover ad chrome (a SOFT signal) is not an ad; only
    // a hard signal (class / SDK) means a new ad of the pod - normal rules again.
    if (skipped && adRaw && ssai && ssai.__soft) adRaw = false;
    if (adRaw) skipAt = 0;
    // "Pause after break" chosen and the element is now verifiably CONTENT
    // (a long clip, not an ad unit): pause at once, not after the end-grace
    // (YouTube: the show ran ~4 s before pausing, 2026-08-29). In a pod gap
    // the element is still an ad-length clip, so the grace applies there.
    // ... and the same test ends a plain ad veil at once when the element is
    // verifiably content (a long clip playing): the 4 s end-grace is for pod
    // gaps, where the element is still an ad-length clip (extra ~5 s over the
    // show reported, Firefox 2026-08-29).
    var pauseNow = false, contentNow = false;
    if (!adRaw && vidVeil && vidVeil.mode === "ad" && v) {
      try { var isAdNow = !!(srcNow && srcNow.isAdClip && srcNow.isAdClip(v)); contentNow = !isAdNow && isFinite(v.duration) && (v.duration > 180 || !!(srcNow && srcNow.isContent && srcNow.isContent(v))) && !v.paused && v.readyState >= 3; } catch (eN) {}
      if (!contentNow && srcNow && srcNow.exact && srcHere(srcNow) && document.documentElement.getAttribute("data-prism-ad") !== "active") contentNow = true;
      if (vidVeil.pauseAfter) pauseNow = contentNow;
    }
    var inGrace = !skipped && !pauseNow && !contentNow && !!(vidVeil && vidVeil.mode === "ad" && vidLastAd && (now - vidLastAd < graceMs) && !(resumedAt && now - resumedAt < RESUME_GRACE_MS));
    // Pod gap (YouTube, 2026-08-29 trace: down at 12.4s, up again at once):
    // the marker drops between ad 1 and ad 2 while the player LOADS - paused,
    // buffering, no duration. Nothing is playing, so nothing is being hidden
    // from the viewer: hold the veil until either the video actually plays
    // (content resumed -> normal grace -> uncover) or AD_GAP_HOLD_MS passes.
    if (!skipped && !pauseNow && !contentNow && !inGrace && vidVeil && vidVeil.mode === "ad" && vidLastAd && (now - vidLastAd < AD_GAP_HOLD_MS) && !(resumedAt && now - resumedAt < RESUME_GRACE_MS)) {
      var loading = false, adClip = false;
      try { loading = !!v && (v.paused || v.seeking || v.readyState < 3 || !isFinite(v.duration) || v.duration <= 0); } catch (eL) {}
      try { var gs = activeAdSource(); adClip = !!(gs && gs.isAdClip && v && gs.isAdClip(v)); } catch (eA) {}
      if (loading || adClip) inGrace = true;
    }
    if (!adRaw && !inGrace) vidBreakExpired = false;
    if (adRaw && vidVeil && vidVeil.mode === "ad" && vidVeilStart && (now - vidVeilStart) > MAX_VIDEO_BREAK_MS) vidBreakExpired = true;
    var adActive = (adRaw || inGrace) && !vidBreakExpired;

    // Just resumed from a pause ad and the show is playing again: drop the veil
    // and ignore a lingering pause-ad label for a moment (the SDK flag is exact
    // and is NOT ignored).
    // Just resumed from a pause ad: a lingering BADGE-only label must not raise
    // a new veil for a moment. It must never tear one down: on Twitch a real
    // break began right after Resume and this guard uncovered it every tick -
    // five flashes (Chrome trace, 2026-08-29). Hard signals (class / SDK) and
    // an existing veil are left alone.
    if (adActive && !vidVeil && resumedAt && now - resumedAt < RESUME_GRACE_MS && ssai && ssai.__via === "badge") {
      var playingNow = false; try { playingNow = v && !v.paused; } catch (e) {}
      var sdkOn = document.documentElement.getAttribute("data-prism-ad") === "active" && !authoritativeSsaiPresent();
      if (playingNow && !sdkOn) adActive = false;
    }

    // 1) An ad is on: cover it - opaque and muted - whatever element it plays in.
    if (adActive && v && v.getBoundingClientRect().width > ((ssai && ssai.small) || (vidVeil && vidVeil.small) ? SMALL_W : minPlayerW())) {
      if (ssai && ssai.small && vidVeil) vidVeil.small = true;
      enterAd(v, ssai);
      return true;
    }
    // 1b) The signal is on but the element is momentarily gone / collapsed
    // (YouTube re-lays the player out as the ad clip loads): keep the veil we
    // have rather than fade out and back in. Same for a veil younger than
    // AD_MIN_HOLD_MS - one missed evaluation must not strobe the ad through.
    if (vidVeil && vidVeil.mode === "ad" && (adActive || (vidVeilStart && now - vidVeilStart < AD_MIN_HOLD_MS))) {
      positionCover(false); updateCard();
      return true;
    }

    // 2) An ad just ended.
    if (vidVeil && vidVeil.mode === "ad") {
      if (PV.reclaimVideoEnd && vidVeil.reclaimAt) { PV.reclaimVideoEnd(vidVeil.reclaimAt); vidVeil.reclaimAt = 0; }
      if (vidVeil.pauseAfter) {
        // "Pause after break": pause the show ONCE and hold the intermission as
        // a Paused card. Content is playing now, so the transport is a real
        // play/pause. If the pause does not take, the pause branch below lifts
        // the veil and the show simply plays on.
        if (isLive(v)) {
          // A LIVE stream is not paused (you would only fall behind, and Twitch
          // stops the stream): HOLD the veil, stream running muted underneath,
          // and show how long it has been held. Resume lifts it (2026-08-29).
          vidVeil.mode = "hold"; vidVeil.pauseAfter = false; vidVeil.holdAt = now; vidVeil.byPrism = true;
          trace("mode ad->hold (live)");
          positionCover(false); updateCard();
          return true;
        }
        vidVeil.mode = "pause"; vidVeil.pauseAfter = false; vidVeil.pauseAt = now; vidVeil.byPrism = true;
        trace("mode ad->pause (pause after break)");
        clearHole(vidVeil.cover);
        pauseShow(v, vidVeil.box);
        positionCover(false); updateCard();
        return true;
      }
      var aiAfter = aiLabeled(v);
      if (aiAfter && aiWatchAnyway !== aiKey()) { enterAi(v, ssai, aiAfter); return true; }
      var vs = ""; try { vs = v ? " paused=" + v.paused + " rs=" + v.readyState + " dur=" + Math.round(v.duration) + " t=" + Math.round(v.currentTime) : " v=none"; } catch (eV) {}
      uncover("ad-ended adRaw=" + adRaw + " grace=" + inGrace + " expired=" + vidBreakExpired + vs);
    }

    // 2b) Held over a live stream after a break: stays until Resume (or a new
    // break, which branch 1 turns back into an ad veil).
    if (vidVeil && vidVeil.mode === "hold") { positionCover(false); updateCard(); return true; }
    // 3) Deliberately paused: hold the Paused intermission; lift when it plays.
    if (vidVeil && vidVeil.mode === "pause") {
      var settling = vidVeil.pauseAt && (now - vidVeil.pauseAt < PAUSE_SETTLE_MS);   // pause taking effect
      // A pause PRISM asked for counts for as long as the
      // element stays paused: Twitch hands over a fresh <video> after a break
      // that never fired play/pause, so pausedDeliberately() said no and the
      // veil lifted onto the paused show (fullscreen report, 2026-08-29).
      var byPrism = false; try { byPrism = !!(vidVeil.byPrism && v && v.paused && !v.ended); } catch (eP) {}
      // PRISM paused the element it had (the ad's) but the show plays on in
      // ANOTHER <video> - a player that hands content to a second element
      // after the break: the veil read "Paused" with Resume while the show ran
      // 43 seconds under it (Paramount+, 2026-09-12). Within 8s of our pause,
      // no input from the human, at most three tries: pause the element that
      // plays and follow it. Past that the pause did not take - lift.
      if (byPrism) {
        var other = playingElsewhere(v);
        if (other) {
          if ((vidVeil.repauseN || 0) < 3 && now - vidVeil.pauseAt < 8000 && now - lastInputAt > 2000) {
            vidVeil.repauseN = (vidVeil.repauseN || 0) + 1;
            trace("pause follows the playing element (" + vidVeil.repauseN + ")");
            vidVeil.video = other; muteOthers(other);
            pauseShow(other, vidVeil.box);
            positionCover(false); updateCard(); return true;
          }
          uncover("pause-ended: show playing elsewhere"); return false;
        }
      }
      // Switched off while the veil is up: a pause PRISM made itself holds;
      // the person's own pause drops back to a normal pause at once.
      if (!byPrism && !vidVeil.byPrism && !pauseVeilPref()) { uncover("pause-ended: pref off"); return false; }
      if (pausedDeliberately(v) || settling || byPrism) { positionCover(false); updateCard(); return true; }
      uncover("pause-ended");
      return false;
    }
    // 3b) AI-labelled video (opt-in): a full intermission while it plays.
    var ai = aiLabeled(v);
    if (ai && v && v.getBoundingClientRect().width > 240 && aiWatchAnyway !== aiKey()) {
      enterAi(v, ssai, ai);
      return true;
    }
    if (vidVeil && vidVeil.mode === "ai") { uncover("ai-ended"); return false; }
    if (pauseVeilAllowed() && pausedDeliberately(v)) {
      enterPause(v, ssai);
      return true;
    }
    if (v && v.paused && !v.ended && now - pauseWhyAt > 3000 && v.getBoundingClientRect().width > 400) {
      pauseWhyAt = now;
      var why = [];
      try {
        if (!pauseVeilPref()) why.push("pref-off");
        if (!pauseVeilAllowed()) why.push("not-allowed(src=" + (activeAdSource() ? activeAdSource().source : "none") + " generic=" + genericPlayer(v) + ")");
        var live = isLive(v), played = v.__prismPlayed || (live && lastPlayingAt && now - lastPlayingAt < 300000), pausedAt = v.__prismPausedAt || (live && !v.__prismPlayed && lastPauseAt) || 0;
        if (!played) why.push("never-played"); if (!pausedAt) why.push("no-pause-event");
        var byUser = v.__prismPausedAt ? !!v.__prismPausedByUser : lastPauseByUser; if (!byUser) why.push("no-input-before-pause(" + (lastInputAt ? Math.round(now - lastInputAt) + "ms ago" : "never") + ")");
        if (!live && v.seeking) why.push("seeking"); if (pausedAt && now - pausedAt <= 600) why.push("settling");
      } catch (eW) { why.push("err " + eW); }
      if (why.length) trace("pause-veil not raised: " + why.join(" "));
    }

    // 4) Nothing to show.
    if (vidVeil) uncover("nothing adRaw=" + adRaw + " grace=" + inGrace);
    return false;
  }

  /** Per-frame glue: keep the cover on the player, refresh the card, crossfade on long breaks. */
  // Watchdog (2026-08-29, YouTube: a ~1s flash of the ad with NO veil drop in
  // the trace): once the veil is older than 500ms, verify every frame that the
  // cover is connected, opaque, unclipped, player-sized and the topmost thing
  // at its own centre; log what is there instead (rate-limited).
  var wdLastAt = 0;
  function watchdog() {
    if (!vidVeil || !vidVeilStart) return;
    var now = Date.now(); if (now - wdLastAt < 150) return;
    var c = vidVeil.cover, why = [];
    try {
      if (!c.isConnected) why.push("detached");
      var cs = getComputedStyle(c);
      if (parseFloat(cs.opacity) < 0.95) why.push("opacity=" + cs.opacity);
      if (cs.display === "none" || cs.visibility === "hidden") why.push("display=" + cs.display + "/" + cs.visibility);
      var r = c.getBoundingClientRect(), b = coverRect(vidVeil.box, vidVeil.video);
      if (Math.abs(r.width - b.width) > 4 || Math.abs(r.height - b.height) > 4 || Math.abs(r.left - b.left) > 4 || Math.abs(r.top - b.top) > 4)
        why.push("rect=" + Math.round(r.left) + "," + Math.round(r.top) + " " + Math.round(r.width) + "x" + Math.round(r.height) + " want " + Math.round(b.left) + "," + Math.round(b.top) + " " + Math.round(b.width) + "x" + Math.round(b.height));
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (r.width > 0 && cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
        var top = document.elementFromPoint(cx, cy);
        if (top && top !== c && !c.contains(top) && !(top.hasAttribute && (top.hasAttribute("data-prism-ui") || top.hasAttribute("data-prism-veil"))) && top !== document.documentElement && top !== document.body) why.push("over=" + top.tagName + "#" + (top.id || "") + "." + PV.classStr(top).slice(0, 50) + " z=" + getComputedStyle(top).zIndex);
      }
      var vv = vidVeil.video; if (vv) why.push("|v paused=" + vv.paused + " rs=" + vv.readyState + " dur=" + Math.round(vv.duration) + " t=" + Math.round(vv.currentTime));
    } catch (e) { why.push("err " + e); }
    if (why.length > 1 || (why.length === 1 && why[0].charAt(0) !== "|")) { wdLastAt = now; trace("watchdog " + why.join(" ")); }
  }
  var tickTraceAt = 0;
  function videoTick() {
    // HOLD the ad-veil mute, don't set it once: YouTube re-asserts its own
    // volume after player init (audible ad entering a watch page mid-ad) and
    // on the stream swap between pod ads (next ad audible under the veil) -
    // both reported 2026-08-31. While an ad/AI veil is up, muted IS the
    // configured state; re-assert whenever the player flips it back.
    if (vidVeil && (vidVeil.mode === "ad" || vidVeil.mode === "ai") && vidVeil.video && !vidVeil.video.muted) {
      if (!tabMuted) { try { vidVeil.video.muted = true; if (!vidVeil.__remuted) { vidVeil.__remuted = true; trace("re-mute: player unmuted under the veil"); } } catch (e) {} }
    }
    if (!vidVeil) return;
    positionCover(false);
    updateCard();
    // Heartbeat: proves the per-frame loop runs where the veil is (an embed
    // frame's HUD froze at its first value, Firefox 2026-08-29) and what the
    // HUD is being told.
    if (Date.now() - tickTraceAt > 5000) { tickTraceAt = Date.now(); try { var vv = vidVeil.video; trace("tick mode=" + vidVeil.mode + " hud=" + (vidVeil.cover.__time ? vidVeil.cover.__time.textContent : "-") + " t=" + (vv ? vv.currentTime.toFixed(1) : "?") + (vv && vv.paused ? " paused" : "") + " top=" + (window === window.top)); } catch (eT) {} }
    maybeCrossfadeArt();
    watchdog();
  }

  PV.SSAI_AD_SOURCES = SSAI_AD_SOURCES;
  PV.hasAdBadge = hasAdBadge;
  PV.parseClock = parseClock;
  PV.adInfoLine = adInfoLine;
  PV.videoAdBreak = videoAdBreak;
  PV.__rowContainer = rowContainer; PV.__adSourceNow = ssaiActiveSource;   // tests: player families
  PV.__buildCover = buildCover;   // tests: the cover must construct (0.7.47 shipped one that threw)
  PV.__placeCoverFor = function (veil) { var keep = vidVeil; vidVeil = veil; try { return positionCover(false); } finally { vidVeil = keep; } };   // tests: where the cover is put
  PV.__paintCardFor = function (veil) { var keep = vidVeil; vidVeil = veil; try { updateCard(); } finally { vidVeil = keep; } };   // tests: the card for a veil state

  // Event-driven detection (2026-08-29, YouTube: a ~300ms flash of the ad's
  // first frames BEFORE the veil - the poll is 350ms and nothing woke it).
  // The registry container's class flip (ad-showing, fave-ad...) and the
  // <video>'s source swap (durationchange / loadstart / emptied) each trigger
  // an immediate evaluation. Observed containers are re-attached as the SPA
  // swaps players.
  var evT = 0, lastTrigger = "", lastTriggerAt = 0;
  function evalNow(why) {
    lastTrigger = why || ""; lastTriggerAt = Date.now(); if (evT) return; evT = requestAnimationFrame(function () { evT = 0; try { if (!PV.suppressed || !PV.suppressed()) videoAdBreak(); } catch (e) {} }); }
  var contObs = new MutationObserver(function () { evalNow("class"); }), observed = null;
  function attachContainer() {
    var cont = null;
    for (var i = 0; i < SSAI_AD_SOURCES.length && !cont; i++) { var s = SSAI_AD_SOURCES[i]; if (!s.generic && srcHere(s)) cont = s.find ? rowContainer(s) : document.querySelector(s.container); }   // listed rows only: the generic row derives from THIS
    if (cont === observed) return;
    try { contObs.disconnect(); } catch (e) {}
    observed = cont;
    if (cont) { try { contObs.observe(cont, { attributes: true, attributeFilter: ["class"] }); } catch (e) {} }
  }
  ["durationchange", "loadedmetadata", "loadstart", "emptied", "playing"].forEach(function (t) {
    addEventListener(t, function (e) { if (e.target && e.target.tagName === "VIDEO") { if (t === "durationchange" || t === "loadedmetadata") noteClipSwap(e.target); evalNow(t); } }, true);
  });
  setInterval(attachContainer, 1000);
  attachContainer();
  PV.videoTick = videoTick;
  PV.uncoverVideo = function () {
    pauseAfterPref = false;
    ambient(false);   // a cover lifted by hand ends the break sound too (2026-11-18); a cover brought back starts it again
    if (!vidVeil) return;
    trace("removed(dismiss) mode=" + vidVeil.mode);
    var d = vidVeil; vidVeil = null;
    if (PV.reclaimVideoEnd && d.reclaimAt) { try { PV.reclaimVideoEnd(d.reclaimAt); } catch (e) {} }
    showVideos();
    try { d.video.muted = d.wasMuted; } catch (e) {}
    document.querySelectorAll("video,audio").forEach(function (o) { if (o.__prismWas !== undefined) { try { o.muted = o.__prismWas; } catch (e) {} delete o.__prismWas; } });
    tabMuteEnd();
    try { d.cover.remove(); } catch (e) {}
  };
  PV.vidVeil = function () { return vidVeil; };
})();
