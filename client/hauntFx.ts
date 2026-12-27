import * as THREE from "three";

function silhouetteTex() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(22, 0, 20, 28);
  g.fillRect(14, 28, 36, 50);
  g.fillRect(10, 78, 14, 50);
  g.fillRect(40, 78, 14, 50);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** Blood pool on floor (optional, cheap). */
export function addBloodDecal(scene: THREE.Scene, x: number, z: number, decals: THREE.Mesh[], max = 12) {
  if (decals.length >= max) {
    const old = decals.shift()!;
    scene.remove(old);
    old.geometry.dispose();
    (old.material as THREE.Material).dispose();
  }
  const geo = new THREE.CircleGeometry(0.35 + Math.random() * 0.25, 10);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x4a0808,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.03, z);
  mesh.scale.set(1 + Math.random() * 0.4, 1, 0.7 + Math.random() * 0.5);
  mesh.renderOrder = 2;
  scene.add(mesh);
  decals.push(mesh);
}

export class HauntFx {
  private silhouettes: THREE.Sprite[] = [];
  private nextSilhouette = 0;
  private grainEl: HTMLDivElement | null = null;

  constructor(private scene: THREE.Scene, canvas: HTMLCanvasElement) {
    const tex = silhouetteTex();
    const mat = new THREE.SpriteMaterial({ map: tex, color: 0x0a0a0a, transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(mat.clone());
      s.scale.set(0.9, 1.8, 1);
      s.visible = false;
      scene.add(s);
      this.silhouettes.push(s);
    }
    const host = canvas.parentElement ?? document.body;
    if (!host.querySelector(".film-grain")) {
      const grain = document.createElement("div");
      grain.className = "film-grain";
      host.appendChild(grain);
      this.grainEl = grain;
    }
  }

  setNight(night: boolean) {
    if (this.grainEl) this.grainEl.style.opacity = night ? "0.35" : "0.12";
  }

  update(now: number, eye: THREE.Vector3, floor: number, playing: boolean) {
    if (!playing || now < this.nextSilhouette) return;
    if (Math.random() > 0.992) {
      this.nextSilhouette = now + 12000 + Math.random() * 20000;
      const s = this.silhouettes[Math.floor(Math.random() * this.silhouettes.length)];
      const angle = Math.random() * Math.PI * 2;
      const dist = 14 + Math.random() * 8;
      s.position.set(eye.x + Math.cos(angle) * dist, 1.4 + floor * 0, eye.z + Math.sin(angle) * dist);
      s.material.opacity = 0.15 + Math.random() * 0.2;
      s.visible = true;
      setTimeout(() => {
        s.material.opacity = 0;
        s.visible = false;
      }, 400 + Math.random() * 600);
    }
  }

  dispose() {
    for (const s of this.silhouettes) {
      s.material.map?.dispose();
      s.material.dispose();
      this.scene.remove(s);
    }
    this.grainEl?.remove();
  }
}