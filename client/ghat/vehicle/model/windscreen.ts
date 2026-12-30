import * as THREE from "three";
import { type SharedMaterials, box, canvasTexture, makeCanvas, mergeAll, rng } from "./common";
import { WINDSCREEN, WINDSCREEN_RAKE, frontSurfaceZ } from "./livery";

const GW = WINDSCREEN.halfW * 2 + 0.04;
const GH = (WINDSCREEN.top - WINDSCREEN.bottom) / Math.cos(WINDSCREEN_RAKE) + 0.04;
/** Destination-board compartment above the bar, in the frame's local (along-glass) coordinates. */
const BOARD_TOP = (WINDSCREEN.top - (WINDSCREEN.bottom + WINDSCREEN.top) / 2) / Math.cos(WINDSCREEN_RAKE) - 0.01;
const BOARD_BOTTOM = (WINDSCREEN.boardBar - (WINDSCREEN.bottom + WINDSCREEN.top) / 2) / Math.cos(WINDSCREEN_RAKE) + 0.015;
const RW = 384;
const RH = Math.round((RW * GH) / GW);
const PIVOTS = [-0.56, 0.56].map((x) => new THREE.Vector2(x, -GH / 2 - 0.01));
const PARK = 1.08;
const SWEEP = 2.16;
const REACH = 0.7;
const DRAW_INTERVAL = 1 / 25;

const px = (x: number) => ((x + GW / 2) / GW) * RW;
const py = (y: number) => ((GH / 2 - y) / GH) * RH;

function crackTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = Math.round((W * GH) / GW);
  const { canvas, ctx } = makeCanvas(W, H);
  const r = rng(61);
  // Impact on the passenger (+x) half so the driver's line of sight stays mostly usable.
  const cx = W * 0.72;
  const cy = H * 0.55;
  ctx.strokeStyle = "rgba(235,245,255,0.85)";
  ctx.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    let a = (i / 16) * Math.PI * 2 + r() * 0.3;
    let x = cx;
    let y = cy;
    const len = 60 + r() * 200;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let d = 0; d < len; d += 14) {
      a += (r() - 0.5) * 0.35;
      x += Math.cos(a) * 14;
      y += Math.sin(a) * 14;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const rad of [18, 42, 75]) {
    ctx.lineWidth = 1;
    for (let k = 0; k < 10; k++) {
      if (r() < 0.35) continue;
      const a0 = (k / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, rad + r() * 6, a0, a0 + 0.5);
      ctx.stroke();
    }
  }
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(cx - 14, cy - 14, 28, 28);
  return canvasTexture(canvas);
}

export class Windscreen {
  /** Local frame: x across (+x = bus left), y up the raked glass, z out of the glass. */
  readonly frame = new THREE.Group();
  private readonly rainCtx: CanvasRenderingContext2D;
  private readonly rainTex: THREE.CanvasTexture;
  private readonly drops: THREE.Mesh;
  private readonly crack: THREE.Mesh;
  private readonly crackMat: THREE.MeshBasicMaterial;
  private readonly wipers: THREE.InstancedMesh;
  private readonly rand = rng(7);
  private readonly m = new THREE.Matrix4();
  private phase = 0;
  private drawnAngle = PARK;
  private acc = 0;
  private spawnCarry = 0;
  private wet = 0;

