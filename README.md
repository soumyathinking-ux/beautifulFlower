# Beautiful Flower Valley

Every time you open the page, it paints a new valley full of flowers. The time of day, hills, sky, clouds, flower species and colours are all random. The flowers and grass sway in a gentle wind.

## Run it

Open `index.html` in a browser. It doesn't need a build step, a server or any dependencies.

## Controls

| Action | What it does |
| --- | --- |
| Click / tap / Space | Paint a new valley |
| S | Save the current view as a PNG |
| `?seed=12345` in the URL | Reopen a valley you liked. The current seed is shown in the corner. |

## What gets randomised

- **Time of day:** dawn, morning, noon, golden hour, sunset, dusk or night. The most flattering light (golden hour and sunset) is picked most often. Each time has its own sky, light colour, haze, clouds, sun or moon, and stars.
- **Landscape:** a **meadow valley** with scattered groves, a **forest valley** with pine and leafy woods, or a **jungle valley** with steep green mountains, dense canopy, palms, heavy mist and big fronds framing the view. Most valleys get a **river** that winds through the low gaps between the hills, reflects the sky, and catches the sun or moon.
- **Flowers:** 4–7 species per valley, drawn from daisies, cosmos, poppies, roses, star clusters, coneflowers, tulips, bellflowers, lupine/lavender spikes and allium globes. Their colours come from one palette per scene (wild, analogous, pastel, warm, cool or complementary). The flowers grow in natural drifts and patches, get bigger as they get closer, and fade into the haze further away.
- **Life:** wind gusts that roll across the meadow, sparkles drifting down the river, and pollen and petals by day.
  - **Birds that suit the time of day:** songbirds and swallows in the morning, a hawk circling at noon, V-shaped formations of geese at golden hour and sunset, and bats at dusk and night. Jungles get colourful parrots.
  - **Butterflies** flutter between flowers, land, slowly open and close their wings, then fly on.
  - **Fireflies** glow at dusk and night.

## How it looks realistic

- The sky, clouds, mountains and hillsides are shaded pixel by pixel when a valley is generated. The sun gets a soft haze around it, clouds are lit from the sun's side, and slopes facing the sun are lighter.
- The hills have dry and lush patches, shadows from passing clouds, grass texture, and haze that thickens with distance. Peaks can have snow.
- Petals are irregular, with colour that changes from base to tip and with veins. Flowers are lit from the sun's side, and petals glow when the sun is low behind them.
- Grass blades catch the light at their tips, and wild grasses with seed heads sway among the flowers.
- Finishing touches: a glow around the sun, sun rays, a vignette, a colour tint matched to the time of day, and fine film grain.

## Files

- `index.html`: the page
- `style.css`: full-screen canvas and the hint pill
- `valley.js`: all of the scene generation and animation
