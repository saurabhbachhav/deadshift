"use client";

import dynamic from "next/dynamic";

const App = dynamic(() => import("./App").then((m) => ({ default: m.App })), {
  ssr: false,
  loading: () => <p className="connecting">Loading Deadshift…</p>,
});

export function GameShell(props: { invite: string; shareOrigin: string | null }) {
  return <App {...props} />;
}