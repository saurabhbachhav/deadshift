"use client";

import { CSSProperties, FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { speakUiHint } from "./clickVoice";
import {
  BLEED_SECONDS, CARDS, COMPANIES, FLOORS, MATCH_SECONDS, MAX_HP, MAX_PLAYERS, PlayerSnap, Result, Snapshot, STREET_F, STATIONS, WEAPONS,
  WeaponId, ZombieKind, squadAtExit, toWorld,
} from "../shared/game";
import {
  ACCESS_CARD_EXPLAIN,
  LOBBY_MISSION_INTRO,
  MATCH_START_OVERLAY,
  MISSION_STEPS,
  matchElapsedFromSnap,
  matchOverlayVisible,
  missionHudLineForLocale,
  missionStepState,
  resultsMissionHi,
} from "../shared/mission";
import { MONDAY_MORNING, TWISTS } from "../shared/daily";
import { ROLES } from "../shared/roles";
import { lobbyBriefing, ThrillerState, canRestorePower, hudWhisper, resultsCopy } from "../shared/thriller";
import { floorAccent, floorTag, type RoomSkin } from "../shared/themes";
import { ZOMBIE_NAMES } from "../shared/zombieLines";
import { BGM_LABELS, TIME_LABELS, type BgmTrack, type Locale, type Mood, type TimeOfDay } from "../shared/settings";
import { LOCALE_LABELS, t } from "../shared/i18n-hi";
import { drawMinimap } from "./minimap";
import type { Kill } from "./App";
import { Hud, PLAYER_COLORS } from "./hudTypes";
import { play, playCheer } from "./sound";

/** Quiet UI ticks — uses existing synthesized SFX, no new assets. */
const uiTap = () => { play("creak", 0.1); };
const uiConfirm = () => { play("pickup", 0.16); };

const VICTIMS: Record<ZombieKind, string> = {
  intern: `a ${ZOMBIE_NAMES.intern}`,
  runner: `a ${ZOMBIE_NAMES.runner}`,
  stalker: ZOMBIE_NAMES.stalker.toUpperCase(),
};
const twistOf = (snap: Snapshot) => (snap.isMonday ? MONDAY_MORNING : TWISTS.find((t) => t.id === snap.twistId) ?? TWISTS[0]);
const thrillerOf = (snap: Snapshot): ThrillerState => ({
  phase: snap.phase, result: snap.result, timer: snap.timer, cards: snap.cards, power: snap.power,
  hasFloor5Artifact: snap.hasFloor5Artifact, floor5Entered: snap.floor5Entered,
  players: snap.players.map((p) => ({ f: p.f, status: p.status })),
});
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const colorOf = (snap: Snapshot, id: string) =>
  PLAYER_COLORS[snap.players.findIndex((p) => p.id === id) % PLAYER_COLORS.length];
const COURTYARD: RoomSkin = {
  name: "Connaught Courtyard",
  tagline: "OSM streets — loot & re-enter lobby",
  accent: "#5c8a62",
};
const zone = (snap: Snapshot, f: number): RoomSkin => {
  if (f === STREET_F) return COURTYARD;
  const skin = snap.rooms?.[f];
  const co = COMPANIES[f];
  if (skin) return { ...skin, accent: floorAccent(f) };
  if (co) return { name: co.name, tagline: co.line, accent: floorAccent(f) };
  return COURTYARD;
};
/** "Stairs ↑ FLOOR 4 (Company)" / "Seedhi ↓ लॉबी (Company)". */
const stairsPrompt = (snap: Snapshot, from: number, to: number) => {
  const loc = snap.locale === "hi" ? "hi" : "en";
  return `${t(loc, "stairsWord")} ${to > from ? "↑" : "↓"} ${floorTag(to, loc)} (${zone(snap, to).name})`;
};
const nextTokenFloor = (snap: Snapshot) => {
  for (let f = 1; f < FLOORS; f++) if (!snap.cards.includes(f)) return f;
  return -1;
};

const CONFETTI_COLORS = ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff", "#ff9f1c"];

/** Pure-CSS confetti burst; remount with a new key to fire again. */
function Confetti({ pieces = 60 }: { pieces?: number }) {
  const bits = useMemo(() => Array.from({ length: pieces }, (_, i) => ({
    left: Math.random() * 100,
    delay: Math.random() * 0.5,
    dur: 1.8 + Math.random() * 1.4,
    spin: Math.random() * 720 - 360,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  })), [pieces]);
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i key={i} style={{
          left: `${b.left}%`, background: b.color, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`,
          ["--spin" as string]: `${b.spin}deg`,
        }} />
      ))}
    </div>
  );
}

function Bar({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span className={`bar ${className}`}>
      <span style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} />
    </span>
  );
}

// ---- Home ----

export function Home({ invite, error, busy, onJoin }: {
  invite: string; error: string | null; busy: boolean; onJoin: (name: string, code: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState(invite.toUpperCase().slice(0, 4));
  const [missing, setMissing] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);

  const go = (room: string | null) => {
    if (!name.trim()) {
      setMissing(true);
      nameInput.current?.focus();
      return;
    }
    uiConfirm();
    onJoin(name.trim(), room);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(code.length === 4 ? code : null);
  };

  return (
    <main className="home">
      <div className="doors" aria-hidden="true" />
      <a className="link store-back" href="/">← Game Store</a>
      <section className="title">
        <div className="floor-led" aria-hidden="true">☠</div>
        <h1>Deadshift</h1>
        <p className="tagline">{t("en", "tagline")}</p>
        <p>{t("en", "homeBlurb")}</p>
      </section>
      <form className="memo" onSubmit={submit}>
        <h2>Visitor sign-in</h2>
        <label>
          Your name
          <input ref={nameInput} value={name} maxLength={14} autoFocus autoComplete="off"
            onChange={(e) => { setName(e.target.value); setMissing(false); }} />
        </label>
        {missing && <p className="problem" role="alert">Enter your name so your squad knows who to blame.</p>}
        <label>
          Room code
          <input className="code-input" value={code} maxLength={4} autoComplete="off" spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        </label>
        <button type="button" className="btn cta" disabled={busy || code.length !== 4} onClick={() => go(code)}>
          Join this room
        </button>
        <div className="or">no code?</div>
        <button type="button" className="btn dark" disabled={busy} onClick={() => { uiTap(); go(null); }}>
          Create a new room
        </button>
        {busy && <p className="note" role="status">Calling the lift…</p>}
        {error && <p className="problem" role="alert">{error}</p>}
        <p className="note">1–{MAX_PLAYERS} players. Needs a laptop with a keyboard and mouse.</p>
      </form>
      <Credits />
    </main>
  );
}

const CC_BY_CREDITS = [
  {
    title: "Thin Zombie [ Awake Zombie Asset ]",
    source: "https://opengameart.org/content/thin-zombie-awake-zombie-asset",
    author: "Rosswet Mobile",
    authorUrl: "http://rosswet.com",
    license: "CC-BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    note: "converted to glTF, retextured and rescaled",
  },
];

function Credits() {
  const [open, setOpen] = useState(false);
  return (
    <footer className="home-credits">
      {open && (
        <section className="credits-panel" id="credits-panel" aria-label="Credits">
          <h2>Credits</h2>
          <ul>
            {CC_BY_CREDITS.map((c) => (
              <li key={c.source}>
                <a href={c.source} target="_blank" rel="noopener noreferrer">“{c.title}”</a>{" "}
                by <a href={c.authorUrl} target="_blank" rel="noopener noreferrer">{c.author}</a>,{" "}
                <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer">{c.license}</a>
                <small> — {c.note}.</small>
              </li>
            ))}
          </ul>
          <p>All other models, sounds and music are CC0, MIT-licensed or original to Deadshift.</p>
        </section>
      )}
      <button type="button" className="link" aria-expanded={open} aria-controls="credits-panel"
        onClick={() => setOpen((v) => !v)}>
        Credits
      </button>
    </footer>
  );
}

// ---- Lobby ----

const controlRows = (locale: Locale): [string, string][] => [
  ["W A S D", "Move"],
  ["Shift", "Run"],
  ["V", t(locale, "cameraToggle")],
  ["Mouse", "Look / shoot"],
  ["Hold LMB", t(locale, "ctlAutoFire")],
  ["G", t(locale, "ctlGrenade")],
  ["E", "Interact"],
  ["R", "Reload"],
];

export function Lobby({ snap, me, code, link, onStart, onLeave, onOpts }: {
  snap: Snapshot; me: PlayerSnap; code: string; link: string; onStart: () => void; onLeave: () => void;
  onOpts: (o: { timeOfDay?: TimeOfDay; mood?: Mood; bgmTrack?: BgmTrack; bgmEnabled?: boolean; locale?: Locale }) => void;
}) {
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const copy = async () => {
    field.current?.select();
    uiTap();
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Plain http on office Wi-Fi has no clipboard API; the older command still works there.
      setCopied(document.execCommand("copy"));
    }
  };
  const host = snap.players.find((p) => p.id === snap.host);
  const isHost = me.id === snap.host;
  const pickTime = (timeOfDay: TimeOfDay) => {
    if (!isHost) return;
    uiTap();
    onOpts({ timeOfDay });
  };
  const pickBgm = (bgmTrack: BgmTrack) => {
    if (!isHost || snap.bgmEnabled === false) return;
    uiTap();
    onOpts({ bgmTrack });
  };
  const pickBgmEnabled = (bgmEnabled: boolean) => {
    if (!isHost) return;
    uiTap();
    onOpts({ bgmEnabled });
  };
  const roomMusicOn = snap.bgmEnabled !== false;
  const pickMood = (mood: Mood) => {
    if (!isHost) return;
    uiTap();
    onOpts({ mood });
  };
  const fun = snap.mood === "fun";
  const pickLocale = (locale: Locale) => {
    if (!isHost) return;
    uiTap();
    onOpts({ locale });
  };
  const loc = snap.locale === "hi" ? "hi" : "en";
  const startMatch = () => {
    uiConfirm();
    speakUiHint("Five jobs. Tokens, Helix drive, power on, escape together. Ten minutes.");
    onStart();
  };
  const twist = twistOf(snap);
  return (
    <main className="screen">
      <div className="panel lobby">
        <header className="lobby-header">
          <a className="link" href="/" onClick={() => uiTap()}>← Game Store</a>
          <p className="brand-mark">Deadshift</p>
          <p className="lobby-tagline">
            {fun ? "Ten minutes. Every floor. Out-wit the office zombies together!" : "Ten minutes. Every floor. Get out together."}
          </p>
        </header>
        <section className="mood-picker" aria-labelledby="mood-title">
          <h2 id="mood-title">{t(loc, "moodTitle")}</h2>
          <div className="mood-options" role="radiogroup" aria-labelledby="mood-title">
            {(["horror", "fun"] as Mood[]).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={snap.mood === m}
                className={`mood-option mood-option--${m}${snap.mood === m ? " on" : ""}`}
                disabled={!isHost} onClick={() => pickMood(m)}>
                <strong>{t(loc, m === "fun" ? "moodFun" : "moodHorror")}</strong>
                <span>{t(loc, m === "fun" ? "moodFunNote" : "moodHorrorNote")}</span>
              </button>
            ))}
          </div>
          {!isHost && <p className="note subtle">{t(loc, "moodHostOnly")}</p>}
        </section>
        <div className="lobby-grid">
          <article className="lobby-card lobby-card--code">
            <h2>Room code</h2>
            <p className="big-code">{code}</p>
            <div className="share">
              <input ref={field} readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
              <button type="button" className="btn small" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
            </div>
          </article>
          <article className="lobby-card lobby-card--squad">
            <h2>Squad <span className="count">{snap.players.length}/{MAX_PLAYERS}</span></h2>
            <ul className="roster">
              {snap.players.map((p) => (
                <li key={p.id}>
                  <i style={{ background: colorOf(snap, p.id) }} />
                  <span className="roster-name">{p.name}</span>
                  {p.role && <span className="role-tag" style={{ borderColor: ROLES[p.role].color }}>{ROLES[p.role].icon} {ROLES[p.role].name}</span>}
                  <small>{[p.id === me.id && "you", p.id === snap.host && "host"].filter(Boolean).join(", ")}</small>
                </li>
              ))}
            </ul>
          </article>
          <article className="lobby-card lobby-card--twist">
            <h2>Today&apos;s twist</h2>
            <p className="daily-twist">
              <span className="twist-badge" aria-hidden="true">⚡</span>
              <span><strong>{twist.title}</strong> — {twist.description}</span>
            </p>
          </article>
          <article className="lobby-card lobby-card--mission lobby-card--wide">
            <h2>{loc === "hi" ? LOBBY_MISSION_INTRO.headingHi : LOBBY_MISSION_INTRO.headingEn}</h2>
            <p className="mission-intro-en">
              {loc === "hi"
                ? `${LOBBY_MISSION_INTRO.headingEn} — ${LOBBY_MISSION_INTRO.subHi}`
                : LOBBY_MISSION_INTRO.subEn}
            </p>
            <ol className="mission-lobby-steps">
              {MISSION_STEPS.map((s) => (
                <li
                  key={s.step}
                  role="button"
                  tabIndex={0}
                  className="mission-step-click"
                  title="Tap for a short English voice hint"
                  onClick={() => { uiTap(); speakUiHint(s.activeEn); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      uiTap();
                      speakUiHint(s.activeEn);
                    }
                  }}
                >
                  <span className="mission-step-num" aria-hidden="true">{s.icon}</span>
                  <div>
                    <strong>{s.step}. {loc === "hi" ? s.titleHi : s.titleEn}</strong>
                    {loc === "hi" && <span className="mission-step-en">{s.titleEn}</span>}
                    <p>{loc === "hi" ? s.detailHi : s.detailEn}</p>
                    {loc === "hi" && <p className="mission-step-en">{s.detailEn}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </article>
          <article className="lobby-card lobby-card--job">
            <h2>Quick note</h2>
            <ul className="job checklist">
              {lobbyBriefing(snap.rooms).map((line) => <li key={line}><span className="check-icon" aria-hidden="true">☐</span>{line}</li>)}
            </ul>
          </article>
          <article className="lobby-card lobby-card--roles">
            <h2>Roles</h2>
            <ul className="roles-legend">
              {Object.values(ROLES).map((r) => (
                <li key={r.id}>
                  <span className="role-icon" style={{ color: r.color }} aria-hidden="true">{r.icon}</span>
                  <span><strong>{r.name}</strong> — {r.description}</span>
                </li>
              ))}
            </ul>
          </article>
          <article className="lobby-card lobby-card--atmosphere">
            <h2>Atmosphere</h2>
            <div className="control-groups">
              <div className="control-group">
                <h3>Time of day</h3>
                <div className="toggle-row">
                  {(["night", "day"] as TimeOfDay[]).map((t) => (
                    <button key={t} type="button" className={`chip${snap.timeOfDay === t ? " on" : ""}`} disabled={!isHost}
                      onClick={() => pickTime(t)}>{t === "night" ? "🌙 Night" : "☀ Day"}</button>
                  ))}
                </div>
                <p className="note subtle">{TIME_LABELS[snap.timeOfDay]}</p>
              </div>
              <div className="control-group">
                <h3>{t(loc, "musicRoom")}</h3>
                <div className="toggle-row">
                  <button type="button" className={`chip${roomMusicOn ? " on" : ""}`} disabled={!isHost}
                    onClick={() => pickBgmEnabled(true)}>{t(loc, "musicOn")}</button>
                  <button type="button" className={`chip${!roomMusicOn ? " on" : ""}`} disabled={!isHost}
                    onClick={() => pickBgmEnabled(false)}>{t(loc, "musicOff")}</button>
                </div>
                <p className="note subtle">{t(loc, roomMusicOn ? "musicRoomNoteOn" : "musicRoomNoteOff")}</p>
                {roomMusicOn && (
                  <>
                    <h3 className="music-track-label">Track</h3>
                    <div className="toggle-row">
                      {(["a", "b", "rotate"] as BgmTrack[]).map((tr) => (
                        <button key={tr} type="button" className={`chip${snap.bgmTrack === tr ? " on" : ""}`} disabled={!isHost}
                          onClick={() => pickBgm(tr)}>{tr === "a" ? "Track A" : tr === "b" ? "Track B" : "Auto"}</button>
                      ))}
                    </div>
                    <p className="note subtle">{BGM_LABELS[snap.bgmTrack]}</p>
                  </>
                )}
              </div>
              <div className="control-group">
                <h3>{t(loc, "language")}</h3>
                <div className="toggle-row">
                  {(["hi", "en"] as Locale[]).map((lang) => (
                    <button key={lang} type="button" className={`chip${loc === lang ? " on" : ""}`} disabled={!isHost}
                      onClick={() => pickLocale(lang)}>{LOCALE_LABELS[lang]}</button>
                  ))}
                </div>
                <p className="note subtle">{t(loc, loc === "hi" ? "localeNoteHi" : "localeNoteEn")}</p>
              </div>
            </div>
            <p className="note subtle">{t(loc, "cctvSubtitles")}</p>
          </article>
          <article className="lobby-card lobby-card--controls">
            <h2>Controls</h2>
            <dl className="controls">
              {controlRows(loc).map(([key, label]) => (
                <div key={key}><dt><kbd>{key}</kbd></dt><dd>{label}</dd></div>
              ))}
            </dl>
            <p className="note subtle">{t(loc, "controlsHint")}</p>
            <p className="note" title="Fewer zombies than before, extra ammo/medkits. Lobby door leads to the courtyard.">
              {fun ? "Fun mode — same mission, friendlier office." : "Hard horror — fairer stock."} E at lobby for courtyard. Stairs marked SEEDHI. Headphones recommended.
            </p>
          </article>
        </div>
        <footer className="lobby-actions">
          {me.id === snap.host
            ? <button type="button" className="btn cta wide" onClick={startMatch}>Start the ten minutes</button>
            : <p className="waiting">Waiting for {host ? host.name : "the host"} to start…</p>}
          <button type="button" className="link" onClick={() => { uiTap(); onLeave(); }}>Leave room</button>
        </footer>
      </div>
    </main>
  );
}

// ---- In game ----

function objective(snap: Snapshot, visitedCourtyard: boolean, locale: Locale) {
  return missionHudLineForLocale(locale, snap, snap.rooms, visitedCourtyard);
}

/** The line shown next to E, or why nothing will happen yet. */
function prompt(snap: Snapshot, me: PlayerSnap, use: NonNullable<Hud["use"]>): { key: boolean; text: string } {
  if (use.kind === "revive") {
    const mate = snap.players.find((p) => p.id === use.id);
    return { key: true, text: `Hold to revive ${mate?.name ?? "your teammate"}` };
  }
  if (use.kind === "item") {
    const { kind, weapon } = use.item;
    if (kind === "card") return { key: true, text: "Pick up Access Card" };
    if (kind === "drive") return { key: true, text: "Take the Helix drive" };
    if (kind === "gun" && weapon) return { key: true, text: `${me.gun ? "Swap for" : "Take"} the ${WEAPONS[weapon].name}` };
    return { key: true, text: "Use the medkit" };
  }
  const missing = CARDS - snap.cards.length;
  switch (use.station) {
    case "up": return { key: true, text: stairsPrompt(snap, me.f, me.f + 1) };
    case "down": return { key: true, text: stairsPrompt(snap, me.f, me.f - 1) };
    case "lift":
      if (!snap.power) return { key: false, text: "The lift has no power" };
      return me.f === 0 ? { key: false, text: "You're already at the lobby" } : { key: true, text: "Ride the lift to the lobby" };
    case "fuse":
      if (snap.power) return { key: false, text: "The power is on" };
      if (missing > 0) return { key: false, text: `Locked. ${missing} more ${missing === 1 ? "room" : "rooms"} to clear` };
      if (!snap.hasFloor5Artifact) return { key: false, text: `Need the Helix drive from ${zone(snap, 4).name} first` };
      if (canRestorePower({ cards: snap.cards, hasFloor5Artifact: snap.hasFloor5Artifact, power: snap.power })) {
        return { key: true, text: snap.fuseProgress > 0 ? "Hold to restore power…" : "Hold E to restore power" };
      }
      return { key: true, text: "Hold E at the fuse box" };
    case "exit":
      if (!snap.power) return { key: false, text: "Exit band — pehle power on karo (step 4)" };
      return squadAtExit(snap.players)
        ? { key: true, text: "E — Building exit (squad ready — niklo!)" }
        : { key: false, text: "Exit — poori squad lobby door pe bulao" };
    case "street":
    case "streetWest":
    case "streetEast":
      return { key: true, text: "E — Street / Courtyard" };
    case "enter":
    case "enterWest":
    case "enterEast":
      return { key: true, text: "E — Back inside (lobby)" };
  }
}

function nearLobbyDoors(me: { x: number; z: number }) {
  const LOBBY_STREET = ["street", "streetWest", "streetEast"] as const;
  const street = LOBBY_STREET.some((s) =>
    Math.hypot(me.x - toWorld(STATIONS[s].cell[0]), me.z - toWorld(STATIONS[s].cell[1])) < 3.4,
  );
  const de = Math.hypot(me.x - toWorld(STATIONS.exit.cell[0]), me.z - toWorld(STATIONS.exit.cell[1]));
  return { street, exit: de < 3.4 };
}

export function MatchStartOverlay({ snap, dismissed, onDismiss }: {
  snap: Snapshot; dismissed: boolean; onDismiss: () => void;
}) {
  const elapsed = matchElapsedFromSnap(snap);
  const loc = snap.locale === "hi" ? "hi" : "en";
  const visible = matchOverlayVisible(elapsed, dismissed);
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKey);
    const auto = window.setTimeout(onDismiss, 10_000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(auto);
    };
  }, [visible, onDismiss]);
  if (!visible) return null;
  const bullets = loc === "hi" ? MATCH_START_OVERLAY.bulletsHi : MATCH_START_OVERLAY.bulletsEn;
  return (
    <div
      className="mission-overlay mission-overlay--toast"
      role="dialog"
      aria-modal="false"
      aria-labelledby="mission-overlay-title"
    >
      <div className="mission-overlay-panel">
        <div className="mission-overlay-head">
          <h2 id="mission-overlay-title">{t(loc, "missionBrief")}</h2>
          <button type="button" className="mission-overlay-close" aria-label={t(loc, "close")} onClick={onDismiss}>
            ×
          </button>
        </div>
        <p className="mission-overlay-en">{loc === "hi" ? MATCH_START_OVERLAY.titleHi : MATCH_START_OVERLAY.titleEn}</p>
        <ul className="mission-overlay-list">
          {bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
        <button type="button" className="btn cta wide" onClick={() => { uiConfirm(); onDismiss(); }}>
          {loc === "hi" ? MATCH_START_OVERLAY.dismissHi : MATCH_START_OVERLAY.dismissEn}
        </button>
      </div>
    </div>
  );
}

const GUN_PATHS: Record<WeaponId, string> = {
  rifle: "M1 8L12 9L14 7H40V5H44V7H62V9H44V10H35L37 19L33 20L30 11H25L23 16H19L21 11H13L2 14Z",
  smg: "M6 9L14 8L16 6H44V8H54V10H44V11H31L32 20H27L26 11H22L20 17H16L18 11H14L6 12Z",
  shotgun: "M1 9H14L16 7H62V10H48V12H34V10H24L22 15H18L19 11H14L2 15Z",
  pistol: "M18 6H46V11H30L28 12L30 20H24L22 12H18Z",
};

function GunIcon({ weapon }: { weapon: WeaponId }) {
  return (
    <svg className="gun-icon" viewBox="0 0 64 22" aria-hidden="true">
      <path d={GUN_PATHS[weapon]} />
    </svg>
  );
}

export function HudView({ snap, me, hud, kills, storyLine, guideLine, personalBgmMuted, onPersonalBgmMute }: {
  snap: Snapshot; me: PlayerSnap; hud: Hud; kills: Kill[];
  storyLine: { text: string; speaker?: string } | null;
  guideLine: { text: string; speaker?: string } | null;
  personalBgmMuted: boolean;
  onPersonalBgmMute: (muted: boolean) => void;
}) {
  const mate = hud.use?.kind === "revive" ? snap.players.find((p) => hud.use?.kind === "revive" && p.id === hud.use.id) : undefined;
  const gun = WEAPONS[me.weapon];
  const low = me.status === "up" && me.hp <= 35;
  const tip = hud.use && me.status === "up" ? prompt(snap, me, hud.use) : null;
  const [visitedCourtyard, setVisitedCourtyard] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [cctvOpen, setCctvOpen] = useState(false);
  const guideKey = guideLine ? `${guideLine.speaker ?? ""}:${guideLine.text}` : "";
  useEffect(() => {
    if (me.f === STREET_F) setVisitedCourtyard(true);
  }, [me.f]);
  useEffect(() => {
    setCctvOpen(false);
  }, [guideKey]);
  useEffect(() => {
    if (!cctvOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setCctvOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cctvOpen]);
  const loc = snap.locale === "hi" ? "hi" : "en";
  const [floorFlash, setFloorFlash] = useState<{ f: number; at: number } | null>(null);
  const lastFloor = useRef(me.f);
  useEffect(() => {
    if (lastFloor.current === me.f) return;
    lastFloor.current = me.f;
    play("elevator", 0.35);
    const at = performance.now();
    setFloorFlash({ f: me.f, at });
    const done = window.setTimeout(() => setFloorFlash((cur) => (cur?.at === at ? null : cur)), 2200);
    return () => window.clearTimeout(done);
  }, [me.f]);
  const here = zone(snap, me.f);
  const mission = missionStepState(snap, { visitedCourtyard });
  const activeStep = MISSION_STEPS[mission.current - 1];
  const pulseTip = tip?.key ? tip.text : objective(snap, visitedCourtyard, loc);
  const nextFloor = nextTokenFloor(snap);
  const [focusRoom, setFocusRoom] = useState<number | null>(null);
  const elapsed = MATCH_SECONDS - snap.timer;
  const doors = me.f === 0 ? nearLobbyDoors(me) : { street: false, exit: false };
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const beaconKind = hud.beaconKind;
  const beacon = useMemo(
    () => (beaconKind ? { kind: beaconKind, x: hud.beaconX, z: hud.beaconZ } : undefined),
    [beaconKind, hud.beaconX, hud.beaconZ],
  );
  const beaconLabel = beaconKind === "card"
    ? "🔑 ACCESS CARD"
    : beaconKind === "enter"
      ? (loc === "hi" ? "BUILDING ENTRANCE — andar jao" : "BUILDING ENTRANCE")
      : beaconKind === "down"
        ? "SEEDHI ↓ STAIRS DOWN"
        : "SEEDHI ↑ STAIRS UP";
  const where = useMemo(
    () => ({ tag: floorTag(me.f, loc), name: here.name, accent: here.accent }),
    [me.f, loc, here.name, here.accent],
  );
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      drawMinimap(minimapRef.current, snap, me, beacon, where);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [snap, me, beacon, where]);
  const cover = me.status === "up" ? Math.min(1, me.hp / MAX_HP) : 0;
  const outbreak = hud.outbreakLevel ?? 0;
  const fun = snap.mood === "fun";
  const [cheer, setCheer] = useState<{ key: number; text: string } | null>(null);
  const power = snap.power;
  const wasPowered = useRef(power);
  useEffect(() => {
    if (!fun || !hud.cardToastAt || performance.now() - hud.cardToastAt > 1500) return;
    playCheer();
    setCheer({ key: hud.cardToastAt, text: t(loc, "funCheerCard") });
  }, [fun, hud.cardToastAt, loc]);
  useEffect(() => {
    const was = wasPowered.current;
    wasPowered.current = power;
    if (!fun || !power || was) return;
    playCheer();
    setCheer({ key: performance.now(), text: t(loc, "funCheerPower") });
  }, [fun, power, loc]);
  useEffect(() => {
    if (!cheer) return;
    const id = window.setTimeout(() => setCheer(null), 3200);
    return () => window.clearTimeout(id);
  }, [cheer]);
  return (
    <div className={`hud gta-hud${snap.timeOfDay === "night" && !fun ? " night" : " day"}`}>
      {snap.timeOfDay === "night" && !fun && <div className="haunt-vignette" aria-hidden="true" />}
      {cheer && (
        <div key={cheer.key}>
          <Confetti pieces={40} />
          <p className="fun-cheer" role="status">🎉 {cheer.text}</p>
        </div>
      )}
      {guideLine && (
        <div
          className={`cctv-feed hud-interactive${cctvOpen ? "" : " cctv-feed--collapsed"}`}
          role={cctvOpen ? "status" : "group"}
          aria-live={cctvOpen ? "polite" : "off"}
        >
          {!cctvOpen ? (
            <button
              type="button"
              className="cctv-chip"
              aria-expanded="false"
              onClick={() => { uiTap(); setCctvOpen(true); }}
            >
              <span className="rec" aria-hidden="true">● REC</span>
              <span>{t(loc, "cctvHint")}</span>
            </button>
          ) : (
            <>
              <div className="cctv-feed-head">
                <div className="cctv-chrome" aria-hidden="true">
                  <span className="rec">● REC</span>
                  <span className="cam-id">CAM 12</span>
                </div>
                <button
                  type="button"
                  className="cctv-close"
                  aria-label={t(loc, "close")}
                  onClick={() => { uiTap(); setCctvOpen(false); }}
                >
                  ×
                </button>
              </div>
              <small className="cctv-speaker">
                {guideLine.speaker ?? (loc === "hi" ? "अज्ञात — कैमरा १२" : "UNKNOWN — CAM 12")}
              </small>
              <p className="cctv-text">{guideLine.text}</p>
              <button
                type="button"
                className="btn small cctv-play-hint"
                onClick={() => { uiTap(); speakUiHint(guideLine.text); }}
              >
                {t(loc, "playHint")}
              </button>
            </>
          )}
        </div>
      )}
      {low && <div className="low-health" />}
      {hud.hurtAt > 0 && <div className="hurt" key={`hurt${hud.hurtAt}`} />}
      {hud.doorAt > 0 && <div className="through" key={`door${hud.doorAt}`} />}

      {me.status === "up" && (!hud.thirdPerson || hud.aiming) && (
        <div className={`crosshair${hud.aiming ? " ads" : ""}`} aria-hidden="true">
          <i /><i /><i /><i />
          {hud.hitAt > 0 && <b key={hud.hitAt} className={hud.headshot ? "head" : ""} />}
        </div>
      )}

      <div className="floor-badge" style={{ "--floor-accent": here.accent } as CSSProperties} aria-live="polite">
        <b>{floorTag(me.f, loc)}</b>
        {me.f !== STREET_F && <span>{here.name}</span>}
      </div>
      {floorFlash && (
        <div
          className="floor-banner"
          key={floorFlash.at}
          style={{ "--floor-accent": zone(snap, floorFlash.f).accent } as CSSProperties}
          role="status"
        >
          <b>{floorTag(floorFlash.f, loc)}</b>
          <span>{zone(snap, floorFlash.f).name}</span>
        </div>
      )}

      <div className="place">
        <div className="floor-led" style={{ borderColor: here.accent }} aria-hidden="true">◎</div>
        <div>
          <strong>{zone(snap, me.f).name}</strong>
          <span className="zone-tag">{zone(snap, me.f).tagline}</span>
          {me.f === STREET_F && <span>Courtyard — zombies can spill outside</span>}
          {me.f > 0 && <span>{snap.cards.includes(me.f) ? "Access Card secured here" : "Access Card still on this floor"}</span>}
          {me.f === 0 && <span>Lobby — E at door for courtyard</span>}
        </div>
      </div>

      {me.role && (
        <p className="my-role" style={{ color: ROLES[me.role].color }}>
          {ROLES[me.role].icon} {ROLES[me.role].name}
        </p>
      )}
      {(storyLine || hudWhisper(thrillerOf(snap), snap.rooms)) && (
        <p className="story-line">
          {storyLine?.speaker && <small>{storyLine.speaker}</small>}
          {storyLine?.text ?? hudWhisper(thrillerOf(snap), snap.rooms)}
        </p>
      )}
      <button
        type="button"
        className={`bgm-personal hud-interactive${personalBgmMuted ? " muted" : ""}`}
        title={t(loc, personalBgmMuted ? "musicPersonalMuted" : "musicPersonalOn")}
        onClick={() => { uiTap(); onPersonalBgmMute(!personalBgmMuted); }}
      >
        {personalBgmMuted ? "♪ Off" : "♪ On"}
        <small>{t(loc, "musicPersonal")}</small>
      </button>

      <div className="task">
        <strong className={snap.timer <= 60 ? "late" : ""}>{clock(snap.timer)}</strong>
        <button
          type="button"
          className={`current-step mission-current${checklistOpen ? " open" : ""}`}
          onClick={() => {
            uiTap();
            speakUiHint(activeStep.activeEn);
            setChecklistOpen((o) => !o);
          }}
          title="Mission step — tap for English voice hint"
        >
          <span className="step-badge" aria-hidden="true">{activeStep.icon}</span>
          <span className="step-label">
            <small>{t(loc, "currentStep")} {mission.current}/{MISSION_STEPS.length}</small>
            <strong className="pulse-step mission-subtitle">{loc === "hi" ? activeStep.titleHi : activeStep.titleEn}</strong>
            <span className="step-en">{activeStep.titleEn}</span>
          </span>
        </button>
        <p className={`objective-line${tip?.key ? " pulse-next" : ""}`} title={pulseTip}>
          <span className="objective-icon" aria-hidden="true">◎</span>
          {objective(snap, visitedCourtyard, loc)}
        </p>
        {mission.current === 2 && <p className="card-explain">🔑 {ACCESS_CARD_EXPLAIN[loc]}</p>}
        {checklistOpen && (
          <ol className="mission-steps-hud" aria-label="Mission steps">
            {MISSION_STEPS.map((s, i) => (
              <li key={s.step} className={mission.statuses[i]}>
                <span aria-hidden="true">{mission.statuses[i] === "done" ? "✓" : s.icon}</span>
                <span>{s.titleHi}</span>
              </li>
            ))}
          </ol>
        )}
        <ol aria-label="Rooms to clear" className="room-tokens checklist-hud">
          {Array.from({ length: FLOORS }, (_, f) => f > 0 && (
            <li key={zone(snap, f).name}
              title={focusRoom === f ? `${zone(snap, f).name} — ${snap.cards.includes(f) ? "cleared" : "find the Access Card on this floor"}` : zone(snap, f).name}
              className={[
                snap.cards.includes(f) ? "got" : "pending",
                f === nextFloor && nextFloor > 0 ? "next-hint" : "",
              ].filter(Boolean).join(" ")}
              role="button"
              tabIndex={0}
              onClick={() => {
                uiTap();
                setFocusRoom(f);
                const name = zone(snap, f).name;
                const line = snap.cards.includes(f)
                  ? `${name} cleared.`
                  : `Find the Access Card on ${name}. Take the stairs on the left core.`;
                speakUiHint(line);
              }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFocusRoom(f); } }}
              style={snap.cards.includes(f) ? { background: zone(snap, f).accent, borderColor: "transparent" } : undefined}>
              <span className="token-check" aria-hidden="true">{snap.cards.includes(f) ? "✓" : "○"}</span>
              <span className="token-label">{zone(snap, f).name.split(" ")[0]}</span>
            </li>
          ))}
        </ol>
      </div>

      <ul className="squad">
        {snap.players.filter((p) => p.id !== me.id).map((p) => (
          <li key={p.id} className={p.status}>
            <span><i style={{ background: colorOf(snap, p.id) }} />{p.name}<small>{zone(snap, p.f).name}</small></span>
            {p.status === "up" && <Bar value={p.hp / MAX_HP} />}
            {p.status === "down" && <em>Down, {p.wait}s left</em>}
            {p.status === "dead" && <em>Back in {p.wait}s</em>}
          </li>
        ))}
      </ul>

      <ul className="feed">
        {kills.map((k) => (
          <li key={k.key} className={k.kind}><b>{k.name}</b> dropped {VICTIMS[k.kind]}</li>
        ))}
      </ul>

      {elapsed < 14 && (
        <p className="hint">{t(loc, "controlsHint")}</p>
      )}

      <canvas ref={minimapRef} className="minimap" width={168} height={150} aria-label={t(loc, "minimap")} />

      {beaconKind && me.status === "up" && (
        <div className={`beacon beacon--${beaconKind === "card" ? "card" : "path"}`} aria-live="off">
          <span className="beacon-arrow" style={{ transform: `rotate(${hud.beaconAngle}deg)` }} aria-hidden="true">▲</span>
          <span className="beacon-label">{beaconLabel} <b>{hud.beaconDist}m</b></span>
        </div>
      )}
      {hud.cardToastAt > 0 && (
        <p className="card-toast" key={`card${hud.cardToastAt}`} role="status">
          🔑 Access Card secured ({hud.cardToastN}/{CARDS})
        </p>
      )}

      <div className="outbreak-meter" aria-live="polite">
        <span className="outbreak-label">{t(loc, "outbreakLevel")}</span>
        <ol className="outbreak-stars">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className={i < outbreak ? "lit" : ""} aria-hidden="true" />
          ))}
        </ol>
        <p className="zombie-counter">
          {t(loc, "zombiesLeft")}: <b>{snap.zombiesAlive ?? 0}</b>
          <span className="zombie-pool"> / {snap.zombiesTotal ?? 0}</span>
        </p>
      </div>

      {hud.thirdPerson && !hud.aiming && (
        <p className="cam-mode">{t(loc, "cameraTpp")} · <span>{t(loc, "cameraFps")}</span></p>
      )}

      {tip && (
        <div className="prompt">
          <p>{tip.key && <kbd>E</kbd>} {tip.text}</p>
          {me.f === 0 && doors.street && doors.exit && hud.use?.kind === "station" && (
            <p className="door-hint">
              {doors.street && <span><kbd>E</kbd> Street / Courtyard</span>}
              {doors.exit && (
                <span>
                  <kbd>E</kbd> Exit {snap.power ? (squadAtExit(snap.players) ? "— niklo!" : "— squad bulao") : "— power chahiye"}
                </span>
              )}
            </p>
          )}
          {mate && <Bar value={mate.revive} className="green" />}
          {(tip.text.includes("power") || tip.text.includes("Power")) && snap.fuseProgress > 0 && (
            <Bar value={snap.fuseProgress} className="green" />
          )}
        </div>
      )}
      {me.status === "down" && (
        <div className="downed">
          <strong>You&apos;re down</strong>
          <p>{me.revive > 0 ? "Hold on, you're being revived" : `Get a teammate to you. ${me.wait}s left`}</p>
          <Bar value={me.revive > 0 ? me.revive : me.wait / BLEED_SECONDS} className={me.revive > 0 ? "green" : ""} />
        </div>
      )}
      {me.status === "dead" && (
        <div className="downed">
          <strong>You&apos;re out</strong>
          <p>You&apos;ll be back beside your squad in {me.wait}s, if they last that long.</p>
        </div>
      )}

      {me.status === "up" && !hud.reloading && hud.ammo === 0 && (
        <p className="reload-prompt"><kbd>R</kbd> — {t(loc, "reloadPrompt")}</p>
      )}

      <div className={`loadout${low ? " low" : ""}`}>
        <div className="loadout-health">
          <span>{t(loc, "health")}</span>
          <span className="loadout-hp"><i style={{ transform: `scaleX(${cover})` }} /></span>
        </div>
        <div className="loadout-slots">
          {([me.gun, "pistol"] as (WeaponId | null)[]).filter((w) => w !== me.weapon).map((w, i) => (
            <div key={w ?? `empty${i}`} className={`loadout-slot${w ? "" : " empty"}`} title={w ? WEAPONS[w].name : undefined}>
              {w && <GunIcon weapon={w} />}
            </div>
          ))}
          <div className={`loadout-slot grenade${me.grenades ? "" : " empty"}`} title={t(loc, "grenadeSlot")}>
            <svg className="grenade-icon" viewBox="0 0 16 22" aria-hidden="true">
              <path d="M6 1H11V3H13L15 6L12 5V7A6 6 0 1 1 4 7V4H6Z" />
            </svg>
            <b>{me.grenades}</b>
            <kbd>G</kbd>
          </div>
          <div className="loadout-slot active">
            <GunIcon weapon={me.weapon} />
            <p className="loadout-ammo">
              <b>{hud.reloading ? "··" : hud.ammo}</b>
              <span>/{me.weapon === "pistol" ? "∞" : me.ammo}</span>
            </p>
            <small>{hud.reloading ? "Reloading" : hud.ammo === 0 ? "R — Reload" : gun.name}</small>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Paused({ onResume, onLeave }: { onResume: () => void; onLeave: () => void }) {
  return (
    <div className="paused">
      <button className="resume" onClick={onResume} autoFocus>
        <strong>{t("hi", "clickToPlay")}</strong>
        <span>{t("hi", "gameKeepsRunning")}</span>
      </button>
      <button className="link" onClick={onLeave}>Leave the game</button>
    </div>
  );
}

// ---- Endings ----

const ENDINGS: Record<Result, [string, string]> = {
  escaped: ["You got out", "The front door shuts behind you. Nobody is coming in on Monday."],
  time: ["Time's up", "Ten minutes gone, and the building kept you."],
  down: ["Nobody left", "Your whole squad went down in the dark."],
};

export function Results({ snap, me, onStart, onLeave }: {
  snap: Snapshot; me: PlayerSnap; onStart: () => void; onLeave: () => void;
}) {
  const ranked = [...snap.players].sort((a, b) => b.kills - a.kills);
  const host = snap.players.find((p) => p.id === snap.host);
  const copy = snap.result ? resultsCopy(thrillerOf(snap), snap.rooms) : null;
  const [fallbackTitle, fallbackLine] = snap.result ? ENDINGS[snap.result] : ["Game over", ""];
  const twist = twistOf(snap);
  return (
    <main className={`screen over ${snap.result === "escaped" ? "won" : ""}`}>
      {snap.mood === "fun" && snap.result === "escaped" && <Confetti pieces={120} />}
      <div className="panel">
        <h1>{copy?.headline ?? fallbackTitle}</h1>
        <p className="results-hi" role="status">{resultsMissionHi(snap.result, snap.result === "escaped")}</p>
        <p className="reached">
          {copy?.detail ?? fallbackLine} Rooms cleared: <b>{snap.cards.length} of {CARDS}</b>.
          {snap.result === "escaped" && <> Time to spare: <b>{clock(snap.timer)}</b>.</>}
        </p>
        <p className="note">Today: <b>{twist.title}</b></p>
        <table>
          <thead><tr><th>Employee</th><th>Role</th><th>Kills</th><th>Last seen</th></tr></thead>
          <tbody>
            {ranked.map((p) => (
              <tr key={p.id} className={p.id === me.id ? "you" : ""}>
                <td><i style={{ background: colorOf(snap, p.id) }} />{p.name}</td>
                <td>{p.role ? `${ROLES[p.role].icon} ${ROLES[p.role].name}` : "—"}</td>
                <td>{p.kills}</td>
                <td>{p.status === "up" ? zone(snap, p.f).name : `Down in ${zone(snap, p.f).name}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {me.id === snap.host
          ? <button type="button" className="btn cta wide" onClick={() => { uiConfirm(); onStart(); }}>Play again</button>
          : <p className="waiting">Waiting for {host ? host.name : "the host"} to go again</p>}
        <button className="link" onClick={onLeave}>Leave room</button>
      </div>
    </main>
  );
}

export function Lost({ onRejoin, onHome }: { onRejoin: () => void; onHome: () => void }): ReactNode {
  return (
    <main className="screen over">
      <div className="panel">
        <h1>Signal lost</h1>
        <p className="reached">
          You lost connection to the game. If your squad is still playing you can rejoin, but you&apos;ll start with
          only a pistol.
        </p>
        <button className="btn wide" onClick={onRejoin}>Rejoin the room</button>
        <button className="link" onClick={onHome}>Back to the start</button>
      </div>
    </main>
  );
}
