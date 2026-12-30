"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AREA } from "../shared/area";
import type { BgmTrack, ClientMsg, Mood, ServerMsg, Snapshot, TimeOfDay, ZombieKind } from "../shared/game";
import { preloadCharacterModels } from "./characters";
import { Game } from "./engine";
import type { Hud } from "./hudTypes";
import { normalizeSnapshot } from "./snapshot";
import {
  DEFAULT_BGM_ENABLED, DEFAULT_BGM_TRACK, DEFAULT_LOCALE, DEFAULT_MOOD, DEFAULT_TIME_OF_DAY, type Locale,
} from "../shared/settings";
import { isPersonalBgmMuted, setPersonalBgmMuted } from "./bgmPrefs";
import { applyBgmFromSnap, stopMusic } from "./sound";
import { stopUiSpeech } from "./clickVoice";
import { Home, HudView, Lobby, Lost, MatchStartOverlay, Paused, Results } from "./ui";

export interface Kill { key: number; name: string; kind: ZombieKind }
interface Session { id: string; code: string }

/** Home screen borrows the look of the last room you were in. */
const LAST_MOOD_KEY = "deadshift-last-mood";
const UNREACHABLE = "We couldn't reach the game. Check your connection and try again.";

export function App({ invite, shareOrigin }: { invite: string; shareOrigin: string | null }) {
  const [session, setSession] = useState<Session | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [kills, setKills] = useState<Kill[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [storyLine, setStoryLine] = useState<{ text: string; speaker?: string } | null>(null);
  const [guideLine, setGuideLine] = useState<{ text: string; speaker?: string } | null>(null);
  const [missionOverlayDismissed, setMissionOverlayDismissed] = useState(false);
  const [personalBgmMute, setPersonalBgmMute] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const name = useRef("");

  const send = useCallback((m: ClientMsg) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(m));
  }, []);

  const reset = useCallback(() => {
    const old = socket.current;
    socket.current = null; // Closing on purpose: the close handler ignores sockets that aren't current.
    old?.close();
    stopMusic();
    setSession(null);
    setSnap(null);
    setHud(null);
    setKills([]);
    setStoryLine(null);
    setGuideLine(null);
    setMissionOverlayDismissed(false);
    setLost(false);
    setBusy(false);
  }, []);

  useEffect(() => reset, [reset]);

  useEffect(() => {
    setPersonalBgmMute(isPersonalBgmMuted());
  }, []);

  const join = useCallback((player: string, code: string | null) => {
    reset();
    setError(null);
    setBusy(true);
    name.current = player;
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    socket.current = ws;
    let joined = false;
    let killKey = 0;
    // Snapshots arrive constantly, so a few silent checks in a row mean the link is dead.
    let silent = 0;
    const watchdog = setInterval(() => {
      if (++silent < 4) return;
      ws.close();
      ended(); // A dead link can take minutes to report its own close.
    }, 2000);
    const ended = () => {
      clearInterval(watchdog);
      if (socket.current !== ws) return;
      socket.current = null;
      setBusy(false);
      if (joined) {
        setLost(true);
        if (document.pointerLockElement) document.exitPointerLock();
      } else setError(UNREACHABLE);
    };
    ws.onopen = () => ws.send(JSON.stringify({ t: "join", name: player, code } satisfies ClientMsg));
    ws.onclose = ended;
    ws.onmessage = (e) => {
      if (socket.current !== ws) return;
      silent = 0;
      let m: ServerMsg;
      try {
        m = JSON.parse(String(e.data)) as ServerMsg;
      } catch {
        return;
      }
      switch (m.t) {
        case "error":
          reset();
          setError(m.message);
          return;
        case "joined":
          joined = true;
          setBusy(false);
          setSession({ id: m.id, code: m.code });
          history.replaceState(null, "", `?room=${m.code}`);
          return;
        case "kill": {
          const key = ++killKey;
          setKills((k) => [...k.slice(-4), { key, name: m.name, kind: m.kind }]);
          setTimeout(() => setKills((k) => k.filter((x) => x.key !== key)), 4000);
          break;
        }
        case "snap":
          setSnap(normalizeSnapshot(m));
          break;
      }
      game.current?.receive(m);
    };
  }, [reset]);

  const id = session?.id;
  useEffect(() => {
    if (!id || !canvas.current) return;
    let g: Game | null = null;
    let cancelled = false;
    void (async () => {
      try {
        await preloadCharacterModels();
        if (cancelled || !canvas.current) return;
        g = new Game(canvas.current, id, send, setHud, setStoryLine, setGuideLine);
        game.current = g;
      } catch (e) {
        console.error(e);
        if (!cancelled) {
          reset();
          setError("This browser couldn't start the 3D view. Try the latest Chrome or Edge with hardware acceleration on.");
        }
      }
    })();
    return () => {
      cancelled = true;
      if (g) g.dispose();
      game.current = null;
    };
  }, [id, send, reset]);

  const phase = snap?.phase;
  useEffect(() => {
    if (!session || !snap) return;
    applyBgmFromSnap(
      snap.phase,
      snap.timer,
      snap.bgmTrack ?? DEFAULT_BGM_TRACK,
      session.code,
      snap.bgmEnabled !== false,
      snap.mood ?? DEFAULT_MOOD,
      snap.result,
    );
  }, [session, snap?.phase, snap?.timer, snap?.bgmTrack, snap?.bgmEnabled, snap?.mood, snap?.twistId, personalBgmMute]);

  const mood = snap?.mood ?? DEFAULT_MOOD;
  useEffect(() => {
    if (session) localStorage.setItem(LAST_MOOD_KEY, mood);
    document.body.dataset.mood = session ? mood : localStorage.getItem(LAST_MOOD_KEY) === "fun" ? "fun" : "horror";
    return () => { delete document.body.dataset.mood; };
  }, [session, mood]);

  useEffect(() => {
    if (phase === "lobby" || phase === "over") stopUiSpeech();
  }, [phase]);

  useEffect(() => {
    if (snap?.phase === "play" && hud?.locked) setMissionOverlayDismissed(true);
  }, [snap?.phase, hud?.locked]);

  const home = () => {
    reset();
    history.replaceState(null, "", location.pathname);
  };

  if (!session) return <Home invite={invite} error={error} busy={busy} onJoin={join} />;

  const start = () => {
    setMissionOverlayDismissed(false);
    send({
      t: "start",
      timeOfDay: snap?.timeOfDay ?? DEFAULT_TIME_OF_DAY,
      mood: snap?.mood ?? DEFAULT_MOOD,
      bgmTrack: snap?.bgmTrack ?? DEFAULT_BGM_TRACK,
      bgmEnabled: snap?.bgmEnabled ?? DEFAULT_BGM_ENABLED,
      locale: snap?.locale ?? DEFAULT_LOCALE,
    });
    game.current?.lock();
  };
  const setOpts = (o: { timeOfDay?: TimeOfDay; mood?: Mood; bgmTrack?: BgmTrack; bgmEnabled?: boolean; locale?: Locale }) => {
    send({ t: "opts", ...o });
  };
  const togglePersonalBgm = (muted: boolean) => {
    setPersonalBgmMuted(muted);
    setPersonalBgmMute(muted);
    if (muted) stopMusic();
  };
  const link = `${shareOrigin ?? (typeof location === "undefined" ? "" : location.origin)}/deadshift?room=${session.code}`;
  const me = snap?.players.find((p) => p.id === session.id);
  const playing = snap?.phase === "play";

  return (
    <>
      <canvas ref={canvas} className="stage" key={session.id} />
      <p className="map-credit">Outside: {AREA.name}. Map data © OpenStreetMap contributors</p>
      {lost ? (
        <Lost onRejoin={() => join(name.current, session.code)} onHome={home} />
      ) : !snap || !me ? (
        <p className="connecting">Entering the building…</p>
      ) : (
        <>
          {snap.phase === "lobby" && (
            <Lobby snap={snap} me={me} code={session.code} link={link} onStart={start} onLeave={home} onOpts={setOpts} />
          )}
          {snap.phase === "over" && <Results snap={snap} me={me} onStart={start} onLeave={home} />}
          {playing && hud && (
            <>
              <MatchStartOverlay
                snap={snap}
                dismissed={missionOverlayDismissed}
                onDismiss={() => setMissionOverlayDismissed(true)}
              />
              <HudView
                snap={snap}
                me={me}
                hud={hud}
                kills={kills}
                storyLine={storyLine}
                guideLine={guideLine}
                personalBgmMuted={personalBgmMute}
                onPersonalBgmMute={togglePersonalBgm}
              />
            </>
          )}
          {playing && hud && !hud.locked && <Paused onResume={() => game.current?.lock()} onLeave={home} />}
        </>
      )}
    </>
  );
}
