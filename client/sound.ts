// Game-facing audio API (synthesised — no asset files).

import { BgmVariant, SadAmbientMusic } from "./ambientMusic";
import { isPersonalBgmMuted } from "./bgmPrefs";
import { BgmTrack, resolveBgmVariant } from "../shared/settings";
import type { Phase } from "../shared/game";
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

/** Keep procedural/file bed aligned with lobby track choice (and rotate). */
export function applyBgmFromSnap(
  phase: Phase | undefined,
  timer: number,
  track: BgmTrack,
  roomCode: string,
  roomBgmEnabled: boolean,
) {
  if (!roomBgmEnabled || isPersonalBgmMuted()) {
    stopSadMusic();
    return;
  }
  const variant = resolveBgmVariant(track, roomCode, timer);
  const mode: "lobby" | "play" = phase === "play" ? "play" : "lobby";
  if (sadMusic && sadVariant === variant) {
    sadMusic.setMode(mode);
    return;
  }
  startSadMusic(mode, variant);
}

export function setSadMusicMode(mode: "lobby" | "play") {
  sadMusic?.setMode(mode);
}

export function stopSadMusic() {
  sadMusic?.dispose();
  sadMusic = null;
}

export function setMasterVolume(v: number) {
  setBusVolume(v);
  sadMusic?.refreshVolume();
}

export function setMuted(m: boolean) {
  setBusMuted(m);
  sadMusic?.refreshVolume();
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
  disposeBus();
}

export { getMasterVolume, isMuted } from "./audio/bus";