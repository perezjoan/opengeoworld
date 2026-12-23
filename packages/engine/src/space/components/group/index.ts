import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { GroupComponent } from "./group-component";
import { Assets } from "../../../internal/resources/assets";

/** @internal */
export class GroupComponentFactory extends DefaultComponentFactory<GroupComponent> {
  //
  Type = GroupComponent;

  static info = {
    type: "group",
    title: "Group",
    image: Assets.icons.group,
    transform: true,
  };

  static {
    //
    const defaultData = {
      id: "",
      name: "",
      type: "group",
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    };

    this.setDataConfig({
      defaultData,
    });
  }
}
