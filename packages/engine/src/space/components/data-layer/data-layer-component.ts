import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, type Intersection, type Raycaster } from "three";
import { Component3D } from "../../abstract/component-3d";
import { AssetResolver } from "../../../internal/assets";
import { SET_SHADOW_NEEDS_UPDATE } from "../../../internal/constants";
import { makeClasses, type LegendEntry } from "../../../geo/classes";
import { buildLayerGeometry } from "../../../geo/layer-geometry";
import { decodeGeoText, parseGeoFile, type GeoTable } from "../../../geo/table";
import type { DataLayerComponentData } from "./data-layer-data";

export type { DataLayerComponentData } from "./data-layer-data";

export interface DataLayerLegend {
  title: string;
  unit: string;
  entries: LegendEntry[];
}

export interface DataLayerPick {
  /** Row number in the file. */
  feature: number;
  /** What the feature is called. */
  title: string;
  properties: Record<string, unknown>;
  point: { x: number; y: number; z: number };
  distance: number;
}

/**
 * @public
 *
 * Shows a data file at its real place. See {@link DataLayerComponentData}.
 *
 * ```ts
 * const layer = space.components.byId("buildings");
 * layer.setData({ visible: true, property: "year_built" });
 * layer.legend;               // { title, unit, entries: [{ color, label }] }
 * layer.pick(raycaster);      // the feature under the pointer, with its values
 * ```
 */
export class DataLayerComponent extends Component3D<DataLayerComponentData> {
  /** The file's rows and columns, once loaded. */
  table: GeoTable | null = null;
  /** Why the file could not be shown, or null. */
  error: string | null = null;
  /** Done loading (also when it failed: see `error`). */
  loaded: Promise<void> = Promise.resolve();
  legend: DataLayerLegend = { title: "", unit: "", entries: [] };

  private mesh: Mesh<any, MeshStandardMaterial> | null = null;
  private featureOf: Uint32Array = new Uint32Array(0);
  private url = "";
  private turn = 0;
  private hidden: any = null;
  private gone = false;
  private entries: LegendEntry[] | null = null;
  private legendListeners = new Set<() => void>();

  /** @internal */
  protected async init() {
    this.loaded = this.load();
    // A hidden layer must not hold up the world.
    if (this.isShown) await this.loaded;
  }

  private get isShown() {
    return this.data.visible !== false;
  }

  /** @internal */
  onDataChange(opts: any): void {
    const before = opts?.prev ?? {};
    if (this.data.url !== this.url) this.loaded = this.load();
    else if (before.visible !== this.data.visible && this.mesh) this.applyVisible();
    if (LOOKS.some((k) => before[k] !== this.data[k])) void this.rebuild();
    else if (TOUCHES.some((k) => before[k] !== this.data[k])) this.touchUp();
  }

  /** Calls back each time the legend changed. Returns a function that stops it. */
  onLegendChange(listener: () => void): () => void {
    this.legendListeners.add(listener);
    return () => this.legendListeners.delete(listener);
  }

  /** Changes that need no new drawing: a big layer takes long to draw. */
  private touchUp() {
    const { data, mesh } = this;
    const opacity = data.opacity ?? 1;
    if (mesh) {
      mesh.name = `data-layer:${data.name || data.id}`;
      const { material } = mesh;
      if (material.transparent !== opacity < 1) material.needsUpdate = true;
      material.transparent = opacity < 1;
      material.opacity = opacity;
      material.depthWrite = opacity >= 1;
      for (const lines of mesh.children as LineSegments[]) (lines.material as LineBasicMaterial).opacity = 0.55 * opacity;
    }
    this.writeLegend();
  }

  private writeLegend() {
    const { data, table } = this;
    const column = table?.columns.find((c) => c.name === data.property);
    this.legend = {
      title: column?.name ?? data.name ?? "",
      unit: data.unit ?? "",
      entries: column && this.entries ? this.entries : [{ color: data.color || "#5ad2ff", label: data.name || "all" }],
    };
    this.legendListeners.forEach((listener) => listener());
  }

  private async load(): Promise<void> {
    const url = (this.url = this.data.url ?? "");
    const turn = ++this.turn;
    this.error = null;
    let table: GeoTable | null = null;
    if (url) {
      try {
        const res = await fetch(AssetResolver.resolve(url, { type: "other" }));
        if (!res.ok) throw new Error(`The file could not be loaded (${res.status}).`);
        table = parseGeoFile(decodeGeoText(await res.arrayBuffer()));
      } catch (e: any) {
        if (turn === this.turn) this.error = e.message;
        console.error(`Data layer "${this.data.name || this.data.id}":`, e.message);
      }
    }
    if (turn !== this.turn || this.gone) return;
    this.table = table;
    await this.rebuild();
  }

