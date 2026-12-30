import type { Metadata } from "next";
import GhatShell from "@/client/ghat/ui/GhatShell";
import "@/client/ghat/ui/ghat.css";

export const metadata: Metadata = {
  title: "Ghat Express",
  description: "An open-world bus drive through the Western Ghats in monsoon.",
};

export default function BusPage() {
  return <GhatShell />;
}
