# Radar4You

Radar4You is a tool for reading storms: raw Level II radar, decoded and drawn in the browser. The people using it are chasers, spotters and weather-obsessed analysts, often at night, often in a hurry. The interface has one job, which is to get out of the way of the data and answer the next question fast.

## Principles

1. **The data owns the color.** Radar imagery uses the whole spectrum, so the interface does not. Surfaces are slate, text is pale, and one accent does the pointing.
2. **Ember means now.** The selected product, the tilt in view, the scan on screen, the storm being tracked. It is never a status or a decoration.
3. **Controls are pictures of the thing.** Tilts are drawn as real beams, scans as a strip of storm intensity, products with their live color table. If a control can carry information, it should.
4. **Say it in words.** "Possible tornado debris", not "TDS". Abbreviations live in tooltips.

## Color

The palette is a storm at dusk. `night`, `land`, `panel` and `raised` step up through slate; `ember` is low sun on mammatus cloud. There is one dark theme by design: a light one would ruin night vision and shift how radar colors read.

| Role | Tokens |
| --- | --- |
| Surfaces, back to front | `night`, `land`, `panel`, `raised` |
| Edges | `line` for hover and rules, `edge` for input borders and tracks |
| Text | `cloud` primary, `mist` secondary, `ember-ink` on ember |
| Selection | `ember` |
| Drawn by the person | `hail`: section lines, rulers, 3D box, focus rings |
| Warnings | `tornado`, `severe`, `flood`, `marine`, `snow`, `watch` |

Warning colors follow the conventions forecasters already know. Red and green are both in that set, so shape always backs them up: flood outlines are dashed, tornado outlines are heavier, and every warning is named in the list.

Lines over radar imagery get a dark casing (`night` at 85%, 2.5px wider) so they survive any color beneath.

## Type

Barlow, a family drawn from California highway signs and plates, in two widths. **Barlow Semi Condensed** sets the interface at 500 and 600. **Barlow Condensed** sets readouts only: the value under the cursor, the clock, the station. Everything numeric uses tabular figures.

Sentence case throughout. No all-caps labels; station identifiers such as KTLX are the only capitals.

## Space and shape

A dense 4px rhythm: `space-2` between controls, `space-3` for panel gutters. Radii grow with elevation: `radius-sm` inside tables and strips, `radius-md` for controls, `radius-lg` for things that float. Docked panels are flush and have no shadow; only `shadow-float` lifts things over the map.

Controls are 32px tall for a mouse. On phones the panel tabs become a bottom bar and the product rail a drawer.

## Writing

- Name an action by its result: "View in 3D", "Slice it", "Load scans".
- Give units every time: "2.90 in", "beam 2.4 kft".
- An error says what happened and what to try: "KDMX has no archived scans around 2024-05-21 20:43 UTC. Try another time or radar."
- Derived values are estimates. Say "possible" and "expected", and point to National Weather Service warnings for safety decisions.

## Motion

Things move only when the person moves them. The radar loop is the one animation. Transitions stay under 160ms and stop under Reduce Motion.

## Icons

24px grid, 1.7px round strokes, no fill, drawn in `currentColor`. There is no logo yet: the name is set in Barlow Condensed 700, and the browser tab uses three ember beam arcs.

## Source

The source of truth is code: `src/styles/tokens.css` and `src/styles/components.css`. `design-system/build.mjs` regenerates these files from them.
