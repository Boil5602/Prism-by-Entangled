# PRISM extension in Safari: App Store submission text (DRAFT)

A first draft for App Store Connect (2026-11-21). Nothing here is submitted. No Safari has run the extension yet, so lines that depend on
a Safari run were marked for a check; each is settled since 2026-12-07 (see Owed before a submission). The other stores'
text is in `docs/veil-store-text-0.9.0.md`; this file follows it where the facts are the same.

Apple's rule 2.3.10: the App Store text must not name other platforms. This text does not name another browser. Keep it that way.

## Files

| What                                      | Path                                                                       | State                                      |
| ----------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------ |
| Package for the Safari Web Extension Packager | `prototypes\prism-veil-extension\dist\prism-extension-safari-<version>.zip` | `node build-firefox.mjs safari` makes it   |
| App icon, 1024x1024, opaque               | `assets\store\prism-appstore-icon-1024.png`                                | made by `scripts/brand-icons.py`           |
| Mac screenshots, 1280x800                 | `assets\store\shot-1-news.png` to `shot-5-report.png`                      | a size Apple takes for the Mac; not used: the app is offered on iPhone only (decided 2026-11-30) |
| iPhone screenshots, 6.9 inch (1320x2868)  | `assets\store\iphone\shot-1-cover.png` to `shot-4-all-sites.png`          | taken 2026-12-07 on the iPhone through TestFlight, at Apple's size |
| iPhone pictures with captions (1320x2868)  | `assets\store\iphone\made\shot-1-…png` to `shot-5-…png`                  | made 2026-12-08 by `capture.mjs --phone` and `compose-iphone.py` (the real extension on the stand-in pages); chosen for the listing, set at the next version by `publish-apple.mjs --pictures` |
| iPad screenshots, 13 inch (2064x2752)     | none yet                                                                   | owed only if the app is offered on iPad    |

## App information

### Name (30 characters at most)

```
PRISM by Entangled
```

If App Store Connect says the name is taken: `PRISM: Ads Become Art`.

### Subtitle (30 characters at most)

```
Cover ads with art you choose
```

### Bundle ID

`world.entangled.prism.extension` (decided 2026-11-20). Registered under the Individual membership for TestFlight (decided 2026-11-21, before the conversion to an organization).

### SKU

```
prism-extension-safari
```

### Primary language

English (U.S.)

### Category

Primary: **Utilities**. Secondary: **Productivity**.

### Content rights

Answer **Yes, it contains, shows or accesses third-party content, and I have the rights.** The pictures are public domain and CC0
works. PRISM acts on the pages the person visits; it does not copy them.

### Age rating

Answer **None** or **No** to every question. The app has no web view of its own, no chat, no user content, no purchases and no
advertising. The expected rating is **4+**.

### Copyright

```
2026 Entangled Labs LLC
```

## Pricing and availability

Price: **Free**. No in-app purchases. Availability: all countries and regions (the owner may narrow it).

## Version page

### Promotional text (170 characters at most; can change without a review)

```
Ads become art. PRISM puts a picture over each ad on a page. The ad still loads. No account, no tracking, no telemetry. Free and open source.
```

### Description (4000 characters at most)

```
PRISM covers the ads on a web page with pictures you chose. The ad still loads. You see a photo or a painting in its place.

WHAT IT COVERS
- Display ads and sponsored posts on ordinary pages.
- Ad breaks in video players that play in the page. During a break PRISM shows an intermission card. When the show returns, the picture comes back. A video in full screen is not covered.
- Popups that a page opens on its own. PRISM closes them and lists them, so you can allow one with a tap.

OPTIONS YOU CAN TURN ON
- Cover content that the platform itself labels as AI-made.
- Mark the reliability of news sources, from named public lists: Wikipedia's perennial sources list, the Iffy Index, and Steven Black's list.
- Cover the ad slots that a live TV site marks in its own page.
- Get updated ad detection rules once a day. They are signed data: selectors, words, and site names. Nothing in them runs as code.

HOW IT WORKS
PRISM reads the structure of the page, on your device, to find ad elements and the ad signals that video players publish. It puts a cover exactly over each ad and keeps it there as you scroll.

WHAT IT DOES NOT DO
- It does not block ads or page requests. Pages and ads load normally.
- It does not click anything on the page for you.
- It has no account, no analytics, and no telemetry.
- It does not send the pages you visit, their text, or their addresses anywhere, unless you choose to send a report.

TURN IT ON
Open Settings, then Apps, then Safari, then Extensions. Turn on PRISM by Entangled and allow it on every website.

REPORT AN AD
If PRISM misses an ad, or covers something that is not an ad, you can send a report. You see what the report contains first. Nothing is sent until you press Send.

PICTURES
24 photos come with the extension. You can get more from PRISM's own server. They are public domain and CC0 works. Those requests carry no cookie and no identifier.

OPEN SOURCE
PRISM is free and open source under the GPL, version 3 or later.

Made by Entangled Labs LLC.
```

Lines to confirm on TestFlight before this text is final:

