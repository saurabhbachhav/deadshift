// Game-facing audio API (synthesised — no asset files).

import { BgmVariant, SadAmbientMusic } from "./ambientMusic";
import { isPersonalBgmMuted } from "./bgmPrefs";
import { BgmTrack, Mood, resolveBgmVariant } from "../shared/settings";
import type { Phase, Result } from "../shared/game";
import { LoopKind, MusicLoop, playCheer, playSting } from "./audio/moodMusic";
import { disposeBus, isMuted, setMasterVolume as setBusVolume, setMuted as setBusMuted, getMasterVolume } from "./audio/bus";
import { HorrorAmbience } from "./audio/ambience";
import { playSfx, SfxName, stepForFloor, StepSurface } from "./audio/sfx";

export type SoundName = SfxName;

export { stepForFloor };
export type { StepSurface };

let ambience: HorrorAmbience | null = null;
let sadMusic: SadAmbientMusic | null = null;
let sadVariant: BgmVariant = "a";

const DUCK_SFX: Set<SfxName> = new Set([
  "pistol", "shotgun", "smg", "rifle", "hit", "head", "kill", "hurt",
  "reload", "reloadMag", "reloadSlide", "blackout", "burst", "stalker",
  "scareSting", "scareLunge", "scareWhisper", "win", "over", "power", "door",
]);

export function play(name: SoundName, volume = 1, floorOrSurface?: number | StepSurface) {
  let ok = true;
  if (name === "step" && typeof floorOrSurface === "number") {
    ok = !!playSfx("step", volume, stepForFloor(floorOrSurface));
  } else if (name === "step" && typeof floorOrSurface === "string") {
    ok = !!playSfx("step", volume, floorOrSurface);
  } else {
    ok = !!playSfx(name, volume);
  }
  if (ok && DUCK_SFX.has(name)) {
    sadMusic?.duck(name === "pistol" || name === "smg" || name === "rifle" ? 140 : 220);
    moodLoop?.duck(name === "pistol" || name === "smg" || name === "rifle" ? 140 : 220, 0.3);
    ambience?.duck(name === "pistol" || name === "smg" ? 120 : 200);
  }
  return ok;
}

export function playScare(kind: "scream" | "lightsCut" | "lunge" | "whisper") {
  switch (kind) {
    case "scream":
      play("scareSting");
      break;
    case "lightsCut":
      play("blackout");
      break;
    case "lunge":
      play("scareLunge");
      break;
    case "whisper":
      play("scareWhisper");
      break;
  }
  sadMusic?.duck(450, 0.5);
  ambience?.duck(400);
}

export function startSadMusic(mode: "lobby" | "play", variant: BgmVariant = sadVariant) {
  sadMusic?.dispose();
  sadVariant = variant;
  sadMusic = new SadAmbientMusic(variant);
  sadMusic.start(mode);
}

const CROSSFADE_SEC = 1.5;
let moodLoop: MusicLoop | null = null;
let lastMusicPhase: Phase | undefined;

function setLoop(kind: LoopKind, delay = 0) {
  if (moodLoop?.kind === kind) return;
  moodLoop?.stop(CROSSFADE_SEC);
  moodLoop = new MusicLoop(kind);
  moodLoop.start(CROSSFADE_SEC, delay);
}

function stopLoop(fade = CROSSFADE_SEC) {
  moodLoop?.stop(fade);
  moodLoop = null;
}

/**
 * Lobby and results: chill loop. Mission: upbeat loop in Fun mode, the original sad bed (track choice, rotate)
 * in Horror mode. Entering results plays a win or lose sting first.
 */
export function applyBgmFromSnap(
  phase: Phase | undefined,
  timer: number,
  track: BgmTrack,
  roomCode: string,
  roomBgmEnabled: boolean,
  mood: Mood,
  result: Result | null,
) {
  const from = lastMusicPhase;
  lastMusicPhase = phase;
  if (!roomBgmEnabled || isPersonalBgmMuted()) {
    stopMusic();
    return;
  }
  if (phase === "play" && mood === "horror") {
    stopLoop();
    const variant = resolveBgmVariant(track, roomCode, timer);
    if (sadMusic && sadVariant === variant) {
      sadMusic.setMode("play");
      return;
    }
    startSadMusic("play", variant);
    return;
  }
  if (sadMusic) {
    sadMusic.fadeOutAndDispose(CROSSFADE_SEC);
    sadMusic = null;
  }
  if (phase === "play") return setLoop("mission");
  if (phase === "over" && from === "play") {
    stopLoop(0.4);
    const len = playSting(result === "escaped" ? "win" : "lose");
    return setLoop("lobby", len + 0.5);
  }
  setLoop("lobby");
}

/** Silences all background music (room off, personal mute, leaving). */
export function stopMusic() {
  stopSadMusic();
  stopLoop(0.4);
}

export function stopSadMusic() {
  sadMusic?.dispose();
  sadMusic = null;
}

/** Fun-mode objective cheer. */
export { playCheer };

export function setMasterVolume(v: number) {
  setBusVolume(v);
  sadMusic?.refreshVolume();
  moodLoop?.refreshVolume();
}

export function setMuted(m: boolean) {
  setBusMuted(m);
  sadMusic?.refreshVolume();
  moodLoop?.refreshVolume();
}

/** Low office drone + HVAC; returns stop + stress updater. */
export function startAmbience() {
  ambience?.dispose();
  ambience = new HorrorAmbience();
  const stop = ambience.start();
  return () => {
    stop();
    ambience = null;
  };
}

export function setAmbienceStress(hp: number, maxHp: number, huntedNearby: boolean) {
  const level = 1 - hp / maxHp;
  ambience?.setStress(hp <= maxHp * 0.35 ? Math.max(level, 0.35) : level * 0.5, huntedNearby);
}

export function duckAmbience(ms: number) {
  ambience?.duck(ms);
}

export function disposeAudio() {
  ambience?.dispose();
  ambience = null;
  stopSadMusic();
  stopLoop(0);
  lastMusicPhase = undefined;
  disposeBus();
}

export { getMasterVolume, isMuted } from "./audio/bus";