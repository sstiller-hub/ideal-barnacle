// What "last time" means, in one place, for a workout that has been logged:
// Home, the summary and the tests all ask here. The live session has its own
// lookups in workout-storage, which follow the same rule.
//
// Only what came before counts, and a deload is never last time: it is light
// on purpose, so the week after one would look like a gain across the board.

import { getDeloadWindows, withoutDeloadWorkouts, type DeloadWindow } from "./deload-history"
import { normalizeExerciseName, type CompletedWorkout, type Exercise } from "./workout-storage"

const timeOf = (workout: CompletedWorkout) => new Date(workout.startedAt ?? workout.date).getTime()

/** Everything logged before this workout, newest first. */
export function workoutsBefore(workout: CompletedWorkout, history: CompletedWorkout[]): CompletedWorkout[] {
  const time = timeOf(workout)
  return history
    .filter((candidate) => candidate.id !== workout.id && timeOf(candidate) < time)
    .sort((a, b) => timeOf(b) - timeOf(a))
}

/** The last time this workout was done. Routines are matched by name: two leg days are not the same workout. */
export function lastSameWorkout(
  workout: CompletedWorkout,
  earlier: CompletedWorkout[],
  windows: DeloadWindow[] = getDeloadWindows(),
): CompletedWorkout | null {
  return withoutDeloadWorkouts(earlier.filter((candidate) => candidate.name === workout.name), windows)[0] ?? null
}

/** The last time this exercise was done, in any workout. */
export function lastTimeFor(
  exerciseName: string,
  earlier: CompletedWorkout[],
  windows: DeloadWindow[] = getDeloadWindows(),
): Exercise | null {
  const key = normalizeExerciseName(exerciseName)
  const find = (workout: CompletedWorkout) =>
    (workout.exercises ?? []).find(
      (exercise) => normalizeExerciseName(exercise.name) === key && (exercise.sets ?? []).some((set) => set.completed),
    )
  const latest = withoutDeloadWorkouts(earlier.filter((workout) => find(workout) !== undefined), windows)[0]
  return latest ? (find(latest) ?? null) : null
}
