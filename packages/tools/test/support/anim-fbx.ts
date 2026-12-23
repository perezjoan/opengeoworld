/** Curve of one axis: seconds and degrees. */
const TICKS_PER_SECOND = 46186158000;

/**
 * A small text FBX with a hips bone and a spine bone (Mixamo names) and a clip that turns the spine:
 * what the animation baker needs, and nothing else.
 */
export function makeAnimFbx(): string {
  const times = [0, 0.5, 1].map((t) => t * TICKS_PER_SECOND);
  const curve = (id: number, values: number[]) => `
	AnimationCurve: ${id}, "AnimCurve::", "" {
		Default: 0
		KeyVer: 4008
		KeyTime: *${times.length} {
			a: ${times.join(",")}
		}
		KeyValueFloat: *${values.length} {
			a: ${values.join(",")}
		}
	}`;
  const bone = (id: number, name: string, y: number) => `
	Model: ${id}, "Model::${name}", "LimbNode" {
		Version: 232
		Properties70:  {
			P: "Lcl Translation", "Lcl Translation", "", "A",0,${y},0
		}
	}`;

  return `; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXHeaderVersion: 1003
	FBXVersion: 7400
}
GlobalSettings:  {
	Version: 1000
	Properties70:  {
		P: "UpAxis", "int", "Integer", "",1
	}
}
Objects:  {${bone(100, "mixamorigHips", 100)}${bone(101, "mixamorigSpine", 10)}
	AnimationStack: 200, "AnimStack::turn", "" {
	}
	AnimationLayer: 201, "AnimLayer::BaseLayer", "" {
	}
	AnimationCurveNode: 202, "AnimCurveNode::R", "" {
		Properties70:  {
			P: "d|X", "Number", "", "A",0
			P: "d|Y", "Number", "", "A",0
			P: "d|Z", "Number", "", "A",0
		}
	}${curve(203, [0, 0, 0])}${curve(204, [0, 30, 0])}${curve(205, [0, 0, 0])}
}
Connections:  {
	C: "OO",100,0
	C: "OO",101,100
	C: "OO",201,200
	C: "OO",202,201
	C: "OP",202,101, "Lcl Rotation"
	C: "OP",203,202, "d|X"
	C: "OP",204,202, "d|Y"
	C: "OP",205,202, "d|Z"
}
`;
}
