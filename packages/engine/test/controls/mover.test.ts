import { Quaternion, Vector3 } from "three";
import { Mover, type MoverConfig } from "../../src/controls/mover";

function createMoverHarness(config: Partial<Omit<MoverConfig, "body">> = {}) {
  const characterController = {
    update: vi.fn((body: any, velocity: Vector3) => {
      body.rigidBody.position = body.position.clone().add(velocity);
      return { onFloor: true, collidesWith: [] };
    }),
  };

  const body = {
    componentType: "avatar",
    position: new Vector3(0, 0, 0),
    quaternion: new Quaternion(),
    space: {
      physics: {
        createCharacterController: vi.fn(() => characterController),
      },
    },
    rigidBody: {
      teleport: vi.fn((position: Vector3, quaternion: Quaternion) => {
        body.position.copy(position);
        body.quaternion.copy(quaternion);
      }),
      get position() {
        return body.position;
      },
      set position(position: Vector3) {
        body.position.copy(position);
      },
      translationLock: [false, false, false] as [boolean, boolean, boolean],
    },
    getWorldDirection: vi.fn((target: Vector3) => target.set(0, 0, -1)),
    updateMatrixWorld: vi.fn(),
  };

  const mover = new Mover({
    body: body as any,
    ...config,
  });

  return { mover, body, characterController };
}

describe("Mover", () => {
  it("reset ground sync probes grounded state without shifting the body", () => {
    const { mover, body, characterController } = createMoverHarness();

    mover.reset();
    mover.update(1 / 60);

    expect(characterController.update).toHaveBeenCalledTimes(1);
    expect(body.position.y).toBe(0);
    expect(mover.grounded).toBe(true);
    expect(body.rigidBody.teleport).toHaveBeenCalledWith(
      expect.any(Vector3),
      expect.any(Quaternion),
    );
  });

  it("preserves analog target-relative movement instead of snapping to full diagonals", () => {
    const { mover } = createMoverHarness();

    mover.move(0.2, 1);

    const state = mover.saveState();

    expect(state.direction.x).toBeCloseTo(0.196116, 5);
    expect(state.direction.z).toBeCloseTo(-0.980581, 5);
  });

  it("faces the target yaw while idle when facingMode is target", () => {
    const target = {
      position: new Vector3(),
      quaternion: new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        Math.PI / 4,
      ),
    };
    const { mover, body } = createMoverHarness({
      target: target as any,
      movement: { facingMode: "target" },
    });
    const expected = new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      Math.PI / 4,
    );

    mover.update(1);

    expect(body.quaternion.angleTo(expected)).toBeCloseTo(0, 5);
  });

  it("keeps autoRotate as an alias for movement-facing rotation", () => {
    const { mover } = createMoverHarness({
      movement: { facingMode: "target" },
    });

    expect(mover.autoRotate).toBe(false);

    mover.autoRotate = true;
    expect(mover.facingMode).toBe("movement");

    mover.autoRotate = false;
    expect(mover.facingMode).toBe("none");
  });

  it("swims at the given speed on all axes, without gravity, jumps or snapping to the ground", () => {
    const { mover, body, characterController } = createMoverHarness({
      movement: { gravity: -1.81 },
      jump: { maxJumps: 1 },
    });
    const snap = vi.fn();
    (characterController as any).setSnapToGround = snap;
    mover.startJump();
    mover.update(1 / 60);
    const y = body.position.y;

    for (let i = 0; i < 60; i++) mover.swim({ x: 3, y: -1, z: 0 }, 1 / 60);
    expect(body.position.x).toBeCloseTo(3);
    expect(body.position.y - y).toBeCloseTo(-1);
    expect(mover.swimming).toBe(true);
    expect(mover.isJumping).toBe(false);
    expect(mover.speed).toBeCloseTo(3);
    expect(snap.mock.calls).toEqual([[false]]);

    // The hop out works however the water was entered, and walking snaps again.
    expect(mover.startJump()).toBe(true);
    mover.update(1 / 60);
    expect(mover.swimming).toBe(false);
    expect(mover.velocity.y).toBeGreaterThan(0);
    expect(snap.mock.calls).toEqual([[false], [true]]);
  });

  it("walks slower with a stick held halfway", () => {
    const { mover } = createMoverHarness({ movement: { speed: 10, acceleration: 0 } });
    mover.move(0, 0.3);
    mover.update(1 / 60);
    expect(mover.speed).toBeCloseTo(3);
    mover.move(1, 1);
    mover.update(1 / 60);
    expect(mover.speed).toBeCloseTo(10);
  });

  it("falls no faster than maxFallSpeed, in metres per second", () => {
    const { mover, characterController } = createMoverHarness({ jump: { maxFallSpeed: 30 } });
    characterController.update.mockImplementation(() => ({ onFloor: false, collidesWith: [] }));
    for (let i = 0; i < 300; i++) mover.update(1 / 60);
    expect(mover.velocity.y * 60).toBeCloseTo(-30);
  });

  it("ends a jump at a ceiling", () => {
    const { mover, body, characterController } = createMoverHarness({ jump: { height: 3, duration: 1 } });
    const CEILING = 0.5;
    characterController.update.mockImplementation((b: any, velocity: Vector3) => {
      const y = Math.min(CEILING, b.position.y + velocity.y);
      b.position.y = y;
      return { onFloor: false, collidesWith: y === CEILING ? [{ normal1: { x: 0, y: -1, z: 0 } }] : [] } as any;
    });
    mover.reset();
    mover.update(1 / 60);
    (mover as any)._grounded = true;
    mover.startJump();
    let steps = 0;
    while (body.position.y < CEILING && steps++ < 60) mover.update(1 / 60);
    for (let i = 0; i < 4; i++) mover.update(1 / 60);
    expect(mover.isJumping).toBe(false);
    expect(body.position.y).toBeLessThan(CEILING);
  });
});
