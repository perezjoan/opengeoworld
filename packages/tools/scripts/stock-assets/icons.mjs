// Pictures of the components in the studio: one line style, two colours.
import { svg } from "./lib/image.mjs";

const A = "#5a9dff"; // second colour
const a = (s) => `<g stroke="${A}">${s}</g>`;
/** 64 x 64, lines only. */
export const ICONS = {
  audio: `<path d="M12 25h9l13-10v34L21 39h-9z"/>${a(`<path d="M42 24c5 4 5 12 0 16M49 17c9 8 9 22 0 30"/>`)}`,
  avatar: `<circle cx="32" cy="20" r="10"/><path d="M13 53c1-13 8-19 19-19s18 6 19 19z"/>${a(`<path d="M25 19h14"/>`)}`,
  background: `<rect x="9" y="13" width="46" height="38" rx="5"/><path d="M9 43l13-13 10 10 7-7 16 14"/>${a(`<circle cx="42" cy="24" r="4"/>`)}`,
  batch: `<path d="M32 9l20 10-20 10-20-10z"/>${a(`<path d="M12 31l20 10 20-10M12 42l20 10 20-10"/>`)}`,
  bird: `<path d="M32 22c-5-12-20-14-21-4s8 13 21 14c13-1 22-4 21-14s-16-8-21 4z"/><path d="M32 32c-9 1-15 7-12 14s11 3 12-6c1 9 9 13 12 6s-3-13-12-14z"/>${a(`<path d="M32 18v28M32 18l-5-8M32 18l5-8"/>`)}`,
  camera: `<rect x="8" y="24" width="32" height="26" rx="5"/><path d="M40 33l15-8v24l-15-8z"/>${a(`<circle cx="17" cy="16" r="5"/><circle cx="31" cy="16" r="5"/>`)}`,
  "chat-zone": `<path d="M12 12h40a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H30L18 53V42h-6a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4z"/>${a(`<path d="M19 23h26M19 31h17"/>`)}`,
  cloud: `<path d="M19 47a11 11 0 0 1-1-22 15 15 0 0 1 28-3 12.500 12.500 0 0 1 0 25z"/>${a(`<path d="M24 38c2-5 6-7 11-6"/>`)}`,
  destination: `<path d="M16 55V10"/><path d="M16 13h32l-8 10 8 10H16"/>${a(`<path d="M9 55h16"/>`)}`,
  dialog: `<path d="M13 9h30a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H25l-9 8v-8h-3a4 4 0 0 1-4-4V13a4 4 0 0 1 4-4z"/>${a(`<path d="M28 41v2a4 4 0 0 0 4 4h10l8 8v-8h1a4 4 0 0 0 4-4V31a4 4 0 0 0-3-4"/>`)}`,
  dust: `<circle cx="22" cy="36" r="11"/><circle cx="42" cy="28" r="9"/>${a(`<circle cx="41" cy="47" r="5"/><circle cx="21" cy="15" r="4"/><circle cx="54" cy="44" r="1.500"/><circle cx="9" cy="20" r="1.500"/>`)}`,
  envmap: `<circle cx="32" cy="32" r="22"/>${a(`<path d="M12 40c12 6 28 6 40 0M20 21c4-5 9-7 14-7"/>`)}`,
  fog: `<path d="M10 22h30M48 22h6M10 32h6M24 32h30M10 42h26M44 42h10"/>${a(`<path d="M18 12h28M18 52h28"/>`)}`,
  godray: `<circle cx="32" cy="15" r="7"/>${a(`<path d="M24 26L12 54M32 28v26M40 26l12 28"/>`)}`,
  grass: `<path d="M10 54h44"/><path d="M22 54c0-14-3-22-10-28 11 3 15 12 16 28M36 54c0-18 4-30 12-38-3 11-4 24-4 38"/>${a(`<path d="M30 54c1-16 0-28-4-38 7 10 9 22 9 32"/>`)}`,
  "gravity-zone": `<rect x="14" y="10" width="36" height="44" rx="5" stroke-dasharray="5 5"/>${a(`<path d="M32 45V21M23 30l9-9 9 9"/>`)}`,
  group: `<rect x="9" y="9" width="46" height="46" rx="5" stroke-dasharray="5 5"/><rect x="17" y="17" width="15" height="15" rx="3"/>${a(`<circle cx="40" cy="40" r="8"/>`)}`,
  iframe: `<rect x="8" y="12" width="48" height="40" rx="5"/><path d="M8 23h48"/>${a(`<path d="M26 32l-6 6 6 6M38 32l6 6-6 6"/>`)}<path d="M15 17.500h1M21 17.500h1"/>`,
  image: `<rect x="9" y="11" width="46" height="42" rx="5"/>${a(`<path d="M14 46l12-13 9 9 6-6 9 10"/>`)}<circle cx="41" cy="23" r="4"/>`,
  impact: `<path d="M32 8l5 15 14-7-7 14 13 5-14 4 5 15-14-8-8 11-3-15-15 3 9-12-12-8 16-2z"/>${a(`<circle cx="32" cy="32" r="4"/>`)}`,
  instancedmesh: `<path d="M20 9l11 6v12l-11 6-11-6V15z"/><path d="M44 9l11 6v12l-11 6-11-6V15z"/>${a(`<path d="M32 32l11 6v12l-11 6-11-6V38z"/>`)}`,
  interaction: `<rect x="11" y="9" width="32" height="32" rx="7"/><path d="M33 19H22v12h11M22 25h9"/>${a(`<path d="M36 34l19 8-8 3-3 9z"/>`)}`,
  lift: `<rect x="12" y="8" width="40" height="48" rx="4"/><path d="M32 8v48"/>${a(`<path d="M22 37V25M17 30l5-5 5 5M42 27v12M37 34l5 5 5-5"/>`)}`,
  lighting: `<circle cx="32" cy="32" r="10"/>${a(`<path d="M32 8v7M32 49v7M8 32h7M49 32h7M15 15l5 5M44 44l5 5M49 15l-5 5M20 44l-5 5"/>`)}`,
  mesh: `<path d="M32 8l21 12v24L32 56 11 44V20z"/>${a(`<path d="M11 20l21 12 21-12M32 32v24"/>`)}`,
  model: `<path d="M12 27L32 11l20 16v25H12z"/>${a(`<path d="M26 52V37h12v15"/>`)}`,
  "music-zone": `<rect x="9" y="9" width="46" height="46" rx="5" stroke-dasharray="5 5"/>${a(`<path d="M27 42V22l15-4v20"/><circle cx="23" cy="42" r="4"/><circle cx="38" cy="38" r="4"/>`)}`,
  navmesh: `<path d="M9 20l20-9 26 10-6 28-26 4z"/><path d="M29 11l-6 42M55 21L23 34M9 20l14 14 26 15"/>${a(`<circle cx="23" cy="34" r="3.500"/><circle cx="49" cy="49" r="3.500"/>`)}`,
  object: `<rect x="12" y="12" width="40" height="40" rx="6"/>${a(`<path d="M32 23v18M23 32h18"/>`)}`,
  particles: `<path d="M32 10l3 9 9 3-9 3-3 9-3-9-9-3 9-3z"/>${a(`<path d="M48 34l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM18 38l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>`)}`,
  portal: `<ellipse cx="32" cy="30" rx="16" ry="22"/>${a(`<ellipse cx="32" cy="30" rx="8" ry="13"/>`)}<path d="M12 56h40"/>`,
  postprocessing: `<circle cx="25" cy="25" r="14"/><circle cx="39" cy="25" r="14"/>${a(`<circle cx="32" cy="39" r="14"/>`)}`,
  quarks: `<circle cx="32" cy="32" r="5"/><ellipse cx="32" cy="32" rx="24" ry="9"/>${a(`<ellipse cx="32" cy="32" rx="24" ry="9" transform="rotate(60 32 32)"/><ellipse cx="32" cy="32" rx="24" ry="9" transform="rotate(120 32 32)"/>`)}`,
  rain: `<path d="M20 35a9 9 0 0 1-1-18 13 13 0 0 1 25-2 10 10 0 0 1 0 20z"/>${a(`<path d="M21 43l-3 9M32 43l-3 9M43 43l-3 9"/>`)}`,
  reflector: `<path d="M8 32h48"/><path d="M20 27l12-17 12 17z"/>${a(`<path d="M20 37l12 17 12-17z" stroke-dasharray="4 4"/>`)}`,
  seat: `<path d="M20 9v26h23M20 35v20M43 35v20"/>${a(`<path d="M20 28h20a4 4 0 0 1 4 4v3"/>`)}`,
  spline: `<path d="M12 50C12 22 52 42 52 14"/>${a(`<circle cx="12" cy="50" r="4.500"/><circle cx="52" cy="14" r="4.500"/><circle cx="32" cy="32" r="3.500"/>`)}`,
  terrain: `<path d="M8 40l24-12 24 12-24 13z"/><path d="M8 40l10-17 8 8 8-17 9 15 5-4 8 15"/>${a(`<path d="M20 46l24-12M20 34l24 12"/>`)}`,
  text: `<path d="M14 18v-7h36v7M32 11v36M24 47h16"/>${a(`<path d="M12 55h40"/>`)}`,
  "token-gate": `<rect x="14" y="28" width="36" height="26" rx="5"/><path d="M22 28v-7a10 10 0 0 1 20 0v7"/>${a(`<path d="M32 35l6 6-6 6-6-6z"/>`)}`,
  video: `<rect x="9" y="12" width="46" height="40" rx="6"/>${a(`<path d="M27 23l14 9-14 9z"/>`)}`,
  "video-screen": `<rect x="7" y="10" width="50" height="33" rx="4"/><path d="M22 54h20M32 43v11"/>${a(`<path d="M28 20l11 7-11 7z"/>`)}`,
  "vrm-anims": `<circle cx="34" cy="12" r="5"/><path d="M33 21l-5 14 10 6-2 14M28 35l-7 9-11 1M33 21l11 5 8-4M33 21l-11 5-4 9"/>${a(`<path d="M8 18h8M6 26h7"/>`)}`,
  water: `<path d="M32 8c10 13 15 20 15 28a15 15 0 0 1-30 0c0-8 5-15 15-28z"/>${a(`<path d="M24 37c1 5 4 8 9 8"/>`)}`,
  wave: `<path d="M8 24c6-7 10-7 16 0s10 7 16 0 10-7 16 0"/>${a(`<path d="M8 36c6-7 10-7 16 0s10 7 16 0 10-7 16 0M8 48c6-7 10-7 16 0s10 7 16 0 10-7 16 0"/>`)}`,
};

export async function icons() {
  for (const [id, body] of Object.entries(ICONS)) await svg(`icons/${id}.png`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#dfe8f7" stroke-width="3.200" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`, 128);
  return `${Object.keys(ICONS).length} icons`;
}
