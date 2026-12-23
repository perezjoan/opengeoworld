import { Component3D } from "../../abstract/component-3d";
import { GeoReference } from "../../../geo/geo-reference";
import { Heights } from "../../../geo/heights";
import { AssetResolver } from "../../../internal/assets";
import type { GeoReferenceComponentData } from "./geo-reference-data";

export type { GeoReferenceComponentData } from "./geo-reference-data";

/**
 * @public
 *
 * Gives the world real coordinates.
 *
 * ```ts
 * const geo = space.components.byType("geo-reference")[0].reference;
 * geo.toGeo(player.position);       // { lat, lon, altitude }
 * geo.toLocal(2.3655, 48.8556);     // { x, y, z }
 * ```
 */
export class GeoReferenceComponent extends Component3D<GeoReferenceComponentData> {
  /** Turns world positions into longitude and latitude, and back. */
  reference: GeoReference = null as any;
  private gone = false;
  private heightsUrl = "";
  private heightsLoad: Promise<Heights | null> = Promise.resolve(null);

  /** @internal */
  protected async init() {
    this.read();
    this.redrawOthers();
  }

  get timeZone(): string {
    return this.data.timeZone || "UTC";
  }

  /** The heights grid, when the world has one. */
  get heights(): Promise<Heights | null> {
    return this.heightsLoad;
  }

  /** @internal */
  onDataChange(): void {
    this.read();
    this.redrawOthers();
  }

  /** Layers and the sun stand on this place: draw them again once it is in the world, or gone. */
  private redrawOthers() {
    const { components } = this.space;
    const draw = (triesLeft: number) => {
      // Others find this place only once it is registered, a little after init().
      if (!this.gone && triesLeft > 0 && components?.byId(this.data.id) !== this) {
        setTimeout(() => draw(triesLeft - 1), 20);
        return;
      }
      components?.byType("data-layer").forEach((l: any) => l.rebuild());
      components?.byType("sun").forEach((s: any) => s.apply());
    };
    queueMicrotask(() => draw(100));
  }

  private read() {
    const { lat, lon, altitude, heading, heights = "" } = this.data;
    try {
      this.reference = new GeoReference({ lat, lon, altitude, heading });
    } catch (e) {
      // Half-typed numbers in the studio: keep the last good place.
      this.reference ??= new GeoReference({ lat: 0, lon: 0 });
    }
    if (heights === this.heightsUrl) return;
    this.heightsUrl = heights;
    this.heightsLoad = heights
      ? fetch(AssetResolver.resolve(heights, { type: "other" }))
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((file) => new Heights(file))
          .catch((e) => {
            console.error(`Heights not loaded (${heights}):`, e.message);
            return null;
          })
      : Promise.resolve(null);
  }

  /** @internal */
  protected dispose() {
    this.gone = true;
    this.redrawOthers();
  }
}
