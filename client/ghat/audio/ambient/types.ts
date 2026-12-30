export interface AmbientState {
  dt: number;
  /** 0 night .. 1 day; around 0.3–0.6 is dawn/dusk. */
  day: number;
  /** 0 dry .. 1 heavy monsoon downpour. */
  rain: number;
  /** 0 calm .. 1 gale. */
  wind: number;
  /** Bus speed in m/s. */
  speed: number;
  listener: { x: number; y: number; z: number; yaw: number };
  /** 0..1 proximity to a village / town centre. */
  village: number;
  town: number;
  /** 0..1 forest density around the listener. */
  forest: number;
  /** 0..1 proximity to a river. */
  river: number;
  /** Nearby waterfalls (already culled to the closest few); size 0..1 scales loudness. */
  waterfalls: { x: number; y: number; z: number; size: number }[];
  altitude: number;
  /** Listener is inside the bus cab: muffle the outside, add rain drumming on the roof. */
  interior: boolean;
  paused: boolean;
}
