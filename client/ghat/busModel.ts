import * as THREE from "three";

/** Bus local frame: +z forward, +x is the bus's left (door side), origin on the ground between the axles. */
const BODY_FRONT = 5.2;
const BODY_REAR = -5.6;
const BODY_LEN = BODY_FRONT - BODY_REAR;
const BODY_W = 2.5;
const BODY_BOTTOM = 0.55;
const BODY_H = 2.5;
export const AXLE = 3.1;
export const WHEEL_R = 0.52;
export const DRIVER_EYE = new THREE.Vector3(-0.66, 2.32, 4.15);

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const CREAM = "#f3ead3";
const RED = "#d42a20";
const ORANGE = "#f39c12";
const TEAL = "#0f8c8f";
const MAROON = "#6f1d2a";

function sideTexture(doorSide: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 256);
  // Canvas x runs front→back on the door side, back→front on the driver side.
  const fx = (x: number) => (doorSide ? x : 1024 - x);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 1024, 12);
  const stripe = (y: number, h: number, col: string, lift: number) => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, y + lift);
    g.bezierCurveTo(300, y + lift, 520, y - lift, 1024, y - lift * 0.4);
    g.lineTo(1024, y - lift * 0.4 + h);
    g.bezierCurveTo(520, y - lift + h, 300, y + lift + h, 0, y + lift + h);
    g.fill();
  };
  stripe(118, 16, RED, doorSide ? 6 : -6);
  stripe(137, 9, ORANGE, doorSide ? 6 : -6);
  stripe(149, 6, TEAL, doorSide ? 6 : -6);
  g.fillStyle = MAROON;
  g.fillRect(0, 206, 1024, 50);
  g.fillStyle = "#e8c35a";
  g.fillRect(0, 204, 1024, 3);

  // Windows with chrome frames and tied-back curtains.
  const winTop = 20;
  const winBot = 104;
  const start = doorSide ? 150 : 40;
  const end = doorSide ? 1000 : 880;
  const n = 9;
  const w = (end - start) / n;
  const curtains = ["#c0392b", "#8e44ad", "#16a085", "#d35400", "#2c3e50"];
  for (let i = 0; i < n; i++) {
    const x0 = fx(start + i * w + 4);
    const x1 = fx(start + (i + 1) * w - 4);
    const lx = Math.min(x0, x1);
    const ww = Math.abs(x1 - x0);
    g.fillStyle = "#c9ced3";
    g.fillRect(lx - 3, winTop - 3, ww + 6, winBot - winTop + 6);
    const grad = g.createLinearGradient(lx, winTop, lx + ww, winBot);
    grad.addColorStop(0, "#1d2b38");
    grad.addColorStop(0.45, "#3d5568");
    grad.addColorStop(0.55, "#1a2632");
    grad.addColorStop(1, "#0e161d");
    g.fillStyle = grad;
    g.fillRect(lx, winTop, ww, winBot - winTop);
    g.fillStyle = curtains[i % curtains.length];
    g.fillRect(lx + 2, winTop + 2, 10, winBot - winTop - 4);
    g.fillRect(lx + ww - 12, winTop + 2, 10, winBot - winTop - 4);
    g.fillStyle = "#ffffff22";
    g.fillRect(lx, winTop + (winBot - winTop) * 0.45, ww, 3);
  }
  if (doorSide) {
    g.fillStyle = "#b7bcc0";
    g.fillRect(34, 16, 104, 236);
    g.fillStyle = "#16212b";
    g.fillRect(40, 22, 44, 120);
    g.fillRect(90, 22, 44, 120);
    g.fillStyle = MAROON;
    g.fillRect(40, 150, 94, 100);
    g.fillStyle = "#e8c35a";
    g.fillRect(86, 22, 3, 228);
  } else {
    g.fillStyle = "#c9ced3";
    g.fillRect(900, 14, 112, 100);
    g.fillStyle = "#1a2632";
    g.fillRect(906, 20, 100, 88);
  }
  g.font = "italic 800 46px 'Rajdhani', 'Arial Black', sans-serif";
  g.textBaseline = "middle";
  g.fillStyle = "#1c2a5c";
  g.textAlign = "center";
  g.fillText("GHAT EXPRESS", 560, 180);
  g.font = "600 22px 'Noto Sans Devanagari', 'Kohinoor Devanagari', sans-serif";
  g.fillStyle = RED;
  g.fillText("पहाड़ी एक्सप्रेस · हिमाचल", 560, 222);
  return tex(c);
}

function frontTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#111";
  g.fillRect(14, 4, 228, 20);
  const grad = g.createLinearGradient(0, 28, 256, 120);
  grad.addColorStop(0, "#22313f");
  grad.addColorStop(0.4, "#4b6478");
  grad.addColorStop(0.5, "#1c2834");
  grad.addColorStop(1, "#0d151c");
  g.fillStyle = grad;
  g.fillRect(8, 28, 240, 96);
  g.fillStyle = "#c9ced3";
  g.fillRect(126, 28, 4, 96);
  g.fillStyle = RED;
  g.fillRect(0, 128, 256, 10);
  g.fillStyle = ORANGE;
  g.fillRect(0, 140, 256, 5);
  g.fillStyle = "#9aa3a8";
  for (let i = 0; i < 6; i++) g.fillRect(70, 160 + i * 7, 116, 3);
  g.fillStyle = MAROON;
  g.fillRect(0, 206, 256, 50);
  g.font = "800 16px 'Rajdhani', sans-serif";
  g.fillStyle = "#1c2a5c";
  g.textAlign = "center";
  g.fillText("GHAT EXPRESS", 128, 156);
  return tex(c);
}

function rearTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#18232d";
  g.fillRect(28, 22, 200, 70);
  g.fillStyle = RED;
  g.fillRect(0, 100, 256, 8);
  g.font = "800 30px 'Rajdhani', 'Arial Black', sans-serif";
  const words: [string, string][] = [["HORN", "#d42a20"], ["OK", "#0f8c8f"], ["PLEASE", "#e67e22"]];
  let x = 34;
  g.textAlign = "left";
  for (const [w, col] of words) {
    g.fillStyle = col;
    g.fillText(w, x, 146);
    x += g.measureText(w).width + 8;
  }
  g.textAlign = "center";
  g.font = "600 15px 'Rajdhani', sans-serif";
  g.fillStyle = "#1c2a5c";
  g.fillText("USE DIPPER AT NIGHT", 128, 176);
  g.fillStyle = MAROON;
  g.fillRect(0, 206, 256, 50);
  g.font = "700 13px 'Rajdhani', sans-serif";
  g.fillStyle = "#e8c35a";
  g.fillText("HP 06 · 1947", 128, 232);
  return tex(c);
}

function boardTexture(text: string): THREE.CanvasTexture {
  const [c, g] = canvas(512, 64);
  g.fillStyle = "#0a0a0a";
  g.fillRect(0, 0, 512, 64);
  g.font = "700 40px 'Share Tech Mono', monospace";
  g.fillStyle = "#ffae2b";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "#ff8a00";
  g.shadowBlur = 10;
  g.fillText(text, 256, 34);
  return tex(c);
}

function dropsTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 3.2;
    const grad = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    grad.addColorStop(0, "rgba(255,255,255,0.85)");
    grad.addColorStop(0.6, "rgba(200,215,230,0.35)");
    grad.addColorStop(1, "rgba(120,140,160,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(x, y, r, r * 1.25, 0, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c);
}

type Plain = (color: number, rough?: number, metal?: number) => THREE.MeshStandardMaterial;

