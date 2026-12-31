# Ghat Express — MSRTC Lal Pari–inspired audio

Procedural Web Audio only (no copyrighted samples). Tuned for Maharashtra ST **front-engine** red buses (Ashok Leyland / Tata inline‑6 class, ~5–7 L): deep idle, mechanical clatter beside the driver, loud under ghat load, old-school fan whine (no modern turbo whistle).

## Layers

| Layer | Role |
| ----- | ---- |
| Idle rumble | Sub‑30 Hz triangle + low firing hum at ~650 rpm |
| Block / mid RPM | Detuned saws through load‑tracking low‑pass |
| High RPM roar | Filter opens with RPM and `load` |
| Valve clatter | Band‑pass noise, stronger in cab mix |
| Exhaust pulse | Noise band at half firing rate, louder at low RPM |
| Fan | Sine tied to RPM + load (cooling), not turbo |
| Engine brake | Extra band‑pass rumble when `engineBrake` (compression) |
| Gear shift | Cab metallic clunk + brief dip; optional downshift whine |
| Air brakes | Hiss on long brake release; light apply rumble while held |
| Road | Separate asphalt rumble vs dirt rumble; wet reduces asphalt hiss |
| Tyre squeal | Slip-driven (existing) |
| Horn | MSRTC-style **dual/triple-tone air pressure** horn (D + G + B-ish), swell + beating |
| Cab vs chase | Engine sent through cab low‑pass (driver) vs exterior high‑pass (chase/bumper) |

## Physics inputs

`BusAudio.update()` reads: `rpm`, `throttle`, `load`, `gear`, `speed`, `slip`, `scrape`, `brake`, `engineBrake`, `reversing`, `interior` (driver camera), `surface`, `wet`, `rain`.

`load` and `engineBrake` come from `BusPhysics` (grade, lug, clutch slip, compression braking).

## License

All synthesis in `audio/busAudio.ts`. No third-party audio files.