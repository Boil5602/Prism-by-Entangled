import { describe, it, expect, vi, afterEach } from "vitest";
import { loadVeil } from "./harness.mjs";

// The intermission cover must construct in both HUD modes and with both
// "instant" flavours. 0.7.47 shipped a buildCover that threw on a removed
// checkbox, and no video veil mounted at all until a report came in.
describe("video veil cover", () => {
  it("builds (ad, instant) with the card, chip and After-the-break control", () => {
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";   // main.js (art) is not part of the harness
    const cover = PV.__buildCover(true);
    expect(cover).toBeTruthy();
    expect(cover.__card).toBeTruthy();
    expect(cover.__chip).toBeTruthy();
    expect(cover.__afterCtl && cover.__afterCtl.__play && cover.__afterCtl.__pause).toBeTruthy();
    expect(cover.__popPause && cover.__popPause.__play).toBeTruthy();
    expect(cover.style.opacity).toBe("1");
    cover.remove();
  });
  it("takes a cover of a phone's player for a small one, which gets the short card, and a large one not (B-620)", () => {
    const PV = loadVeil({ host: "news.example", width: 440, height: 796 }); PV.pickArt = () => "";
    const box = (w, h) => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }) });
    expect(PV.__miniCover(box(400, 225))).toBe(true);
    expect(PV.__miniCover(box(440, 248))).toBe(true);
    expect(PV.__miniCover(box(960, 540))).toBe(false);
    expect(PV.__miniCover(box(0, 0))).toBe(false);
  });
  it("builds (pause, fading)", () => {
    const PV = loadVeil(); PV.pickArt = () => "";
    const cover = PV.__buildCover(false);
    expect(cover.__resume).toBeTruthy();
    cover.remove();
  });
});

// B-643, 2026-11-29, three reports from YouTube's phone site in Safari on an iPhone: a press landed on Skip and no click came.
describe("a press on Skip through the opening", () => {
  afterEach(() => { vi.useRealTimers(); });
  const setup = () => {
    const PV = loadVeil({ host: "m.youtube.com", width: 440, height: 796 }); PV.pickArt = () => "";
    const doc = PV.__doc || globalThis.document, win = doc.defaultView;
    const btn = doc.createElement("button"); btn.className = "ytp-ad-skip-button-modern"; doc.body.appendChild(btn);
    const cover = doc.createElement("div"); cover.__hole = { left: 300, top: 200, width: 69, height: 34 }; cover.__holeEl = btn;
    PV.__vidVeilForTest({ mode: "ad", cover });
    let clicks = 0; btn.addEventListener("click", () => { clicks++; });
    const touch = (type, n) => { const e = new win.Event(type, { bubbles: true }); e.touches = n ? [{ clientX: 330, clientY: 215 }] : []; btn.dispatchEvent(e); };
    return { PV, btn, touch, clicks: () => clicks };
  };
  it("is carried through as one click when Safari sends none", () => {
    vi.useFakeTimers();
    const t = setup();
    t.touch("touchstart", 1); t.touch("touchend", 0);
    expect(t.clicks()).toBe(0);
    vi.advanceTimersByTime(500);
    expect(t.clicks()).toBe(1);
    expect(t.PV.tapDiag().some((l) => /carried through/.test(l))).toBe(true);
    t.PV.__vidVeilForTest(null);
  });
  it("is left alone when the click comes, and when the ad has gone", () => {
    vi.useFakeTimers();
    const t = setup();
    t.touch("touchstart", 1); t.touch("touchend", 0); t.btn.click();
    vi.advanceTimersByTime(500);
    expect(t.clicks()).toBe(1);
    t.touch("touchstart", 1); t.touch("touchend", 0); t.PV.__vidVeilForTest(null);
    vi.advanceTimersByTime(500);
    expect(t.clicks()).toBe(1);
  });
  // B-652 (2026-11-30): the button grows under the finger; the cut is not redrawn between the touch and its click
  it("does not redraw the opening during a press on the button; the opening follows the button after the click or 900 ms", () => {
    vi.useFakeTimers();
    const t = setup(), cover = document.createElement("div"); t.btn.textContent = "Skip";
    let box = { left: 300, top: 200, width: 67, height: 32 };
    t.btn.getBoundingClientRect = () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height });
    const vr = { left: 0, top: 0, width: 440, height: 248 };
    t.PV.__vidVeilForTest({ mode: "ad", cover });
    t.PV.__applySkipHole(cover, vr, t.btn);
    const first = cover.style.clipPath; expect(first).not.toBe("");
    t.touch("touchstart", 1);
    box = { left: 297, top: 197, width: 73, height: 38 };            // the button grows as it is pressed
    t.PV.__applySkipHole(cover, vr, t.btn);
    expect(cover.style.clipPath).toBe(first);
    t.touch("touchend", 0); t.btn.click();                            // the click came: the cut follows the button again
    t.PV.__applySkipHole(cover, vr, t.btn);
    expect(cover.style.clipPath).not.toBe(first);
    const second = cover.style.clipPath;
    t.touch("touchstart", 1); box = { left: 300, top: 200, width: 67, height: 32 };
    t.PV.__applySkipHole(cover, vr, t.btn);
    expect(cover.style.clipPath).toBe(second);
    vi.advanceTimersByTime(1000);                                     // no click came: after 900 ms it follows all the same
    t.PV.__applySkipHole(cover, vr, t.btn);
    expect(cover.style.clipPath).not.toBe(second);
    t.PV.__vidVeilForTest(null);
  });
});

