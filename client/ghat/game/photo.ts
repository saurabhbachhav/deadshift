export type PhotoFilter = "none" | "warm" | "monsoon" | "mono" | "film";

export const PHOTO_FILTERS: { id: PhotoFilter; label: string; css: string }[] = [
  { id: "none", label: "Natural", css: "none" },
  { id: "warm", label: "Golden hour", css: "sepia(0.25) saturate(1.25) contrast(1.05) brightness(1.04)" },
  { id: "monsoon", label: "Monsoon", css: "saturate(1.35) hue-rotate(-8deg) contrast(1.08)" },
  { id: "mono", label: "Black & white", css: "grayscale(1) contrast(1.15)" },
  { id: "film", label: "Old film", css: "sepia(0.55) contrast(0.92) brightness(1.06) saturate(0.8)" },
];

export function filterCss(id: PhotoFilter): string {
  return PHOTO_FILTERS.find((f) => f.id === id)?.css ?? "none";
}

/**
 * Copy the WebGL canvas into a 2D canvas with the filter and a caption.
 * Must run in the same task as the render, before the drawing buffer is cleared.
 */
export function snapshot(src: HTMLCanvasElement, filter: PhotoFilter, caption: string): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  ctx.filter = filterCss(filter);
  ctx.drawImage(src, 0, 0);
  ctx.filter = "none";
  if (filter === "film") {
    const g = ctx.createRadialGradient(out.width / 2, out.height / 2, out.height * 0.3, out.width / 2, out.height / 2, out.height * 0.85);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(20,10,0,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  const s = Math.max(1, out.height / 720);
  ctx.font = `600 ${Math.round(18 * s)}px system-ui, sans-serif`;
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillText(caption, out.width - 22 * s + 1.5 * s, out.height - 22 * s + 1.5 * s);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillText(caption, out.width - 22 * s, out.height - 22 * s);
  return out;
}

export function download(canvas: HTMLCanvasElement, name: string): Promise<boolean> {
  // Synchronous encode: toBlob's idle-time encoder can starve while the render loop runs.
  try {
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return Promise.resolve(true);
  } catch (err) {
    console.error("photo: could not encode the snapshot", err);
    return Promise.resolve(false);
  }
}
