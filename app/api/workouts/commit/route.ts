import { NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { validateWorkoutCommitPayload } from "@/lib/workout-commit-validation"
import { checkRateLimit } from "@/lib/rate-limit"
import { computeWorkoutVolume, type CompletedSetRecord } from "@/lib/workout-analytics"
import { runWorkoutAnalytics } from "@/lib/workout-analytics-server"
import { resolveCoachNotesForWorkout } from "@/lib/coach-notes-server"
import { completedSetsIn, countCloudSets } from "@/lib/set-counts"
import { isNewlyFinished, refreshWidgets } from "@/lib/widget-refresh"

type WorkoutExerciseInsert = {
  workout_id: string
  exercise_id: string
  name: string
  sort_index: number
  updated_at: string
  rating: "thumbs_up" | "thumbs_down" | null
  rating_at: string | null
  equipment?: string | null
}

export async function POST(request: Request) {
  try {
    const supabase = getSupabaseAdmin()
    const authHeader = request.headers.get("authorization") || ""
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null
    if (!token) {
      return NextResponse.json({ error: "Missing auth token" }, { status: 401 })
    }

    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    const userId = authData.user.id

    const rateLimit = checkRateLimit(`commit:${userId}`, 30, 60_000)
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
      )
    }

    let payload: ReturnType<typeof validateWorkoutCommitPayload>
    try {
      payload = validateWorkoutCommitPayload(await request.json())
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid payload"
      return NextResponse.json({ error: message }, { status: 400 })
    }

    const { workout, sets, exercises } = payload
    const performedAt = workout.completed_at ?? workout.started_at
    const now = new Date().toISOString()

    // Compute and persist the workout volume here, in the same request that
    // writes the sets. The /complete analytics endpoint also computes this, but
    // it runs as a separate fire-and-forget call that can silently fail or never
    // run — leaving total_volume_lb at its default of 0. Writing it atomically
    // with the commit guarantees the headline stat is always correct.
    const totalVolume = computeWorkoutVolume(
      sets.map<CompletedSetRecord>((set) => ({
        reps: set.reps,
        weight: set.weight,
        completed: set.completed,
        setIndex: set.set_index,
        exerciseId: set.exercise_id,
        exerciseName: set.exercise_name,
        workoutId: workout.workout_id,
      }))
    )

    const ratingByExerciseId = new Map<string, "thumbs_up" | "thumbs_down" | null>()
    const equipmentByExerciseId = new Map<string, string>()
    ;(exercises ?? []).forEach((exercise) => {
      ratingByExerciseId.set(exercise.exercise_id, exercise.rating ?? null)
      if (exercise.equipment) equipmentByExerciseId.set(exercise.exercise_id, exercise.equipment)
    })

    // Drafts started before gyms existed carry no gym; a Cape exercise name
    // still marks the session as BodyStrong.
    const gym =
      workout.gym ?? (sets.some((set) => set.exercise_name.trim().endsWith(" [Cape]")) ? "bodystrong" : "sowa")

    const workoutRow = {
      id: workout.workout_id,
      user_id: userId,
      name: workout.routine_name ?? "Workout",
      gym,
      performed_at: performedAt,
      started_at: workout.started_at,
      completed_at: workout.completed_at ?? null,
      status: workout.completed_at ? "completed" : "draft",
      total_volume_lb: totalVolume,
      updated_at: now,
    }

    // Saving replaces every set the workout has, so a partial copy must never
    // get this far. Drafts are exempt: sets come and go while one is running.
    const { data: saved, error: savedError } = await supabase
      .from("workouts")
      .select("completed_at")
      .eq("id", workout.workout_id)
      .maybeSingle()
    if (savedError) {
      return NextResponse.json({ error: savedError.message }, { status: 500 })
    }
    if (saved?.completed_at) {
      const savedSets = await countCloudSets(supabase, workout.workout_id)
      const sentSets = completedSetsIn(sets)
      if (sentSets < savedSets) {
        return NextResponse.json(
          { error: `The saved workout has more sets (${savedSets}, not ${sentSets}), so it was kept.`, code: "fewer_sets" },
          { status: 409 }
        )
      }
    }

    const { error: workoutError } = await supabase
      .from("workouts")
      .upsert(workoutRow, { onConflict: "id" })

    if (workoutError) {
      return NextResponse.json({ error: workoutError.message }, { status: 500 })
    }

    const { data: existingExercises } = await supabase
      .from("workout_exercises")
      .select("id")
      .eq("workout_id", workout.workout_id)

    const existingExerciseIds = (existingExercises || [])
      .map((row) => row.id)
      .filter(Boolean)

    if (existingExerciseIds.length > 0) {
      await supabase.from("workout_sets").delete().in("workout_exercise_id", existingExerciseIds)
    }

    await supabase.from("workout_exercises").delete().eq("workout_id", workout.workout_id)

    const exerciseMap = new Map<string, string>()
    const exerciseRows: WorkoutExerciseInsert[] = []
    sets.forEach((set) => {
      if (exerciseMap.has(set.exercise_id)) return
      exerciseMap.set(set.exercise_id, set.exercise_name)
    })

    Array.from(exerciseMap.entries()).forEach(([exerciseId, name], index) => {
      const rating = ratingByExerciseId.get(exerciseId) ?? null
      exerciseRows.push({
        workout_id: workout.workout_id,
        exercise_id: exerciseId,
        name,
        sort_index: index,
        updated_at: now,
        rating,
        rating_at: rating ? now : null,
        // Only sent when set, so payloads without equipment never touch the
        // column (and work before migration 019 is applied).
        ...(equipmentByExerciseId.has(exerciseId) ? { equipment: equipmentByExerciseId.get(exerciseId) } : {}),
      })
    })

    let insertedExercises: Array<{ id: string; exercise_id: string }> = []
    if (exerciseRows.length > 0) {
      let { data, error } = await supabase
        .from("workout_exercises")
        .insert(exerciseRows)
        .select("id, exercise_id")
      // Equipment is a nice-to-have; never let a missing column (migration 019
      // not yet applied) fail the workout itself.
      if (error && equipmentByExerciseId.size > 0 && /equipment/i.test(error.message)) {
        console.warn("[commit] retrying without equipment:", error.message)
        ;({ data, error } = await supabase
          .from("workout_exercises")
          .insert(exerciseRows.map(({ equipment: _equipment, ...row }) => row))
          .select("id, exercise_id"))
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
      insertedExercises = (data || []) as Array<{ id: string; exercise_id: string }>
    }

    const exerciseIdLookup = new Map<string, string>()
    insertedExercises.forEach((row) => {
      exerciseIdLookup.set(row.exercise_id, row.id)
    })

    const setRows = sets.map((set) => ({
      id: set.set_id,
      workout_exercise_id: exerciseIdLookup.get(set.exercise_id),
      workout_id: workout.workout_id,
      user_id: userId,
      exercise_id: set.exercise_id,
      exercise_name: set.exercise_name,
      set_index: set.set_index,
      reps: set.reps,
      weight: set.weight,
      completed: set.completed,
      updated_at: now,
    }))

    const invalidExercise = setRows.find((row) => !row.workout_exercise_id)
    if (invalidExercise) {
      return NextResponse.json({ error: "Missing exercise mapping" }, { status: 400 })
    }

    if (setRows.length > 0) {
      const { error: setsError } = await supabase.from("workout_sets").insert(setRows)
      if (setsError) {
        return NextResponse.json({ error: setsError.message }, { status: 500 })
      }
    }

    // Run analytics (PRs, stall alerts, volume refinement) in this same request
    // for completed workouts. This is the reliable place to do it: the commit
    // request always runs to completion server-side, whereas the separate
    // client-initiated /complete call is routinely never dispatched on mobile
    // (the app is backgrounded right after finishing), which is why no workout
    // ever had PRs. Best-effort: analytics failures must not fail the commit.
    let coachNotesCleared = 0
    if (workout.completed_at) {
      try {
        await runWorkoutAnalytics(supabase, { userId, workoutId: workout.workout_id })
      } catch (error) {
        console.error("Workout analytics failed during commit:", error)
      }

      // Coach notes resolve off the same status flip, in the same request that
      // wrote the sets they are evaluated against. Best-effort like the
      // analytics above: an unresolved note is a stale nudge, never a reason to
      // fail a workout the athlete already finished.
      try {
        const cleared = await resolveCoachNotesForWorkout(supabase, workout.workout_id)
        coachNotesCleared = cleared.length
      } catch (error) {
        console.error("Coach note resolution failed during commit:", error)
      }
    }

    // Last, once everything the widgets read has been written.
    if (isNewlyFinished(workout.completed_at, saved?.completed_at)) await refreshWidgets()

    return NextResponse.json({
      workout_id: workout.workout_id,
      status: workout.completed_at ? "completed" : "draft",
      set_count: setRows.length,
      coach_notes_cleared: coachNotesCleared,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Commit failed"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
