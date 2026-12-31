import type { BusPhysics } from "../vehicle/busPhysics";

/** Further than any single step can carry the bus: it was placed somewhere new, so don't sweep it across the map. */
const TELEPORT_M = 1;

/**
 * The bus as drawn: blended between its last two physics steps.
 * A frame rarely spans a whole number of steps, so drawing the raw physics pose makes the bus
 * lurch by a step's travel against the smoothly moving camera.
 */
export class RenderPose {
  readonly p = [0, 0, 0];
  readonly q = [0, 0, 0, 1];
  /** Suspension length and roll angle per wheel. */
  readonly wheelD = [0, 0, 0, 0];
  readonly wheelSpin = [0, 0, 0, 0];
  steerAngle = 0;
  private p0 = [Infinity, Infinity, Infinity];
  private q0 = [0, 0, 0, 1];
  private d0 = [0, 0, 0, 0];
  private spin0 = [0, 0, 0, 0];
  private steer0 = 0;

  /** Remember where the bus is; call just before each physics step. */
  capture(bus: BusPhysics) {
    for (let k = 0; k < 3; k++) this.p0[k] = bus.p[k];
    for (let k = 0; k < 4; k++) {
      this.q0[k] = bus.q[k];
      this.d0[k] = bus.wheels[k].d;
      this.spin0[k] = bus.wheels[k].spin;
    }
    this.steer0 = bus.steerAngle;
  }

  /** alpha: how far the frame is past the last step, as a fraction of a step. */
  blend(bus: BusPhysics, alpha: number) {
    const moved = Math.hypot(bus.p[0] - this.p0[0], bus.p[1] - this.p0[1], bus.p[2] - this.p0[2]);
    const a = moved < TELEPORT_M ? Math.min(1, Math.max(0, alpha)) : 1;
    const b = 1 - a;
    if (b === 0) this.capture(bus);
    for (let k = 0; k < 3; k++) this.p[k] = this.p0[k] * b + bus.p[k] * a;
    // q and -q are the same rotation; blend along the short way round.
    const s = this.q0[0] * bus.q[0] + this.q0[1] * bus.q[1] + this.q0[2] * bus.q[2] + this.q0[3] * bus.q[3] < 0 ? -b : b;
    for (let k = 0; k < 4; k++) {
      this.q[k] = this.q0[k] * s + bus.q[k] * a;
      this.wheelD[k] = this.d0[k] * b + bus.wheels[k].d * a;
      this.wheelSpin[k] = this.spin0[k] * b + bus.wheels[k].spin * a;
    }
    const n = Math.hypot(this.q[0], this.q[1], this.q[2], this.q[3]);
    for (let k = 0; k < 4; k++) this.q[k] /= n;
    this.steerAngle = this.steer0 * b + bus.steerAngle * a;
  }
}
