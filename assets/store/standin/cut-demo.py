"""The demonstration film for Safari on the iPhone, cut from the run the Mac made (scripts/doctor/demo-run.mjs).

    python assets/store/standin/cut-demo.py [--voice af_heart] [--speed 1.0]

Reads ../demo/prism-demo-phone.mp4, -2 and -3 (pictures of the stand-in pages in Safari on a cabled iPhone, 1320 x 2868, kept out of
the tree) and ../demo/run-log.json, -2 and -3 (where the presses were). Writes ../demo/prism-demo-safari-iphone.mp4: 1080 x 1920,
30 pictures a second, no sound. Each part has the caption of its App Store picture (compose-iphone.py), the film in the same
round-cornered frame, a ring where a press lands, a card with the mark at each end, a card with the setup steps, and the maker's weave last. With --voice the
film is narrated by a Kokoro voice on this PC (pip install kokoro-onnx soundfile; its two files in ~/.prism/kokoro), and each part
runs as long as its line. Nothing here draws a cover or a control.
Needs ffmpeg on the PATH. The typeface is Josefin Sans (scripts/standin/fonts, SIL Open Font License).
"""
import argparse
import json
import os
import shutil
import subprocess
import tempfile
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.join(HERE, "..", "demo")
SRC = os.path.join(DEMO, "prism-demo-phone.mp4"); SRC2 = os.path.join(DEMO, "prism-demo-phone-2.mp4"); SRC3 = os.path.join(DEMO, "prism-demo-phone-3.mp4"); OUT = os.path.join(DEMO, "prism-demo-safari-iphone.mp4")
FONT = os.path.join(HERE, "..", "..", "..", "scripts", "standin", "fonts", "JosefinSans[wght].ttf")
ICON = os.path.join(HERE, "..", "prism-appstore-icon-1024.png")
W, H = 1080, 1920
GROUND_TOP, GROUND_FOOT, INK, DIM, AMBER = (20, 24, 31), (10, 12, 16), (242, 244, 247), (170, 180, 194), (240, 168, 60)
# The top 220 of the picture is left clear (2026-12-08: on a phone the caption sat under the camera and the status bar).
VH = 1340; VW = round(VH * 1320 / 2868 / 2) * 2; X0 = (W - VW) // 2; Y0 = 470; R = 50; EDGE = 8
PAGE_W = 440; BAND = 62   # the film is 440 page pixels wide; the page starts 62 under the film's top (the log's y is the page's)
FADE = 0.4; LEAD = 0.35; TAIL = 0.75   # a line starts LEAD after its part is whole, and the part stays TAIL after the line
SEEN = [{"PRISM button": 13.0, "Reveal 15 s": 15.07}, {"the cover's symbol": 4.0, "PRISM button": 12.0, "Report": 14.07},
        {"AI-made": 9.5, "Suggested": 11.47}]   # when the film shows each press's effect (the log has when it was sent)
# The voice read the phone's name as two stressed words; it is one word with the weight on its start (2026-12-08).
SOUNDS = [("\u02c8a\u026a f\u02c8o\u028an", "\u02c8a\u026afo\u028an"),
          ("\u02cca\u028a\u027e\u0259v k", "\u02c8a\u028at \u02cc\u028cv k")]   # the two words before the last one of the maker's line ran into one; each is now said whole
# Music under the voice: the app's own Star Walk soundscape (CC0, docs/soundscape-credits.md), quiet, and quieter while the voice speaks.
MUSIC = os.path.join(HERE, "..", "..", "..", "prototypes", "prism-veil-extension", "sounds", "star-walk.mp3"); MUSIC_LEVEL = 0.35; MUSIC_FIRST = 5.0
KOKORO = os.path.expanduser("~/.prism/kokoro")   # kokoro-v1.0.onnx and voices-v1.0.bin (the kokoro-onnx project's release files)
OPEN = ("PRISM by Entangled", "For Safari on iPhone", 2.6, "Meet PRISM, for Safari on your iPhone.")
CLOSE = ("PRISM by Entangled", "Free on the App Store", 2.6, "PRISM is free, on the App Store.")
# How a new person turns it on: a card after the store's, read out in one sentence.
SETUP = ("Start in three steps", ["Get PRISM from the App Store", "In Safari, open Manage Extensions", "Turn on PRISM, and choose Always Allow"], 5.0,
         "To start, get PRISM from the App Store. Then, in Safari, open Manage Extensions, and turn PRISM on. When Safari asks, choose Always Allow.")
