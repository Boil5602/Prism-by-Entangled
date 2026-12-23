/*
  Sound under a display cover. A covered ad's video is muted, and the mute holds while the look under the cover is open:
  the look lets the picture out, never the sound (B-681).
*/
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadVeil } from "./harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const R = (x, y, w, h) => `data-rect="${x},${y},${w},${h}"`;

function loadWithCovers() {
  const PV = loadVeil({ host: "example.com" });
  PV.pickArt = () => "chrome-extension://test/art/a.jpg";
  PV.artOnto = (el, url) => { el.style.backgroundImage = "url('" + url + "')"; };
  (0, eval)(readFileSync(join(here, "..", "src", "covers.js"), "utf8"));
  return PV;
}

describe("sound under a display cover", () => {
  it("keeps a covered video muted while the look is open, on its events and on each pass", () => {
    const PV = loadWithCovers();
    document.body.innerHTML = `<ins class="adsbygoogle" id="s1" ${R(0, 0, 300, 250)}><video id="v" ${R(0, 0, 300, 250)}></video></ins>`;
    const ad = document.getElementById("s1"), v = document.getElementById("v");
    PV.sweep();
    expect(PV.veils.size).toBe(1);
    expect(v.muted).toBe(true);

    PV.veils.get(ad).__lookOn = true;
    v.muted = false;                                  // the page starts the ad again with its sound on
    v.dispatchEvent(new Event("playing"));
    expect(v.muted).toBe(true);
    v.muted = false;                                  // or unmutes it with no event PRISM hears
    PV.sweep();
    expect(v.muted).toBe(true);

    PV.veils.get(ad).__lookOn = false;
    ad.remove(); PV.sweep();                          // the cover goes: the video has the sound state it came with
    expect(v.muted).toBe(false);
  });
});
