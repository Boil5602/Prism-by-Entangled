# PRISM Lab: the iOS test app

A test app, not a product (started 2026-12-28). It answers whether the PRISM app can run on an iPhone or iPad at all, before any
feature is planned there. Source: `targets/ios-lab/` (SwiftUI, one target, iOS 18.4 or later, bundle ID `world.entangled.prism.lab`).
It is a separate app from "PRISM by Entangled", so that Apple's answer on it cannot hold up the extension's releases.

## The questions

For each service, on an iPhone and on an iPad, signed in by the person:

1. Does the service's desktop page give a player, or does it send the person to its own app?
2. Does protected video play in the web view, and at what size?
3. Does the system's password AutoFill (a provider such as Bitwarden) fill the service's sign-in page?
4. Does Apple's review accept an app whose purpose is other companies' services in its own web views? (TestFlight's external review.)

Later, in the same app: loading the PRISM extension into the web view with WebKit's own support for web extensions, and several
tiles at once with one of them heard.

## What it does

- A list of services and a box for any other address. One web view on the chosen page.
- **Desktop pages** (on at first): WebKit's own content mode, the switch behind Safari's "Request Desktop Website". Services policy,
  rule 7 (2026-12-28).
- **Safari's name** (on at first): the web view's name ends at the engine; with the switch on it adds the version and name Safari on
  that system adds, so a page does not take the web view for an unknown browser. Nothing else is presented as other than it is.
- An address that is no web page (the service's app, the App Store) is not followed; it is written to the results.
- The checklist button writes what the person saw (it plays, no player, sent to the app, and so on) with the page's facts: the
  browser name the page sees, the window, each video's size and state, and which key systems the page asked the browser for and the
  answer. The script only listens to that call; it passes through unchanged (rule 2).
- **Results** holds the lines on the device; Copy puts them on the clipboard. Nothing is sent anywhere by the app; its only traffic
  is the pages' own.
- For a run with nobody at the screen (the simulator): the launch argument `-lab.autoOpen <service name>` opens that service and
  writes its facts after 14 seconds.

## Building

On the Mac, from a copy of `targets/ios-lab`:
`xcodebuild -project "PRISM Lab.xcodeproj" -scheme "PRISM Lab" -destination "platform=iOS Simulator,name=iPhone 17" build`.
The simulator has no protected video, so questions 2 and 3 need a real device through TestFlight, which needs an app record in
App Store Connect first (made by the owner; Apple gives no way to make one by script).

## State

- 2026-12-28: builds; in the iPhone simulator the desktop switch gives the desktop page of Netflix, Hulu and YouTube TV (signed
  out), and the page sees a Mac's browser name. Not on a device yet.
- 2026-12-28: the app record exists in App Store Connect as "PRISM Lab by Entangled" (app id 6853403212; the short name was
  taken). Build 0.1.0 (1) is in TestFlight for the owner's internal group. Not run on a device yet.
- 2026-12-28, first run on an iPhone (iOS 27.2.1, build 1): Netflix signs in on its desktop page, but its player stops with its
  error S7351 before a video element exists (it asked for `com.apple.fps.3_0` and got it). Apple TV plays protected video at
  1920x1080 from a stream the page builds itself. Build 2 adds the stream-building functions and the page's script errors to
  the facts, to learn why Netflix's player stops.
- 2026-12-28, build 2 on the iPhone: the engine has `ManagedMediaSource` and no `MediaSource`; Netflix's desktop player asks for
  the older name only and stops there. Decision 2026-12-28: the lab tries a stream bridge, a switch that is off at first. It
  gives the page the newer function under the older name and sets remote playback off on a video as it gets its source (a
  managed source opens only then). The protection is not touched. Whether the PRISM app may carry such a bridge is not decided;
  the services policy is unchanged until the test answers. Build 3 has the switch.
- 2026-12-28, build 3 on the iPhone, stream bridge on: Netflix plays protected video at 1920x1080 (38 seconds in, no error, no
  script errors). Question 2 is answered yes for Netflix and Apple TV. Not tried yet: the other services, a long play, AirPlay
  (off for a bridged video), the picture in landscape and full screen.
- 2026-12-28, build 4 on the iPhone: Peacock's desktop page shows its own notice to watch on a phone or tablet in its app,
  with the stream bridge off and on alike; it finds the phone by something other than the stream function. That is the
  service's refusal (services policy, rule 6): Peacock is not offered on an iPhone by this route. Amazon's video storefront
  address went to the shopping home page; Prime Video's own address is not tried yet. Paramount+ shows no video and no error
  text and loads its episode page several times; not understood yet. Build 5 lets a page start its player by itself and
  writes down a page that loads its own address again.
- 2026-12-28, build 5: Paramount+ gives its phone page on the iPhone (a poster whose play arrow is a link to the same address,
  made for its app), so nothing plays. Decision 2026-12-28: the lab tries to get a service's computer page on a phone, by two
  switches that are off at first. "Wide page" lays the page out 1280 points wide and draws it at the phone's size. "No touch"
  tells the page what a computer tells it (no touch points, no touch handlers, a fine pointer). The services policy's rule 7
  names both. Build 6 has the switches.
- 2026-12-28, closed. Build 6's wide page did not finish loading Paramount+; a build 7 that set the page's own width was
  made and not sent. Decision 2026-12-28: playing the services on an iPhone is dropped, and the iPhone app is the PRISM remote
  (docs/features/ios-remote.md). The test's code is gone from the tree (the last commit with it is `e270621a`); the app, its
  bundle ID and its TestFlight record are now the remote's. What the test found: Apple TV plays as it is and Netflix with the
  stream bridge, both at 1080p; Peacock and Paramount+ send a phone to their own apps.
