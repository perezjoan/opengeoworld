import { Assets } from "../resources/assets";

const FONT_DATA = structuredClone(Assets.fonts);

/** Font names of older scenes, and the font that stands in for each. */
const OLD_NAMES = {
    "aeonik-bold": "droid-sans-bold",
    "aeonik-medium": "droid-sans-regular",
    "playfair-regular": "droid-serif-regular",
    "playfair-italic": "droid-serif-regular",
};

export const DEFAULT_FONT = "droid-sans-bold";

/** The font to use for a name written in a scene. */
export function fontId(name) {
    if (FONT_DATA[name]) return name;
    if (!OLD_NAMES[name]) console.warn(`Unknown font "${name}", using ${DEFAULT_FONT}`);
    return OLD_NAMES[name] ?? DEFAULT_FONT;
}

export default FONT_DATA;
