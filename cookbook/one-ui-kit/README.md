# One UI black and red kit

Four wallpapers at 1440 x 3120 (the Galaxy S25 Ultra's screen size) and twenty 512 px icons, all drawn from SVG.

- `wallpapers/` and `icons/`: the finished pictures. Copy them to the phone.
- `index.html`: preview page with setup steps for Good Lock's Theme Park.
- `src/`: the SVG sources. Rebuild with `node src/build.mjs && python3 src/finish.py` (needs Playwright, Pillow and NumPy, and the internet for the title font).

`finish.py` adds one step of noise to the dark gradients so they don't show bands, and leaves pure black untouched for AMOLED screens.

Not tested on a phone. Whether Theme Park accepts a custom picture for an icon depends on its version.
