# The PRISM remote as an iPhone app

2026-12-28. Decision the same day: PRISM on an iPhone is the remote, not a player. The app does not play the services; it
controls PRISM on the PC and carries its sound, as the phone page does (docs/features/phone.md). It is built in the test app,
PRISM Lab (`targets/ios-lab/`, bundle ID `world.entangled.prism.lab`, in TestFlight for the owner), so the app in the store that
carries the Safari extension is not touched until this is ready to go into it.

## What it is

The phone page that PRISM on the PC serves at `/remote`, in a web view of the app's own. The page does the work and stays the
PC's: a change to the page reaches the app without a new build. The app adds what a page in Safari cannot have:

- **Pairing in the app.** Pair a phone on the PC shows the QR code; the app's scanner reads it (or the address is typed). The
  address and its token are kept on the phone. Only an http address whose path is `/remote` is taken.
- **A place of its own on the phone.** The lock screen's and Control Center's entry belongs to the app, so its title opens
  PRISM and not another web app (B-446, which was iOS's while PRISM was a home-screen page).
- **Sound with the app put away.** The app has the audio background mode, so the page's Private Listening may play on with the
  screen locked in the low delay mode too. To be heard on a phone; in Safari only the live MP3 does, seconds behind.
- **The page may start its own sound again.** A dropped listen stream is fetched again without a tap.

The page is told it is installed (it then hides its Add to home screen steps and its note about Safari). The page's Forget this
PC also forgets the pairing in the app. When the PC does not answer, the app says so, with Try again and Pair a different PC.
When the PC says the phone is not paired, the app offers the scanner. A link that is not the PC's (the support page, a title on
its service) is opened by the phone, as from the page in a browser.

## What it connects to

The paired PC on the home network, port 8471, in plain http, and nothing else (docs/network.md). App Transport Security allows
local addresses only (`NSAllowsLocalNetworking`). The camera is used for the pairing code alone.

## Next, not built

- A player of the app's own for Private Listening (the PC's PCM stream through the phone's audio engine, by the PC's clock as
  `ListenPlayer.cs` does), if the page's sound does not hold in the background.
- The lock screen's buttons from the app itself.
- For the store: the remote goes into the app that carries the Safari extension, and Apple's reviewer needs a way to see it
  without a PC (a demo page).

## State

- 2026-12-28: builds; in the iPhone simulator the pair screen shows and a page from PRISM on the PC loads over the home
  network. Version 0.2.0 (7) to TestFlight. Not on a phone yet: the scanner, the page paired, the sound with the app put away.
