// Client-side cinematic beats — whispers, subtitles, scare hooks. No blocking dialogs.

import type { Snapshot } from "../shared/game";
import { MATCH_SECONDS } from "../shared/game";
import {
  CLUES,
  ClueId,
  FLOOR5_INDEX,
  StoryBeatId,
  STORY_BEATS,
  beatsToFire,
  cluesUnlocked,
} from "../shared/floor5Mystery";
import { ThrillerState, hudWhisper, matchElapsed, storyPhase } from "../shared/thriller";

export interface StoryBeatHooks {
  /** Flickering subtitle at bottom of HUD. */
  onSubtitle: (text: string, speaker?: string, ms?: number) => void;
  /** Optional TTS — wire to client/voice.ts speakZombieLine or a generic speak(). */
  onSpeak?: (text: string, speaker?: string) => void;
  /** Wire to engine scare / scares.ts */
  onScare?: (kind: NonNullable<(typeof STORY_BEATS)[StoryBeatId]["scare"]>) => void;
  /** Extra HUD objective line override */
  onPhase?: (phase: ReturnType<typeof storyPhase>, whisper: string | null) => void;
}

export class StoryBeats {
  private floor5Entered = false;
  private foundClues = new Set<ClueId>();
  private fired = new Set<StoryBeatId>();
  private caretakerSeen = false;
  private lastPhase: ReturnType<typeof storyPhase> | null = null;

  reset() {
    this.floor5Entered = false;
    this.foundClues.clear();
    this.fired.clear();
    this.caretakerSeen = false;
    this.lastPhase = null;
  }

  /** Call when server snap includes hasFloor5Artifact / clueFound — until then, client infers visitation. */
  ingestSnapshot(snap: Snapshot, hooks: StoryBeatHooks, extra?: Partial<Pick<ThrillerState, "hasFloor5Artifact">>) {
    for (const p of snap.players) {
      if (p.f === FLOOR5_INDEX && p.status !== "dead") this.floor5Entered = true;
    }
    for (const z of snap.zombies) {
      if (z.kind === "stalker" && z.f === FLOOR5_INDEX) this.caretakerSeen = true;
    }

    const state = this.toState(snap, extra?.hasFloor5Artifact ?? false);
    const phase = storyPhase(state);
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      hooks.onPhase?.(phase, hudWhisper(state));
    }

    const elapsed = matchElapsed(snap.timer);
    const anyoneOnFloor5 = snap.players.some((p) => p.status === "up" && p.f === FLOOR5_INDEX);
    const hasFloor5Card = snap.cards.includes(FLOOR5_INDEX);

    for (const id of cluesUnlocked({
      elapsed,
      floor5Entered: this.floor5Entered,
      anyoneOnFloor5,
      hasFloor5Card,
      hasFloor5Artifact: extra?.hasFloor5Artifact ?? false,
      power: snap.power,
      found: Array.from(this.foundClues),
    })) {
      const clue = CLUES[id];
      this.foundClues.add(id);
      hooks.onSubtitle(clue.line, clue.speaker, 5000);
    }

    for (const id of beatsToFire({
      elapsed,
      floor5Entered: this.floor5Entered,
      anyoneOnFloor5,
      hasFloor5Card,
      hasFloor5Artifact: extra?.hasFloor5Artifact ?? false,
      power: snap.power,
      found: Array.from(this.foundClues),
      fired: Array.from(this.fired),
      caretakerSeen: this.caretakerSeen,
    })) {
      const beat = STORY_BEATS[id];
      this.fired.add(id);
      hooks.onSubtitle(beat.line, beat.speaker, 6000);
      hooks.onSpeak?.(beat.line, beat.speaker);
      if (beat.scare) hooks.onScare?.(beat.scare);
    }
  }

  private toState(snap: Snapshot, hasFloor5Artifact: boolean): ThrillerState {
    return {
      phase: snap.phase,
      result: snap.result,
      timer: snap.timer,
      cards: snap.cards,
      power: snap.power,
      hasFloor5Artifact,
      floor5Entered: this.floor5Entered,
      players: snap.players.map((p) => ({ f: p.f, status: p.status })),
    };
  }
}