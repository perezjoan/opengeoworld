import { Color, type Raycaster } from "three";
import { Component3D } from "../../abstract/component-3d";
import { EngineEvents } from "../../../internal/engine-events";
import emitter from "../../../internal/engine-emitter";
import { SET_SHADOW_NEEDS_UPDATE } from "../../../internal/constants";
import { sunPosition, sunTimes, zonedTime, type SunPosition, type SunTimes } from "../../../geo/sun";
import type { LegendEntry } from "../../../geo/classes";
import { SkyDome } from "./sky-dome";
import { SunHoursMap, type SunHoursPick } from "./sun-hours-map";
import type { SunComponentData } from "./sun-data";

export type { SunComponentData } from "./sun-data";

/** The light stands this far away (m); the shadow camera looks along it. */
const DISTANCE = 600;
/** While playing, the shadows of the world are drawn again when the sun moved this much (degrees). */
const SHADOW_STEP = 0.4;

const LOW = new Color("#ff9a4d");
const HIGH = new Color("#fff4e2");
const NIGHT = new Color("#7f93c9");
const DAY = new Color("#dfe9ff");

/**
 * @public
 *
 * The sun of a place, day and hour, with its shadows. See {@link SunComponentData}.
 *
 * ```ts
 * const sun = space.components.byType("sun")[0];
 * sun.set("2026-06-21", 17);
 * sun.position3D; // where it stands
 * sun.position2D; // { azimuth, elevation }
 * ```
 */
export class SunComponent extends Component3D<SunComponentData> {
  /** Now shown: the clock keeps running here while playing, without changing the saved data. */
  date = "2026-06-21";
  time = 12;
  playing = false;
  /** Azimuth from north and elevation, degrees. */
  position2D: SunPosition = { azimuth: 180, elevation: 45 };

  private dome: SkyDome | null = null;
  private drawn: SunPosition = { azimuth: NaN, elevation: NaN };

  /** @internal */
  protected async init() {
    this.read();
    emitter.on(EngineEvents.LATE_UPDATE, this.tick);
    this.apply();
  }

  /** @internal */
  onDataChange(): void {
    this.read();
    this.apply();
  }

  private read() {
    this.date = this.data.date || "2026-06-21";
    this.time = Number(this.data.time) || 0;
    this.playing = !!this.data.playing;
  }

  private get place(): any {
    return this.space?.components?.byType("geo-reference")[0];
  }

  /** Shows another moment, without changing the saved data. */
  set(date: string, time: number): void {
    this.date = date;
    this.time = ((time % 24) + 24) % 24;
    this.apply();
  }

  /** Sunrise, sunset and noon of the day shown, on the local clock. */
  get times(): SunTimes | null {
    const geo = this.place;
    return geo ? sunTimes(this.date, geo.reference.lat, geo.reference.lon, geo.timeZone) : null;
  }

  private tick = (dt: number) => {
    if (!this.playing || !(dt > 0)) return;
    this.time = (this.time + Math.min(dt, 0.1) * (this.data.speed ?? 0.5)) % 24;
    this.apply(true);
  };