- Ad breaks in video players: settled 2026-12-07 with the careful wording. On an iPhone a video can play in the system's own
  full-screen player, outside the page, so the text says a video in full screen is not covered.
- The sound under a video cover: left out 2026-12-07. The tab mute is unknown in Safari (roadmap), so the text claims no mute.
- Popups: settled 2026-11-30. PRISM's list of closed popups is in use in Safari on an iPhone through TestFlight (the reports of B-629 and B-644 came from it). The line stays.
- A sound during breaks: left out. The Safari background page sleeps, and the sound is not tried there yet.
- The live TV picture detection: left out. Safari gives an extension no way to read a tab's picture (roadmap).

### Keywords (100 characters at most, commas, no spaces)

```
ad cover,art,popups,privacy,open source,intermission,sponsored posts,news,wallpaper,photos
```

### Support URL

```
https://entangled.world/support
```

### Marketing URL

```
https://entangled.world/prism
```

### Privacy policy URL

```
https://entangled.world/prism/privacy
```

The policy names no browser by store. Before the first submission, check that it says what the Safari build does. The website is a
separate project: hand the change to it, do not edit it from here.

## App Privacy (the privacy label)

Apple counts data as collected when it leaves the device and is kept longer than it takes to answer the request. Only one thing in
the Safari build does that: **Report an ad**, when the person presses Send. A report carries the ad element's tag, classes, size,
labels and link hostnames, and the site's domain, to `reports.entangled.world`. The report server reads the address of the request
only to slow down floods, in memory, and keeps no address.

Apple's exemption for optional feedback asks for the person's name to be shown in the form. PRISM's report has no name, so the
exemption does not fit by its letter. Two honest choices. **Decided 2026-11-21: A.**

**A. Keep Report an ad in Safari.** Declare:

| Data type                     | Collected | Linked to the person | Used for tracking | Purpose           |
| ----------------------------- | --------- | -------------------- | ----------------- | ----------------- |
| Browsing History (the site's domain in a report) | Yes | No           | No                | App Functionality |
| Other Data (the ad element's description)        | Yes | No           | No                | App Functionality |

Everything else: not collected.

**B. Leave Report an ad out of the Safari build.** The label is then **Data Not Collected**. The rule updates, the pictures and the
site icons send nothing about the person and keep nothing.

## Export compliance

The question asks which type of encryption algorithms the app implements. Answer **None of the algorithms mentioned above.** The extension
uses only HTTPS, through Safari. The app's Info.plist can carry `ITSAppUsesNonExemptEncryption` = `NO` so the question is not asked
again for each build.

## Notes for App Review

```
PRISM by Entangled is a Safari web extension. The app itself only explains how to turn the extension on.

To test:
1. Open Settings, then Apps, then Safari, then Extensions. Turn on PRISM by Entangled. Allow it on every website.
2. In Safari, open a news site that shows display ads, for example https://www.cnn.com or https://www.foxnews.com.
3. Each ad is covered by a photo or a painting. The ad still loads under the cover.
4. Tap the extension's icon in the address bar to open its settings.

No account and no sign-in are needed. The extension does not block requests and does not click on the page. It sends nothing unless the person presses Send in Report an ad.

Source: https://github.com/Boil5602/Prism-by-Entangled (GPL-3.0-or-later). Made by Entangled Labs LLC.
```

## Decisions for the App Store submission (2026-11-30)

- No version 1.0.0 for now: a 1.0.0 was built and taken back the same day, before any store had it. The versions go on as 0.9.x.
- Offered on iPhone only. No iPad and no Mac screenshots are owed.
- The submission waits for the membership to be an organization (item 1 below). All else is made ready meanwhile.
- The source link in the notes for App Review stays: the repository it names is public.

## Owed before a submission

1. Done 2026-12-07: the membership is an organization.
2. Done 2026-11-21: Report an ad stays in Safari (privacy label choice A), and the report server admits Safari's
   `safari-web-extension://` origin (deployed and checked live). A report sent from Safari itself: settled, reports from Safari on an iPhone have come in since 2026-11-22.
3. Done 2026-12-07: four iPhone screenshots at 1320x2868 in `assets/store/iphone/`. No Mac screenshots: iPhone only.
4. Done 2026-12-07: every mark is settled, with the careful wording where Safari was not tried.

## State in App Store Connect (2026-12-07)

Entered and saved for the iOS app, version 0.9.133, build 0.9.133 (1): the four screenshots (at 1206x2622, the size the page's
iPhone slot takes), promotional text, description, keywords, support and marketing addresses, copyright, notes for App Review,
no sign-in needed, manual release, subtitle, both categories, the privacy policy address.

Left for the account holder, because each is a declaration in the company's name: content rights, age ratings, the privacy
label (choice A above), price and availability, the review contact, the trader status for the European Union, and the press of
`Add for Review`. The macOS platform in the app record stays unsubmitted (iPhone only). Changed 2026-12-21: the Mac version 0.9.138 was sent for review with this text and the five 1280x800 pictures (`docs/safari-mac-session.md`, the Mac app).
