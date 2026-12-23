import {
	BackSide,
	BoxGeometry,
	DoubleSide,
	Matrix4,
	MeshBasicMaterial,
	PlaneGeometry,
	Quaternion,
	Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { DepthMap, MAP_HEIGHT, MAP_WIDTH, NO_WALL } from "../src/internal/occlusion/depth-map.js";
import { collectWalls, isSolid } from "../src/internal/occlusion/walls.js";

/** Camera at the origin looking down -z, with a wall at `distance` in front of it. */
function mapWithWall(distance: number, hole?: { x: number; y: number }) {
	const map = new DepthMap();
	map.view = new Matrix4();
	map.tanX = 1;
	map.tanY = 0.5;
	map.levels[0].data.fill(distance);
	if (hole) map.levels[0].data[hole.y * MAP_WIDTH + hole.x] = NO_WALL;
	map.buildLevels();
	return map;
}

const box = (x: number, y: number, z: number, half = 1) =>
	new Float32Array([x - half, y - half, z - half, x + half, y + half, z + half]);

describe("depth map", () => {
	it("hides what is behind the wall and nothing in front of it", () => {
		const map = mapWithWall(10);

		expect(map.test(box(0, 0, -30), 0)).toBe(1);
		expect(map.test(box(0, 0, -5), 0)).toBe(0);
		// through the wall
		expect(map.test(box(0, 0, -10), 0)).toBe(0);
	});

	it("does not answer for what is not completely in the picture", () => {
		const map = mapWithWall(10);

		expect(map.test(box(30, 0, -30), 0)).toBe(-1); // over the side
		expect(map.test(box(0, 0, 30), 0)).toBe(-1); // behind the camera
		expect(map.test(box(0, 0, 0), 0)).toBe(-1); // around the camera
	});

	it("sees through the smallest hole, at every size of object", () => {
		const map = mapWithWall(10, { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 });

		for (const half of [0.2, 1, 4, 8]) {
			expect(map.test(box(0, 0, -30, half), 0)).toBe(0);
		}
		expect(map.test(box(12, 6, -30, 1), 0)).toBe(1);
	});

	it("reads the packed distances", () => {
		const map = new DepthMap();
		const bytes = new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 4).fill(255);
		const value = Math.floor((25 / NO_WALL) * 16777215);
		bytes.set([value >> 16, (value >> 8) & 255, value & 255], 0);
		map.setPacked(bytes);

		expect(map.levels[0].data[0]).toBeCloseTo(25, 3);
		expect(map.levels[0].data[1]).toBeCloseTo(NO_WALL, 3);
		expect(map.levels.at(-1)!.data[0]).toBeCloseTo(NO_WALL, 3);
	});
});

describe("walls", () => {
	const mesh = (geometry: any, material: any, position = new Vector3()) => {
		geometry.getWrapperScale = (t: Vector3) => t.set(1, 1, 1);
		geometry.getWrapperQuaternion = (t: Quaternion) => t.identity();
		return { geometry, material, _single: { wrapper: { position } } };
	};
	const collect = (...meshes: any[]) => {
		const walls = collectWalls(meshes);
		for (;;) {
			const { done, value } = walls.next();
			if (done) return value as Float32Array;
		}
	};

	it("keeps the large triangles only, in the world", () => {
		const large = mesh(new PlaneGeometry(10, 10), new MeshBasicMaterial(), new Vector3(0, 0, -7));
		const small = mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
		const positions = collect(large, small);

		expect(positions.length).toBe(2 * 9);
		expect(positions[2]).toBe(-7);
	});

	it("faces the way the wall is drawn", () => {
		const normal = (p: Float32Array) =>
			new Vector3(p[3] - p[0], p[4] - p[1], p[5] - p[2]).cross(
				new Vector3(p[6] - p[0], p[7] - p[1], p[8] - p[2]),
			).z;

		expect(normal(collect(mesh(new PlaneGeometry(10, 10), new MeshBasicMaterial())))).toBeGreaterThan(0);
		expect(
			normal(collect(mesh(new PlaneGeometry(10, 10), new MeshBasicMaterial({ side: BackSide })))),
		).toBeLessThan(0);
		expect(
			collect(mesh(new PlaneGeometry(10, 10), new MeshBasicMaterial({ side: DoubleSide }))).length,
		).toBe(4 * 9);
	});

	it("never takes glass or cut-outs for a wall", () => {
		const geometry = new PlaneGeometry(10, 10);

		expect(isSolid(mesh(geometry, new MeshBasicMaterial()))).toBe(true);
		expect(isSolid(mesh(geometry, new MeshBasicMaterial({ transparent: true })))).toBe(false);
		expect(isSolid(mesh(geometry, new MeshBasicMaterial({ alphaTest: 0.5 })))).toBe(false);
		expect(isSolid(mesh(geometry, new MeshBasicMaterial({ opacity: 0.5 })))).toBe(false);
	});
});