export class BusModel {
  root = new THREE.Group();
  body = new THREE.Group();
  interior = new THREE.Group();
  private steerPivots: THREE.Group[] = [];
  private wheels: THREE.Object3D[] = [];
  private headMat: THREE.MeshStandardMaterial;
  private tailMat: THREE.MeshStandardMaterial;
  private reverseMat: THREE.MeshStandardMaterial;
  private indL: THREE.MeshStandardMaterial;
  private indR: THREE.MeshStandardMaterial;
  private dashMat: THREE.MeshStandardMaterial;
  private boardMat: THREE.MeshBasicMaterial;
  private spots: THREE.SpotLight[] = [];
  private steeringWheel = new THREE.Group();
  private wipers: THREE.Group[] = [];
  private dropsMat: THREE.MeshBasicMaterial;
  private wipePhase = 0;
  private sinceWipe = 0;
  private lemon = new THREE.Group();

  constructor(shadows: boolean) {
    this.root.add(this.body);
    const side = (door: boolean) => new THREE.MeshStandardMaterial({ map: sideTexture(door), roughness: 0.45, metalness: 0.1 });
    const plain: Plain = (color, rough = 0.6, metal = 0.1) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    const roof = plain(0xf4f1ea, 0.5);
    const under = plain(0x1a1a1a, 0.9);
    const bodyMats = [
      side(true), side(false), roof, under,
      new THREE.MeshStandardMaterial({ map: frontTexture(), roughness: 0.35, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ map: rearTexture(), roughness: 0.45, metalness: 0.1 }),
    ];
    const shell = new THREE.Mesh(new THREE.BoxGeometry(BODY_W, BODY_H, BODY_LEN), bodyMats);
    shell.position.set(0, BODY_BOTTOM + BODY_H / 2, (BODY_FRONT + BODY_REAR) / 2);
    shell.castShadow = shadows;
    this.body.add(shell);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(BODY_W - 0.12, 0.14, BODY_LEN - 0.3), roof);
    cap.position.set(0, BODY_BOTTOM + BODY_H + 0.07, shell.position.z);
    this.body.add(cap);

