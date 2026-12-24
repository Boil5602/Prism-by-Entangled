/*
  One copy of the scripts a page (B-614, src/main.js): Safari starts an updated extension's scripts in a page that is already
  open and leaves the old copy running, so three updates gave one page three PRISM buttons. A copy that reads another copy's
  mark on the page's root stands down: its covers and its own button go, and it idles.
*/
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadVeil } from "./harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", "src", f), "utf8");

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
  it("writes its mark as it starts, and says nothing to the background where no other copy was there", () => {
    root().removeAttribute("data-prism-copy");
    const PV = start();
    expect(root().getAttribute("data-prism-copy")).toMatch(/^[a-z0-9]{6,}$/);
    expect(sent.filter((m) => m.type === "pv:copy-hello")).toEqual([]);
    expect(PV.suppressed()).toBe(false);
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
    tell({ type: "pv:copy-newer", copy: root().getAttribute("data-prism-copy"), at: Date.now() + 5 });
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
