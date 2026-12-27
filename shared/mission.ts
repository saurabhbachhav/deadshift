// Five-step mission — single source for lobby, HUD, CCTV guide, and overlay.

import { CARDS, MATCH_SECONDS, Result, Snapshot, STREET_F, squadAtExit } from "./game";
import type { Locale } from "./i18n-hi";

/** Minimal fields for step logic (HUD + guide). */
export type MissionProgress = Pick<
  Snapshot,
  "phase" | "result" | "cards" | "power" | "hasFloor5Artifact" | "timer"
>;
import { FLOOR5_INDEX } from "./floor5Mystery";
import { helixRoomName } from "./themes";
import type { RoomSkin } from "./themes";

export const MISSION_STEP_COUNT = 5;

export interface MissionStep {
  step: number;
  icon: string;
  titleHi: string;
  titleEn: string;
  detailHi: string;
  detailEn: string;
  /** Shown when this step is active */
  activeHi: string;
  activeEn: string;
  optional?: boolean;
}

export const MISSION_STEPS: readonly MissionStep[] = [
  {
    step: 1,
    icon: "🌿",
    titleHi: "Courtyard (optional)",
    titleEn: "Courtyard loot",
    detailHi: "Lobby door → E → bahar street. Loot optional — andar wapas E se.",
    detailEn: "Lobby door → E → street courtyard. Loot is optional — re-enter with E.",
    activeHi: "Pehle courtyard? Lobby door pe E — bahar loot. Zaroori nahi, skip kar sakte ho.",
    activeEn: "Courtyard optional — E at the lobby door for street loot, or skip and take the stairs.",
    optional: true,
  },
  {
    step: 2,
    icon: "🔑",
    titleHi: "Har floor ka Access Card",
    titleEn: "Access Cards (keycards)",
    detailHi: "Seedhi se har floor pe jao — chamakta neela keycard uthao. Arrow raasta dikhata hai.",
    detailEn: "Take the stairs to each floor — grab the glowing blue keycard. The arrow shows the way.",
    activeHi: "Arrow follow karo — har floor pe ek Access Card. Mil gaya to SEEDHI se upar.",
    activeEn: "Follow the arrow to this floor's Access Card, then take the stairs (SEEDHI) up.",
  },
  {
    step: 3,
    icon: "💾",
    titleHi: "Helix drive",
    titleEn: "Helix drive",
    detailHi: "Sealed wing (Helix zone) me encrypted drive dhoondo.",
    detailEn: "Find the encrypted drive in the Helix sealed wing.",
    activeHi: "Helix wing. Drive chahiye — bina iske fuse nahi khulega.",
    activeEn: "Helix wing — find the encrypted drive before the fuse box will open.",
  },
  {
    step: 4,
    icon: "⚡",
    titleHi: "Power on",
    titleEn: "Restore power",
    detailHi: "Top relay / fuse box pe E dabaye rakho jab tak power on na ho.",
    detailEn: "Hold E at the fuse box until power returns.",
    activeHi: "Fuse box. E dabaye rakho — power on karo.",
    activeEn: "Fuse box — hold E until power returns.",
  },
  {
    step: 5,
    icon: "🚪",
    titleHi: "Lift neeche, saath exit",
    titleEn: "Lift down & escape",
    detailHi: "Power ke baad lift se lobby, sab squad door pe — E se bahar.",
    detailEn: "After power: lift to lobby, whole squad at the door — E to escape.",
    activeHi: "Lift chalu. Neeche lobby — sab saath door pe. Niklo.",
    activeEn: "Lift is live. Ride to the lobby — whole squad at the door, then escape.",
  },
];

export const ACCESS_CARD_EXPLAIN = {
  hi: "Access Card = chamakta neela keycard, roshni ke khambe ke saath. Har floor pe ek. Uthao to aage ka floor/exit khulega.",
  en: "Access Card = glowing blue keycard with a light beam. One per floor. Grab it to unlock the next floor/exit.",
};

export const LOBBY_MISSION_INTRO = {
  headingHi: "10 minute — kya karna hai",
  headingEn: "10-minute mission",
  subHi: "Neeche 5 steps. Optional step 1 skip kar sakte ho.",
  subEn: "Five steps below. Step 1 is optional.",
};

