import { Snapshot, STREET_F } from "./game";
import type { Locale } from "./i18n-hi";
import {
  GUIDE_MATCH_START_MISSION,
  missionGuideLineForLocale,
} from "./mission";

export function guideSpeaker(floor: number, locale: Locale = "en") {
  if (locale === "hi") {
    if (floor === STREET_F) return "अज्ञात — बाहर CAM";
    return `अज्ञात — कैमरा ${12 + (Math.max(0, floor) % 6)}`;
  }
  if (floor === STREET_F) return "UNKNOWN — EXT CAM";
  return `UNKNOWN — CAM ${12 + (Math.max(0, floor) % 6)}`;
}

export interface GuideLine {
  text: string;
  speaker: string;
  whisper?: boolean;
}

/** Subtitles only — no automatic speech (see client/clickVoice.ts). */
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
  locale: Locale = "en",
): GuideLine | null {
  if (snap.phase !== "play" || me.status === "dead") return null;
  const speaker = guideSpeaker(me.f, locale);
  const { text, whisper } = missionGuideLineForLocale(locale, snap, me, ctx, snap.rooms, ctx.visitedCourtyard);
  if (!text) return null;
  return { speaker, text, whisper };
}

export const GUIDE_MATCH_START = (locale: Locale): GuideLine => ({
  speaker: guideSpeaker(0, locale),
  text: locale === "hi" ? GUIDE_MATCH_START_MISSION.text : GUIDE_MATCH_START_MISSION.textEn,
});

export function guideFloorChange(f: number, roomName: string, locale: Locale = "en"): GuideLine {
  if (locale === "hi") {
    if (f === STREET_F) {
      return {
        speaker: guideSpeaker(STREET_F, locale),
        text: "Courtyard. Khula area. Andar wapas — main entrance.",
      };
    }
    if (f === 0) {
      return {
        speaker: guideSpeaker(0, locale),
        text: "Lobby. Courtyard side se andar aao. Exit tab tak band.",
      };
    }
    return {
      speaker: guideSpeaker(f, locale),
      text: `${roomName}. Seedhi left core — upar ya neeche. Lift = power ke baad.`,
    };
  }
  if (f === STREET_F) {
    return {
      speaker: guideSpeaker(STREET_F, locale),
      text: "Courtyard. Open area. Re-enter through the main doors.",
    };
  }
  if (f === 0) {
    return {
      speaker: guideSpeaker(0, locale),
      text: "Lobby. Exit stays locked until power is on.",
    };
  }
  return {
    speaker: guideSpeaker(f, locale),
    text: `${roomName}. Stairs on the left core. Lift works after power.`,
  };
}