# The maker, last: the website's weave (weave-frames.mjs draws it from the website's own script), its name and its line.
WEAVE = os.path.join(DEMO, "entangled-weave.mp4"); WEAVE_FROM = 0.5; WEAVE_Y = 470; MAKER_GROUND = (13, 13, 24)
MAKER = ("ENTANGLED", "Making sense out of chaos.", "entangled.world", 8.6, "PRISM is the first app by Entangled... Making sense out of chaos... Visit us at entangled dot world, to see what's next.")
# which film, source start, the least it runs to, the most, caption, line under it, what the voice says, seconds the first picture is held,
# and (if given) how many times faster the film runs
PARTS = [
    (0, 3.6, 9.6, 10.9, "Ads become art", "Nature, the cosmos, and classic art",
     "PRISM takes the ads on the sites you read, and covers them with public domain images of nature, the cosmos, or classic art.", 0),
    (1, 0.4, 7.0, 7.9, "Peek under any cover", "Tap the symbol in its corner",
     "To see what's under a cover, tap its symbol for a peek through the keyhole.", 0),
    (0, 11.1, 17.6, 19.4, "Reveal them all", "One tap on the PRISM button",
     "Or tap the PRISM button, to reveal every ad on the page.", 0),
    (1, 11.1, 16.6, 17.4, "Report a missed ad", "Tap Report, then tap the ad",
     "And if we ever miss an ad, tap Report, then tap the ad.", 0),
    (0, 23.6, 29.6, 30.4, "Sponsored posts, covered", "Your feed stays where it was",
     "It works in your feed too, so sponsored posts are covered and everything else stays right where it was.", 0),
    (2, 8.4, 19.6, 20.4, "AI-made and suggested posts", "Two switches in the PRISM menu",
     "You can even hide suggested and AI-labeled content.", 0, 1.6),
    (0, 35.4, 42.0, 44.6, "Calm through video ads", "A cover and a countdown until your show is back",
     "And when your show cuts to an ad break, you get a calm view and a countdown until it's back.", 0),
]


# The App Store's app preview (--preview): the opening card, three parts, the closing card.
PREVIEW = (("PRISM by Entangled", "For Safari on iPhone", 2.0, "Meet PRISM, for Safari on your iPhone."),
           [(0, 3.6, 8.6, 10.9, "Ads become art", "Nature, the cosmos, and classic art",
             "PRISM covers the ads on the sites you read with public domain images of nature, the cosmos, or classic art.", 0),
            (1, 2.4, 6.6, 7.9, "Peek under any cover", "Tap the symbol in its corner",
             "Tap a cover's symbol for a peek through the keyhole.", 0),
            (0, 35.4, 41.5, 44.6, "Calm through video ads", "A countdown until your show is back",
             "And when your show cuts to an ad break, you get a calm view and a countdown until it's back.", 0)],
           ("PRISM by Entangled", "Ads become art", 2.4, "PRISM by Entangled, where ads become art."))   # one sentence, at the opening line's pace: PRISM said alone was drawn out, two short sentences sounded stiff; the maker named (2026-12-10)


def face(size, weight):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_axes([weight])
    return f


def ground():
    im = Image.new("RGB", (1, H)); px = im.load()
    for y in range(H):
        t = y / (H - 1); px[0, y] = tuple(round(GROUND_TOP[i] + (GROUND_FOOT[i] - GROUND_TOP[i]) * t) for i in range(3))
    return im.resize((W, H)).convert("RGBA")


def fit(d, text, size, weight, floor):
    f = face(size, weight)
    while d.textlength(text, font=f) > W - 110 and f.size > floor: f = face(f.size - 2, weight)
    return f


def plate(line, under, path):
    """The ground and the caption, with a clear round-cornered window where the film shows through."""
    im = ground(); d = ImageDraw.Draw(im)
    d.text((W / 2, 280), line, font=fit(d, line, 80, 700, 40), fill=INK, anchor="mm")
    d.rectangle([W / 2 - 48, 340, W / 2 + 48, 345], fill=AMBER)
    d.text((W / 2, 394), under, font=fit(d, under, 40, 400, 24), fill=DIM, anchor="mm")
    d.rounded_rectangle([X0 - EDGE, Y0 - EDGE, X0 + VW + EDGE, Y0 + VH + EDGE], radius=R + EDGE, fill=(46, 52, 62, 255))
    d.rounded_rectangle([X0, Y0, X0 + VW - 1, Y0 + VH - 1], radius=R, fill=(0, 0, 0, 0))
    im.save(path)


