import { useId } from "react";

type Pt = [number, number];

interface ArtProps {
  /** When set, the art is exposed to assistive tech as an image with this description. */
  label?: string;
}

const a11y = (label?: string) => (label ? { role: "img", "aria-label": label } : { "aria-hidden": true as const });

/** SVG ids must be unique per instance (the same art renders in the hero and a card) and valid inside url(#…). */
function useSvgId() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

/** Deterministic pseudo-random so server and client render the same art. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const f = (n: number) => n.toFixed(1);
const pt = ([x, y]: Pt) => `${f(x)} ${f(y)}`;

function cubic(p: Pt[], seg: number, t: number): Pt {
  const [a, b, c, d] = [p[seg * 3], p[seg * 3 + 1], p[seg * 3 + 2], p[seg * 3 + 3]];
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
  ];
}

function pathOf(p: Pt[], segments = (p.length - 1) / 3) {
  let d = `M${pt(p[0])}`;
  for (let s = 0; s < segments; s++) d += ` C${pt(p[s * 3 + 1])} ${pt(p[s * 3 + 2])} ${pt(p[s * 3 + 3])}`;
  return d;
}

/** Soft irregular blob, used for laterite patches and moss. */
function blob(cx: number, cy: number, rx: number, ry: number, seed: number) {
  const r = rng(seed);
  const pts: Pt[] = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    const k = 0.7 + r() * 0.45;
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  const mid = (i: number): Pt => {
    const [a, b] = [pts[i % 8], pts[(i + 1) % 8]];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  let d = `M${pt(mid(0))}`;
  for (let i = 1; i <= 8; i++) d += ` Q${pt(pts[i % 8])} ${pt(mid(i))}`;
  return `${d} Z`;
}

interface Tree { x: number; y: number; r: number; c: number }

const TREE_GREENS = ["#1f5a24", "#2a6a2a", "#357a2e", "#2c6d36", "#43862f", "#1a4c22"];
const TREE_LIGHTS = ["#4f9a35", "#5ca83a", "#6cb53f", "#5aa244", "#7cc046", "#3f8a33"];

function TreeClumps({ trees }: { trees: Tree[] }) {
  return (
    <>
      {trees.map((t, i) => (
        <g key={i}>
          <circle cx={f(t.x)} cy={f(t.y)} r={f(t.r)} fill={TREE_GREENS[t.c]} />
          <circle cx={f(t.x - t.r * 0.28)} cy={f(t.y - t.r * 0.32)} r={f(t.r * 0.58)} fill={TREE_LIGHTS[t.c]} opacity=".85" />
        </g>
      ))}
    </>
  );
}

function scatter(seed: number, n: number, accept: (x: number, y: number) => boolean, box: [number, number, number, number]) {
  const r = rng(seed);
  const out: Tree[] = [];
  for (let k = 0; k < n * 4 && out.length < n; k++) {
    const x = box[0] + r() * (box[2] - box[0]);
    const y = box[1] + r() * (box[3] - box[1]);
    if (!accept(x, y)) continue;
    out.push({ x, y, r: 5 + ((y - 300) / 400) * 24 * (0.7 + r() * 0.5), c: Math.floor(r() * TREE_GREENS.length) });
  }
  return out.sort((a, b) => a.y - b.y);
}

/**
 * Hairpin ghat road, far → near. Each leg is a long traverse plus (optionally) the hairpin bend that
 * climbs to the next leg; width shrinks with distance to fake perspective.
 */
interface Leg { w: number; gap: number; seed: number; p: Pt[]; skip?: [number, number] }
const LEGS: Leg[] = [
  { w: 12, gap: 12, seed: 11, p: [[724, 347], [800, 339], [880, 330], [980, 316]] },
  { w: 17, gap: 34, seed: 12, p: [[986, 389], [900, 381], [790, 372], [724, 366], [692, 363], [694, 350], [724, 347]] },
  { w: 25, gap: 46, seed: 13, p: [[590, 461], [720, 446], [880, 432], [978, 419], [1024, 413], [1024, 392], [986, 389]] },
  { w: 36, gap: 58, seed: 14, p: [[1092, 552], [900, 532], [700, 520], [592, 506], [528, 498], [526, 468], [590, 461]], skip: [735, 805] },
  { w: 54, gap: 40, seed: 15, p: [[-80, 700], [380, 650], [820, 656], [1070, 610], [1150, 596], [1160, 560], [1092, 552]] },
];

function legTrees(leg: Leg) {
  const r = rng(leg.seed);
  const [a, d] = [leg.p[0], leg.p[3]];
  const n = Math.round(Math.hypot(d[0] - a[0], d[1] - a[1]) / (leg.w * 0.7));
  const out: Tree[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = cubic(leg.p, 0, (i + r() * 0.8) / n);
    const tree = { x: x + (r() - 0.5) * leg.w, y: y + leg.w * 0.85 + r() * leg.gap, r: leg.w * (0.34 + r() * 0.32), c: Math.floor(r() * TREE_GREENS.length) };
    if (leg.skip && tree.x > leg.skip[0] && tree.x < leg.skip[1]) continue;
    out.push(tree);
  }
  return out.sort((p, q) => p.y - q.y);
}

function Road({ leg }: { leg: Leg }) {
  const { w } = leg;
  const full = pathOf(leg.p);
  const main = pathOf(leg.p, 1);
  return (
    <g strokeLinecap="round" fill="none">
      <path d={main} stroke="#9a4b2b" strokeWidth={f(w * 0.4)} transform={`translate(0 ${f(-w * 0.85)})`} opacity=".9" />
      <path d={main} stroke="#222725" strokeWidth={f(w * 0.55)} transform={`translate(0 ${f(-w * 0.52)})`} />
      <path d={main} stroke="#262a27" strokeWidth={f(w * 0.5)} transform={`translate(0 ${f(w * 0.6)})`} />
      <path d={full} stroke="#7b807b" strokeWidth={f(w * 1.12)} />
      <path d={full} stroke="#3c4246" strokeWidth={f(w)} />
      <path d={full} stroke="#a9b3b6" strokeWidth={f(w * 0.32)} transform={`translate(0 ${f(-w * 0.12)})`} opacity=".16" />
      {w > 16 && <path d={full} stroke="#f2efe6" strokeWidth={f(Math.max(0.9, w * 0.04))} strokeDasharray={`${f(w * 0.5)} ${f(w * 0.7)}`} opacity=".75" />}
      <g transform={`translate(0 ${f(w * 0.5)})`} strokeWidth={f(Math.max(1.2, w * 0.15))} strokeLinecap="butt">
        <path d={main} stroke="#d9d3c1" />
        <path d={main} stroke="#f4c21b" strokeDasharray={`${f(w * 0.22)} ${f(w * 0.22)}`} />
      </g>
    </g>
  );
}

function House({ x, y, s, wall, roof }: { x: number; y: number; s: number; wall: string; roof: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-10" y="-12" width="20" height="12" fill={wall} />
      <rect x="-3" y="-7" width="5" height="7" fill="#3a2d24" />
      <rect x="4" y="-9" width="4" height="3.5" fill="#2b3540" />
      <path d="M-12 -11 L-7 -19 L13 -19 L12 -11 Z" fill={roof} />
      <path d="M-12 -11 L12 -11" stroke="#00000040" strokeWidth="1" />
    </g>
  );
}

function Bus({ glow }: { glow: string }) {
  return (
    <g>
      <ellipse cx="0" cy="1" rx="34" ry="3.5" fill="#0a120c" opacity=".45" />
      <ellipse cx="-50" cy="-8" rx="20" ry="5" fill={glow} opacity=".8" />
      <rect x="-24" y="-33" width="22" height="4" rx="1" fill="#6b4a2e" />
      <rect x="-33" y="-30" width="66" height="27" rx="4.5" fill="#c81f2a" />
      <rect x="-33" y="-30" width="66" height="10" rx="4.5" fill="#f3c53a" />
      <rect x="-33" y="-24" width="66" height="4" fill="#f3c53a" />
      <rect x="-27" y="-21" width="57" height="7.5" rx="1" fill="#22303b" />
      {[-19, -11, -3, 5, 13, 21].map((x) => <rect key={x} x={x} y="-21" width="1.6" height="7.5" fill="#c81f2a" />)}
      <rect x="-33" y="-22" width="5" height="10" rx="1.5" fill="#3c5262" />
      <rect x="-33" y="-10" width="66" height="2" fill="#f3c53a" />
      <rect x="22" y="-20" width="7" height="15" rx="1" fill="#a3161f" />
      <circle cx="-32" cy="-7.5" r="1.8" fill="#fff6c8" />
      <circle cx="32.5" cy="-7" r="1.4" fill="#ff5a3c" />
      {[-20, 20].map((x) => (
        <g key={x}>
          <circle cx={x} cy="-3" r="4.6" fill="#121212" />
          <circle cx={x} cy="-3" r="1.8" fill="#8b8b8b" />
        </g>
      ))}
    </g>
  );
}

const FG_HILL = "M0 560 C150 520 380 470 500 430 C590 372 690 312 860 296 C940 288 1010 286 1062 298 C1120 310 1150 338 1200 380 C1300 452 1450 472 1600 482 L1600 700 L0 700 Z";
const ESCARPMENT = "M1090 700 L1092 420 C1100 360 1118 290 1150 246 C1160 232 1180 226 1210 224 L1600 212 L1600 700 Z";
const MID_HILL = "M0 410 C90 380 200 352 330 350 C420 350 480 372 540 400 C600 426 650 444 720 452 L720 700 L0 700 Z";

function cloudBand(seed: number, n: number, y: number, spread: number, rx: [number, number], ry: [number, number]) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => ({
    cx: -200 + ((i + r()) / n) * 2000,
    cy: y + (r() - 0.5) * spread,
    rx: rx[0] + r() * (rx[1] - rx[0]),
    ry: ry[0] + r() * (ry[1] - ry[0]),
  }));
}

