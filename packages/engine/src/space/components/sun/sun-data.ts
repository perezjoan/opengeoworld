import { Component3DData } from "../../abstract/component-3d-data";

/**
 * @public
 *
 * The real sun of the world's place, at a date and time. Moves the world's
 * light and its shadows. The world needs a `geo-reference`.
 */
export interface SunComponentData extends Component3DData {
  type: "sun";
  id?: string;
  name?: string;
  /** "YYYY-MM-DD" */
  date: string;
  /** Hours of the local clock, 0 to 24 (17.5 is half past five). */
  time: number;
  /** Let the day go by. */
  playing?: boolean;
  /** Hours of the day per second while playing. */
  speed?: number;
  shadows?: boolean;
  /** Draw the sky too, instead of the world's background. */
  sky?: boolean;
}
