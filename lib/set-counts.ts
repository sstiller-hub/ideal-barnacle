// The one rule every sync follows: a workout is never replaced by a version of
// itself with fewer completed sets. In May 2026 three full workouts were
// overwritten online by leftover drafts holding only their last set.

import type { SupabaseClient } from "@supabase/supabase-js"

type AnySet = { completed?: boolean | null }
type AnyWorkout = { id?: string; exercises?: { sets?: AnySet[] | null }[] | null }

export const completedSetsIn = (sets: AnySet[] | null | undefined): number =>
  (sets ?? []).filter((set) => set?.completed).length

export const completedSetsInWorkout = (workout: AnyWorkout): number =>
  (workout.exercises ?? []).reduce((sum, exercise) => sum + completedSetsIn(exercise?.sets), 0)

/** Workouts from the cloud laid over the phone's: cloud wins, unless the phone's copy has more sets. */
export function mergeCloudWorkouts<Local extends AnyWorkout, Cloud extends AnyWorkout>(
  local: Local[],
  cloud: Cloud[],
): (Local | Cloud)[] {
  const byId = new Map<string, Local | Cloud>()
  for (const workout of local) if (workout.id) byId.set(workout.id, workout)
  for (const workout of cloud) {
    if (!workout.id) continue
    const mine = byId.get(workout.id)
    if (mine && completedSetsInWorkout(mine) > completedSetsInWorkout(workout)) continue
    // Over, not instead of: the phone knows things the cloud copy leaves out,
    // such as when the workout started and ended.
    byId.set(workout.id, { ...mine, ...workout })
  }
  return [...byId.values()]
}

/** How many completed sets the cloud holds for a workout. Throws if it can't tell. */
export async function countCloudSets(client: SupabaseClient, workoutId: string): Promise<number> {
  const { data, error } = await client
    .from("workout_exercises")
    .select("id, workout_sets(completed)")
    .eq("workout_id", workoutId)
  if (error) throw new Error(`Couldn't check the saved copy: ${error.message}`)
  return (data ?? []).reduce((sum, exercise) => sum + completedSetsIn(exercise.workout_sets as AnySet[]), 0)
}
