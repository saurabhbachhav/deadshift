import { useId } from "react";

/** Deterministic pseudo-random so server and client render the same art. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const GHAT_ROAD =
  "M 1260 700 C 1180 640 940 640 900 600 C 860 560 1060 545 1080 510 C 1100 470 820 470 760 450 " +
  "C 700 430 900 405 930 385 C 960 360 700 360 640 345 C 590 333 760 312 790 300 C 815 290 640 285 600 280";

const FLAG_COLORS = ["#2f6fd6", "#f4f1ea", "#d93a2b", "#2c9a55", "#f2c230"];

function peaks(seed: number, count: number, base: number, amp: number, width: number) {
  const r = rng(seed);
  const pts: [number, number][] = [[0, base]];
  for (let i = 0; i <= count; i++) {
    const x = (i / count) * width;
    pts.push([x, base - amp * (0.35 + 0.65 * r())]);
    if (i < count) pts.push([x + width / count / 2, base - amp * (0.1 + 0.35 * r())]);
  }
  pts.push([width, base]);
  return pts;
}

const toPoints = (pts: [number, number][]) => pts.map(([x, y]) => `${x.toFixed(0)},${y.toFixed(0)}`).join(" ");

/** Snow caps: small triangles hugging each summit. */
function snow(pts: [number, number][], depth: number) {
  const caps: string[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [px, py] = pts[i - 1];
    const [nx, ny] = pts[i + 1];
    if (y > py || y > ny) continue;
    const t = depth / Math.max(1, Math.min(py - y, ny - y) + depth);
    const lx = x + (px - x) * t, ly = y + (py - y) * t;
    const rx = x + (nx - x) * t, ry = y + (ny - y) * t;
    caps.push(`${x},${y} ${rx.toFixed(0)},${ry.toFixed(0)} ${((x + rx) / 2).toFixed(0)},${(ry + 8).toFixed(0)} ${x},${(y + depth * 0.8).toFixed(0)} ${((x + lx) / 2).toFixed(0)},${(ly + 6).toFixed(0)} ${lx.toFixed(0)},${ly.toFixed(0)}`);
  }
  return caps;
}

function trees(seed: number, n: number, area: [number, number, number, number], size: [number, number]) {
  const r = rng(seed);
  return Array.from({ length: n }, () => {
    const x = area[0] + r() * (area[2] - area[0]);
    const y = area[1] + r() * (area[3] - area[1]);
    const h = size[0] + r() * (size[1] - size[0]) * ((y - area[1]) / (area[3] - area[1]) + 0.3);
    return { x, y, h };
  }).sort((a, b) => a.y - b.y);
}

