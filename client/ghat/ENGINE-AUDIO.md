# Ghat Express — MSRTC Lal Pari–inspired audio

Procedural Web Audio only (no copyrighted samples). Tuned for Maharashtra ST **front-engine** red buses (Ashok Leyland / Tata inline‑6 class): lumpy idle, injection knock, loud under ghat load, fan roar and gear whine instead of a turbo whistle.

## How the engine works

`audio/dieselLoops.ts` renders eight short loops when driving starts: 650, 1050, 1650 and 2500 rpm, each coasting and pulling. Every combustion is placed one at a time (six per two crank turns), and rings the exhaust, block and panels at fixed frequencies. The cylinders are deliberately uneven, which gives the idle its lope.

`audio/busAudio.ts` plays all eight at the same crank speed, crossfades by rpm and by how hard the engine is pulling, then filters and splits them into the cab and exterior mixes.

## Layers

| Layer | Role |
| ----- | ---- |
| Combustion loops | Firing note = rpm / 20 Hz (32 Hz at idle, 95 Hz at 1900 rpm); body rings at 64–610 Hz, knock at 1.1–2.7 kHz |
| Coasting ↔ pulling | From `throttle` and `load`; off-throttle is always coasting, even though `load` is non-zero in engine braking |
| Idle hunting | About ±1.5 % rpm wander near idle |
| Level | A full-load climb is about 8 dB above idle |
| Fan | Band-passed noise that grows with rpm² (never a tone) |
| Gear whine | Quiet triangle at input-shaft tooth rate: strong in 1 and R, mild in 2, almost none in 3 |
| Engine brake | Low band-pass rumble when `engineBrake` |
| Gear shift | Engine drops out for 0.2–0.3 s with a gearbox clunk |
| Air brakes | Short hiss on apply; valve pop and air dump on release, longer after a longer press |
| Horn | Two trumpets (311 and 392 Hz), each a mistuned pair, bending up to pitch; brass resonances near 1 and 2.1 kHz |
| Road, tyre squeal, scrape, wind | Noise bands driven by speed, surface, slip and wet |
| Cab vs chase | Driver view: low-passed with a boom near 125 Hz. Other views: brighter exterior mix |

## Physics inputs

`BusAudio.update()` reads: `rpm`, `throttle`, `load`, `gear`, `speed`, `slip`, `scrape`, `brake`, `engineBrake`, `reversing`, `interior` (driver camera), `surface`, `wet`, `rain`.

## Tuning rules

- `osc()` connects the oscillator at the level you pass. Never also route it to a gain node: the first release did, so its fan played as a constant 242–590 Hz tone louder than the engine.
- An LFO on a gain adds to it. Keep its depth below the gain it modulates.
- Loops share one crank speed; set every `playbackRate` from the same rpm or crossfades cancel.

## License

All synthesis is in `audio/`. No third-party audio files.
