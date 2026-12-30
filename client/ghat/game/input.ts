/** One-shot actions the game reacts to once per press. */
export type Action =
  | "horn"
  | "lights"
  | "indicatorLeft"
  | "indicatorRight"
  | "hazards"
  | "shiftUp"
  | "shiftDown"
  | "transmission"
  | "camera"
  | "reset"
  | "map"
  | "pause"
  | "photo"
  | "wipers"
  | "weather"
  | "time";

const ACTIONS: Record<string, Action> = {
  KeyH: "horn",
  KeyL: "lights",
  KeyQ: "indicatorLeft",
  KeyE: "indicatorRight",
  KeyX: "hazards",
  ShiftLeft: "shiftUp",
  ShiftRight: "shiftUp",
  ControlLeft: "shiftDown",
  ControlRight: "shiftDown",
  KeyT: "transmission",
  KeyC: "camera",
  KeyR: "reset",
  KeyM: "map",
  Escape: "pause",
  KeyP: "photo",
  KeyV: "wipers",
  KeyF: "weather",
  KeyN: "time",
};

const GAME_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", ...Object.keys(ACTIONS)]);

export interface Controls {
  throttle: number;
  brake: number;
  /** +1 is full left. */
  steer: number;
  handbrake: boolean;
  horn: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

/** Keyboard and gamepad; steering is rate-limited so keys feel like a wheel, not a switch. */
export class Input {
  private down = new Set<string>();
  private queue: Action[] = [];
  private steer = 0;
  private padPrev: boolean[] = [];
  enabled = true;

  constructor(private target: Window = window) {
    target.addEventListener("keydown", this.onDown);
    target.addEventListener("keyup", this.onUp);
    target.addEventListener("blur", this.onBlur);
  }

  private onDown = (e: KeyboardEvent) => {
    if (!GAME_KEYS.has(e.code)) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA")) return;
    e.preventDefault();
    if (!e.repeat) {
      const a = ACTIONS[e.code];
      if (a) this.queue.push(a);
    }
    this.down.add(e.code);
  };

  private onUp = (e: KeyboardEvent) => {
    this.down.delete(e.code);
  };

  private onBlur = () => {
    this.down.clear();
  };

  /** Actions pressed since the last call. */
  drain(): Action[] {
    const q = this.queue;
    this.queue = [];
    return q;
  }

  private key(...codes: string[]) {
    return codes.some((c) => this.down.has(c));
  }

  read(dt: number, speedKmh: number): Controls {
    let throttle = this.key("KeyW", "ArrowUp") ? 1 : 0;
    let brake = this.key("KeyS", "ArrowDown") ? 1 : 0;
    let target = (this.key("KeyA", "ArrowLeft") ? 1 : 0) - (this.key("KeyD", "ArrowRight") ? 1 : 0);
    let handbrake = this.key("Space");
    let horn = this.key("KeyH");
    let shiftUp = this.key("ShiftLeft", "ShiftRight");
    let shiftDown = this.key("ControlLeft", "ControlRight");

    const pad = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads().find((g) => g && g.connected) : null;
    let padSteer: number | null = null;
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      if (Math.abs(ax) > 0.12) padSteer = -Math.sign(ax) * ((Math.abs(ax) - 0.12) / 0.88) ** 1.4;
      throttle = Math.max(throttle, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
      handbrake ||= !!pad.buttons[0]?.pressed;
      horn ||= !!pad.buttons[3]?.pressed;
      shiftUp ||= !!pad.buttons[5]?.pressed;
      shiftDown ||= !!pad.buttons[4]?.pressed;
      const edges: [number, Action][] = [[2, "camera"], [9, "pause"], [8, "map"], [1, "reset"]];
      for (const [b, a] of edges) {
        const p = !!pad.buttons[b]?.pressed;
        if (p && !this.padPrev[b]) this.queue.push(a);
        this.padPrev[b] = p;
      }
    }
    if (!this.enabled) {
      throttle = 0;
      brake = 0;
      target = 0;
      handbrake = false;
      horn = false;
    }

    if (padSteer !== null) this.steer = padSteer;
    else {
      // Keys steer more gently at speed and self-centre quickly.
      const lim = 1 / (1 + Math.max(0, speedKmh - 20) / 45);
      const want = target * lim;
      const rate = target === 0 || Math.sign(target) !== Math.sign(this.steer) ? 4.5 : 1.9;
      const d = want - this.steer;
      this.steer += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    }
    return { throttle, brake, steer: this.steer, handbrake, horn, shiftUp: shiftUp && this.enabled, shiftDown: shiftDown && this.enabled };
  }

  dispose() {
    this.target.removeEventListener("keydown", this.onDown);
    this.target.removeEventListener("keyup", this.onUp);
    this.target.removeEventListener("blur", this.onBlur);
  }
}
