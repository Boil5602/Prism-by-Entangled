import { describe, expect, it } from "vitest";
import { MorphCoalescer, PopupPolicy, aggregateLedger, allowSentence, allowedSentence, popupHost } from "../src/popups.js";
import type { StoreDriver } from "../src/drivers.js";

function memStore(): StoreDriver & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => { data.set(k, v); } };
}
const T0 = Date.parse("2026-08-27T12:00:00Z");

describe("automatic tier", () => {
  it("allows a popup that matches the human's click (same URL or origin)", () => {
    const p = new PopupPolicy(null);
    expect(p.evaluate({ site: "shop.com", url: "https://shop.com/help", gesture: { url: "https://shop.com/help", windowsThisGesture: 1 } }).action).toBe("allow");
    expect(p.evaluate({ site: "shop.com", url: "https://shop.com/other", gesture: { url: "https://shop.com/help", windowsThisGesture: 1 } }).reason).toBe("matches your click");
  });
  it("intercepts gesture laundering: click on X opens unrelated Y", () => {
    const p = new PopupPolicy(null);
    const d = p.evaluate({ site: "shop.com", url: "https://tracker.example/land", gesture: { url: "https://shop.com/help", windowsThisGesture: 1 } });
    expect(d).toEqual({ action: "intercept", reason: "unknown destination" });
  });
  it("opens the one window of a press on a link with no address of its own, after the lists and the burst rule (2026-12-05)", () => {
    const p = new PopupPolicy(null, { listMatch: (h) => (h === "ads.example.net" ? "a list" : null) });
    expect(p.evaluate({ site: "social.example", url: "https://short.example/x1", gesture: { names: "see this", bare: true, windowsThisGesture: 1 } })).toEqual({ action: "allow", reason: "you pressed a link" });
    expect(p.evaluate({ site: "social.example", url: "https://short.example/x1", gesture: { names: "see this", bare: true, windowsThisGesture: 2 } }).action).toBe("intercept");
    expect(p.evaluate({ site: "social.example", url: "https://ads.example.net/land", gesture: { names: "see this", bare: true, windowsThisGesture: 1 } }).action).toBe("intercept");
    expect(p.evaluate({ site: "social.example", url: "https://short.example/x1", gesture: { names: "see this", windowsThisGesture: 1 } }).action).toBe("intercept");
  });
  it("opens the site the pressed link names: its own site, a redirect link's destination, a link card's text (2026-11-23)", () => {
    const p = new PopupPolicy(null);
    const ok = { action: "allow", reason: "the link you pressed names this site" };
    // the link's own site, another host of it
    expect(p.evaluate({ site: "social.example", url: "https://news.example.org/story", gesture: { url: "https://www.example.org/story", windowsThisGesture: 1 } })).toEqual(ok);
    // a redirect link that carries the destination
    expect(p.evaluate({ site: "social.example", url: "https://www.paper.co.uk/a/1", gesture: { url: "https://l.social.example/l.php?u=https%3A%2F%2Fwww.paper.co.uk%2Fa%2F1&h=x", windowsThisGesture: 1 } })).toEqual(ok);
    // a link card with no address of its own that shows the site's name
    expect(p.evaluate({ site: "social.example", url: "https://www.paper.co.uk/a/1", gesture: { url: "", names: " PAPER.CO.UK A headline here", windowsThisGesture: 1 } })).toEqual(ok);
    // a name that is only part of another host proves nothing
    expect(p.evaluate({ site: "social.example", url: "https://paper.co.uk/x", gesture: { names: "notpaper.co.uk and newspaper.co.uk.evil.io", windowsThisGesture: 1 } }).action).toBe("intercept");
    // the site's name as a word names it too (2026-12-05); a short name, and a name inside another word, do not
    expect(p.evaluate({ site: "social.example", url: "https://www.instagram.com/reel/1", gesture: { names: " See on Instagram sticker", windowsThisGesture: 1 } })).toEqual(ok);
    expect(p.evaluate({ site: "social.example", url: "https://www.instagram.com/reel/1", gesture: { names: "an instagrammer said", windowsThisGesture: 1 } }).action).toBe("intercept");
    expect(p.evaluate({ site: "social.example", url: "https://someone.instagram.com/reel/1", gesture: { names: " See on Instagram sticker", windowsThisGesture: 1 } }).action).toBe("intercept");
    expect(p.evaluate({ site: "social.example", url: "https://x.com/a", gesture: { names: "see it on x", windowsThisGesture: 1 } }).action).toBe("intercept");
    // a site's name lying in the link's address as text, not as a parameter that is a web address, proves nothing
    expect(p.evaluate({ site: "social.example", url: "https://ads.example.net/land", gesture: { url: "https://social.example/story?ref=ads.example.net&x=//ads.example.net/", windowsThisGesture: 1 } }).action).toBe("intercept");
    // a press that names nothing of the destination is as before, and so is an open with no press
    expect(p.evaluate({ site: "social.example", url: "https://ads.example.net/land", gesture: { url: "https://l.social.example/l.php?u=https%3A%2F%2Fwww.paper.co.uk%2F", names: "paper.co.uk", windowsThisGesture: 1 } })).toEqual({ action: "intercept", reason: "unknown destination" });
    expect(p.evaluate({ site: "social.example", url: "https://www.paper.co.uk/a/1" })).toEqual({ action: "intercept", reason: "opened without a click" });
    // the second window of the same press is still a burst
    expect(p.evaluate({ site: "social.example", url: "https://www.paper.co.uk/a/1", gesture: { names: "paper.co.uk", windowsThisGesture: 2 } }).action).toBe("intercept");
  });
  it("intercepts every window after the first from one gesture", () => {
    const p = new PopupPolicy(null);
    const g = { url: "https://shop.com/x", windowsThisGesture: 2 };
    expect(p.evaluate({ site: "shop.com", url: "https://shop.com/x", gesture: g }).reason).toMatch(/^burst/);
  });
  it("intercepts blank bounces and no-gesture opens", () => {
    const p = new PopupPolicy(null);
    expect(p.evaluate({ site: "shop.com", url: "about:blank", gesture: { windowsThisGesture: 1 } }).reason).toBe("blank window (bounce)");
    expect(p.evaluate({ site: "shop.com", url: "https://x.example/" }).reason).toBe("opened without a click");
  });
  it("honors Allow on (blank) for blank, blob, and data windows on that site only, and allows clicked PDF data URLs (2026-12-30)", () => {
    const p = new PopupPolicy(null);
    const g = { windowsThisGesture: 1 };
    // Clicked PDF data URL is allowed without needing an allowance; unclicked is still stopped
    expect(p.evaluate({ site: "portal.example", url: "data:application/pdf;base64,JVBERi0=", gesture: g })).toEqual({ action: "allow", reason: "a PDF you opened" });
    expect(p.evaluate({ site: "portal.example", url: "data:application/pdf;base64,JVBERi0=" }).action).toBe("intercept");
    // Blank / blob recorded under "(blank)"; Allow on "(blank)" is honored on that site only
    const d = p.evaluate({ site: "portal.example", url: "", gesture: g });
    expect(d.action).toBe("intercept");
    expect(p.record({ site: "portal.example", url: "", gesture: g }, d)!.dest).toBe("(blank)");
    p.allow("portal.example", "(blank)");
    expect(p.evaluate({ site: "portal.example", url: "", gesture: g })).toEqual({ action: "allow", reason: "allowed by you" });
    expect(p.evaluate({ site: "portal.example", url: "about:blank", gesture: g })).toEqual({ action: "allow", reason: "allowed by you" });
    expect(p.evaluate({ site: "portal.example", url: "blob:https://portal.example/1234", gesture: g })).toEqual({ action: "allow", reason: "allowed by you" });
    expect(p.evaluate({ site: "other.example", url: "", gesture: g }).action).toBe("intercept");
    p.remove("portal.example", "(blank)");
    expect(p.evaluate({ site: "portal.example", url: "", gesture: g }).action).toBe("intercept");
  });
  it("names the attributed list whose rule matched (spec section 5)", () => {
    const p = new PopupPolicy(null, { listMatch: (h) => (h === "ads.example" ? "EasyList" : null) });
    const d = p.evaluate({ site: "shop.com", url: "https://ads.example/pop", gesture: { url: "https://shop.com/", windowsThisGesture: 1 } });
    expect(d).toEqual({ action: "intercept", reason: "list: EasyList", list: "EasyList" });
  });
  it("lets structurally legitimate popups through by name", () => {
    const p = new PopupPolicy(null);
    const d = p.evaluate({ site: "shop.com", url: "https://checkout.stripe.com/pay/cs_1", gesture: { url: "https://shop.com/cart", windowsThisGesture: 1 } });
    expect(d).toEqual({ action: "allow", reason: "functional: payment (Stripe)" });
  });
  it("global default 'allow' still requires a gesture", () => {
    const p = new PopupPolicy(null);
    p.setGlobal("allow");
    expect(p.evaluate({ site: "a.com", url: "https://b.com/", gesture: { windowsThisGesture: 1 } }).action).toBe("allow");
    expect(p.evaluate({ site: "a.com", url: "https://b.com/" }).action).toBe("intercept");
  });
  it("allows a self-referred (same registrable domain) popup, even without a gesture", () => {
    const p = new PopupPolicy(null);
    const d = p.evaluate({ site: "www.msn.com", url: "https://www.msn.com/en-us/news/article" });
    expect(d).toEqual({ action: "allow", reason: "same site as this page" });
    // across subdomains too
    expect(p.evaluate({ site: "www.msn.com", url: "https://assets.msn.com/x" }).action).toBe("allow");
  });
  it("a press on one owner's page opens a window on another of that owner's sites (B-679)", () => {
    const p = new PopupPolicy(null, { listMatch: (h) => (h === "ads.microsoft.com" ? "EasyList" : null) });
    const g = { url: "", names: "Word will be opened in new tab Word", windowsThisGesture: 1 };
    const ok = { action: "allow", reason: "same owner as this page: Microsoft 365" };
    expect(p.evaluate({ site: "contoso.sharepoint.com", url: "https://www.office.com/launch/word?auth=2", gesture: g })).toEqual(ok);
    expect(p.evaluate({ site: "contoso.sharepoint.com", url: "https://outlook.office365.com/mail/", gesture: g })).toEqual(ok);
    expect(p.evaluate({ site: "outlook.office.com", url: "https://word.cloud.microsoft/", gesture: g })).toEqual(ok);
    // not without a press, not to a site outside the family, not from a page outside it, and a list still comes first
    expect(p.evaluate({ site: "contoso.sharepoint.com", url: "https://www.office.com/launch/word" }).action).toBe("intercept");
    expect(p.evaluate({ site: "contoso.sharepoint.com", url: "https://example.net/", gesture: g }).action).toBe("intercept");
    expect(p.evaluate({ site: "example.net", url: "https://www.office.com/", gesture: g }).action).toBe("intercept");
    expect(p.evaluate({ site: "contoso.sharepoint.com", url: "https://ads.microsoft.com/x", gesture: g }).reason).toBe("list: EasyList");
  });
  it("a press on any page opens a file in a file store (B-682)", () => {
    const p = new PopupPolicy(null, { listMatch: (h) => (h === "ads.box.com" ? "EasyList" : null) });
    const g = { url: "", names: "", windowsThisGesture: 1 };
    expect(p.evaluate({ site: "app.example.net", url: "https://contoso.sharepoint.com/sites/a/_layouts/15/Doc.aspx?file=List.xlsx", gesture: g })).toEqual({ action: "allow", reason: "a file you opened: Microsoft 365" });
    expect(p.evaluate({ site: "app.example.net", url: "https://docs.google.com/spreadsheets/d/x", gesture: g }).reason).toBe("a file you opened: Google Drive");
    // not without a press, not a second window from one press, not a look-alike name, and a list still comes first
    expect(p.evaluate({ site: "app.example.net", url: "https://contoso.sharepoint.com/x" }).action).toBe("intercept");
    expect(p.evaluate({ site: "app.example.net", url: "https://contoso.sharepoint.com/x", gesture: { ...g, windowsThisGesture: 2 } }).action).toBe("intercept");
    expect(p.evaluate({ site: "app.example.net", url: "https://sharepoint.com.example.org/x", gesture: g }).action).toBe("intercept");
    expect(p.evaluate({ site: "app.example.net", url: "https://ads.box.com/x", gesture: g }).reason).toBe("list: EasyList");
  });
  it("still intercepts a same-site popup that is on an ad list (list beats same-site)", () => {
    const p = new PopupPolicy(null, { listMatch: (h) => (h === "ad.msn.com" ? "EasyList" : null) });
    const d = p.evaluate({ site: "www.msn.com", url: "https://ad.msn.com/pop" });
    expect(d.action).toBe("intercept");
    expect(d.reason).toBe("list: EasyList");
  });
  it("does not treat a different registrable domain as same-site", () => {
    const p = new PopupPolicy(null);
    expect(p.evaluate({ site: "www.msn.com", url: "https://notmsn.com/" }).action).toBe("intercept");
    expect(p.evaluate({ site: "msn.com", url: "https://msn.com.evil.com/" }).action).toBe("intercept");
  });
});