    const black = plain(0x151515, 0.8);
    const chrome = plain(0xd5d9dc, 0.25, 0.9);
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(BODY_W + 0.06, 0.28, 0.22), black);
    bumperF.position.set(0, 0.62, BODY_FRONT + 0.08);
    const bumperR = bumperF.clone();
    bumperR.position.z = BODY_REAR - 0.08;
    this.body.add(bumperF, bumperR);

    this.headMat = new THREE.MeshStandardMaterial({ color: 0xfaf6e8, emissive: 0xfff2c8, emissiveIntensity: 0.2, roughness: 0.2 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0805, emissive: 0xff1a0a, emissiveIntensity: 0.15 });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xffffff, emissiveIntensity: 0 });
    this.indL = new THREE.MeshStandardMaterial({ color: 0x7a4a00, emissive: 0xff9a00, emissiveIntensity: 0 });
    this.indR = this.indL.clone();
    const lamp = new THREE.CircleGeometry(0.14, 20);
    const rimGeo = new THREE.RingGeometry(0.14, 0.18, 20);
    for (const sx of [1, -1]) {
      for (const dx of [0, 0.34]) {
        const l = new THREE.Mesh(lamp, this.headMat);
        l.position.set(sx * (0.72 + dx), 0.98, BODY_FRONT + 0.012);
        const rim = new THREE.Mesh(rimGeo, chrome);
        rim.position.copy(l.position);
        this.body.add(l, rim);
      }
      const ind = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.04), sx > 0 ? this.indL : this.indR);
      ind.position.set(sx * 1.12, 1.2, BODY_FRONT + 0.02);
      const indBack = ind.clone();
      indBack.position.set(sx * 1.08, 1.32, BODY_REAR - 0.02);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.04), this.tailMat);
      tail.position.set(sx * 1.05, 0.98, BODY_REAR - 0.02);
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), this.reverseMat);
      rev.position.set(sx * 0.78, 0.92, BODY_REAR - 0.02);
      this.body.add(ind, indBack, tail, rev);

      const spot = new THREE.SpotLight(0xfff1d0, 0, 110, 0.5, 0.55, 1.2);
      spot.position.set(sx * 0.85, 1.0, BODY_FRONT + 0.1);
      spot.target.position.set(sx * 0.9, -1.2, BODY_FRONT + 30);
      this.body.add(spot, spot.target);
      this.spots.push(spot);
    }

    this.boardMat = new THREE.MeshBasicMaterial({ map: boardTexture("SHIMLA · शिमला") });
    this.boardMat.color.setScalar(1.4);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.22), this.boardMat);
    board.position.set(0, BODY_BOTTOM + BODY_H - 0.13, BODY_FRONT + 0.012);
    this.body.add(board);

    // Wheels: steerable fronts, dual rears.
    const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.3, 22);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.32, 12);
    hubGeo.rotateZ(Math.PI / 2);
    const tire = plain(0x1b1b1b, 0.95);
    const hub = plain(0xb8bcc0, 0.35, 0.7);
    const nutGeo = new THREE.BoxGeometry(0.34, 0.05, 0.05);
    const makeWheel = (dual: number) => {
      const w = new THREE.Group();
      const t = new THREE.Mesh(tireGeo, tire);
      t.castShadow = shadows;
      w.add(t, new THREE.Mesh(hubGeo, hub));
      for (let i = 0; i < 3; i++) {
        const n = new THREE.Mesh(nutGeo, black);
        n.rotation.x = (i * Math.PI) / 3;
        w.add(n);
      }
      if (dual) {
        const t2 = new THREE.Mesh(tireGeo, tire);
        t2.position.x = dual * 0.32;
        w.add(t2);
      }
      return w;
    };
    for (const sx of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 1.0, WHEEL_R, AXLE);
      const fw = makeWheel(0);
      pivot.add(fw);
      this.root.add(pivot);
      this.steerPivots.push(pivot);
      this.wheels.push(fw);
      const rw = makeWheel(-sx);
      rw.position.set(sx * 1.02, WHEEL_R, -AXLE);
      this.root.add(rw);
      this.wheels.push(rw);
      for (const z of [AXLE - 0.75, -AXLE - 0.75]) {
        const flap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.03), black);
        flap.position.set(sx * 1.0, 0.45, z);
        this.body.add(flap);
      }
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.04), black);
      arm.position.set(sx * 1.42, 2.55, BODY_FRONT + 0.2);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.24), black);
      mirror.position.set(sx * 1.62, 2.35, BODY_FRONT + 0.26);
      this.body.add(arm, mirror);
    }

    // Roof carrier with luggage, a spare tyre and a rear ladder.
    const rail = plain(0x8f969b, 0.4, 0.8);
    for (const sx of [1, -1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 7.6), rail);
      r.position.set(sx * 1.12, BODY_BOTTOM + BODY_H + 0.2, -1.2);
      this.body.add(r);
    }
    const luggage: [number, number, number, number, number, number, number][] = [
      [0.4, 0.55, 1.1, 1.0, 0x1f5fbf, 0.3, 0],
      [-0.45, 0.45, 0.9, 0.9, 0xb03a2e, -1.0, 0.1],
      [0.35, 0.4, 1.3, 0.8, 0xd8c8a0, -2.4, -0.1],
      [-0.4, 0.6, 1.0, 1.2, 0x2e8b57, -3.6, 0.05],
      [0.45, 0.35, 0.8, 0.8, 0xe67e22, -4.4, 0],
    ];
    for (const [x, h, w, d, col, z, ry] of luggage) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), plain(col, 0.95));
      b.position.set(x, BODY_BOTTOM + BODY_H + 0.14 + h / 2, z);
      b.rotation.y = ry;
      b.castShadow = shadows;
      this.body.add(b);
    }
    const spare = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.14, 8, 18), tire);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, BODY_BOTTOM + BODY_H + 0.28, 1.1);
    this.body.add(spare);
    for (let i = 0; i < 2; i++) {
      const lr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.4, 0.04), rail);
      lr.position.set(-0.75 - i * 0.4, BODY_BOTTOM + 1.6, BODY_REAR - 0.06);
      this.body.add(lr);
    }
    for (let i = 0; i < 7; i++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.03), rail);
      rung.position.set(-0.95, BODY_BOTTOM + 0.6 + i * 0.32, BODY_REAR - 0.06);
      this.body.add(rung);
    }

    // Nimbu-mirchi charm under the front bumper.
    const lemon = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), plain(0xf1d32a, 0.6));
    lemon.position.y = -0.18;
    this.lemon.add(lemon);
    const chilliMat = plain(0x2e8b2e, 0.6);
    for (let i = 0; i < 3; i++) {
      const ch = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.14, 6), chilliMat);
      ch.position.set((i - 1) * 0.03, -0.3, 0);
      ch.rotation.x = Math.PI;
      this.lemon.add(ch);
    }
    const thread = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.3, 0.006), black);
    thread.position.y = -0.1;
    this.lemon.add(thread);
    this.lemon.position.set(0, 0.48, BODY_FRONT + 0.2);
    this.body.add(this.lemon);

    for (const px of [-0.62, 0.52]) {
      const pivot = new THREE.Group();
      pivot.position.set(px, 2.0, BODY_FRONT + 0.03);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.85, 0.03), black);
      blade.position.y = 0.42;
      pivot.add(blade);
      pivot.rotation.z = -1.35;
      this.body.add(pivot);
      this.wipers.push(pivot);
    }

    this.dashMat = new THREE.MeshStandardMaterial({ color: 0x222233, emissive: 0x7fd4ff, emissiveIntensity: 0.25 });
    this.dropsMat = new THREE.MeshBasicMaterial({ map: dropsTexture(), transparent: true, opacity: 0, depthWrite: false });
    this.buildInterior(plain, chrome);
    this.interior.visible = false;
    this.body.add(this.interior);
  }

  private buildInterior(plain: Plain, chrome: THREE.Material) {
    const it = this.interior;
    const frame = plain(0x2a2d31, 0.7);
    const panel = plain(0xe8e1cf, 0.8);
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.32, 0.7), plain(0x3b2f2a, 0.9));
    dash.position.set(0, 1.78, 4.82);
    // A fringed carpet on the dashboard, as on every proud hill bus.
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.02, 0.66), plain(0x8b1e2d, 1));
    carpet.position.set(0, 1.95, 4.82);
    it.add(dash, carpet);
    const fringe = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 4), plain(0xe0b040, 0.6, 0.3), 48);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 48; i++) {
      m.makeTranslation(-1.15 + i * 0.049, 1.9, 4.47);
      fringe.setMatrixAt(i, m);
    }
    it.add(fringe);

    const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.08), frame);
    cluster.position.set(-0.66, 2.0, 4.62);
    cluster.rotation.x = -0.35;
    it.add(cluster);
    for (const dx of [-0.16, 0.16]) {
      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.075, 20), this.dashMat);
      dial.position.set(-0.66 + dx, 2.01, 4.58);
      dial.rotation.set(-0.35 + Math.PI, Math.PI, 0);
      it.add(dial);
    }

    const wheelMat = plain(0x111111, 0.6);
    this.steeringWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.025, 8, 28), wheelMat));
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.26, 0.02), wheelMat);
      spoke.position.y = -0.13;
      const g = new THREE.Group();
      g.rotation.z = (i * Math.PI * 2) / 3 + Math.PI;
      g.add(spoke);
      this.steeringWheel.add(g);
    }
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12), chrome);
    hubCap.rotation.x = Math.PI / 2;
    this.steeringWheel.add(hubCap);
    const column = new THREE.Group();
    column.position.set(-0.66, 1.98, 4.42);
    column.rotation.x = -1.05;
    column.add(this.steeringWheel);
    it.add(column);

    const zf = BODY_FRONT - 0.04;
    for (const x of [-1.2, 1.2]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.2, 0.12), frame);
      p.position.set(x, 2.45, zf);
      it.add(p);
    }
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.1, 0.05), frame);
    mid.position.set(0, 2.45, zf);
    const header = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.22, 0.12), frame);
    header.position.set(0, 3.0, zf);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.08, 0.12), frame);
    sill.position.set(0, 1.92, zf);
    it.add(mid, header, sill);
    const lining = new THREE.Mesh(new THREE.PlaneGeometry(2.48, 6), panel);
    lining.rotation.x = Math.PI / 2;
    lining.position.set(0, 3.04, 2.2);
    it.add(lining);
    for (const sx of [1, -1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4), panel);
      wall.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      wall.position.set(sx * 1.22, 1.25, 2.2);
      it.add(wall);
      for (let i = 0; i < 5; i++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.1), frame);
        post.position.set(sx * 1.2, 2.45, 4.2 - i * 1.1);
        it.add(post);
      }
    }
    const seatMat = plain(0x4a2c5e, 0.95);
    for (let r = 0; r < 4; r++) {
      for (const sx of [0.7, -0.7]) {
        if (r === 0 && sx < 0) continue;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.12), seatMat);
        seat.position.set(sx, 1.45, 3.2 - r * 0.9);
        it.add(seat);
      }
    }

    // Marigold garland across the windscreen.
    const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 6, 5), plain(0xffffff, 0.9), 44);
    const c = new THREE.Color();
    for (let i = 0; i < 44; i++) {
      const t = i / 43;
      m.makeTranslation(-1.1 + t * 2.2, 2.9 - Math.sin(t * Math.PI) * 0.16, zf - 0.1);
      beads.setMatrixAt(i, m);
      beads.setColorAt(i, c.set(i % 3 === 0 ? 0xffd21a : 0xff8a12));
    }
    it.add(beads);

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.02), this.dropsMat);
    glass.position.set(0, 2.45, zf - 0.08);
    glass.rotation.y = Math.PI;
    it.add(glass);
  }

  setCockpit(on: boolean) {
    this.interior.visible = on;
    this.lemon.visible = !on;
  }

  update(o: {
    dt: number; steer: number; speed: number; lights: boolean; braking: boolean; reversing: boolean;
    indicator: number; time: number; rain: number; night: number;
  }) {
    for (const p of this.steerPivots) p.rotation.y = o.steer;
    const spin = (o.speed * o.dt) / WHEEL_R;
    for (const w of this.wheels) w.rotation.x += spin;
    this.steeringWheel.rotation.z = -o.steer * 7;

    this.headMat.emissiveIntensity = o.lights ? 4 : 0.15;
    for (const s of this.spots) s.intensity = o.lights ? 70 : 0;
    this.tailMat.emissiveIntensity = (o.braking ? 3.2 : 0) + (o.lights ? 0.9 : 0.12);
    this.reverseMat.emissiveIntensity = o.reversing ? 2.5 : 0;
    const blink = Math.floor(o.time * 2.6) % 2 === 0 ? 3 : 0;
    this.indL.emissiveIntensity = o.indicator === 1 || o.indicator === 2 ? blink : 0;
    this.indR.emissiveIntensity = o.indicator === -1 || o.indicator === 2 ? blink : 0;
    this.dashMat.emissiveIntensity = 0.15 + o.night * 0.9;
    this.boardMat.color.setScalar(1 + o.night * 1.2);

    // Wipers sweep while it rains; drops build up between passes.
    if (o.rain > 0.05) {
      this.wipePhase += o.dt * 1.7;
      const a = -1.35 + (1 - Math.cos(this.wipePhase * Math.PI)) * 0.62;
      for (const w of this.wipers) w.rotation.z = a;
      if (Math.cos(this.wipePhase * Math.PI) < -0.98) this.sinceWipe = 0;
    } else {
      for (const w of this.wipers) w.rotation.z += (-1.35 - w.rotation.z) * Math.min(1, o.dt * 3);
    }
    this.sinceWipe += o.dt;
    this.dropsMat.opacity = o.rain * Math.min(0.85, 0.15 + this.sinceWipe * 0.6);
    this.lemon.rotation.z = Math.sin(o.time * 3) * 0.15 - o.speed * 0.004;
  }

  dispose() {
    disposeTree(this.root);
  }
}

export function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
}
