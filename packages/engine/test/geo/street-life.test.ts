import { PerspectiveCamera, type InstancedMesh } from "three";
import { describe, expect, it } from "vitest";
import { createStreetLife } from "../../src/geo/street-life";

const camera = new PerspectiveCamera(60, 1.6, 0.1, 1000);
camera.position.set(0, 30, 60);
camera.lookAt(0, 0, 0);
const street = {
  walks: [{ p: [-60, 1, 4, 60, 1, 4], w: 1 }],
  lanes: [{ p: [-60, 0, 0, 0, 0, 0, 60, 0, 0], traffic: 1, speed: 9, id: 0, a: null, b: null }],
  parkSpots: [0, 0, -20, 5, 0, -25],
};
const placesOf = (life: ReturnType<typeof createStreetLife>, name: string) => {
  const m = life.object.getObjectByName(name) as InstancedMesh;
  return Array.from({ length: m.count }, (_, i) => ({ x: m.instanceMatrix.array[i * 16 + 12], y: m.instanceMatrix.array[i * 16 + 13], z: m.instanceMatrix.array[i * 16 + 14] }));
};

describe("street life", () => {
  it("keeps walkers on their path and cars in their lane", () => {
    const life = createStreetLife(street, { people: 12, cars: 2, park: 4 });
    for (let i = 0; i < 300; i++) life.update(1 / 30, camera);
    const people = placesOf(life, "walkers");
    expect(people.length).toBeGreaterThan(6);
    for (const p of people) {
      expect(Math.abs(p.z - 4)).toBeLessThan(0.8);
      expect(p.y).toBeCloseTo(1, 3);
    }
    for (const c of placesOf(life, "cars")) expect(Math.abs(c.z)).toBeLessThan(0.01);
    life.dispose();
  });

  it("stops cars before the player", () => {
    const life = createStreetLife(street, { cars: 1 });
    const player = { x: 40, y: 0, z: 0.3 };
    let last = -Infinity;
    for (let i = 0; i < 900; i++) {
      life.update(1 / 30, camera, null, player);
      const [car] = placesOf(life, "cars");
      if (!car) continue;
      if (last < 30) expect(car.x + 2.1).toBeLessThan(40);
      last = car.x;
    }
    life.dispose();
  });

  it("makes people step aside for the player", () => {
    const life = createStreetLife(street, { people: 15 });
    const player = { x: 0, y: 1, z: 4 };
    for (let i = 0; i < 600; i++) {
      life.update(1 / 30, camera, null, player);
      for (const p of placesOf(life, "walkers")) expect(Math.hypot(p.x, p.z - 4)).toBeGreaterThan(0.55);
    }
    life.dispose();
  });

  it("draws nothing without paths", () => {
    const life = createStreetLife({ walks: [], lanes: [] }, { people: 10, cars: 10, park: 10 });
    expect(life.counts).toEqual({ people: 0, cars: 0, park: 0 });
    life.update(1 / 30, camera);
    life.dispose();
  });
});
