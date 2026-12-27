import { Snapshot, STREET_F } from "./game";
import { missionGuideLine, GUIDE_MATCH_START_MISSION } from "./mission";
/** CCTV overlay label — Hindi. */
export function guideSpeaker(floor: number) {
  if (floor === STREET_F) return "अज्ञात — बाहर CAM";
  return `अज्ञात — कैमरा ${12 + (Math.max(0, floor) % 6)}`;
}

export interface GuideLine {
  text: string;
  speaker: string;
  whisper?: boolean;
}

/** Short, crisp Hindi — synced with HUD mission step (`shared/mission.ts`). */
export function securityGuideLine(
  snap: Snapshot,
  me: { f: number; status: string },
  ctx: {
    nearLift: boolean;
    nearStairs: boolean;
    nearStreet: boolean;
    nearExit: boolean;
    stale: boolean;
    visitedCourtyard?: boolean;
  },
): GuideLine | null {
  if (snap.phase !== "play" || me.status === "dead") return null;
  const speaker = guideSpeaker(me.f);
  const { text, whisper } = missionGuideLine(snap, me, ctx, snap.rooms, ctx.visitedCourtyard);
  if (!text) return null;
  return { speaker, text, whisper };
}

export const GUIDE_MATCH_START: GuideLine = {
  speaker: guideSpeaker(0),
  text: GUIDE_MATCH_START_MISSION.text,
};

export function guideFloorChange(f: number, roomName: string): GuideLine {
  if (f === STREET_F) {
    return {
      speaker: guideSpeaker(STREET_F),
      text: "Courtyard. Khula area. Andar wapas — main entrance.",
    };
  }
  if (f === 0) {
    return {
      speaker: guideSpeaker(0),
      text: "Lobby. Courtyard side se andar aao. Exit tab tak band.",
    };
  }
  return {
    speaker: guideSpeaker(f),
    text: `${roomName}. Seedhi left core — upar ya neeche. Lift = power ke baad.`,
  };
}