/**
 * Which logged workouts were deload-week sessions.
 *
 * Deload sessions are done at ~72% of working weight with half the sets, so
 * they must not become "last time": the next session would prefill from the
 * light numbers (and a second deload session would scale them down again).
 * Prefill and the LAST column skip them and reach back to the most recent
 * full-weight session.
 *
 * A workout counts as a deload session when it is flagged `deload: true`
 * (set when it is saved during a deload) or when it was done inside a known
 * deload window. Windows come from localStorage, so workouts logged before the
 * flag existed, or synced from another device, are still recognised.
 */

export const DELOAD_KEY = "deload_week"
export const DELOAD_ENDED_KEY = "deload_week_last_ended"
export const DELOAD_HISTORY_KEY = "deload_week_history"

const DELOAD_LENGTH_MS = 7 * 24 * 60 * 60 * 1000

export type DeloadWindow = { startedAt: string; endsAt: string }

type WorkoutTimes = {
  deload?: boolean
  startedAt?: string
  endedAt?: string
  date?: string
}

function readJson<T>(key: string): T | null {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return null
  const raw = localStorage.getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function isWindow(value: any): value is DeloadWindow {
  return (
    value &&
    typeof value.startedAt === "string" &&
    typeof value.endsAt === "string" &&
    Number.isFinite(Date.parse(value.startedAt)) &&
    Number.isFinite(Date.parse(value.endsAt))
  )
}

function readHistory(): DeloadWindow[] {
  const stored = readJson<unknown>(DELOAD_HISTORY_KEY)
  return Array.isArray(stored) ? stored.filter(isWindow) : []
}

function writeHistory(windows: DeloadWindow[]): void {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return
  localStorage.setItem(DELOAD_HISTORY_KEY, JSON.stringify(windows))
}

function sameStart(a: DeloadWindow, b: DeloadWindow): boolean {
  return Math.abs(Date.parse(a.startedAt) - Date.parse(b.startedAt)) < 60_000
}

/** Add or update deload windows (matched by start time) in the stored history. */
export function recordDeloadWindows(windows: DeloadWindow[]): void {
  const history = readHistory()
  for (const next of windows.filter(isWindow)) {
    const index = history.findIndex((existing) => sameStart(existing, next))
    if (index >= 0) history[index] = { startedAt: history[index].startedAt, endsAt: next.endsAt }
    else history.push({ startedAt: next.startedAt, endsAt: next.endsAt })
  }
  writeHistory(history)
}

/** Every deload window this device knows about, including an active one. */
export function getDeloadWindows(): DeloadWindow[] {
  const windows = readHistory()

  const active = readJson<unknown>(DELOAD_KEY)
  if (isWindow(active) && !windows.some((w) => sameStart(w, active))) {
    windows.push({ startedAt: active.startedAt, endsAt: active.endsAt })
  }

  // Before the history existed only the last end date was kept. Deloads run
  // seven days, so the start is recoverable from it.
  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    const lastEnded = localStorage.getItem(DELOAD_ENDED_KEY)
    const endMs = lastEnded ? Date.parse(lastEnded) : NaN
    if (Number.isFinite(endMs)) {
      const covered = windows.some(
        (w) => Math.abs(Date.parse(w.endsAt) - endMs) < 60_000 || (Date.parse(w.startedAt) <= endMs && endMs <= Date.parse(w.endsAt)),
      )
      if (!covered) {
        windows.push({ startedAt: new Date(endMs - DELOAD_LENGTH_MS).toISOString(), endsAt: new Date(endMs).toISOString() })
      }
    }
  }

  return windows
}

function workoutTime(workout: WorkoutTimes): number {
  for (const value of [workout.startedAt, workout.endedAt, workout.date]) {
    const ms = value ? Date.parse(value) : NaN
    if (Number.isFinite(ms)) return ms
  }
  return NaN
}

export function isDeloadWorkout(workout: WorkoutTimes, windows: DeloadWindow[] = getDeloadWindows()): boolean {
  if (workout.deload === true) return true
  const at = workoutTime(workout)
  if (!Number.isFinite(at)) return false
  return windows.some((w) => Date.parse(w.startedAt) <= at && at < Date.parse(w.endsAt))
}

/**
 * The workouts to read "last time" from: deload sessions left out. When an
 * exercise has only ever been done in deload sessions, those are used rather
 * than nothing.
 */
export function withoutDeloadWorkouts<T extends WorkoutTimes>(
  workouts: T[],
  windows: DeloadWindow[] = getDeloadWindows(),
): T[] {
  const full = workouts.filter((workout) => !isDeloadWorkout(workout, windows))
  return full.length > 0 ? full : workouts
}
