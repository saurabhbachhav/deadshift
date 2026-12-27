// Cinematic thriller layer — room-themed copy, not floor numbers.

import { CARDS, FLOORS, MATCH_SECONDS, Result } from "./game";
import { missionHudLine } from "./mission";
import { FLOOR5_INDEX, HELIX_ARTIFACT_KIND } from "./floor5Mystery";
import type { RoomSkin } from "./themes";
import { helixRoomName } from "./themes";

/** Narrative beat for HUD, radio, and results — not a gameplay phase. */
export type StoryPhase =
  | "quiet"
  | "rumour"
  | "dread"
  | "breach"
  | "search"
  | "found"
  | "restore"
  | "surge"
  | "escape"
  | "won"
  | "lost";

export interface ThrillerState {
  phase: "lobby" | "play" | "over";
  result: Result | null;
  timer: number;
  cards: number[];
  power: boolean;
  hasFloor5Artifact: boolean;
  floor5Entered: boolean;
  players: { f: number; status: "up" | "down" | "dead" }[];
}

export function matchElapsed(timer: number): number {
  return Math.max(0, MATCH_SECONDS - timer);
}

export function anyoneOnFloor5(state: ThrillerState): boolean {
  return state.players.some((p) => p.status === "up" && p.f === FLOOR5_INDEX);
}

export function hasFloor5Card(state: ThrillerState): boolean {
  return state.cards.includes(FLOOR5_INDEX);
}

export function canRestorePower(state: Pick<ThrillerState, "cards" | "hasFloor5Artifact" | "power">): boolean {
  if (state.power) return false;
  return state.cards.length >= CARDS && state.hasFloor5Artifact;
}

export function storyPhase(state: ThrillerState): StoryPhase {
  if (state.phase === "lobby") return "quiet";
  if (state.phase === "over") {
    if (state.result === "escaped") return "won";
    return "lost";
  }
  const elapsed = matchElapsed(state.timer);
  if (state.power) {
    const atExit = state.players.some((p) => p.status === "up" && p.f === 0);
    return atExit ? "escape" : "surge";
  }
  if (state.hasFloor5Artifact && state.cards.length >= CARDS) return "restore";
  if (state.hasFloor5Artifact) return "found";
  if (state.floor5Entered || anyoneOnFloor5(state)) return hasFloor5Card(state) ? "search" : "breach";
  if (hasFloor5Card(state) || elapsed >= 45) return "dread";
  if (elapsed >= 12 || state.cards.length > 0) return "rumour";
  return "quiet";
}

function powerRoom(rooms?: RoomSkin[]): string {
  return rooms?.[FLOORS - 1]?.name ?? "the rooftop relay";
}

export function hudObjective(state: ThrillerState, rooms?: RoomSkin[], visitedCourtyard?: boolean): string {
  if (state.phase === "play") {
    return missionHudLine(
      {
        phase: state.phase,
        result: state.result,
        timer: state.timer,
        cards: state.cards,
        power: state.power,
        hasFloor5Artifact: state.hasFloor5Artifact,
      },
      rooms,
      visitedCourtyard,
    );
  }
  const phase = storyPhase(state);
  if (phase === "won") return "You made it";
  if (phase === "lost") return state.result === "time" ? "Time ran out" : "The building kept them";
  return `Something is wrong in ${helixRoomName(rooms)}. Stay together.`;
}

export function hudWhisper(state: ThrillerState, rooms?: RoomSkin[]): string | null {
  const phase = storyPhase(state);
  const helix = helixRoomName(rooms);
  const lines: Partial<Record<StoryPhase, string>> = {
    rumour: `PA (faint): Do not open ${helix}…`,
    dread: "Radio crackle: …still trapped… can't hold the door…",
    breach: "Something moved in the sealed wing.",
    search: "Helix Analytics — AUTHORISED PERSONNEL ONLY",
    found: "Priya (radio): You found it. Hurry — restore power.",
    restore: "The fuse box hums. One switch left.",
    surge: "Lights stutter. The lift groans alive.",
    escape: `Don't look back at ${helix}.`,
  };
  return lines[phase] ?? null;
}

export interface ResultsCopy {
  headline: string;
  detail: string;
}

export function resultsCopy(state: ThrillerState, rooms?: RoomSkin[]): ResultsCopy {
  const helix = helixRoomName(rooms);
  if (state.result === "escaped") {
    return {
      headline: "You saved the building — and Priya",
      detail: state.hasFloor5Artifact
        ? "The Helix drive is out. Power's back, the squad escaped together, and your colleague made it to the lift."
        : `You got out together. Next run: don't leave without the drive in ${helix}.`,
    };
  }
  if (state.result === "time") {
    return {
      headline: "The wing went dark",
      detail: `Ten minutes. ${helix} stayed locked. Whoever was still up there didn't make it out.`,
    };
  }
  return {
    headline: "The building won",
    detail: `Everyone's down. The Caretaker in ${helix} keeps the secret for another night.`,
  };
}

export function lobbyBriefing(rooms?: RoomSkin[]): readonly string[] {
  const helix = helixRoomName(rooms);
  return [
    `Helix wing (${helix}) — drive zaroori hai.`,
    "Har run rooms shuffle hote hain. Neeche 5-step card dekho.",
    "Das minute. Squad saath. Headphones on.",
  ];
}

export const STALKER_LORE = {
  name: "The Caretaker",
  title: "Ex-Helix security",
  floorAffinity: FLOOR5_INDEX,
  spawnLine: "Helix never clocked out.",
} as const;

/** @deprecated use lobbyBriefing() */
export const LOBBY_BRIEFING = lobbyBriefing();

export { FLOOR5_INDEX, HELIX_ARTIFACT_KIND };