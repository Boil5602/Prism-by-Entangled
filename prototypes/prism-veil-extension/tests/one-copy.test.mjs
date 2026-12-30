/*
  One copy of the scripts a page (B-614, src/main.js): Safari starts an updated extension's scripts in a page that is already
  open and leaves the old copy running, so three updates gave one page three PRISM buttons. A copy that reads another copy's
  mark on the page's root stands down: its covers and its own button go, and it idles.
*/
import { describe, it, expect, vi, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadVeil } from "./harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", "src", f), "utf8");

// The scripts start timers of their own. Each is stopped when this file ends: one that fires after the page is gone throws, and the
// run ends as failed with every test passed (2026-12-26, about one run in six).
const timers = [], real = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval };
["setTimeout", "setInterval"].forEach((k) => { globalThis[k] = function () { const id = real[k].apply(this, arguments); timers.push(id); return id; }; });
afterAll(() => { Object.assign(globalThis, real); timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); });

let sent = [], listeners = [];
function start() {
  const PV = loadVeil({ host: "example.com" });
  window.__prismVeil = false; sent = []; listeners = [];
  window.chrome = {
    runtime: { id: "test", getManifest: () => ({ version: "0.0.0" }), getURL: (p) => "chrome-extension://test/" + p, onMessage: { addListener: (f) => listeners.push(f) }, sendMessage: (m) => { sent.push(m); } },
    storage: { local: { get: (k, cb) => { if (cb) cb({}); }, set: () => {}, remove: () => {} }, onChanged: { addListener: () => {} } },
  };
  (0, eval)(read("covers.js"));
  (0, eval)(read("report.js"));
  (0, eval)(read("main.js"));
  return PV;
}
const root = () => document.documentElement;
const tell = (msg, sender) => listeners.forEach((f) => f(msg, sender || {}, () => {}));

