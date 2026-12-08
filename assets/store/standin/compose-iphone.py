"""The App Store pictures for the iPhone, composed from the raw phone shots (capture.mjs --phone writes them to ../iphone/raw).

    python assets/store/standin/compose-iphone.py

Each picture is 1320 x 2868 (Apple's 6.9 inch size), 24-bit RGB: a caption of two lines over the shot, the shot whole in a round-
cornered frame. The shots are the real extension on the made-up stand-in pages; nothing here draws a cover or a control.
Writes ../iphone/made/shot-N-<name>.png. The typeface is Josefin Sans (scripts/standin/fonts, SIL Open Font License).
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", "iphone", "raw"); OUT = os.path.join(HERE, "..", "iphone", "made")
FONT = os.path.join(HERE, "..", "..", "..", "scripts", "standin", "fonts", "JosefinSans[wght].ttf")
W, H = 1320, 2868
GROUND_TOP, GROUND_FOOT, INK, DIM, AMBER = (20, 24, 31), (10, 12, 16), (242, 244, 247), (170, 180, 194), (240, 168, 60)
SHOTS = [
    ("shot-1-news.png", "shot-1-ads-become-art.png", "Ads become art", "Nature, the cosmos, and classic art"),
    ("shot-2-feed.png", "shot-2-sponsored-posts.png", "Sponsored posts, covered", "Your feed stays where it was"),
    ("shot-3-intermission.png", "shot-3-video-ads.png", "Calm through video ads", "A cover and a countdown until your show is back"),
    ("shot-4-quickbar.png", "shot-4-quick-bar.png", "Reveal, report, or pause", "One tap on the PRISM button"),
    ("shot-6-menu.png", "shot-5-each-site.png", "A switch for every site", "No account. No tracking."),
]


def face(size, weight):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_axes([weight])
    return f


os.makedirs(OUT, exist_ok=True)
for raw, name, line, under in SHOTS:
    im = Image.new("RGB", (W, H))
    px = im.load()
    for y in range(H):   # the ground: a slow fall from the top colour to the foot's
        t = y / (H - 1); c = tuple(round(GROUND_TOP[i] + (GROUND_FOOT[i] - GROUND_TOP[i]) * t) for i in range(3))
        for x in range(W): px[x, y] = c
    d = ImageDraw.Draw(im)
    big = face(104, 700)
    while d.textlength(line, font=big) > W - 150: big = face(big.size - 4, 700)
    small = face(50, 400)
    while d.textlength(under, font=small) > W - 150: small = face(small.size - 2, 400)
    d.text((W / 2, 150), line, font=big, fill=INK, anchor="mm")
    d.rectangle([W / 2 - 60, 232, W / 2 + 60, 238], fill=AMBER)
    d.text((W / 2, 300), under, font=small, fill=DIM, anchor="mm")
    shot = Image.open(os.path.join(RAW, raw)).convert("RGB")
    sw = 1096; sh = round(shot.height * sw / shot.width)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    x0 = (W - sw) // 2; y0 = 410; r = 76; edge = 10
    d.rounded_rectangle([x0 - edge, y0 - edge, x0 + sw + edge, y0 + sh + edge], radius=r + edge, fill=(46, 52, 62))
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw - 1, sh - 1], radius=r, fill=255)
    im.paste(shot, (x0, y0), mask)
    assert y0 + sh + edge <= H, "the shot does not fit"
    im.save(os.path.join(OUT, name), optimize=True)
    print(name, im.size, im.mode)
