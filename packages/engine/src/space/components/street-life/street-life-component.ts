import { Component3D } from "../../abstract/component-3d";
import { AssetResolver } from "../../../internal/assets";
import Camera from "../../../camera";
import { EngineEvents } from "../../../internal/engine-events";
import emitter from "../../../internal/engine-emitter";
import { IS_MOBILE } from "../../../internal/constants";
import { createStreetLife, type StreetLife, type StreetLifeFile } from "../../../geo/street-life";
import type { StreetLifeComponentData } from "./street-life-data";

export type { StreetLifeComponentData } from "./street-life-data";

/** At most, on a phone. */
const PHONE = { people: 400, cars: 200, park: 250 };

/**
 * @public
 *
 * People and cars in the streets. See {@link StreetLifeComponentData}.
 * Nothing is loaded before they are first shown.
 */
export class StreetLifeComponent extends Component3D<StreetLifeComponentData> {
  /** Why the file could not be shown, or null. */
  error: string | null = null;
  /** How many there are now, or null while hidden for the first time. */
  counts: StreetLife["counts"] | null = null;

  private life: StreetLife | null = null;
  private file: Promise<StreetLifeFile | null> | null = null;
  private url = "";
  private turn = 0;
  private started = false;

  /** @internal */
  protected async init() {
    emitter.on(EngineEvents.LATE_UPDATE, this.tick);
  }

  /** @internal */
  onDataChange(opts: any): void {
    if (this.data.url !== this.url) this.file = null;
    if (this.data.url !== this.url || opts?.prev?.amount !== this.data.amount) this.removeLife();
  }

  private get isShown(): boolean {
    if (this.data.visible === false) return false;
    if (!this.data.withLayer) return true;
    const layer: any = this.space?.components?.byId(this.data.withLayer);
    return !!layer && layer.data.visible !== false;
  }

  private async start() {
    const url = (this.url = this.data.url ?? "");
    const turn = ++this.turn;
    this.started = true;
    this.error = null;
    this.file ??= load(url).catch((e) => {
      this.error = e.message;
      console.error(`Street life "${this.data.name || this.data.id}":`, e.message);
      return null;
    });
    const file = await this.file;
    if (turn !== this.turn || !file) return;
    const share = Math.max(0, Math.min(1, this.data.amount ?? 1));
    const count = (k: keyof typeof PHONE) => Math.round(Math.min(file.counts[k], IS_MOBILE ? PHONE[k] : Infinity) * share);
    this.life = createStreetLife(file, { people: count("people"), cars: count("cars"), park: count("park") });
    this.counts = this.life.counts;
    this.add(this.life.object);
  }

  private tick = (dt: number) => {
    const shown = this.isShown;
    if (this.life) this.life.object.visible = shown;
    else if (shown && !this.started) void this.start();
    if (!shown || !this.life) return;
    // Cars stop for the player.
    const player: any = this.space.components.byId("player");
    this.life.update(dt, Camera.current, null, player?.position ?? null);
  };

  private removeLife() {
    this.turn++;
    this.started = false;
    this.counts = null;
    this.life?.object.removeFromParent();
    this.life?.dispose();
    this.life = null;
  }

  /** @internal */
  protected dispose() {
    emitter.off(EngineEvents.LATE_UPDATE, this.tick);
    this.removeLife();
  }
}

async function load(url: string): Promise<StreetLifeFile | null> {
  if (!url) return null;
  const res = await fetch(AssetResolver.resolve(url, { type: "other" }));
  if (!res.ok) throw new Error(`The file could not be loaded (${res.status}).`);
  const file = await res.json();
  if (!file?.counts || !Array.isArray(file.walks) || !Array.isArray(file.lanes)) throw new Error("This is not a street life file.");
  return file;
}