// The generic player row derives its container FROM the main video: nothing
// on the mainVideo -> rowContainer -> controlRoot path may call back into it
// (0.7.89 recursed at runtime on aether.ist: "Maximum call stack size exceeded").
describe("generic player row", () => {
  it("evaluates a page-sized unlisted player without recursing", () => {
    const PV = loadVeil({ host: "aether.ist" }); PV.pickArt = () => "";
    document.body.innerHTML = `<div class="h-screen"><video style="width:1881px;height:859px"></video></div>`;
    const v = document.querySelector("video");
    v.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1881, height: 859, right: 1881, bottom: 859 });
    expect(() => { PV.mainVideo(); PV.videoAdBreak(); PV.adInfoLine(); }).not.toThrow();
    expect(PV.mainVideo()).toBe(v);
    expect(PV.SSAI_AD_SOURCES[PV.SSAI_AD_SOURCES.length - 1].generic).toBe(true);
  });
});

// Player families (0.7.139): a framework's fingerprint on the page turns its
// row on for any host; the row's container is the player holding the main
// video; the family's own ad marker raises the break; the generic row stays
// out of a family-owned player; and the family name reaches reports.
describe("player families", () => {
  it("Video.js: vjs-ad-playing on the player root is the ad signal", () => {
    const PV = loadVeil({ host: "some-news-site.example" }); PV.pickArt = () => "";
    document.body.innerHTML = `<div class="video-js vjs-paused" style="width:900px;height:500px"><video style="width:900px;height:500px"></video></div>`;
    const root = document.querySelector(".video-js"), v = document.querySelector("video");
    for (const el of [root, v]) el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 900, height: 500, right: 900, bottom: 500 });
    expect(PV.playerFamily()).toBe("Video.js");
    const row = PV.SSAI_AD_SOURCES.find((r) => r.family === "Video.js");
    expect(row && PV.__rowContainer(row)).toBe(root);
    expect(PV.__rowContainer(PV.SSAI_AD_SOURCES[PV.SSAI_AD_SOURCES.length - 1])).toBe(null);   // generic row backs off
    expect(PV.__adSourceNow()).toBe(null);
    root.classList.add("vjs-ad-playing");
    expect(PV.__adSourceNow()).toBe(row);
  });
  it("THEOplayer precedes Video.js (it is Video.js-skinned) and reads theo-ad-playing", () => {
    const PV = loadVeil({ host: "broadcaster.example" }); PV.pickArt = () => "";
    document.body.innerHTML = `<div class="theoplayer-container video-js theoplayer-skin theo-ad-playing"><video></video></div>`;
    const root = document.querySelector(".theoplayer-container"), v = document.querySelector("video");
    for (const el of [root, v]) el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 900, height: 500, right: 900, bottom: 500 });
    expect(PV.playerFamily()).toBe("THEOplayer");
    expect(PV.__adSourceNow() && PV.__adSourceNow().family).toBe("THEOplayer");
  });
  it("MSN: the Video.js player three shadow roots down is found, and ad-shown on its wrapper is the ad (B-676)", () => {
    const PV = loadVeil({ host: "www.msn.com" }); PV.pickArt = () => ""; PV.noMemo = true;
    document.body.innerHTML = `<cp-article></cp-article>`;
    const box = () => ({ left: 0, top: 200, width: 688, height: 387, right: 688, bottom: 587 });
    const a = document.querySelector("cp-article").attachShadow({ mode: "open" });
    a.innerHTML = `<div class="article-video-slot"><video-card></video-card></div>`;
    const b = a.querySelector("video-card").attachShadow({ mode: "open" });
    b.innerHTML = `<div class="video-wrapper"><content-video-player></content-video-player></div>`;
    const c = b.querySelector("content-video-player").attachShadow({ mode: "open" });
    c.innerHTML = `<div class="content-video-container"><div id="vjs_video_3" class="video-js vjs-msn"><video></video><div id="ad_iframe_container"><iframe id="ad_iframe"></iframe></div></div></div>`;
    const root = c.querySelector(".video-js"), v = c.querySelector("video"), wrap = c.querySelector(".content-video-container");
    for (const el of [root, v, wrap]) el.getBoundingClientRect = box;
    expect(PV.playerFamily()).toBe(null);   // the page-wide look does not reach it
    const row = PV.SSAI_AD_SOURCES.find((r) => r.source === "MSN video player");
    expect(PV.__rowContainer(row)).toBe(root);
    expect(PV.mainVideo()).toBe(v);
    expect(PV.__adSourceNow()).toBe(null);   // the show plays: no cover
    wrap.classList.add("ad-shown");
    expect(PV.__adSourceNow()).toBe(row);
    expect(PV.__veilBox(row, v)).toBe(root);
    wrap.classList.remove("ad-shown");
    expect(PV.__adSourceNow()).toBe(null);
    // the ad's first seconds: the ad frame's box takes the player's size before ad-shown is set
    const adBox = c.querySelector("#ad_iframe_container");
    adBox.getBoundingClientRect = box;
    expect(PV.__adSourceNow()).toBe(row);
    adBox.getBoundingClientRect = () => ({ left: 0, top: 200, width: 0, height: 0, right: 0, bottom: 200 });
    expect(PV.__adSourceNow()).toBe(null);
  });
  it("no fingerprint: no family, generic row owns the player", () => {
    const PV = loadVeil({ host: "aether.ist" }); PV.pickArt = () => "";
    document.body.innerHTML = `<div><video style="width:1881px;height:859px"></video></div>`;
    document.querySelector("video").getBoundingClientRect = () => ({ left: 0, top: 0, width: 1881, height: 859, right: 1881, bottom: 859 });
    expect(PV.playerFamily()).toBe(null);
    expect(PV.__rowContainer(PV.SSAI_AD_SOURCES[PV.SSAI_AD_SOURCES.length - 1])).toBeTruthy();
  });
});

