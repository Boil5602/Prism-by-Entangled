#!/usr/bin/env python
"""The stand-in pages put at https://prism.entangled.world/demo/ : made-up sites with made-up ads, for a demonstration on a phone
and for a store's reviewer (2026-12-08).

    python scripts/release/publish-demo.py [--dry-run] [--daytime]

Uploads assets/store/standin/news.html, feed.html, video.html and pics.js to the bucket's demo/ folder (the art pool's bucket,
credentials in ~/.prism/tigris.env), each readable by anyone and kept five minutes by a browser. The pages hold no script of
PRISM's and fetch nothing but pics.js. On a weekday an upload waits for the evening (the public-after-hours rule), --daytime to
override.
"""
import io, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import eastern

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "assets", "store", "standin")
FILES = {"news.html": "text/html; charset=utf-8", "feed.html": "text/html; charset=utf-8", "video.html": "text/html; charset=utf-8", "pics.js": "text/javascript; charset=utf-8"}
dry = "--dry-run" in sys.argv
for n in FILES:
    if not os.path.exists(os.path.join(SRC, n)): sys.exit("no " + n)
print("demo pages: %s" % ", ".join(FILES))
if dry: print("dry run: nothing sent"); sys.exit(0)
if eastern.daytime() and "--daytime" not in sys.argv and os.environ.get("PRISM_DAYTIME") != "1":
    sys.exit("it is a weekday before 6 PM Eastern: an upload waits for the evening (--daytime to override); nothing sent")
import boto3
env = {}
with io.open(os.path.expanduser("~/.prism/tigris.env"), encoding="utf-8") as f:
    for line in f:
        if "=" in line: k, v = line.strip().split("=", 1); env[k] = v
s3 = boto3.client("s3", endpoint_url=env["AWS_ENDPOINT_URL_S3"], region_name="auto", aws_access_key_id=env["AWS_ACCESS_KEY_ID"], aws_secret_access_key=env["AWS_SECRET_ACCESS_KEY"])
for n, ctype in FILES.items():
    with io.open(os.path.join(SRC, n), "rb") as f: data = f.read()
    s3.put_object(Bucket=env["BUCKET_NAME"], Key="demo/" + n, Body=data, ContentType=ctype, CacheControl="public, max-age=300", ACL="public-read")
    print("sent: https://prism.entangled.world/demo/%s (%d bytes)" % (n, len(data)))
