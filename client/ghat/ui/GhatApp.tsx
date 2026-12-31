"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "../core/settings";
import { GhatGame, type HudState } from "../game/GhatGame";
import { filterCss, type PhotoFilter } from "../game/photo";
import { REGIONS } from "../regions/registry";
import { PLACES } from "../world/layout";
import Hud from "./Hud";
import MapScreen from "./MapScreen";
import PauseMenu from "./PauseMenu";
import PhotoMode from "./PhotoMode";
import StartScreen from "./StartScreen";

type Screen = "start" | "drive" | "pause" | "map" | "photo";

/** Each real region's home village can be the first stop of the day. */
const START_AT = REGIONS.flatMap((r) => PLACES.filter((p) => p.id === r.guide.home));

export default function GhatApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<GhatGame | null>(null);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [screen, setScreen] = useState<Screen>("start");
  const screenRef = useRef<Screen>("start");
  const [progress, setProgress] = useState({ p: 0, label: "Starting" });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [filter, setFilter] = useState<PhotoFilter>("none");
  const [photoTime, setPhotoTime] = useState(15.6);
  const [, setMapTick] = useState(0);

  const go = useCallback((s: Screen) => {
    const prev = screenRef.current;
    screenRef.current = s;
    setScreen(s);
    const game = gameRef.current;
    game?.setPaused(s !== "drive");
    if (s === "photo") {
      game?.setPhoto(true);
      if (game) setPhotoTime(game.timeOfDay);
    } else if (prev === "photo") {
      game?.setPhoto(false);
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let game: GhatGame;
    try {
      game = new GhatGame(canvas, loadSettings(), {
        onProgress: (p, label) => setProgress({ p, label }),
        onReady: () => setReady(true),
        onHud: setHud,
        onToast: (t) => {
          setToast(t);
          if (toastTimer.current) window.clearTimeout(toastTimer.current);
          toastTimer.current = window.setTimeout(() => setToast(null), 2800);
        },
        onPauseRequest: () => {
          const s = screenRef.current;
          if (s === "drive") go("pause");
          else if (s === "pause" || s === "map") go("drive");
        },
        onMapRequest: () => {
          const s = screenRef.current;
          if (s === "drive" || s === "pause") go("map");
        },
        onPhotoRequest: () => {
          const s = screenRef.current;
          if (s === "drive") go("photo");
          else if (s === "photo") go("drive");
        },
        onFatal: setError,
        onSettingsChange: (s) => {
          setSettings(s);
          saveSettings(s);
        },
      });
    } catch (err) {
      console.error("GhatApp: WebGL unavailable", err);
      setError("Your browser couldn't start 3D graphics. Please enable hardware acceleration or try another browser.");
      return;
    }
    game.setPaused(true);
    gameRef.current = game;
    if (process.env.NODE_ENV !== "production") (window as unknown as { __ghat?: GhatGame }).__ghat = game;
    return () => {
      game.dispose();
      gameRef.current = null;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [go]);

  const changeSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
    gameRef.current?.applySettings(s);
  };

  const start = (at?: string) => {
    const g = gameRef.current;
    g?.start();
    const stand = at && g?.standOf(at);
    if (g && stand) g.travelTo(stand);
    go("drive");
    canvasRef.current?.focus();
  };

  const game = gameRef.current;
  return (
    <div className="gx-root">
      <canvas
        ref={canvasRef}
        className="gx-canvas"
        tabIndex={0}
        onContextMenu={(e) => e.preventDefault()}
        style={screen === "photo" && filter !== "none" ? { filter: filterCss(filter) } : undefined}
      />
      {screen !== "start" && screen !== "photo" && hud && settings.showHud && (
        <Hud h={hud} minimapRef={(c) => gameRef.current?.attachMinimap(c)} toast={toast} />
      )}
      {screen !== "start" && screen !== "photo" && !settings.showHud && toast && <div className="gx-toast">{toast}</div>}
      {settings.showFps && hud && <div className="gx-fps">{Math.round(hud.fps)} fps</div>}
      {screen === "start" && <StartScreen progress={progress.p} label={progress.label} ready={ready} error={error} onStart={() => start()} startAt={START_AT.map((p) => ({ name: p.name, onStart: () => start(p.id) }))} />}
      {screen === "pause" && game && (
        <PauseMenu
          settings={{ ...settings, transmission: game.transmission }}
          game={game}
          onChange={changeSettings}
          onResume={() => go("drive")}
          onMap={() => go("map")}
          onPhoto={() => go("photo")}
          onReset={() => {
            game.resetBus();
            go("drive");
          }}
        />
      )}
      {screen === "map" && game?.map && hud && (
        <MapScreen
          map={game.map}
          bus={{ x: hud.x, z: hud.z, heading: hud.heading }}
          pois={game.pois}
          target={game.trip?.stop ?? null}
          discovered={game.career.data.discovered}
          gps={game.gps}
          waypoint={game.waypointId}
          onWaypoint={(id) => {
            game.setWaypoint(id);
            setMapTick((t) => t + 1);
          }}
          onClose={() => go("drive")}
        />
      )}
      {screen === "photo" && game && (
        <PhotoMode
          filter={filter}
          onFilter={setFilter}
          time={photoTime}
          onTime={(h) => {
            setPhotoTime(h);
            game.setTimeOfDay(h);
          }}
          onShoot={() => game.takePhoto(filter)}
          onExit={() => go("drive")}
        />
      )}
    </div>
  );
}
