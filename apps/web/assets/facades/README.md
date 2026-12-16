# Photo facade library

Photo-real tiles for building walls, shopfronts and roofs, used by `src/facades.js`. Every picture here was generated for opengeoworld with an open-weights image model (Qwen-Image-Edit-2511, Apache-2.0); none is a photo of a real building and none comes from a third-party texture site. Like the rest of the repository they are released under the MIT licence, and you may also use them under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): no attribution needed.

| Files | What | Tile |
|---|---|---|
| `stone-*`, `render-*`, `brick-*`, `modern-*`, `concrete-*`, `industrial-*` | wall styles, several variants each; `<style>-<region>-*` are a region's own (`render-sea-1a`: a Thai shophouse upper floor) | one window bay × one storey, seamless both ways; the window is centred and the tile starts at the floor line |
| `house-render-*`, `house-brick-*`, `house-stone-*`, `house-wood-*` | single-family houses (and their garages), by wall material; `house-<material>-<region>-*` per region | one window bay × one storey, like the walls; `material` in library.json lets a brick house get a brick tile |
| `shop-*` | ground-floor shopfronts (`shop-<region>-*` per region) | one shopfront × the ground floor (pavement to the top of the sign band), seamless across |
| `roof-tiles`, `roof-slate`, `roof-zinc`, `roof-flat`, `roof-shingle`, `roof-metal`, `roof-kawara` | roof coverings seen from above (asphalt shingles, corrugated metal and Japanese glazed tiles are the regions' usual pitched roofs) | seamless both ways; on pitched roofs the picture's vertical runs down the slope |

All tiles are 512 × 512 JPEG; the real proportions are in `library.json`:

```json
{
  "storey_m": 3,
  "walls": { "stone": [{ "file": "stone-1.jpg", "aspect": 0.91, "mean": "#e2d8c6", "regions": ["weu"] }] },
  "shops": [{ "file": "shop-1.jpg", "aspect": 1.5, "mean": "#5d5248" }],
  "roofs": { "tiles": { "file": "roof-tiles.jpg", "metres": 2.5, "mean": "#a85a3c" } }
}
```

- `aspect`: width / height of the tile in reality. A wall tile is `aspect × 3 m` wide for a 3 m storey (the mesh stretches it to the building's real storey height); a shop tile is `aspect × 4.2 m` wide.
- `mean`: the tile's average colour. A building with a known colour (OSM `building:colour`, `roof:colour`) gets the variant closest to it, tinted a little further towards it.
- `metres`: size of one roof texture repeat.
- `regions`: the world regions the tile belongs to, as `facadeRegion` in `src/geo.js` names them: `weu` (France, Belgium, Luxembourg, Switzerland), `nor` (British Isles, Netherlands, Denmark), `cen` (Germany, Austria), `nrd` (Scandinavia, Finland, the Baltics), `sth` (Spain, Italy, Greece, Malta, Cyprus) and `prt` (Portugal), `est` (central and eastern Europe, Russia, the Caucasus, Central Asia), `nam` (USA, Canada) and `sbl` (the US Sun Belt), `lat` (Mexico to Patagonia, the Caribbean), `mena` (the Middle East, Turkey, Iran, Afghanistan, Libya, Egypt) and `mgh` (the Maghreb), `afr` (sub-Saharan Africa), `sas` (South Asia), `sea` (South-East Asia), `chn` (China, Taiwan, Hong Kong, Mongolia), `jpk` (Japan) and `kor` (Korea), `oce` (Australia, New Zealand, the Pacific). `prt`, `sbl`, `mgh` and `kor` sit inside `sth`, `nam`, `mena` and `jpk` and also use their tiles (`REGION_PARENT`). No `regions`: fits anywhere (glass towers, warehouses, a brutalist block). A build loads only its region's tiles, those for anywhere and its neighbours' (`REGION_FALLBACK` in `src/facades.js`), and uses them in that order: a Tokyo build asking for brick gets the Chinese brick rather than nothing.
- `maxH`: the tile stays on buildings up to that height (m) when the region has others (a shophouse front, a 19th-century terrace); `heritage`: only on heritage buildings (a carved palace front).

## Adding a tile

Any 512 × 512 JPEG that follows the rules in the table works: put it here and add an entry to `library.json` (the style names are the keys `facades.js` knows: `stone`, `render`, `brick`, `modern`, `concrete`, `industrial`, `house`). For a wall, cut exactly one bay wide and one storey high from a straight-on (orthographic) picture, and blend the edges so it repeats without a seam.

Which style a building gets when its data says nothing about its walls follows the region (`REGION_MIX` in `src/facades.js`: more brick in the north and in the US, render around the Mediterranean, panel blocks in the east, painted concrete in the tropics).

How these were made: a prompt per style (and, for the regional tiles, per region: a Lisbon azulejo front, a Soviet panel block, a Brooklyn brownstone, a Mumbai tower, a Japanese mansion…) asked for a strictly regular, perfectly frontal elevation; the bay and storey sizes were found from the repeat of the image's gradients (autocorrelation); the tile was cut in the middle of the plain wall between two storeys, centred on a window, and its edges were cross-faded with the next bay/storey.
