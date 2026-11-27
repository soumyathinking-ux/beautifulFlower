# Beautiful Flower Valley

Every time you open the page, it paints a new valley full of flowers. The time of day, hills, sky, clouds, flower species and colours are all random. The flowers and grass sway in a gentle wind.

## Run it

Open `index.html` in a browser. It doesn't need a build step, a server or any dependencies.

## Controls

| Action | What it does |
| --- | --- |
| Click / tap / Space | Paint a new valley |
| S | Save the current view as a PNG |
| M or the speaker button | Turn the nature sounds on or off |
| `?seed=12345` in the URL | Reopen a valley you liked. The current seed is shown in the corner. |

## What gets randomised

- **Time of day:** dawn, morning, noon, golden hour, sunset, dusk or night. The most flattering light (golden hour and sunset) is picked most often. Each time has its own sky, light colour, haze, clouds, sun or moon, and stars.
- **Landscape:** either an open **meadow valley**, or a lush **tropical valley** with steep green mountains and heavy mist. Most valleys get a **river** that winds through the low gaps between the hills, reflects the sky, and catches the sun or moon.
- **Flowers:** 4–7 species per valley, drawn from daisies, cosmos, poppies, roses, star clusters, coneflowers, tulips, bellflowers, lupine/lavender spikes and allium globes. Their colours come from one palette per scene (wild, analogous, pastel, warm, cool or complementary). The flowers grow in natural drifts and patches, get bigger as they get closer, and fade into the haze further away.
- **Life:** wind gusts that roll across the meadow, sparkles drifting down the river, and pollen and petals by day.
  - **Birds that suit the time of day:** songbirds and swallows in the morning, a hawk circling at noon, V-shaped formations of geese at golden hour and sunset, and bats at dusk and night. Jungles get colourful parrots.
  - **Butterflies** flutter between flowers, land, slowly open and close their wings, then fly on.
  - **Fireflies** glow at dusk and night.
  - **Deer** graze in meadow valleys: they lift their heads to look around, wander a few steps, flick their tails, and sometimes have a spotted fawn with them.
- **Water:** besides rivers, a valley can have a **lake** in the valley floor (misty in the early morning) and a **waterfall** pouring down a mountain cliff, often feeding the river.
- **Seasons and weather:** some meadows are in **autumn**, with golden grass and drifting orange leaves. Some days bring a light **rain shower**, sometimes with a **rainbow**. A rainbow only appears with the sun behind you, so those scenes leave the sun out of view.
- **Sound** (speaker button, or press **M**): every sound is generated live in the browser. There's wind that rises with the gusts, flowing water, the waterfall's roar, rain, birdsong by day, crickets and the odd owl at night, and insects humming in the jungle. Sound starts off because browsers don't allow pages to start sound on their own; the site remembers your choice.

## How it looks realistic

- The sky, clouds, mountains and hillsides are shaded pixel by pixel when a valley is generated. The sun gets a soft haze around it, clouds are lit from the sun's side, and slopes facing the sun are lighter.
- The hills have dry and lush patches, shadows from passing clouds, grass texture, and haze that thickens with distance. Peaks can have snow.
- Petals are irregular, with colour that changes from base to tip and with veins. Flowers are lit from the sun's side, and petals glow when the sun is low behind them.
- Grass blades catch the light at their tips, and wild grasses with seed heads sway among the flowers.
- The lake mirrors the bank, the hills and the sky behind it, broken up by small ripples.
- The camera focuses on the middle distance, so the closest flowers are softly out of focus, as in a photo.
- Finishing touches: a glow around the sun, sun rays, a vignette, a colour tint matched to the time of day, and fine film grain.

## Files

- `index.html`: the page
- `style.css`: full-screen canvas and the hint pill
- `valley.js`: all of the scene generation and animation
