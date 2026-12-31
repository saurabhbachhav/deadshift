"use client";

import { useEffect, useState } from "react";
import { PHOTO_FILTERS, type PhotoFilter } from "../game/photo";

/** Photo-mode overlay: filters, time of day and the shutter. The canvas preview uses the same CSS filter. */
export default function PhotoMode({
  filter,
  onFilter,
  time,
  onTime,
  onShoot,
  onExit,
}: {
  filter: PhotoFilter;
  onFilter: (f: PhotoFilter) => void;
  time: number;
  onTime: (h: number) => void;
  onShoot: () => Promise<boolean>;
  onExit: () => void;
}) {
  const [flash, setFlash] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  const shoot = async () => {
    setFlash(true);
    window.setTimeout(() => setFlash(false), 180);
    const ok = await onShoot();
    setSaved(ok ? "Photo saved to your downloads" : "Couldn't save the photo — please try again");
    window.setTimeout(() => setSaved(null), 2200);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Enter") {
        e.preventDefault();
        void shoot();
      } else if (e.code === "KeyH") {
        e.preventDefault();
        setHidden((h) => !h);
      } else if (e.code === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onExit();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const clock = `${String(Math.floor(time)).padStart(2, "0")}:${String(Math.floor((time % 1) * 60)).padStart(2, "0")}`;
  return (
    <>
      {flash && <div className="gx-flash" />}
      {!hidden && (
        <div className="gx-photo">
          <div className="gx-photo-bar">
            <strong>Photo mode</strong>
            <div className="gx-seg">
              {PHOTO_FILTERS.map((f) => (
                <button type="button" key={f.id} className={filter === f.id ? "on" : ""} onClick={() => onFilter(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            <label className="gx-photo-time">
              <span>Time {clock}</span>
              <input type="range" min={5} max={21} step={0.1} value={Math.min(21, Math.max(5, time))} onChange={(e) => onTime(Number(e.target.value))} />
            </label>
            <button type="button" className="gx-btn primary" onClick={() => void shoot()}>
              Take photo
            </button>
            <button type="button" className="gx-btn" onClick={onExit}>
              Done
            </button>
          </div>
          <p className="gx-photo-hint">Drag to orbit · scroll to zoom · Enter to shoot · H hides this bar · P or Esc to leave</p>
        </div>
      )}
      {saved && <div className="gx-toast">{saved}</div>}
    </>
  );
}
