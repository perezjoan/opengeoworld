# Changelog

OpenGeoWorld follows [semantic versioning](https://semver.org). Each version is a git tag (`vX.Y.Z`).

## v1.3.0 (2026-12-23)

**Engine**
- The world now runs on [Relief.js](https://github.com/perezjoan/reliefjs) instead of a stripped copy of awe. Same look, same controls, same speeds; what is behind walls or too small to see is no longer drawn (about twice the frame rate in midtown Manhattan, 700 m radius, on a desktop graphics card), and the shaders are prepared before the world shows.
- Added to the engine for OpenGeoWorld: the haze that hides the border of the terrain, and the sun colour, ambient light and tone mapping of the lighting.
- A long fall is capped at 60 m/s.

## v1.2.0 (2026-12-16)

People, traffic and the facades of each region of the world. (No v1.1.0 was released.)

**People and traffic** (a layer toggle, off by default)
- Low-poly walkers on the sidewalks and paths, cars in their lanes (on the left where people drive on the left), scooters for most vehicles in South and South-East Asia; in the 3D preview and in the world, never in the downloads.
- How many follows the real population: GHS-POP 2025 (European Commission JRC, about 100 m), read straight from its 12.3 GB cloud file with range requests (about 1 MB at most for most places). Up to 1,100 walkers and 400 cars in a dense centre (400 and 200 on phones), a few dozen in a small town, almost nobody in the countryside. Method, formulas and limits in the README.
- People in the parks, gardens and village greens: groups talking, people sitting or reading, children playing, as many as the residents within a ten-minute walk say.

**Facades and buildings**
- About 250 facade and roof tiles for 19 regions of the world instead of one European set; how often each style appears, the shopfronts and the roof coverings follow the region.
- Buildings with no height and no floor count in OpenStreetMap get one from GHS-BUILT-H (average building height, about 100 m) instead of a default.
- Overture Maps buildings as an option, for places where OpenStreetMap lacks many footprints. City walls with the Overpass option.
- Temples, stupas and pagodas get their own roof shapes.

**Streets, trees, ground**
- Streets whose width is only estimated are fitted between the buildings that line them.
- Trees where the aerial photo shows crowns and the map has none; palms, shade trees and deeper greens in the tropics.
- The sea is levelled at 0 m, and the gaps of the national terrain models at the coast and borders are filled.
- By the French border, the other side gets OpenStreetMap's buildings and roads.

**World**
- Sky, haze, sun and shadows fitted to the size and the latitude of the place: the border of the terrain fades into the sky.

**Fixes**
- Stray pixels in the worldwide terrain tiles no longer dig holes or raise spikes.
- Blank or plain-colour aerial photos outside a national service's coverage fall through to the next source.

## v1.0.1 (2026-11-25)

**Fix**
- Étretat and the Pays de Caux coast (Cap d'Antifer) were outside the simplified France outline, so they got OpenStreetMap buildings, Esri photos and worldwide terrain instead of IGN's measured buildings, 20 cm photos and 1 m terrain. One offshore point added to the outline (`apps/web/src/geo.js`); Normandy, the Channel coast and the borders checked.

## v1.0.0 (2026-11-25)

First public release: any place on Earth as an interactive 3D city, built in the browser from open data, with no API key, no server and nothing to install.

**Pick a Location**
- Search or pick a point on the map, radius 100 m to 1 km; the base map uses OpenFreeMap, or CARTO tiles where the browser blocks OpenFreeMap (Brave Shields).

**Build the 3D Map**
- Buildings from IGN BD TOPO (France, measured heights and roof rises) or OpenStreetMap (vector tiles worldwide, Overpass option), with roofs and a generated photo facade library (stone, render, brick, glass, concrete, industrial, houses, shopfronts).
- Terrain from the sharpest open model for the place: IGN RGE ALTI 1 m (France), USGS 3DEP (US), GSI 5 m (Japan), AWS Terrain Tiles elsewhere.
- Aerial imagery draped on the ground and roofs: IGN, swisstopo, PDOK, basemap.at, PNOA, GSI, Esri World Imagery, NAIP, Sentinel-2; zoom chosen so roofs stay sharp up to 1 km.
- Rivers carved into the terrain with vertical quay walls, including the walls between lower quays and streets; bridges as straight decks across all their pieces, with a stone slab and parapets.
- Roads, sidewalks, railways and trams draped on the terrain; ramps keep their slope; no terrain pokes through the roads.
- Street trees (OpenStreetMap via 5 Overpass servers, added when they arrive), woods and parks; no trees on carriageways.
- Every layer labelled measured, mapped, estimated or generated, with toggles for the generated details.

**Fly / Walk**
- The place opens in the awe engine (by oncyber): drone start, landing and walking with a low-poly avatar at human scale, physics, animated water, live minimap.
- Phone layout with a folding step sheet and touch controls (joystick, swipe to look, ▲ ▼, Fly / Land, Jump).

**Downloads**
- GLB (local metres, georeference and provenance in its metadata), GeoJSON (WGS84, per-feature sources and certainty), 3D Tiles 1.1 (placed on the globe, EGM96 geoid heights).

**Site**
- Static files only (OVH or any host), Urban Geo Analytics branding, About / License / Contact pages, version shown in the app and in `build-info.json`.
