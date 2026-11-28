import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", f), "utf8");

// The isolated-world guard: input aimed at the PRISM button never reaches
// page listeners, yet the element inside the closed shadow root still gets it.
describe("popup guard (isolated world, document_start)", () => {
  it("stops page capture listeners and routes the event to the inner element", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS;
    const seen = [];
    document.addEventListener("mousedown", () => seen.push("page saw mousedown"), true);
    document.addEventListener("click", () => seen.push("page saw click"), true);
    document.body.innerHTML = "";
    const host = document.createElement("prism-popup-button");
    const root = host.attachShadow({ mode: "closed" });
    const btn = document.createElement("button"); btn.type = "button"; root.appendChild(btn);
    document.body.appendChild(host);
    PV.uiPick = () => btn;   // what popups-ui provides (elementFromPoint inside the root)
    let inner = 0; btn.addEventListener("click", () => inner++);
    btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    expect(seen).toEqual([]);
    expect(inner).toBe(1);
  });
  it("leaves form controls to their native activation (no second click)", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS;
    document.body.innerHTML = "";
    const host = document.createElement("prism-popup-button");
    const root = host.attachShadow({ mode: "closed" });
    const cb = document.createElement("input"); cb.type = "checkbox"; root.appendChild(cb);
    document.body.appendChild(host);
    PV.uiPick = () => cb;
    let clicks = 0; cb.addEventListener("click", () => clicks++);
    cb.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    expect(clicks).toBe(0);   // the trusted click was stopped before the target; no synthetic one added
  });
  it("does not touch events outside the button", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const seen = [];
    document.addEventListener("click", () => seen.push("page"), true);
    document.body.innerHTML = "<button id='b'>x</button>";
    document.getElementById("b").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(seen).toEqual(["page"]);
  });
  it("claims a click by coordinates when a site paints an invisible layer over the button", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS;
    const seen = [];
    document.addEventListener("click", () => seen.push("page saw click"), true);
    document.body.innerHTML = "<div id='catcher'></div>";
    const host = document.createElement("prism-popup-button");
    const root = host.attachShadow({ mode: "closed" });
    const pillEl = document.createElement("div"); root.appendChild(pillEl);
    document.body.appendChild(host);
    let inner = 0; pillEl.addEventListener("click", () => inner++);
    PV.uiHit = (e) => e.clientX >= 2400 && e.clientY >= 1150;   // "inside the pill"
    PV.uiPick = () => pillEl;
    // the trusted click lands on the site's catcher, not on our host
    document.getElementById("catcher").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 2505, clientY: 1190 }));
    expect(seen).toEqual([]);
    expect(inner).toBe(1);
    // a checkbox claimed by coordinates DOES get the synthetic click (it never received the real one)
    const cb = document.createElement("input"); cb.type = "checkbox"; root.appendChild(cb);
    let cbClicks = 0; cb.addEventListener("click", () => cbClicks++);
    PV.uiPick = () => cb;
    document.getElementById("catcher").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 2505, clientY: 1190 }));
    expect(cbClicks).toBe(1);
    PV.uiPick = () => pillEl;
    // a click elsewhere is untouched
    document.getElementById("catcher").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10 }));
    expect(seen).toEqual(["page saw click"]);
  });
  // on an iPhone (2026-11-22): the tap that closed the PRISM panel also opened the link under it
  it("while the PRISM panel is open, a press off it closes the panel and never reaches the page or its link", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS;
    const seen = [];
    document.addEventListener("pointerdown", () => seen.push("page pointerdown"), true);
    document.addEventListener("click", () => seen.push("page click"), true);
    document.body.innerHTML = "<a id='l' href='https://elsewhere.example/'>link</a>";
    let open = true, closed = 0;
    PV.panelIsOpen = () => open;
    PV.panelClose = () => { open = false; closed++; };
    PV.uiHit = () => false;
    const l = document.getElementById("l");
    l.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 300 }));
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 100, clientY: 300 });
    l.dispatchEvent(click);
    expect(seen).toEqual([]);
    expect(click.defaultPrevented).toBe(true);
    expect(closed).toBe(1);
    // the panel is closed: the next press is the page's
    const next = new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 100, clientY: 300 });
    next.preventDefault = next.preventDefault.bind(next);
    document.body.dispatchEvent(next);
    expect(seen).toEqual(["page click"]);
    expect(next.defaultPrevented).toBe(false);
  });
  // aether.ist on an iPhone (2026-11-22): the page's own clear catcher over everything took the report's tap
  it("while a report pick is on, takes every press for the pick before the page sees it", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS;
    const seen = [], picks = [];
    document.addEventListener("pointerdown", () => seen.push("page pointerdown"), true);
    document.addEventListener("click", () => seen.push("page click"), true);
    document.body.innerHTML = "<div id='catcher'></div>";
    let on = true;
    PV.inReportPick = () => on;
    PV.reportPickPress = (x, y) => { picks.push([x, y]); on = false; };
    const c = document.getElementById("catcher");
    c.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 760 }));
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 300, clientY: 760 });
    c.dispatchEvent(click);
    expect(seen).toEqual([]);
    expect(click.defaultPrevented).toBe(true);
    expect(picks).toEqual([[300, 760]]);
    // the pick is over: presses reach the page again
    c.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 300, clientY: 760 }));
    expect(seen).toEqual(["page click"]);
  });
});
describe("press shield (B-626)", () => {
  it("a press under way at a panel close is stopped with its click, the clear layer is kept until then, the next press reaches the page", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS;
    document.body.innerHTML = "<a id='l' href='#x'>link</a>";
    const a = document.getElementById("l"), seen = [];
    ["touchend", "pointerup", "click"].forEach((t) => document.addEventListener(t, () => seen.push(t)));
    const layer = document.createElement("div"); document.body.appendChild(layer);
    const ev = (t) => a.dispatchEvent(new Event(t, { bubbles: true, cancelable: true }));
    expect(PV.pressShield()).toBe(false);          // no press going on: nothing to take
    ev("touchstart");
    expect(PV.pressShield(layer)).toBe(true);      // the panel closes under a finger that is down
    expect(layer.isConnected).toBe(true);
    ev("touchend");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true }); a.dispatchEvent(click);
    expect(seen).toEqual([]);
    expect(click.defaultPrevented).toBe(true);
    expect(layer.isConnected).toBe(false);         // the press's click came: the layer is gone
    ev("touchstart"); ev("touchend"); a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(seen).toEqual(["touchend", "click"]);   // the next press is the page's
    const spare = document.createElement("div"); document.body.appendChild(spare);
    return new Promise((r) => setTimeout(r, 400)).then(() => { PV.pressShield(spare); expect(spare.isConnected).toBe(false); });   // long after a lift: removed at once
  });
});
describe("the tick at a long press", () => {
  it("the click that turns the unseen switch is stopped before any page listener", () => {
    window.__prismVeilNS = {};
    (0, eval)(read("src/popups-guard.js"));
    const PV = window.__prismVeilNS, seen = [];
    document.addEventListener("click", () => seen.push("page click"), true);
    const h = document.createElement("div"), sr = h.attachShadow({ mode: "closed" });
    const lb = document.createElement("label"), inp = document.createElement("input"); inp.type = "checkbox"; lb.appendChild(inp); sr.appendChild(lb);
    document.documentElement.appendChild(h);
    PV.__buzz = true; lb.click(); PV.__buzz = false;
    expect(seen).toEqual([]);
    // (a browser turns the switch all the same: stopping a click does not stop its default; the test DOM does not model that)
    h.remove();
  });
});
