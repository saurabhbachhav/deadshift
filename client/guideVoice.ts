// Hindi CCTV guide narrator — browser speechSynthesis only, no external APIs.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function scoreHindiVoice(v: SpeechSynthesisVoice): number {
  const n = v.name.toLowerCase();
  let s = 0;
  if (/^hi(-|_)/i.test(v.lang)) s += 12;
  if (/google.*hindi|हिन्दी|हिंदी/.test(n)) s += 14;
  if (/swara|lekha|neerja|heera|madhur|kajal/i.test(n)) s += 10;
  if (/neural|premium|natural|enhanced/i.test(n)) s += 6;
  if (v.localService) s += 2;
  if (/^en[-_]IN/i.test(v.lang)) s += 4;
  return s;
}

export function pickHindiGuideVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  const voices = synth.getVoices();
  if (!voices.length) return null;
  const ranked = [...voices].sort((a, b) => scoreHindiVoice(b) - scoreHindiVoice(a));
  const hindi = ranked.find((v) => /^hi(-|_)/i.test(v.lang));
  if (hindi) return hindi;
  const indian = ranked.find((v) => /^en[-_]IN/i.test(v.lang));
  return indian ?? null;
}

export type HindiVoiceStatus = { hasHindi: boolean; voiceName: string | null; lobbyHint: string };

export function hindiVoiceStatus(synth: SpeechSynthesis | null): HindiVoiceStatus {
  if (!synth) {
    return {
      hasHindi: false,
      voiceName: null,
      lobbyHint: "Is browser me awaaz nahi chalegi — Chrome ya Edge try karo.",
    };
  }
  const voices = synth.getVoices();
  const hindi = voices.filter((v) => /^hi(-|_)/i.test(v.lang));
  const picked = pickHindiGuideVoice(synth);
  const hasHindi = hindi.length > 0;
  const lobbyHint = hasHindi
    ? `Guide awaaz: ${picked?.name ?? hindi[0].name} (Hindi).`
    : "Zyada realistic Hindi guide ke liye macOS System Settings → Accessibility → Spoken Content se Hindi voice download karo, phir browser restart karo.";
  return { hasHindi, voiceName: picked?.name ?? null, lobbyHint };
}

export interface GuideSpeakOptions {
  volume?: number;
  whisper?: boolean;
}

/** Queued Hindi narrator so lines never talk over each other. */
export class GuideVoice {
  private synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  private voice: SpeechSynthesisVoice | null = null;
  private queue: { text: string; volume: number }[] = [];
  private busy = false;
  private disposed = false;
  private voicesReady = false;

  constructor() {
    if (!this.synth) return;
    const load = () => {
      this.voice = pickHindiGuideVoice(this.synth!);
      this.voicesReady = true;
    };
    load();
    this.synth.addEventListener("voiceschanged", load, { once: false });
  }

  getStatus(): HindiVoiceStatus {
    return hindiVoiceStatus(this.synth);
  }

  speak(text: string, { volume = 0.88, whisper = false }: GuideSpeakOptions = {}) {
    if (!this.synth || this.disposed || !text.trim()) return;
    const vol = clamp(whisper ? volume * 0.72 : volume, 0.15, 1);
    this.queue.push({ text: text.trim(), volume: vol });
    this.pump();
  }

  dispose() {
    this.disposed = true;
    this.queue = [];
    this.synth?.cancel();
  }

  private pump() {
    if (this.busy || !this.queue.length || !this.synth || this.disposed) return;
    const { text, volume } = this.queue.shift()!;
    if (!this.voicesReady || !this.voice) this.voice = pickHindiGuideVoice(this.synth);

    const u = new SpeechSynthesisUtterance(text);
    const useHindi = this.voice && /^hi(-|_)/i.test(this.voice.lang);
    u.lang = useHindi ? this.voice!.lang : "hi-IN";
    if (this.voice) u.voice = this.voice;
    u.volume = volume * (0.94 + Math.random() * 0.08);
    u.pitch = clamp(0.95 + (Math.random() - 0.5) * 0.06, 0.85, 1.05);
    u.rate = clamp(0.92 + (Math.random() - 0.5) * 0.04, 0.82, 1);

    this.busy = true;
    u.onend = () => {
      this.busy = false;
      this.pump();
    };
    u.onerror = () => {
      this.busy = false;
      this.pump();
    };
    try {
      this.synth.speak(u);
    } catch {
      this.busy = false;
    }
  }
}