import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// The main-world hook, end to end under happy-dom: window.open returns a stub
// for an intercepted attempt (nothing opens), reports it over a DOM event,
// and lets a click-consistent open through to the real window.open.
const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", f), "utf8");

function loadHook() {
  window.__prismPopupHook = undefined;
  window.PrismPopups = undefined;
  (0, eval)(read("src/core-popups.js") + ";window.PrismPopups = PrismPopups;");
  const opened = [];
  window.open = function (url, name) { opened.push({ url: String(url), name }); return { real: true }; };
  (0, eval)(read("src/press.js"));
  (0, eval)(read("popup-hook.js"));
  const reports = [];
  document.addEventListener("prism-popup", (e) => reports.push(e.detail));
  return { opened, reports };
}
function setHost(host) { try { window.happyDOM.setURL("https://" + host + "/page"); } catch (e) {} }

describe("popup hook (main world)", () => {
  beforeEach(() => { document.body.innerHTML = ""; setHost("shop.com"); });

  it("intercepts an open with no gesture: stub window, one report, nothing opened", () => {
    const { opened, reports } = loadHook();
    const w = window.open("https://tracker.example/land");
    expect(opened).toEqual([]);
    expect(w.closed).toBe(false);
    expect(typeof w.focus).toBe("function");
    w.close(); expect(w.closed).toBe(true);
    expect(reports.length).toBe(1);
    expect(reports[0].attempt).toEqual({ site: "shop.com", url: "https://tracker.example/land" });
    expect(reports[0].decision).toEqual({ action: "intercept", reason: "opened without a click" });
  });

  it("lets a click-consistent open through and intercepts the burst after it", () => {
    const { opened, reports } = loadHook();
    document.body.innerHTML = `<a id="l" href="https://shop.com/help">help</a>`;
    const a = document.getElementById("l");
    a.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    const w1 = window.open("https://shop.com/help", "_blank");
    expect(w1).toEqual({ real: true });
    expect(opened).toEqual([{ url: "https://shop.com/help", name: "_blank" }]);
    // a second window from the same click is a burst
    const w2 = window.open("https://shop.com/help");
    expect(w2.real).toBeUndefined();
    expect(reports.at(-1).decision.reason).toMatch(/^burst/);
  });

  it("a press still counts after a second while the browser holds it as active, and not after that", () => {
    const { opened, reports } = loadHook();
    document.body.innerHTML = `<a id="l" href="https://partner.example/offer">help</a>`;
    const a = document.getElementById("l"), real = Date.now;
    let held = true;
    Object.defineProperty(navigator, "userActivation", { value: { get isActive() { return held; } }, configurable: true });
    try {
      a.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      const t0 = real();
      Date.now = () => t0 + 3000;
      expect(window.open("https://partner.example/offer", "_blank")).toEqual({ real: true });
      a.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      const t1 = Date.now();
      held = false; Date.now = () => t1 + 3000;
      expect(window.open("https://partner.example/offer", "_blank").real).toBeUndefined();
      a.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      const t2 = Date.now();
      held = true; Date.now = () => t2 + 9000;
      expect(window.open("https://partner.example/offer", "_blank").real).toBeUndefined();
      expect(opened.length).toBe(1);
    } finally { Date.now = real; delete navigator.userActivation; }
  });

  it("intercepts gesture laundering (click on shop.com opens elsewhere) and resolves relative URLs", () => {
    const { opened, reports } = loadHook();
    document.body.innerHTML = `<a id="l" href="https://shop.com/help">help</a>`;
    document.getElementById("l").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    window.open("https://ads.example/pop");
    expect(opened).toEqual([]);
    expect(reports[0].decision.reason).toBe("unknown destination");
    window.open("/local");
    expect(reports[1].attempt.url).toBe("https://shop.com/local");
  });

  it("a press on a link card that shows the site's name opens that site, and no other (2026-11-23)", () => {
    const { opened, reports } = loadHook();
    document.body.innerHTML = '<div role="link" id="card"><img alt=""><span id="dom">PAPER.CO.UK</span><span>A headline</span></div>';
    document.getElementById("dom").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.open("https://www.paper.co.uk/a/1");
    expect(opened.map((o) => o.url)).toEqual(["https://www.paper.co.uk/a/1"]);
    // a link with an address of its own that names the site in its text opens that site, and no other
    document.body.innerHTML = '<a href="https://social.example/out" id="card2"><span id="dom2">PAPER.CO.UK</span></a>';
    document.getElementById("dom2").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.open("https://ads.example.net/land");
    expect(opened.length).toBe(1);
    expect(reports[0].decision.reason).toBe("unknown destination");
    // a name the person cannot see is no name: in an attribute, in a hidden piece, in a clear one
    document.body.innerHTML = '<a href="https://shop.com/next" id="trick" title="ads.example.net" data-go="https://ads.example.net/"><span id="shown">Next page</span><span style="display:none">ads.example.net</span><span style="opacity:0">ads.example.net</span><span style="font-size:1px">ads.example.net</span></a><div id="big">' + "x".repeat(400) + " paper.co.uk</div>";
    document.getElementById("shown").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.open("https://ads.example.net/land");
    expect(opened.length).toBe(1);
    // a press on something that is no link says nothing, whatever names lie in it
    document.getElementById("big").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.open("https://www.paper.co.uk/a/2");
    expect(opened.length).toBe(1);
  });

  it("an address the page wrapped onto two lines still names its site (B-539, 2026-11-23)", () => {
    const { opened } = loadHook();
    document.body.innerHTML = '<div><span role="link" id="w"></span><span role="link" id="o"></span></div>';
    document.getElementById("w").textContent = "https://store.example.\ncom/detail/abc";
    document.getElementById("o").textContent = "Read more\nhere";
    document.getElementById("w").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://store.example.com/detail/abc");
    expect(opened.map((o) => o.url)).toEqual(["https://store.example.com/detail/abc"]);
  });

  it("a control whose spoken name says the site opens that site, and no other (2026-12-05)", () => {
    const { opened, reports } = loadHook();
    document.body.innerHTML = '<div role="button" aria-label="See on Instagram sticker" id="st"></div><div role="button" aria-label="Play" id="pl"></div>';
    document.getElementById("st").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://www.instagram.com/reel/abc/");
    expect(opened.map((o) => o.url)).toEqual(["https://www.instagram.com/reel/abc/"]);
    document.getElementById("st").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://ads.example.net/land");
    document.getElementById("pl").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://www.instagram.com/reel/abc/");
    expect(opened.length).toBe(1);
    expect(reports.map((r) => r.decision.reason)).toEqual(["unknown destination", "unknown destination"]);
  });

  it("a link with no address of its own opens the one window its press asks for; a second window, and a link with no text, do not (2026-12-05)", () => {
    const { opened, reports } = loadHook();
    document.body.innerHTML = '<div><span role="link" id="o">Read more here</span><span role="link" id="cut"><span>https://www.exam</span><span>ple.org/a-long-add</span></span><span role="link" id="none" aria-label="Open the offer"><img alt=""></span><a href="https://shop.com/next" role="link" id="has">Next</a></div>';
    document.getElementById("o").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://store.example.com/detail/abc");
    expect(opened.map((o) => o.url)).toEqual(["https://store.example.com/detail/abc"]);
    window.open("https://ads.example.net/land");   // a second window from the same press
    expect(opened.length).toBe(1);
    expect(reports[0].decision.reason).toMatch(/^burst/);
    document.getElementById("none").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://ads.example.net/land");   // a link that shows no text
    expect(opened.length).toBe(1);
    document.getElementById("has").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://ads.example.net/land");   // a link with an address of its own is held to it
    expect(opened.length).toBe(1);
  });

  it("a thing with no link mark whose spoken name is an address, or that is marked to be pressed and shows the site, opens that site, and no other (2026-12-06)", () => {
    const { opened, reports } = loadHook();
    // the build of a comment's link and its card in Facebook's phone layout, from a report
    document.body.innerHTML = '<div id="comment"><div aria-label="https://www.paper.co.uk/en/article/this-is-a-long-one" data-focusable="true"><span class="f2 a" data-action-id="32694" id="lk">paper.co/3xYz</span></div>'
      + '<div data-action-id="32685" id="card"><div><img alt="" id="pic"></div><div><span>paper.co.uk</span></div></div>'
      + '<div data-action-id="32673" id="like"><span>Like</span></div><div id="plain"><span id="txt">paper.co.uk is a paper</span></div></div>';
    document.getElementById("lk").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://www.paper.co.uk/en/article/this-is-a-long-one?x=1");
    document.getElementById("pic").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://www.paper.co.uk/en/article/this-is-a-long-one?x=2");
    expect(opened.length).toBe(2);
    // held to the site that is named: another site is stopped from the same things
    document.getElementById("lk").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://ads.example.net/land");
    document.getElementById("pic").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://ads.example.net/land");
    // a pressable thing that names no site, and text that is no control, open nothing
    document.getElementById("like").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://www.paper.co.uk/a");
    document.getElementById("txt").dispatchEvent(new Event("touchstart", { bubbles: true }));
    window.open("https://www.paper.co.uk/a");
    expect(opened.length).toBe(2);
    expect(reports.map((r) => r.decision.reason)).toEqual(["unknown destination", "unknown destination", "unknown destination", "unknown destination"]);
  });

  it("a blank window a press asked for is judged when the page gives it its address (2026-12-06)", () => {
    vi.useFakeTimers();
    try {
      const { opened, reports } = loadHook();
      document.body.innerHTML = '<span role="link" id="o">Read more here</span><button id="b">Go</button>';
      // a link pressed: the blank window is not opened; the address, when it comes, is, and the window is the real one
      document.getElementById("o").dispatchEvent(new Event("touchstart", { bubbles: true }));
      const w = window.open("", "_blank");
      expect(opened).toEqual([]);
      expect(reports).toEqual([]);
      w.location.href = "https://store.example.com/detail/abc";
      expect(opened).toEqual([{ url: "https://store.example.com/detail/abc", name: "_blank" }]);
      vi.advanceTimersByTime(5000);
      expect(reports).toEqual([]);
      // a button that names nothing: the address is stopped, and listed as itself (not as a blank window)
      document.getElementById("b").dispatchEvent(new Event("touchstart", { bubbles: true }));
      const w2 = window.open("about:blank");
      w2.location = "https://ads.example.net/land";
      expect(opened.length).toBe(1);
      expect(reports.length).toBe(1);
      expect(reports[0].attempt.url).toBe("https://ads.example.net/land");
      expect(reports[0].decision.reason).toBe("unknown destination");
      // no address in 4 s: counted as the blank window it was, once
      document.getElementById("o").dispatchEvent(new Event("touchstart", { bubbles: true }));
      const w3 = window.open("");
      vi.advanceTimersByTime(4100);
      expect(reports.length).toBe(2);
      expect(reports[1].decision.reason).toBe("blank window (bounce)");
      w3.close();
      expect(reports.length).toBe(2);
      // no press: a blank window is stopped at once, as before, and an address given to it opens nothing
      vi.advanceTimersByTime(6000);
      const w4 = window.open("");
      expect(reports.length).toBe(3);
      w4.location.href = "https://store.example.com/detail/abc";
      expect(opened.length).toBe(1);
    } finally { vi.useRealTimers(); }
  });

  it("the isolated world's copy of the press reading is the same file", () => {
    expect(read("src/press-iso.js")).toBe(read("src/press.js"));
  });

  it("honors a policy snapshot pushed from the UI: allowed destinations open for real", () => {
    const { opened } = loadHook();
    const state = { global: "intercept", sites: { "shop.com": { allowed: { "checkout.example.com": { since: "2026-08-27T00:00:00Z" } } } } };
    document.dispatchEvent(new CustomEvent("prism-popup-policy", { detail: { state: JSON.stringify(state) } }));
    const w = window.open("https://checkout.example.com/x");
    expect(w).toEqual({ real: true });
    expect(opened.length).toBe(1);
  });

  it("honors Allow on (blank) for blank/PDF windows and passes late blob/PDF addresses through lateWindow (2026-12-30)", () => {
    vi.useFakeTimers();
    try {
      const { opened, reports } = loadHook();
      document.body.innerHTML = '<button id="pdf">View PDF</button>';
      // Before Allow: late data:application/pdf opens automatically; late blob: is reported with its blob URL
      document.getElementById("pdf").dispatchEvent(new Event("touchstart", { bubbles: true }));
      const w1 = window.open("", "_blank");
      w1.location.href = "data:application/pdf;base64,JVBERi0=";
      expect(opened).toEqual([{ url: "data:application/pdf;base64,JVBERi0=", name: "_blank" }]);
      expect(reports).toEqual([]);

      document.getElementById("pdf").dispatchEvent(new Event("touchstart", { bubbles: true }));
      const w2 = window.open("", "_blank");
      w2.location.href = "blob:https://shop.com/pdf-123";
      expect(opened.length).toBe(1);
      expect(reports.length).toBe(1);
      expect(reports[0].attempt.url).toBe("blob:https://shop.com/pdf-123");

      // After Allow on (blank): blank window opens natively immediately
      const state = { global: "intercept", sites: { "shop.com": { allowed: { "(blank)": { since: "2026-12-30T00:00:00Z" } } } } };
      document.dispatchEvent(new CustomEvent("prism-popup-policy", { detail: { state: JSON.stringify(state) } }));
      document.getElementById("pdf").dispatchEvent(new Event("touchstart", { bubbles: true }));
      const w3 = window.open("", "pdfWin");
      expect(w3).toEqual({ real: true });
      expect(opened[1]).toEqual({ url: "", name: "pdfWin" });
    } finally { vi.useRealTimers(); }
  });

  it("wraps a same-origin frame's open() too (the popunder trick: createElement(iframe) -> contentWindow.open)", () => {
    const { opened, reports } = loadHook();
    const f = document.createElement("iframe");
    document.body.appendChild(f);
    const w = f.contentWindow;
    if (!w) return; // environment without frame windows: nothing to assert
    const fakeNative = () => ({ real: true });
    // simulate the frame's own native open, then let the hook wrap it on access
    let stub;
    try { w.open = fakeNative; } catch (e) { return; }
    delete w.__prismPopupHook;
    const w2 = f.contentWindow;   // access again: the getter wraps
    stub = w2.open("https://ay267.com/?rb=x");
    expect(opened).toEqual([]);
    expect(stub && stub.closed).toBe(false);
    expect(reports.at(-1).attempt.url).toBe("https://ay267.com/?rb=x");
    expect(reports.at(-1).decision.action).toBe("intercept");
  });

});
