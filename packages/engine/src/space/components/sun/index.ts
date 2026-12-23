import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { SunComponent } from "./sun-component";
import { Assets } from "../../../internal/resources/assets";

/** @internal */
export class SunComponentFactory extends DefaultComponentFactory<SunComponent> {
  Type = SunComponent;

  static info = {
    type: "sun",
    title: "Sun",
    image: Assets.icons.lighting,
    description: "The real sun of this place, at a date and time",
    singleton: true,
    // After the light, the background and the coordinates it uses.
    priority: 12,
  };

  static {
    this.setDataConfig({
      defaultData: {
        id: "sun",
        kit: "cyber",
        type: "sun",
        name: "",
        date: "2026-06-21",
        time: 15,
        playing: false,
        speed: 0.5,
        shadows: true,
        sky: true,
      },
    });
  }

  static getTitle(data: any) {
    return data.name || "Sun";
  }
}
