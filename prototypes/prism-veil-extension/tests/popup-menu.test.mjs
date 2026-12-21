// A link opened from the browser's own menu (right-click, "Open link in new tab" / "in new window") is the person's ask however long
// the menu stayed up (2026-11-10: a new window to another site closed as it opened, because the press was older than a plain click's
// 1.5 s). The page side (src/popups-ui.js) answers the backstop's question; these tests drive that answer with a clock of their own.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, "..", "src", f), "utf8");

function load() {
  let now = 1_000_000;
  const listeners = {}, onMessage = [];
  class Clock extends Date { static now() { return now; } }
  const quiet = () => undefined;
  const sandbox = {
    Date: Clock, Promise, JSON, Object, String, Array, Math, URL, console: { log: quiet, warn: quiet, error: quiet },
    setTimeout: quiet, clearTimeout: quiet, setInterval: quiet, clearInterval: quiet,
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    location: { hostname: "news.example", href: "https://news.example/" },
    document: { body: null, addEventListener: quiet, dispatchEvent: quiet },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    matchMedia: () => ({ matches: false }),
    chrome: {
      storage: { local: { get: (k, cb) => cb && cb({}), set: quiet, remove: quiet }, onChanged: { addListener: quiet } },
      runtime: { onMessage: { addListener: (fn) => onMessage.push(fn) }, sendMessage: quiet, getURL: (p) => p },
    },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext("var window = this, top = this;", ctx);
  const api = { reading: null, selected: "" };
  sandbox.getSelection = () => api.selected || "";
  sandbox.__prismPress = { read: () => api.reading || { names: "", bare: false, plain: false } };
  vm.runInContext(read("core-popups-iso.js"), ctx);
  vm.runInContext(read("popups-ui.js"), ctx);
  const link = (href) => ({ href, matches: (s) => s === "a[href]", closest: () => null });
  const fire = (type, a, more) => (listeners[type] || []).forEach((fn) => fn(Object.assign({ type, target: a || { closest: () => null }, composedPath: () => (a ? [a] : []), button: 0 }, more || {})));
  const ask = (url) => { let out; onMessage.forEach((fn) => fn({ type: "prism-popup-evaluate", url, tabId: 5 }, {}, (d) => { out = d; })); return out; };
  const rightClick = (a) => { fire("pointerdown", a, { button: 2 }); fire("mousedown", a, { button: 2 }); fire("contextmenu", a, { button: 2, isTrusted: true }); };
  return Object.assign(api, { link, fire, ask, rightClick, wait: (ms) => { now += ms; } });
}

describe("a link opened from the browser's own menu", () => {
  it("is allowed to another site long after the right-click, where a tab with no press behind it is not", () => {
    const p = load();
    p.wait(20000);
    expect(p.ask("https://other.example/story").action).toBe("intercept");
    p.rightClick(p.link("https://other.example/story"));
    p.wait(20000);
    expect(p.ask("https://other.example/story")).toEqual({ action: "allow", reason: "you opened the link from its menu" });
  });
  it("covers that link's own address only, and one open", () => {
    const p = load();
    p.rightClick(p.link("https://other.example/story#top"));
    p.wait(5000);
    expect(p.ask("https://ads.example/pop").action).toBe("intercept");
    expect(p.ask("https://other.example/story").action).toBe("allow");
    expect(p.ask("https://other.example/story").action).toBe("intercept");
  });
  it("ends at the person's next press on the page, and after two minutes", () => {
    const p = load();
    p.rightClick(p.link("https://other.example/story"));
    p.wait(5000);
    p.fire("pointerdown", null);
    p.wait(5000);
    expect(p.ask("https://other.example/story").action).toBe("intercept");
    p.rightClick(p.link("https://other.example/story"));
    p.wait(121000);
    expect(p.ask("https://other.example/story").action).toBe("intercept");
  });
  it("is not given by a right-click that was not on a link", () => {
    const p = load();
    p.rightClick(p.link("https://other.example/story"));
    p.rightClick(null);
    p.wait(5000);
    expect(p.ask("https://other.example/story").action).toBe("intercept");
  });
  it("the new-tab check reads the press as the hook does: the pressed thing's text and a link with no address count (2026-12-06)", () => {
    const p = load();
    // a card with no address that shows its site: its tab opens, a tab to another site does not
    p.reading = { names: " paper.co.uk A headline", bare: false, plain: false };
    p.fire("pointerdown", null);
    expect(p.ask("https://www.paper.co.uk/a/1").action).toBe("allow");
    p.fire("pointerdown", null);
    expect(p.ask("https://ads.example.net/land").action).toBe("intercept");
    // a link with no address of its own: its one tab opens
    p.reading = { names: " Read more here", bare: true, plain: false };
    p.fire("pointerdown", null);
    expect(p.ask("https://store.example.com/detail/abc")).toEqual({ action: "allow", reason: "you pressed a link" });
    // and not once the press is old
    p.wait(6000);
    expect(p.ask("https://store.example.com/detail/abc").action).toBe("intercept");
  });
  it("follows a link the page rewrote after the menu opened", () => {
    const p = load();
    const a = p.link("https://other.example/story");
    p.rightClick(a);
    a.href = "https://news.example/out?to=other.example%2Fstory";
    p.wait(5000);
    expect(p.ask("https://news.example/out?to=other.example%2Fstory").action).toBe("allow");
  });
  it("a search for the words selected at the right-click opens, with any search engine, once, and nothing else does (B-678)", () => {
    const p = load();
    const pick = (words) => { p.selected = words; p.rightClick(null); p.wait(20000); };
    pick("  Quillhaven  Courier ");
    expect(p.ask("https://ads.example/pop?id=77").action).toBe("intercept");
    expect(p.ask("https://ads.example/pop?q=Quillhaven+Courier+deals").action).toBe("intercept");
    expect(p.ask("https://www.google.com/search?q=Quillhaven+Courier&client=firefox")).toEqual({ action: "allow", reason: "you searched for the selected words" });
    expect(p.ask("https://www.google.com/search?q=Quillhaven+Courier").action).toBe("intercept");   // one open
    pick("Quillhaven Courier");
    expect(p.ask("https://duckduckgo.com/?q=quillhaven%20courier").action).toBe("allow");
    // a long selection the browser cut short
    pick("the quick brown fox jumps over the lazy dog and runs on");
    expect(p.ask("https://www.google.com/search?q=the+quick").action).toBe("intercept");
    expect(p.ask("https://www.google.com/search?q=the+quick+brown+fox+jumps+over+the+lazy").action).toBe("allow");
  });
  it("needs the person's own menu: a selection alone, a menu event a script made, a later press and two minutes all end it (B-678)", () => {
    const p = load();
    const url = "https://www.google.com/search?q=Quillhaven+Courier";
    p.selected = "Quillhaven Courier";
    p.wait(20000);
    expect(p.ask(url).action).toBe("intercept");
    p.fire("contextmenu", null, { button: 2, isTrusted: false });
    expect(p.ask(url).action).toBe("intercept");
    p.rightClick(null); p.wait(5000); p.fire("pointerdown", null); p.wait(5000);
    expect(p.ask(url).action).toBe("intercept");
    p.rightClick(null); p.wait(121000);
    expect(p.ask(url).action).toBe("intercept");
    // words a script selects after the menu opened are not the search
    p.selected = "first words"; p.rightClick(null); p.selected = "Quillhaven Courier"; p.wait(5000);
    expect(p.ask(url).action).toBe("intercept");
  });
});