// The watch page's AI check must read THIS video's "How this was made"
// section: YouTube keeps the previous watch page's DOM through a navigation,
// and a document-wide query veiled an unlabelled video on arrival and cached
// it as AI for its tile (2026-09-12). YouTube's per-video verdict wins.
describe("watch page AI label is scoped to the current video", () => {
  function setup(url) {
    const PV = loadVeil({ host: "www.youtube.com" });
    try { window.happyDOM.setURL(url); } catch (e) {}
    PV.uiPrefs = { aiVeil: true };
    return PV;
  }
  const SECTION = `<how-this-was-made-section-view-model><span>Made with AI</span><span>Sounds or visuals were altered or fully generated</span></how-this-was-made-section-view-model>`;
  it("a stale section under the previous video's id is not this video's label", () => {
    const PV = setup("https://www.youtube.com/watch?v=5ll4kLpquOU");
    document.body.innerHTML = `<ytd-watch-flexy video-id="OLDVIDEO111">${SECTION}</ytd-watch-flexy>`;
    expect(PV.__aiLabeled()).toBe(null);
  });
  it("the current video's own section labels it", () => {
    const PV = setup("https://www.youtube.com/watch?v=5ll4kLpquOU");
    document.body.innerHTML = `<ytd-watch-flexy video-id="5ll4kLpquOU">${SECTION}</ytd-watch-flexy>`;
    const looked = []; PV.aiLookup = (id) => looked.push(id);
    expect(PV.__aiLabeled()).toEqual({ label: "Made with AI", source: "YouTube" });
    expect(looked).toEqual(["5ll4kLpquOU"]);
  });
  it("YouTube's per-video verdict overrides the DOM both ways", () => {
    const PV = setup("https://www.youtube.com/watch?v=5ll4kLpquOU");
    document.body.innerHTML = `<ytd-watch-flexy video-id="5ll4kLpquOU">${SECTION}</ytd-watch-flexy>`;
    PV.aiVerdict = () => 0;
    expect(PV.__aiLabeled()).toBe(null);
    document.body.innerHTML = `<ytd-watch-flexy video-id="5ll4kLpquOU"><div id="description"></div></ytd-watch-flexy>`;
    PV.aiVerdict = () => 1;
    expect(PV.__aiLabeled()).toEqual({ label: "Made with AI", source: "YouTube" });
  });
});

// B-408 (2026-10-26): a channel page's header plays a video with no watch URL and no "How this was made" section; its id comes from the
// header renderer's title link, and YouTube's per-video verdict (looked up as a tile's is) decides.
describe("a channel header's video is judged by its own video id", () => {
  const HEADER = `<ytd-channel-video-player-renderer><div id="player"><video></video></div><h3><a href="/watch?v=HeAdErViD01">Trailer</a></h3></ytd-channel-video-player-renderer>`;
  function setup() {
    const PV = loadVeil({ host: "www.youtube.com" });
    try { window.happyDOM.setURL("https://www.youtube.com/@somechannel"); } catch (e) {}
    PV.uiPrefs = { aiVeil: true };
    document.body.innerHTML = HEADER;
    return PV;
  }
  it("an unjudged header video is looked up and left alone until the verdict is in", () => {
    const PV = setup(); const looked = [];
    PV.aiVerdict = () => undefined; PV.aiLookup = (id) => looked.push(id);
    expect(PV.__aiLabeled(document.querySelector("video"))).toBe(null);
    expect(looked).toEqual(["HeAdErViD01"]);
  });
  it("a header video YouTube labels is covered; one it does not label is not", () => {
    const PV = setup();
    PV.aiVerdict = (id) => (id === "HeAdErViD01" ? 1 : undefined);
    expect(PV.__aiLabeled(document.querySelector("video"))).toEqual({ label: "Made with AI", source: "YouTube" });
    PV.aiVerdict = () => 0;
    expect(PV.__aiLabeled(document.querySelector("video"))).toBe(null);
  });
  it("a video outside the header on the same page is not judged by the header's id", () => {
    const PV = setup();
    document.body.insertAdjacentHTML("beforeend", `<div id="other"><video></video></div>`);
    PV.aiVerdict = () => 1;
    expect(PV.__aiLabeled(document.querySelector("#other video"))).toBe(null);
  });
});

// Full card = centred card + the glyph alone top-left as an inert mark;
// corner chip = chip with label/clock that opens the popover, card hidden
// (
// 2026-09-12).
describe("video veil HUD layouts", () => {
  it("full card keeps the centred card and shows only the corner glyph; the glyph takes the pointer for the peep, its click opens no popover", () => {
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    PV.uiPrefs = { hud: "interactive" };
    const cover = PV.__buildCover(true);
    expect(cover.__card.style.display).toBe("block");
    expect(cover.__chip.style.display).toBe("flex");
    expect(cover.__chip.style.pointerEvents).toBe("auto");   // the peep (2026-11-07) opens from the glyph in both HUD modes
    cover.__chip.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(cover.__pop.style.display).toBe("none");
    expect(cover.__peep.style.display).toBe("none");   // the peep opens on rest, not on a click, and only with a veil up
    expect(cover.__chipLbl.style.display).toBe("none");
    expect(cover.__chipMoon.textContent).toBe("◐");
    // the card's own glyph + "Intermission" row is gone from the middle (2026-09-12)
    expect(cover.__moon.style.display).toBe("none");
    expect(cover.__title.style.display).toBe("none");
    expect(cover.__sub.textContent).toBe("Your show returns after the break");
    cover.remove();
  });
  it("corner chip hides the card and makes the chip live with its label", () => {
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    PV.uiPrefs = { hud: "minimal" };
    const cover = PV.__buildCover(true);
    expect(cover.__card.style.display).toBe("none");
    expect(cover.__chip.style.display).toBe("flex");
    expect(cover.__chip.style.pointerEvents).toBe("auto");
    expect(cover.__chipLbl.style.display).toBe("");
    cover.remove();
  });
});

