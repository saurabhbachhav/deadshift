import { headers } from "next/headers";
import { GameShell } from "@/client/GameShell";
import { lanAddress } from "@/server/lan";

export default async function Page({ searchParams }: { searchParams: Promise<{ room?: string | string[] }> }) {
  const { room } = await searchParams;
  const host = (await headers()).get("host") ?? "";
  // A localhost link is useless to colleagues, so the host's own machine gets its Wi-Fi address to share.
  const [, port] = /^(?:localhost|127\.0\.0\.1)(?::(\d+))?$/.exec(host) ?? [];
  const lan = port ? lanAddress() : null;
  return <GameShell invite={typeof room === "string" ? room : ""} shareOrigin={lan ? `http://${lan}:${port}` : null} />;
}
