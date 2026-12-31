"use client";

import { CONTROLS } from "./controls";

export default function StartScreen({
  progress,
  label,
  ready,
  error,
  onStart,
  startAt,
}: {
  progress: number;
  label: string;
  ready: boolean;
  error: string | null;
  onStart: () => void;
  /** Other places the duty can begin. */
  startAt: { name: string; onStart: () => void }[];
}) {
  return (
    <div className="gx-overlay gx-start">
      <div className="gx-start-art" aria-hidden>
        <div className="gx-cloud c1" />
        <div className="gx-cloud c2" />
        <div className="gx-cloud c3" />
      </div>
      <div className="gx-start-inner">
        <div className="gx-brand">
          <span className="gx-badge">MSRTC · Sahyadri Division</span>
          <h1>
            Ghat <em>Express</em>
          </h1>
          <p className="gx-tag">An open-world bus drive through the Western Ghats in monsoon. Climb the hairpins, cross the escarpment, find the viewpoints — no timers, no rules but the road.</p>
        </div>
        <div className="gx-start-grid">
          <div className="gx-card">
            <h3>Controls</h3>
            <ul className="gx-keys">
              {CONTROLS.map(([k, v]) => (
                <li key={k}>
                  <kbd>{k}</kbd>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="gx-card gx-go">
            <h3>Today&apos;s duty</h3>
            <p>Your bus is halfway up the Ambeghat Ghat Road, 300 m above the Konkan. Sunset Point is a few hairpins above. The whole range is yours.</p>
            {error ? (
              <p className="gx-error">{error}</p>
            ) : (
              <>
                <div className="gx-progress" aria-label="Loading">
                  <i style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
                <p className="gx-muted">{ready ? "Engine idling. Ready when you are." : `${label}…`}</p>
              </>
            )}
            <button type="button" className="gx-btn primary big" disabled={!ready} onClick={onStart}>
              {ready ? "Start driving" : "Loading"}
            </button>
            {ready &&
              startAt.map((s) => (
                <button key={s.name} type="button" className="gx-btn" onClick={s.onStart}>
                  Start at {s.name}
                </button>
              ))}
            <a className="gx-back" href="/">
              ← Back to Game Store
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
