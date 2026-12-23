import { Component3DData } from "../../abstract/component-3d-data";
import type { ClassMethod, RampName } from "../../../geo/classes";

/**
 * @public
 *
 * A data file shown in the world: GeoJSON (points, lines, polygons) or a CSV
 * with longitude and latitude, coloured and pulled up by its columns.
 * The world needs a `geo-reference`.
 */
export interface DataLayerComponentData extends Component3DData {
  type: "data-layer";
  id?: string;
  name?: string;
  /** .geojson, .json or .csv, in WGS84 longitude and latitude. */
  url: string;
  /** Column that gives the colour; empty: one colour. */
  property?: string;
  /** The one colour, "#rrggbb". */
  color?: string;
  ramp?: RampName;
  /** Number of colours, 2 to 9. */
  classes?: number;
  /** quantile: as many features in each class; equal: equal steps; category: one colour per value. */
  method?: ClassMethod;
  /** Column with the height in metres; empty: flat. */
  heightProperty?: string;
  /** Times the height. */
  heightScale?: number;
  /** Column with the altitude of the bottom; empty: on the ground. */
  baseProperty?: string;
  /** Point size and line width, metres. */
  size?: number;
  opacity?: number;
  visible?: boolean;
  /** Column used as a feature's title. */
  labelProperty?: string;
  /** Shown after the legend's title, e.g. "m". */
  unit?: string;
  /** Id of a component hidden while this layer is visible (e.g. the buildings model). */
  replaces?: string;
}