export function GhatArt({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const far = peaks(7, 9, 330, 210, 1600);
  const mid = peaks(19, 7, 420, 150, 1600);
  const pines = trees(3, 90, [0, 430, 1600, 700], [16, 34]);
  return (
    <svg className={`gs-art ${className}`} viewBox="0 0 1600 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`sky${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b2f55" />
          <stop offset=".45" stopColor="#5a6f9a" />
          <stop offset=".72" stopColor="#f3a76b" />
          <stop offset="1" stopColor="#ffd9a6" />
        </linearGradient>
        <radialGradient id={`sun${id}`}>
          <stop offset="0" stopColor="#fff6d8" />
          <stop offset=".25" stopColor="#ffd38a" stopOpacity=".9" />
          <stop offset="1" stopColor="#ff9f5a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`far${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8a93b8" />
          <stop offset="1" stopColor="#c99a8a" />
        </linearGradient>
        <linearGradient id={`mid${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4d5b80" />
          <stop offset="1" stopColor="#6f6a7c" />
        </linearGradient>
        <linearGradient id={`hill${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f4a3c" />
          <stop offset="1" stopColor="#13241c" />
        </linearGradient>
        <filter id={`blur${id}`}><feGaussianBlur stdDeviation="18" /></filter>
        <path id={`road${id}`} d={GHAT_ROAD} />
      </defs>
      <rect width="1600" height="700" fill={`url(#sky${id})`} />
      <circle className="gs-sun" cx="1180" cy="250" r="260" fill={`url(#sun${id})`} />
      <circle cx="1180" cy="250" r="46" fill="#fff4d4" />
      <g className="gs-layer gs-layer--far">
        <polygon points={toPoints(far)} fill={`url(#far${id})`} />
        {snow(far, 46).map((p, i) => <polygon key={i} points={p} fill="#f7f4f2" opacity=".92" />)}
      </g>
      <g className="gs-mist" filter={`url(#blur${id})`} opacity=".55">
        <ellipse cx="400" cy="380" rx="420" ry="34" fill="#fbe6d6" />
        <ellipse cx="1250" cy="400" rx="380" ry="30" fill="#fbe6d6" />
      </g>
      <g className="gs-layer gs-layer--mid">
        <polygon points={toPoints(mid)} fill={`url(#mid${id})`} />
        {snow(mid, 24).map((p, i) => <polygon key={i} points={p} fill="#e9e6ee" opacity=".7" />)}
      </g>
      <path d="M0 470 C 300 420 520 300 760 280 C 1000 262 1300 360 1600 430 L1600 700 L0 700 Z" fill={`url(#hill${id})`} />
      <use href={`#road${id}`} fill="none" stroke="#c9c2b6" strokeWidth="30" strokeLinecap="round" opacity=".55" />
      <use href={`#road${id}`} fill="none" stroke="#3b3a3c" strokeWidth="24" strokeLinecap="round" />
      <use href={`#road${id}`} fill="none" stroke="#f5d36a" strokeWidth="1.6" strokeDasharray="10 12" />
      {pines.map((t, i) => (
        <path key={i} d={`M${t.x.toFixed(0)} ${(t.y - t.h).toFixed(0)} l${(t.h * 0.32).toFixed(0)} ${t.h.toFixed(0)} h${(-t.h * 0.64).toFixed(0)} z`}
          fill={i % 3 ? "#183528" : "#21422f"} />
      ))}
      <g className="gs-bus">
        <g transform="translate(-17 -11)">
          <rect width="34" height="16" rx="3" fill="#f3ead8" />
          <rect y="10" width="34" height="6" rx="2" fill="#d6402c" />
          <rect x="3" y="3" width="28" height="5" rx="1" fill="#2a3a4c" />
          <circle cx="8" cy="17" r="3" fill="#151515" />
          <circle cx="26" cy="17" r="3" fill="#151515" />
          <circle cx="34" cy="12" r="1.8" fill="#fff6c8" />
        </g>
        <animateMotion dur="22s" repeatCount="indefinite">
          <mpath href={`#road${id}`} />
        </animateMotion>
      </g>
      <g className="gs-flags">
        <path d="M-10 70 Q 260 170 560 90" fill="none" stroke="#2b2520" strokeWidth="1.5" opacity=".6" />
        {Array.from({ length: 22 }, (_, i) => {
          const t = (i + 0.5) / 22;
          const x = -10 + 570 * t;
          const y = (1 - t) * (1 - t) * 70 + 2 * (1 - t) * t * 170 + t * t * 90;
          return <rect key={i} className="gs-flag" x={x - 9} y={y} width="18" height="24" rx="1.5"
            fill={FLAG_COLORS[i % 5]} style={{ animationDelay: `${(i % 7) * -0.35}s` }} />;
        })}
      </g>
    </svg>
  );
}

export function DeadshiftArt({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={`gs-art ${className}`} viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id={`alarm${id}`} cx=".5" cy=".1" r=".9">
          <stop offset="0" stopColor="#ff3b2f" stopOpacity=".75" />
          <stop offset=".55" stopColor="#7a0f0a" stopOpacity=".35" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`floor${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a1716" />
          <stop offset="1" stopColor="#060505" />
        </linearGradient>
        <linearGradient id={`gap${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff2c2" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff2c2" />
          <stop offset="1" stopColor="#fff2c2" stopOpacity="0" />
        </linearGradient>
        <filter id={`glow${id}`}><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <rect width="800" height="450" fill="#0b0909" />
      <polygon points="0,0 800,0 520,150 280,150" fill="#141110" />
      <polygon points="0,450 800,450 520,300 280,300" fill={`url(#floor${id})`} />
      <polygon points="0,0 280,150 280,300 0,450" fill="#100d0c" />
      <polygon points="800,0 520,150 520,300 800,450" fill="#121010" />
      {[0, 1, 2, 3].map((i) => {
        const t = i / 4;
        const w = 140 - 100 * t, y = 20 + 120 * t * 1.05;
        return <rect key={i} className="gs-flicker" x={400 - w / 2} y={y} width={w} height={6 - 4 * t} fill="#d9e6d2"
          opacity={0.75 - t * 0.4} style={{ animationDelay: `${i * 0.7}s` }} />;
      })}
      {[0, 1, 2].map((i) => (
        <g key={i} opacity={0.85 - i * 0.2}>
          <rect x={40 + i * 70} y={250 - i * 30} width={70 - i * 14} height={120 - i * 30} fill="#1c1a19" stroke="#2c2826" />
          <rect x={690 - i * 66} y={250 - i * 30} width={70 - i * 14} height={120 - i * 30} fill="#1c1a19" stroke="#2c2826" />
        </g>
      ))}
      <rect x="350" y="170" width="100" height="130" fill="#262321" stroke="#3a3533" strokeWidth="3" />
      <rect x="397" y="172" width="6" height="126" fill={`url(#gap${id})`} className="gs-flicker" />
      <rect x="384" y="150" width="32" height="14" rx="2" fill="#120504" stroke="#3a1512" />
      <text x="400" y="161" textAnchor="middle" fontSize="11" fontFamily="monospace" fill="#ff3b2f">13</text>
      <rect x="610" y="120" width="54" height="20" rx="2" fill="#0d3b22" />
      <text x="637" y="135" textAnchor="middle" fontSize="13" fontWeight="700" fontFamily="sans-serif" fill="#7fe3ae">EXIT</text>
      <path className="gs-zombie" d="M372 300 l6 -48 q-16 -4 -14 -22 l10 -28 q2 -18 16 -20 q-10 -14 4 -22 q16 -6 20 10 q2 10 -6 14 q16 4 18 18 l26 18 q6 6 -2 8 l-26 -10 l2 30 l8 52 h-12 l-10 -40 l-8 40 z"
        fill="#050404" />
      <rect className="gs-alarm" width="800" height="450" fill={`url(#alarm${id})`} />
      <circle className="gs-alarm" cx="400" cy="8" r="22" fill="#ff3b2f" filter={`url(#glow${id})`} />
    </svg>
  );
}
