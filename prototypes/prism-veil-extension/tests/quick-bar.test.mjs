// The quick bar and the menu (2026-11-25, src/popups-ui.js): one press on the button opens the bar, More opens the menu of two
// tabs, and a site's own answer to a feed switch is shown by a globe (follows the setting for all sites) beside an eye.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", "src", f), "utf8");
const realAttach = Element.prototype.attachShadow;

function load(host, shop) {
  try { window.happyDOM.setURL("https://" + host + "/"); } catch (e) {}
  window.__prismVeilNS = shop ? { promotedHost: () => true } : undefined;   // what src/rules.js says of a site with promoted items
  window.PrismPopups = undefined;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => null });
  Object.defineProperty(document, "pictureInPictureElement", { configurable: true, get: () => null });
  Element.prototype.attachShadow = function () { return realAttach.call(this, { mode: "open" }); };
  window.chrome = {
    storage: { local: { get: (k, cb) => cb({}), set: () => {}, remove: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { onMessage: { addListener: () => {} }, sendMessage: () => {}, getURL: (p) => p },
  };
  (0, eval)(read("core-popups-iso.js"));
  (0, eval)(read("popups-ui.js"));
  const PV = window.__prismVeilNS;
  // what src/report.js gives the button: the settings, the site's own answer, the switch for this site
  PV.uiPrefs = {};
  PV.setUiPref = (k, v) => { PV.uiPrefs[k] = v; };
  PV.veilSite = () => host;
  PV.siteChoice = (k) => { const s = (PV.uiPrefs.siteChoice || {})[host]; return s && typeof s[k] === "boolean" ? s[k] : null; };
  PV.prefAll = (k) => (k === "promotedVeil" ? PV.uiPrefs[k] !== false : !!PV.uiPrefs[k]);
  PV.prefHere = (k) => { const c = PV.siteChoice(k); return c === null ? PV.prefAll(k) : c; };
  PV.setSiteChoice = (k, v) => { const m = Object.assign({}, PV.uiPrefs.siteChoice), mine = Object.assign({}, m[host]); if (typeof v === "boolean") mine[k] = v; else delete mine[k]; if (Object.keys(mine).length) m[host] = mine; else delete m[host]; PV.uiPrefs.siteChoice = m; };
  let off = false;
  PV.veilOff = () => off;
  PV.setVeilOffHere = (v) => { off = !!v; if (PV.onVeilToggle) PV.onVeilToggle(); };
  const root = () => document.querySelector("prism-popup-button").shadowRoot;
  const $ = (sel) => root().querySelector(sel);
  const all = (sel) => [...root().querySelectorAll(sel)];
  return {
    PV, $, all,
    press: (sel) => { const e = typeof sel === "string" ? $(sel) : sel; e.click(); },
    cells: () => all(".qbar .qc").map((c) => c.getAttribute("data-q")),
    rows: () => all(".qrow .l").map((l) => l.textContent),
    block: (url) => document.dispatchEvent(new CustomEvent("prism-popup", { detail: { attempt: { site: host, url }, decision: { action: "intercept", reason: "opened without a click" } } })),
    pass: (ms) => vi.advanceTimersByTimeAsync(ms),
  };
}

describe("the quick bar and the menu", () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ""; });
  afterEach(() => { vi.useRealTimers(); Element.prototype.attachShadow = realAttach; document.querySelectorAll("prism-popup-button").forEach((h) => h.remove()); });

  // Quiet button (2026-12-29): the button stays the circle; a notice glows on the circle and brings no words out
  it("quiet button: stays the circle through a notice, one press opens the bar, and a site may answer for itself", async () => {
    const p = load("news.example"); await p.pass(0);
    const pill = p.$(".pill"), small = () => pill.classList.contains("collapsed");
    expect(small()).toBe(false);
    p.PV.uiPrefs.quietButton = true; p.PV.applyPillQuiet();
    expect(small()).toBe(true);
    p.block("https://ads.example/a"); await p.pass(0);
    expect(pill.classList.contains("glow")).toBe(true);
    expect(small()).toBe(true);                                            // the notice glows; the circle stays
    await p.pass(5000);
    expect(pill.classList.contains("glow")).toBe(false);
    expect(small()).toBe(true);
    p.press(".pill"); await p.pass(0);
    expect(p.cells().length).toBeGreaterThan(0);                           // one press: the bar, not the name first
    expect(small()).toBe(true);
    p.press('[data-q="more"]');
    expect(p.rows()).toContain("Quiet button");
    p.press(p.$('[data-k="quietButton"]:not(.qglb)')); p.PV.applyPillQuiet();
    expect(p.PV.uiPrefs.siteChoice).toEqual({ "news.example": { quietButton: false } });
    expect(small()).toBe(false);                                           // this site answers for itself: the name is back
    p.press('.qglb[data-k="quietButton"]'); p.PV.applyPillQuiet();
    expect(p.PV.uiPrefs.siteChoice).toEqual({});
    expect(small()).toBe(true);
    // a report pick shows its words, because they say how to stop it
    p.PV.onReportPick(true);
    expect(small()).toBe(false);
    p.PV.onReportPick(false);
    expect(small()).toBe(true);
  });

  it("gives its rules as a sheet made in script on a page whose policy leaves the style element with no sheet", async () => {
    const d = Object.getOwnPropertyDescriptor(HTMLStyleElement.prototype, "sheet");
    Object.defineProperty(HTMLStyleElement.prototype, "sheet", { configurable: true, get: () => null });
    try {
      const p = load("news.example"); await p.pass(700);
      const root = document.querySelector("prism-popup-button").shadowRoot;
      expect(root.adoptedStyleSheets.length).toBe(1);   // once, not once a check
      expect(root.adoptedStyleSheets[0].cssRules.length).toBeGreaterThan(20);
    } finally { if (d) Object.defineProperty(HTMLStyleElement.prototype, "sheet", d); else delete HTMLStyleElement.prototype.sheet; }
    const q = load("other.example"); await q.pass(700);
    expect([...document.querySelectorAll("prism-popup-button")].pop().shadowRoot.adoptedStyleSheets.length).toBe(0);   // a page with no such policy: the style element alone
  });
  it("a mouse moves the button with the press held and no wait; a finger that moves at once does not lift it", async () => {
    const p = load("news.example"); await p.pass(0);
    const pill = p.$(".pill"), ev = (ty, type, x, y) => { const e = new Event(ty, { bubbles: true, cancelable: true, composed: true }); Object.assign(e, { pointerType: type, clientX: x, clientY: y, button: 0 }); return e; };
    pill.dispatchEvent(ev("pointerdown", "touch", 400, 700)); window.dispatchEvent(ev("pointermove", "touch", 360, 660));
    expect(pill.classList.contains("moving")).toBe(false);
    window.dispatchEvent(ev("pointerup", "touch", 360, 660));
    expect(p.PV.uiPrefs.pillPos).toBe(undefined);
    pill.dispatchEvent(ev("pointerdown", "mouse", 400, 700)); window.dispatchEvent(ev("pointermove", "mouse", 404, 700));
    expect(pill.classList.contains("moving")).toBe(false);   // a small slip of the hand in a click is no move
    window.dispatchEvent(ev("pointermove", "mouse", 300, 600));
    expect(pill.classList.contains("moving")).toBe(true);
    const sel = ev("selectstart", "mouse", 0, 0); document.dispatchEvent(sel);
    expect(sel.defaultPrevented).toBe(true);
    window.dispatchEvent(ev("pointerup", "mouse", 300, 600));
    expect(pill.classList.contains("moving")).toBe(false);
    expect(typeof p.PV.uiPrefs.pillPos.r).toBe("number");
    pill.click(); await p.pass(0);
    expect(p.$(".qbar")).toBe(null);   // the click that ends the move opens nothing
  });

  it("opens the bar on one press: Reveal, Report, the PRISM switch, More, and Popups in front only when something was stopped", async () => {
    const p = load("news.example"); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    expect(p.cells()).toEqual(["reveal", "report", "prism", "more"]);
    expect(p.all(".qc").map((c) => c.textContent)).toEqual(["Reveal 15 s", "Report", "OnPRISM", "More"]);
    expect(p.$(".qstrip")).toBe(null);   // no feed switches on a plain site
    p.block("https://ads.example/a"); await p.pass(0);
    p.press(".pill"); await p.pass(0); if (!p.$(".qbar")) { p.press(".pill"); await p.pass(0); }
    expect(p.cells()).toEqual(["popups", "reveal", "report", "prism", "more"]);
    expect(p.$('[data-q="popups"] .qbd').textContent).toBe("1");
    p.press('[data-q="popups"]');
    expect(p.all(".qover .qrow .l").map((l) => l.textContent)).toEqual(["ads.example"]);
    expect(p.all(".qover .qmini").map((b) => b.textContent)).toEqual(["Open", "Allow"]);
  });

  // B-587, 2026-11-26, USA Today on an iPhone: the button said 5 over a list of 4, and a row for a unit the page had taken out had Open.
  it("counts the rows of its list, drops a unit the page took out, and has the background open a stopped window", async () => {
    const p = load("news.example"); await p.pass(0);
    const sent = []; window.chrome.runtime.sendMessage = (m, cb) => { sent.push(m); if (cb) cb({ opened: true }); };
    const opened = []; window.open = (u) => { opened.push(u); };
    const inPage = (url) => document.dispatchEvent(new CustomEvent("prism-popup", { detail: { attempt: { site: "news.example", url }, decision: { action: "intercept", reason: "in the page: fixed over the page, an ad (not on a list)" } } }));
    const heldNow = new Set(["unit.example", "gone.example"]); p.PV.inpageHeld = (d) => heldNow.has(d);
    p.block("https://ads.example/a"); p.block("https://ads.example/b");   // one address stopped twice
    inPage("https://unit.example/frame"); inPage("https://gone.example/frame"); await p.pass(0);
    heldNow.delete("gone.example");                                        // the page took that unit out
    p.press(".pill"); await p.pass(0); if (!p.$(".qbar")) { p.press(".pill"); await p.pass(0); }
    expect(p.$('[data-q="popups"] .qbd').textContent).toBe("2");
    p.press('[data-q="popups"]');
    expect(p.all(".qover .qrow .l").map((l) => l.textContent)).toEqual(["ads.example", "unit.example"]);
    expect(p.all(".qover .qmini").map((b) => b.textContent)).toEqual(["Open", "Allow", "Preview", "Allow"]);
    p.press(p.all(".qover .qmini")[0]);
    expect(sent.filter((m) => m.type === "prism-popup-deliberate")).toEqual([{ type: "prism-popup-deliberate", url: "https://ads.example/b", open: true }]);
    expect(opened).toEqual([]);                                            // the background opened it
  });
  it("turns PRISM off and on for this site from the bar", async () => {
    const p = load("news.example"); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    expect(p.$('[data-q="prism"]').getAttribute("aria-checked")).toBe("true");
    p.press('[data-q="prism"]');
    expect(p.PV.veilOff()).toBe(true);
    expect(p.$('[data-q="prism"]').getAttribute("aria-checked")).toBe("false");
    p.press('[data-q="prism"]');
    expect(p.PV.veilOff()).toBe(false);
  });

  // 2026-12-09, an iPhone: a tap on a row low in the All sites list closed the menu, and the same tap worked a moment later
  it("keeps the menu still under a finger: its scroll survives a redraw, a redraw waits for the finger, the page's scroll then closes nothing", async () => {
    const p = load("news.example"); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    p.press('[data-q="more"]');
    p.press(p.all(".qtabs button")[1]);
    const panel = p.$(".panel");
    panel.scrollTop = 120;
    let set = 120; Object.defineProperty(panel, "scrollTop", { configurable: true, get: () => set, set: (v) => { set = v; } });
    p.block("https://ads.example/pop");                                    // the page reports something: the panel is drawn again
    expect(set).toBe(120);                                                 // its scroll is kept
    const before = p.$(".qrow");
    panel.dispatchEvent(new Event("pointerdown"));
    p.block("https://ads.example/pop2");
    expect(p.$(".qrow")).toBe(before);                                     // not drawn while the finger is down
    window.scrollY = 300; document.dispatchEvent(new Event("scroll"));       // the panel's scroll ran on into the page's
    panel.dispatchEvent(new Event("pointerup"));
    expect(p.$(".panel")).toBe(panel);                                     // still open
    await p.pass(400);
    expect(p.$(".qrow")).not.toBe(before);                                 // drawn once the finger is up
    window.scrollY = 0;
  });
  it("opens the menu from More: two tabs, the site's rows, the seven groups, Share PRISM and Rate PRISM for all sites, and a page a tap in that writes its setting", async () => {
    const p = load("news.example"); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    p.press('[data-q="more"]');
    expect(p.all(".qtabs button").map((b) => b.textContent)).toEqual(["This site", "All sites"]);
    expect(p.$(".qhead b").textContent).toBe("news.example");
    expect(p.rows()).toEqual(["Popups", "PRISM button", "Quiet button"]);
    p.press(p.all(".qtabs button")[1]);
    expect(p.rows()).toEqual(["Video ads", "Live TV", "Feeds", "Source ratings", "Pictures", "Popups", "More", "Share PRISM", "Rate PRISM"]);
    p.press(p.all(".qrow.go")[0]);
    expect(p.$(".qhead b").textContent).toBe("Video ads");
    p.press(p.all(".qseg")[0].querySelectorAll("button")[1]);
    expect(p.PV.uiPrefs.breakLook).toBe("mute");
    p.press(".qback");
    expect(p.rows().length).toBe(9);
    p.press(p.all(".qrow.go")[6]);
    expect(p.rows()).toEqual(["Small view", "Button glow", "Quiet button", "Rule updates", "Ads covered", "Log"]);
    // the glow's sample is the control: a press changes it in place
    expect(p.$(".qglow").getAttribute("data-glow")).toBe("normal");
    p.press(".qglow");
    expect(p.PV.uiPrefs.ringGlow).toBe("strong");
    expect(p.$(".qglow").getAttribute("data-glow")).toBe("strong");
    p.press(".qglow");
    expect(p.PV.uiPrefs.ringGlow).toBe(undefined);
    // what a cover shows: photos, black or frosted
    p.press(".qback"); p.press(p.all(".qrow.go")[4]);
    expect([...p.all(".qseg")[0].querySelectorAll("button")].map((x) => x.textContent)).toEqual(["Photos", "Black", "Frosted"]);
    p.press(p.all(".qseg")[0].querySelectorAll("button")[2]);
    expect(p.PV.uiPrefs.coverLook).toBe("frosted");
    p.press(p.all(".qseg")[0].querySelectorAll("button")[0]);
    expect(p.PV.uiPrefs.coverLook).toBe(undefined);
  });

  it("gives App banners its row under This site on every site on an iPhone, with no tag for Safari's banner in the page (B-699)", async () => {
    const ua = Object.getOwnPropertyDescriptor(navigator, "userAgent");
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/27.2 Mobile/15E148 Safari/604.1" });
    try {
      const p = load("www.reddit.com", true); await p.pass(0);
      p.press(".pill"); await p.pass(0); p.press('[data-q="more"]');
      expect(p.rows()).toEqual(["Paid promotions", "App banners", "Popups", "PRISM button", "Quiet button"]);
      p.press('.qeye[data-k="appBannerHide"]');
      expect(p.PV.uiPrefs.siteChoice).toEqual({ "www.reddit.com": { appBannerHide: true } });
    } finally { if (ua) Object.defineProperty(navigator, "userAgent", ua); else delete navigator.userAgent; }
  });

  it("gives a site with promoted items its row under This site, and puts nothing over the quick bar for it", async () => {
    const p = load("www.walmart.com", true); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    expect(p.all(".qchip").length).toBe(0);                            // the quick bar is as it was: nothing is added to it
    p.press('[data-q="more"]');
    expect(p.rows()).toEqual(["Paid promotions", "Popups", "PRISM button", "Quiet button"]);
    const e = () => p.$('.qeye[data-k="promotedVeil"]');
    expect(e().getAttribute("data-hidden")).toBe("1");
    p.press(e());
    expect(p.PV.uiPrefs.siteChoice).toEqual({ "www.walmart.com": { promotedVeil: false } });
    expect(e().getAttribute("data-hidden")).toBe("0");
    p.press('.qglb[data-k="promotedVeil"]');
    expect(p.PV.uiPrefs.siteChoice).toEqual({});                       // back to the setting for all sites: no answer is kept
    p.PV.uiPrefs.promotedVeil = false; p.press('.qglb[data-k="promotedVeil"]');
    expect(e().getAttribute("data-hidden")).toBe("0");                 // the setting for all sites, switched off, shows through
  });
  it("has no row for promoted items on a site with no rule for them", async () => {
    const p = load("www.example.com"); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    p.press('[data-q="more"]');
    expect(p.rows()).toEqual(["Popups", "PRISM button", "Quiet button"]);
  });

  it("shows a site's own answer: the globe lit and the eye greyed while the site follows all sites, the globe out and the eye lit once the site answers", async () => {
    const p = load("www.facebook.com"); await p.pass(0);
    p.PV.uiPrefs.aiVeil = true;
    p.press(".pill"); await p.pass(0);
    expect(p.all(".qchip").length).toBe(0); expect(p.$(".qstrip")).toBe(null);   // no switches over the bar (2026-11-28)
    expect(p.cells()).toEqual(["reveal", "report", "prism", "more"]);
    p.press('[data-q="more"]');
    expect(p.rows()).toEqual(["Suggested", "AI-made", "Popups", "PRISM button", "Quiet button"]);
    const g = () => p.$('.qglb[data-k="aiVeil"]'), e = () => p.$('.qeye[data-k="aiVeil"]');
    expect(g().classList.contains("on")).toBe(true);
    expect(e().classList.contains("dim")).toBe(true);
    expect(e().getAttribute("data-hidden")).toBe("1");                 // the greyed eye shows the setting for all sites
    p.press(e());
    expect(p.PV.uiPrefs.siteChoice).toEqual({ "www.facebook.com": { aiVeil: false } });
    expect(g().classList.contains("on")).toBe(false);
    expect(e().classList.contains("own")).toBe(true);
    expect(e().getAttribute("data-hidden")).toBe("0");
    p.press(g());
    expect(p.PV.uiPrefs.siteChoice).toEqual({});
    expect(g().classList.contains("on")).toBe(true);
    expect(e().getAttribute("data-hidden")).toBe("1");
  });

  // 30-day Quiet button suggestion (2026-12-30): shown once inside the open panel after 30 days of use
  it("quiet button hint: waits 30 days, shows once in the open panel, and Turn on enables Quiet button", async () => {
    const DAY = 86400 * 1000;
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    const p = load("news.example"); await p.pass(0);
    // Before 30 days: no hint
    p.PV.uiPrefs.firstUsedAt = Date.now() - 29 * DAY;
    p.press(".pill"); await p.pass(0);
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
    expect(p.cells()).toEqual(["reveal", "report", "prism", "more"]);
    p.press(".pill"); await p.pass(0);                                     // close panel

    // At 30 days: never shown while panel is closed, shown once panel opens
    p.PV.uiPrefs.firstUsedAt = Date.now() - 30 * DAY;
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
    p.press(".pill"); await p.pass(0);
    expect(p.$('[data-q="quiet-hint"]')).not.toBe(null);
    expect(p.cells()).toEqual(["reveal", "report", "prism", "more"]);

    // Turn on: enables Quiet button, collapses button to circle, dismisses permanently
    p.press('[data-q="quiet-on"]'); await p.pass(0);
    expect(p.PV.uiPrefs.quietButton).toBe(true);
    expect(p.PV.uiPrefs.quietHintDone).toBe(true);
    expect(p.$(".pill").classList.contains("collapsed")).toBe(true);
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
  });

  it("quiet button hint: Keep as is dismisses permanently without turning Quiet button on", async () => {
    const DAY = 86400 * 1000;
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    const p = load("news.example"); await p.pass(0);
    p.PV.uiPrefs.firstUsedAt = Date.now() - 35 * DAY;
    p.press(".pill"); await p.pass(0);
    expect(p.$('[data-q="quiet-hint"]')).not.toBe(null);
    p.press('[data-q="quiet-keep"]'); await p.pass(0);
    expect(p.PV.uiPrefs.quietButton).toBe(undefined);
    expect(p.PV.uiPrefs.quietHintDone).toBe(true);
    expect(p.$(".pill").classList.contains("collapsed")).toBe(false);
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
    // Reopening the panel does not show it again
    p.press(".pill"); await p.pass(0);
    p.press(".pill"); await p.pass(0);
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
  });

  it("quiet button hint: manual switch in More marks the hint done so it never prompts later", async () => {
    const DAY = 86400 * 1000;
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    const p = load("news.example"); await p.pass(0);
    p.PV.uiPrefs.firstUsedAt = Date.now() - 35 * DAY;
    p.press(".pill"); await p.pass(0);
    p.press('[data-q="more"]');
    p.press(p.all(".qtabs button")[1]);
    p.press(p.all(".qrow.go")[6]);                                         // More -> Quiet button
    const quietSw = () => p.all(".qrow").find((r) => r.querySelector(".l")?.textContent === "Quiet button").querySelector(".qsw");
    p.press(quietSw());                                                    // turn on
    expect(p.PV.uiPrefs.quietButton).toBe(true);
    expect(p.PV.uiPrefs.quietHintDone).toBe(true);
    p.press(quietSw());                                                    // turn back off
    expect(p.PV.uiPrefs.quietButton).toBe(undefined);
    p.press(".pill"); await p.pass(0);                                     // close
    p.press(".pill"); await p.pass(0);                                     // reopen bar
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
  });

  it("quiet button hint: hides while the Popups list is open over the bar", async () => {
    const DAY = 86400 * 1000;
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    const p = load("news.example"); await p.pass(0);
    p.PV.uiPrefs.firstUsedAt = Date.now() - 35 * DAY;
    p.block("https://ads.example/a"); await p.pass(0);
    p.press(".pill"); await p.pass(0); if (!p.$(".qbar")) { p.press(".pill"); await p.pass(0); }
    expect(p.$('[data-q="quiet-hint"]')).not.toBe(null);
    p.press('[data-q="popups"]');
    expect(p.$('[data-q="quiet-hint"]')).toBe(null);
    expect(p.all(".qover .qrow .l").map((l) => l.textContent)).toEqual(["ads.example"]);
  });

  it("shows Open for a (blank) row only when it has a real blob/data address, and always shows Allow", async () => {
    const p = load("portal.example"); await p.pass(0);
    p.block(""); await p.pass(0);
    p.press(".pill"); await p.pass(0); if (!p.$(".qbar")) { p.press(".pill"); await p.pass(0); }
    p.press('[data-q="popups"]');
    expect(p.all(".qover .qrow .l").map((l) => l.textContent)).toEqual(["(blank)"]);
    expect(p.all(".qover .qmini").map((b) => b.textContent)).toEqual(["Allow"]);
    p.block("blob:https://portal.example/pdf-1"); await p.pass(0);
    expect(p.all(".qover .qmini").map((b) => b.textContent)).toEqual(["Open", "Allow"]);
  });
});
