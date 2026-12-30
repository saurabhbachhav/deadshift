"use client";

import dynamic from "next/dynamic";

const GhatApp = dynamic(() => import("./GhatApp"), {
  ssr: false,
  loading: () => <div className="gx-boot">Ghat Express</div>,
});

export default function GhatShell() {
  return <GhatApp />;
}
