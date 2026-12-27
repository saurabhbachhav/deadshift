// Zombie speech and the jump-scare scream. Uses only what the browser provides, with no audio files.

export interface VoiceOptions {
  /** Shortest gap between two lines, in milliseconds. */
  cooldownMs?: number;
}

export interface SpeakOptions {
  /** 0 to 1. */
  volume?: number;
  /** 0 to 2. Lower is deeper. */
  pitch?: number;
  /** Speaking speed, where 1 is normal. */
  rate?: number;
  /** Cuts off the current line and skips the cooldown. Meant for the boss. */
  urgent?: boolean;
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

export class Voice {
  private readonly cooldownMs: number;
  private readonly synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  private nextAt = 0;
  private ctx: AudioContext | null = null;
  private disposed = false;

  constructor({ cooldownMs = 7000 }: VoiceOptions = {}) {
    this.cooldownMs = cooldownMs;
  }

  /** Returns whether the line was handed to the browser. Without speech support it does nothing. */
  speak(line: string, { volume = 1, pitch = 0.1, rate = 0.7, urgent = false }: SpeakOptions = {}): boolean {
    const now = performance.now();
    if (!this.synth || this.disposed || volume <= 0 || (!urgent && (now < this.nextAt || this.synth.speaking))) return false;
    try {
      if (urgent) this.synth.cancel();
      const words = new SpeechSynthesisUtterance(line);
      // An Indian English voice handles the Hinglish best. The list can be empty until the browser loads it.
      const voices = this.synth.getVoices();
      const voice = voices.find((v) => /^en[-_]IN/i.test(v.lang)) ?? voices.find((v) => /^en/i.test(v.lang));
      if (voice) words.voice = voice;
      words.lang = voice?.lang ?? "en-IN";
      words.volume = clamp(volume, 0, 1);
      words.pitch = clamp(pitch, 0, 2);
      words.rate = clamp(rate, 0.1, 2);
      this.synth.speak(words);
      this.nextAt = now + this.cooldownMs;
      return true;
    } catch {
      return false; // speech is a bonus, so the game carries on without it
    }
  }

  /** About a second of rising, distorted shriek. */
  scream(volume = 1): void {
    const level = clamp(volume, 0, 1) * 0.5;
    if (this.disposed || level === 0) return;
    try {
      this.ctx ??= new AudioContext();
      const c = this.ctx;
      if (c.state === "suspended") void c.resume().catch(() => {});
      const start = c.currentTime;
      const end = start + 1.1;

      const out = c.createGain();
      out.gain.setValueAtTime(0.001, start);
      out.gain.exponentialRampToValueAtTime(level, start + 0.04);
      out.gain.setValueAtTime(level, start + 0.55);
      out.gain.exponentialRampToValueAtTime(0.001, end);
      const limiter = c.createDynamicsCompressor();
      out.connect(limiter).connect(c.destination);

      const throat = c.createBiquadFilter();
      throat.type = "bandpass";
      throat.frequency.setValueAtTime(1100, start);
      throat.frequency.exponentialRampToValueAtTime(2400, start + 0.3);
      throat.frequency.exponentialRampToValueAtTime(900, end);
      throat.Q.value = 1.2;
      throat.connect(out);

      // Clashing pitches with a fast wobble sound like a torn throat.
      const wobble = c.createOscillator();
      const depth = c.createGain();
      wobble.frequency.value = 34;
      depth.gain.value = 70;
      wobble.connect(depth);
      const sources: AudioScheduledSourceNode[] = [wobble];
      for (const hz of [520, 553, 787]) {
        const osc = c.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(hz, start);
        osc.frequency.exponentialRampToValueAtTime(hz * 1.9, start + 0.25);
        osc.frequency.exponentialRampToValueAtTime(hz * 0.7, end);
        depth.connect(osc.frequency);
        osc.connect(throat);
        sources.push(osc);
      }

      const breath = c.createBufferSource();
      breath.buffer = c.createBuffer(1, Math.ceil(c.sampleRate * 1.1), c.sampleRate);
      const data = breath.buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      breath.connect(throat);
      sources.push(breath);

      for (const s of sources) {
        s.start(start);
        s.stop(end);
      }
      wobble.onended = () => {
        out.disconnect();
        limiter.disconnect();
      };
    } catch {
      // No Web Audio here, so the scare stays visual.
    }
  }

  dispose(): void {
    this.disposed = true;
    this.synth?.cancel();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
