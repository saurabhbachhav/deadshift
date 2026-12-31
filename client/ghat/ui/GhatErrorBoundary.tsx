"use client";

import { Component, type ReactNode } from "react";

/** Catches anything that would otherwise blank the page (render errors, a script chunk that failed to load). */
export default class GhatErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    console.error("Ghat Express crashed", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="gx-overlay gx-start">
        <div className="gx-start-inner">
          <div className="gx-brand">
            <span className="gx-badge">MSRTC · Sahyadri Division</span>
            <h1>
              Ghat <em>Express</em>
            </h1>
          </div>
          <div className="gx-card gx-go">
            <p className="gx-error">Ghat Express couldn&apos;t start on this device. Try refreshing or lower graphics.</p>
            <button type="button" className="gx-btn primary big" onClick={() => window.location.reload()}>
              Refresh
            </button>
            <a className="gx-back" href="/">
              ← Back to Game Store
            </a>
          </div>
        </div>
      </div>
    );
  }
}
