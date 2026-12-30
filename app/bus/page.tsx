import type { Metadata } from "next";
import BusShell from "@/client/ghat/BusShell";
import "@/client/ghat/ghat.css";

export const metadata: Metadata = {
  title: "Ghat Express",
  description: "Drive an old state bus up procedurally generated Himalayan switchbacks.",
};

export default function BusPage() {
  return <BusShell />;
}
