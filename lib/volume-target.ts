import { stepBelow } from "./weight-step"

// Rep targets for a lighter set that still out-lifts a heavier one.
// Volume is weight × reps, so dropping the load can still beat last time (or
// the all-time best set) as long as enough reps go with it.

/** Fewest whole reps at `weight` whose volume is strictly above `volume`. */
export function repsToBeatVolume(volume: number, weight: number): number | null {
  if (!(weight > 0) || !(volume >= 0)) return null
  // Strictly above: matching is not beating. The epsilon keeps float noise
  // (e.g. 92.5 × 8) from tipping an exact match into "beaten".
  return Math.floor(volume / weight + 1e-9) + 1
}

export type LighterSetTarget = {
  weight: number
  /** Reps that beat last time's set volume. */
  repsToBeatLast: number
  /** Reps that beat the all-time best set volume, when that is a different number. */
  repsForPr: number | null
}

/**
 * Targets for a set done lighter than last time, or null when the weight is
 * not lighter. `maxReps` drops a target the app would refuse to log.
 */
export function lighterSetTarget(
  weight: number | null | undefined,
  last: { weight: number; reps: number } | null,
  maxHistoricalVolume: number,
  maxReps: number,
): LighterSetTarget | null {
  if (!last || typeof weight !== "number" || !(weight > 0) || weight >= last.weight) return null
  const repsToBeatLast = repsToBeatVolume(last.weight * last.reps, weight)
  if (repsToBeatLast === null || repsToBeatLast > maxReps) return null
  const prReps = maxHistoricalVolume > 0 ? repsToBeatVolume(maxHistoricalVolume, weight) : null
  const repsForPr =
    prReps !== null && prReps > repsToBeatLast && prReps <= maxReps ? prReps : null
  return { weight, repsToBeatLast, repsForPr }
}

/**
 * The "I need to go lighter" step: the next weight the equipment can be set to
 * below the current weight (or last time's), with the reps that still beat
 * last time's volume. `step` is the equipment's increment, so a 10 lb stack at
 * 105 drops to 100, not 95. Returns null when the drop would need more reps
 * than `maxReps`.
 */
export function dropWeightPlan(
  currentWeight: number | null | undefined,
  last: { weight: number; reps: number },
  maxReps: number,
  step = 5,
): { weight: number; reps: number } | null {
  const from = typeof currentWeight === "number" && currentWeight > 0 ? currentWeight : last.weight
  const weight = stepBelow(from, step)
  if (!(weight > 0)) return null
  const reps = repsToBeatVolume(last.weight * last.reps, weight)
  if (reps === null || reps > maxReps) return null
  return { weight, reps }
}