def card(line, under, path):
    im = ground(); d = ImageDraw.Draw(im)
    s = 300; icon = Image.open(ICON).convert("RGBA").resize((s, s), Image.LANCZOS)
    mask = Image.new("L", (s, s), 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=66, fill=255)
    im.paste(icon, ((W - s) // 2, 640), mask)
    d.text((W / 2, 1050), line, font=face(84, 700), fill=INK, anchor="mm")
    d.rectangle([W / 2 - 48, 1116, W / 2 + 48, 1121], fill=AMBER)
    d.text((W / 2, 1182), under, font=face(48, 400), fill=DIM, anchor="mm")
    im.convert("RGB").save(path)


def setup_card(path):
    """The setup steps. With the two cut-outs of Safari's own address bar and menu in ../demo/setup (bar.png, menu.png: made from
    a phone's pictures, the site's name blurred, kept out of the tree), step 2 shows where its button and its row are."""
    im = ground(); d = ImageDraw.Draw(im)
    bar_png = os.path.join(DEMO, "setup", "bar.png"); menu_png = os.path.join(DEMO, "setup", "menu.png")
    shown = os.path.exists(bar_png) and os.path.exists(menu_png)
    f = face(46, 400); num = face(46, 700)
    left = (W - max(d.textlength(t, font=f) for t in SETUP[1]) - 90) / 2
    y = 430 if shown else 700
    d.text((W / 2, y), SETUP[0], font=face(84, 700), fill=INK, anchor="mm")
    d.rectangle([W / 2 - 48, y + 66, W / 2 + 48, y + 71], fill=AMBER); y += 200

    def step(i, y):
        d.ellipse([left, y - 34, left + 68, y + 34], outline=AMBER, width=4)
        d.text((left + 34, y + 2), str(i + 1), font=num, fill=AMBER, anchor="mm")
        d.text((left + 90, y + 2), SETUP[1][i], font=f, fill=INK, anchor="lm")
    step(0, y); y += 130; step(1, y); y += 130
    if shown:
        bar = Image.open(bar_png).convert("RGBA"); bar = bar.resize((round(bar.width * 0.9), round(bar.height * 0.9)), Image.LANCZOS)
        menu = Image.open(menu_png).convert("RGBA"); menu = menu.resize((round(menu.width * 0.9), round(menu.height * 0.9)), Image.LANCZOS)
        bx = (W - bar.width) // 2; im.paste(bar, (bx, y - 50), bar)
        d.ellipse([bx + 14, y - 50 + 6, bx + 14 + 116, y - 50 + bar.height - 6], outline=AMBER, width=7)   # the menu button, at the bar's left
        y += bar.height - 10
        mx = (W - menu.width) // 2; im.paste(menu, (mx, y), menu)
        row = round(menu.height * 0.62)   # the last row of the cut-out is Manage Extensions
        d.rounded_rectangle([mx + 40, y + row, mx + menu.width - 40, y + menu.height - 30], radius=30, outline=AMBER, width=7)
        y += menu.height + 110
    step(2, y)
    im.convert("RGB").save(path)


def maker_plate(path):
    """The maker's name and line, on clear ground: it goes over the weave's film."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    f = face(92, 600); x = W / 2 - (d.textlength(MAKER[0], font=f) + 14 * (len(MAKER[0]) - 1)) / 2
    for ch in MAKER[0]:   # the name, letters set apart
        d.text((x, 1200), ch, font=f, fill=INK, anchor="lm"); x += d.textlength(ch, font=f) + 14
    d.text((W / 2, 1300), MAKER[1], font=face(46, 400), fill=DIM, anchor="mm")
    d.text((W / 2, 1420), MAKER[2], font=face(40, 600), fill=AMBER, anchor="mm")
    im.save(path)


def ring(path):
    s = 132; im = Image.new("RGBA", (s * 4, s * 4), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse([8, 8, s * 4 - 8, s * 4 - 8], fill=(240, 168, 60, 70), outline=(240, 168, 60, 255), width=20)
    im.resize((s, s), Image.LANCZOS).save(path)
    return s


def speak(voice, speed, texts, tmp):
    """Each line as a sound file in the voice; returns (path, seconds) for each. The voice runs on this PC. A line is said one
    sentence at a time with a set pause between (longer where the text has three dots), so sentences never run together."""
    import re
    import numpy
    import soundfile
    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(KOKORO, "kokoro-v1.0.onnx"), os.path.join(KOKORO, "voices-v1.0.bin")); out = []
    for i, text in enumerate(texts):
        pace = speed
        parts = []; sr = 24000
        for sentence, stop in re.findall(r"(.+?)(\.\.\.|[.?!])(?:\s+|$)", text.replace("PRISM", "PRISM".capitalize())):
            lang = "en-gb" if voice[0] == "b" else "en-us"
            sounds = k.tokenizer.phonemize(sentence + ("." if stop == "..." else stop), lang)
            for was, now in SOUNDS: sounds = sounds.replace(was, now)
            a, sr = k.create(sounds, voice=voice, speed=pace, lang=lang, is_phonemes=True)
            loud = numpy.flatnonzero(numpy.abs(a) > 0.01)   # the voice's own silence at the ends is cut, the pause is ours
            if len(loud): a = a[max(0, loud[0] - int(0.03 * sr)): loud[-1] + int(0.08 * sr)]
            parts += [a, numpy.zeros(int((0.75 if stop == "..." else 0.5) * sr), dtype=a.dtype)]
        a = numpy.concatenate(parts[:-1])
        p = os.path.join(tmp, "say%d.wav" % i); soundfile.write(p, a, sr); out.append((p, len(a) / sr))
    return out


def own(folder, count):
    """A person's own lines, already cut and cleaned: (path, seconds) for each."""
    import soundfile
    out = []
    for i in range(count):
        p = os.path.join(folder, "line%02d.wav" % i); out.append((p, soundfile.info(p).duration))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", help="a Kokoro voice (af_heart, am_michael, bf_emma ...): the film is narrated; without it, silent")
    ap.add_argument("--speed", type=float, default=1.0)
    ap.add_argument("--no-music", action="store_true", help="the voice alone, without the music under it")
    ap.add_argument("--own", help="a folder of a person's own lines, line00.wav onward, in the film's order: used in place of a voice")
    ap.add_argument("--out", help="the file to write (in ../demo by default)")
    ap.add_argument("--preview", action="store_true", help="the short cut for the App Store's app preview")
    ap.add_argument("--read-along", action="store_true", help="also write a copy to read the lines from: each line on the screen a second early, its words filling at the pace to say them, the voice quiet")
    o = ap.parse_args()
    global W, X0, OPEN, PARTS, CLOSE, MUSIC_FIRST
    if o.preview:   # Apple's app preview: 886 x 1920, 30 seconds at most, the product in use and nothing about the store or the maker
        W = 886; X0 = (W - VW) // 2; OPEN, PARTS, CLOSE = PREVIEW; MUSIC_FIRST = 3.2   # the time left under 30 s is music before the voice (2026-12-10)
    rest = [] if o.preview else [SETUP[3], MAKER[4]]
    out = o.out or (OUT.replace(".mp4", "-own.mp4") if o.own else OUT if not o.voice else OUT.replace(".mp4", "-%s.mp4" % o.voice))
    taps = []   # for each film, its presses: when the film shows the effect, and where
    for k, name in enumerate(["run-log.json", "run-log-2.json", "run-log-3.json"]):
        log = json.load(open(os.path.join(DEMO, name), encoding="utf-8"))
        seen = lambda what: next((v for key, v in SEEN[k].items() if what.startswith(key)), None)
        taps.append([(seen(t["what"]), t["x"], t["y"]) for t in log["taps"] if seen(t["what"]) is not None])
    tmp = tempfile.mkdtemp(prefix="prism-cut-")
    said = speak(o.voice, o.speed, [OPEN[3]] + [p[6] for p in PARTS] + [CLOSE[3]] + rest, tmp) if o.voice else own(o.own, len(PARTS) + 2 + len(rest)) if o.own else None
    need = lambda i: (FADE + LEAD + said[i][1] + TAIL + FADE) if said else 0   # a part is whole between its two fades
    # The film has a picture only where the page changed, so a seek lands on the wrong one: it is read whole, made 30 a second, then cut.
    inputs = ["-i", SRC, "-i", SRC2, "-i", SRC3]; scale = VW / PAGE_W; lengths = []; graph = []
    for k in (0, 1, 2):
        mine = [i for i, p in enumerate(PARTS) if p[0] == k]
        if mine: graph.append("[%d:v]fps=30,split=%d%s" % (k, len(mine), "".join("[s%d]" % i for i in mine)))
    ring_png = os.path.join(tmp, "ring.png"); rs = ring(ring_png)
    first = os.path.join(tmp, "open.png"); card(OPEN[0], OPEN[1], first)
    lead = 0.5 if (o.no_music or not said) else MUSIC_FIRST   # the music alone first, on the opening card
    lengths.append(max(OPEN[2], need(0) - FADE) + lead - 0.5)
    inputs += ["-loop", "1", "-t", "%.3f" % lengths[0], "-r", "30", "-i", first]
    graph.append("[3:v]fps=30,format=yuv420p,settb=1/30,setsar=1[p0]")
    n = 4   # the next input's number
    for i, part in enumerate(PARTS):
        film, a, least, most, line, under, _, front = part[:8]; fast = part[8] if len(part) > 8 else 1
        ln = max((least - a) / fast + front, need(i + 1)); b = min(most, a + (ln - front) * fast); hold = ln - front - (b - a) / fast   # past the source's end, its last picture stays
        lengths.append(ln)
        p = os.path.join(tmp, "plate%d.png" % i); plate(line, under, p)
        inputs += ["-loop", "1", "-t", "%.3f" % ln, "-i", p]
        pl = n; n += 1
        graph.append("color=c=black:s=%dx%d:r=30:d=%.3f[g%d]" % (W, H, ln, i))
        graph.append("[s%d]trim=start=%s:end=%s,setpts=(PTS-STARTPTS)/%s,fps=30,tpad=start_mode=clone:start_duration=%s:stop_mode=clone:stop_duration=%.3f,scale=%d:%d:flags=lanczos[f%d]"
                     % (i, a, b, fast, front, hold, VW, VH, i))
        graph.append("[g%d][f%d]overlay=%d:%d[b%d]" % (i, i, X0, Y0, i))
        graph.append("[b%d][%d:v]overlay=0:0[c%d]" % (i, pl, i))
        last = "c%d" % i
        for k, (at, x, y) in enumerate(t for t in taps[film] if a <= t[0] < b):
            inputs += ["-loop", "1", "-t", "%.3f" % ln, "-i", ring_png]
            cx = X0 + x * scale - rs / 2; cy = Y0 + (y + BAND) * scale - rs / 2
            graph.append("[%s][%d:v]overlay=%d:%d:enable='between(t,%.2f,%.2f)'[r%d_%d]" % (last, n, cx, cy, (at - a) / fast + front - 0.6, (at - a) / fast + front + 0.05, i, k))
            last = "r%d_%d" % (i, k); n += 1
        graph.append("[%s]format=yuv420p,settb=1/30,setsar=1[p%d]" % (last, i + 1))
    end = os.path.join(tmp, "end.png"); card(CLOSE[0], CLOSE[1], end)
    lengths.append(max(CLOSE[2], need(len(PARTS) + 1)))
    inputs += ["-loop", "1", "-t", "%.3f" % lengths[-1], "-r", "30", "-i", end]
    graph.append("[%d:v]fps=30,format=yuv420p,settb=1/30,setsar=1[p%d]" % (n, len(PARTS) + 1)); n += 1
    if not o.preview:
        su = os.path.join(tmp, "setup.png"); setup_card(su); lengths.append(max(SETUP[2], need(len(PARTS) + 2)))
        inputs += ["-loop", "1", "-t", "%.3f" % lengths[-1], "-r", "30", "-i", su]
        graph.append("[%d:v]fps=30,format=yuv420p,settb=1/30,setsar=1[p%d]" % (n, len(PARTS) + 2)); n += 1
        mk = os.path.join(tmp, "maker.png"); maker_plate(mk); ml = max(MAKER[3], need(len(PARTS) + 3) + 0.6); lengths.append(ml)
        inputs += ["-ss", str(WEAVE_FROM), "-i", WEAVE, "-loop", "1", "-t", "%.3f" % ml, "-i", mk]
        graph.append("color=c=0x%02X%02X%02X:s=%dx%d:r=30:d=%.3f[mg]" % (MAKER_GROUND + (W, H, ml)))
        graph.append("[%d:v]fps=30,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=%.3f[mw]" % (n, ml))
        graph.append("[mg][mw]overlay=0:%d:shortest=1[mb];[mb][%d:v]overlay=0:0,format=yuv420p,settb=1/30,setsar=1[p%d]" % (WEAVE_Y, n + 1, len(PARTS) + 3)); n += 2
    cur = "p0"; at = 0.0; starts = [0.0]
    for i in range(1, len(lengths)):   # each part fades into the next
        at += lengths[i - 1] - FADE; starts.append(at)
        graph.append("[%s][p%d]xfade=transition=fade:duration=%s:offset=%.3f[x%d]" % (cur, i, FADE, at, i)); cur = "x%d" % i
    total = sum(lengths) - FADE * (len(lengths) - 1)
    maps = ["-map", "[%s]" % cur, "-an"]; spoken = []
    if said:
        for i, (p, secs) in enumerate(said):
            inputs += ["-i", p]
            t0 = starts[i] + (FADE + LEAD if i else lead) + (0.9 if rest and i == len(said) - 1 else 0)
            graph.append("[%d:a]adelay=%d:all=1[a%d]" % (n + i, t0 * 1000, i))
            print("  %5.1f to %5.1f" % (t0, t0 + secs)); spoken.append((t0, secs))
        graph.append("".join("[a%d]" % i for i in range(len(said))) + "amix=inputs=%d:normalize=0,loudnorm=I=-16:TP=-1.5,apad=whole_dur=%.3f[%s]" % (len(said), total, "a" if o.no_music else "say"))
        if not o.no_music:
            inputs += ["-stream_loop", "-1", "-i", MUSIC]; m = n + len(said)
            graph.append("[say]asplit[say1][say2]")
            graph.append("[%d:a]aresample=48000,volume=%s,atrim=0:%.3f,afade=t=in:d=1.5,afade=t=out:st=%.3f:d=3[mu]" % (m, MUSIC_LEVEL, total, total - 3))
            graph.append("[mu][say2]sidechaincompress=threshold=0.03:ratio=5:attack=120:release=900[duck]")
            graph.append("[say1]aresample=48000[say3];[say3][duck]amix=inputs=2:normalize=0,alimiter=limit=0.9[a]")
        maps = ["-map", "[%s]" % cur, "-map", "[a]", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2"]
    cmd = ["ffmpeg", "-v", "error", "-y"] + inputs + ["-filter_complex", ";".join(graph)] + maps + ["-t", "%.3f" % total,
           "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True)
    print(os.path.basename(out), "%.1f s" % total, "%.1f MB" % (os.path.getsize(out) / 1e6))
    if o.read_along and said: read_along(out, [OPEN[3]] + [p[6] for p in PARTS] + [CLOSE[3]] + rest, spoken, tmp)
    if o.preview and total > 30: print("too long for an app preview: %.1f s (30 at most)" % total)


def read_along(film, texts, spoken, tmp):
    """A copy of the film to read from. Each line is on the screen from a second before it is said; its words turn amber one after
    another through the line's time (shared out by the words' lengths, a little more after a stop), so the pace can be followed."""
    def clock(t): t = max(0, t); return "%d:%02d:%05.2f" % (t // 3600, t % 3600 // 60, t % 60)
    early = 1.2; events = []
    for text, (t0, secs) in zip(texts, spoken):
        words = text.replace("...", ".").split()
        weight = [len(w) + (4 if w[-1] in ".?!" else 2 if w[-1] in "," else 0) + 1 for w in words]; unit = secs * 100 / sum(weight)
        body = "{\\k%d}" % round(early * 100) + " ".join("{\\kf%d}%s" % (round(x * unit), w) for x, w in zip(weight, words))
        events.append("Dialogue: 0,%s,%s,Line,,0,0,0,,%s" % (clock(t0 - early), clock(t0 + secs + 0.3), body))
    ass = "\n".join(["[Script Info]", "ScriptType: v4.00+", "PlayResX: %d" % W, "PlayResY: %d" % H, "WrapStyle: 0", "", "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        "Style: Line,Josefin Sans,64,&H003CA8F0,&H00F7F4F2,&H00100C0A,&HE6100C0A,-1,0,0,0,100,100,0,0,3,18,0,2,70,70,120,1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"] + events) + "\n"
    f = open(os.path.join(tmp, "lines.ass"), "w", encoding="utf-8"); f.write(ass); f.close()
    os.makedirs(os.path.join(tmp, "fonts"), exist_ok=True); shutil.copy(FONT, os.path.join(tmp, "fonts"))
    out = film.replace(".mp4", "-read-along.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.abspath(film), "-vf", "subtitles=lines.ass:fontsdir=fonts", "-af", "volume=0.35",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
                    os.path.abspath(out)], check=True, cwd=tmp)   # run in the folder of the lines: the filter's own path rules are then no matter
    print(os.path.basename(out), "%.1f MB" % (os.path.getsize(out) / 1e6))


main()
