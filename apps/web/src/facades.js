// Facades: one repeating tile per style (one bay wide x one storey high) plus shopfront tiles for
// ground floors and roofing textures.
// - Photo library (assets/facades/library.json): several photo tiles per style, generated for this
//   project and released with it (see assets/facades/README.md). Each tile knows its width/height
//   ratio, so a bay is as wide as the photo says, and its average colour, so a building with a known
//   colour gets the closest tile, nudged towards that colour. A tile may name the world regions it
//   belongs to (regions: ['nor', 'est'…], the codes of facadeRegion in geo.js); one without regions
//   fits anywhere (glass towers, warehouses). A build uses its region's tiles, then its neighbours'
//   (REGION_FALLBACK), and loads only those.
// - Drawn tiles (canvas, below): the fallback when the library can't be loaded.
import * as THREE from 'three';

const LIB_BASE = new URL('../assets/facades/', import.meta.url);
const STOREY = 3; // metres: the storey height the photo tiles' aspect ratios refer to
let libPromise = null;

// regions whose tiles stand in when a region has none of a style (a Japanese build asking for brick
// gets the Chinese brick, then the South-East Asian one…): nearest in building culture first
// A few regions sit inside a larger one and use its tiles as well as their own: Portugal (its azulejo
// fronts) in southern Europe, the US Sun Belt (stucco, Spanish Revival) in North America, the Maghreb
// (Moorish arches, earth render) and the Levant (limestone) and the Gulf (towers, villas) in the Middle East,
// Vietnam (ochre tube houses) in South-East Asia, Korea (red-brick villas) in Japan & Korea, the Southern
// Cone (Buenos Aires and Santiago render) in Latin America.
export const REGION_PARENT = { prt: 'sth', sbl: 'nam', mgh: 'mena', lev: 'mena', glf: 'mena', vnm: 'sea', kor: 'jpk', sco: 'lat' };
// regions whose tiles stand in when a region has none of a style (after the tiles for anywhere): the
// nearest in building culture first
export const REGION_FALLBACK = {
  weu: ['nor', 'sth'], nor: ['cen', 'weu'], cen: ['nor', 'est', 'weu'], nrd: ['cen', 'nor'], sth: ['weu', 'mena'], est: ['cen', 'nor'],
  nam: ['nor', 'weu'], sbl: ['lat', 'sth'], oce: ['sbl', 'nam', 'nor'], lat: ['sth', 'mena', 'afr'], mena: ['sth', 'lat'],
  afr: ['lat', 'mena', 'sas'], sas: ['mena', 'sea', 'afr'], sea: ['chn', 'sas'], chn: ['jpk', 'sea'], jpk: ['chn', 'sea'],
};
const lookup = (table, region) => table[region] ?? table[REGION_PARENT[region]];
// the regions where the library's European look (brick, dressed stone, render with shutters) is the
// default; elsewhere unknown walls are painted concrete and attached rows get shops (shophouses)
const WESTERN = new Set(['weu', 'nor', 'cen', 'nrd', 'sth', 'prt', 'est', 'nam', 'sbl', 'oce']);
export const westernRegion = (region) => WESTERN.has(region);
const ownOf = (region) => [region, REGION_PARENT[region]].filter(Boolean);
const chainOf = (region) => [...ownOf(region), ...(lookup(REGION_FALLBACK, region) || [])];
/** the entries of a list for a region: its own (two or more: only those; fewer: with its parent's),
 *  else those for anywhere (a neutral glass tower or brutalist block rather than a neighbour's period
 *  facade), else the nearest neighbour's, else all */
function forRegion(list, region) {
  if (!list?.length || !region) return list;
  const leaf = list.filter((e) => e.regions?.includes(region));
  if (leaf.length >= 2) return leaf;
  const mine = ownOf(region), own = list.filter((e) => e.regions?.some((r) => mine.includes(r)));
  if (own.length) return own;
  const any = list.filter((e) => !e.regions);
  if (any.length) return any;
  for (const r of lookup(REGION_FALLBACK, region) || []) { const near = list.filter((e) => e.regions?.includes(r)); if (near.length) return near; }
  return list;
}
const textureCache = new Map();
function loadTexture(e) {
  return (textureCache.get(e.file) ?? (textureCache.set(e.file, new THREE.TextureLoader().loadAsync(new URL(e.file, LIB_BASE).href).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.name = `facade-${e.file.replace(/\.\w+$/, '')}`;
    t.userData.mimeType = 'image/jpeg';
    return t;
  })), textureCache.get(e.file)));
}

/**
 * Load the photo facade library for a region (facadeRegion in geo.js): the list once, then the tiles
 * that region can use (its own, its neighbours', those for anywhere). Resolves to null if the library
 * is missing (drawn tiles are used). The result's walls/shops hold only the entries with a texture.
 */
