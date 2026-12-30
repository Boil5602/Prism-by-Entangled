// Masking (third-party services policy, rule 7, 2026-12-29): the attributes PRISM writes on a page have no fixed name. src/dom.js
// gives each name for this load of the page (PV.A); every other file asks it. This file runs with the names masked, as a store
// install does; the other tests run with the old fixed names (tests/setup.mjs).
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadVeil } from "./harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", "src", f), "utf8");
const R = (x, y, w, h) => `data-rect="${x},${y},${w},${h}"`;
// the names the page-world scripts share with the extension's world, and the readouts of a development install: not masked yet
const FIXED = ["ad", "adpod", "adrem", "ytv", "ytv-seen", "version", "live-picture", "live-text", "splice", "share-error", "copy", "names"];

describe("masked names", () => {
  beforeEach(() => { window.__prismPlainNames = false; });
  afterEach(() => { window.__prismPlainNames = true; });
  afterAll(() => { window.__prismPlainNames = true; });

  it("gives each name as data- and five to nine letters, the same within a load and another at the next", () => {
    const PV = loadVeil({ host: "www.example.com" });
    const a = PV.A("veil"), b = PV.A("ui");
    expect(a).toMatch(/^data-[a-z]{5,9}$/); expect(b).toMatch(/^data-[a-z]{5,9}$/);
    expect(a).not.toBe(b);
    expect(PV.A("veil")).toBe(a);
    expect(a).not.toMatch(/prism/);
    const PV2 = loadVeil({ host: "www.example.com" });
    expect(PV2.A("veil")).not.toBe(a);
  });
  it("gives the button's element a name of the load, and the page's own world keeps no PrismPopups", () => {
    const PV = loadVeil({ host: "www.example.com" });
    const t = PV.TAG();
    expect(t).toMatch(/^[a-z]{3,6}-[a-z]{3,6}$/);
    expect(t).not.toMatch(/prism/);
    expect(PV.TAG()).toBe(t);
    expect(loadVeil({ host: "www.example.com" }).TAG()).not.toBe(t);
    // the page-world scripts: the popup core is handed over on a name that is taken away, and the SDK hook leaves no flag
    const root = join(here, "..");
    delete window.PrismPopups; delete window.__prismPopupHook; delete window.__prismImaHook;
    (0, eval)(readFileSync(join(root, "src", "core-popups.js"), "utf8"));
    expect(typeof window.PrismPopups).toBe("object");
    (0, eval)(readFileSync(join(root, "popup-hook.js"), "utf8"));
    expect("PrismPopups" in window).toBe(false);
    (0, eval)(readFileSync(join(root, "ima-hook.js"), "utf8"));
    expect("__prismAdActive" in window).toBe(false);
  });
  it("covers an ad with nothing on the page that carries PRISM's name in an attribute", () => {
    const PV = loadVeil({ host: "www.example.com", width: 1600, height: 900 });
    (0, eval)(read("covers.js"));
    document.body.innerHTML = `<div class="ad-unit" id="u" ${R(300, 100, 300, 250)}></div>`;
    PV.videoAdBreak = () => {}; PV.vidVeil = () => null; PV.pickArt = () => "data:,"; PV.artOnto = undefined;
    PV.sweep();
    const cover = document.querySelector("[" + PV.A("why") + "]");
    expect(cover).not.toBeNull();
    expect(cover.hasAttribute(PV.A("veil"))).toBe(true);
    // what the attributes say names nothing either: the reason is kept on the cover in this world, the mark is a word of this load
    expect(cover.getAttribute(PV.A("why"))).toBe("1");
    expect(PV.coverWhyOf(cover)).toMatch(/^slot-selector/);
    expect(cover.getAttribute(PV.A("own"))).not.toBe("test");
    PV.recordError("a line of the trace");
    expect(document.documentElement.hasAttribute(PV.A("errors"))).toBe(false);
    expect(PV.__errs).toMatch(/a line of the trace/);
    const named = [...document.querySelectorAll("*")].flatMap((e) => [...e.attributes].map((x) => x.name)).filter((n) => /prism/i.test(n));
    expect(named).toEqual([]);
    expect(document.querySelector("[data-prism-veil],[data-prism-why],[data-prism-ui]")).toBeNull();
    cover.remove();
  });
  it("no file writes a masked name out: each asks PV.A", () => {
    const left = [];
    for (const f of readdirSync(join(here, "..", "src")).filter((x) => x.endsWith(".js") && x !== "ytv-cues.js")) {
      read(f).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).split("\n").forEach((line, i) => {   // block comments blanked, the lines kept
        const code = line.replace(/\/\/.*$/, "");
        for (const m of code.matchAll(/data-prism-([a-z0-9]+(?:-[a-z0-9]+)*)/g)) {
          if (FIXED.includes(m[1])) continue;
          if (/return "data-prism-" \+ k|v = "data-prism-" \+ k/.test(code)) continue;   // the fixed names of a test
          left.push(f + ":" + (i + 1) + " " + m[0]);
        }
      });
    }
    expect(left).toEqual([]);
  });
});
