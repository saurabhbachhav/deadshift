import type { Snapshot } from "../shared/game";
import type { Locale } from "../shared/i18n-hi";
import { GUIDE_MATCH_START, guideFloorChange, securityGuideLine } from "../shared/guide";
import { STATIONS, toWorld } from "../shared/game";

const STALE_MS = 90_000;

export type GuideHudLine = { text: string; speaker?: string; whisper?: boolean };

export class SecurityGuide {
  private lastKey = "";
  private lastAt = 0;
  private progressStamp = "";
  /** Set from HUD when player visits courtyard — optional mission step 1. */
  visitedCourtyard = false;

  reset() {
    this.lastKey = "";
    this.lastAt = 0;
    this.progressStamp = "";
    this.visitedCourtyard = false;
  }

  setVisitedCourtyard(v: boolean) {
    this.visitedCourtyard = v;
  }

  tick(
    snap: Snapshot,
    me: { id: string; f: number; x: number; z: number; status: string },
    _serverProgressKey: string,
    onLine: (line: GuideHudLine | null) => void,
  ) {
    if (snap.phase !== "play") {
      onLine(null);
      return;
    }
    const stamp = `${snap.cards.length}:${snap.hasFloor5Artifact}:${snap.power}`;
    if (stamp !== this.progressStamp) {
      this.progressStamp = stamp;
      this.lastAt = performance.now();
    }
    const stale = performance.now() - this.lastAt > STALE_MS;
    const liftCell = STATIONS.lift.cell;
    const nearLift = me.f >= 0 && Math.hypot(me.x - toWorld(liftCell[0]), me.z - toWorld(liftCell[1])) < 4;
    const stairCells = [STATIONS.up.cell, STATIONS.down.cell];
    const nearStairs = me.f >= 0 && stairCells.some(([cx, cz]) => Math.hypot(me.x - toWorld(cx), me.z - toWorld(cz)) < 3.5);
    const nearStreet =
      me.f === 0 &&
      Math.hypot(me.x - toWorld(STATIONS.street.cell[0]), me.z - toWorld(STATIONS.street.cell[1])) < 3.2;
    const nearExit =
      me.f === 0 &&
      Math.hypot(me.x - toWorld(STATIONS.exit.cell[0]), me.z - toWorld(STATIONS.exit.cell[1])) < 3.2;

    const locale: Locale = snap.locale === "hi" ? "hi" : "en";
    const line = securityGuideLine(snap, me, {
      nearLift,
      nearStairs,
      nearStreet,
      nearExit,
      stale,
      visitedCourtyard: this.visitedCourtyard,
    }, locale);
    if (!line) return;
    const key = `${line.speaker}:${line.text}`;
    if (key === this.lastKey && performance.now() - this.lastAt < 8000 && !stale) return;
    this.lastKey = key;
    this.lastAt = performance.now();
    onLine({ text: line.text, speaker: line.speaker, whisper: line.whisper });
  }

  onMatchStart(locale: Locale, onLine: (line: GuideHudLine) => void) {
    onLine(GUIDE_MATCH_START(locale));
  }

  onFloorChange(f: number, roomName: string, locale: Locale, onLine: (line: GuideHudLine) => void) {
    onLine(guideFloorChange(f, roomName, locale));
  }
}