export function GhatArt({ label }: ArtProps) {
  const id = useSvgId();
  const u = (name: string) => `url(#${name}${id})`;
  const crestY = (x: number) => (x < 330 ? 410 - (x / 330) * 60 : 350 + ((x - 330) / 210) * 50);
  const midTrees = scatter(21, 34, (x, y) => y > crestY(x) + 2 && y < crestY(x) + 26, [0, 300, 560, 440]);
  const leftTrees = scatter(22, 46, (x, y) => y > 560 - x * 0.26 + 10, [0, 420, 560, 640]);
  const rightTrees = scatter(23, 70, (x, y) => (x > 1200 ? y > 380 + (x - 1200) * 0.25 + 8 : y > 330 + (x - 1040) * 0.3) && !(x < 1190 && y > 520), [1040, 300, 1640, 720]);
  const cliffLines = Array.from({ length: 46 }, (_, i) => {
    const r = rng(100 + i);
    const x = 1100 + i * 11 + r() * 6;
    return { x, lean: (r() - 0.5) * 8, w: 1 + r() * 2.4, light: r() > 0.8 };
  });
  const moss = Array.from({ length: 18 }, (_, i) => {
    const r = rng(200 + i);
    return blob(1110 + r() * 480, 250 + r() * 200, 14 + r() * 26, 5 + r() * 7, 300 + i);
  });
  const farBand = cloudBand(31, 9, 272, 18, [160, 280], [18, 30]);
  const valleyBand = cloudBand(32, 8, 455, 30, [200, 320], [26, 44]);
  const crestBand = cloudBand(33, 7, 316, 22, [120, 220], [16, 26]);

  return (
    <svg className="gs-art gs-art--ghat" viewBox="0 0 1600 700" preserveAspectRatio="xMidYMid slice" {...a11y(label)}>
      <defs>
        <linearGradient id={`sky${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5f788a" />
          <stop offset=".22" stopColor="#8ea5b0" />
          <stop offset=".4" stopColor="#c3d1d0" />
          <stop offset=".55" stopColor="#e2e8e1" />
        </linearGradient>
        <radialGradient id={`bloom${id}`}>
          <stop offset="0" stopColor="#fffbea" stopOpacity=".95" />
          <stop offset=".35" stopColor="#fff2c8" stopOpacity=".45" />
          <stop offset="1" stopColor="#fff2c8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`far${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7e9b8c" />
          <stop offset="1" stopColor="#9fb6aa" />
        </linearGradient>
        <linearGradient id={`esc${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#141816" />
          <stop offset=".25" stopColor="#2d3430" />
          <stop offset=".6" stopColor="#242a27" />
          <stop offset="1" stopColor="#1a1f1c" />
        </linearGradient>
        <linearGradient id={`mid${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5d9b40" />
          <stop offset="1" stopColor="#2b6529" />
        </linearGradient>
        <linearGradient id={`fg${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#72b83d" />
          <stop offset=".18" stopColor="#4f9a33" />
          <stop offset=".55" stopColor="#2f7a2b" />
          <stop offset="1" stopColor="#174a1d" />
        </linearGradient>
        <radialGradient id={`sunlit${id}`}>
          <stop offset="0" stopColor="#c4ea5e" stopOpacity=".6" />
          <stop offset="1" stopColor="#c4ea5e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`cloud${id}`}>
          <stop offset="0" stopColor="#ffffff" stopOpacity=".95" />
          <stop offset=".55" stopColor="#f1f5f4" stopOpacity=".55" />
          <stop offset="1" stopColor="#eef3f2" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`water${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".95" />
          <stop offset=".7" stopColor="#eaf6f7" stopOpacity=".8" />
          <stop offset="1" stopColor="#eaf6f7" stopOpacity=".15" />
        </linearGradient>
        <linearGradient id={`ray${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffbe6" stopOpacity=".3" />
          <stop offset="1" stopColor="#fffbe6" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`grade${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d3442" stopOpacity=".35" />
          <stop offset=".35" stopColor="#1d3442" stopOpacity="0" />
          <stop offset=".8" stopColor="#06160b" stopOpacity="0" />
          <stop offset="1" stopColor="#06160b" stopOpacity=".45" />
        </linearGradient>
        <radialGradient id={`vig${id}`} cx=".55" cy=".45" r=".75">
          <stop offset=".6" stopColor="#050c08" stopOpacity="0" />
          <stop offset="1" stopColor="#050c08" stopOpacity=".55" />
        </radialGradient>
        <radialGradient id={`headlight${id}`}>
          <stop offset="0" stopColor="#fff3c0" stopOpacity=".9" />
          <stop offset="1" stopColor="#fff3c0" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`escClip${id}`}><path d={ESCARPMENT} /></clipPath>
      </defs>

      <rect width="1600" height="700" fill={u("sky")} />
      <ellipse cx="1240" cy="70" rx="520" ry="260" fill={u("bloom")} />

      <path d="M0 268 L90 262 L130 238 L380 232 L420 250 L560 254 L600 230 L820 226 L860 244 L1000 248 L1040 228 L1600 222 L1600 360 L0 360 Z" fill="#a9bdb8" opacity=".85" />
      <path d="M0 318 L60 300 L250 294 L290 312 L470 316 L520 290 L760 284 L800 306 L1600 300 L1600 420 L0 420 Z" fill={u("far")} />
      <g className="gs-cloud gs-cloud--slow">
        {farBand.map((c, i) => <ellipse key={i} cx={f(c.cx)} cy={f(c.cy)} rx={f(c.rx)} ry={f(c.ry)} fill={u("cloud")} opacity=".8" />)}
      </g>

      <path d={ESCARPMENT} fill={u("esc")} />
      <g clipPath={u("escClip")}>
        {cliffLines.map((l, i) => (
          <path key={i} d={`M${f(l.x)} 230 L${f(l.x + l.lean)} 480`} stroke={l.light ? "#5d6a64" : "#101311"} strokeWidth={f(l.w)} opacity={l.light ? 0.35 : 0.55} />
        ))}
        {[298, 360, 418].map((y) => (
          <path key={y} d={`M1080 ${y} C1250 ${y - 8} 1400 ${y + 6} 1620 ${y - 4} L1620 ${y + 12} C1400 ${y + 20} 1250 ${y + 6} 1080 ${y + 14} Z`} fill="#3d7a31" opacity=".9" />
        ))}
        {moss.map((d, i) => <path key={i} d={d} fill={i % 2 ? "#47862f" : "#2f6a2b"} opacity=".8" />)}
        <path d="M1140 252 C1160 234 1180 228 1210 226 L1600 214 L1600 240 L1210 250 C1185 252 1165 258 1140 272 Z" fill="#6aae3b" />
        <g fill="none" strokeLinecap="round">
          <path d="M1330 238 C1329 280 1333 330 1330 380 C1328 410 1333 440 1331 470" stroke="#ffffff" strokeWidth="18" opacity=".14" />
          <path d="M1330 238 C1329 280 1333 330 1330 380 C1328 410 1333 440 1331 470" stroke={u("water")} strokeWidth="6" />
          <path className="gs-fall" d="M1330 238 C1329 280 1333 330 1330 380 C1328 410 1333 440 1331 470" stroke="#ffffff" strokeWidth="3" strokeDasharray="10 26" />
          <path d="M1452 234 C1451 262 1455 290 1452 312" stroke={u("water")} strokeWidth="3" />
          <path className="gs-fall gs-fall--b" d="M1452 234 C1451 262 1455 290 1452 312" stroke="#ffffff" strokeWidth="1.8" strokeDasharray="7 18" />
        </g>
        <ellipse cx="1331" cy="306" rx="26" ry="7" fill={u("cloud")} />
        <ellipse cx="1331" cy="368" rx="30" ry="8" fill={u("cloud")} />
        <ellipse cx="1452" cy="312" rx="18" ry="5" fill={u("cloud")} />
      </g>

      <path d={MID_HILL} fill={u("mid")} />
      <path d="M0 432 C90 404 200 378 330 376 C420 376 476 396 530 420 L530 446 C470 424 420 410 330 410 C220 410 100 440 0 470 Z" fill="#232925" opacity=".85" />
      <TreeClumps trees={midTrees} />
      <House x={214} y={372} s={0.7} wall="#efe6d2" roof="#8796a1" />
      <House x={236} y={376} s={0.6} wall="#e3c6a0" roof="#b5442c" />

      <g className="gs-cloud">
        {valleyBand.map((c, i) => <ellipse key={i} cx={f(c.cx)} cy={f(c.cy)} rx={f(c.rx)} ry={f(c.ry)} fill={u("cloud")} opacity=".85" />)}
      </g>

      <path d={FG_HILL} fill={u("fg")} />
      <ellipse cx="900" cy="330" rx="300" ry="70" fill={u("sunlit")} />
      <ellipse cx="1150" cy="380" rx="140" ry="44" fill={u("sunlit")} />
      <g fill="#9a4b2b" opacity=".75">
        <path d={blob(1070, 318, 34, 9, 41)} />
        <path d={blob(860, 312, 40, 8, 42)} />
        <path d={blob(1250, 430, 46, 12, 43)} />
        <path d={blob(560, 440, 30, 10, 44)} />
        <path d={blob(1400, 490, 60, 12, 45)} />
      </g>
      <TreeClumps trees={leftTrees} />
      <TreeClumps trees={rightTrees} />
      <House x={1092} y={334} s={0.9} wall="#f1e9d6" roof="#8a99a4" />
      <House x={1118} y={340} s={0.8} wall="#e9c99a" roof="#9aa7b0" />
      <House x={1146} y={350} s={0.85} wall="#f0e4cc" roof="#b8452d" />

      {LEGS.map((leg, i) => (
        <g key={i}>
          <Road leg={leg} />
          <TreeClumps trees={legTrees(leg)} />
          {i === 3 && (
            <>
              <path d="M748 548 C760 544 784 544 796 548 L806 632 L738 632 Z" fill="#1c201e" />
              <g fill="none" strokeLinecap="round">
                <path d="M771 548 C769 570 775 592 771 606 C769 616 773 624 771 632" stroke={u("water")} strokeWidth="7" />
                <path className="gs-fall" d="M771 548 C769 570 775 592 771 606 C769 616 773 624 771 632" stroke="#fff" strokeWidth="3" strokeDasharray="8 16" />
              </g>
              <ellipse cx="771" cy="626" rx="28" ry="8" fill={u("cloud")} />
              <g className="gs-bus">
                <g transform="translate(810 532) rotate(4.5)"><Bus glow={u("headlight")} /></g>
              </g>
            </>
          )}
        </g>
      ))}

      <g transform="translate(1210 548)">
        <rect x="-26" y="-22" width="44" height="22" fill="#e9dcc0" />
        <rect x="-20" y="-14" width="14" height="14" fill="#3a2a1f" />
        <path d="M-32 -20 L-24 -32 L24 -32 L22 -20 Z" fill="#8f9ea8" />
        <path d="M-32 -20 L22 -20" stroke="#5d6b74" strokeWidth="1.5" />
        <path d="M-4 -19 L24 -19 L30 -9 L-2 -9 Z" fill="#2f6fd6" />
        <rect x="-6" y="-30" width="16" height="6" fill="#c81f2a" />
        <path className="gs-steam" d="M-12 -34 c-6 -8 6 -12 0 -20 c-5 -7 5 -11 1 -18" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity=".6" />
      </g>

      <g fill="#123a18">
        <circle cx="-20" cy="690" r="80" />
        <circle cx="60" cy="720" r="60" />
        <circle cx="1560" cy="660" r="90" />
        <circle cx="1470" cy="710" r="70" />
      </g>
      <g fill="#245f22" opacity=".9">
        <circle cx="-40" cy="660" r="50" />
        <circle cx="1540" cy="618" r="54" />
      </g>

      <g className="gs-cloud gs-cloud--rev">
        {crestBand.map((c, i) => <ellipse key={i} cx={f(c.cx)} cy={f(c.cy)} rx={f(c.rx)} ry={f(c.ry)} fill={u("cloud")} opacity=".75" />)}
        <ellipse cx="1480" cy="212" rx="260" ry="34" fill={u("cloud")} />
        <ellipse cx="120" cy="250" rx="320" ry="30" fill={u("cloud")} opacity=".7" />
      </g>

      <g className="gs-rays" fill={u("ray")}>
        <polygon points="1210,-20 1290,-20 980,700 820,700" />
        <polygon points="1320,-20 1370,-20 1260,700 1160,700" />
      </g>
      <rect width="1600" height="700" fill={u("grade")} />
      <rect width="1600" height="700" fill={u("vig")} />
    </svg>
  );
}

export function DeadshiftArt({ label }: ArtProps) {
  const id = useSvgId();
  const u = (name: string) => `url(#${name}${id})`;
  return (
    <svg className="gs-art gs-art--deadshift" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" {...a11y(label)}>
      <defs>
        <radialGradient id={`alarm${id}`} cx=".5" cy=".05" r=".9">
          <stop offset="0" stopColor="#ff3b2f" stopOpacity=".75" />
          <stop offset=".55" stopColor="#7a0f0a" stopOpacity=".32" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`floor${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c1817" />
          <stop offset="1" stopColor="#060505" />
        </linearGradient>
        <radialGradient id={`pool${id}`}>
          <stop offset="0" stopColor="#ff3b2f" stopOpacity=".35" />
          <stop offset="1" stopColor="#ff3b2f" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`gap${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff2c2" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff2c2" />
          <stop offset="1" stopColor="#fff2c2" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`beam${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff2c2" stopOpacity=".28" />
          <stop offset="1" stopColor="#fff2c2" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`fog${id}`}>
          <stop offset="0" stopColor="#b9a9a4" stopOpacity=".22" />
          <stop offset="1" stopColor="#b9a9a4" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`vig${id}`} cx=".5" cy=".5" r=".72">
          <stop offset=".55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".7" />
        </radialGradient>
        <filter id={`glow${id}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <rect width="800" height="450" fill="#0b0909" />
      <polygon points="0,0 800,0 520,150 280,150" fill="#151211" />
      <polygon points="0,450 800,450 520,300 280,300" fill={u("floor")} />
      <polygon points="0,0 280,150 280,300 0,450" fill="#100d0c" />
      <polygon points="800,0 520,150 520,300 800,450" fill="#121010" />
      <g stroke="#ffffff0d" strokeWidth="1">
        {[-3, -2, -1, 0, 1, 2, 3].map((k) => <line key={`c${k}`} x1={400 + k * 40} y1="150" x2={400 + k * 190} y2="0" />)}
        {[-3, -2, -1, 0, 1, 2, 3].map((k) => <line key={`f${k}`} x1={400 + k * 40} y1="300" x2={400 + k * 190} y2="450" />)}
        {[318, 345, 385, 440].map((y) => <line key={y} x1="0" y1={y} x2="800" y2={y} />)}
      </g>
      {[0, 1, 2, 3].map((i) => {
        const t = i / 4;
        const w = 140 - 100 * t, y = 20 + 120 * t * 1.05;
        return <rect key={i} className="gs-flicker" x={400 - w / 2} y={y} width={w} height={6 - 4 * t} fill="#d9e6d2"
          opacity={0.75 - t * 0.4} style={{ animationDelay: `${i * 0.7}s` }} />;
      })}
      <polygon className="gs-flicker" points="330,26 470,26 560,300 240,300" fill={u("beam")} />
      {[0, 1, 2].map((i) => (
        <g key={i} opacity={0.85 - i * 0.2}>
          <rect x={40 + i * 70} y={250 - i * 30} width={70 - i * 14} height={120 - i * 30} fill="#1c1a19" stroke="#2c2826" />
          <rect x={690 - i * 66} y={250 - i * 30} width={70 - i * 14} height={120 - i * 30} fill="#1c1a19" stroke="#2c2826" />
        </g>
      ))}
      <path d="M118 210 c10 4 14 18 8 34 c-2 6 4 14 -2 22 M128 214 c6 6 4 16 10 26" stroke="#5a0d0a" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".7" />
      <rect x="350" y="170" width="100" height="130" fill="#262321" stroke="#3a3533" strokeWidth="3" />
      <rect x="397" y="172" width="6" height="126" fill={u("gap")} className="gs-flicker" />
      <rect x="384" y="150" width="32" height="14" rx="2" fill="#120504" stroke="#3a1512" />
      <text x="400" y="161" textAnchor="middle" fontSize="11" fontFamily="monospace" fill="#ff3b2f">13</text>
      <rect x="610" y="120" width="54" height="20" rx="2" fill="#0d3b22" />
      <rect x="606" y="116" width="62" height="28" rx="4" fill="#2fd17a" opacity=".18" filter={u("glow")} />
      <text x="637" y="135" textAnchor="middle" fontSize="13" fontWeight="700" fontFamily="sans-serif" fill="#7fe3ae">EXIT</text>
      <ellipse cx="400" cy="330" rx="260" ry="40" fill={u("pool")} className="gs-alarm" />
      <g className="gs-zombie">
        <path d="M372 300 l6 -48 q-16 -4 -14 -22 l10 -28 q2 -18 16 -20 q-10 -14 4 -22 q16 -6 20 10 q2 10 -6 14 q16 4 18 18 l26 18 q6 6 -2 8 l-26 -10 l2 30 l8 52 h-12 l-10 -40 l-8 40 z"
          fill="none" stroke="#ff3b2f" strokeWidth="4" opacity=".55" filter={u("glow")} />
        <path d="M372 300 l6 -48 q-16 -4 -14 -22 l10 -28 q2 -18 16 -20 q-10 -14 4 -22 q16 -6 20 10 q2 10 -6 14 q16 4 18 18 l26 18 q6 6 -2 8 l-26 -10 l2 30 l8 52 h-12 l-10 -40 l-8 40 z"
          fill="#050404" />
        <circle cx="406" cy="168" r="1.6" fill="#ff5a4a" />
      </g>
      <ellipse className="gs-cloud" cx="400" cy="300" rx="420" ry="34" fill={u("fog")} />
      <rect className="gs-alarm" width="800" height="450" fill={u("alarm")} />
      <circle className="gs-alarm" cx="400" cy="8" r="22" fill="#ff3b2f" filter={u("glow")} />
      <rect width="800" height="450" fill={u("vig")} />
    </svg>
  );
}
