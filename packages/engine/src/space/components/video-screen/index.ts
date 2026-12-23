import { DefaultComponentFactory } from "../../abstract/default-component-factory";
import { VideoScreenComponent } from "./video-screen-component";
import { DEFAULT_PLAY_AREA } from "./video-screen-data";
import { Assets } from "../../../internal/resources/assets";

/** @internal */
export class VideoScreenComponentFactory extends DefaultComponentFactory<VideoScreenComponent> {

	Type = VideoScreenComponent;

	static info = {
		type: "video-screen",
		title: "Video Screen",
		image: Assets.icons["video-screen"],
		description: "A screen with a playlist that every player watches in sync",
		draggable: true,
		transform: true,
		is2D: true,
		studioTab: "worldSettings",
	};

	static {
		const defaultData = {
			kit: "cyber",
			name: "",
			type: "video-screen",
			position: { x: 0, y: 0, z: 0 },
			rotation: { x: 0, y: 0, z: 0 },
			scale: { x: 16 / 9 * 3, y: 3, z: 1 },
			label: "",
			playlist: [],
			ads: [],
			controlGate: "",
			autoPlay: false,
			loop: "all",
			volume: 0.75,
			playArea: {
				size: { ...DEFAULT_PLAY_AREA.size },
				offset: { ...DEFAULT_PLAY_AREA.offset },
			},
			backgroundColor: "#000000",
			idleImage: "",
			hideWhenIdle: false,
		};

		this.setDataConfig({
			defaultData,
		});
	}

	static getTitle(data: any) {
		return data.name || data.label || "Video Screen";
	}
}
