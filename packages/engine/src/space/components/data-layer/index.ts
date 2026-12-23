import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { DataLayerComponent } from "./data-layer-component";
import { Assets } from "../../../internal/resources/assets";

/** @internal */
export class DataLayerComponentFactory extends DefaultComponentFactory<DataLayerComponent> {
  Type = DataLayerComponent;

  static info = {
    type: "data-layer",
    title: "Data layer",
    image: Assets.icons.object,
    description: "A GeoJSON or CSV file, coloured and raised by its columns",
    batchDraw: false,
    // After the models it can replace.
    priority: 11,
  };

  static {
    this.setDataConfig({
      defaultData: {
        kit: "cyber",
        type: "data-layer",
        name: "",
        url: "",
        property: "",
        color: "#5ad2ff",
        ramp: "viridis",
        classes: 5,
        method: "quantile",
        heightProperty: "",
        heightScale: 1,
        baseProperty: "",
        size: 2,
        opacity: 1,
        visible: true,
        labelProperty: "",
        unit: "",
        replaces: "",
      },
    });
  }

  static getTitle(data: any) {
    return data.name || "Data layer";
  }
}
