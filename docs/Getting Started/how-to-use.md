---
title: How to use Radar4You
excerpt: Open a radar, read a storm, check warnings, and save what you see. No radar experience needed.
deprecated: false
hidden: false
icon: fa-solid fa-satellite-dish
metadata:
  title: How to use Radar4You
  description: Open live or past weather radar in your browser, read a storm, check warnings, set alerts and save a GIF.
  robots: index
---

Radar4You shows live and past weather radar for the whole United States in your browser. There is nothing to install, but you can add it as an app: open **...** and press **Help and shortcuts** to see how.

<Callout icon="fa-circle-exclamation" theme="error">
### Not for safety decisions

Radar4You is not an official source, and it can lag or fail. When weather is dangerous, follow warnings from the [National Weather Service](https://www.weather.gov).
</Callout>

## Start in one minute

1. **Pick a radar.** Click a radar triangle on the map, or click the radar's name at the top left and search for a city.
2. **Look at the colors.** The map starts on Reflectivity, which shows how hard it is raining. Red and pink are the strongest storms.
3. **Press play.** The bar at the bottom loops through the last scans, so you can see where the storms are heading.
4. **Click a storm.** You see its size, spin, hail and path.

Not sure what something means? Click any symbol on the map, or any word with a dotted underline.

<Callout icon="fa-lightbulb" theme="okay">
### New to radar?

Press **Learn**. It teaches you to read each kind of radar picture with real storms. The main part takes about 15 minutes.
</Callout>

## Move around

<Tabs>
<Tab title="Computer">

Drag the map to move. Scroll to zoom. Click anything on the map to find out what it is.

</Tab>
<Tab title="Phone or tablet">

Drag with one finger to move. Pinch to zoom. Tap anything on the map to find out what it is.

</Tab>
<Tab title="Keyboard">

Hold `Shift` and press an arrow key to move. Press `+` or `-` to zoom. Press `Enter` to pick the middle of the map.

</Tab>
</Tabs>

What you see depends on how close you are:

- **Zoom in** and nearby radars fill in around the one you picked.
- **Zoom out** and a national map from NOAA covers the country. It has no wind products, because NOAA does not make them.

## Choose what the radar shows

Pick a product on the left. On a phone, press **Products**.

| You want to know | Choose | Look for |
| --- | --- | --- |
| How hard is it raining? | Reflectivity | Red and pink |
| Which way is the wind blowing? | Velocity | Green moves toward the radar, red moves away |
| Is a storm spinning? | Storm-relative, Rotation | Green and red side by side in a small spot |
| Is it rain, hail or debris? | Correlation | Low values inside a strong storm |
| How tall is the storm? | Echo tops | High values |
| Could it hail? | Hail size | The largest numbers |

The radar scans at several angles, called **tilts**. The lowest one sees closest to the ground. Use the up and down arrow keys to look higher into a storm.

To compare products, press **2** or **4** at the top. The maps move together.

Drag the bar between two parts of the window to make one bigger: the maps, the 3D view, a slice or the panel on the right. Double-click the bar to put the usual size back. The button with two arrows makes the 3D view fill the screen.

## Go back in time

Press **Archive** and choose a date and time. Older storms go back to the 1990s.

You can also link straight to a radar or a moment. Add one of these to the end of the site's address:

| Ending | Opens |
| --- | --- |
| `#KTLX` | The Oklahoma City radar, live |
| `#KTLX-201305202021` | The same radar on May 20, 2013 at 20:21 UTC |
| `#learn` | The tutorial |

Press **10 more** at either end of the time bar to load more scans.

## Look inside a storm

- **3D:** press **3D**, then drag a square over a storm, or click one. Drag the picture to turn it. **Real** shows what the storm might look like from the ground, with flashes where a satellite saw lightning. The look of the cloud and the shape of each bolt are made up. The ground is real: aerial photos and elevation, though not from the day of the storm. A radar cannot look straight up, so the gap in the cloud right over it is filled in from the echo around it. **Shell** and **Cloud** show only what was measured.

What falls below the cloud follows the measurements: rain is as thick as the rain rate near the ground, hail and snow are paler, and the base is darker where the column holds more water (VIL). Rain that dries up on its way down ends in the air. The rain is drawn thinner than it would really look, evenly everywhere, so it does not hide the storm. Its streaks are made up.

From one scan to the next the storm glides along the way it moved. Between two scans that is an estimate, not a measurement. Scans more than 15 minutes apart do not glide, and nothing does when your device asks for reduced motion.

When the box or a slice is far from the selected radar, a closer radar's scan is used, and its name is shown.
  - **Adjust**, then **Follow the storm** keeps the square on the same storm from scan to scan. Drag the square to change where the storm sits in it.
  - **Updraft** draws arrows where the radar sees signs of strong rising air: a ZDR column or a weak echo vault. Radar does not measure rising air directly, so this is an estimate, and no arrows does not mean no updraft.
- **Slice:** press **Slice** and drag across a storm, or click two points, to see it from the side.
- **Sounding:** open **Tools**, press **Sounding** and click anywhere to see temperature, moisture and wind with height.
- **Measure:** open **Tools**, press **Measure** and drag between two points, or click each one.

Close to the radar, the top of a storm is missing, because the dish cannot tilt high enough. Pick a radar farther away to see all of it.

## Check warnings

Press **Warnings** to see what the National Weather Service has issued, most dangerous first. Click one to read what to do and the full text.

Warnings follow the scan on the map. When you step back or play a loop, they appear and disappear as they did at the time.

## Get alerts for your places

1. Press **Alerts**.
2. Turn on your live location, or add markers for places you care about.
3. Choose what to hear about: warnings, rain, lightning, hail, strong wind or rotation.
4. Turn on **Browser notifications** if you want them.

<Callout icon="fa-triangle-exclamation" theme="warn">
### Keep the page open

Alerts only work while Radar4You is open. Never use them as your only warning. Location and notifications also need a secure `https` address.
</Callout>

Warnings come from the National Weather Service. Arrival times and all other alerts are Radar4You's own estimates, and they can be wrong. Your places stay on your device.

## Save and share

Open **Save** at the top:

- **Save picture** saves the map as an image.
- **Make a GIF or picture** saves a loop of the map or the 3D view. You can add a sounding.
- **Share this view** gives a link to what is on screen. Your location is never in it.

To open a radar file from your computer, open **...** and press **Open Level II file**. You can also drag the file onto the map.

## Keyboard shortcuts

| Key | Does |
| --- | --- |
| `←` `→` | Previous or next scan |
| `↑` `↓` | Higher or lower tilt |
| `Space` | Play or pause |
| `End` | Newest scan |
| `1` to `0` | The first ten products |
| `P` | One, two or four maps |
| `V` | 3D |
| `X` | Slice |
| `E` | Sounding |
| `M` | Measure |
| `W` | Warnings |
| `Esc` | Cancel |

Press **?** in the app for the full list and all map symbols.

## If something looks wrong

<Accordion title="The storm in 3D is empty" icon="fa-circle-question">

The box may hold no rain, or the radar may still be finding the top of the storm. The message in the box says which.

</Accordion>

<Accordion title="There is no velocity when I zoom out" icon="fa-circle-question">

NOAA makes no national wind map. Zoom in, or pick a radar.

</Accordion>

<Accordion title="My location does not work" icon="fa-circle-question">

Browsers only allow it on `https` addresses, and only after you agree.

</Accordion>

<Accordion title="It loads slowly" icon="fa-circle-question">

Each scan is a large file, often 5 MB or more. Scans you have already opened are saved on your device and load faster next time.

</Accordion>
