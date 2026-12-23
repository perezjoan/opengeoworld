import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { StreetLifeComponent } from "./street-life-component";
import { Assets } from "../../../internal/resources/assets";

/** @internal */
export class StreetLifeComponentFactory extends DefaultComponentFactory<StreetLifeComponent> {
  Type = StreetLifeComponent;

  static info = {
    type: "street-life",
    title: "People and cars",
    image: Assets.icons.lighting,
    description: "Walkers, people in parks and cars, as many as the population says",
    singleton: true,
    priority: 13,
  };

  static {
    this.setDataConfig({
      defaultData: { id: "street-life", kit: "cyber", type: "street-life", name: "", url: "", visible: true, withLayer: "", amount: 1 },
    });
  }

  static getTitle(data: any) {
    return data.name || "People and cars";
  }
}
