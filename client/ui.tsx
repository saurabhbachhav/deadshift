"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { hindiVoiceStatus } from "./guideVoice";
import {
  BLEED_SECONDS, CARDS, COMPANIES, FLOORS, MATCH_SECONDS, MAX_HP, MAX_PLAYERS, PlayerSnap, Result, Snapshot, WEAPONS,
  ZombieKind, squadAtExit,
} from "../shared/game";
import { MONDAY_MORNING, TWISTS } from "../shared/daily";
import { ROLES } from "../shared/roles";
import { lobbyBriefing, ThrillerState, canRestorePower, hudObjective, hudWhisper, resultsCopy } from "../shared/thriller";
import type { RoomSkin } from "../shared/themes";
import { ZOMBIE_NAMES } from "../shared/zombieLines";
import { BGM_LABELS, TIME_LABELS, type BgmTrack, type TimeOfDay } from "../shared/settings";
import type { Kill } from "./App";
import { Hud, PLAYER_COLORS } from "./engine";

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
const zone = (snap: Snapshot, f: number): RoomSkin =>
  snap.rooms[f] ?? { name: COMPANIES[f].name, tagline: COMPANIES[f].line, accent: COMPANIES[f].accent };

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
    onJoin(name.trim(), room);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(code.length === 4 ? code : null);
  };

  return (
    <main className="home">
      <div className="doors" aria-hidden="true" />
      <section className="title">
        <div className="floor-led" aria-hidden="true">☠</div>
        <h1>Deadshift</h1>
        <p className="tagline">Co-op office horror — 10 minutes to escape.</p>
        <p>Random horror-themed rooms, no easy mode. Grab every access token, restore power, and get out together.</p>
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
        <button type="button" className="btn" disabled={busy || code.length !== 4} onClick={() => go(code)}>
          Join this room
        </button>
        <div className="or">no code?</div>
        <button type="button" className="btn dark" disabled={busy} onClick={() => go(null)}>
          Create a new room
        </button>
        {busy && <p className="note" role="status">Calling the lift…</p>}
        {error && <p className="problem" role="alert">{error}</p>}
        <p className="note">1–{MAX_PLAYERS} players. Needs a laptop with a keyboard and mouse.</p>
      </form>
    </main>
  );
}

// ---- Lobby ----

const CONTROLS: [string, string][] = [
  ["W A S D", "Move"], ["Shift", "Run"], ["Mouse", "Look and shoot"],
  ["E", "Pick up, open, revive"], ["R", "Reload"], ["Esc", "Free the mouse"],
];