describe("one copy of the scripts a page", () => {
  it("writes no mark as it starts, and says nothing to the background where no other copy was there", () => {
    root().removeAttribute("data-prism-copy");
    const PV = start();
    expect(root().getAttribute("data-prism-copy")).toBe(null);            // 2026-12-29: nothing with a fixed name is left on the page
    expect(PV.__copy).toMatch(/^[a-z0-9]{6,}$/);
    expect(sent.filter((m) => m.type === "pv:copy-hello")).toEqual([]);
    expect(PV.suppressed()).toBe(false);
  });
  it("learns of a copy already there with no mark on the page, and tells the background", () => {
    root().removeAttribute("data-prism-copy");
    const first = start(), id1 = first.__copy;
    const second = start();
    expect(second.__copy).not.toBe(id1);
    const hello = sent.filter((m) => m.type === "pv:copy-hello");
    expect(hello.length).toBe(1);
    expect(hello[0].copy).toBe(second.__copy);
    expect(root().getAttribute("data-prism-copy")).toBe(null);
  });
  it("tells the background when it starts in a page that carries another copy's mark", () => {
    root().setAttribute("data-prism-copy", "oldcopy1");
    start();
    const hello = sent.filter((m) => m.type === "pv:copy-hello");
    expect(hello.length).toBe(1);
    expect(hello[0].copy).toBe(root().getAttribute("data-prism-copy"));
    expect(typeof hello[0].start).toBe("number");
    root().removeAttribute("data-prism-copy");
  });
  it("is not switched off by anything the page can do: a mark written on the root, or the message sent from a tab", () => {
    root().removeAttribute("data-prism-copy");
    const PV = start();
    let removed = 0; PV.removePill = () => { removed++; };
    root().setAttribute("data-prism-copy", "madeup12");
    expect(PV.suppressed()).toBe(false);
    tell({ type: "pv:copy-newer", copy: "madeup12", at: Date.now() + 5 }, { tab: { id: 3 } });   // not from the background
    expect(PV.suppressed()).toBe(false);
    expect(removed).toBe(0);
    root().removeAttribute("data-prism-copy");
  });
  it("stands down when the background tells it of a copy that started after it, and not for an older copy or for itself", () => {
    root().removeAttribute("data-prism-copy");
    const PV = start();
    let removed = 0; PV.removePill = () => { removed++; };
    const newer = document.createElement("prism-popup-button"); root().appendChild(newer);
    tell({ type: "pv:copy-newer", copy: "oldercopy", at: Date.now() - 60000 });
    tell({ type: "pv:copy-newer", copy: PV.__copy, at: Date.now() + 5 });
    expect(PV.suppressed()).toBe(false);
    tell({ type: "pv:copy-newer", copy: "newercopy", at: Date.now() + 5 });
    expect(PV.suppressed()).toBe(true);
    expect(removed).toBe(1);
    expect(newer.isConnected).toBe(true);
    expect(PV.suppressed()).toBe(true);   // and it stays down
    expect(removed).toBe(1);
    newer.remove(); root().removeAttribute("data-prism-copy");
  });
  it("stands down by itself when another copy's mark is there and its own link to the extension is dead, and only then (B-687)", () => {
    vi.useFakeTimers();
    try {
      root().removeAttribute("data-prism-copy");
      let PV = start(); root().setAttribute("data-prism-copy", "newercopy");
      window.chrome.runtime.sendMessage = (m, cb) => { sent.push(m); if (m.type === "pv:ping" && cb) cb({ ok: true }); };   // the link works: a page wrote the mark
      for (let i = 0; i < 20; i++) { expect(PV.suppressed()).toBe(false); vi.advanceTimersByTime(1200); }
      expect(sent.filter((m) => m.type === "pv:ping").length).toBe(1);   // and it is not asked again for a minute
      root().removeAttribute("data-prism-copy");
      PV = start(); let removed = 0; PV.removePill = () => { removed++; };
      for (let i = 0; i < 20; i++) { expect(PV.suppressed()).toBe(false); vi.advanceTimersByTime(1200); }   // no answer, but no other copy's mark: goes on
      root().setAttribute("data-prism-copy", "newercopy");
      expect(PV.suppressed()).toBe(false); vi.advanceTimersByTime(6100); expect(PV.suppressed()).toBe(false);   // one question unanswered
      let late = null; window.chrome.runtime.sendMessage = (m, cb) => { if (m.type === "pv:ping") late = cb; };
      vi.advanceTimersByTime(6100); expect(PV.suppressed()).toBe(true); expect(PV.suppressed()).toBe(true); expect(removed).toBe(1);
      vi.advanceTimersByTime(31000); PV.suppressed(); late({ ok: true }); expect(PV.suppressed()).toBe(false);   // an answer brings it back
    } finally { vi.useRealTimers(); root().removeAttribute("data-prism-copy"); }
  });
  it("stands down when the answer to its own question names a copy that started after it, and at once when the browser refuses the question (B-701)", () => {
    vi.useFakeTimers();
    try {
      root().removeAttribute("data-prism-copy");
      let PV = start(), at = Date.now() - 60000; root().setAttribute("data-prism-copy", "othercopy");
      window.chrome.runtime.sendMessage = (m, cb) => { if (m.type === "pv:ping" && cb) cb({ ok: true, copy: "othercopy", at }); };
      PV.suppressed(); expect(PV.suppressed()).toBe(false);                 // an older one
      at = Date.now() + 5; vi.advanceTimersByTime(61000); PV.suppressed(); expect(PV.suppressed()).toBe(true);
      root().removeAttribute("data-prism-copy");
      PV = start(); root().setAttribute("data-prism-copy", "newercopy");
      window.chrome.runtime.sendMessage = () => { throw new Error("Extension context invalidated."); };
      expect(PV.suppressed()).toBe(false);
      vi.advanceTimersByTime(1100); expect(PV.suppressed()).toBe(true);
      window.chrome.runtime.sendMessage = (m, cb) => { if (cb) cb({ ok: true }); }; vi.advanceTimersByTime(31000);
      PV.suppressed(); expect(PV.suppressed()).toBe(false);                 // the link is back
    } finally { vi.useRealTimers(); root().removeAttribute("data-prism-copy"); }
  });
  it("the background names the last copy that said hello, to the same frame of the same page only (B-701)", async () => {
    const vm = await import("node:vm"), fs = [], kept = {};
    const deep = () => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : deep()), apply: () => undefined });
    const rest = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : deep()) });
    const chrome = rest({ runtime: rest({ onMessage: { addListener: (f) => fs.push(f) }, lastError: undefined }),
      storage: { local: deep(), onChanged: deep(), session: { get: (k, cb) => cb({ [k]: kept[k] }), set: (o, cb) => { Object.assign(kept, o); if (cb) cb(); } } } });
    try { vm.runInContext(readFileSync(join(here, "..", "bg.js"), "utf8"), vm.createContext({ chrome, setTimeout, clearTimeout, Promise, console: { log() {}, warn() {}, error() {} }, fetch: async () => ({ ok: false }), self: {} })); } catch { /* only the listener matters here */ }
    const say = (m, s) => { let out; fs.forEach((f) => f(m, s, (r) => { if (out === undefined) out = r; })); return out; };
    const from = (tab, frameId, documentId) => ({ tab: { id: tab }, frameId, documentId });
    say({ type: "pv:copy-hello", copy: "newcopy1", start: 500 }, from(7, 0, "D1"));
    expect(say({ type: "pv:ping" }, from(7, 0, "D1"))).toEqual({ ok: true, copy: "newcopy1", at: 500 });
    say({ type: "pv:copy-hello", copy: "nodoc123", start: 900 }, from(9, 0));   // a browser that names no document: nothing is kept
    expect(say({ type: "pv:ping" }, from(9, 0))).toEqual({ ok: true });
    [from(7, 0, "D2"), from(7, 3, "D1"), from(8, 0, "D1"), from(7, 0)].forEach((s) => expect(say({ type: "pv:ping" }, s)).toEqual({ ok: true }));
  });
  it("does not step aside for a page that writes the mark and holds the thread (B-687)", () => {
    vi.useFakeTimers();
    try {
      root().removeAttribute("data-prism-copy");
      const PV = start(); root().setAttribute("data-prism-copy", "madeup12");
      for (let i = 0; i < 6; i++) {
        expect(PV.suppressed()).toBe(false);
        vi.setSystemTime(Date.now() + 9000);   // the thread was held: the clock comes late, the answer still waits
        vi.advanceTimersByTime(6100);
      }
      expect(PV.suppressed()).toBe(false);
    } finally { vi.useRealTimers(); root().removeAttribute("data-prism-copy"); }
  });
  it("sends nothing once the report was discarded, also while the players' addresses are being asked for (B-687)", () => {
    vi.useFakeTimers();
    try {
      root().removeAttribute("data-prism-copy");
      const PV = start(); let ask = null, traces = null;
      window.chrome.runtime.sendMessage = (m, cb) => { sent.push(m); if (m.type === "prism-report-consent") ask = cb; if (m.type === "prism-frame-traces-get") traces = cb; };
      const open = (full) => {
        PV.__offerSend({ site: "example.com", target: { tag: "IMG" }, chain: [], diag: {} }, "{}", "Report");
        const b = Array.from(document.querySelectorAll("[data-prism-ui] button")).find((x) => /Send/.test(x.textContent)), form = b.parentElement.parentElement;
        const box = form.querySelector('input[type="checkbox"]'); if (box) box.checked = full;
        b.click(); return form;
      };
      open(false).remove(); ask({ need: false }); vi.advanceTimersByTime(20000);
      const form = open(true); ask({ need: false }); expect(typeof traces).toBe("function"); form.remove(); traces({}); vi.advanceTimersByTime(20000);
      expect(sent.filter((m) => m.type === "prism-report-send")).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it("closes the report's window on a press outside it, never on one that began in it or beside it, and puts the keyboard away first (B-703)", () => {
    vi.useFakeTimers();
    try {
      root().removeAttribute("data-prism-copy");
      const PV = start();
      const open = () => {
        PV.__offerSend({ site: "example.com", target: { tag: "IMG" }, chain: [], diag: {} }, "{}", "Report"); vi.advanceTimersByTime(10);
        const send = Array.from(document.querySelectorAll("[data-prism-ui] button")).filter((x) => /Send/.test(x.textContent)).pop(), form = send.parentElement.parentElement;
        form.getBoundingClientRect = () => ({ left: 12, top: 400, right: 332, bottom: 600, width: 320, height: 200 });
        return { form, scrim: form.previousElementSibling, note: form.querySelector("input[type='text']") };
      };
      const down = (el, x, y) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y }));
      const click = (el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      let w = open();
      down(w.form, 100, 500); click(w.scrim); expect(w.form.isConnected).toBe(true);    // the window moved under the finger
      down(w.scrim, 100, 615); click(w.scrim); expect(w.form.isConnected).toBe(true);   // just under it
      w.note.focus(); down(w.scrim, 100, 50); click(w.scrim); expect(w.form.isConnected).toBe(true);
      expect(document.activeElement).not.toBe(w.note);                                  // that press put the keyboard away
      vi.advanceTimersByTime(120000); expect(w.form.isConnected).toBe(true);            // a window in use does not close by itself
      down(w.scrim, 100, 50); click(w.scrim); expect(w.form.isConnected).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it("keeps the page's listeners off the fields of the report window, and leaves the page's own events alone (B-706)", () => {
    root().removeAttribute("data-prism-copy");
    const PV = start(); const got = [];
    const types = ["pointerdown", "mousedown", "click", "focusin", "keydown", "touchstart"], refuse = (e) => { got.push(e.type); e.preventDefault(); };
    types.forEach((t) => document.addEventListener(t, refuse, true));      // a page with a sheet open: it refuses everything beside it
    try {
      PV.__offerSend({ site: "example.com", target: { tag: "IMG" }, chain: [], diag: {} }, "{}", "Report");
      const form = Array.from(document.querySelectorAll("[data-prism-ui] button")).filter((x) => /Send/.test(x.textContent)).pop().parentElement.parentElement;
      const note = form.querySelector("input[type='text']"), full = form.querySelector("input[type='checkbox']");
      const send = (el, t) => { const e = new Event(t, { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
      types.forEach((t) => { expect(send(note, t)).toBe(false); if (t !== "click") expect(send(full, t)).toBe(false); });
      full.click(); expect(full.checked).toBe(true);
      expect(got).toEqual([]);
      expect(send(document.body, "mousedown")).toBe(true);                 // the page's own
      form.remove();
      expect(send(document.body, "keydown")).toBe(true);
    } finally { types.forEach((t) => document.removeEventListener(t, refuse, true)); }
  });
  it("keeps the report in its window when a send gets no answer or fails, and sends it on the next press (B-687)", () => {
    vi.useFakeTimers();
    try {
      root().removeAttribute("data-prism-copy");
      const PV = start(); let mode = "dead";
      window.chrome.runtime.sendMessage = (m, cb) => {
        sent.push(m); if (mode === "dead" || !cb) return;
        if (m.type === "prism-report-consent") cb({ need: false });
        if (m.type === "prism-report-send") cb(mode === "net" ? { ok: false, error: "network" } : { ok: true });
      };
      PV.__offerSend({ site: "example.com", target: { tag: "IMG" }, chain: [], diag: {} }, "{}", "Report");
      const btn = () => Array.from(document.querySelectorAll("[data-prism-ui] button")).find((b) => /Send|Try/.test(b.textContent));
      btn().click(); expect(btn().textContent).toBe("Sending\u2026");
      vi.advanceTimersByTime(5100); expect(btn().textContent).toBe("Try again"); expect(btn().disabled).toBe(false);
      expect(btn().parentElement.parentElement.textContent).toMatch(/Not sent[.].*still here/);
      mode = "net"; btn().click(); expect(btn().parentElement.parentElement.textContent).toMatch(/Not sent \(network\)/);
      mode = "ok"; btn().click(); expect(btn()).toBeUndefined();
      expect(sent.filter((m) => m.type === "prism-report-send").length).toBe(2);
    } finally { vi.useRealTimers(); }
  });
});
