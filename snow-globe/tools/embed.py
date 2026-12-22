"""Puts an atlas made by grow_flakes.py into index.html.  Usage: python3 embed.py flakes.webp ../index.html"""
import base64, re, sys
b = 'data:image/webp;base64,' + base64.b64encode(open(sys.argv[1], 'rb').read()).decode()
h = open(sys.argv[2]).read()
h, n = re.subn(r"const FLAKES = '[^']*'", lambda _: f"const FLAKES = '{b}'", h)
assert n == 1
open(sys.argv[2], 'w').write(h)
