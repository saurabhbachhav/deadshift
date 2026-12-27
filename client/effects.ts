import * as THREE from "three";

const PARTICLES = 400;
const TRACERS = 40;

/** Particles and tracers in fixed buffers: two draw calls, nothing allocated on the GPU mid-fight. */
export class Effects {
  private points: THREE.Points;
  private pos = new Float32Array(PARTICLES * 3).fill(-50);
  private col = new Float32Array(PARTICLES * 3);
  private vel = new Float32Array(PARTICLES * 3);
  private life = new Float32Array(PARTICLES);
  private nextParticle = 0;
  private lines: THREE.LineSegments;
  private linePos = new Float32Array(TRACERS * 6);
  private lineUntil = new Float64Array(TRACERS);
  private nextLine = 0;

  constructor(scene: THREE.Scene) {
    const dots = new THREE.BufferGeometry();
    dots.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    dots.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(dots, new THREE.PointsMaterial({ size: 0.075, vertexColors: true }));
    const segments = new THREE.BufferGeometry();
    segments.setAttribute("position", new THREE.BufferAttribute(this.linePos, 3));
    this.lines = new THREE.LineSegments(
      segments,
      new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.points.frustumCulled = this.lines.frustumCulled = false;
    scene.add(this.points, this.lines);
  }

  burst(at: THREE.Vector3, color: number, count: number, speed: number) {
    const c = new THREE.Color(color);
    for (let n = 0; n < count; n++) {
      const i = this.nextParticle;
      this.nextParticle = (i + 1) % PARTICLES;
      this.life[i] = 0.4 + Math.random() * 0.5;
      this.pos.set([at.x, at.y, at.z], i * 3);
      this.col.set([c.r, c.g, c.b], i * 3);
      const r = () => (Math.random() - 0.5) * 2 * speed;
      this.vel.set([r(), r() + speed * 0.6, r()], i * 3);
    }
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const i = this.nextLine;
    this.nextLine = (i + 1) % TRACERS;
    this.linePos.set([from.x, from.y, from.z, to.x, to.y, to.z], i * 6);
    this.lineUntil[i] = performance.now() + 55;
  }

  update(dt: number, now: number) {
    for (let i = 0; i < PARTICLES; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.pos[k + 1] = -50;
        continue;
      }
      this.vel[k + 1] -= 9 * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.03, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
    }
    for (let i = 0; i < TRACERS; i++) if (now > this.lineUntil[i]) this.linePos.fill(0, i * 6, i * 6 + 6);
    this.points.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
