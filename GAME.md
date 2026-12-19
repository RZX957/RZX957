# PULP — Post-Scan Disposal

> *2029. The AI labs ran out of internet to read. So they bought every book on Earth and scanned them, page by page.
> The words went into the machine. The paper didn't. Somebody has to get rid of it. That somebody is you.*

A first-person, mobile-first browser game about crumpling and throwing paper. You work for **Pulp & Sons Disposal Co.** in the basement of **Omnivore AI**'s book-scanning facility. Dot from dispatch phones you with jobs, and job *N* is *N* books. Crumple each page and flick it into a bin, or feed it to the shredder. The pages never run out.

## Play

It's a static site with no build step. Serve the repo root and open it:

```bash
python3 -m http.server 8000
# open http://localhost:8000 (phones on the same network can use your LAN IP)
```

Any static host works (GitHub Pages, Netlify, etc.).

| Action | Touch / mouse |
| --- | --- |
| Crumple the page | **Hold** on the screen (a quick tap crumples fast) |
| Throw | **Flick up** toward a bin. A faster or longer flick throws further, and the flick's angle sets the direction |
| Curve shot | Curve your flick at the end to add spin (Magnus effect) |
| Shred instead | **Swipe down** on a flat page. You never miss with the shredder, but it pays less |

### Scoring
- Every page that lands in a bin pays out. You get bonuses for a **SWISH** (no rim), a **BANK SHOT** (off a wall or desk), a **BOUNCE IN**, and long **DOWNTOWN** throws.
- **Gold bins** pay ×3.
- Streaks raise your multiplier by ×0.5 every 3 in a row, up to ×4. A miss resets the streak, and that page comes back.
- Shredding pays a flat $2 and keeps your streak.

### Campaign → Overtime
1. **The Archive Contract** is 10 hand-written calls. Job 1 is 1 book, job 2 is 2 books, and so on up to 10, which makes **55 books**. Along the way you meet wind from a desk fan, gold bins, a bin that Gary from janitorial keeps moving, and several bins at once.
2. **Overtime** never ends. Each call is procedurally generated, with more books, more bins, and stronger wind. Progress saves automatically to `localStorage`.

## Tech
- **Three.js r187** is vendored in `vendor/three.min.js`, so nothing loads from a CDN.
- **Paper** (`src/paper.js`): every page is drawn to a canvas, with gibberish English from `src/gibberish.js` on both sides. The sheet is a deformable grid that crumples procedurally into a faceted, creased ball, and each one is seeded differently. A custom shader shows the correct side of the page on front and back faces.
- **Physics** (`src/physics.js`): a 240 Hz fixed step with quadratic air drag (a paper ball's terminal velocity is about 6 m/s), Magnus lift, wind, and wobble from the lumpy ball. Bins collide as cone-shaped shells with a rim. Balls collide with each other and fall asleep when they stop. The file has no dependencies, so it can be unit-tested in node.
- **Audio** (`src/audio.js`): 100% procedural Web Audio, with no sample files.
- **Hands** (`src/hands.js`): placeholder first-person hands animated with critically-damped springs.
- **World** (`src/world.js`): placeholder primitives plus procedural canvas textures (concrete, cinder block, wood, wire mesh). Swap in real models whenever you like.
- Fonts are EB Garamond, Special Elite and Oswald (SIL Open Font License), served locally from `assets/fonts`.

Debug hook: `window.__pulp` exposes `{ game, world, hands, camera, renderer, scene }`.