export const MATCH_START_OVERLAY = {
  titleHi: "Kya karna hai",
  titleEn: "What to do",
  dismissHi: "Samajh gaya — khelna shuru",
  dismissEn: "Got it — let's play",
  bulletsHi: [...MISSION_STEPS.map((s) => `${s.step}. ${s.titleHi} — ${s.detailHi}`), `🔑 ${ACCESS_CARD_EXPLAIN.hi}`],
  bulletsEn: [...MISSION_STEPS.map((s) => `${s.step}. ${s.titleEn} — ${s.detailEn}`), `🔑 ${ACCESS_CARD_EXPLAIN.en}`],
};

/** Optional step 1 done if skipped (any token/progress) or player chose courtyard. */
export function missionStepState(
  snap: MissionProgress,
  opts?: { visitedCourtyard?: boolean },
): { current: number; statuses: ("done" | "active" | "pending")[] } {
  const statuses: ("done" | "active" | "pending")[] = MISSION_STEPS.map(() => "pending");
  const cardsDone = snap.cards.length >= CARDS;
  const driveDone = snap.hasFloor5Artifact;
  const powerDone = snap.power;
  const escaped = snap.phase === "over" && snap.result === "escaped";

  let current = 1;
  if (snap.power || snap.phase === "over") current = 5;
  else if (cardsDone && driveDone) current = 4;
  else if (cardsDone) current = 3;
  else if (
    snap.cards.length > 0 ||
    opts?.visitedCourtyard ||
    snap.hasFloor5Artifact
  ) {
    current = 2;
  }

  const step1Done =
    !!opts?.visitedCourtyard || snap.cards.length > 0 || driveDone || powerDone || current > 1;

  for (let i = 0; i < MISSION_STEP_COUNT; i++) {
    const n = i + 1;
    if (n < current) statuses[i] = "done";
    else if (n === current) statuses[i] = "active";
    else statuses[i] = "pending";
  }
  if (step1Done && current > 1) statuses[0] = "done";
  if (cardsDone) statuses[1] = current > 2 ? "done" : statuses[1];
  if (driveDone && cardsDone) statuses[2] = current > 3 ? "done" : statuses[2];
  if (powerDone) statuses[3] = current > 4 ? "done" : statuses[3];
  if (escaped) statuses[4] = "done";

  return { current, statuses };
}

export function missionHudLine(snap: MissionProgress, rooms?: RoomSkin[], visitedCourtyard?: boolean): string {
  const { current } = missionStepState(snap, { visitedCourtyard });
  const step = MISSION_STEPS[current - 1];
  const helix = helixRoomName(rooms);
  if (current === 3) return step.activeHi.replace("Helix", helix.split(" ")[0] ?? "Helix");
  if (current === 2) {
    const left = CARDS - snap.cards.length;
    return left > 0 ? `${step.activeHi} (${left} baaki)` : step.activeHi;
  }
  return step.activeHi;
}

export function missionHudLineEn(snap: MissionProgress, rooms?: RoomSkin[], visitedCourtyard?: boolean): string {
  const { current } = missionStepState(snap, { visitedCourtyard });
  const step = MISSION_STEPS[current - 1];
  const helix = helixRoomName(rooms);
  if (current === 3) return step.activeEn.replace("Helix", helix.split(" ")[0] ?? "Helix");
  if (current === 2) {
    const left = CARDS - snap.cards.length;
    return left > 0 ? `${step.activeEn} (${left} left)` : step.activeEn;
  }
  return step.activeEn;
}

export function missionHudLineForLocale(
  locale: Locale,
  snap: MissionProgress,
  rooms?: RoomSkin[],
  visitedCourtyard?: boolean,
): string {
  return locale === "hi" ? missionHudLine(snap, rooms, visitedCourtyard) : missionHudLineEn(snap, rooms, visitedCourtyard);
}