export async function loadFacadeLibrary(region = 'weu') {
  try {
    const all = await (libPromise ??= fetch(new URL('library.json', LIB_BASE)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }));
    const chain = chainOf(region), usable = (e) => !e.regions || e.regions.some((r) => chain.includes(r));
    const walls = Object.fromEntries(Object.entries(all.walls).map(([k, v]) => [k, v.filter(usable)]));
    const shops = all.shops.filter(usable);
    const entries = [...Object.values(walls).flat(), ...shops, ...Object.values(all.roofs)];
    await Promise.all(entries.map(async (e) => { e.texture = await loadTexture(e); }));
    return { ...all, walls, shops, region };
  } catch (err) {
    console.warn('Photo facade library unavailable, using drawn facades:', err);
    libPromise = null; textureCache.clear(); // try again next build
    return null;
  }
}

const T = 256; // tile size in pixels

function canvas() {
  const c = document.createElement('canvas');
  c.width = c.height = T;
  return [c, c.getContext('2d')];
}
function noise(ctx, amount = 10, alpha = 0.06) {
  for (let i = 0; i < 900; i++) {
    const g = 128 + (Math.random() - 0.5) * 2 * amount * 8;
    ctx.fillStyle = `rgba(${g},${g},${g},${alpha})`;
    ctx.fillRect(Math.random() * T, Math.random() * T, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
}
function glass(ctx, x, y, w, h, top = '#3a4a58', bottom = '#1f2a33') {
  const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; // reflection streak
  ctx.beginPath(); ctx.moveTo(x, y + h * 0.65); ctx.lineTo(x + w * 0.55, y); ctx.lineTo(x + w * 0.75, y); ctx.lineTo(x, y + h * 0.9); ctx.fill();
}

const DRAW = {
  // Haussmann-like dressed stone: tall French windows, wrought-iron balcony, stone joints.
  stone(ctx) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = 'rgba(120,110,95,0.35)'; ctx.lineWidth = 2;
    for (let y = 32; y < T; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(T, y); ctx.stroke(); }
    noise(ctx, 6, 0.05);
    ctx.fillStyle = '#f4efe6'; ctx.fillRect(0, 0, T, 12); // cornice line
    ctx.fillStyle = '#e9e1d2'; ctx.fillRect(72, 26, 112, 196); // surround
    glass(ctx, 82, 36, 92, 180);
    ctx.fillStyle = '#ece6da'; ctx.fillRect(125, 36, 6, 180); ctx.fillRect(82, 110, 92, 5); // mullions
    ctx.strokeStyle = '#2a2a2c'; ctx.lineWidth = 3; // balcony
    ctx.beginPath(); ctx.moveTo(64, 176); ctx.lineTo(192, 176); ctx.stroke();
    for (let x = 68; x <= 188; x += 8) { ctx.beginPath(); ctx.moveTo(x, 176); ctx.lineTo(x, 214); ctx.stroke(); }
    ctx.fillStyle = '#d9d0bf'; ctx.fillRect(60, 214, 136, 8);
  },
  // Painted render with wooden shutters and a sill.
  render(ctx) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, T, T);
    noise(ctx, 10, 0.07);
    ctx.fillStyle = '#f2ede4'; ctx.fillRect(84, 52, 88, 150);
    glass(ctx, 92, 60, 72, 134);
    ctx.fillStyle = '#efe9df'; ctx.fillRect(126, 60, 5, 134); ctx.fillRect(92, 124, 72, 4);
    ctx.fillStyle = '#6f8a7a'; // shutters
    for (const x of [52, 172]) {
      ctx.fillRect(x, 56, 32, 142);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let y = 62; y < 194; y += 10) ctx.fillRect(x + 3, y, 26, 3);
      ctx.fillStyle = '#6f8a7a';
    }
    ctx.fillStyle = '#d6cfc2'; ctx.fillRect(78, 202, 100, 9); // sill
  },
  // Red brick with white frames and a stone lintel (the brick colour is in the tile).
  brick(ctx) {
    ctx.fillStyle = '#d9cfc6'; ctx.fillRect(0, 0, T, T); // mortar
    for (let r = 0; r < T / 16; r++) {
      for (let c = -1; c < T / 32 + 1; c++) {
        const x = c * 32 + (r % 2 ? 16 : 0), y = r * 16;
        const s = 150 + Math.random() * 30;
        ctx.fillStyle = `rgb(${s + 20},${s * 0.52},${s * 0.4})`;
        ctx.fillRect(x + 1, y + 1, 30, 14);
      }
    }
    ctx.fillStyle = '#e8e2d8'; ctx.fillRect(80, 46, 96, 12); // lintel
    ctx.fillStyle = '#f6f4f0'; ctx.fillRect(84, 58, 88, 146);
    glass(ctx, 92, 66, 72, 130);
    ctx.fillStyle = '#f6f4f0'; ctx.fillRect(126, 66, 5, 130); ctx.fillRect(92, 128, 72, 4);
    ctx.fillStyle = '#e1dbd0'; ctx.fillRect(80, 204, 96, 8);
  },
  // Glass curtain wall with mullions and a floor slab band.
  modern(ctx) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, T, T);
    glass(ctx, 0, 0, T, 228, '#5b7387', '#2c3d4b');
    ctx.fillStyle = '#d7dde2';
    for (const x of [0, 126, 252]) ctx.fillRect(x - 3, 0, 7, 228);
    ctx.fillStyle = '#e9ecef'; ctx.fillRect(0, 228, T, 28);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, 228, T, 4);
  },
  // 1960s precast concrete panels with square windows.
  concrete(ctx) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, T, T);
    noise(ctx, 12, 0.08);
    ctx.strokeStyle = 'rgba(90,90,90,0.4)'; ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, T - 2, T - 2);
    ctx.fillStyle = '#e4e4e0'; ctx.fillRect(56, 50, 144, 140);
    glass(ctx, 64, 58, 128, 124);
    ctx.fillStyle = '#e4e4e0'; ctx.fillRect(126, 58, 5, 124);
  },
  // Corrugated cladding with a high strip window.
  industrial(ctx) {
    for (let x = 0; x < T; x += 12) {
      ctx.fillStyle = (x / 12) % 2 ? '#e6e8ea' : '#f7f8f9';
      ctx.fillRect(x, 0, 12, T);
    }
    glass(ctx, 0, 40, T, 44, '#56687a', '#36444f');
    ctx.fillStyle = '#c9ced3'; ctx.fillRect(0, 84, T, 6);
    for (let x = 0; x < T; x += 64) ctx.fillRect(x, 40, 4, 44);
  },
  // Ground-floor shopfront: sign band and large window (tile = one bay x ground-floor height).
  shop(ctx) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, T, T);
    noise(ctx, 8, 0.05);
    ctx.fillStyle = '#c94f3d'; ctx.fillRect(10, 26, 236, 34); // sign / awning
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let x = 10; x < 246; x += 24) ctx.fillRect(x, 26, 12, 34);
    ctx.fillStyle = '#2b2d30'; ctx.fillRect(14, 70, 228, 186); // frame
    glass(ctx, 20, 76, 216, 180, '#5f7280', '#25313a');
    ctx.fillStyle = '#2b2d30'; ctx.fillRect(160, 76, 6, 180);
  },
};