// "After the break" is a per-break choice: Pause chosen for one break must not
// carry into the next (it used to persist per site - Paramount+ paused every
// break after one press, 2026-09-12).
describe("after-the-break choice does not persist", () => {
  it("resets to Play when the veil comes down", () => {
    const PV = loadVeil({ host: "www.paramountplus.com" }); PV.pickArt = () => "";
    expect(PV.pauseAfterPref()).toBe(false);
    PV.__savePauseAfter(true);
    expect(PV.pauseAfterPref()).toBe(true);
    PV.uncoverVideo();
    expect(PV.pauseAfterPref()).toBe(false);
  });
});

// The glowing ring around a hole (2026-10-25): on the cover, just outside the hole, never taking a click, and gone
// with the hole.
describe("hole ring", () => {
  it("rings each hole a little outside its edge, follows it, and clears", () => {
    const PV = loadVeil({ host: "www.youtube.com" });
    const cover = document.createElement("div"); document.body.appendChild(cover);
    PV.ringHoles(cover, [{ x: 100, y: 50, w: 120, h: 40, r: 20 }, { x: 10, y: 10, w: 20, h: 20, r: 0 }]);
    const rings = cover.querySelectorAll("[data-prism-veil]");
    expect(rings.length).toBe(2);
    expect(rings[0].style.left).toBe("97px"); expect(rings[0].style.top).toBe("47px");
    expect(rings[0].style.width).toBe("126px"); expect(rings[0].style.height).toBe("46px");
    expect(rings[0].style.borderRadius).toBe("23px"); expect(rings[1].style.borderRadius).toBe("4px");
    expect(rings[0].style.pointerEvents).toBe("none");
    PV.ringHoles(cover, [{ x: 200, y: 50, w: 120, h: 40, r: 20 }]);
    expect(cover.querySelectorAll("[data-prism-veil]").length).toBe(1);
    expect(cover.querySelector("[data-prism-veil]")).toBe(rings[0]);
    expect(rings[0].style.left).toBe("197px");
    PV.ringHoles(cover, []);
    expect(cover.querySelectorAll("[data-prism-veil]").length).toBe(0);
  });
});

// The 0.8.0 walk, YT-5 (2026-10-26): with the corner chip, the
// popover's button was built as "Resume" and never relabelled for an AI
// veil. Card and popover say the same thing in every mode.
describe("AI veil: the corner chip's popover says Watch anyway", () => {
  function veilFor(mode, cover) {
    const v = document.createElement("video"); document.body.appendChild(v);
    return { cover, video: v, box: v, mode, ai: { label: "Made with AI", source: "YouTube" }, pauseAfter: false, pauseAt: 0, reclaimAt: 0 };
  }
  it("AI mode labels both buttons Watch anyway", () => {
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    PV.uiPrefs = { hud: "minimal", aiVeil: true };
    const cover = PV.__buildCover(true);
    PV.__paintCardFor(veilFor("ai", cover));
    expect(cover.__resume.textContent).toBe("▶ Watch anyway");
    expect(cover.__popResume.textContent).toBe("▶ Watch anyway");
    expect(cover.__popResume.style.display).toBe("inline-block");
    cover.remove();
  });
  it("a paused show says Resume on both", () => {
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    PV.uiPrefs = { hud: "minimal" };
    const cover = PV.__buildCover(false);
    PV.__paintCardFor(veilFor("ai", cover));
    PV.__paintCardFor(veilFor("pause", cover));
    expect(cover.__resume.textContent).toBe("▶ Resume");
    expect(cover.__popResume.textContent).toBe("▶ Resume");
    cover.remove();
  });
});