describe("allow flow round-trip", () => {
  it("allow -> auto-open -> remove -> intercepted again, with persistence", async () => {
    const store = memStore();
    let t = T0;
    const p = new PopupPolicy(store, { now: () => t });
    const events: string[] = [];
    p.on((e) => events.push(e.type));
    const attempt = { site: "shop.com", url: "https://checkout.example.com/x", gesture: { url: "https://shop.com/cart", windowsThisGesture: 1 } };

    // 1. unknown destination is intercepted into the ledger
    const d1 = p.evaluate(attempt);
    expect(d1.action).toBe("intercept");
    const entry = p.record(attempt, d1)!;
    expect(entry.count).toBe(1);
    expect(p.ledger("shop.com")[0]).toMatchObject({ dest: "checkout.example.com", context: "unknown destination", opens: 0 });

    // 2. deliberate Open: the exact URL, and the nudge fires
    const o1 = p.open("shop.com", "checkout.example.com")!;
    expect(o1).toEqual({ url: "https://checkout.example.com/x", nudge: true });
    // second open nudges again
    expect(p.open("shop.com", "checkout.example.com")!.nudge).toBe(true);
    // two dismissals silence it
    p.dismissNudge("shop.com", "checkout.example.com"); p.dismissNudge("shop.com", "checkout.example.com");
    expect(p.open("shop.com", "checkout.example.com")!.nudge).toBe(false);

    // 3. Always allow -> next attempt is auto-allowed
    p.allow("shop.com", "checkout.example.com");
    expect(p.evaluate(attempt)).toEqual({ action: "allow", reason: "allowed by you" });
    expect(p.listAllowed()).toEqual([{ site: "shop.com", dest: "checkout.example.com", since: new Date(T0).toISOString(), sentence: "shop.com may open checkout.example.com" }]);
    // scoped: another site opening the same destination is still intercepted
    expect(p.evaluate({ ...attempt, site: "other.com" }).action).toBe("intercept");
    // ...and after allowing, opening no longer nudges
    expect(p.open("shop.com", "checkout.example.com")!.nudge).toBe(false);

    // 4. persistence: a fresh instance over the same store sees the allowance
    const p2 = new PopupPolicy(store);
    await p2.load();
    expect(p2.evaluate(attempt).action).toBe("allow");
    expect(p2.ledger("shop.com")[0].count).toBe(1);

    // 5. Remove -> intercepted again, immediately, in both instances
    p2.remove("shop.com", "checkout.example.com");
    expect(p2.evaluate(attempt).action).toBe("intercept");
    expect(p2.listAllowed()).toEqual([]);
    const p3 = new PopupPolicy(store); await p3.load();
    expect(p3.evaluate(attempt).action).toBe("intercept");

    expect(events).toEqual(["intercepted", "opened", "opened", "opened", "allowed", "policy", "opened"]);
  });
  it("block-all on a site beats everything but an explicit allowance", () => {
    const p = new PopupPolicy(null);
    p.setBlockAll("shop.com", true);
    expect(p.evaluate({ site: "shop.com", url: "https://shop.com/help", gesture: { url: "https://shop.com/help", windowsThisGesture: 1 } }).reason).toBe("you block all popups here");
    p.allow("shop.com", "shop.com");
    expect(p.evaluate({ site: "shop.com", url: "https://shop.com/help" }).action).toBe("allow");
  });
  it("never says 'whitelist' in any sentence", () => {
    expect(allowSentence("shop.com", "checkout.example.com")).toBe("Always open checkout.example.com popups from shop.com");
    expect(allowedSentence("shop.com", "checkout.example.com")).toBe("shop.com may open checkout.example.com");
    for (const s of [allowSentence("a", "b"), allowedSentence("a", "b")]) expect(s.toLowerCase()).not.toContain("whitelist");
  });
  it("popupHost", () => {
    expect(popupHost("https://A.Example/x?y")).toBe("a.example");
    expect(popupHost("about:blank")).toBe("");
    expect(popupHost("")).toBe("");
  });
});