// bay/tints: drawn tiles only. roofKind: the roof covering when the data doesn't say (pitched roofs).
export const STYLES = {
  stone: { bay: 3.6, tints: ['#efe4cf', '#e8dcc4', '#f4ecdd'], roofKind: 'slate' },
  render: { bay: 3.4, tints: ['#f3e2c6', '#ecd0b0', '#dfe6e8', '#f6f1e8', '#eed9bd'], roofKind: 'tiles' },
  brick: { bay: 3.2, tints: ['#ffffff', '#f3e9e3', '#eadfd6'], roofKind: 'tiles' },
  modern: { bay: 3.0, tints: ['#e3ebf2', '#d4dde5', '#eef1f3'], roofKind: 'zinc' },
  concrete: { bay: 3.2, tints: ['#dcdad4', '#d2cfc6', '#e4e2dc'], roofKind: 'zinc' },
  industrial: { bay: 5.0, tints: ['#d2d6db', '#c4cad0', '#ddd8ce'], roofKind: 'zinc' },
  house: { bay: 3.8, tints: ['#efe3cc', '#f6f1e8', '#e8d6bb'], roofKind: 'tiles' },
};
// The usual pitched-roof covering of a region, when the data doesn't say: [kind, share] picked with a
// stable random number (the first whose cumulated share passes it), else the style's own.
const REGION_ROOF = {
  nor: [['plaintile', 0.8], ['slate', 0.2]], cen: [['plaintile', 0.8], ['slate', 0.2]], nrd: [['seam', 0.5], ['plaintile', 0.3], ['slate', 0.2]],
  sth: [['tiles', 1]], est: [['plaintile', 0.55], ['seam', 0.45]], nam: [['shingle', 1]], sbl: [['shingle', 0.7], ['tiles', 0.3]],
  oce: [['metal', 0.5], ['tiles', 0.5]], lat: [['tiles', 0.65], ['metal', 0.35]], mena: [['tiles', 1]], afr: [['metal', 0.8], ['tiles', 0.2]],
  sas: [['metal', 0.6], ['tiles', 0.4]], sea: [['metal', 0.5], ['tiles', 0.5]], chn: [['greytile', 1]], jpk: [['kawara', 0.7], ['seam', 0.3]],
  kor: [['greytile', 0.5], ['seam', 0.5]],
};
// Share of the houses whose data says nothing about their roof that get a guessed pitched one: none
// where houses have flat concrete roofs (South Asia, the Middle East, North Africa), some in Latin America.
const REGION_PITCH = { sas: 0, mena: 0, lat: 0.4, afr: 0.8, sea: 0.8 };
// Which style a building gets when the data says nothing about its walls, per region: [style, share]
// for tall (14 m and more) and low buildings. weu is the original French mix.
const REGION_MIX = {
  weu: { tall: [['stone', 0.5], ['render', 0.3], ['brick', 0.12], ['concrete', 0.08]], low: [['render', 0.6], ['brick', 0.25], ['stone', 0.15]] },
  nor: { tall: [['brick', 0.5], ['render', 0.35], ['concrete', 0.15]], low: [['brick', 0.65], ['render', 0.35]] },
  cen: { tall: [['render', 0.7], ['brick', 0.12], ['stone', 0.05], ['concrete', 0.13]], low: [['render', 0.75], ['brick', 0.25]] },
  nrd: { tall: [['render', 0.75], ['brick', 0.15], ['concrete', 0.1]], low: [['render', 0.75], ['brick', 0.25]] },
  sth: { tall: [['render', 0.8], ['concrete', 0.12], ['stone', 0.08]], low: [['render', 0.9], ['stone', 0.1]] },
  est: { tall: [['render', 0.55], ['concrete', 0.2], ['stone', 0.25]], low: [['render', 0.7], ['concrete', 0.15], ['brick', 0.15]] },
  nam: { tall: [['brick', 0.55], ['concrete', 0.2], ['render', 0.15], ['stone', 0.1]], low: [['brick', 0.55], ['render', 0.3], ['stone', 0.15]] },
  sbl: { tall: [['render', 0.65], ['concrete', 0.25], ['brick', 0.1]], low: [['render', 0.9], ['brick', 0.1]] },
  sco: { tall: [['render', 0.7], ['concrete', 0.25], ['brick', 0.05]], low: [['render', 0.85], ['brick', 0.15]] },
  oce: { tall: [['render', 0.5], ['brick', 0.35], ['concrete', 0.15]], low: [['brick', 0.5], ['render', 0.45], ['stone', 0.05]] },
  lat: { tall: [['render', 0.5], ['concrete', 0.4], ['brick', 0.1]], low: [['render', 0.65], ['brick', 0.3], ['concrete', 0.05]] },
  mena: { tall: [['render', 0.7], ['concrete', 0.15], ['stone', 0.15]], low: [['render', 0.6], ['stone', 0.3], ['brick', 0.1]] },
  lev: { tall: [['stone', 0.6], ['render', 0.25], ['concrete', 0.15]], low: [['stone', 0.75], ['render', 0.25]] },
  glf: { tall: [['concrete', 0.5], ['render', 0.4], ['stone', 0.1]], low: [['render', 0.8], ['stone', 0.2]] },
  mgh: { tall: [['render', 0.8], ['concrete', 0.2]], low: [['render', 0.9], ['stone', 0.1]] },
  afr: { tall: [['render', 0.6], ['concrete', 0.4]], low: [['render', 0.7], ['concrete', 0.3]] },
  sas: { tall: [['render', 0.5], ['concrete', 0.5]], low: [['render', 0.85], ['concrete', 0.15]] },
  sea: { tall: [['concrete', 0.65], ['render', 0.35]], low: [['render', 0.85], ['concrete', 0.15]] },
  chn: { tall: [['concrete', 0.6], ['render', 0.35], ['modern', 0.05]], low: [['render', 0.5], ['concrete', 0.3], ['brick', 0.2]] },
  jpk: { tall: [['concrete', 0.6], ['render', 0.4]], low: [['render', 0.7], ['concrete', 0.3]] },
  kor: { tall: [['concrete', 0.7], ['render', 0.2], ['brick', 0.1]], low: [['brick', 0.45], ['render', 0.4], ['concrete', 0.15]] },
};
// towers (over 32 m) that are concrete rather than glass: most residential towers in Asia
const TOWER_CONCRETE = { chn: 0.7, jpk: 0.6, kor: 0.75, sas: 0.7, sea: 0.6, afr: 0.4, lat: 0.5, mena: 0.4, est: 0.5 };
// attached rows with a shop on the ground floor, outside the western regions (shophouses)
const ROW_SHOPS = { jpk: 0.35, kor: 0.5, lat: 0.45 };
const pickShare = (list, r) => { let c = 0; for (const [k, s] of list) { c += s; if (r < c) return k; } return null; };
DRAW.house = DRAW.render; // drawn fallback: the rendered wall with shutters
const SHOP_TINTS = ['#ffffff', '#f7e8c8', '#dbe8f2', '#e9f2dc'];
// outside the western regions (westernRegion): painted concrete in the light colours seen from
// Bangkok to Lagos or Lima, for the tiles that fit anywhere when the data gives no colour
const WORLD_TINTS = ['#f1ead8', '#f4f1ea', '#efe0b8', '#dfe3dc', '#ecd6c4', '#d9e3e6', '#e8e2d0', '#d5ddc8'];

