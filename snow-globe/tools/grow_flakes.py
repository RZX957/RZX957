"""Grows the snow crystals used by index.html and packs them into one greyscale atlas (flakes.webp).

Crystals: Reiter's cellular model of vapour diffusion on a hexagonal grid. Clumps: several crystals
piled at random angles, because most real flakes are broken aggregates, not perfect stars.
Usage: python3 grow_flakes.py out.webp        (needs numpy, pillow)
"""
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageFilter, ImageDraw

C = 256


def grow(p):
    a, b, g, n = p
    m = n // 2
    s = np.full((n, n), b); s[m, m] = 1
    q, r = np.meshgrid(np.arange(n) - m, np.arange(n) - m)
    inside = np.maximum(np.maximum(abs(q), abs(r)), abs(q + r)) < m - 2
    nb = [(0, 1), (0, -1), (1, 0), (-1, 0), (1, -1), (-1, 1)]
    for _ in range(9000):
        ice = s >= 1
        rec = ice.copy()
        for d in nb: rec |= np.roll(ice, d, (0, 1))
        u = np.where(rec, 0, s)
        avg = sum(np.roll(u, d, (0, 1)) for d in nb) / 6
        s = np.where(rec, s + g, 0) + u + a / 2 * (avg - u)
        s[~inside] = b
        if (s[m, :] >= 1).nonzero()[0].max() - m > m * .84: break
    h = np.where(s >= 1, .55 + .45 * np.clip((s - 1) / .9, 0, 1), 0)
    # axial hex coordinates -> square pixels, 4x supersampled
    k = C * 4; y, x = (np.mgrid[0:k, 0:k] - k / 2) / (k / 2) * m * .84 * 1.13
    rr = y / (np.sqrt(3) / 2); qq = x - rr / 2
    im = h[np.clip(np.rint(rr) + m, 0, n - 1).astype(int), np.clip(np.rint(qq) + m, 0, n - 1).astype(int)]
    im[np.hypot(x, y) > m * .84 * 1.1] = 0
    return Image.fromarray((im * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(3)).resize((C, C), Image.LANCZOS)


def plate(seed):
    k = C * 4; im = Image.new('L', (k, k)); d = ImageDraw.Draw(im); c = k / 2
    P = lambda r, o=0: [(c + r * k * np.cos(np.pi / 3 * i + o), c + r * k * np.sin(np.pi / 3 * i + o)) for i in range(6)]
    for r, v in ((.42, 200), (.395, 140), (.27, 185), (.25, 150), (.12, 220), (.10, 165)) if seed else ((.42, 215), (.39, 150), (.2, 205), (.17, 150)):
        d.polygon(P(r), fill=v)
    for x, y in P(.41): d.line([(c, c), (x, y)], fill=235, width=14)
    if seed:
        for x, y in P(.31, np.pi / 6): d.line([(c, c), (x, y)], fill=190, width=8)
    return im.filter(ImageFilter.GaussianBlur(4)).resize((C, C), Image.LANCZOS)


def clump(stars, rng):
    out = np.zeros((C, C))
    for i in range(rng.integers(5, 10)):
        im = stars[rng.integers(len(stars))]
        sc = rng.uniform(.34, .66); th = rng.uniform(0, 6.28); sq = rng.uniform(.35, 1); al = rng.uniform(0, 6.28)
        M = np.array([[np.cos(al), -np.sin(al)], [np.sin(al), np.cos(al)]]) @ np.diag([1, sq]) @ np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]]) * sc
        rad = (.5 - sc * .5) * C * .8 * np.sqrt(rng.uniform()); an = rng.uniform(0, 6.28)
        o = np.array([rad * np.cos(an), rad * np.sin(an)]) if i else np.zeros(2)
        I = np.linalg.inv(M); t = np.array([C / 2, C / 2]) - I @ (np.array([C / 2, C / 2]) + o)
        a = np.asarray(im.transform((C, C), Image.AFFINE, (I[0, 0], I[0, 1], t[0], I[1, 0], I[1, 1], t[1]), Image.BICUBIC)) / 255
        out = np.maximum(out, a * rng.uniform(.7, 1)) + .22 * np.minimum(out, a)
    y, x = (np.mgrid[0:C, 0:C] - C / 2) / (C / 2)
    out *= np.clip((1 - np.hypot(x, y)) / .1, 0, 1)
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(.6))


if __name__ == '__main__':
    params = [(1, .5, .0005, 241), (2, .35, .001, 241), (1, .3, .003, 221), (1, .6, .001, 241), (1, .4, .001, 241)]
    with ProcessPoolExecutor() as ex: stars = list(ex.map(grow, params))
    rng = np.random.default_rng(25)
    cells = stars + [plate(0), plate(1)] + [clump(stars, rng) for _ in range(9)]
    atlas = Image.new('L', (C * 4, C * 4))
    for i, im in enumerate(cells): atlas.paste(im, (i % 4 * C, i // 4 * C))
    atlas.save(sys.argv[1], quality=88, method=6)
