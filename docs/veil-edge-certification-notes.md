PRISM covers ads with pictures. It does not block requests. No account or sign-in is needed.

HOW TO TEST

1. Install the extension. A small PRISM button appears at the bottom right of web pages.
2. Serve the stand-in pages from the public repository and open one:
   cd assets/store/standin
   python3 -m http.server 8000
   Open http://localhost:8000/news.html . The three ad slots are covered with pictures within a few seconds.
3. Open http://localhost:8000/popups.html . The page tries to open four windows by itself. None opens. Click the PRISM button to see the list, with Open and Always allow.
4. Open http://localhost:8000/video.html to see the intermission card over a player in an ad break.
5. On any page, click the PRISM button, then Report an ad, to see the report screen. Nothing is sent unless you press Send.
   The extension works only on http and https pages.

REMOTE CODE
None. All code is in the package. Downloads are pictures and signed JSON data. With "Get ad cover updates" on, the extension downloads a rule file once a day at most. It holds only CSS selectors, exact words, hostnames, rule ids, and booleans. The extension checks its size, signature, and schema, and ignores the file if a check fails. Values from the file go only to querySelectorAll, matches, closest, and string comparisons.

PERMISSIONS

- tabCapture and offscreen: only for the option "Read the live TV picture", off by default. Frames are analyzed in memory in the browser and never saved or sent. The offscreen page also plays the ambient sound for ad breaks.
- scripting: puts the packaged content scripts back into open tabs after an update, and registers the live TV scripts while that option is on.
- All sites: ads appear on any site.

Source: htt
