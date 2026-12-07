# Beautiful Flower Valley

**Author:** Soumyadeep Sarkar · [LinkedIn](https://www.linkedin.com/in/soumyadeep-sarkar-b6a784b6/) · Idea and design by me, code written with [Claude Code](https://claude.com/claude-code)

Every time you open the page, it builds a new 3D valley full of flowers. The time of day, sky, terrain, water, flowers and weather are all random. Tens of thousands of grass blades and flowers sway in the wind.

## Run it

The page uses JavaScript modules, which browsers only load from a web server, not from a file opened by double-clicking. To run it locally, start any static server in this folder, for example:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

On a hosting service like Netlify it works as-is, with no build step. three.js is included in `vendor/`, so the page doesn't depend on any other website.

It needs a browser with WebGL 2, which every current desktop and mobile browser has.

## Controls

| Action | What it does |
| --- | --- |
| Click / tap / Space | Build a new valley |
| Move the mouse | Look around a little |
| S | Save the current view as a PNG |
| M or the speaker button | Turn the nature sounds on or off |
| `?seed=12345` in the URL | Reopen a valley you liked. The current seed is shown in the corner. |
| `&quality=low`, `medium` or `high` | Override the automatic grass and flower density |

## What gets randomised

- **Time of day:** dawn, morning, noon, golden hour, sunset, dusk or night. Golden hour and sunset are picked most often. A physically based sky model sets the sky colour from the sun's position. Nights get a deep-blue starry sky, often with a moon.
- **Landscape:** a meadow or tropical valley, with rolling hills, flat valley floor, and distant ridged mountains (snow-capped in many meadow valleys).
- **Water:** most valleys get a **river** winding down the valley, and some get a **lake**. Water reflects the sky and mountains, with moving ripples and sun glints.
- **Grass and flowers:** up to about 170,000 grass blades and 14,000 flowers, all moving in the wind. There are 4–6 species per valley, from daisies, cosmos, poppies, roses, star clusters, coneflowers, tulips, bellflowers, lupine spikes and allium globes, each growing in natural drifts. Distant flower fields tint the hillsides.
- **Seasons and weather:** some meadows are in **autumn**, with golden grass. Some days bring a **rain shower**, often with a **rainbow**. A rainbow forms opposite the sun, so in those scenes the sun is behind you.
- **Life:**
  - Birds that suit the time of day: songbirds and swallows in the morning, a hawk circling at noon, geese in V formation at golden hour and sunset, and bats at night.
  - Butterflies that land on flowers.
  - Pollen in the air by day, and fireflies at dusk and night.
- **Sound** (speaker button or **M**): wind, flowing water, rain, birdsong, crickets, owls and tropical insects, all generated live in the browser.

## Files

- `index.html`, `style.css`: the page
- `src/main.js`: scene building, shaders, wildlife and the animation loop
- `src/noise.js`: seeded random numbers and noise
- `src/flowers.js`: the petal painters that draw each flower species into a texture
- `src/sound.js`: the synthesised nature sounds
- `vendor/`: three.js 0.169 and its Sky and Water add-ons (MIT licence, see `vendor/THREE-LICENSE`)
- `classic/`: the earlier 2D version, which still works on its own

## How I built this

I came up with this project and directed it from the first 2D painting to the 3D scene. [Claude Code](https://claude.com/claude-code), Anthropic's AI coding agent, wrote the code from my instructions.

- **My part:** the idea and the creative direction: what the valley should look like, what lives in it, what should be random, and each step of how it grew.
- **Claude Code's part:** the three.js 3D scene, the procedural terrain, flowers and weather, and the nature sounds generated in the browser, built to that direction.

**What this shows:** creative direction and step-by-step product design, and steering an AI agent through a graphics-heavy WebGL build.

This is how I like to work: turn an idea into a clear specification, then steer an AI agent through each iteration until the result does what I need. It is the same approach I bring to enterprise automation.

## Author

**Soumyadeep Sarkar**: [Connect on LinkedIn](https://www.linkedin.com/in/soumyadeep-sarkar-b6a784b6/)