/** Deterministic 0..1 from a point (same building → same style every build). */
const rand01 = (x, y, k = 0) => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

// IGN BD TOPO building materials (codes from the French land registry "fichiers fonciers"; each
// digit is a material, the first one is the main one). Walls: 1 stone, 2 millstone, 3 concrete,
// 4 brick, 5 breeze block, 6 wood, 9 other. Roofs: 1 tiles, 2 slate, 3 zinc/aluminium, 4 concrete.
const IGN_WALL = { 1: ['stone', null], 2: ['stone', '#d8bf9c'], 3: ['concrete', null], 4: ['brick', null], 5: ['render', '#d9d4c8'], 6: ['render', '#b08a62'] };
// roof kinds: tiles, slate, zinc, flat (gravel / concrete / membrane), grass, glass
const ROOF_COLOUR = { tiles: '#b5643f', slate: '#4f5861', zinc: '#9aa6b0', flat: '#9d9d98', grass: '#6f8f4e', glass: '#8fb3c8', shingle: '#4a4d50', metal: '#9ea3a6', kawara: '#55595e', plaintile: '#7a4434', seam: '#3f5a48', greytile: '#6c6f72' };
const IGN_ROOF = { 1: 'tiles', 2: 'slate', 3: 'zinc', 4: 'flat' };
const OSM_ROOF_MATERIAL = [[/tile|clay/, 'tiles'], [/slate/, 'slate'], [/metal|tin|zinc|copper|steel/, 'zinc'], [/concrete|asphalt|tar|gravel|membrane|bitumen/, 'flat'], [/grass|plant/, 'grass'], [/glass/, 'glass']];