// A short content clip is not an ad clip when YouTube's own clock says it is
// the content (report 2026-10-27: a trailer under 3 minutes, reached from the
// feed so the page's meta was stale, was veiled the moment its preroll ended).
describe("YouTube isAdClip", () => {
  function setup(label) {
    const PV = loadVeil({ host: "www.youtube.com" });
    try { window.happyDOM.setURL("https://www.youtube.com/watch?v=BeOSI5bGjIo"); } catch (e) {}
    document.head.innerHTML = `<meta itemprop="identifier" content="OLDVIDEO111"><meta itemprop="duration" content="PT8M10S">`;   // the previous video's
    document.body.innerHTML = `<div id="movie_player"><video></video><div class="ytp-time-display"><span class="ytp-time-current">0:03</span><span class="ytp-time-duration">${label}</span></div></div>`;
    const row = PV.SSAI_AD_SOURCES.find((r) => r.source === "YouTube player");
    return { row, v: document.querySelector("video") };
  }
  function withDuration(v, d) { Object.defineProperty(v, "duration", { value: d, configurable: true }); return v; }
  it("a 2:30 clip under a 2:30 clock is the content", () => {
    const { row, v } = setup("2:30");
    expect(row.isAdClip(withDuration(v, 150.2))).toBe(false);
  });
  it("a 0:15 clip under a 2:30 clock is an ad", () => {
    const { row, v } = setup("2:30");
    expect(row.isAdClip(withDuration(v, 15))).toBe(true);
  });
  it("an hour-long clock parses too", () => {
    const { row, v } = setup("1:02:30");
    expect(row.isAdClip(withDuration(v, 3750))).toBe(false);
  });
  it("no clock: an ad-length clip still counts (unchanged)", () => {
    const { row, v } = setup("");
    expect(row.isAdClip(withDuration(v, 150))).toBe(true);
  });
  // the phone site after a tap on a video in a list: the page's data is the last video's, and the player has no clock
  function phone(list) {
    const PV = loadVeil({ host: "m.youtube.com" });
    try { window.happyDOM.setURL("https://m.youtube.com/watch?v=NEWVIDEO111"); } catch (e) {}
    document.head.innerHTML = `<meta itemprop="identifier" content="OLDVIDEO111"><meta itemprop="duration" content="PT8M10S">`;
    document.body.innerHTML = `<div id="movie_player"><video></video></div>` + (list || "");
    return { PV, row: PV.SSAI_AD_SOURCES.find((r) => r.source === "YouTube player"), v: document.querySelector("video") };
  }
  it("the phone site, nothing says the length: a short clip is not an ad clip by its length (2026-11-23)", () => {
    const { row, v } = phone();
    expect(row.isAdClip(withDuration(v, 25))).toBe(false);
    expect(row.isContent(withDuration(v, 25))).toBe(false);
  });
  it("the length on the link that was pressed tells a short video from an ad clip (2026-11-23)", () => {
    const { PV, row, v } = phone(`<a id="t" href="/watch?v=NEWVIDEO111"><img><div class="ytBadgeShapeText">0:25</div></a><a id="n" href="/watch?v=NEWVIDEO111&pp=x"><span>A title</span></a><a href="/watch?v=OTHERVID111"><div>21:13</div></a>`);
    PV.ytNoteLink({ target: document.querySelector("#n span") });
    expect(row.isAdClip(withDuration(v, 25.3))).toBe(false);
    expect(row.isContent(withDuration(v, 25.3))).toBe(true);
    expect(row.isAdClip(withDuration(v, 15))).toBe(true);
    expect(row.isContent(withDuration(v, 15))).toBe(false);
  });
  it("the opening for Skip is the button's, not its word's (2026-11-23, measured on the phone site)", () => {
    const PV = loadVeil({ host: "m.youtube.com" });
    document.body.innerHTML = `<div id="movie_player"><button id="b" class="ytp-ad-skip-button-modern ytp-button"><div id="w" class="ytp-ad-text ytp-ad-skip-button-text-centered">Skip</div></button></div>`;
    const box = (el, x, y, w, h) => { el.getBoundingClientRect = () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y }); };
    box(document.getElementById("b"), 357, 245, 67, 32); box(document.getElementById("w"), 369, 252, 27, 17);
    const was = PV.elVisible; PV.elVisible = () => true;
    try { expect(PV.findSkip().id).toBe("b"); } finally { PV.elVisible = was; }
  });
  it("a Short is never an ad clip by its length (report 2026-11-23, the phone site)", () => {
    const { row, v } = setup("");
    try { window.happyDOM.setURL("https://m.youtube.com/shorts/laqT6xu5Zrk?ra=m"); } catch (e) {}
    document.head.innerHTML = "";
    expect(row.isAdClip(withDuration(v, 22))).toBe(false);
  });
});

// The player left the view with its ad veil up (report 2026-10-29, YouTube, 0.7.192): the
// watch page hides, its <video> collapses to 0x0 with the marker off, and the
// end-grace plus the pod-gap hold kept the cover over the home feed for 14 s.
describe("ad veil with the player gone", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("drops within a second once the main video is collapsed with no ad marker; the marker on keeps it", () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    window.chrome.runtime.sendMessage = () => {};
    document.body.innerHTML = `<div id="movie_player" class="ad-showing" data-rect="0,0,1200,675"><div class="video-ads ytp-ad-module"><div class="ytp-ad-text">Ad</div></div><video data-rect="0,0,1200,675"></video></div>`;
    const player = document.getElementById("movie_player"), v = document.querySelector("video");
    expect(PV.videoAdBreak()).toBe(true);
    expect(PV.vidVeil() && PV.vidVeil().mode).toBe("ad");
    // a re-layout as the ad clip loads: the player collapses for a beat (its marker unreadable meanwhile) and comes back: the veil stays
    vi.advanceTimersByTime(2000);
    for (const el of [player, v]) el.setAttribute("data-rect", "0,0,0,0");
    expect(PV.videoAdBreak()).toBe(true);
    vi.advanceTimersByTime(300);
    for (const el of [player, v]) el.setAttribute("data-rect", "0,0,1200,675");
    expect(PV.videoAdBreak()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(PV.videoAdBreak()).toBe(true);
    // the person leaves for the home page: the watch page hides, the marker goes, the home feed is under the cover now
    player.classList.remove("ad-showing");
    document.querySelector(".ytp-ad-module").innerHTML = "";
    for (const el of [player, v]) el.setAttribute("data-rect", "0,0,0,0");
    PV.videoAdBreak();
    vi.advanceTimersByTime(300);
    expect(PV.videoAdBreak()).toBe(true);     // a beat: not yet
    vi.advanceTimersByTime(600);
    expect(PV.videoAdBreak()).toBe(false);    // 900 ms collapsed with no marker: down, not 14 s later
    expect(PV.vidVeil()).toBe(null);
  });
});