  constructor(mats: SharedMaterials) {
    const yc = (WINDSCREEN.bottom + WINDSCREEN.top) / 2;
    this.frame.position.set(0, yc, frontSurfaceZ(yc) - 0.025);
    this.frame.rotation.x = -WINDSCREEN_RAKE;

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH), mats.glass);
    glass.renderOrder = 1;
    this.frame.add(glass);

    const rain = makeCanvas(RW, RH);
    this.rainCtx = rain.ctx;
    this.rainTex = canvasTexture(rain.canvas);
    this.drops = new THREE.Mesh(
      new THREE.PlaneGeometry(GW, GH),
      new THREE.MeshStandardMaterial({
        map: this.rainTex,
        transparent: true,
        depthWrite: false,
        roughness: 0.15,
        side: THREE.DoubleSide,
      }),
    );
    this.drops.position.z = 0.006;
    this.drops.renderOrder = 2;
    this.drops.visible = false;
    this.frame.add(this.drops);

    this.crackMat = new THREE.MeshBasicMaterial({
      map: crackTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    this.crack = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH), this.crackMat);
    this.crack.position.z = 0.003;
    this.crack.renderOrder = 3;
    this.crack.visible = false;
    this.frame.add(this.crack);

    const wiperGeo = mergeAll([
      box(0.018, REACH - 0.06, 0.012, 0, (REACH - 0.06) / 2, 0.03),
      box(0.03, REACH - 0.12, 0.022, 0, REACH / 2 + 0.03, 0.045),
      new THREE.CylinderGeometry(0.025, 0.025, 0.04, 10).rotateX(Math.PI / 2).translate(0, 0, 0.02),
    ]);
    this.wipers = new THREE.InstancedMesh(wiperGeo, mats.black, 2);
    this.wipers.frustumCulled = false;
    this.frame.add(this.wipers);
    this.setWiperAngle(PARK);
  }

  /** Mounts the board just behind the glass; the back face uses `back` so it reads as a box from inside. */
  addDestinationBoard(front: THREE.Material, back: THREE.Material): void {
    const h = BOARD_TOP - BOARD_BOTTOM;
    const board = new THREE.Mesh(new THREE.BoxGeometry(GW - 0.12, h, 0.03), [back, back, back, back, front, back]);
    board.position.set(0, (BOARD_TOP + BOARD_BOTTOM) / 2, -0.035);
    this.frame.add(board);
  }

  setCockpit(cockpit: boolean): void {
    // Seen from inside, the drops read better slightly fainter.
    (this.drops.material as THREE.MeshStandardMaterial).opacity = cockpit ? 0.85 : 1;
  }

  update(dt: number, rain: number, damage: number, speedKmh: number): void {
    const raining = rain > 0.05;
    if (raining || this.phase > 0) {
      this.phase += dt * Math.PI * 2 * (0.7 + rain * 0.9);
      if (this.phase >= Math.PI * 2) this.phase = raining ? this.phase - Math.PI * 2 : 0;
    }
    const angle = PARK - SWEEP * (0.5 - 0.5 * Math.cos(this.phase));
    this.setWiperAngle(angle);

    const crackAlpha = THREE.MathUtils.clamp((damage - 0.6) / 0.15, 0, 1) * 0.9;
    this.crack.visible = crackAlpha > 0.01;
    this.crackMat.opacity = crackAlpha;

    this.acc += dt;
    if (this.acc < DRAW_INTERVAL) return;
    const step = this.acc;
    this.acc = 0;
    if (rain > 0.02) this.wet = 1;
    else this.wet = Math.max(0, this.wet - step * 0.25);
    if (this.wet <= 0) {
      if (this.drops.visible) {
        this.rainCtx.clearRect(0, 0, RW, RH);
        this.rainTex.needsUpdate = true;
        this.drops.visible = false;
      }
      this.drawnAngle = angle;
      return;
    }
    this.drops.visible = true;
    const ctx = this.rainCtx;

    if (rain <= 0.02) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, step * 0.8)})`;
      ctx.fillRect(0, 0, RW, RH);
    }

    ctx.globalCompositeOperation = "source-over";
    this.spawnCarry += rain * 160 * step;
    const stretch = 1 + Math.min(Math.abs(speedKmh), 80) / 45;
    while (this.spawnCarry >= 1) {
      this.spawnCarry -= 1;
      const x = this.rand() * RW;
      const y = this.rand() * RH;
      const r = ((0.9 + this.rand() * 2.1) * RW) / 256;
      ctx.fillStyle = "rgba(205,222,238,0.55)";
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * stretch, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fillRect(x - r * 0.35, y - r * 0.5 * stretch, 1, 1);
    }

    // Wipe the sector each blade swept since the last draw.
    if (Math.abs(angle - this.drawnAngle) > 1e-3) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      const a0 = this.drawnAngle;
      const n = Math.ceil(Math.abs(angle - a0) / 0.05) + 1;
      for (const pv of PIVOTS) {
        ctx.beginPath();
        for (let i = 0; i <= n; i++) {
          const a = a0 + ((angle - a0) * i) / n;
          const ox = pv.x - Math.sin(a) * (REACH + 0.02);
          const oy = pv.y + Math.cos(a) * (REACH + 0.02);
          if (i === 0) ctx.moveTo(px(ox), py(oy));
          else ctx.lineTo(px(ox), py(oy));
        }
        for (let i = n; i >= 0; i--) {
          const a = a0 + ((angle - a0) * i) / n;
          ctx.lineTo(px(pv.x - Math.sin(a) * 0.1), py(pv.y + Math.cos(a) * 0.1));
        }
        ctx.closePath();
        ctx.fill();
      }
      this.drawnAngle = angle;
    }
    ctx.globalCompositeOperation = "source-over";
    this.rainTex.needsUpdate = true;
  }

  private setWiperAngle(angle: number): void {
    PIVOTS.forEach((pv, i) => {
      this.m.makeRotationZ(angle).setPosition(pv.x, pv.y, 0);
      this.wipers.setMatrixAt(i, this.m);
    });
    this.wipers.instanceMatrix.needsUpdate = true;
  }
}
