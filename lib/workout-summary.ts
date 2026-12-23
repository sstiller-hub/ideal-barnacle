// What the summary screen says about a finished workout, worked out from the
// log and nothing else.

import { getDeloadWindows, isDeloadWorkout, type DeloadWindow } from "./deload-history"
import { isWarmupExercise } from "./exercise-heuristics"
import { lastSameWorkout, lastTimeFor, workoutsBefore } from "./last-time"
import { compareSet, type LastSet } from "./set-comparison"
import { isSetEligibleForStats, isValidNumber } from "./set-validation"
import { normalizeExerciseName, type CompletedWorkout, type ExerciseRating, type WorkoutSet } from "./workout-storage"

export type SummarySet = {
  weight: number
  reps: number
  last: LastSet | null
  /** "+5 lb", "Matched". Null with nothing to compare to. */
  comparison: string | null
  beat: boolean
  /** False for a set left out of totals because its numbers look wrong. */
  counted: boolean
  /** Next to the exercise's strongest set, 0 to 1. */
  size: number
}

export type SummaryExercise = {
  key: string
  name: string
  isWarmup: boolean
  rating: ExerciseRating
  sets: SummarySet[]
  best: { weight: number; reps: number } | null
  volume: number
  /** Against the last time this exercise was done. Null with nothing to compare to. */
  delta: number | null
  beat: boolean
}

export type WorkoutSummary = {
  volume: number
  /** The same workout, last time. */
  lastVolume: number | null
  setCount: number
  leftOut: number
  isDeload: boolean
  beaten: number
  /** Exercises that could have been beaten: warm-ups can't. */
  outOf: number
  exercises: SummaryExercise[]
}

type LoggedSet = WorkoutSet & { weight: number; reps: number }

const load = (set: { weight?: number | null; reps?: number | null }) => (set.weight ?? 0) * (set.reps ?? 0)
const volumeOf = (sets: WorkoutSet[]) => sets.filter(isSetEligibleForStats).reduce((sum, set) => sum + load(set), 0)
/** Bodyweight work has no load, so its sets are sized by reps. */
const effort = (set: { weight: number; reps: number }) => (set.weight > 0 ? load(set) : set.reps)

const isLogged = (set: WorkoutSet): set is LoggedSet =>
  Boolean(set.completed) && isValidNumber(set.weight) && isValidNumber(set.reps)

function isBetter(set: LoggedSet, best: LoggedSet): boolean {
  return load(set) - load(best) > 0 || (load(set) === load(best) && (set.weight - best.weight || set.reps - best.reps) > 0)
}

export function summariseWorkout(
  workout: CompletedWorkout,
  history: CompletedWorkout[],
  windows: DeloadWindow[] = getDeloadWindows(),
): WorkoutSummary {
  const earlier = workoutsBefore(workout, history)
  const isDeload = isDeloadWorkout(workout, windows)
  const lastWorkout = isDeload ? null : lastSameWorkout(workout, earlier, windows)

  const heaviestSet = new Map<string, number>()
  for (const past of earlier) {
    for (const exercise of past.exercises ?? []) {
      const key = normalizeExerciseName(exercise.name)
      const most = Math.max(0, ...(exercise.sets ?? []).filter(isSetEligibleForStats).map(load))
      heaviestSet.set(key, Math.max(heaviestSet.get(key) ?? 0, most))
    }
  }

  const exercises = (workout.exercises ?? []).map((exercise, index): SummaryExercise => {
    const isWarmup = isWarmupExercise(exercise.name)
    const logged = (exercise.sets ?? []).filter(isLogged)
    const counted = logged.filter(isSetEligibleForStats)
    const previous = isDeload || isWarmup ? null : lastTimeFor(exercise.name, earlier, windows)
    const previousSets = (previous?.sets ?? []).filter(isLogged)
    const most = heaviestSet.get(normalizeExerciseName(exercise.name)) ?? 0
    const strongest = Math.max(1, ...logged.map(effort))
    const volume = volumeOf(counted)
    const lastVolume = previous ? volumeOf(previous.sets) : 0
    const delta = previous && counted.length > 0 && lastVolume > 0 ? volume - lastVolume : null

    return {
      key: `${exercise.id ?? exercise.name}-${index}`,
      name: exercise.name,
      isWarmup,
      rating: exercise.rating ?? null,
      sets: logged.map((set, setIndex) => {
        const isCounted = isSetEligibleForStats(set)
        const before = previousSets[setIndex] ?? previousSets.at(-1)
        const last = before ? { weight: before.weight, reps: before.reps } : null
        const comparison = isCounted ? compareSet(set, last, most) : null
        return {
          weight: set.weight,
          reps: set.reps,
          last,
          comparison: comparison?.text ?? null,
          beat: comparison?.beat ?? false,
          counted: isCounted,
          size: effort(set) / strongest,
        }
      }),
      best: counted.length > 0 ? counted.reduce((best, set) => (isBetter(set, best) ? set : best)) : null,
      volume,
      delta,
      beat: delta !== null && delta > 0,
    }
  })

  const lastVolume = lastWorkout ? lastWorkout.exercises.reduce((sum, exercise) => sum + volumeOf(exercise.sets ?? []), 0) : 0

  return {
    volume: exercises.reduce((sum, exercise) => sum + exercise.volume, 0),
    lastVolume: lastVolume > 0 ? lastVolume : null,
    setCount: exercises.reduce((sum, exercise) => sum + exercise.sets.filter((set) => set.counted).length, 0),
    leftOut: exercises.reduce((sum, exercise) => sum + exercise.sets.filter((set) => !set.counted).length, 0),
    isDeload,
    beaten: exercises.filter((exercise) => exercise.beat).length,
    outOf: exercises.filter((exercise) => !exercise.isWarmup).length,
    exercises,
  }
}