// YouTube TV is covered only at the live edge (2026-11-06): the video's clock against the real clock, the smallest gap is live.
describe("YouTube TV: behind the live edge is not covered", () => {
  function setup() {
    const PV = loadVeil({ host: "tv.youtube.com" });
    let now = 1000000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const v = document.createElement("video");
    let ct = 46800;
    Object.defineProperty(v, "currentTime", { get: () => ct, configurable: true });
    Object.defineProperty(v, "readyState", { get: () => 4, configurable: true });
    Object.defineProperty(v, "duration", { get: () => 50390, configurable: true });
    return { PV, v, tick: (s, play = true) => { now += s * 1000; if (play) ct += s; }, seek: (d) => { ct += d; } };
  }
  afterEach(() => vi.restoreAllMocks());
  it("playing live stays live; scanning back 79 s is behind; forward to live is live again", () => {
    const { PV, v, tick, seek } = setup();
    expect(PV.ytvBehindLive(v)).toBe(false);
    tick(30); expect(PV.ytvBehindLive(v)).toBe(false);
    seek(-79); tick(1); expect(PV.ytvBehindLive(v)).toBe(true);
    seek(79); tick(1); expect(PV.ytvBehindLive(v)).toBe(false);
  });
  it("a long pause leaves the viewer behind live", () => {
    const { PV, v, tick } = setup();
    PV.ytvBehindLive(v);
    tick(60, false); expect(PV.ytvBehindLive(v)).toBe(true);
  });
  it("a recording (shorter than six hours) is never live", () => {
    const { PV, v } = setup();
    Object.defineProperty(v, "duration", { get: () => 1800, configurable: true });
    expect(PV.ytvBehindLive(v)).toBe(true);
  });
  it("off YouTube TV the rule does nothing", () => {
    const PV = loadVeil({ host: "www.youtube.com" });
    const v = document.createElement("video");
    Object.defineProperty(v, "duration", { get: () => 1800, configurable: true });
    expect(PV.ytvBehindLive(v)).toBe(false);
  });
});

// YouTube TV's own ad slot shows a "Sponsored" tray outside the player (2026-11-06; PRISM's adapter reads it too): shown, it is an ad slot.
describe("YouTube TV: the Sponsored tray is an ad mark", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("a shown tray saying Sponsored puts the video veil up; hidden, it does not", () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const PV = loadVeil({ host: "tv.youtube.com" }); PV.pickArt = () => "";
    window.chrome.runtime.sendMessage = () => {};
    document.body.innerHTML = `<ytu-ads-title-tray hidden data-rect="0,0,180,134"><span>Sponsored</span></ytu-ads-title-tray>` +
      `<div id="movie_player" class="html5-video-player" data-rect="150,0,2251,1266"><div class="video-ads ytp-ad-module"></div><video data-rect="150,0,2251,1266"></video></div>`;
    expect(PV.videoAdBreak()).toBe(false);
    document.querySelector("ytu-ads-title-tray").removeAttribute("hidden");
    expect(PV.videoAdBreak()).toBe(true);
    expect(PV.vidVeil() && PV.vidVeil().mode).toBe("ad");
  });
  it("off YouTube TV the tray means nothing", () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    window.chrome.runtime.sendMessage = () => {};
    document.body.innerHTML = `<ytu-ads-title-tray data-rect="0,0,180,134"><span>Sponsored</span></ytu-ads-title-tray>` +
      `<div id="movie_player" class="html5-video-player" data-rect="0,0,1200,675"><div class="video-ads ytp-ad-module"></div><video data-rect="0,0,1200,675"></video></div>`;
    expect(PV.videoAdBreak()).toBe(false);
  });
});

// A spotted break (2026-11-06): the break watch's word puts the same opaque veil up, its art still, with a card that names the source
// and a "Not a break" button; the service's own mark wins and makes it a marked veil.
describe("spotted video veil", () => {
  afterEach(() => { vi.useRealTimers(); });
  function setup() {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const PV = loadVeil({ host: "tv.youtube.com" }); PV.pickArt = () => "art/a.jpg"; PV.pickBundledArt = () => "chrome-extension://x/art/b.jpg";
    window.chrome.runtime.sendMessage = () => {};
    document.body.innerHTML = `<div id="movie_player" class="html5-video-player" data-rect="0,0,1600,900"><div class="video-ads ytp-ad-module"></div><video data-rect="0,0,1600,900"></video></div>`;
    let on = false, dismissed = 0;
    PV.spottedNow = () => on; PV.spottedDismiss = () => { dismissed++; on = false; };
    return { PV, v: document.querySelector("video"), set: (x) => { on = x; }, dismissed: () => dismissed };
  }
  it("goes up opaque and still, says who decided, and lifts on Not a break", () => {
    const { PV, v, set, dismissed } = setup();
    expect(PV.videoAdBreak()).toBe(false);
    set(true);
    expect(PV.videoAdBreak()).toBe(true);
    const vv = PV.vidVeil();
    expect(vv.source).toBe("spotted");
    expect(v.hasAttribute("data-prism-hidden")).toBe(true);
    expect(vv.cover.__art.style.opacity || "1").toBe("1");
    expect(vv.cover.__art.style.transform).toBe("none");
    expect(vv.cover.__sub.textContent).toBe("Looks like a commercial break");
    expect(vv.cover.__notBreak.style.display).toBe("inline-block");
    vv.cover.__notBreak.click();
    expect(dismissed()).toBe(1);
    expect(PV.vidVeil()).toBe(null);
  });
  it("the service's own mark takes the veil over as a marked one", () => {
    const { PV, v, set } = setup();
    set(true); PV.videoAdBreak();
    document.getElementById("movie_player").classList.add("ad-showing");
    PV.videoAdBreak();
    const vv = PV.vidVeil();
    expect(vv.source).toBe("marked");
    expect(v.hasAttribute("data-prism-hidden")).toBe(true);
    expect(vv.cover.__notBreak.style.display).toBe("none");
  });
});