export function Lobby({ snap, me, code, link, onStart, onLeave, onOpts }: {
  snap: Snapshot; me: PlayerSnap; code: string; link: string; onStart: () => void; onLeave: () => void;
  onOpts: (o: { timeOfDay?: TimeOfDay; bgmTrack?: BgmTrack }) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [guideVoiceHint, setGuideVoiceHint] = useState("");
  useEffect(() => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
    const refresh = () => setGuideVoiceHint(hindiVoiceStatus(synth).lobbyHint);
    refresh();
    synth?.addEventListener("voiceschanged", refresh);
    return () => synth?.removeEventListener("voiceschanged", refresh);
  }, []);
  const field = useRef<HTMLInputElement>(null);
  const copy = async () => {
    field.current?.select();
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
  const pickTime = (timeOfDay: TimeOfDay) => isHost && onOpts({ timeOfDay });
  const pickBgm = (bgmTrack: BgmTrack) => isHost && onOpts({ bgmTrack });
  return (
    <main className="screen">
      <div className="panel lobby">
        <p className="brand-mark">Deadshift</p>
        <section>
          <h2>Room code</h2>
          <p className="big-code">{code}</p>
          <div className="share">
            <input ref={field} readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button className="btn small" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </div>
          <h2>Squad {snap.players.length}/{MAX_PLAYERS}</h2>
          <ul className="roster">
            {snap.players.map((p) => (
              <li key={p.id}>
                <i style={{ background: colorOf(snap, p.id) }} />
                {p.name}
                {p.role && <span className="role-tag" style={{ borderColor: ROLES[p.role].color }}>{ROLES[p.role].icon} {ROLES[p.role].name}</span>}
                <small>{[p.id === me.id && "you", p.id === snap.host && "host"].filter(Boolean).join(", ")}</small>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Today&apos;s twist</h2>
          <p className="daily-twist"><strong>{twistOf(snap).title}</strong> — {twistOf(snap).description}</p>
          <h2>The job</h2>
          <ul className="job">
            {lobbyBriefing(snap.rooms).map((line) => <li key={line}>{line}</li>)}
          </ul>
          <h2>Roles</h2>
          <ul className="roles-legend">
            {Object.values(ROLES).map((r) => <li key={r.id}><span style={{ color: r.color }}>{r.icon}</span> {r.name} — {r.description}</li>)}
          </ul>
          <h2>Atmosphere</h2>
          <div className="toggle-row">
            <span>Time</span>
            {(["night", "day"] as TimeOfDay[]).map((t) => (
              <button key={t} type="button" className={`chip${snap.timeOfDay === t ? " on" : ""}`} disabled={!isHost}
                onClick={() => pickTime(t)}>{t === "night" ? "Night" : "Day"}</button>
            ))}
          </div>
          <p className="note subtle">{TIME_LABELS[snap.timeOfDay]}</p>
          <div className="toggle-row">
            <span>Music</span>
            {(["a", "b", "rotate"] as BgmTrack[]).map((t) => (
              <button key={t} type="button" className={`chip${snap.bgmTrack === t ? " on" : ""}`} disabled={!isHost}
                onClick={() => pickBgm(t)}>{t === "a" ? "Track A" : t === "b" ? "Track B" : "Auto"}</button>
            ))}
          </div>
          <p className="note subtle">{BGM_LABELS[snap.bgmTrack]}</p>
          <p className="note subtle">{guideVoiceHint}</p>
          <h2>Controls</h2>
          <dl className="controls">
            {CONTROLS.map(([key, what]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>)}
          </dl>
          <p className="note">Difficulty is always brutal. Guns, ammo and medkits are on the ground in each zone. Headphones recommended.</p>
          {me.id === snap.host
            ? <button className="btn wide" onClick={onStart}>Start the ten minutes</button>
            : <p className="waiting">Waiting for {host ? host.name : "the host"} to start</p>}
          <button className="link" onClick={onLeave}>Leave room</button>
        </section>
      </div>
    </main>
  );
}

// ---- In game ----

function objective(snap: Snapshot) {
  return hudObjective(thrillerOf(snap), snap.rooms);
}

/** The line shown next to E, or why nothing will happen yet. */
function prompt(snap: Snapshot, me: PlayerSnap, use: NonNullable<Hud["use"]>): { key: boolean; text: string } {
  if (use.kind === "revive") {
    const mate = snap.players.find((p) => p.id === use.id);
    return { key: true, text: `Hold to revive ${mate?.name ?? "your teammate"}` };
  }
  if (use.kind === "item") {
    const { kind, weapon } = use.item;
    if (kind === "card") return { key: true, text: "Claim the access token" };
    if (kind === "drive") return { key: true, text: "Take the Helix drive" };
    if (kind === "gun" && weapon) return { key: true, text: `${me.gun ? "Swap for" : "Take"} the ${WEAPONS[weapon].name}` };
    return { key: true, text: "Use the medkit" };
  }
  const missing = CARDS - snap.cards.length;
  switch (use.station) {
    case "up": return { key: true, text: `Stairs — ${zone(snap, me.f + 1).name}` };
    case "down": return { key: true, text: `Stairs — ${zone(snap, me.f - 1).name}` };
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
      if (!snap.power) return { key: false, text: "Sealed until the power is back" };
      return squadAtExit(snap.players) ? { key: true, text: "Get out" } : { key: false, text: "Wait here for the rest of your squad" };
  }
}

export function HudView({ snap, me, hud, kills, storyLine, guideLine }: {
  snap: Snapshot; me: PlayerSnap; hud: Hud; kills: Kill[];
  storyLine: { text: string; speaker?: string } | null;
  guideLine: { text: string; speaker?: string } | null;
}) {
  const mate = hud.use?.kind === "revive" ? snap.players.find((p) => hud.use?.kind === "revive" && p.id === hud.use.id) : undefined;
  const gun = WEAPONS[me.weapon];
  const low = me.status === "up" && me.hp <= 35;
  const tip = hud.use && me.status === "up" ? prompt(snap, me, hud.use) : null;
  const elapsed = MATCH_SECONDS - snap.timer;
  return (
    <div className={`hud${snap.timeOfDay === "night" ? " night" : " day"}`}>
      {snap.timeOfDay === "night" && <div className="haunt-vignette" aria-hidden="true" />}
      {guideLine && (
        <div className="cctv-feed">
          <span className="rec" aria-hidden="true">● REC</span>
          <small>{guideLine.speaker ?? "अज्ञात — कैमरा १२"}</small>
          <p>{guideLine.text}</p>
        </div>
      )}
      {low && <div className="low-health" />}
      {hud.hurtAt > 0 && <div className="hurt" key={`hurt${hud.hurtAt}`} />}
      {hud.doorAt > 0 && <div className="through" key={`door${hud.doorAt}`} />}

      {me.status === "up" && (
        <div className={`crosshair${hud.aiming ? " ads" : ""}`} aria-hidden="true">
          <i /><i /><i /><i />
          {hud.hitAt > 0 && <b key={hud.hitAt} className={hud.headshot ? "head" : ""} />}
        </div>
      )}

      <div className="place">
        <div className="floor-led" style={{ borderColor: zone(snap, me.f).accent }} aria-hidden="true">◎</div>
        <div>
          <strong>{zone(snap, me.f).name}</strong>
          <span className="zone-tag">{zone(snap, me.f).tagline}</span>
          {me.f > 0 && <span>{snap.cards.includes(me.f) ? "Token secured here" : "Access token still hidden here"}</span>}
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
      <div className="task">
        <strong className={snap.timer <= 60 ? "late" : ""}>{clock(snap.timer)}</strong>
        <p>{objective(snap)}</p>
        <ol aria-label="Rooms to clear" className="room-tokens">
          {Array.from({ length: FLOORS }, (_, f) => f > 0 && (
            <li key={zone(snap, f).name} title={zone(snap, f).name} className={snap.cards.includes(f) ? "got" : ""}
              style={snap.cards.includes(f) ? { background: zone(snap, f).accent } : undefined}>
              {zone(snap, f).name.split(" ")[0]}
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
        <p className="hint">
          <kbd>W A S D</kbd> move <kbd>Shift</kbd> run <kbd>LMB</kbd> shoot <kbd>RMB</kbd> aim <kbd>E</kbd> interact <kbd>R</kbd> reload
        </p>
      )}

      {tip && (
        <div className="prompt">
          <p>{tip.key && <kbd>E</kbd>} {tip.text}</p>
          {mate && <Bar value={mate.revive} className="green" />}
          {tip.text.includes("restore power") && snap.fuseProgress > 0 && <Bar value={snap.fuseProgress} className="green" />}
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

      <div className={`vitals ${low ? "low" : ""}`}>
        <span className="number">{me.hp}</span>
        <div><span>Health</span><Bar value={me.hp / MAX_HP} /></div>
      </div>
      <div className="arsenal">
        <p className="ammo">
          <span className="number">{hud.reloading ? "··" : hud.ammo}</span>
          <span>/ {me.weapon === "pistol" ? "∞" : me.ammo}</span>
        </p>
        <p className="gun-name">{hud.reloading ? "Reloading" : hud.ammo === 0 ? "Press R to reload" : gun.name}</p>
      </div>
    </div>
  );
}

export function Paused({ onResume, onLeave }: { onResume: () => void; onLeave: () => void }) {
  return (
    <div className="paused">
      <button className="resume" onClick={onResume} autoFocus>
        <strong>Click to play</strong>
        <span>The game keeps running while you&apos;re here.</span>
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
      <div className="panel">
        <h1>{copy?.headline ?? fallbackTitle}</h1>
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
          ? <button className="btn wide" onClick={onStart}>Play again</button>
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
