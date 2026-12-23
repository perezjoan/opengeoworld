import { Assets } from "../../../internal/resources/assets";

/** The avatars that come with the engine: id -> { name, description, url, image }. */
export const AVATARS: Record<string, { name: string; description: string; url: string; image: string }> =
  Assets.avatars;

/** Address of each avatar by its id. */
const VRMS: Record<string, string> = Object.fromEntries(
  Object.entries(AVATARS).map(([id, avatar]) => [id, avatar.url]),
);

export default VRMS;
