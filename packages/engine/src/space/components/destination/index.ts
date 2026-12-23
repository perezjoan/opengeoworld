import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { DestinationComponent } from "./destination-component";
import { Assets } from "../../../internal/resources/assets";

export type { DestinationComponentData } from "./destination-data";

/** @internal */
export class DestinationComponentFactory extends DefaultComponentFactory<DestinationComponent> {
  //
  Type = DestinationComponent;

  static info = {
    type: "destination",
    title: "Exhibition",
    image: Assets.icons.destination,
    singleton: true,
    hidden: false,
  };

  static {
    //[]
    const defaultData = {
      id: "destination",
      kit: "cyber",
      type: "destination",
      paths: {
        high: "",
        mid: "",
        low: "",
      },
      params: {
        artworkScale: 15,
      },
    };

    this.setDataConfig({
      defaultData,
    });
  }
}
