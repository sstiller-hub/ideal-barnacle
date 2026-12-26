import { getCachedEquipment } from "@/lib/equipment"
import { getExerciseHistory, normalizeExerciseName } from "@/lib/workout-storage"
import { getStoredWeightStep, resolveWeightStep, type WeightStep } from "@/lib/weight-step"

/** Every weight logged for an exercise, from local history. */
export function loggedWeightsForExercise(exerciseName: string): number[] {
  const key = normalizeExerciseName(exerciseName)
  return getExerciseHistory(exerciseName).flatMap((workout) =>
    workout.exercises
      .filter((exercise) => normalizeExerciseName(exercise.name) === key)
      .flatMap((exercise) => exercise.sets ?? [])
      .map((set) => set.weight)
      .filter((weight): weight is number => typeof weight === "number" && weight > 0),
  )
}

/**
 * One session can't tell a 10 lb stack from someone working up in tens, and
 * believing it would skip the 5s on a machine still being calibrated.
 */
const MIN_SESSIONS_TO_INFER = 2

/**
 * The weight step for an exercise on this device: choice, photo, history,
 * default. `extraNotes` (e.g. a Cape machine's variant notes) count as photo
 * notes when the photo says nothing about increments.
 */
export function getWeightStepForExercise(exerciseName: string, extraNotes?: string | null): WeightStep {
  const notes = [getCachedEquipment(exerciseName)?.notes, extraNotes].filter(Boolean).join(". ")
  return resolveWeightStep({
    stored: getStoredWeightStep(exerciseName),
    equipmentNotes: notes || null,
    historyWeights:
      getExerciseHistory(exerciseName).length >= MIN_SESSIONS_TO_INFER ? loggedWeightsForExercise(exerciseName) : [],
  })
}