  /** Puts the light, the shadows and the sky where the sun is. */
  apply(moving = false): void {
    const place = this.place;
    if (!place?.reference) return;
    try {
      this.position2D = sunPosition(zonedTime(this.date, this.time, place.timeZone), place.reference.lat, place.reference.lon);
    } catch {
      return; // half-typed date or time zone
    }
    const { azimuth, elevation } = this.position2D;
    const to = place.reference.direction(azimuth, elevation);

    const lighting = (this.space.components.byType("lighting") as any[])[0]?._lighting;
    if (lighting) {
      const saved = lighting.opts;
      const reach = (saved.size ?? 100) * 0.75;
      // Full strength from about 12 degrees up; nothing under the horizon.
      const strength = Math.max(0, Math.min(1, (elevation + 0.5) / 12));
      const step = Math.abs(azimuth - this.drawn.azimuth) + Math.abs(elevation - this.drawn.elevation);
      const redraw = !moving || !(step < SHADOW_STEP);
      const light = redraw ? to : saved.lightDirection && { x: -saved.lightDirection.x, y: -saved.lightDirection.y, z: -saved.lightDirection.z };
      const up = Math.max(light.y, 0.02);
      lighting.opts = {
        ...saved,
        enabled: true,
        intensity: strength * 0.9,
        lightDirection: { x: -light.x, y: -up, z: -light.z },
        lightPosition: { x: light.x * DISTANCE, y: up * DISTANCE, z: light.z * DISTANCE },
        near: Math.max(1, DISTANCE - reach),
        far: DISTANCE + reach,
      };
      const color = LOW.clone().lerp(HIGH, Math.min(1, Math.max(0, elevation / 25)));
      lighting.init?.();
      if (lighting.directionalLight) {
        // About 8 cm, and a bit off the surface: no stripes under a low sun.
        lighting.directionalLight.shadow.bias = -0.08 / (2 * reach);
        lighting.directionalLight.shadow.normalBias = (saved.size ?? 100) / 2048;
        // In a game this light never updates its own matrix: it normally stands still.
        const { lightPosition: p, lightDirection: d } = lighting.opts;
        const { directionalLight: lamp } = lighting;
        lamp.position.set(p.x, p.y, p.z);
        lamp.target.position.set(p.x + d.x, p.y + d.y, p.z + d.z);
        for (const o of [lamp, lamp.target]) {
          o.updateMatrix();
          o.updateMatrixWorld(true);
        }
      }
      for (const l of [lighting.directionalLight, lighting.directionalLightRealTime]) {
        l?.color.copy(color);
        if (l) l.castShadow = this.data.shadows !== false;
      }
      if (lighting.directionalLightRealTime) lighting.directionalLightRealTime.intensity = strength * Math.PI;
      const day = Math.max(0, Math.min(1, (elevation + 8) / 20));
      lighting.ambientLight.color.copy(NIGHT).lerp(DAY, day);
      lighting.ambientLight.userData.sunShare = 0.12 + 0.28 * day;
      lighting.ambientLight.intensity = lighting.ambientLight.userData.sunShare * Math.PI;
      // The reflections light every side alike: keep them low, or shade shows no more.
      (this.space as any).scene.environmentIntensity = 0.05 + 0.2 * day;
      if (redraw) {
        this.drawn = { azimuth, elevation };
        SET_SHADOW_NEEDS_UPDATE(true);
      }
    }

    const wanted = this.data.sky !== false;
    if (wanted && !this.dome) this.space.add((this.dome = new SkyDome()));
    if (!wanted && this.dome) {
      this.dome.dispose();
      this.dome = null;
    }
    if (this.dome) this.dome.sun = to;
    const background: any = (this.space.components.byType("background") as any[])[0]?._background;
    if (background) background.visible = !wanted;
  }

  // --- hours of sun

  /** The painted hours of sun, while shown. */
  hoursMap: SunHoursMap | null = null;
  private counting: AbortController | null = null;

  /**
   * Counts the hours of direct sun of a day and paints them on the ground and
   * the walls. Needs `heights` in the geo-reference. The walls come from the
   * first data layer that has building outlines and a height column.
   */
  async showHours(date = this.date): Promise<SunHoursMap> {
    this.hideHours();
    const stop = (this.counting = new AbortController());
    const place = this.place;
    const heights = await place?.heights;
    if (!heights) throw new Error("Hours of sun need the heights of the place: set them in the real coordinates.");
    const layers = this.space.components.byType("data-layer") as any[];
    await Promise.all(layers.map((l) => l.loaded));
    const layer = layers.find((l) => l.data.heightProperty && l.table?.features.some((f: any) => f.kind === "polygon"));
    const map = await SunHoursMap.create({
      geo: place.reference, heights, date, timeZone: place.timeZone, signal: stop.signal,
      buildings: layer && {
        table: layer.table,
        heightProperty: layer.data.heightProperty,
        heightScale: layer.data.heightScale ?? 1,
        baseProperty: layer.data.baseProperty ?? "",
      },
    });
    if (stop.signal.aborted) {
      map.dispose();
      throw new DOMException("Stopped", "AbortError");
    }
    this.counting = null;
    this.hoursMap = map;
    this.space.add(map);
    return map;
  }

  hideHours(): void {
    this.counting?.abort();
    this.counting = null;
    this.hoursMap?.dispose();
    this.hoursMap = null;
  }

  get hoursLegend(): LegendEntry[] {
    return SunHoursMap.legend;
  }

  /** The hours of sun of the place a ray meets, or null. */
  pickHours(raycaster: Raycaster): SunHoursPick | null {
    return this.hoursMap?.pick(raycaster) ?? null;
  }

  /** @internal */
  protected dispose() {
    this.hideHours();
    emitter.off(EngineEvents.LATE_UPDATE, this.tick);
    if ((this.space as any)?.scene) (this.space as any).scene.environmentIntensity = 1;
    this.dome?.dispose();
    this.dome = null;
    const background: any = (this.space?.components?.byType("background") as any[])?.[0]?._background;
    if (background) background.visible = true;
  }
}
