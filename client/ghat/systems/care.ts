import { clamp, smoothstep } from "../core/noise";

export const TANK_L = 150;
export const DIESEL_PER_L = 95;
export const FILL_L_PER_S = 7;
/** Rupees to take the body from wrecked (1) to new (0). */
export const REPAIR_FULL = 4000;
export const REPAIR_PER_S = 0.08;
export const TOW_FEE = 600;
export const TOW_LITRES = 25;

/** Litres per second at a given engine load (0..1) and rpm. */
export function burnRate(load: number, rpm: number): number {
  const lph = 2 + 160 * clamp(load, 0, 1) * clamp(rpm / 2500, 0, 1.2);
  return lph / 3600;
}

/** Body damage from one physics impact (impulse-ish units; ~3 is a hard crash). */
export function impactDamage(impact: number): number {
  return Math.max(0, impact - 0.8) * 0.035;
}

/** Engine power left after damage. */
export function engineHealth(damage: number): number {
  return 1 - 0.6 * smoothstep(0.45, 1, damage);
}

export interface CareState {
  /** Litres in the tank. */
  fuel: number;
  /** 0 new .. 1 wrecked. */
  damage: number;
}

export interface ServiceStep {
  litres: number;
  repaired: number;
  cost: number;
  done: boolean;
}

/** One frame at the pump: fill what the wallet allows. Money may already be negative: then nothing is sold. */
export function refuelStep(s: CareState, money: number, dt: number): ServiceStep {
  const room = TANK_L - s.fuel;
  const afford = Math.max(0, money) / DIESEL_PER_L;
  const litres = Math.max(0, Math.min(room, afford, FILL_L_PER_S * dt));
  s.fuel += litres;
  return { litres, repaired: 0, cost: litres * DIESEL_PER_L, done: TANK_L - s.fuel < 0.05 || afford - litres < 0.01 };
}

export function repairStep(s: CareState, money: number, dt: number): ServiceStep {
  const afford = Math.max(0, money) / REPAIR_FULL;
  const repaired = Math.max(0, Math.min(s.damage, afford, REPAIR_PER_S * dt));
  s.damage -= repaired;
  return { litres: 0, repaired, cost: repaired * REPAIR_FULL, done: s.damage < 0.002 || afford - repaired < 0.0005 };
}
