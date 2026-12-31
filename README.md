# Radar4You

**Open it: https://cha0s-corp.github.io/radar4you/**

Storm analysis from raw NEXRAD Level II data, entirely in the browser. Decoding, velocity unfolding, derived products and 3D all run client-side (web workers, WebGL 2 and three.js). It is not a warning service: follow the National Weather Service.

```sh
npm install
npm run dev                      # http://localhost:5173
npm test
npm run build && npm start       # http://127.0.0.1:4173  (PORT, HOST)
```

A link opens a radar directly: `/#KTLX` is live, `/#KTLX-201305202021` is archive (UTC). `/#learn` opens the tutorial, and `/#learn/hail` one lesson of it.

## What it does

- **Data**: live feed (sweeps appear as they finish), archive back to the 1990s, local files by drag and drop. Message 1 and Message 31, gzip or bzip2.
- **Whole country**: pan or zoom anywhere. The nearest radars load around the selected one, and NOAA's MRMS national composites fill in the rest (October 2020 onward): reflectivity, correlation, differential reflectivity, rotation, echo tops, VIL, VIL density, hail size and hail odds. NOAA makes no national velocity, spectrum width or phase. GOES satellite lightning from 2018.
- **Products**: reflectivity, velocity (unfolded, raw, storm-relative), spectrum width, CC, ZDR, PhiDP, KDP, rotation, composite, echo tops, VIL, VIL density, MEHS, POSH, echo type. Every tilt and every repeat low-level scan.
- **Views**: 1, 2 or 4 linked maps, cross-section, 3D view of any square you drag on the map (surface, see-through or an illustrated cloud with a bolt at the place of each real satellite lightning flash) that can follow a storm and mark a likely updraft, loop, with more scans loaded in either direction.
- **Outlooks and observations**: Storm Prediction Center risk areas (days 1 to 3) and mesoscale discussions as they stood at the time on screen, and airport weather with wind barbs, live and past.
- **Satellite**: GOES visible, infrared and water vapor under the radar, live and back to 2017, with the real image time.
- **Sharing**: a link can hold the whole view: radar, scan, map position, products and tilts. Your location, markers and placefile addresses are never in it.
- **Past storms**: 24 well-known storms, each with its official source. **Color-blind safe** tables for reflectivity, velocity and correlation.
- **Loop totals**: hail swaths, rotation tracks and rain totals over the loop, with the time covered and any gaps. Estimates from one radar.
- **Radar wind**: wind with height from the radar's own velocity, with helicity and shear where the levels allow it. Experimental: wind arrows where two radars cross at a good angle.
- **Storm signatures** (off at first): ZDR arcs, ZDR columns, hail spikes and weak echo vaults near storms, each with what was measured.
- **Storms**: cell detection and tracking, hail, rotation and debris markers, trends, 45-minute projection.
- **Arrival times and alerts**: when rain and storms should reach your location and saved markers, with an honest range, and optional browser notifications for warnings, rain, lightning, hail, wind, rotation and debris. Only while the page is open. `src/alerts` holds the logic.
- **Warnings when the page is closed** (optional, off by default): the server can send official warnings through the browser's push service. It stores a map square about 3 miles wide for the place you choose, until you turn it off or a message finds that the browser is gone. If the operator switches it off, people can still delete what is stored. Best effort: never rely on it for safety. Setup is at the top of `server/push.mjs`.
- **Warnings**: live from the National Weather Service API and historical, sorted by danger, with what to do first and the original text one click away.
- **Context**: storm reports, soundings for any point (hourly model, or the nearest balloon) with hodograph, placefiles, `.pal` color tables, markers, measuring.
- **Your location** (optional): opens the nearest radar and follows you. It needs https or localhost. A radar you picked yourself is never replaced.
- **Tutorial**: how to read each radar product, with loops of real storms, questions answered on a real map, and a practice storm. The core takes about 30 minutes.
- **Help for newcomers**: every map symbol can be clicked, and terms with a dotted underline explain themselves.
- **Export**: PNG, and GIF or video of the map or the 3D view (MP4 where the browser can, otherwise WebM), with a sounding if you like.
- **Chase mode**: large storm distances, closest approach and warnings, for a passenger. Straight-line estimates, worked out on the device.
- **Phones**: a layout of its own, with the same tools.
- **AI agents**: see below.

