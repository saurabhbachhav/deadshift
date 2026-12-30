/** Max simultaneous one-shot calls (birds, bells, barks...). Thunder bypasses it. */
export const MAX_SHOTS = 12;
/** Beds, waterfalls and event scheduling run at this rate (s); only the listener moves every frame. */
export const CONTROL_DT = 0.1;
export const FALL_VOICES = 3;
export const FALL_REF_M = 40;
export const FALL_MAX_M = 1500;
/** A pooled waterfall voice that lost its target fades this long before it may jump elsewhere. */
export const FALL_RELEASE_S = 1.5;
export const SPEED_OF_SOUND = 340;
export const CRACK_RANGE_M = 1500;
export const MAX_THUNDER_M = 20000;
export const OUTSIDE_OPEN_HZ = 18000;
export const OUTSIDE_MUFFLED_HZ = 700;
