import { networkInterfaces } from "node:os";

/** This computer's address on the local network, or null when it isn't on one. */
export function lanAddress(): string | null {
  const all = Object.values(networkInterfaces()).flatMap((list) => list ?? []);
  const usable = all.filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."));
  return (usable.find((a) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address)) ?? usable[0])?.address ?? null;
}
