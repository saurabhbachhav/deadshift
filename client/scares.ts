// Decides when the next jump scare happens. What each one looks like is up to the callbacks.

export type ScareId = "scream" | "lightsCut" | "lunge" | "whisper";

/**
 * Each callback runs once per scare. Return false if it could not happen, such as a lunge with no zombie near,
 * and another is tried. lightsCut should be one steady dark spell, never a rapid full-screen flash.
 */
export type ScareCallbacks = Record<ScareId, () => boolean | void>;

export interface ScareOptions {
  /** Shortest and longest random wait between scares, in milliseconds. */
  minGapMs?: number;
  maxGapMs?: number;
  /** No scare comes sooner than this after another, including ones reported through notify(). */
  cooldownMs?: number;
  /** Checked just before a scare. Return false while paused, down or in the lobby. */
  canScare?: () => boolean;
  rng?: () => number;
}

/** Whispers are common and screams are rare, so the loud ones keep working. */
const WEIGHTS: Record<ScareId, number> = { whisper: 4, lightsCut: 2, lunge: 2, scream: 1 };
const RETRY_MS = 3000;

export class ScareScheduler {
  private readonly minGapMs: number;
  private readonly maxGapMs: number;
  private readonly cooldownMs: number;
  private readonly canScare: () => boolean;
  private readonly rng: () => number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastAt = -Infinity;
  private previous: ScareId | null = null;

  constructor(private readonly callbacks: ScareCallbacks, options: ScareOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? 15_000;
    this.minGapMs = Math.max(this.cooldownMs, options.minGapMs ?? 25_000);
    this.maxGapMs = Math.max(this.minGapMs, options.maxGapMs ?? 70_000);
    this.canScare = options.canScare ?? (() => true);
    this.rng = options.rng ?? Math.random;
  }

  /** Safe to call again while running. */
  start(): void {
    if (this.timer === null) this.wait(this.randomGap());
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Tell the scheduler about a scare from elsewhere, so two never land together. */
  notify(): void {
    this.lastAt = performance.now();
  }

  private randomGap(): number {
    return this.minGapMs + this.rng() * (this.maxGapMs - this.minGapMs);
  }

  private wait(ms: number): void {
    this.timer = setTimeout(() => this.fire(), ms);
  }

  private fire(): void {
    this.timer = null;
    const cooling = this.lastAt + this.cooldownMs - performance.now();
    if (cooling > 0) return this.wait(cooling);
    if (!this.canScare()) return this.wait(RETRY_MS);
    // Queue the next one first, so a callback is free to call stop().
    this.wait(this.randomGap());
    const options = (Object.keys(WEIGHTS) as ScareId[]).filter((id) => id !== this.previous);
    while (options.length) {
      const id = this.pick(options);
      if (this.callbacks[id]() !== false) {
        this.previous = id;
        this.lastAt = performance.now();
        return;
      }
      options.splice(options.indexOf(id), 1);
    }
  }

  private pick(options: ScareId[]): ScareId {
    let roll = this.rng() * options.reduce((sum, id) => sum + WEIGHTS[id], 0);
    for (const id of options) {
      roll -= WEIGHTS[id];
      if (roll < 0) return id;
    }
    return options[options.length - 1];
  }
}
