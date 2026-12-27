/** Hindi / English UI copy — CCTV guide lines stay in shared/guide.ts */

export type Locale = "hi" | "en";

export const DEFAULT_LOCALE: Locale = "hi";

export const LOCALE_LABELS: Record<Locale, string> = {
  hi: "हिंदी",
  en: "English",
};

type Bilingual = { hi: string; en: string };

const S = {
  gameTitle: { hi: "Deadshift", en: "Deadshift" },
  tagline: { hi: "Co-op office horror — 10 minute mein niklo", en: "Co-op office horror — escape in 10 minutes" },
  homeBlurb: {
    hi: "Random horror zones. Tokens, power, seedhi ya lift. Optional courtyard loot. Saath mein bahar niklo.",
    en: "Random horror zones. Tokens, power, stairs or lift. Optional courtyard. Escape together.",
  },
  signIn: { hi: "Visitor sign-in", en: "Visitor sign-in" },
  yourName: { hi: "Tumhara naam", en: "Your name" },
  roomCode: { hi: "Room code", en: "Room code" },
  joinRoom: { hi: "Is room mein jao", en: "Join this room" },
  createRoom: { hi: "Naya room banao", en: "Create a new room" },
  nameMissing: { hi: "Naam likho — squad ko pata chale kaun mara.", en: "Enter your name so your squad knows who to blame." },
  callingLift: { hi: "Lift bula rahe hain…", en: "Calling the lift…" },
  playersNeed: { hi: "1–6 players. Laptop + keyboard + mouse.", en: "1–6 players. Laptop with keyboard and mouse." },
  language: { hi: "Bhasha / Language", en: "Language" },
  outbreakLevel: { hi: "OUTBREAK LEVEL", en: "OUTBREAK LEVEL" },
  health: { hi: "SEHAT", en: "HEALTH" },
  armourStyle: { hi: "COVER", en: "COVER" },
  minimap: { hi: "MAP", en: "MAP" },
  currentStep: { hi: "ABHI KARO", en: "CURRENT STEP" },
  cameraTpp: { hi: "Peeche ka view (GTA style)", en: "Over-shoulder view (GTA style)" },
  cameraFps: { hi: "Aankhon ka view — V dabao", en: "First-person — press V" },
  controlsHint: {
    hi: "WASD chalo · Shift daudo · V view · LMB goli · RMB aim · E sab · R reload",
    en: "WASD move · Shift sprint · V view · LMB shoot · RMB aim · E interact · R reload",
  },
  clickToPlay: { hi: "Khelne ke liye click karo", en: "Click to play" },
  gameKeepsRunning: { hi: "Yahan aate hi game chalti rahegi.", en: "The game keeps running while you're here." },
  leaveGame: { hi: "Game chhod do", en: "Leave the game" },
  signalLost: { hi: "Signal khatam", en: "Signal lost" },
  playAgain: { hi: "Phir se khelo", en: "Play again" },
} as const satisfies Record<string, Bilingual>;

export type StringKey = keyof typeof S;

export function t(locale: Locale, key: StringKey): string {
  const row = S[key];
  return locale === "hi" ? row.hi : row.en;
}

export function localeFromSnap(v: unknown): Locale {
  return v === "en" ? "en" : "hi";
}