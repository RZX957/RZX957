# Christmas snow globe

A snow globe that counts down to midnight on 25 December in your own time zone. One HTML file, three.js from a CDN, needs WebGL 2.

- Drag to spin and shake, scroll or pinch to look closer
- S shakes it, T turns it over, the left and right arrows spin it, + and - zoom

`tools/grow_flakes.py` grows the snow crystals with Reiter's model; `tools/embed.py` puts the result into `index.html`.