  /** Draws the layer again, after its look or the world's coordinates changed. */
  async rebuild(): Promise<void> {
    const turn = this.turn;
    const place: any = this.space?.components?.byType("geo-reference")[0];
    const heights = this.table && place ? await place.heights : null;
    if (turn !== this.turn || this.gone) return;
    this.removeMesh();
    const { table, data } = this;
    if (!table) return this.applyVisible();
    this.error = null;
    const column = table.columns.find((c) => c.name === data.property);
    const classes = makeClasses(column, table.features, {
      ramp: data.ramp ?? "viridis",
      classes: data.classes ?? 5,
      method: data.method ?? "quantile",
      color: data.color || "#5ad2ff",
    });
    this.entries = classes.entries;
    this.writeLegend();
    if (!place) {
      this.error = "This world has no real coordinates yet: add them first.";
      return this.applyVisible();
    }
    const { geometry, featureOf, edges } = buildLayerGeometry(table, {
      geo: place.reference,
      colorOf: classes.colorOf,
      property: data.property ?? "",
      heightProperty: data.heightProperty ?? "",
      heightScale: data.heightScale ?? 1,
      baseProperty: data.baseProperty ?? "",
      size: data.size ?? 2,
      groundAt: heights ? (x, z) => heights.groundAt(x, z) : undefined,
    });
    const opacity = data.opacity ?? 1;
    const material = new MeshStandardMaterial({
      // In full sun the roofs then show about the colours of the legend.
      color: 0xd4d4d4, vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0,
      transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = `data-layer:${data.name || data.id}`;
    this.mesh.castShadow = !!data.heightProperty;
    this.mesh.receiveShadow = true;
    if (edges.length) {
      const outline = new BufferGeometry();
      outline.setAttribute("position", new BufferAttribute(edges, 3));
      const lines = new LineSegments(outline, new LineBasicMaterial({ color: "#101828", transparent: true, opacity: 0.55 * opacity }));
      lines.raycast = () => {};
      this.mesh.add(lines);
    }
    this.featureOf = featureOf;
    this.add(this.mesh);
    this.applyVisible();
  }

  private applyVisible() {
    const shown = this.isShown && !!this.mesh;
    if (this.mesh) this.mesh.visible = shown;
    const other: any = this.data.replaces ? this.space?.components?.byId(this.data.replaces) : null;
    if (this.hidden && (!shown || this.hidden !== other)) {
      this.hidden.visible = true;
      this.hidden = null;
    }
    if (shown && other) {
      other.visible = false;
      this.hidden = other;
    }
    SET_SHADOW_NEEDS_UPDATE(true);
  }

  /** The feature a ray meets first, or null. */
  pick(raycaster: Raycaster): DataLayerPick | null {
    if (!this.mesh?.visible || !this.table) return null;
    this.mesh.updateWorldMatrix(true, false);
    const hit = raycaster.intersectObject(this.mesh, false)[0] as Intersection | undefined;
    if (!hit || hit.faceIndex == null) return null;
    const feature = this.featureOf[hit.faceIndex];
    const { properties } = this.table.features[feature];
    const { x, y, z } = hit.point;
    return { feature, title: this.titleOf(feature), properties, point: { x, y, z }, distance: hit.distance };
  }

  titleOf(feature: number): string {
    const p = this.table?.features[feature]?.properties ?? {};
    const title = p[this.data.labelProperty ?? ""] ?? p.name ?? p.id;
    return title === null || title === undefined || title === "" ? `${this.data.name || "Feature"} ${feature + 1}` : String(title);
  }

  private removeMesh() {
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    for (const lines of this.mesh.children as LineSegments[]) {
      lines.geometry.dispose();
      (lines.material as LineBasicMaterial).dispose();
    }
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh = null;
  }

  /** @internal */
  protected dispose() {
    this.gone = true;
    this.legendListeners.clear();
    this.removeMesh();
    if (this.hidden) this.hidden.visible = true;
    this.hidden = null;
  }
}

/** Data that changes the drawing itself. */
const LOOKS = [
  "property", "color", "ramp", "classes", "method", "heightProperty", "heightScale", "baseProperty", "size", "replaces",
] as const;

/** Data that only changes the material or the legend. */
const TOUCHES = ["opacity", "unit", "name"] as const;
