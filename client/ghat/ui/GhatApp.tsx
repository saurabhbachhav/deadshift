"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "../core/settings";
import { GhatGame, type HudState } from "../game/GhatGame";
import Hud from "./Hud";
import MapScreen from "./MapScreen";
import PauseMenu from "./PauseMenu";
import StartScreen from "./StartScreen";

type Screen = "start" | "drive" | "pause" | "map";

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

  const go = useCallback((s: Screen) => {
    screenRef.current = s;
    setScreen(s);
    gameRef.current?.setPaused(s !== "drive");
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
          toastTimer.current = window.setTimeout(() => setToast(null), 2200);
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
        onFatal: setError,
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

  const start = () => {
    gameRef.current?.start();
    go("drive");
    canvasRef.current?.focus();
  };

  const game = gameRef.current;
  return (
    <div className="gx-root">
      <canvas ref={canvasRef} className="gx-canvas" tabIndex={0} onContextMenu={(e) => e.preventDefault()} />
      {screen !== "start" && hud && (
        <Hud h={hud} minimapRef={(c) => gameRef.current?.attachMinimap(c)} toast={toast} />
      )}
      {settings.showFps && hud && <div className="gx-fps">{Math.round(hud.fps)} fps</div>}
      {screen === "start" && <StartScreen progress={progress.p} label={progress.label} ready={ready} error={error} onStart={start} />}
      {screen === "pause" && (
        <PauseMenu
          settings={{ ...settings, transmission: game?.transmission ?? settings.transmission }}
          onChange={changeSettings}
          onResume={() => go("drive")}
          onMap={() => go("map")}
          onReset={() => {
            gameRef.current?.resetBus();
            go("drive");
          }}
        />
      )}
      {screen === "map" && game?.map && hud && <MapScreen map={game.map} bus={{ x: hud.x, z: hud.z, heading: hud.heading }} onClose={() => go("drive")} />}
    </div>
  );
}
