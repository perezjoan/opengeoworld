import { Group, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { DroneFlight } from "../../src/controls/drone/drone-flight";

function setup(y = 5) {
  const avatar = Object.assign(new Group(), { setModelVisible: vi.fn() });
  avatar.position.y = y;
  const velocity = new Vector3();
  const mover = {
    gravity: -2,
    reset: vi.fn(),
    move: vi.fn(),
    update: vi.fn(),
    get velocity() {
      return velocity.clone();
    },
    setVelocity: (v: Vector3) => velocity.copy(v),
  };
  const cameraRig = {
    altitudeSmoothing: 0.17,
    maxZoom: 10,
    zoom: 5,
    setZoom(d: number) {
      this.zoom = d;
    },
    saveState() {
      return { currentZoom: this.zoom };
    },
  };
  const parent = new Group();
  const drone = new DroneFlight({
    avatar, mover: mover as any, cameraRig: cameraRig as any, parent,
    camera: new PerspectiveCamera(), gravity: -2, climbSpeed: 10, ceiling: 50,
  });
  return { avatar, mover, cameraRig, parent, drone, velocity };
}
const HOVER = { moveX: 0, moveY: 0, up: false, down: false };

describe("DroneFlight", () => {
  it("swaps the avatar for the drone and puts everything back on landing", () => {
    const { drone, avatar, mover, cameraRig, parent } = setup();
    drone.toggle();
    expect(drone.flying).toBe(true);
    expect(mover.gravity).toBe(0);
    expect(avatar.setModelVisible).toHaveBeenLastCalledWith(false);
    drone.toggle();
    expect(mover.gravity).toBe(-2);
    expect(avatar.setModelVisible).toHaveBeenLastCalledWith(true);
    expect([cameraRig.altitudeSmoothing, cameraRig.maxZoom, cameraRig.zoom]).toEqual([0.17, 10, 5]);
    drone.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it("climbs, sinks and hovers", () => {
    const { drone, velocity, mover } = setup();
    drone.fixedUpdate(0.1, { ...HOVER, up: true });
    expect(mover.update).not.toHaveBeenCalled();
    drone.toggle();
    drone.fixedUpdate(0.1, { ...HOVER, up: true });
    expect(velocity.y).toBeCloseTo(1);
    drone.fixedUpdate(0.1, { ...HOVER, down: true });
    expect(velocity.y).toBeCloseTo(-1);
    drone.fixedUpdate(0.1, HOVER);
    expect(velocity.y).toBeCloseTo(0);
  });

  it("stops climbing at the ceiling", () => {
    const { drone, velocity } = setup(50);
    drone.toggle();
    drone.fixedUpdate(0.1, { ...HOVER, up: true });
    expect(velocity.y).toBeCloseTo(0);
  });
});
