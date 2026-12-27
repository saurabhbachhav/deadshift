// Every surface is drawn on a canvas at load, so the game ships no image files.
import * as THREE from "three";

export const GROUND_FLOOR = 4.4;
export const FLOOR = 3.6;

type Draw = (g: CanvasRenderingContext2D) => void;

function texture(w: number, h: number, draw: Draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function rect(g: CanvasRenderingContext2D, color: string | CanvasGradient, x: number, y: number, w: number, h: number) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

function speckle(g: CanvasRenderingContext2D, size: number, count: number, alpha: number, dot = 2) {
  for (let i = 0; i < count; i++) {
    rect(g, Math.random() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha * 0.6})`,
      Math.random() * size, Math.random() * size, dot, dot);
  }
}

/** Rain streaks and soot, heaviest under ledges. */
function weather(g: CanvasRenderingContext2D, w: number, h: number, count: number) {
  for (let i = 0; i < count; i++) {
    const len = 30 + Math.random() * 160;
    const y = Math.random() * h;
    const fade = g.createLinearGradient(0, y, 0, y + len);
    fade.addColorStop(0, "rgba(50,38,25,.16)");
    fade.addColorStop(1, "rgba(50,38,25,0)");
    rect(g, fade, Math.random() * w, y, 2 + Math.random() * 10, len);
  }
}

// ---- Facades. Each returns the surface plus a matching map of what is lit from inside. ----

/** 4 bays by 4 floors. */
export function upperFloors(style: "colonial" | "concrete" | "glass") {
  const S = 256;
  const lit = Array.from({ length: 16 }, () => Math.random() < 0.26);
  const cells = (fn: (x: number, y: number, on: boolean) => void) =>
    lit.forEach((on, i) => fn((i % 4) * S, Math.floor(i / 4) * S, on));
  const pane = { colonial: [80, 52, 96, 156], concrete: [40, 66, 176, 118], glass: [6, 40, 244, 176] }[style];
  const [px, py, pw, ph] = pane;

  const map = texture(1024, 1024, (g) => {
    rect(g, { colonial: "#e9e2d2", concrete: "#c9bda9", glass: "#8f9896" }[style], 0, 0, 1024, 1024);
    speckle(g, 1024, 9000, 0.05, 3);
    cells((x, y) => {
      if (style === "colonial") {
        rect(g, "#d5cbb7", x, y, 14, S); // pilasters
        rect(g, "#f6f1e4", x + 14, y, 5, S);
        rect(g, "#d5cbb7", x + S - 14, y, 14, S);
        rect(g, "#f8f3e7", x + px - 14, y + py - 16, pw + 28, 14); // hood
        rect(g, "rgba(60,45,30,.35)", x + px - 14, y + py - 2, pw + 28, 6);
        rect(g, "#f3ecdc", x + px - 9, y + py, pw + 18, ph + 8);
        rect(g, "#cfc4ae", x + px - 14, y + py + ph + 8, pw + 28, 9);
        rect(g, "#f4eee0", x, y + S - 16, S, 10); // string course
        rect(g, "rgba(60,45,30,.4)", x, y + S - 6, S, 6);
      }
      if (style === "concrete") {
        rect(g, "#a89a85", x, y + S - 26, S, 26);
        rect(g, "rgba(30,22,14,.4)", x, y, S, 8);
        rect(g, "#b5a893", x + px - 8, y + py - 22, pw + 16, 14); // sunshade
        rect(g, "rgba(30,22,14,.45)", x + px - 8, y + py - 8, pw + 16, 8);
      }
      const sky = g.createLinearGradient(0, y + py, 0, y + py + ph);
      sky.addColorStop(0, style === "glass" ? "#6d7f8c" : "#4a5760");
      sky.addColorStop(1, "#1d2529");
      rect(g, sky, x + px, y + py, pw, ph);
      g.fillStyle = "rgba(255,210,170,.1)";
      g.beginPath();
      g.moveTo(x + px, y + py + ph);
      g.lineTo(x + px + pw * 0.6, y + py);
      g.lineTo(x + px + pw, y + py);
      g.lineTo(x + px + pw * 0.4, y + py + ph);
      g.fill();
      const bar = style === "glass" ? "#3b4346" : "#6b5a45";
      const splits = style === "colonial" ? 2 : 3;
      for (let i = 0; i <= splits; i++) rect(g, bar, x + px + (pw * i) / splits - 2, y + py, 5, ph);
      for (const t of [0, 0.32, 1]) rect(g, bar, x + px, y + py + ph * t - 2, pw, 5);
      if (style !== "glass" && (x / S + y / S) % 3 === 0) {
        rect(g, "#d9d6cd", x + S - 62, y + py + ph - 12, 46, 34); // window AC
        rect(g, "#8d8b85", x + S - 56, y + py + ph - 6, 26, 22);
      }
    });
    weather(g, 1024, 1024, style === "glass" ? 40 : 200);
  });
  const glow = texture(1024, 1024, (g) => {
    rect(g, "#141821", 0, 0, 1024, 1024); // faint moonlight on the wall
    cells((x, y, on) => {
      if (!on) return;
      const warm = g.createLinearGradient(0, y + py, 0, y + py + ph);
      warm.addColorStop(0, "#ffcf87");
      warm.addColorStop(1, "#8a5423");
      rect(g, warm, x + px + 4, y + py + 4, pw - 8, ph - 8);
      rect(g, "#000", x + px + pw / 2 - 2, y + py, 5, ph);
      rect(g, "#000", x + px, y + py + ph * 0.32 - 2, pw, 5);
    });
  });
  return { map, glow };
}

const SHOPS: [string, string, string][] = [
  ["CHAI & SAMOSA", "#7a1d14", "#ffdf9a"], ["BOOKS", "#173a2c", "#f3e8c8"], ["TAILORS", "#1d2a4d", "#f0d9a0"],
  ["SWEET HOUSE", "#8a4b0c", "#fff0c4"], ["OPTICIANS", "#0f4a55", "#e8fbff"], ["SHOES", "#2b2b2b", "#ff9f6b"],
  ["PHARMACY", "#0c5a34", "#ffffff"], ["CAFE", "#3a2114", "#ffd7a1"],
];

/** 8 bays of white colonnade with shops behind, like the real arcades. */
export function shopfronts() {
  const [W, H, B] = [2048, 288, 256];
  const open = SHOPS.map(() => Math.random() < 0.55);
  const map = texture(W, H, (g) => {
    rect(g, "#e6dfce", 0, 0, W, H);
    SHOPS.forEach(([name, bg, fg], i) => {
      const x = i * B;
      rect(g, "#241d18", x + 30, 40, B - 60, H - 40);
      rect(g, bg, x + 38, 58, B - 76, 42);
      g.fillStyle = fg;
      g.font = "bold 25px Georgia, serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(name, x + B / 2, 80, B - 92);
      if (open[i]) {
        rect(g, "#5d4a33", x + 42, 112, B - 84, H - 130);
        for (let k = 0; k < 14; k++) {
          rect(g, `hsl(${(k * 47 + i * 30) % 360} 35% 42%)`, x + 48 + (k % 7) * 23, 130 + Math.floor(k / 7) * 48, 17, 34);
        }
        rect(g, "#2f261d", x + B / 2 - 3, 112, 6, H - 130);
      } else {
        for (let y = 108; y < H - 8; y += 8) {
          rect(g, "#7d8184", x + 42, y, B - 84, 6);
          rect(g, "#4e5255", x + 42, y + 6, B - 84, 2);
        }
      }
      rect(g, "rgba(0,0,0,.35)", x + 30, 40, B - 60, 14);
      // Column at each bay edge, shaded to look round.
      for (const cx of [x, x + B - 28]) {
        const round = g.createLinearGradient(cx, 0, cx + 28, 0);
        round.addColorStop(0, "#c9bfaa");
        round.addColorStop(0.4, "#fbf7ec");
        round.addColorStop(1, "#a99e88");
        rect(g, round, cx, 34, 28, H - 34);
        rect(g, "#f6f0e2", cx - 3, 34, 34, 12);
        rect(g, "#b9ae98", cx - 3, H - 18, 34, 18);
      }
    });
    rect(g, "#f7f2e6", 0, 0, W, 12);
    rect(g, "rgba(60,45,30,.4)", 0, 12, W, 5);
    rect(g, "rgba(60,45,30,.25)", 0, 30, W, 4);
    weather(g, W, H, 160);
    const grime = g.createLinearGradient(0, H - 60, 0, H);
    grime.addColorStop(0, "rgba(40,28,18,0)");
    grime.addColorStop(1, "rgba(40,28,18,.5)");
    rect(g, grime, 0, H - 60, W, 60);
  });
  const glow = texture(W, H, (g) => {
    rect(g, "#12151c", 0, 0, W, H);
    SHOPS.forEach(([name, , fg], i) => {
      if (!open[i]) return;
      const x = i * B;
      const warm = g.createLinearGradient(0, 112, 0, H);
      warm.addColorStop(0, "#c98f4a");
      warm.addColorStop(1, "#3a2410");
      rect(g, warm, x + 42, 112, B - 84, H - 130);
      g.fillStyle = fg;
      g.font = "bold 25px Georgia, serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(name, x + B / 2, 80, B - 92);
    });
  });
  return { map, glow };
}

// ---- Ground ----

export const asphalt = () => texture(512, 512, (g) => {
  rect(g, "#4a4745", 0, 0, 512, 512);
  speckle(g, 512, 16000, 0.13);
  g.strokeStyle = "rgba(20,18,17,.6)";
  g.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) {
    let [x, y] = [Math.random() * 512, Math.random() * 512];
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 9; k++) g.lineTo((x += (Math.random() - 0.5) * 60), (y += Math.random() * 34));
    g.stroke();
  }
  for (let i = 0; i < 4; i++) rect(g, "rgba(24,22,21,.28)", Math.random() * 420, Math.random() * 440, 50 + Math.random() * 60, 30 + Math.random() * 40);
});

export const paving = () => texture(256, 256, (g) => {
  rect(g, "#b9ada0", 0, 0, 256, 256);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = 160 + Math.random() * 34;
      rect(g, `rgb(${v + 14},${v + 2},${v - 12})`, x * 64 + 1, y * 64 + 1, 62, 62);
    }
  }
  speckle(g, 256, 3500, 0.09);
});

export const grass = () => texture(256, 256, (g) => {
  rect(g, "#5b6b34", 0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    rect(g, `hsl(${66 + Math.random() * 26} ${28 + Math.random() * 18}% ${20 + Math.random() * 22}%)`,
      Math.random() * 256, Math.random() * 256, 1.5, 3 + Math.random() * 4);
  }
});

export const stain = () => texture(128, 128, (g) => {
  g.fillStyle = "#3d0707";
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.28;
    const d = Math.random() * 46;
    g.beginPath();
    g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 18 - d * 0.32, 0, 6.28);
    g.fill();
  }
});

// ---- Inside the building ----

export const carpet = () => texture(256, 256, (g) => {
  for (const [x, y, c] of [[0, 0, "#8c8c8c"], [128, 0, "#7c7c7c"], [0, 128, "#7c7c7c"], [128, 128, "#8c8c8c"]] as const) rect(g, c, x, y, 128, 128);
  speckle(g, 256, 6000, 0.16);
});

export const tiles = () => texture(512, 512, (g) => {
  rect(g, "#55524d", 0, 0, 512, 512);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = 150 + Math.random() * 34;
      rect(g, `rgb(${v},${v},${v - 6})`, x * 128 + 2, y * 128 + 2, 124, 124);
    }
  }
  speckle(g, 512, 7000, 0.07);
  for (let i = 0; i < 7; i++) rect(g, "rgba(30,20,12,.16)", Math.random() * 440, Math.random() * 440, 40 + Math.random() * 90, 20 + Math.random() * 60);
});

export const concrete = () => texture(512, 512, (g) => {
  rect(g, "#8b8987", 0, 0, 512, 512);
  speckle(g, 512, 14000, 0.1);
  for (let i = 0; i < 12; i++) rect(g, "rgba(20,18,16,.12)", Math.random() * 420, Math.random() * 420, 60 + Math.random() * 120, 40 + Math.random() * 90);
});

export const wood = () => texture(512, 512, (g) => {
  for (let y = 0; y < 8; y++) {
    const start = Math.random() * 512;
    for (let k = 0; k < 3; k++) {
      const v = 120 + Math.random() * 50;
      rect(g, `rgb(${v + 20},${v},${v - 26})`, ((start + k * 171) % 512) - 171, y * 64, 342, 62);
    }
    rect(g, "#2a1f15", 0, y * 64 + 62, 512, 2);
  }
  for (let i = 0; i < 500; i++) rect(g, "rgba(40,24,10,.14)", Math.random() * 512, Math.random() * 512, 30 + Math.random() * 80, 1);
});

export const ceilingTiles = () => texture(128, 128, (g) => {
  rect(g, "#8a8d86", 0, 0, 128, 128);
  speckle(g, 128, 700, 0.12);
  g.strokeStyle = "#3c3f3c";
  g.lineWidth = 4;
  g.strokeRect(0, 0, 128, 128);
  rect(g, "rgba(70,45,15,.22)", 20 + Math.random() * 40, 30, 46, 38);
});

/** One square metre of wall, three metres tall, with a stripe in the company's colour. */
export const wallPaint = (base: string, accent: string) => texture(128, 384, (g) => {
  rect(g, base, 0, 0, 128, 384);
  speckle(g, 384, 2500, 0.05);
  rect(g, accent, 0, 230, 128, 18);
  rect(g, "rgba(0,0,0,.28)", 0, 248, 128, 136);
  rect(g, "#1c1a18", 0, 366, 128, 18);
  const grime = g.createLinearGradient(0, 0, 0, 384);
  grime.addColorStop(0, "rgba(20,16,8,.5)");
  grime.addColorStop(0.3, "rgba(20,16,8,0)");
  grime.addColorStop(1, "rgba(0,0,0,.45)");
  rect(g, grime, 0, 0, 128, 384);
});

export const books = () => texture(256, 512, (g) => {
  rect(g, "#2c1e13", 0, 0, 256, 512);
  for (let y = 0; y < 5; y++) {
    rect(g, "#120c08", 8, y * 102 + 8, 240, 90);
    let x = 10;
    while (x < 236) {
      const w = 8 + Math.random() * 14;
      const h = 58 + Math.random() * 26;
      if (Math.random() < 0.88) rect(g, `hsl(${[8, 28, 110, 215, 40][Math.floor(Math.random() * 5)]} 32% ${18 + Math.random() * 18}%)`, x, y * 102 + 98 - h, w, h);
      x += w + 1;
    }
  }
});

export const servers = () => texture(256, 512, (g) => {
  rect(g, "#101316", 0, 0, 256, 512);
  for (let y = 10; y < 500; y += 24) {
    rect(g, "#23292e", 12, y, 232, 18);
    for (let x = 20; x < 90; x += 9) if (Math.random() < 0.6) rect(g, Math.random() < 0.8 ? "#3dff8a" : "#ff5a3d", x, y + 7, 4, 4);
  }
});

export const label = (words: string, bg: string, fg: string) => texture(1024, 160, (g) => {
  rect(g, bg, 0, 0, 1024, 160);
  g.strokeStyle = fg;
  g.lineWidth = 5;
  g.strokeRect(10, 10, 1004, 140);
  g.fillStyle = fg;
  g.font = "bold 92px 'Arial Narrow', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(words, 512, 84, 960);
});

/** Big painted floor number with the storey name, for walls beside the stairs. */
export const floorPlate = (glyph: string, title: string, company: string, accent: string) => texture(512, 640, (g) => {
  rect(g, "#0d0f12", 0, 0, 512, 640);
  rect(g, accent, 0, 0, 512, 22);
  rect(g, accent, 0, 618, 512, 22);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = accent;
  g.font = "bold 400px 'Arial Narrow', Arial, sans-serif";
  g.fillText(glyph, 256, 250, 470);
  g.fillStyle = "#f2efe6";
  g.font = "bold 64px 'Arial Narrow', Arial, sans-serif";
  g.fillText(title, 256, 492, 470);
  g.fillStyle = "#b9b4a8";
  g.font = "bold 40px 'Arial Narrow', Arial, sans-serif";
  g.fillText(company.toUpperCase(), 256, 568, 480);
  speckle(g, 640, 1800, 0.06);
});

/** Two-line glowing stair sign: arrow + floor on top, storey name below. */
export const stairSign = (top: string, bottom: string, accent: string) => texture(1024, 320, (g) => {
  rect(g, "#06180e", 0, 0, 1024, 320);
  g.strokeStyle = "#8dffb9";
  g.lineWidth = 8;
  g.strokeRect(12, 12, 1000, 296);
  rect(g, accent, 24, 214, 976, 6);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#b8ffd0";
  g.font = "bold 132px 'Arial Narrow', Arial, sans-serif";
  g.fillText(top, 512, 120, 960);
  g.fillStyle = accent;
  g.font = "bold 58px 'Arial Narrow', Arial, sans-serif";
  g.fillText(bottom.toUpperCase(), 512, 262, 960);
});

function smear(g: CanvasRenderingContext2D, x: number, y: number) {
  for (let i = 0; i < 8; i++) rect(g, "rgba(84,8,8,.8)", x + i * 7, y + ((i * 37) % 30), 5, 50 + ((i * 53) % 80));
}

export const stairDoor = () => texture(256, 384, (g) => {
  rect(g, "#2a2d2f", 0, 0, 256, 384);
  rect(g, "#5b6f64", 14, 14, 228, 370);
  rect(g, "#12181a", 150, 60, 56, 120);
  rect(g, "#8d9a92", 28, 214, 200, 12);
  speckle(g, 384, 2500, 0.08);
  smear(g, 60, 230);
});

export const exitDoor = () => texture(384, 384, (g) => {
  rect(g, "#23272a", 0, 0, 384, 384);
  for (const x of [12, 196]) {
    rect(g, "#6b2a22", x, 12, 176, 372);
    rect(g, "#a8aca9", x + 14, 206, 148, 14);
  }
  g.strokeStyle = "#8c9296";
  g.lineWidth = 9;
  for (let x = 110; x < 280; x += 22) {
    g.beginPath();
    g.ellipse(x, 214, 14, 8, 0.4, 0, 6.28);
    g.stroke();
  }
  speckle(g, 384, 3000, 0.09);
  smear(g, 210, 250);
});

export const fuseBox = () => texture(256, 288, (g) => {
  rect(g, "#4e565a", 0, 0, 256, 288);
  rect(g, "#1c2023", 16, 16, 224, 256);
  for (let i = 0; i < 6; i++) {
    const [x, y] = [34 + (i % 3) * 66, 34 + Math.floor(i / 3) * 70];
    rect(g, "#394045", x, y, 54, 56);
    rect(g, "#c7432f", x + 20, y + 8, 14, 24);
  }
  rect(g, "#e2b21a", 34, 186, 188, 14);
  rect(g, "#a31810", 104, 206, 48, 56);
});

export const liftDoors = () => texture(256, 384, (g) => {
  rect(g, "#24272a", 0, 0, 256, 384);
  for (const x of [24, 130]) {
    const steel = g.createLinearGradient(x, 0, x + 102, 0);
    steel.addColorStop(0, "#5b6064");
    steel.addColorStop(0.5, "#8c9296");
    steel.addColorStop(1, "#4b5054");
    rect(g, steel, x, 74, 102, 310);
  }
  rect(g, "#050505", 126, 74, 4, 310);
  rect(g, "#0a0a0a", 78, 14, 100, 46);
  g.fillStyle = "#ff3b2f";
  g.font = "bold 34px monospace";
  g.textAlign = "center";
  g.fillText("LIFT", 128, 49);
  smear(g, 66, 200);
});