describe("the pill: morph pacing", () => {
  it("coalesces a burst into one count", () => {
    const m = new MorphCoalescer();
    for (let i = 0; i < 5; i++) m.add();
    expect(m.next(T0)).toEqual({ label: "5 popups blocked", until: T0 + 3000, count: 5 });
    expect(m.next(T0 + 10)).toBeNull();
  });
  it("morphs at most once per 10s; later events wait, then show their own total", () => {
    const m = new MorphCoalescer();
    m.add();
    expect(m.next(T0)!.label).toBe("1 popup blocked");
    m.add(); m.add();
    expect(m.next(T0 + 2000)).toBeNull();
    expect(m.wait(T0 + 2000)).toBe(8000);
    expect(m.next(T0 + 9999)).toBeNull();
    expect(m.next(T0 + 10000)!.label).toBe("2 popups blocked");
    expect(m.wait(T0 + 10000)).toBe(Infinity);
  });
  it("honors custom hold/gap", () => {
    const m = new MorphCoalescer({ hold: 1000, minGap: 500 });
    m.add();
    expect(m.next(T0)!.until).toBe(T0 + 1000);
    m.add();
    expect(m.next(T0 + 500)!.count).toBe(1);
  });
});

describe("the button: per-site preferences persist", () => {
  it("collapse and hide are remembered per site across instances", async () => {
    const store = memStore();
    const p = new PopupPolicy(store);
    const seen: Array<{ site: string; prefs: unknown }> = [];
    p.on((e) => { if (e.type === "prefs") seen.push({ site: e.site, prefs: e.prefs }); });
    p.setCollapsed("news.example", true);
    p.setHidden("loud.example", true);
    expect(p.prefs("news.example")).toEqual({ collapsed: true });
    expect(p.prefs("loud.example")).toEqual({ hidden: true });
    expect(p.prefs("other.example")).toEqual({});
    const p2 = new PopupPolicy(store); await p2.load();
    expect(p2.prefs("news.example")).toEqual({ collapsed: true });
    p2.setCollapsed("news.example", false);
    expect(p2.prefs("news.example")).toEqual({});
    const p3 = new PopupPolicy(store); await p3.load();
    expect(p3.prefs("news.example")).toEqual({});
    expect(p3.prefs("loud.example")).toEqual({ hidden: true });
    expect(seen).toEqual([{ site: "news.example", prefs: { collapsed: true } }, { site: "loud.example", prefs: { hidden: true } }]);
  });
});

describe("the summary: aggregate across sites", () => {
  it("sums a destination's attempts over every site, lists the sites, keeps the newest context", () => {
    let t = T0;
    const p = new PopupPolicy(null, { now: () => t });
    const hit = (site: string, url: string) => { const a = { site, url }; p.record(a, p.evaluate(a)); };
    hit("a.com", "https://ay267.com/?x=1"); hit("a.com", "https://ay267.com/?x=2");
    t += 60_000; hit("b.com", "https://ay267.com/?x=3");
    hit("b.com", "https://other.example/");
    const agg = aggregateLedger(p.ledgerAll());
    expect(agg.map((r) => [r.dest, r.count, r.sites])).toEqual([["ay267.com", 3, ["a.com", "b.com"]], ["other.example", 1, ["b.com"]]]);
    expect(agg[0].lastSeen).toBe(new Date(T0 + 60_000).toISOString());
    expect(p.sites()).toEqual(["a.com", "b.com"]);
    p.clearLedger();
    expect(aggregateLedger(p.ledgerAll())).toEqual([]);
    expect(p.sites()).toEqual([]);
  });
});
