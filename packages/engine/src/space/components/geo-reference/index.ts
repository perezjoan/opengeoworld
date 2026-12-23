import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { GeoReferenceComponent } from "./geo-reference-component";
import { Assets } from "../../../internal/resources/assets";

/** @internal */
export class GeoReferenceComponentFactory extends DefaultComponentFactory<GeoReferenceComponent> {
  Type = GeoReferenceComponent;

  static info = {
    type: "geo-reference",
    title: "Real coordinates",
    image: Assets.icons.object,
    description: "Where this world is on Earth",
    singleton: true,
    // Before the layers and the sun, which read it.
    priority: 1,
  };

  static {
    this.setDataConfig({
      defaultData: {
        id: "geo-reference",
        kit: "cyber",
        type: "geo-reference",
        name: "",
        lat: 48.8556,
        lon: 2.3655,
        altitude: 0,
        heading: 0,
        timeZone: "UTC",
        heights: "",
      },
    });
  }

  static getTitle(data: any) {
    return data.name || "Real coordinates";
  }
}
