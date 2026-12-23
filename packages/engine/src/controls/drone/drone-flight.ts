import { Vector3, type Camera, type Object3D } from "three";
import type { Mover } from "../mover";
import type { ThirdPersonCameraRig } from "../camera-rigs";
import { createDroneModel, type DroneModel } from "./drone-model";

export interface DroneFlightConfig {
  /** The player: its physics body flies (so the drone collides like the player), its model is hidden meanwhile. */
  avatar: Object3D & { setModelVisible(visible: boolean): void };
  mover: Mover;
  /** Where the drone's model is added (the space). */
  parent: { add(object: Object3D): unknown };
  /** The drone faces where this camera looks. */
  camera: Camera;
  /** Its zoom and altitude smoothing are changed while flying. */
  cameraRig?: ThirdPersonCameraRig | null;
  /** Gravity to put back when landing. */
  gravity: number;
  /** m/s (default 22). */
  speed?: number;
  /** Up and down, m/s (default 10). */
  climbSpeed?: number;
  /** How high (y) it may fly; none by default. */
  ceiling?: number;
  /** How far the camera stays behind the drone (default 7). */
  cameraDistance?: number;
  /** Your own model instead of the built-in quadcopter. */
  model?: DroneModel;
}

export interface DroneFlightInput {
  /** -1..1 */
  moveX: number;
  /** -1..1 */
  moveY: number;
  up: boolean;
  down: boolean;
}

/**
 * Flying a drone instead of walking. The player's body stays in charge: it still
 * collides with everything, and other players still see where it is.
 *
 * ```ts
 * const drone = new DroneFlight({ avatar, mover, parent: space, camera, cameraRig, gravity });
 * drone.toggle();                     // take off / land
 * if (drone.flying) drone.fixedUpdate(dt, input); // instead of mover.move() + mover.update()
 * drone.update(dt);                   // every drawn frame
 * ```
 */
export class DroneFlight {
  private model: DroneModel;
  private _flying = false;
  private rigBefore: { altitudeSmoothing: number; maxZoom: number; zoom: number } | null = null;
  private look = new Vector3();

  constructor(private config: DroneFlightConfig) {
    this.model = config.model ?? createDroneModel();
    config.parent.add(this.model.object);
  }

  get flying(): boolean {
    return this._flying;
  }

  toggle(on = !this._flying): void {
    if (on === this._flying) return;
    this._flying = on;
    const { avatar, mover, cameraRig, gravity } = this.config;
    this.model.setActive(on);
    avatar.setModelVisible(!on);
    mover.reset();
    mover.gravity = on ? 0 : gravity;
    if (!cameraRig) return;
    if (on) {
      this.rigBefore = {
        altitudeSmoothing: cameraRig.altitudeSmoothing,
        maxZoom: cameraRig.maxZoom,
        zoom: cameraRig.saveState().currentZoom,
      };
      const distance = this.config.cameraDistance ?? 7;
      // Almost none: else the camera lags behind when climbing.
      cameraRig.altitudeSmoothing = 0.01;
      cameraRig.maxZoom = distance * 2.5;
      cameraRig.setZoom(distance);
    } else if (this.rigBefore) {
      cameraRig.altitudeSmoothing = this.rigBefore.altitudeSmoothing;
      cameraRig.maxZoom = this.rigBefore.maxZoom;
      cameraRig.setZoom(this.rigBefore.zoom);
      this.rigBefore = null;
    }
  }

  /** Every physics step while flying, instead of moving the player yourself. */
  fixedUpdate(dt: number, input: DroneFlightInput): void {
    if (!this._flying || dt <= 0) return;
    const { mover, avatar, ceiling = Infinity, speed = 22, climbSpeed = 10 } = this.config;
    mover.move(input.moveX, input.moveY, speed);
    let climb = ((input.up ? 1 : 0) - (input.down ? 1 : 0)) * climbSpeed;
    climb = Math.min(climb, Math.max(0, ceiling - avatar.position.y) * 4);
    // The mover's velocity is metres per step.
    const v = mover.velocity;
    v.y = climb * dt;
    mover.setVelocity(v);
    mover.update(dt);
  }

  /** Every drawn frame, also when not flying (the model shrinks away after landing). */
  update(dt: number): void {
    const d = this.config.camera.getWorldDirection(this.look);
    this.model.update(dt, this.config.avatar.position, Math.atan2(d.x, d.z));
  }

  dispose(): void {
    this.toggle(false);
    this.model.dispose();
  }
}
