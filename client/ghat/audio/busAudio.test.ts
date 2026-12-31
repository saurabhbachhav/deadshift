import assert from "node:assert/strict";
import test from "node:test";
import { type GroundSample } from "../terrain/terrain";
import { BusPhysics, SPEC, type BusInput, type Ground } from "../vehicle/busPhysics";
import { fireHz, msrtcMixLevels } from "./busAudio";
import { LOOP_RPMS, loopWeights, renderDieselLoop } from "./dieselLoops";

const idle: BusInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };

const SAMPLE_RATE = 24000;

/** Share of the loop's energy in the single spectral line at `hz` (0..1). */
function lineShare(loop: Float32Array, hz: number): number {
  let re = 0;
  let im = 0;
  let energy = 0;
  for (let i = 0; i < loop.length; i++) {
    const phase = (2 * Math.PI * hz * i) / SAMPLE_RATE;
    re += loop[i] * Math.cos(phase);
    im += loop[i] * Math.sin(phase);
    energy += loop[i] ** 2;
  }
  return (2 * (re * re + im * im)) / (loop.length * energy);
}

test("MSRTC audio mix: soft idle, loud climb, engine braking never sounds like pulling", () => {
  assert.ok(fireHz(600) > 25 && fireHz(600) < 35);
  const atIdle = msrtcMixLevels({ rpm: SPEC.idleRpm, throttle: 0, load: 0.1, engineBrake: false, speed: 0, gear: 1 });
  assert.equal(atIdle.pull, 0);
  assert.equal(atIdle.fan, 0);
  assert.equal(atIdle.gearWhine, 0);
  const climb = msrtcMixLevels({ rpm: 2100, throttle: 1, load: 0.85, engineBrake: false, speed: 8, gear: 1 });
  assert.ok(climb.pull > 0.9);
  assert.ok(climb.level > atIdle.level * 2, "a ghat climb is at least twice the idle level");
  assert.ok(climb.fan > 0.35);
  const downhill = msrtcMixLevels({ rpm: 2200, throttle: 0, load: 0.4, engineBrake: true, speed: 14, gear: 2 });
  assert.equal(downhill.pull, 0);
  assert.ok(downhill.brakeRumble > 0.3);
});

test("gear whine: crawler and reverse sing, direct-drive third is nearly silent", () => {
  const whineIn = (gear: number) =>
    msrtcMixLevels({ rpm: 1800, throttle: 1, load: 0.6, engineBrake: false, speed: 6, gear }).gearWhine;
  assert.ok(whineIn(1) > whineIn(2) && whineIn(2) > whineIn(3));
  assert.ok(whineIn(-1) > whineIn(2));
  assert.equal(whineIn(0), 0);
});

test("diesel loops: firing note leads, no stray electronic tone, no click at the seam", () => {
  for (const rpm of LOOP_RPMS) {
    for (const isPulling of [false, true]) {
      const loop = renderDieselLoop(SAMPLE_RATE, rpm, isPulling);
      const label = `${rpm} rpm ${isPulling ? "pulling" : "coasting"}`;
      let peak = 0;
      let largestStep = 0;
      for (let i = 1; i < loop.length; i++) {
        peak = Math.max(peak, Math.abs(loop[i]));
        largestStep = Math.max(largestStep, Math.abs(loop[i] - loop[i - 1]));
      }
      assert.ok(peak > 0.2 && peak < 1.2, `${label}: peak ${peak}`);
      assert.ok(Math.abs(loop[0] - loop[loop.length - 1]) <= largestStep, `${label}: seam`);

      const fire = fireHz(rpm);
      const firing = [1, 2, 3, 4].reduce((sum, harmonic) => sum + lineShare(loop, fire * harmonic), 0);
      const between = [1.5, 2.5, 3.5, 4.5].reduce((sum, harmonic) => sum + lineShare(loop, fire * harmonic), 0);
      assert.ok(firing > 0.1 && firing > between * 2, `${label}: firing ${firing}, between ${between}`);
      // The first release was half one steady 242 Hz fan tone at idle.
      assert.ok(lineShare(loop, 242.4) < 0.05, `${label}: 242 Hz tone`);
    }
  }
});

test("diesel loops: crossfade keeps constant power across the rev range", () => {
  for (let rpm = 400; rpm <= 3000; rpm += 50) {
    const power = loopWeights(rpm).reduce((sum, weight) => sum + weight * weight, 0);
    assert.ok(Math.abs(power - 1) < 1e-9, `${rpm} rpm`);
  }
  assert.deepEqual(loopWeights(LOOP_RPMS[1]), [0, 1, 0, 0]);
});

test("physics: downhill engine brake flag without throttle", () => {
  const ground: Ground = {
    height: (_x, z) => -0.09 * z,
    sample: (_x, z, out: GroundSample) => {
      const grade = -0.09;
      const len = Math.hypot(1, grade);
      out.y = grade * z;
      out.nx = 0;
      out.ny = 1 / len;
      out.nz = -grade / len;
      out.surface = "asphalt";
      out.mu = 1;
      out.drag = 0.012;
      out.road = null;
      return out;
    },
  };
  const bus = new BusPhysics(ground, null);
  bus.place(0, 0, 0);
  const dt = 1 / 120;
  for (let t = 0; t < 8; t += dt) bus.step({ ...idle, throttle: 0 }, dt);
  assert.ok(bus.engineBrake, "compression braking on descent");
  assert.ok(bus.load > 0.08, "audible load signal for engine brake");
});