/** CCTV / TTS — same active step, with light context */
export function missionGuideLine(
  snap: Snapshot,
  me: { f: number; status: string },
  ctx: { nearLift: boolean; nearStairs: boolean; nearStreet: boolean; nearExit: boolean; stale: boolean },
  rooms?: RoomSkin[],
  visitedCourtyard?: boolean,
): { text: string; whisper?: boolean } {
  if (snap.phase !== "play" || me.status === "dead") {
    return { text: "" };
  }
  const { current } = missionStepState(snap, { visitedCourtyard });
  const base = missionHudLine(snap, rooms, visitedCourtyard);

  if (ctx.stale) {
    return { text: `${base} Seedhi left core — lift tab tak band.`, whisper: true };
  }
  if (me.f === STREET_F && current <= 2) {
    return { text: "Courtyard. Loot lo. Building entrance pe E — andar lobby.", whisper: true };
  }
  if (me.f === 0 && ctx.nearStreet && current === 1) {
    return { text: "E — bahar courtyard (optional). Ya seedhi se seedha zones.", whisper: true };
  }
  if (me.f === 0 && ctx.nearExit) {
    if (!snap.power) return { text: "Exit abhi band. Pehle Access Cards, drive, power.", whisper: true };
    if (!squadAtExit(snap.players)) {
      return { text: "Exit yahan — poori squad door pe lao. Phir E.", whisper: true };
    }
    return { text: "Sab ready. E — bahar niklo. Ab.", whisper: false };
  }
  if (ctx.nearStairs && current === 2) {
    return { text: `${base}`, whisper: false };
  }
  if (ctx.nearLift && current === 5 && snap.power) {
    return { text: "Lift. Neeche. Phir exit door — sab saath.", whisper: false };
  }
  return { text: base, whisper: current === 1 };
}

/** CCTV subtitles + optional click-to-speak (English). */
export function missionGuideLineEn(
  snap: Snapshot,
  me: { f: number; status: string },
  ctx: { nearLift: boolean; nearStairs: boolean; nearStreet: boolean; nearExit: boolean; stale: boolean },
  rooms?: RoomSkin[],
  visitedCourtyard?: boolean,
): { text: string; whisper?: boolean } {
  if (snap.phase !== "play" || me.status === "dead") return { text: "" };
  const { current } = missionStepState(snap, { visitedCourtyard });
  const base = missionHudLineEn(snap, rooms, visitedCourtyard);
  if (ctx.stale) {
    return { text: `${base} Take the stairs on the left core — lift stays off until power returns.`, whisper: true };
  }
  if (me.f === STREET_F && current <= 2) {
    return { text: "Courtyard loot. Press E at the building entrance to re-enter the lobby.", whisper: true };
  }
  if (me.f === 0 && ctx.nearStreet && current === 1) {
    return { text: "E — courtyard (optional). Or take the stairs straight to the zones.", whisper: true };
  }
  if (me.f === 0 && ctx.nearExit) {
    if (!snap.power) return { text: "Exit locked. Get every Access Card, the drive, then restore power.", whisper: true };
    if (!squadAtExit(snap.players)) {
      return { text: "Exit is here — bring the whole squad to the door, then press E.", whisper: true };
    }
    return { text: "Everyone's ready. Press E to escape.", whisper: false };
  }
  if (ctx.nearStairs && current === 2) return { text: base, whisper: false };
  if (ctx.nearLift && current === 5 && snap.power) {
    return { text: "Lift down to the lobby, then exit together.", whisper: false };
  }
  return { text: base, whisper: current === 1 };
}

export function missionGuideLineForLocale(
  locale: Locale,
  snap: Snapshot,
  me: { f: number; status: string },
  ctx: Parameters<typeof missionGuideLine>[2],
  rooms?: RoomSkin[],
  visitedCourtyard?: boolean,
): { text: string; whisper?: boolean } {
  return locale === "hi"
    ? missionGuideLine(snap, me, ctx, rooms, visitedCourtyard)
    : missionGuideLineEn(snap, me, ctx, rooms, visitedCourtyard);
}

export const GUIDE_MATCH_START_MISSION: { text: string; textEn: string } = {
  text: "Sun. Paanch kaam. Courtyard optional. Access Cards. Helix drive. Power. Sab saath bahar. Das minute.",
  textEn: "Five jobs. Optional courtyard. Access Cards. Helix drive. Power on. Escape together. Ten minutes.",
};

export function resultsMissionHi(result: Result | null, escaped: boolean): string {
  if (result === "escaped") return "Jeet — building chhod di, squad safe.";
  if (result === "time") return "Haar — time khatam, andar hi reh gaye.";
  if (result === "down") return "Haar — poori squad down, koi bacha nahi.";
  return "Khel khatam.";
}

export function matchOverlayVisible(elapsedSeconds: number, dismissed: boolean): boolean {
  return !dismissed && elapsedSeconds < 18;
}

export function matchElapsedFromSnap(snap: Snapshot): number {
  return Math.max(0, MATCH_SECONDS - snap.timer);
}