## Loading and cache

Files come straight from NOAA's public S3 buckets as parallel byte ranges. The lowest tilt of every scan is decoded and shown first; whole volumes follow, nearest the playhead first. Everything downloaded goes into a rolling cache in the browser (Cache Storage, or IndexedDB on plain http, up to 4 GB or 40% of the space the browser allows, least recently used out first). See or clear it under Layers, Saved scans.

## AI agents

An agent working in the browser can read the radar and move the view with 18 tools, such as `get_situation`, `assess_place` and `open_radar`. They are offered through WebMCP where the browser has it, and as `radar4you.tools()` and `await radar4you.call(name, args)` on the page. Your location is not shared with agents unless you turn that on under Layers, AI agent. The position then goes to whichever AI service runs the agent.

## Layout

| Path | Role |
| --- | --- |
| `src/radar` | Pure decoding and algorithms, no DOM |
| `src/engine` | Workers: volumes, a bzip2 pool, downloads and cache, national feeds |
| `src/data` | S3 archive, live chunks, warnings, soundings, placefiles |
| `src/render` | GPU radar layer, 3D views (Real uses three.js), map overlay, palettes |
| `src/alerts` | Arrival times, alert rules, notifications |
| `src/learn` | Tutorial lessons and loops |
| `src/agent` | Tools for AI agents |
| `src/ui`, `src/state.ts` | React shell and app state |
| `server` | Static server and placefile relay |
| `design-system` | Generated design system; run `gen.py` then `build.mjs` |

`/relay` exists because placefile hosts rarely allow cross-origin reads. It refuses private addresses and other origins, and listens on localhost by default. Put authentication in front of it before exposing it.

## Deploy

`npm run build && npm start` serves the app; any static host works too (see GitHub Pages below). `deploy/proxmox.sh` builds, releases into a Proxmox container that has Node, checks health and rolls back if that fails. Set `PVE` (ssh name of the host) and `CTID`, or put them in `deploy/local.env`.

### GitHub Pages

`.github/workflows/deploy.yml` tests every change and pull request, and publishes `main` to GitHub Pages. In the repository, under Settings, Pages, choose "GitHub Actions" as the source. `STATIC=1 npm run build` makes the same copy in `dist` for any other plain file host.

There is no server there, so two things are left out: placefiles by address (opening a placefile from your computer works, but its icons show as dots) and alerts while the page is closed. Everything else loads straight from its source.

### As an app

On https the browser can install Radar4You (Help shows how), and it opens without a network. The app's files are kept, about 3.5 MB; radar data still needs a connection. A new release is used from the next time the page is opened. On plain http browsers allow neither.

## Limits

Rotation, debris, hail, tracking, echo type, signatures, rain totals and two-radar wind are simplified implementations of published methods and have not been verified against operational output. "Rotation" is azimuthal shear in 10⁻² s⁻¹, not NROT. Do not use this for safety decisions; follow National Weather Service warnings.

## Credits and license

We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS). Other satellite pictures come from NOAA nowCOAST and the NOAA GOES archive.

Copyright (C) 2026 Radar4You contributors. Free software under the [GNU General Public License, version 3 or later](LICENSE), with no warranty.

Data: NOAA/NWS via AWS and Unidata, model soundings by [Open-Meteo](https://open-meteo.com) (CC BY 4.0; its free service is for non-commercial use and receives the coordinates you ask about), Iowa Environmental Mesonet, api.weather.gov. Map: OpenFreeMap, OpenMapTiles, OpenStreetMap. Ground in the Real 3D view: aerial photos from USGS The National Map, and elevation from [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS (Mapzen; sources include USGS 3DEP and SRTM, NOAA ETOPO1, and [others](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)). Both see which tiles you ask for, so roughly where your 3D box is. Included software: [notices](public/THIRD_PARTY_NOTICES.txt). Tutorial pictures: [credits](public/learn/CREDITS.md). Radar4You is not affiliated with or endorsed by NOAA or the National Weather Service.