// How an ad break looks (2026-11-06, the PRISM app's three looks): veil, mute only (the ad in view, its sound off, Unmute), show (nothing done).
describe("ad break looks", () => {
  afterEach(() => { vi.useRealTimers(); });
  function setup(look) {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const PV = loadVeil({ host: "www.youtube.com" }); PV.pickArt = () => "";
    window.chrome.runtime.sendMessage = () => {};
    PV.uiPrefs = Object.assign(PV.uiPrefs || {}, { breakLook: look });
    document.body.innerHTML = `<div id="movie_player" class="ad-showing" data-rect="0,0,1200,675"><div class="video-ads ytp-ad-module"><div class="ytp-ad-text">Ad</div></div><video data-rect="0,0,1200,675"></video></div>`;
    return { PV, v: document.querySelector("video") };
  }
  it("mute only: no picture over the ad, its video left showing, an Unmute that lifts it", () => {
    const { PV, v } = setup("mute");
    expect(PV.videoAdBreak()).toBe(true);
    const c = PV.vidVeil().cover;
    expect(c.__look).toBe("mute");
    expect(c.style.background).toBe("transparent");
    expect(c.__art.style.display).toBe("none");
    expect(c.__muteBox.style.display).toBe("flex");
    expect(v.hasAttribute("data-prism-hidden")).toBe(false);
    c.__muteBox.querySelector("button").click();
    expect(PV.vidVeil()).toBe(null);
  });
  it("show: the break goes by with nothing done", () => {
    const { PV } = setup("show");
    expect(PV.videoAdBreak()).toBe(false);
    expect(PV.vidVeil()).toBe(null);
  });
});

// 2026-11-22, Fox News on an iPhone: a cover over an ad video in the page went to the whole screen. The sizes a player had to
// have were a computer's; a phone's player of 256 by 144 is under them.
describe("the video cover's size on a phone", () => {
  const box = (w, h) => ({ getBoundingClientRect: () => ({ left: 10, top: 300, width: w, height: h, right: 10 + w, bottom: 300 + h }) });
  it("is the small player's own size on a narrow screen, and the whole screen only for a player with no size", () => {
    const PV = loadVeil({ host: "news.example", width: 440, height: 800 }); PV.pickArt = () => "";
    expect(PV.__coverRect(box(256, 144), null).width).toBe(256);
    expect(PV.__coverRect(box(0, 0), box(160, 90)).height).toBe(90);
    expect(PV.__coverRect(box(0, 0), box(0, 0))).toEqual({ left: 0, top: 0, width: innerWidth, height: innerHeight });
  });
  it("is unchanged on a computer's screen: a tiny box still gives the whole screen", () => {
    const PV = loadVeil({ host: "news.example", width: 1600, height: 900 }); PV.pickArt = () => "";
    expect(PV.__coverRect(box(160, 90), null).width).not.toBe(160);
    expect(PV.__coverRect(box(640, 360), null).width).toBe(640);
  });
});

// 2026-11-22, a report from Fox News on an iPhone: a video ad in the site's own player (Akamai's, in a frame of its own) stood bare.
describe("Akamai Media Player", () => {
  it("is not in an ad while its ad parts are kept hidden, and is when the ad container shows or the root takes an amp-ad- class", () => {
    const PV = loadVeil({ host: "static.foxnews.com", width: 408, height: 230 }); PV.pickArt = () => "";
    document.body.innerHTML = `<div id="player" class="amp-html5 amp-player amp-iphone amp-vod amp-playing amp-inactive"><video class="amp-media-element"></video>` +
      `<div class="amp-ads" style="display:none"><div class="amp-ad-container" style="display:none"></div></div></div>`;
    const root = document.querySelector(".amp-player"), v = document.querySelector("video"), ad = document.querySelector(".amp-ad-container");
    for (const el of [root, v, ad]) el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 408, height: 230, right: 408, bottom: 230 });
    expect(PV.playerFamily()).toBe("Akamai Media Player");
    expect(PV.__adSourceNow()).toBe(null);
    root.classList.add("amp-ad-mode");
    expect(PV.__adSourceNow() && PV.__adSourceNow().family).toBe("Akamai Media Player");
    root.classList.remove("amp-ad-mode");
    expect(PV.__adSourceNow()).toBe(null);
    ad.parentNode.style.display = ""; ad.style.display = "block";
    expect(PV.__adSourceNow() && PV.__adSourceNow().family).toBe("Akamai Media Player");
  });
  it("has its frame on Fox News named in the manifest, in the top-frame entries' exclusions and the frame entries' matches", () => {
    const m = JSON.parse(require("node:fs").readFileSync(require("node:path").join(require("node:path").dirname(require("node:url").fileURLToPath(import.meta.url)), "..", "manifest.json"), "utf8"));
    const F = "*://static.foxnews.com/static/orion/html/video/iframe/*";
    for (const c of m.content_scripts) if (c.matches.includes("<all_urls>")) expect(c.exclude_matches).toContain(F);
    expect(m.content_scripts.filter((c) => c.all_frames && c.matches.includes(F)).length).toBe(2);
    // B-709: Connatix's player and AMP's paid lists, each in a frame of its own; an AMP frame gets no script in the page's own world
    const C = "*://amp.cntxcdm.com/amp-embed/*", A = "*://*.ampproject.net/*/frame.html*";
    for (const c of m.content_scripts) if (c.matches.includes("<all_urls>")) { expect(c.exclude_matches).toContain(C); expect(c.exclude_matches).toContain(A); }
    expect(m.content_scripts.filter((c) => c.all_frames && c.matches.includes(C)).length).toBe(2);
    expect(m.content_scripts.filter((c) => c.matches.includes(A)).map((c) => c.world || "")).toEqual([""]);
  });
});

// 2026-11-27, the survey, salon.com on a computer: the site's floating video was tucked to a speck behind the PRISM button, an ad
// played in it, and the cover took the whole window for the length of the ad.
describe("the video cover of a player PRISM has put away", () => {
  it("is the speck, never the whole window; a tiny player PRISM did not put away is as before", () => {
    const PV = loadVeil({ host: "news.example", width: 1366, height: 860 }); PV.pickArt = () => "";
    document.body.innerHTML = `<div id="held" data-prism-held="clear"><video id="v1"></video></div><div><video id="v2"></video></div>`;
    const tiny = () => ({ left: 1304, top: 839, width: 6, height: 3, right: 1310, bottom: 842 });
    const v1 = document.getElementById("v1"), v2 = document.getElementById("v2");
    v1.getBoundingClientRect = tiny; v2.getBoundingClientRect = tiny;
    expect(PV.__coverRect(v1, v1).width).toBe(6);
    expect(PV.__coverRect(v2, v2).width).toBe(innerWidth);
  });
});

