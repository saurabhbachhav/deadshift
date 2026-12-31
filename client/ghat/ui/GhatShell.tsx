"use client";

import dynamic from "next/dynamic";
import GhatErrorBoundary from "./GhatErrorBoundary";

const GhatApp = dynamic(() => import("./GhatApp"), {
  ssr: false,
  loading: () => <div className="gx-boot">Ghat Express</div>,
});

export default function GhatShell() {
  return (
    <GhatErrorBoundary>
      <GhatApp />
    </GhatErrorBoundary>
  );
}
