import { Component3DData } from "../../abstract/component-3d-data";

/**
 * @public
 *
 * People walking and sitting about, and cars driving, on the streets of a
 * real place. How many follows a file made from the population around it.
 */
export interface StreetLifeComponentData extends Component3DData {
  type: "street-life";
  id?: string;
  name?: string;
  /** The file with the sidewalks, lanes, park spots and counts. */
  url: string;
  visible?: boolean;
  /** Id of a data layer: only show with it. Empty: always. */
  withLayer?: string;
  /** Share of the people and cars to show, 0 to 1. */
  amount?: number;
}
