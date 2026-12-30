"use client";

import dynamic from "next/dynamic";

const BusApp = dynamic(() => import("./BusApp"), {
  ssr: false,
  loading: () => <div className="gx-loading">Loading Ghat Express…</div>,
});

export default function BusShell() {
  return <BusApp />;
}
