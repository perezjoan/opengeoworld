import { Component3DData } from "../../abstract/component-3d-data";

/**
 * @public
 *
 * Where the world is on Earth: data layers, the sun and the coordinates on
 * screen are worked out from it. One per world.
 */
export interface GeoReferenceComponentData extends Component3DData {
  type: "geo-reference";
  id?: string;
  name?: string;
  /** Degrees (WGS84): the place of the world's (0, 0, 0). */
  lat: number;
  lon: number;
  /** Metres: the altitude of y = 0. */
  altitude?: number;
  /** Degrees clockwise from north: the way the world's -z points. */
  heading?: number;
  /** IANA name, e.g. "Europe/Paris". */
  timeZone?: string;
  /** Optional heights.json (ground and tops on a grid): lays layers on the ground, counts hours of sun. */
  heights?: string;
}