// B-613: the cover of a player that moves with the page is placed in the page, so the browser moves it with the scroll; the cover
// of a pinned player stays fixed to the window.
describe("the video cover scrolls with the page", () => {
  const mount = (style) => {
    document.body.innerHTML = `<div id="wrap" style="${style}"><div id="box"><video></video></div></div>`;
    const v = document.querySelector("video"), box = document.getElementById("box");
    const rect = { left: 0, top: 300, width: 440, height: 248, right: 440, bottom: 548 };
    v.getBoundingClientRect = () => rect; box.getBoundingClientRect = () => rect;
    return { v, box };
  };
  it("is cut at the foot of the page's top bar when the player is under it, and whole when it is not (B-621)", () => {
    const PV = loadVeil({ host: "www.usatoday.com", width: 440, height: 750 }); PV.pickArt = () => "";
    const { v, box } = mount("");
    const bar = document.createElement("header"); document.body.appendChild(bar);
    let foot = 348;
    bar.getBoundingClientRect = () => ({ left: 0, top: 0, width: 440, height: foot, right: 440, bottom: foot });
    PV.topBar = { top: foot, el: bar, from: 0 };
    const cover = PV.__buildCover(true);
    cover.getBoundingClientRect = () => ({ left: 0, top: 300, width: 440, height: 248 });
    PV.__placeCoverFor({ cover, video: v, box, mode: "pause" });
    expect(cover.style.clipPath).toBe("inset(48px 0 0 0)");
    foot = 81;
    PV.__placeCoverFor({ cover, video: v, box, mode: "pause" });
    expect(cover.style.clipPath).toBe("");
    cover.remove(); PV.topBar = null;
  });
  it("is placed in the page, at the player's place in the document", () => {
    const PV = loadVeil({ host: "www.reuters.com", width: 440, height: 750 }); PV.pickArt = () => "";
    const { v, box } = mount("");
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => 1200 });
    const cover = PV.__buildCover(true);
    cover.getBoundingClientRect = () => ({ left: parseFloat(cover.style.left), top: parseFloat(cover.style.top) - 1200, width: 440, height: 248 });
    PV.__placeCoverFor({ cover, video: v, box, mode: "pause" });
    expect(cover.style.position).toBe("absolute");
    expect(cover.style.top).toBe("1500px");
    expect(cover.style.left).toBe("0px");
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => 0 });
    cover.remove();
  });
  it("is fixed to the window once the page has scrolled and the player stands where it stood, held there by script (B-639, si.com)", () => {
    const PV = loadVeil({ host: "www.si.com", width: 440, height: 750 }); PV.pickArt = () => "";
    const { v, box } = mount("");
    let y = 1200;
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => y });
    const cover = PV.__buildCover(true), veil = { cover, video: v, box, mode: "pause" };
    cover.getBoundingClientRect = () => ({ left: parseFloat(cover.style.left), top: parseFloat(cover.style.top) - (cover.style.position === "absolute" ? y : 0), width: 440, height: 248 });
    PV.__placeCoverFor(veil);
    expect(cover.style.position).toBe("absolute");                    // no fixed box around it: taken to move with the page
    y = 1500; PV.__placeCoverFor(veil);                                // the page scrolled 300 px, the player did not move
    expect(cover.style.position).toBe("fixed");
    expect(cover.style.top).toBe("300px");
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => 0 });
    cover.remove();
  });
  // B-659, 2026-12-01, si.com on an iPhone: the docked player stood at the top of the stack and was drawn over the cover.
  it("goes to the top of the stack when the player is drawn over it, and stays as it was when the cover is what is drawn", () => {
    const PV = loadVeil({ host: "www.si.com", width: 440, height: 750 }); PV.pickArt = () => "";
    const { v, box } = mount("position:fixed;z-index:2147483647");
    const realHit = document.elementFromPoint;
    try {
      const c1 = PV.__buildCover(true);
      document.elementFromPoint = () => c1;                            // the cover is on top: nothing changes
      PV.__placeCoverFor({ cover: c1, video: v, box, mode: "pause" });
      expect(c1.style.zIndex).toBe("2147483000");
      c1.remove();
      const c2 = PV.__buildCover(true);
      document.elementFromPoint = () => (c2.style.zIndex === "2147483647" ? c2 : v);   // the player is over it until it is lifted
      PV.__placeCoverFor({ cover: c2, video: v, box, mode: "pause" });
      expect(c2.style.zIndex).toBe("2147483647");
      c2.remove();
      const c3 = PV.__buildCover(true);
      document.elementFromPoint = () => v;                             // lifted and still under: put back
      PV.__placeCoverFor({ cover: c3, video: v, box, mode: "pause" });
      expect(c3.style.zIndex).toBe("2147483000");
      c3.remove();
    } finally { document.elementFromPoint = realHit; }
  });
  it("stays fixed to the window where the player is pinned by the page", () => {
    const PV = loadVeil({ host: "www.reuters.com", width: 440, height: 750 }); PV.pickArt = () => "";
    const { v, box } = mount("position:fixed");
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => 1200 });
    const cover = PV.__buildCover(true);
    PV.__placeCoverFor({ cover, video: v, box, mode: "pause" });
    expect(cover.style.position).toBe("fixed");
    expect(cover.style.top).toBe("300px");
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => 0 });
    cover.remove();
  });
});