/** Any CSS colour (name or hex) → '#rrggbb' quantised to 4 bits per channel, or null. */
function cssColour(c) {
  if (!c) return null;
  const s = String(c).trim().replace(/_/g, '').toLowerCase();
  // an unknown name ("lightbrown") would come back white, with a console warning: no colour
  if (!/^(#|rgb|hsl)/.test(s) && !(s in THREE.Color.NAMES)) return null;
  try {
    const col = new THREE.Color().setStyle(s, THREE.SRGBColorSpace);
    const q = (x) => (Math.round(x * 15) * 17).toString(16).padStart(2, '0');
    return `#${q(col.r)}${q(col.g)}${q(col.b)}`;
  } catch { return null; }
}

/**
 * What kind of place of worship a building is, from its tags (OSM building / amenity / man_made /
 * religion; the vector tiles give 'temple', 'church', 'mosque', 'worship' or 'stupa' from the place
 * of worship or monument inside it): 'stupa' (stupas, pagodas: a spire), 'mosque' (domes, left
 * flat), 'temple' (Buddhist, Hindu, Shinto… and churches: a steep roof), or null.
 */
export function worshipKind(t = {}) {
  const k = `${t.building || ''} ${t.man_made || ''} ${t['tower:type'] || ''} ${t.amenity || ''}`.toLowerCase();
  if (/stupa|pagoda|chedi|dagoba|chorten/.test(k)) return 'stupa';
  if (/mosque/.test(k) || (/place_of_worship|religious|worship/.test(k) && /muslim/.test(t.religion || ''))) return 'mosque';
  if (/temple|shrine|church|chapel|cathedral|basilica|place_of_worship|religious|worship/.test(k)) return 'temple';
  return null;
}

/**
 * Pick a style for a building from its tags (IGN usage & materials / OSM building, material,
 * colours), its height and a stable pseudo-random number.
 * look: the region code (facadeRegion in geo.js). In the western regions (Europe, North America,
 * Australia) unknown walls take render, brick or dressed stone in the region's mix; elsewhere painted
 * concrete in light colours, brick or stone only where the region builds with them, and shophouse
 * rows with a shop on the ground floor.
 * Returns { style, pick, shopPick, shop, worship, wallColour?, paint?, roofKind?, pitchedKind?, pitchOk, roofColour? }: pick/shopPick
 * are stable 0..1 numbers the kit turns into a tile variant; colours come from the data (or, for the
 * 'world' look, a light paint colour).
 */
export function chooseStyle(b, cx, cy, area = 0, attached = false, look = 'weu') {
  const t = b.tags || {};
  const r = rand01(cx, cy), r2 = rand01(cx, cy, 1), r3 = rand01(cx, cy, 2), r4 = rand01(cx, cy, 3);
  const usage = `${t.usage || ''} ${t.building || ''} ${t.nature || ''}`.toLowerCase();
  const mat = `${t['building:material'] || ''} ${t['building:facade:material'] || ''}`.toLowerCase();
  const ignWall = IGN_WALL[String(t.wallMat || '')[0]];
  let style, wallColour = cssColour(t['building:colour'] || t['building:facade:colour']);
  // churches, castles, monuments: dressed stone whatever their height (a 66 m cathedral tower is not an office block)
  const world = !westernRegion(look), mix = lookup(REGION_MIX, look) || REGION_MIX.weu;
  const worship = worshipKind(t);
  // (the 'world' look: a tower with a shrine or a chapel inside is not a temple)
  const heritage = !(world && b.height > 25) && (!!worship || /relig|eglise|église|chapelle|cathédrale|cathedral|church|chapel|castle|château|chateau|monument|tour, donjon|fort, blockhaus|arc de triomphe|temple|mosque|synagogue|stupa|worship|city_wall/.test(usage));
  // Single-family houses (and their garages / sheds, which look like them, not like warehouses):
  // OSM says so, or a small low building whose use is residential or unknown (IGN "Indifférencié",
  // OSM building=yes): at most 2 storeys, ~10 m, a few hundred m² on the ground.
  const ob = t.building || '', iu = (t.usage || '').trim().toLowerCase(), small = area > 0 && b.height > 0 && (b.floors || 0) <= 2;
  const osmHouse = /^(house|detached|semidetached_house|semi|bungalow|terrace|farm|farmhouse|cabin|villa|hut)$/.test(ob)
    || (/^(yes|residential)$/.test(ob) && !attached && small && b.height <= 9 && area >= 30 && area < (/^(nam|sbl|oce)$/.test(look) ? 350 : 220)) // generic: free-standing (bigger in US & Australian suburbs)
    || (!world && /^(yes|residential)$/.test(ob) && attached && small && b.height <= 9 && area >= 30 && area < 150) // semis and terraces
    || (/^(garage|garages|shed|carport)$/.test(ob) && small && area < 80);
  const ignHouse = 'usage' in t && small && (
    (/^(résidentiel|indifférencié|)$/.test(iu) && b.height <= 10 && area < 280)
    || (/annexe/.test(iu) && area < 80 && b.height <= 6)); // garages, sheds
  const house = !heritage && (osmHouse || ignHouse);
  let material = null; // for houses: which kind of house tile (render, brick, stone, wood)
  if (heritage && world && worship && !/brick|stone/.test(mat)) { style = 'render'; wallColour ??= '#f3f0e8'; } // temples, stupas, mosques: whitewashed
  else if (heritage && !/brick/.test(mat)) style = 'stone';
  else if (house) {
    style = 'house';
    material = /brick/.test(mat) ? 'brick' : /stone|sandstone|limestone/.test(mat) ? 'stone' : /wood|timber/.test(mat) ? 'wood'
      : /plaster|render|stucco|concrete|cement/.test(mat) ? 'render'
      : ignWall ? (ignWall[0] === 'render' && ignWall[1] === '#b08a62' ? 'wood' : ignWall[0] === 'concrete' ? 'render' : ignWall[0]) : null;
    if (material === 'brick') wallColour = null;
  }
  else if (/brick/.test(mat)) style = 'brick';
  else if (/glass/.test(mat)) style = 'modern';
  else if (/stone|sandstone|limestone/.test(mat)) style = 'stone';
  else if (/metal|steel|aluminium/.test(mat)) style = 'industrial';
  else if (/concrete|cement|panel/.test(mat)) style = 'concrete';
  else if (/plaster|render|stucco/.test(mat)) style = 'render';
  else if (/wood|timber/.test(mat)) { style = 'render'; wallColour ??= '#b08a62'; }
  else if (/industr|agricol|warehouse|hangar|annexe|garage|shed|silo|serre/.test(usage)) style = 'industrial';
  else if (ignWall) { style = ignWall[0]; if (ignWall[1] && !wallColour) wallColour = ignWall[1]; }
  else if (b.height > 32 || (/office|commercial|retail|commerce|services/.test(usage) && b.height >= 15 && r < 0.5)) style = b.height > 32 && r < (lookup(TOWER_CONCRETE, look) ?? 0.25) ? 'concrete' : 'modern';
  else style = pickShare(b.height >= 14 ? mix.tall : mix.low, r) || 'render'; // 14 m: a 4-storey row (13.6 m estimated) is still low
  if (style === 'brick' && wallColour) wallColour = null; // the brick colour is in the texture
  // outside the West, a light paint for render walls whose colour the data doesn't give: only applied to
  // the tiles that fit anywhere (the regional tiles already carry their region's colours)
  const paint = world && !wallColour && (style === 'render' || (style === 'house' && (!material || material === 'render'))) ? WORLD_TINTS[Math.floor(r2 * WORLD_TINTS.length)] : null;

  const rm = (t['roof:material'] || '').toLowerCase();
  const hit = rm && OSM_ROOF_MATERIAL.find(([re]) => re.test(rm));
  const roofKind = hit ? hit[1] : IGN_ROOF[String(t.roofMat || '')[0]] || null;
  // the region's usual covering, for a pitched roof whose material the data doesn't give
  const pitchedKind = (lookup(REGION_ROOF, look) && pickShare(lookup(REGION_ROOF, look), rand01(cx, cy, 4))) || null;
  // may a house whose data says nothing about its roof get a guessed pitched one here?
  const pitchOk = rand01(cx, cy, 5) < (lookup(REGION_PITCH, look) ?? 1);
  const roofColour = cssColour(t['roof:colour']);

  // shops on the ground floor: commercial use, or a tall building in town; for the 'world' look also
  // the attached rows of two storeys and more (shophouses)
  const shop = !heritage && !house && style !== 'industrial' && b.height >= (world && attached ? 6.5 : 8)
    && (/commerc|retail|services|mixed/.test(usage) || (b.height >= 12 && r2 < 0.55) || (world && attached && r4 < (lookup(ROW_SHOPS, look) ?? 0.7)));
  return { style, house, material, pick: r3, shopPick: r4, shop, heritage, worship, wallColour, paint, roofKind, pitchedKind, pitchOk, roofColour };
}

/** Material colour that makes a photo whose average is `mean` look like `colour` (softened, ≤ 1). */
function tintFor(colour, mean) {
  const c = new THREE.Color(colour), m = new THREE.Color(mean);
  let f = [c.r / Math.max(m.r, 0.02), c.g / Math.max(m.g, 0.02), c.b / Math.max(m.b, 0.02)].map((x) => 1 + (x - 1) * 0.75);
  const k = Math.max(1, ...f);
  f = f.map((x) => Math.max(0.25, x / k));
  return new THREE.Color(f[0], f[1], f[2]);
}
const colourDist = (a, b) => { const x = new THREE.Color(a), y = new THREE.Color(b); return (x.r - y.r) ** 2 + (x.g - y.g) ** 2 + (x.b - y.b) ** 2; };

/**
 * Lazily-built materials, shared by all buildings of one build.
 *   facade(style, pick, colour?) → { material, bay }      bay: metres per tile across
 *   shop(pick, height)           → { material, bay }      one shopfront, `height` metres tall
 *   roof(kind, colour?)          → { material, metres }   metres per texture repeat (0: plain colour)
 * lib: the photo library (loadFacadeLibrary), or null for drawn tiles.
 */
export function createFacadeKit(lib = null) {
  const drawn = drawnKit();
  const materials = {};
  const mat = (key, make) => (materials[key] ??= Object.assign(make(), { name: key }));
  return {
    /** opts: paint (a generated colour, for the tiles that fit anywhere), height (m: tiles with a maxH
     *  stay on low buildings), heritage (tiles marked heritage only go on heritage buildings) */
    facade(style, pick, colour = null, material = null, look = 'weu', { paint = null, height = 0, heritage = false } = {}) {
      let list = lib?.walls[style];
      // tiles of the right material when the data says which (a brick house gets a brick house tile),
      // from the region if it has one, else the region's tiles whatever their material
      if (material && list?.some((e) => e.material === material)) {
        const mat = forRegion(list.filter((e) => e.material === material), look);
        list = mat.some((e) => e.regions?.some((r) => chainOf(look).includes(r)) || !e.regions) ? mat : forRegion(list, look);
      } else list = forRegion(list, look);
      // a shophouse or 19th-century front stays on low buildings, a palace front on heritage ones (when others are left)
      const fits = list?.filter((e) => (!e.maxH || height <= e.maxH) && (!e.heritage || heritage));
      if (fits?.length) list = fits;
      // a dark colour from the data (a navy or near-black building:colour) is lightened: a whole wall that dark reads as a hole
      if (colour) { const c = new THREE.Color(colour), hsl = {}; c.getHSL(hsl); if (hsl.l < 0.35 || hsl.s > 0.6) colour = `#${c.setHSL(hsl.h, Math.min(hsl.s, 0.6), Math.max(hsl.l, 0.35)).getHexString()}`; } // (and a pure #0000ff softened)
      if (!list?.length) {
        const tint = Math.floor(pick * STYLES[style].tints.length);
        return { material: drawn.wall(style, tint, colour), bay: STYLES[style].bay };
      }
      // a known colour picks the closest photo; otherwise the stable random pick
      let i = Math.floor(pick * list.length) % list.length;
      if (list.some((e) => e.weight != null)) { const tot = list.reduce((t, e) => t + (e.weight ?? 1), 0); let acc = 0; i = list.findIndex((e) => (acc += (e.weight ?? 1) / tot) > pick); if (i < 0) i = list.length - 1; }
      if (colour) i = list.reduce((best, e, k) => (colourDist(e.mean, colour) < colourDist(list[best].mean, colour) ? k : best), 0);
      const e = list[i];
      if (!colour && paint && !e.regions) colour = paint;
      const glassy = style === 'modern';
      const wallMat = mat(`wall-${e.file.replace(/\.\w+$/, '')}${colour ? `-${colour}` : ''}`, () => new THREE.MeshStandardMaterial({
        map: e.texture, color: colour ? tintFor(colour, e.mean) : 0xffffff, roughness: glassy ? 0.4 : 0.9, metalness: glassy ? 0.1 : 0,
        userData: { mean: e.mean }, // its wall colour, for the plain-walls option
      }));
      return { material: wallMat, bay: e.aspect * STOREY };
    },
    /** neutral: a plain aluminium-and-glass or shuttered front (under glass and concrete towers) */
    shop(pick, height, look = 'weu', neutral = false) {
      if (!lib?.shops.length) return { material: drawn.shop(Math.floor(pick * 8)), bay: 3.4 };
      const plain = neutral && (lib.shops.filter((e) => e.neutral).length ? lib.shops.filter((e) => e.neutral) : lib.shops.filter((e) => !e.regions));
      const shops = plain?.length ? plain : forRegion(lib.shops, look);
      const e = shops[Math.floor(pick * shops.length) % shops.length];
      const material = mat(e.file.replace(/\.\w+$/, ''), () => new THREE.MeshStandardMaterial({ map: e.texture, roughness: 0.6, userData: { mean: e.mean } }));
      return { material, bay: e.aspect * height };
    },
    roof(kind, colour = null) {
      const e = lib?.roofs[kind];
      if (!e) return { material: mat(`roof-${colour || kind}`, () => new THREE.MeshStandardMaterial({ color: colour || ROOF_COLOUR[kind] || ROOF_COLOUR.flat, roughness: 0.9 })), metres: 0 };
      const material = mat(`roof-${kind}${colour ? `-${colour}` : ''}`, () => new THREE.MeshStandardMaterial({
        map: e.texture, color: colour ? tintFor(colour, e.mean) : 0xffffff, roughness: kind === 'zinc' ? 0.55 : 0.9, metalness: kind === 'zinc' ? 0.25 : 0,
      }));
      return { material, metres: e.metres };
    },
  };
}

/** The drawn (canvas) tiles. */
function drawnKit() {
  const textures = {}, materials = {};
  const tex = (name) => {
    if (textures[name]) return textures[name];
    const [c, ctx] = canvas();
    DRAW[name](ctx);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.name = `facade-${name}`;
    t.userData.mimeType = 'image/jpeg';
    return (textures[name] = t);
  };
  return {
    /** colour: a real wall colour from the data ('#rrggbb'), otherwise one of the style's tints. */
    wall(style, tint, colour = null) {
      const key = `wall-${style}-${colour || tint}`;
      if (!materials[key]) {
        materials[key] = new THREE.MeshStandardMaterial({ map: tex(style), color: colour || STYLES[style].tints[tint], roughness: style === 'modern' ? 0.35 : 0.88, metalness: style === 'modern' ? 0.15 : 0 });
        materials[key].name = key;
      }
      return materials[key];
    },
    shop(tint) {
      const key = `shop-${tint % SHOP_TINTS.length}`;
      if (!materials[key]) {
        materials[key] = new THREE.MeshStandardMaterial({ map: tex('shop'), color: SHOP_TINTS[tint % SHOP_TINTS.length], roughness: 0.6 });
        materials[key].name = key;
      }
      return materials[key];
    },
  };
}
