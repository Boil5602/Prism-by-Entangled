// In-page pops are held as popups (2026-11-21, decision: on a phone aether.ist's pop ads draw their units in the page, over
// everything and over the PRISM button, instead of opening windows). Held means clear (2026-11-22): src/inpage-pops.js leaves a
// unit at the top of the stack that links to another site loaded, opaque and at its own layout size, drawn as a speck under the
// PRISM button (a transform, the keyhole's way) with presses passing through to the page, so a
// site's ad-blocker check finds its ad; it counts it on the button with the popups and puts it back when the person allows its
// destination. With a video that sounds, or over a page whose scroll cannot be put back, the unit is covered instead.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", "src", f), "utf8");
const realAttach = Element.prototype.attachShadow;
const realRect = Element.prototype.getBoundingClientRect;
const OFFSETS = ["offsetLeft", "offsetTop", "offsetWidth", "offsetHeight"];
const realOffsets = OFFSETS.map((k) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k));

function load() {
  window.__prismVeilNS = undefined;
  window.PrismPopups = undefined;
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => null });
  Object.defineProperty(document, "pictureInPictureElement", { configurable: true, get: () => null });
  Element.prototype.attachShadow = function () { return realAttach.call(this, { mode: "open" }); };
  // the test DOM lays nothing out: a box is read from the element's own data-box
  Element.prototype.getBoundingClientRect = function () {
    const b = (this.getAttribute && this.getAttribute("data-box") || "").split(",").map(Number);
    if (b.length !== 4) return realRect.call(this);
    return { left: b[0], top: b[1], width: b[2], height: b[3], right: b[0] + b[2], bottom: b[1] + b[3], x: b[0], y: b[1] };
  };
  // the layout box (no transform in it) from the same data-box
  OFFSETS.forEach((k, i) => Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() {
    const b = (this.getAttribute && this.getAttribute("data-box") || "").split(",").map(Number);
    return b.length === 4 ? b[i] : 0;
  } }));
  Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  window.chrome = {
    storage: { local: { get: (k, cb) => cb({}), set: () => {}, remove: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { onMessage: { addListener: () => {} }, sendMessage: () => {}, getURL: (p) => p },
  };
  (0, eval)(read("core-popups-iso.js"));
  (0, eval)(read("popups-ui.js"));
  (0, eval)(read("inpage-pops.js"));
  const label = () => { const h = document.querySelector("prism-popup-button"); return h ? h.shadowRoot.querySelector(".lbl").textContent : null; };
  return { PV: window.__prismVeilNS, label, pass: (ms) => vi.advanceTimersByTimeAsync(ms) };
}
function unit({ z = "2147483647", href = "https://ads.example/click", id = "", box = "0,0,390,800" } = {}) {
  const d = document.createElement("div");
  if (id) d.id = id;
  d.setAttribute("data-box", box);
  d.style.cssText = "position:fixed;top:0;left:0;width:390px;height:800px;z-index:" + z;
  const a = document.createElement("a"); a.href = href; a.textContent = "Open"; d.appendChild(a);
  document.body.appendChild(d);
  return d;
}

describe("in-page pops", () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ""; document.body.style.cssText = ""; document.documentElement.style.cssText = ""; try { window.happyDOM.setURL("https://watch.example/"); } catch (e) {} });
  afterEach(() => {
    vi.useRealTimers(); Element.prototype.attachShadow = realAttach; Element.prototype.getBoundingClientRect = realRect;
    OFFSETS.forEach((k, i) => { if (realOffsets[i]) Object.defineProperty(HTMLElement.prototype, k, realOffsets[i]); });
    document.querySelectorAll("prism-popup-button").forEach((h) => h.remove());
  });
  const held = (u) => u.getAttribute("data-prism-held");
  // tucked: drawn as a speck under the PRISM button by a transform from its layout box; the unit itself stays opaque
  const isClear = (u) => /scale\(/.test(u.style.getPropertyValue("transform")) && u.style.getPropertyPriority("transform") === "important" && !/opacity/.test(u.style.cssText);
  const noPress = (n) => n.style.getPropertyValue("pointer-events") === "none";

  it("holds a unit at the top of the stack clear: loaded, displayed and in place, presses passing through, counted as a popup", async () => {
    const p = load(); await p.pass(0);
    const u = unit();
    const f = document.createElement("iframe"); f.style.pointerEvents = "auto"; u.appendChild(f);
    await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(isClear(u)).toBe(true);
    expect(u.style.getPropertyValue("display")).toBe("");        // never hidden: an ad-blocker check finds it displayed
    expect(u.style.getPropertyValue("left")).toBe("0px");        // and where it was
    expect(u.isConnected).toBe(true);
    [u, u.querySelector("a"), f].forEach((n) => expect(noPress(n)).toBe(true));   // a frame inside takes no tap either
    expect(p.label()).toBe("1 popup blocked");
    const row = p.PV.popupPolicy.ledger("watch.example")[0];
    expect(row.dest).toBe("ads.example");
  });

  it("puts the unit's dark sheet away with it and brings it back with it (B-616, Wunderkind on reuters.com), and leaves a sheet that holds something", async () => {
    const p = load(); await p.pass(0);
    const camp = document.createElement("div"); camp.className = "bxc"; camp.setAttribute("data-box", "0,0,390,0"); document.body.appendChild(camp);
    const sheet = document.createElement("div"); sheet.className = "bx-shroud bx-matte"; sheet.setAttribute("data-box", "0,0,390,800");
    sheet.style.cssText = "position:fixed;top:0;left:0;width:390px;height:800px;background:rgba(0,0,0,.6);z-index:2147483000"; camp.appendChild(sheet);
    const page = document.createElement("div"); page.setAttribute("data-box", "0,0,390,800"); page.style.cssText = "position:fixed;top:0;left:0;width:390px;height:800px";
    page.appendChild(document.createElement("p")); camp.appendChild(page);
    const u = unit({ z: "2147483645" }); camp.appendChild(u);
    await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(sheet.style.getPropertyValue("transform")).toBe("scale(0.004)");
    expect(noPress(sheet)).toBe(true);
    expect(sheet.style.getPropertyValue("display")).toBe("");
    expect(page.style.getPropertyValue("transform")).toBe("");          // a fixed box of the window's size that holds something is no sheet
    p.PV.popupPolicy.allow("watch.example", "ads.example"); await p.pass(50);
    expect(sheet.style.getPropertyValue("transform")).toBe("");
    expect(noPress(sheet)).toBe(false);
  });

  it("draws the unit as a speck of 6 px under the PRISM button, its layout size and place untouched", async () => {
    const p = load(); await p.pass(0);
    const u = unit({ box: "0,680,390,120" }); await p.pass(1100);
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\) scale\(([\d.]+)\)/.exec(u.style.getPropertyValue("transform"));
    expect(m).not.toBeNull();
    const [tx, ty, k] = m.slice(1).map(Number);
    expect(u.style.getPropertyValue("transform-origin")).toBe("0 0");
    expect(Math.max(390 * k, 120 * k)).toBeCloseTo(6, 1);               // 6 px at most
    expect(0 + tx + (390 * k) / 2).toBeCloseTo(390 - 34, 0);            // its middle under the button's
    expect(680 + ty + (120 * k) / 2).toBeCloseTo(800 - 29, 0);
    expect(u.offsetWidth).toBe(390);                                    // layout size, as checks read it
    expect(u.style.getPropertyValue("display")).toBe("");
  });

  // aether.ist on a phone (2026-11-22): a corner unit at z-index 2147483646, a frame with no address filling it and a close control,
  // no link anywhere; the frame takes the press by a script
  function frameUnit({ title = "", inner = "" } = {}) {
    const d = document.createElement("div");
    d.setAttribute("data-box", "252,702,188,198");
    d.style.cssText = "position:fixed;right:0;bottom:0;z-index:2147483646";
    const f = document.createElement("iframe"); f.setAttribute("data-box", "252,712,188,188"); if (title) f.title = title;
    const x = document.createElement("div"); x.setAttribute("data-box", "420,702,20,20"); x.textContent = "x";
    d.appendChild(f); d.appendChild(x); document.body.appendChild(d);
    const doc = document.implementation.createHTMLDocument("f"); doc.body.innerHTML = inner;
    Object.defineProperty(f, "contentDocument", { value: doc, configurable: true });
    return d;
  }
  it("holds a unit that is a frame with no link, listed under the host of its picture", async () => {
    const p = load(); await p.pass(0);
    const u = frameUnit({ inner: `<img src="https://cdn.popnet.example/c/1.jpg">` });
    await p.pass(1100);
    expect(held(u)).toBe("clear");
    const row = p.PV.popupPolicy.ledger("watch.example")[0];
    expect(row.dest).toBe("cdn.popnet.example");
    expect(row.context).toMatch(/a frame with no link/);
  });
  // 2026-11-22, a report from aether.ist on an iPhone: a pop showed for a second or two before it was held. The page puts the
  // box in first and fills or shows it after; only the look once a second found it (991 and 609 ms in view, measured).
  it("holds a box put in empty or hidden as soon as it is filled or shown, not at the next look a second later", async () => {
    const p = load(); await p.pass(0);
    const d = document.createElement("div"); d.setAttribute("data-box", "0,0,390,800");
    d.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647";
    document.body.appendChild(d);
    await p.pass(1030);                       // seen empty: no pop yet, and the look once a second has just run
    expect(held(d)).toBe(null);
    const a = document.createElement("a"); a.href = "https://ads.example/click"; d.appendChild(a);
    await p.pass(20);
    expect(held(d)).toBe("clear");
    const h = unit(); h.style.display = "none";
    await p.pass(1030);
    expect(held(h)).toBe(null);
    h.style.display = "block";
    await p.pass(120);
    expect(held(h)).toBe("clear");
  });
  it("lists a frame it cannot read under a reserved name, and Always allow for it puts the unit back", async () => {
    const p = load(); await p.pass(0);
    const u = frameUnit();
    await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("in-page-ad.invalid");
    p.PV.popupPolicy.allow("watch.example", "in-page-ad.invalid"); await p.pass(0);
    expect(held(u)).toBe(null);
  });
  it("leaves a chat widget of the same shape alone, and a top-level box whose frame is small", async () => {
    const p = load(); await p.pass(0);
    const chat = frameUnit({ title: "chat widget" });
    const d = document.createElement("div"); d.setAttribute("data-box", "0,0,390,200"); d.style.cssText = "position:fixed;z-index:2147483647";
    const f = document.createElement("iframe"); f.setAttribute("data-box", "0,0,40,40"); d.appendChild(f); document.body.appendChild(d);
    await p.pass(1100);
    expect(held(chat)).toBe(null);
    expect(held(d)).toBe(null);
  });

  it("keeps a held unit clear when it grows a new frame, and counts it once", async () => {
    const p = load(); await p.pass(0);
    const u = unit(); await p.pass(1100);
    const f = document.createElement("iframe"); u.appendChild(f); await p.pass(1100);
    expect(noPress(f)).toBe(true);
    expect(p.PV.popupPolicy.ledger("watch.example")[0].count).toBe(1);
  });

  it("leaves the page's own box, a lower one, a consent dialog, an accessibility tool, a chat widget and a tiny one", async () => {
    const p = load(); await p.pass(0);
    const own = unit({ href: "https://www.watch.example/settings" });
    const low = unit({ z: "1000" });
    const consent = unit({ id: "onetrust-banner-sdk" });
    const a11y = unit({ id: "userwayAccessibilityIcon", href: "https://userway.org/" });
    const chat = unit({ id: "intercom-container", href: "https://intercom.com/x" });
    const tiny = unit({ box: "0,0,10,10" });
    await p.pass(1100);
    [own, low, consent, a11y, chat, tiny].forEach((u) => { expect(held(u)).toBe(null); expect(u.style.cssText).not.toMatch(/transform/); });
    expect(p.PV.popupPolicy.ledger("watch.example").length).toBe(0);
  });

  it("leaves the site's own message that asks to allow ads, by its words, in a shadow tree too, and by a vendor's mark", async () => {
    const p = load(); await p.pass(0);
    const say = (u, t) => { const d = document.createElement("div"); d.textContent = t; u.appendChild(d); return u; };
    const plain = say(unit({ href: "https://help.vendor.example/not-using" }), "Please allow ads on this site. Our site is supported by ads.");
    const blocker = say(unit(), "It looks like you are using an ad blocker.");
    const shadow = unit(); const host = document.createElement("div"); shadow.appendChild(host);
    host.attachShadow({ mode: "open" }).innerHTML = "<p>Please disable your ad-blocker to continue</p>";
    const marked = unit({ id: "fc-ab-root" });
    const ad = say(unit({ href: "https://getblock.example/install" }), "Block ads everywhere. Install now.");   // an ad for a blocker is still an ad
    await p.pass(1100);
    [plain, blocker, shadow, marked].forEach((u) => { expect(held(u)).toBe(null); expect(u.style.cssText).not.toMatch(/transform/); });
    expect(held(ad)).not.toBe(null);
    expect(p.PV.popupPolicy.ledger("watch.example").map((r) => r.dest)).toEqual(["getblock.example"]);
  });
  it("holds a widget-marked unit when an ad server's element is in it, and names the signal", async () => {
    const p = load(); await p.pass(0);
    p.PV.adSignalIn = (el) => (el.querySelector("a[href*='doubleclick.net']") ? "a from ad.doubleclick.net" : "");
    const u = unit({ id: "jwplayer-float", href: "https://ad.doubleclick.net/click" });
    await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].context).toMatch(/a from ad\.doubleclick\.net/);
  });

  it("finds a fixed unit inside a page-level box of no size (GumGum's shape on Fox News)", async () => {
    const p = load(); await p.pass(0);
    const k = document.createElement("div"); k.setAttribute("data-box", "0,0,0,0"); document.body.appendChild(k);
    const u = document.createElement("div"); u.setAttribute("data-box", "0,676,440,120");
    u.style.cssText = "position:fixed;bottom:0;left:0;z-index:2147483647";
    const a = document.createElement("a"); a.href = "https://ads.example/click"; u.appendChild(a); k.appendChild(u);
    await p.pass(1100);
    expect(held(u)).toBe("clear");
  });

  // Decision 2026-12-23 (B-683): an ad that stops the page's scroll is tucked away and the scroll is put back, as for an offer.
  it("tucks an ad away over a page that stopped scrolling and puts the scroll back, also when the page locks later", async () => {
    const p = load(); await p.pass(0);
    document.documentElement.style.overflow = "hidden";
    const u = unit(); await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(p.PV.inpageCovers.has(u)).toBe(false);
    expect(document.documentElement.style.getPropertyValue("overflow-y")).toBe("auto");
    expect(document.documentElement.style.getPropertyPriority("overflow-y")).toBe("important");
    const v = unit({ href: "https://other-ads.example/x" }); await p.pass(1100);
    expect(held(v)).toBe("clear");
    document.body.style.overflow = "hidden"; await p.pass(1100);
    expect(held(v)).toBe("clear");
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
  });
  it("covers an ad where the scroll cannot be put back: a body pinned in place", async () => {
    const p = load(); await p.pass(0);
    document.body.style.position = "fixed";
    try {
      const u = unit(); await p.pass(1100);
      expect(held(u)).toBe("cover");
      expect(p.PV.inpageCovers.has(u)).toBe(true);
      expect(u.style.cssText).not.toMatch(/transform/);
    } finally { document.body.style.position = ""; }
  });

  // 2026-11-22, Fox News on an iPhone: the banner fixed to the bottom got a cover that stayed on the screen. The page hides its
  // sideways overflow only (body: overflow "hidden auto") and still scrolls, so the unit is tucked away like any other.
  it("tucks a unit away on a page that hides only its sideways overflow", async () => {
    const real = window.getComputedStyle;   // the test DOM does not give the two-word value a browser does
    window.getComputedStyle = function (el) { const cs = real.apply(window, arguments); return el === document.body ? new Proxy(cs, { get: (t, k) => (k === "overflow" ? "hidden auto" : k === "overflowY" ? "auto" : k === "overflowX" ? "hidden" : t[k]) }) : cs; };
    try {
      const p = load(); await p.pass(0);
      const u = unit({ box: "0,678,390,122" });
      await p.pass(1100);
      expect(held(u)).toBe("clear");
    } finally { window.getComputedStyle = real; }
  });
  // 2026-11-22, Fox News on an iPhone (0.9.66): the ad banner fixed to the bottom at z-index 999 kept a cover on it over the page.
  it("holds an ad the display rules covered when it sits in a small fixed layer at any z-index, and leaves a fixed layer that is mostly page", async () => {
    const p = load(); await p.pass(0);
    const mk = (box, z, adBox) => { const f = document.createElement("div"); f.setAttribute("data-box", box); f.style.cssText = "position:fixed;bottom:0;z-index:" + z;
      const ad = document.createElement("div"); ad.setAttribute("data-box", adBox); f.appendChild(ad); document.body.appendChild(f); return [f, ad]; };
    const [bar, ad] = mk("0,732,390,68", "999", "35,741,320,50");
    const [shell, ad2] = mk("0,0,390,300", "999", "35,10,320,50");   // a fixed header with a small ad in it: the header is the page's
    await p.pass(1100);
    expect(held(bar)).toBe(null);                                   // not at the top of the stack, and no display rule has named it
    p.PV.coveredEls = () => [ad, ad2]; p.PV.whyFor = () => "slot-selector: iframe[id^='google_ads_iframe']";
    await p.pass(1100);
    expect(held(bar)).toBe("clear");
    expect(held(shell)).toBe(null);
    expect(p.PV.popupPolicy.ledger("watch.example")[0].context).toMatch(/fixed over the page, slot-selector/);
  });
  // B-688, 2026-12-25, soapspoiler.com on an iPhone: Mediavine's floating units lie in one clear fixed holder, far larger than each.
  it("a clear fixed holder: each ad inside is held, the holder is not", async () => {
    const p = load(); await p.pass(0);
    const box = (b, css, up) => { const d = document.createElement("div"); d.setAttribute("data-box", b); d.style.cssText = css; up.appendChild(d); return d; };
    const holder = box("0,400,390,400", "position:fixed;bottom:0;pointer-events:none;z-index:2147483535", document.body);
    const player = box("12,620,178,100", "position:absolute;pointer-events:auto", holder), ad1 = box("12,620,178,100", "", player);
    const bar = box("0,750,390,50", "position:relative;pointer-events:auto", holder), ad2 = box("45,750,300,50", "", bar);
    // the same box in a fixed layer the page draws: the layer is the page's, and the ad in it keeps its cover
    const layer = box("0,0,390,380", "position:fixed;top:0;background-color:rgb(255, 255, 255);z-index:999", document.body), side = box("12,20,178,100", "position:absolute", layer);
    p.PV.coveredEls = () => [ad1, ad2, side]; p.PV.whyFor = () => "outstream-ima";
    await p.pass(1100);
    expect([held(player), held(bar)]).toEqual(["clear", "clear"]);
    expect([held(holder), held(layer), held(side)]).toEqual([null, null, null]);
    await p.pass(3000);
    expect([held(player), held(ad1), held(bar), held(holder)]).toEqual(["clear", null, "clear", null]);
  });
  // B-593, 2026-11-26, futurism.com on an iPhone: a video ad floating in a corner jumped up and down without end.
  it("reads no leave-alone word from what follows ? or # in a frame's address, and gives each tucked unit a place of its own", async () => {
    const p = load(); await p.pass(0);
    const mk = (box, adBox, src) => { const f = document.createElement("div"); f.setAttribute("data-box", box); f.style.cssText = "position:fixed;bottom:0;z-index:999";
      const ad = document.createElement("div"); ad.setAttribute("data-box", adBox); f.appendChild(ad);
      if (src) { const fr = document.createElement("iframe"); fr.setAttribute("src", src); fr.setAttribute("data-box", "0,0,0,0"); ad.appendChild(fr); }
      document.body.appendChild(f); return [f, ad]; };
    const [corner, ad1] = mk("212,600,178,100", "212,600,178,100", "https://sdk.ads.example/bridge.html#settings=1&accessibility=0&privacy=1");
    const [banner, ad2] = mk("0,732,390,68", "35,741,320,50", "");
    p.PV.coveredEls = () => [ad1, ad2]; p.PV.whyFor = () => "floating-video-ad";
    await p.pass(1100);
    expect(held(corner)).toBe("clear");                             // the words in the address's data did not excuse it
    expect(held(banner)).toBe("clear");
    const at = (u) => { const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\) scale\(([\d.]+)\)/.exec(u.style.getPropertyValue("transform")); const b = u.getAttribute("data-box").split(",").map(Number); return [b[0] + Number(m[1]), b[1] + Number(m[2])]; };
    const a = at(corner), b = at(banner);
    expect(Math.abs(a[0] - b[0]) >= 8 || Math.abs(a[1] - b[1]) >= 8).toBe(true);   // 6 px specks that do not meet
  });
  // 2026-11-25, CNN on an iPhone: the head ad is a fixed box over a box the page keeps for it; tucked away it left a black space.
  it("leaves a fixed ad that lies in the place the page keeps for it, and puts a tucked one back when it is there again", async () => {
    const p = load(); await p.pass(0);
    const place = document.createElement("div"); place.setAttribute("data-box", "0,0,390,100"); document.body.appendChild(place);
    const f = document.createElement("div"); f.setAttribute("data-box", "0,0,390,100"); f.style.cssText = "position:fixed;top:0;z-index:5"; place.appendChild(f);
    const ad = document.createElement("div"); ad.setAttribute("data-box", "0,0,390,100"); f.appendChild(ad);
    p.PV.coveredEls = () => [ad]; p.PV.whyFor = () => "slot-selector: [class*='ad-slot']";
    await p.pass(1100);
    expect(held(f)).toBe(null);                                     // in its place: the display cover's
    place.setAttribute("data-box", "0,-900,390,100");               // the page scrolled: the place is gone, the ad stays over the page
    await p.pass(1100);
    expect(held(f)).toBe("clear");
    expect(p.PV.inpageHeld("in-page-ad.invalid")).toBe(true);
    place.setAttribute("data-box", "0,0,390,100");                  // back at the top
    await p.pass(1100);
    expect(held(f)).toBe(null);
    expect(p.PV.inpageHeld("in-page-ad.invalid")).toBe(false);      // B-589: in its place again, it is not in the list
    expect(f.style.getPropertyValue("transform")).toBe("");
    place.setAttribute("data-box", "0,-900,390,100");
    await p.pass(1100);
    expect(held(f)).toBe("clear");
  });
  // B-586, 2026-11-26, CNN on an iPhone: the place has clip-path, so the fixed ad shows only inside it and is never over the page.
  it("leaves a fixed ad that is seen only through the clip of the place the page keeps for it, wherever that place is", async () => {
    const p = load(); await p.pass(0);
    const place = document.createElement("div"); place.setAttribute("data-box", "0,0,390,100"); place.style.clipPath = "inset(0px)"; document.body.appendChild(place);
    const f = document.createElement("div"); f.setAttribute("data-box", "0,0,390,100"); f.style.cssText = "position:fixed;top:0;z-index:5"; place.appendChild(f);
    const ad = document.createElement("div"); ad.setAttribute("data-box", "0,0,390,100"); f.appendChild(ad);
    expect(getComputedStyle(place).clipPath).toBe("inset(0px)");
    p.PV.coveredEls = () => [ad]; p.PV.whyFor = () => "slot-selector: [class*='ad-slot']";
    await p.pass(1100);
    expect(held(f)).toBe(null);
    place.setAttribute("data-box", "0,-20,390,100");                // the page scrolled a little: part of the place is off the screen
    await p.pass(1100);
    expect(held(f)).toBe(null);
    place.setAttribute("data-box", "0,-900,390,100");               // the place is gone, and the ad with it: nothing is over the page
    await p.pass(1100);
    expect(held(f)).toBe(null);
    expect(p.PV.popupPolicy.ledger("watch.example").length).toBe(0);
  });
  it("puts everything back as it was when the person always allows its destination", async () => {
    const p = load(); await p.pass(0);
    const u = unit(); u.style.setProperty("opacity", "0.9");
    const f = document.createElement("iframe"); f.style.pointerEvents = "auto"; u.appendChild(f);
    await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(u.style.getPropertyValue("opacity")).toBe("0.9");       // the unit's own opacity is never touched
    p.PV.popupPolicy.allow("watch.example", "ads.example"); await p.pass(0);
    expect(held(u)).toBe(null);
    expect(u.style.getPropertyValue("opacity")).toBe("0.9");
    expect(u.style.cssText).not.toMatch(/transform/);
    expect(f.style.getPropertyValue("pointer-events")).toBe("auto");
    expect(u.style.getPropertyValue("pointer-events")).toBe("");
  });

  // The site's own offer (2026-11-24, USA Today: a subscribe offer in a dialog over the whole page, the page's scroll stopped under
  // it): tucked away like a pop, and the scroll it stopped is put back for as long as it is held.
  function offer({ close = true, cls = "site-modal" } = {}) {
    const d = document.createElement("div");
    d.className = cls; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("data-box", "0,0,390,800");
    d.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647";
    if (close) { const b = document.createElement("button"); b.setAttribute("aria-label", "Close Special Offer"); d.appendChild(b); }
    const f = document.createElement("iframe"); f.title = "Special offer"; f.src = "https://cm.watch.example/overlay/entrance"; f.setAttribute("data-box", "45,150,300,400"); d.appendChild(f);
    document.body.appendChild(d);
    return d;
  }
  it("tucks the site's own offer away and puts the page's scroll back while it is held", async () => {
    const p = load(); await p.pass(0);
    document.documentElement.style.overflow = "hidden";
    const u = offer(); await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(isClear(u)).toBe(true);
    expect(document.documentElement.style.getPropertyValue("overflow-y")).toBe("auto");
    expect(document.documentElement.style.getPropertyPriority("overflow-y")).toBe("important");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("site-offer.invalid");
    u.remove(); await p.pass(1100);                                   // the page closes it: the page's own style is back
    expect(document.documentElement.style.getPropertyPriority("overflow-y")).toBe("");
  });
  // B-629, 2026-11-28, ebaumsworld.com on an iPhone: the page stops its scroll a moment after its offer comes, when the offer is held already.
  it("puts the scroll back when the page stops it after the offer was held, and the page's own style back when the offer goes", async () => {
    const p = load(); await p.pass(0);
    const u = offer(); await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("");
    document.body.style.overflow = "hidden"; await p.pass(1100);       // the stop comes late
    expect(held(u)).toBe("clear");
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
    expect(document.body.style.getPropertyPriority("overflow-y")).toBe("important");
    u.remove(); await p.pass(1100);
    expect(document.body.style.getPropertyPriority("overflow-y")).toBe("");
    document.body.style.overflow = "";
  });
  // B-657, 2026-12-01, ebaumsworld.com read on an iPhone from the Mac: the offer was tucked away and <html> stayed at overflow hidden.
  it("keeps the scroll free under a second offer when the first one, which had put it back, goes", async () => {
    const p = load(); await p.pass(0);
    const u1 = offer(); await p.pass(1100);
    document.body.style.overflow = "hidden"; await p.pass(1100);
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
    const u2 = offer(); await p.pass(1100);
    expect(held(u2)).toBe("clear");
    u1.remove(); await p.pass(1100); await p.pass(1100);
    expect(held(u2)).toBe("clear");
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
    u2.remove(); await p.pass(1100);
    expect(document.body.style.getPropertyPriority("overflow-y")).toBe("");
    document.body.style.overflow = "";
  });
  // B-636, 2026-11-28, ebaumsworld.com on an iPhone: the page could not be swiped with its offer held, and no style had stopped its scroll.
  it("keeps the finger's move from the page's listeners while an offer is held, and hands it over again when the offer is gone", async () => {
    const p = load(); await p.pass(0);
    let got = 0; const on = () => { got++; };
    document.addEventListener("touchmove", on);
    const swipe = (from) => (from || document.body).dispatchEvent(new window.Event("touchmove", { bubbles: true, composed: true }));
    swipe(); expect(got).toBe(1);                                      // no offer: the page's listener has it
    const u = offer(); await p.pass(1100);
    expect(held(u)).toBe("clear");
    swipe(); expect(got).toBe(1);                                      // held: not handed on
    const mine = document.createElement("div"); mine.setAttribute("data-prism-ui", ""); document.body.appendChild(mine);
    swipe(mine); expect(got).toBe(2);                                  // a move on PRISM's own part is left alone
    expect(p.PV.scrollDiag().kept).toBe(1);
    mine.remove(); u.remove(); await p.pass(1100);
    swipe(); expect(got).toBe(3);
    document.removeEventListener("touchmove", on);
  });
  // B-588, 2026-11-26, USA Today on an iPhone: the page stops every press under its offer by a style on <html>, with its scroll free.
  it("puts the presses the offer stopped back while it is held, and the page's own style back when the offer goes", async () => {
    const p = load(); await p.pass(0);
    const root = document.documentElement;
    root.style.pointerEvents = "none";
    const u = offer(); await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(root.style.getPropertyValue("pointer-events")).toBe("auto");
    expect(root.style.getPropertyPriority("pointer-events")).toBe("important");
    u.remove(); await p.pass(1100);
    expect(root.style.getPropertyValue("pointer-events")).toBe("none");
    expect(root.style.getPropertyPriority("pointer-events")).toBe("");
    root.style.pointerEvents = "";
  });
  // B-590, 2026-11-26, cnbc.com on an iPhone: the site's offer for its paid plan in a fixed frame over the whole window.
  it("tucks away the site's own offer in a frame over the window, and leaves a frame of another site, a wall, and one with no name", async () => {
    const p = load(); await p.pass(0);
    const frame = (src, cls) => { const f = document.createElement("iframe"); f.setAttribute("src", src); f.className = cls || ""; f.setAttribute("data-box", "0,0,390,800"); f.style.cssText = "position:fixed;top:0;left:0;z-index:9999"; document.body.appendChild(f); return f; };
    const own = frame("https://templates.watch.example/components/Overlay?outcome=overlay-PlanOffer2026", "overlayOutcome");
    const other = frame("https://templates.elsewhere.example/components/Overlay?outcome=PlanOffer", "overlayOutcome");
    const wall = frame("https://templates.watch.example/components/Paywall?outcome=offer", "overlayOutcome");
    const plain = frame("https://templates.watch.example/components/Overlay", "overlayOutcome");
    await p.pass(1100);
    expect(held(own)).toBe("clear");
    expect(held(other)).toBe(null);
    expect(held(wall)).toBe(null);
    expect(held(plain)).toBe(null);
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("site-offer.invalid");
  });
  // B-690, 2026-12-25, foxnews.com on an iPhone: a message sent through Braze over the whole page. The markup is what Braze's code draws.
  const braze = (html, { cls = "ab-html-message ab-modal-interactions" } = {}) => {
    const root = document.createElement("div"); root.className = "ab-iam-root v3 ab-effect-html ab-show"; root.setAttribute("data-box", "0,0,390,800"); root.style.cssText = "position:fixed;top:0;left:0;z-index:9011";
    const f = document.createElement("iframe"); f.title = "Modal Message"; f.className = "ab-in-app-message " + cls; f.setAttribute("data-box", "0,0,390,800");
    const d = document.implementation.createHTMLDocument(""); d.body.innerHTML = html;
    Object.defineProperty(f, "contentDocument", { configurable: true, get: () => d });
    root.appendChild(f); document.body.appendChild(root); return root;
  };
  it("tucks away a site's message sent through Braze, and gives the page its scroll and the finger's moves back", async () => {
    const p = load(); await p.pass(0);
    document.body.style.overflow = "hidden"; document.body.style.touchAction = "none";
    const m = braze("<div><h2>News first</h2><p>Sign up for the newsletter</p><a href='https://watch.example/newsletters'>Sign Up</a></div>");
    await p.pass(1100);
    expect(held(m)).toBe("clear");
    expect(isClear(m)).toBe(true);
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
    expect(document.body.style.getPropertyValue("touch-action")).toBe("auto");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("site-offer.invalid");
    m.remove(); await p.pass(1100);
    expect(document.body.style.getPropertyValue("touch-action")).toBe("none");
    document.body.style.overflow = ""; document.body.style.touchAction = "";
  });
  it("leaves a Braze message that is a wall, a sign-in, a question about cookies or a request to allow ads, and a strip that slides in", async () => {
    const p = load(); await p.pass(0);
    const left = [
      braze("<div><p>Create a free account to continue reading</p></div>"),
      braze("<div><p>Welcome</p><input type='password'></div>"),
      braze("<div><p>We use cookies on this site</p></div>"),
      braze("<div><p>Please turn off your ad blocker</p></div>"),
      braze("<div><p>Sign up for the newsletter</p></div>", { cls: "ab-slideup" }),
      braze(""),
    ];
    await p.pass(1100);
    left.forEach((m) => expect(held(m)).toBe(null));
  });
  // B-698, decision 2026-12-26: a page's own question to send notifications goes the way a pop goes, on every site.
  const box = (html, id = "", tag = "div") => { const d = document.createElement(tag); if (id) d.id = id; d.style.cssText = "position:fixed;left:0;bottom:0;z-index:1000"; d.setAttribute("data-box", "0,620,390,180"); d.innerHTML = html; document.body.appendChild(d); return d; };
  it("tucks away a question to send notifications, OneSignal's in any language and a site's own", async () => {
    const p = load(); await p.pass(0);
    const os = box("<div id='onesignal-slidedown-dialog'><p>Nous aimerions vous envoyer des alertes</p><button>Plus tard</button><button>Autoriser</button></div>", "onesignal-slidedown-container");
    const own = box("<p>Never miss a story. Turn on notifications for breaking news.</p><button>Not now</button><button>Allow</button>");
    await p.pass(1100);
    expect([held(os), held(own)]).toEqual(["clear", "clear"]);
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("notify-prompt.invalid");
  });
  it("leaves a box about notifications the person opened, a page's bar, a wall, a cookie question and one with no way to refuse", async () => {
    const p = load(); await p.pass(0);
    const left = [
      box("<p>Turn on notifications</p><button>Cancel</button>", "", "nav"),
      box("<p>Get notifications. Sign in to continue reading</p><button>Not now</button>"),
      box("<p>We use cookies to send notifications</p><button>No thanks</button>", "cookie-box"),
      box("<p>You have 3 new notifications. Want more?</p><button>See all</button>"),
      box("<p>Your video call has ended</p><button>Dismiss</button>"),
    ];
    await p.pass(1100);
    left.forEach((m) => expect(held(m)).toBe(null));
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const mine = box("<p>Allow notifications for this show?</p><button>Cancel</button><button>Allow</button>");
    await p.pass(1100);
    expect(held(mine)).toBe(null);
  });
  // B-705, 2026-12-26, newsweek.com on an iPhone: the page's player docks in the corner while its ad plays, unmuted at a volume the phone reads as 1
  it("tucks a docked player away once the video cover has silenced its ad, and gives it back when its story plays with sound", async () => {
    const p = load(); await p.pass(0);
    const vid = (o) => { const v = document.createElement("video"); v.setAttribute("data-box", "215,0,175,98"); Object.entries({ paused: false, muted: false, volume: 1, ...o }).forEach(([k, val]) => Object.defineProperty(v, k, { configurable: true, writable: true, value: val })); return v; };
    const dock = document.createElement("div"); dock.style.cssText = "position:fixed;right:0;top:0;z-index:2147483647"; dock.setAttribute("data-box", "215,0,175,98");
    dock.innerHTML = "<button aria-label='Close'></button><a href='https://ads.example/click'></a>";
    const ad = vid({}), player = document.createElement("mux-player"); player.attachShadow({ mode: "open" }); const story = vid({ muted: true }); player.shadowRoot.appendChild(story);
    dock.append(player, ad); let up = null; p.PV.vidVeil = () => up;
    document.body.appendChild(dock);
    await p.pass(1100); expect(held(dock)).toBe("cover");          // it sounds, as far as the page says
    up = { mode: "ad", video: ad };
    await p.pass(1100); expect(held(dock)).toBe("clear"); expect(isClear(dock)).toBe(true);
    up = null; ad.remove(); story.muted = false;                   // the ad is over; the person gave the story its sound
    await p.pass(2200); expect(held(dock)).toBe(null); expect(isClear(dock)).toBe(false);
  });
  // B-702, 2026-12-26, elhayat-life.com on an iPhone: the WordPress plugin Brave's newsletter box, no dialog and a quarter of the screen.
  const mail = (words, { id = "", pos = "fixed", close = "<button aria-label='Close'></button>", more = "", tag = "div" } = {}) => {
    const d = document.createElement(tag); if (id) d.id = id; d.style.cssText = `position:${pos};z-index:9`; d.setAttribute("data-box", "60,218,270,360");
    d.innerHTML = `${close}<div>${words}</div><form><input placeholder="Enter your email*" data-box="90,380,200,50">${more}<button>Subscribe</button></form>`;
    document.body.appendChild(d); return d;
  };
  it("tucks away a newsletter sign-up over the page that is no dialog and has a way to close", async () => {
    const p = load(); await p.pass(0);
    const m = mail("Sign Up for The Swamp Newsletter");
    await p.pass(1100);
    expect(held(m)).toBe("clear");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("site-offer.invalid");
  });
  it("leaves a sign-up in the page, one with no way to close, a wall, an account's sign-up or sign-in, and one the person opened", async () => {
    const p = load(); await p.pass(0);
    const left = [
      mail("Our newsletter", { pos: "static" }), mail("Our newsletter", { close: "" }), mail("Subscribe to continue reading"),
      mail("Create your free account and our newsletter"), mail("Newsletter", { more: "<input type='password'>" }), mail("Newsletter", { tag: "header" }), mail("Send us a message"),
    ];
    await p.pass(1100);
    left.forEach((m) => expect(held(m)).toBe(null));
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const mine = mail("Our newsletter"); await p.pass(1100);
    expect(held(mine)).toBe(null);
  });
  // B-691, 2026-12-25, newsweek.com on an iPhone: Flashtalking's video ad over the whole screen, a fixed box low in the stack.
  it("tucks away an ad server's frame over the whole screen at any z-index, and leaves one behind the page or of no ad server", async () => {
    const p = load(); await p.pass(0);
    p.PV.adSignalIn = (el) => { const q = "iframe[src*='flashtalking.com']"; return el.matches(q) || el.querySelector(q) ? "slot iframe[src*='flashtalking.com']" : ""; };
    const box = (src, name) => {
      const d = document.createElement("div"); d.setAttribute("data-box", "0,0,390,800"); d.style.cssText = "position:fixed;top:0;left:0;z-index:99999";
      const f = document.createElement("iframe"); f.setAttribute("src", src); if (name) f.setAttribute("name", name); f.setAttribute("data-box", "0,0,390,800");
      d.appendChild(f); document.body.appendChild(d); return d;
    };
    let top = null; const real = document.elementFromPoint; document.elementFromPoint = () => top;
    try {
      const story = document.createElement("p"); document.body.appendChild(story); top = story;
      const ad = box("https://cdn.flashtalking.com/1/2/index.html", '{"clicks":{"clickTag1":"https://adclick.example/?to=https://shop.example/login"}}');
      await p.pass(1100);
      expect(held(ad)).toBe(null);                                     // behind the page
      top = ad.firstElementChild; await p.pass(1100);
      expect(held(ad)).toBe("clear");
      expect(isClear(ad)).toBe(true);
      expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("cdn.flashtalking.com");
      const other = box("https://maps.elsewhere.example/view"); top = other.firstElementChild; await p.pass(1100);
      expect(held(other)).toBe(null);
      other.appendChild(Object.assign(document.createElement("iframe"), { src: "https://cdn.flashtalking.com/small" })); await p.pass(1100);
      expect(held(other)).toBe(null);                                  // a small ad beside a tool that fills the screen
      const player = box("https://cdn.flashtalking.com/3/4/index.html"); player.appendChild(document.createElement("video")); top = player.firstElementChild; await p.pass(1100);
      expect(held(player)).toBe(null);                                 // the page's own player with its ad in it
    } finally { document.elementFromPoint = real; }
  });
  it("leaves a dialog with no close control, and one that names itself a paywall", async () => {
    const p = load(); await p.pass(0);
    const a = offer({ close: false }), b = offer({ cls: "site-paywall" });
    await p.pass(1100);
    expect(held(a)).toBe(null);
    expect(held(b)).toBe(null);
    expect(p.label()).not.toBe("1 popup blocked");
  });
  it("puts an offer back when the person allows it, with the page's own scroll style", async () => {
    const p = load(); await p.pass(0);
    document.documentElement.style.overflow = "hidden";
    const u = offer(); await p.pass(1100);
    p.PV.popupPolicy.allow("watch.example", "site-offer.invalid"); await p.pass(0);
    expect(held(u)).toBe(null);
    expect(u.style.cssText).not.toMatch(/transform/);
    expect(document.documentElement.style.getPropertyPriority("overflow-y")).toBe("");
  });

  // A video the page floats in a corner without sound (2026-11-24, USA Today's docked player): tucked away; with sound it is the
  // person's own and is put back.
  function player() {
    const d = document.createElement("div");
    d.setAttribute("data-box", "190,600,200,140"); d.style.cssText = "position:fixed;right:0;bottom:60px;z-index:5";
    const b = document.createElement("button"); b.setAttribute("aria-label", "Close docked video player"); d.appendChild(b);
    const w = document.createElement("div"); d.appendChild(w);
    const v = document.createElement("video"); v.setAttribute("data-box", "190,628,200,112"); w.appendChild(v);
    const state = { muted: true, paused: false };
    Object.defineProperty(v, "muted", { get: () => state.muted, configurable: true });
    Object.defineProperty(v, "paused", { get: () => state.paused, configurable: true });
    Object.defineProperty(v, "volume", { get: () => 1, configurable: true });
    document.body.appendChild(d);
    return { d, state };
  }
  it("tucks a docked video without sound away, and puts it back when it sounds or leaves its corner", async () => {
    const p = load(); await p.pass(0);
    const { d, state } = player(); await p.pass(1100);
    expect(held(d)).toBe("clear");
    expect(isClear(d)).toBe(true);
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("floating-video.invalid");
    state.muted = false; await p.pass(1100);                          // the person gave it sound
    expect(d.style.cssText).not.toMatch(/transform/);
    state.muted = true; await p.pass(1100);                           // without sound again: tucked away again, counted once
    expect(isClear(d)).toBe(true);
    d.style.position = "static"; await p.pass(1100);                  // back in the article
    expect(d.style.cssText).not.toMatch(/transform/);
    expect(p.PV.popupPolicy.ledger("watch.example").length).toBe(1);
  });
  // B-708, 2026-12-26, nbcnewyork.com on an iPhone: the story's player holds under the header as the page is scrolled, with no close
  // control that says so; JW Player's hidden line of text is no accessibility tool
  it("tucks away a player with no close control that stood in the page and docks on a scroll, and leaves one that was always fixed", async () => {
    const p = load(); await p.pass(0); const y = Object.getOwnPropertyDescriptor(window, "scrollY");
    const { d } = player(); d.querySelector("button").remove(); d.insertAdjacentHTML("beforeend", '<div class="jw-hidden-accessibility">Seek</div>'); d.style.position = "static";
    const always = player().d; always.querySelector("button").remove();
    try {
      await p.pass(1100); expect(held(d)).toBe(null);
      Object.defineProperty(window, "scrollY", { configurable: true, value: 800 }); d.style.position = "fixed";
      await p.pass(1100);
      expect(held(d)).toBe("clear"); expect(held(always)).toBe(null);
      d.style.position = "static"; await p.pass(1100); expect(d.style.cssText).not.toMatch(/transform/);
    } finally { if (y) Object.defineProperty(window, "scrollY", y); else delete window.scrollY; }
  });
  // B-680: the player is a component. The strip docked at the top of the window and the close control are inside the
  // component's own tree; the ad's video is a child of the component, drawn through a slot, beside the title.
  it("tucks away a strip docked by a component, its video drawn through a slot", async () => {
    const p = load(); await p.pass(0);
    p.PV.collectRoots = () => { const out = [document]; document.querySelectorAll("*").forEach((n) => { if (n.shadowRoot) out.push(n.shadowRoot); }); return out; };
    p.PV.parentAcross = (el) => el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
    const host = document.createElement("top-videos"); host.setAttribute("data-box", "10,-500,370,208"); document.body.appendChild(host);
    const sr = host.attachShadow({ mode: "open" });
    const strip = document.createElement("div"); strip.setAttribute("data-box", "0,0,390,116"); strip.style.cssText = "position:fixed;top:0;left:0;z-index:9000";
    const b = document.createElement("button"); b.setAttribute("aria-label", "Close"); strip.appendChild(b);
    const slot = document.createElement("slot"); strip.appendChild(slot);
    const title = document.createElement("span"); title.textContent = "Top Videos"; strip.appendChild(title);
    sr.appendChild(strip);
    const w = document.createElement("div"); host.appendChild(w);
    const v = document.createElement("video"); v.setAttribute("data-box", "0,3,196,110"); w.appendChild(v);
    Object.defineProperty(w, "assignedSlot", { get: () => slot, configurable: true });
    Object.defineProperty(v, "muted", { get: () => true, configurable: true });
    Object.defineProperty(v, "paused", { get: () => false, configurable: true });
    await p.pass(1100);
    expect(strip.getAttribute("data-prism-held")).toBe("clear");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("floating-video.invalid");
  });
  it("leaves a docked video that sounds, and a fixed video with no close control", async () => {
    const p = load(); await p.pass(0);
    const a = player(); a.state.muted = false;
    const b = player(); b.d.querySelector("button").remove();
    await p.pass(1100);
    expect(held(a.d)).toBe(null);
    expect(held(b.d)).toBe(null);
  });

  // A dialog below the top of the stack (2026-11-24, AP News: a marketing dialog with an ad link in it), and what the person opened
  function dialog({ href = "https://ads.example/x", z = "9000" } = {}) {
    const d = document.createElement("div");
    d.setAttribute("role", "dialog"); d.setAttribute("data-box", "0,0,390,0");
    const slab = document.createElement("div"); slab.setAttribute("data-box", "0,0,390,800"); slab.style.cssText = "position:fixed;top:0;left:0;z-index:" + z;
    const b = document.createElement("button"); b.innerHTML = "<span>close dialog</span>"; slab.appendChild(b);
    const a = document.createElement("a"); a.href = href; a.textContent = "See more"; slab.appendChild(a);
    d.appendChild(slab); document.body.appendChild(d);
    return slab;
  }
  it("holds a dialog over the page that leads to another site, at any z-index", async () => {
    const p = load(); await p.pass(0);
    const u = dialog(); await p.pass(1100);
    expect(held(u)).toBe("clear");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("ads.example");
  });
  it("leaves a dialog and an offer the person opened by a click", async () => {
    const p = load(); await p.pass(0);
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const u = dialog(), o = offer(); await p.pass(1100);
    expect(held(u)).toBe(null);
    expect(held(o)).toBe(null);
    await p.pass(5000);                                               // and it stays theirs
    expect(held(u)).toBe(null);
    expect(held(o)).toBe(null);
  });

  // The panel's Preview and Show for a unit held in the page (2026-11-24)
  it("previews a tucked unit small and readable for a few seconds, then tucks it away again", async () => {
    const p = load(); await p.pass(0);
    const u = offer(); await p.pass(1100);
    const speck = u.style.getPropertyValue("transform");
    expect(p.PV.inpageHeld("site-offer.invalid")).toBe(true);
    expect(p.PV.inpagePreview("site-offer.invalid")).toBeTruthy();
    const m = /scale\(([\d.]+)\)/.exec(u.style.getPropertyValue("transform"));
    expect(390 * Number(m[1])).toBeGreaterThan(100);                  // readable, not a speck
    expect(u.style.getPropertyValue("outline")).toMatch(/solid/);
    expect(u.style.getPropertyValue("pointer-events")).toBe("none");  // it takes no press
    await p.pass(1100);                                               // the look once a second leaves the preview alone
    expect(u.style.getPropertyValue("outline")).toMatch(/solid/);
    await p.pass(6000);
    expect(u.style.getPropertyValue("transform")).toBe(speck);
    expect(u.style.getPropertyValue("outline")).toBe("");
    expect(held(u)).toBe("clear");
  });
  // 2026-11-25: with the page scrolled, a browser may place a fixed box's layout origin by the document, so the worked-out move
  // drew the preview off the screen. The unit is measured after the move and put where it was meant to be.
  it("draws the preview and the speck on the screen where the browser's layout place is off by the scroll", async () => {
    const p = load(); await p.pass(0);
    const u = offer();
    const OFF = 1500;                                                  // how far the page has scrolled
    Object.defineProperty(u, "offsetTop", { configurable: true, get: () => OFF });
    u.getBoundingClientRect = function () {                            // a real measure: the fixed box at 0,0, moved by its transform
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\) scale\(([\d.]+)\)/.exec(u.style.getPropertyValue("transform"));
      const tx = m ? Number(m[1]) : 0, ty = m ? Number(m[2]) : 0, k = m ? Number(m[3]) : 1;
      return { left: tx, top: ty, width: 390 * k, height: 800 * k, right: tx + 390 * k, bottom: ty + 800 * k, x: tx, y: ty };
    };
    await p.pass(1100);
    let r = u.getBoundingClientRect();
    expect(r.top).toBeGreaterThan(700); expect(r.bottom).toBeLessThanOrEqual(800);   // the speck under the button, on the screen
    const speck = u.style.getPropertyValue("transform");
    await p.pass(2200);
    expect(u.style.getPropertyValue("transform")).toBe(speck);         // and it is not written again
    const at = p.PV.inpagePreview("site-offer.invalid");
    expect(at).toBeTruthy();
    r = u.getBoundingClientRect();
    expect(r.top).toBeGreaterThanOrEqual(14); expect(r.bottom).toBeLessThan(800);    // the preview in the window
    expect(r.width).toBeGreaterThan(100);
  });
  // 2026-11-25, CNN on an iPhone: the held ad lies in the page's sticky header, and the stories painted over its preview.
  it("lifts the layers a held unit lies in for the time of its preview, and tells a report how the unit lies", async () => {
    const p = load(); await p.pass(0);
    const head = document.createElement("div"); head.setAttribute("data-box", "0,0,390,300"); head.style.cssText = "position:sticky;top:0;z-index:3"; document.body.appendChild(head);
    const f = document.createElement("div"); f.setAttribute("data-box", "0,0,390,60"); f.style.cssText = "position:fixed;top:0"; head.appendChild(f);
    const ad = document.createElement("a"); ad.href = "https://ads.example/x"; ad.setAttribute("data-box", "0,0,390,60"); f.appendChild(ad);
    p.PV.coveredEls = () => [ad]; p.PV.whyFor = () => "slot-selector: [class*='ad-slot']";
    await p.pass(1100);
    expect(held(f)).toBe("clear");
    const diag = p.PV.inpageDiag();
    expect(diag.length).toBe(1); expect(diag[0].mode).toBe("clear"); expect(diag[0].up[0]).toMatch(/sticky/);
    expect(p.PV.inpagePreview("ads.example")).toBeTruthy();
    expect(head.style.getPropertyValue("z-index")).toBe("2147483646");
    p.PV.inpagePreviewEnd();
    expect(head.style.getPropertyValue("z-index")).toBe("3");
  });
  it("shows a held unit for this visit without remembering it", async () => {
    const p = load(); await p.pass(0);
    document.documentElement.style.overflow = "hidden";
    const u = offer(); await p.pass(1100);
    expect(p.PV.inpageShow("site-offer.invalid")).toBe(1);
    expect(held(u)).toBe(null);
    expect(u.style.cssText).not.toMatch(/transform/);
    expect(document.documentElement.style.getPropertyPriority("overflow-y")).toBe("");   // the page's own scroll style is back
    await p.pass(3000);
    expect(held(u)).toBe(null);                                       // not held again on this page
    expect(p.PV.popupPolicy.listAllowed().length).toBe(0);            // and nothing was allowed for later
    expect(p.PV.inpageHeld("site-offer.invalid")).toBe(false);
  });
  // B-644 (2026-11-28, msn.com in Safari on an iPhone): the page's own prompt for its app goes with the App banners setting
  function prompt(words, extra) {
    const d = document.createElement("div"); d.setAttribute("data-box", "0,620,390,180"); d.style.cssText = "position:fixed;bottom:0;left:0;z-index:1000";
    d.innerHTML = '<button aria-label="Close">x</button><p>One tap to get your favourite news.</p><button id="go">' + words + "</button>" + (extra || "");
    document.body.appendChild(d); return d;
  }
  it("tucks the page's own app prompt away when the App banners setting asks, and lists it by its own name", async () => {
    const p = load(); let want = true; p.PV.appBannerWant = () => want; await p.pass(0);
    const d = prompt("Add MSN to Home Screen"); await p.pass(1600);
    expect(held(d)).toBe("clear");
    expect(isClear(d)).toBe(true);
    const row = p.PV.popupPolicy.ledger("watch.example")[0];
    expect(row.dest).toBe("app-prompt.invalid");
    want = false; await p.pass(1600);                                 // the setting switched off: the prompt is the page's again
    expect(held(d)).toBe(null);
    expect(d.style.cssText).not.toMatch(/transform/);
  });
  it("leaves the prompt alone with the setting off, and never takes a header, a menu or a box with other words", async () => {
    const p = load(); p.PV.appBannerWant = () => false; await p.pass(0);
    const d = prompt("Add MSN to Home Screen"); await p.pass(1600);
    expect(held(d)).toBe(null);
    d.remove();
    const q = load(); q.PV.appBannerWant = () => true; await q.pass(0);
    const other = prompt("Subscribe now");
    const bar = prompt("Get the app", '<a href="/a">News</a><a href="/b">Sport</a><a href="/c">Weather</a>');   // a bar of links
    const head = document.createElement("header"); head.setAttribute("data-box", "0,0,390,60"); head.style.cssText = "position:fixed;top:0;left:0"; head.innerHTML = "<a>Open in app</a>"; document.body.appendChild(head);
    await q.pass(1600);
    expect(held(other)).toBe(null); expect(held(bar)).toBe(null); expect(held(head)).toBe(null);
  });
  // B-723 (2026-12-30, x.com in Safari on an iPhone): the prompt is a dialog the size of the window with a small panel in its middle
  function middle(words) {
    const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.setAttribute("data-box", "0,0,390,800"); d.style.cssText = "position:fixed;top:0;left:0;z-index:50";
    d.innerHTML = '<div data-box="0,0,390,800"></div><div data-box="20,257,350,286"><div><div>Get the full app experience</div><div>Unlock more features and see what people are talking about right now.</div></div><div><a id="go" href="https://m.watch.example/someone?launch=true"><span>' + words + '</span></a></div></div><button aria-label="Dismiss" data-box="342,16,32,32"></button>';
    document.body.appendChild(d); return d;
  }
  it("tucks away a prompt drawn as a dialog over the whole window, when the page has its own words behind it", async () => {
    const p = load(); p.PV.appBannerWant = () => true; await p.pass(0);
    Array.from(document.body.children).forEach((x) => x.remove());   // what the tests before left on the page
    const d = middle("Open X"); await p.pass(1600);
    expect(held(d)).toBe(null);                                       // a page of nothing but the box is the page itself
    const text = document.createElement("p"); text.textContent = "A post of the page. ".repeat(20); document.body.appendChild(text);
    await p.pass(1600);
    expect(held(d)).toBe("clear");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("app-prompt.invalid");
    d.remove(); text.remove();
    const q = load(); q.PV.appBannerWant = () => true; await q.pass(0);
    const text2 = document.createElement("p"); text2.textContent = "A post of the page. ".repeat(20); document.body.appendChild(text2);
    const other = middle("Open settings"); other.querySelector("div div div").textContent = "Your account"; await q.pass(1600);
    expect(held(other)).toBe(null);                                   // no words of an app: not a prompt
    other.remove(); text2.remove();
  });
  // B-650 (2026-11-29, reddit.com in Safari on an iPhone): the prompt's button is handed to a sheet component through a slot, the
  // fixed panel is in the component's own tree with a fixed box of the window's size around it, and the page's scroll is stopped
  function sheet(words) {
    const host = document.createElement("div"); host.style.display = "contents";
    const sr = host.attachShadow({ mode: "open" });
    sr.innerHTML = '<div class="dialog" data-box="0,0,390,800" style="position:fixed"><div class="dialog-overlay" data-box="0,0,390,800" style="position:fixed"></div><div class="dialog-panel" data-box="0,480,390,320" style="position:fixed"><slot></slot></div></div>';
    host.innerHTML = '<section data-box="0,490,390,310"><h1>The best of the site is in the app</h1><a id="go" href="https://app.example/get">  <span>          ' + words + '          </span>                                        </a></section>';
    Object.defineProperty(host.querySelector("section"), "assignedSlot", { value: sr.querySelector("slot") });   // the test DOM does not say which slot a child is drawn in
    document.body.appendChild(host); return { host: host, dialog: sr.querySelector(".dialog"), panel: sr.querySelector(".dialog-panel") };
  }
  it("holds the whole sheet of a prompt that is drawn through a slot, and puts the page's scroll back", async () => {
    const p = load(); let want = true; p.PV.appBannerWant = () => want; await p.pass(0);
    document.body.style.overflow = "hidden";
    const s = sheet("Get the Reddit App"); await p.pass(1600);
    expect(held(s.dialog)).toBe("clear");                             // the box around the panel, so its dark ground goes too
    expect(held(s.panel)).toBe(null);
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
    expect(p.PV.popupPolicy.ledger("watch.example")[0].dest).toBe("app-prompt.invalid");
    await p.pass(1600);
    expect(p.PV.popupPolicy.ledger("watch.example").length).toBe(1);  // held once, not once a look
    want = false; await p.pass(1600);
    expect(held(s.dialog)).toBe(null);
    expect(document.body.style.getPropertyPriority("overflow-y")).toBe("");
    document.body.style.overflow = ""; s.host.remove();
  });
  // B-706 (2026-12-26, reddit.com in Safari on an iPhone): the words are beside the button, which says only Open, and its address is an app link
  it("takes a prompt whose button says only Open, by the words beside it or by its address, and leaves an Open that names no app", async () => {
    const p = load(); p.PV.appBannerWant = () => true; await p.pass(0);
    const words = sheet("Open"); words.host.querySelector("h1").textContent = "View in Reddit App";
    await p.pass(1600); expect(held(words.dialog)).toBe("clear"); words.host.remove();
    const link = sheet("Ouvrir"); link.host.querySelector("h1").textContent = "Le meilleur de Reddit"; link.host.querySelector("a").href = "https://reddit.onelink.me/x";
    await p.pass(1600); expect(held(link.dialog)).toBe("clear"); link.host.remove();
    const other = sheet("Open"); other.host.querySelector("h1").textContent = "Your file is ready";
    await p.pass(1600); expect(held(other.dialog)).toBe(null); other.host.remove();
  });
  // B-707 (2026-12-26, nbcnewyork.com in Safari on an iPhone): Branch draws its banner in a frame of its own
  it("takes Branch's app banner by its frame, gives back the room it took at the top, and leaves it with the setting off", async () => {
    const p = load(); let want = false; p.PV.appBannerWant = () => want; await p.pass(0);
    const f = document.createElement("iframe"); f.id = "branch-banner-iframe"; f.style.cssText = "position:fixed;top:0;left:0"; f.setAttribute("data-box", "0,0,390,76"); document.body.appendChild(f);
    document.body.style.marginTop = "76px";
    await p.pass(1600); expect(held(f)).toBe(null);
    want = true; await p.pass(2200);
    expect(held(f)).toBe("clear"); expect(document.body.style.marginTop).toBe("0px");
    want = false; await p.pass(1600);
    expect(held(f)).toBe(null); expect(document.body.style.marginTop).toBe("76px");
    f.remove(); document.body.style.marginTop = "";
  });
  // B-718 (2026-12-28, reuters.com in Safari on an iPhone): Singular's banner at the foot stayed
  it("takes Singular's app banner at the foot by its id", async () => {
    const p = load(); p.PV.appBannerWant = () => true; await p.pass(0);
    const b = document.createElement("div"); b.id = "singular-banner"; b.className = "bottom"; b.style.cssText = "position:fixed;bottom:0;left:0"; b.setAttribute("data-box", "0,753,390,91"); document.body.appendChild(b);
    await p.pass(2200);
    expect(held(b)).toBe("clear");
    b.remove();
  });
  // B-710 (2026-12-26): the known prompts are kept from being drawn while the setting is on, and lifted once taken
  it("keeps a known app sheet unseen from the page's start, takes it, and never leaves a still page under an unseen sheet", async () => {
    const p = load(); p.PV.appBannerWant = () => true; p.PV.parentAcross = (n) => n.parentElement || (n.getRootNode() && n.getRootNode().host) || null; await p.pass(0);
    p.PV.appPrehide(true);
    const css = () => Array.from(document.querySelectorAll("style[data-prism-ui]")).map((s) => s.textContent).join("") + (document.adoptedStyleSheets || []).length;
    expect(css()).toMatch(/xpromo.*visibility:hidden/);
    const s = sheet("Open"); s.host.id = "xpromo-bottom-sheet"; s.host.querySelector("h1").textContent = "View in Reddit App"; s.panel.setAttribute("data-box", "0,800,390,320");   // the panel has not slid in yet
    document.body.style.overflow = "hidden"; document.body.className = "rpl-scroll-lock";
    await p.pass(60);
    expect(held(s.dialog)).toBe("clear"); expect(s.host.hasAttribute("data-prism-app-seen")).toBe(true);
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("auto");
    s.host.remove(); document.body.className = ""; document.body.style.overflow = ""; await p.pass(1100);
    const odd = sheet("Weiter"); odd.host.id = "xpromo-other-sheet"; odd.host.querySelector("h1").textContent = "Neues"; document.body.style.overflow = "hidden";
    await p.pass(3000); expect(held(odd.dialog)).toBe(null); expect(odd.host.hasAttribute("data-prism-app-seen")).toBe(true);
    odd.host.remove(); document.body.style.overflow = "";
    p.PV.appPrehide(false); expect(document.querySelectorAll("style[data-prism-ui]").length).toBe(0);
  });
  // B-651 (2026-11-29): the prompt is looked for the moment the page stops its scroll, not at the next look a second or two on
  it("takes the prompt within half a second of the page stopping its scroll", async () => {
    const p = load(); p.PV.appBannerWant = () => true; await p.pass(0);
    await p.pass(1100);                                               // a look has just been taken
    const s = sheet("Get the Reddit App"); document.body.className = "scroll-lock"; document.body.style.overflow = "hidden";
    await p.pass(500);
    expect(held(s.dialog)).toBe("clear");
    document.body.className = ""; document.body.style.overflow = ""; s.host.remove();
  });
  // B-654 (2026-11-30, msn.com in Firefox as a phone): the button is inside a component and holds only a slot; its words are a
  // child of the component
  it("takes the words of a component for the button inside it that has none of its own", async () => {
    const p = load(); p.PV.appBannerWant = () => true; await p.pass(0);
    const bar = document.createElement("div"); bar.setAttribute("role", "alert"); bar.setAttribute("data-box", "0,625,390,175"); bar.style.cssText = "position:fixed;bottom:0;left:0";
    bar.innerHTML = "<p>One tap to get your news.</p>";
    const comp = document.createElement("fluent-button"); comp.innerHTML = "<p>Add MSN to Home Screen</p>";
    comp.attachShadow({ mode: "open" }).innerHTML = '<button class="control">  <span class="content"><slot></slot></span>  </button>';
    bar.appendChild(comp); document.body.appendChild(bar);
    const had = p.PV.collectRoots; p.PV.collectRoots = () => [document, comp.shadowRoot]; const hadUp = p.PV.parentAcross; p.PV.parentAcross = (n) => n.parentElement || (n.getRootNode() && n.getRootNode().host) || null;   // src/dom.js is not loaded here
    await p.pass(1600);
    expect(held(bar)).toBe("clear");
    p.PV.collectRoots = had; p.PV.parentAcross = hadUp; bar.remove();
  });
  // B-655 (2026-11-30, foxnews.com in Firefox as a phone): the prompt's box carries its own style sheet, longer than its words
  it("does not count a style sheet inside the prompt as its words", async () => {
    const p = load(); p.PV.appBannerWant = () => true; await p.pass(0);
    const bar = document.createElement("div"); bar.setAttribute("data-box", "0,636,390,164"); bar.style.cssText = "position:fixed;bottom:0;left:0";
    bar.innerHTML = "<style>" + ".responsive-wrapper .row { display: flex; } ".repeat(20) + "</style><div><b>News App</b><p>Get the latest in news and more!</p><button>View in App</button><button aria-label='Close'></button></div>";
    document.body.appendChild(bar);
    expect(bar.textContent.length).toBeGreaterThan(400);
    await p.pass(1600);
    expect(held(bar)).toBe("clear");
    bar.remove();
  });
  // B-724 (2026-12-30, cybernews.com desktop): fixed takeover side rails sit in the page's gutters, not over content, and keep their art covers
  it("leaves a fixed ad marked __prismKeepCover covered in place instead of tucking it away as a popup", async () => {
    const p = load(); await p.pass(0);
    const rail = document.createElement("div"); rail.setAttribute("data-box", "10,300,140,400"); rail.style.cssText = "position:fixed;top:300px;left:10px";
    rail.__prismKeepCover = true;
    const link = document.createElement("a"); link.href = "https://ads.example/rail"; link.setAttribute("data-box", "10,300,140,400"); rail.appendChild(link);
    document.body.appendChild(rail);
    p.PV.coveredEls = () => [rail]; p.PV.whyFor = () => "cybernews: a takeover ad slot (aside.a-takeover)";
    await p.pass(1100);
    expect(held(rail)).toBe(null);
    expect(p.PV.popupPolicy.ledger("watch.example").length).toBe(0);
    rail.remove();
  });
});
