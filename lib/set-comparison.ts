import { plural } from "./utils"

type SetValues = { weight: number | null; reps: number | null }
export type LastSet = { weight: number; reps: number }

export type SetComparison = {
  /** True only when this set beats last time. The one thing that earns green. */
  beat: boolean
  /** Short, sentence case: "+10 lb", "Personal best", "Same as last time". */
  text: string
}

/**
 * This set against the same set last time. Null when there is nothing to
 * compare: no history here, or a value still missing.
 */
export function compareSet(
  set: SetValues,
  last: LastSet | null,
  maxHistoricalVolume: number,
): SetComparison | null {
  if (!last || typeof set.weight !== "number" || typeof set.reps !== "number") return null

  const volume = set.weight * set.reps
  if (volume > maxHistoricalVolume) return { beat: true, text: "Personal best" }

  const weightDelta = set.weight - last.weight
  const repsDelta = set.reps - last.reps
  if (weightDelta > 0) return { beat: true, text: `+${weightDelta} lb` }
  if (weightDelta === 0 && repsDelta > 0) {
    return { beat: true, text: `+${repsDelta} ${plural(repsDelta, "rep", "reps")}` }
  }
  if (weightDelta === 0 && repsDelta === 0) return { beat: false, text: "Matched" }

  // Lighter but more total weight moved than last time's set: still a win.
  const volumeDelta = volume - last.weight * last.reps
  if (volumeDelta > 1e-9) return { beat: true, text: `+${Math.round(volumeDelta)} lb volume` }

  return { beat: false, text: "Recovery set" }
}

/** "8-10 / 8-10 / 12-15" has one target per set; anything else applies to all. */
export function targetForSet(targetReps: string | undefined, setIndex: number): string {
  const parts = (targetReps ?? "").split("/").map((part) => part.trim()).filter(Boolean)
  const target = parts.length > 1 ? parts[Math.min(setIndex, parts.length - 1)] : (parts[0] ?? "")
  return target.replace(/\s*-\s*/g, "–")
}
