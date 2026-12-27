// Floor 5 — Helix Analytics sealed wing. Environmental clues are data flags, not 3D props yet.

/** Player-facing floor number (index 0 = floor 1). */
export const FLOOR5_DISPLAY = 5;
/** Building array index for floor 5. */
export const FLOOR5_INDEX = 4;

/** Item kind for the macGuffin — extend ItemKind in shared/game.ts when wiring. */
export const HELIX_ARTIFACT_KIND = "drive" as const;
export const HELIX_ARTIFACT_ID = "helix_encrypted_drive";

/** Fictional company behind the sealed wing (public sign on floor 5 may still say another tenant). */
export const HELIX_WING = {
  brand: "Helix Analytics",
  tagline: "We model panic so you don't have to.",
  survivorName: "Priya",
  survivorRole: "night analyst",
} as const;

export type ClueId =
  | "pa_floor5_warning"
  | "stair5_smear"
  | "wing_redacted_memo"
  | "radio_survivor_ping"
  | "specimen_led_flicker"
  | "drive_recovered";

export interface Clue {
  id: ClueId;
  /** Shown as a fleeting subtitle or inspect toast — never blocks input. */
  line: string;
  /** Optional PA/radio speaker label. */
  speaker?: string;
}

export const CLUES: Record<ClueId, Clue> = {
  pa_floor5_warning: {
    id: "pa_floor5_warning",
    speaker: "Building PA",
    line: "Reminder: Floor five east wing is sealed. Do not enter without clearance.",
  },
  stair5_smear: {
    id: "stair5_smear",
    line: "Dark smear on the step. Someone was dragged toward the east wing.",
  },
  wing_redacted_memo: {
    id: "wing_redacted_memo",
    line: "Memo — PROJECT ████: If containment fails, secure the drive. ███ AUTHORISED ONLY.",
  },
  radio_survivor_ping: {
    id: "radio_survivor_ping",
    speaker: `${HELIX_WING.survivorName} (radio)`,
    line: "Team? I'm on five — east wing. They're at the door. Find the black drive… please.",
  },
  specimen_led_flicker: {
    id: "specimen_led_flicker",
    line: "Specimen tanks blink in the dark. Whatever Helix grew here is still warm.",
  },
  drive_recovered: {
    id: "drive_recovered",
    speaker: `${HELIX_WING.survivorName} (radio)`,
    line: "That's it. Now power — the lift — I'll be at the stairwell.",
  },
};

export type StoryBeatId =
  | "first_whisper"
  | "floor5_threshold"
  | "first_clue_memo"
  | "radio_ping"
  | "artifact_pickup"
  | "fuse_without_drive_hint"
  | "power_surge"
  | "caretaker_intro";

export interface StoryBeat {
  id: StoryBeatId;
  /** Radio / PA one-liner for client/voice.ts — English + light Hinglish. */
  line: string;
  speaker?: string;
  /** Suggested scare hook for client/scares.ts */
  scare?: "blackout" | "whisper" | "stalker" | "door";
}

const PRIYA_RADIO = `${HELIX_WING.survivorName} (radio)`;

export const STORY_BEATS: Record<StoryBeatId, StoryBeat> = {
  first_whisper: {
    id: "first_whisper",
    speaker: "Building PA",
    line: "Unscheduled activity on floor paanch. Please remain on your floor.",
    scare: "whisper",
  },
  floor5_threshold: {
    id: "floor5_threshold",
    line: "The air on floor five tastes like metal and old coffee.",
    scare: "door",
  },
  first_clue_memo: {
    id: "first_clue_memo",
    line: CLUES.wing_redacted_memo.line,
  },
  radio_ping: {
    id: "radio_ping",
    speaker: PRIYA_RADIO,
    line: CLUES.radio_survivor_ping.line,
    scare: "whisper",
  },
  artifact_pickup: {
    id: "artifact_pickup",
    speaker: PRIYA_RADIO,
    line: CLUES.drive_recovered.line,
  },
  fuse_without_drive_hint: {
    id: "fuse_without_drive_hint",
    speaker: "Fuse box",
    line: "ACCESS DENIED. Helix encryption required. Find the drive on floor five.",
  },
  power_surge: {
    id: "power_surge",
    speaker: "Building PA",
    line: "Power restored. Lift online. Evacuate floor one immediately.",
    scare: "blackout",
  },
  caretaker_intro: {
    id: "caretaker_intro",
    speaker: "???",
    line: "Helix ka raaz yahin hai. Tum sab interns ho… main Caretaker hoon.",
    scare: "stalker",
  },
};

/** Inputs the server or client already has each tick. */
export interface ClueProgress {
  elapsed: number;
  floor5Entered: boolean;
  anyoneOnFloor5: boolean;
  hasFloor5Card: boolean;
  hasFloor5Artifact: boolean;
  power: boolean;
  /** Clues already shown this match (server-authoritative when wired). */
  found: ClueId[];
}

/** Unlock environmental clues from progress — pure, idempotent. */
export function cluesUnlocked(progress: ClueProgress): ClueId[] {
  const out: ClueId[] = [];
  if (progress.elapsed >= 20) out.push("pa_floor5_warning");
  if (progress.floor5Entered && progress.elapsed >= 25) out.push("stair5_smear");
  if (progress.anyoneOnFloor5) out.push("wing_redacted_memo", "specimen_led_flicker");
  if (progress.anyoneOnFloor5 && progress.elapsed >= 40) out.push("radio_survivor_ping");
  if (progress.hasFloor5Artifact) out.push("drive_recovered");
  return out.filter((id) => !progress.found.includes(id));
}

export interface BeatProgress extends ClueProgress {
  /** Story beats already fired this match. */
  fired: StoryBeatId[];
  caretakerSeen: boolean;
}

/** Next beats to fire (0–2 per call). Integrator sends `story` WS events or uses client StoryBeats. */
export function beatsToFire(progress: BeatProgress): StoryBeatId[] {
  const next: StoryBeatId[] = [];
  const push = (id: StoryBeatId) => {
    if (!progress.fired.includes(id)) next.push(id);
  };
  if (progress.elapsed >= 30 && progress.floor5Entered === false) push("first_whisper");
  if (progress.anyoneOnFloor5) push("floor5_threshold");
  if (progress.anyoneOnFloor5 && progress.elapsed >= 35) push("first_clue_memo");
  if (progress.anyoneOnFloor5 && progress.elapsed >= 50) push("radio_ping");
  if (progress.hasFloor5Artifact) push("artifact_pickup");
  if (progress.power) push("power_surge");
  if (progress.caretakerSeen) push("caretaker_intro");
  return next;
}

/** User-facing message when squad hits fuse box without the drive. */
export function fuseDeniedMessage(): string {
  return STORY_BEATS.fuse_without_drive_hint.line;
}