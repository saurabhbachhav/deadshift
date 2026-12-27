// Hindi CCTV guide — deep, calm, authoritative (Big Boss tone). Browser TTS + light reverb only.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function scoreMaleHindiVoice(v: SpeechSynthesisVoice): number {
  const n = v.name.toLowerCase();
  let s = 0;
  if (/^hi(-|_)/i.test(v.lang)) s += 14;
  if (/lekha|neerja|swara|heera|kajal|madhur/i.test(n)) s -= 8; // prefer male-presenting names when listed
  if (/kunal|rishi|advait|amit|omkar|pratik|male|deep/i.test(n)) s += 12;
  if (/google.*hindi|हिन्दी|हिंदी/.test(n)) s += 10;
  if (/neural|premium|enhanced/i.test(n)) s += 5;
  if (v.localService) s += 2;
  if (/^en[-_]IN/i.test(v.lang)) s += 6;
  if (/daniel|alex|fred|male/i.test(n)) s += 4;
  return s;
}

export function pickHindiGuideVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  const voices = synth.getVoices();
  if (!voices.length) return null;
  const ranked = [...voices].sort((a, b) => scoreMaleHindiVoice(b) - scoreMaleHindiVoice(a));
  return ranked.find((v) => /^hi(-|_)/i.test(v.lang)) ?? ranked.find((v) => /^en[-_]IN/i.test(v.lang)) ?? ranked[0] ?? null;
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
  const hindi = synth.getVoices().filter((v) => /^hi(-|_)/i.test(v.lang));
  const picked = pickHindiGuideVoice(synth);
  const lobbyHint = hindi.length
    ? `Guide (Boss tone): ${picked?.name ?? hindi[0].name}. macOS par Hindi male voice download karke browser restart karo.`
    : "Zyada realistic Hindi guide ke liye macOS System Settings → Accessibility → Spoken Content se Hindi voice download karo, phir browser restart karo.";
  return { hasHindi: hindi.length > 0, voiceName: picked?.name ?? null, lobbyHint };
}

export interface GuideSpeakOptions {
  volume?: number;
  whisper?: boolean;
}

export class GuideVoice {
  private synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  private ctx: AudioContext | null = null;
  private dry: GainNode | null = null;
  private wet: GainNode | null = null;
  private voice: SpeechSynthesisVoice | null = null;
  private queue: { text: string; volume: number; whisper: boolean }[] = [];
  private busy = false;
  private disposed = false;

  constructor() {
    if (!this.synth) return;
    const load = () => {
      this.voice = pickHindiGuideVoice(this.synth!);
    };
    load();
    this.synth.addEventListener("voiceschanged", load);
  }

  getStatus(): HindiVoiceStatus {
    return hindiVoiceStatus(this.synth);
  }

  speak(text: string, { volume = 0.92, whisper = false }: GuideSpeakOptions = {}) {
    if (!this.synth || this.disposed || !text.trim()) return;
    this.queue.push({ text: text.trim(), volume: clamp(volume, 0.2, 1), whisper });
    this.pump();
  }

  dispose() {
    this.disposed = true;
    this.queue = [];
    this.synth?.cancel();
    void this.ctx?.close();
    this.ctx = null;
  }

  private ensureReverb() {
    if (this.ctx || typeof AudioContext === "undefined") return;
    this.ctx = new AudioContext();
    const convolver = this.ctx.createConvolver();
    const rate = this.ctx.sampleRate;
    const len = rate * 1.8;
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = impulse.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2) * 0.35;
    }
    convolver.buffer = impulse;
    this.dry = this.ctx.createGain();
    this.wet = this.ctx.createGain();
    this.dry.gain.value = 0.78;
    this.wet.gain.value = 0.38;
    this.dry.connect(this.ctx.destination);
    convolver.connect(this.wet);
    this.wet.connect(this.ctx.destination);
  }

  private pump() {
    if (this.busy || !this.queue.length || !this.synth || this.disposed) return;
    const { text, volume, whisper } = this.queue.shift()!;
    if (!this.voice) this.voice = pickHindiGuideVoice(this.synth);

    const u = new SpeechSynthesisUtterance(text);
    const useHindi = this.voice && /^hi(-|_)/i.test(this.voice.lang);
    u.lang = useHindi ? this.voice!.lang : "hi-IN";
    if (this.voice) u.voice = this.voice;
    u.volume = clamp((whisper ? volume * 0.76 : volume) * (0.96 + Math.random() * 0.06), 0.2, 1);
    u.rate = clamp(whisper ? 0.82 : 0.85, 0.78, 0.9);
    u.pitch = clamp(whisper ? 0.68 : 0.72, 0.62, 0.78);

    this.ensureReverb();
    if (this.ctx?.state === "suspended") void this.ctx.resume();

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