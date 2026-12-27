/** Hindi / English UI copy — CCTV subtitles in shared/guide.ts (voice on click only). */

export type Locale = "hi" | "en";

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_LABELS: Record<Locale, string> = {
  hi: "हिंदी",
  en: "English",
};

type Bilingual = { hi: string; en: string };

const S = {
  gameTitle: { hi: "Deadshift", en: "Deadshift" },
  tagline: { hi: "Co-op office horror — 10 minute mein niklo", en: "Co-op office horror — escape in 10 minutes" },
  homeBlurb: {
    hi: "Random horror zones. Access Cards, power, seedhi ya lift. Optional courtyard loot. Saath mein bahar niklo.",
    en: "Random horror zones. Access Cards, power, stairs or lift. Optional courtyard. Escape together.",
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
  zombiesLeft: { hi: "Zombies bache", en: "Zombies left" },
  health: { hi: "SEHAT", en: "HEALTH" },
  armourStyle: { hi: "COVER", en: "COVER" },
  minimap: { hi: "MAP", en: "MAP" },
  currentStep: { hi: "ABHI KARO", en: "CURRENT STEP" },
  cameraTpp: { hi: "Peeche ka view (GTA style)", en: "Over-shoulder view (GTA style)" },
  cameraFps: { hi: "Aankhon ka view — V dabao", en: "First-person — press V" },
  cameraToggle: { hi: "Aankhon ka view / peeche ka view", en: "First / third person" },
  controlsHint: {
    hi: "WASD chalo · Shift daudo · LMB daba ke rakho = AK-47 auto fire · RMB red-dot aim · R reload · G grenade · E sab · V peeche ka view",
    en: "WASD move · Shift sprint · Hold LMB AK-47 auto fire · RMB red-dot aim · R reload · G grenade · E interact · V third person",
  },
  ctlAutoFire: { hi: "AK-47 auto fire (daba ke rakho)", en: "AK-47 auto fire" },
  ctlGrenade: { hi: "Grenade phenko", en: "Grenade" },
  reloadPrompt: { hi: "Reload karo", en: "Reload" },
  grenadeSlot: { hi: "Frag grenade — G dabao", en: "Frag grenade — press G" },
  clickToPlay: { hi: "Khelne ke liye click karo", en: "Click to play" },
  gameKeepsRunning: { hi: "Yahan aate hi game chalti rahegi.", en: "The game keeps running while you're here." },
  leaveGame: { hi: "Game chhod do", en: "Leave the game" },
  signalLost: { hi: "Signal khatam", en: "Signal lost" },
  playAgain: { hi: "Phir se khelo", en: "Play again" },
  playHint: { hi: "Hint suno (English)", en: "Play hint" },
  cctvHint: { hi: "Hint", en: "Hint" },
  close: { hi: "Band karo", en: "Close" },
  missionBrief: { hi: "Mission tip", en: "Mission tip" },
  cctvSubtitles: {
    hi: "CCTV sirf subtitles — awaaz ke liye Play hint dabao.",
    en: "CCTV subtitles only — tap Play hint for a short voice line.",
  },
  localeNoteHi: {
    hi: "UI Hindi/Hinglish. Awaaz automatic nahi — sirf button click par short English hint.",
    en: "Hindi UI text. No auto voice — short English hints only when you tap buttons.",
  },
  localeNoteEn: {
    hi: "English UI. Koi automatic awaaz nahi — hint button dabao.",
    en: "English UI. No automatic voice — tap hint buttons when you want audio.",
  },
  musicRoom: { hi: "Room music", en: "Room music" },
  musicOn: { hi: "On", en: "On" },
  musicOff: { hi: "Off", en: "Off" },
  musicRoomNoteOn: {
    hi: "Lobby mein chill music, mission mein mood ke hisaab se track, jeet/haar pe chhota jingle. SFX alag.",
    en: "Chill lobby music, a mission track that matches the mood, and a jingle when the match ends. SFX stay on.",
  },
  moodTitle: { hi: "Game ka mood", en: "Game mood" },
  moodHorror: { hi: "👻 Horror", en: "👻 Horror" },
  moodFun: { hi: "🎉 Fun", en: "🎉 Fun" },
  moodHorrorNote: {
    hi: "Andhera, jump scares, udaas music — asli Deadshift.",
    en: "Dark halls, jump scares, moody music — classic Deadshift.",
  },
  moodFunNote: {
    hi: "Roshan office, koi jump scare nahi, mazedaar zombies, josh bhara music aur confetti!",
    en: "Bright office, no jump scares, silly zombies, upbeat music and confetti!",
  },
  moodHostOnly: { hi: "Sirf host mood badal sakta hai.", en: "Only the host can change the mood." },
  funCheerCard: { hi: "Shabaash! Access Card mil gaya", en: "Nice one! Access Card secured" },
  funCheerPower: { hi: "Bijli wapas! Ab bahar niklo", en: "Power's back! Head for the exit" },
  musicRoomNoteOff: {
    hi: "Room music band — sirf game sounds.",
    en: "Room music off — only gameplay sounds.",
  },
  musicPersonal: { hi: "Mera music", en: "My music" },
  musicPersonalMuted: { hi: "Muted (sirf tumhare liye)", en: "Muted (just for you)" },
  musicPersonalOn: { hi: "On (room allow kare to)", en: "On (if room allows)" },
  floorWord: { hi: "मंज़िल", en: "FLOOR" },
  lobbyWord: { hi: "लॉबी", en: "LOBBY" },
  streetWord: { hi: "सड़क / आँगन", en: "STREET / COURTYARD" },
  stairsWord: { hi: "Seedhi", en: "Stairs" },
} as const satisfies Record<string, Bilingual>;

export type StringKey = keyof typeof S;

export function t(locale: Locale, key: StringKey): string {
  const row = S[key];
  return locale === "hi" ? row.hi : row.en;
}

export function localeFromSnap(v: unknown): Locale {
  return v === "hi" ? "hi" : "en";
}