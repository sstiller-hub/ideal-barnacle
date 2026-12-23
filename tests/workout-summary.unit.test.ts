import test from "node:test"
import assert from "node:assert/strict"
import { beatenExercises } from "../lib/home-calendar"
import { lastSameWorkout, lastTimeFor, workoutsBefore } from "../lib/last-time"
import type { CompletedWorkout } from "../lib/workout-storage"
import { summariseWorkout } from "../lib/workout-summary"

type Sets = [weight: number, reps: number][]

const workout = (id: string, day: number, exercises: Record<string, Sets>, extra: Partial<CompletedWorkout> = {}): CompletedWorkout => ({
  id,
  name: "Upper 1",
  date: `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  exercises: Object.entries(exercises).map(([name, sets], index) => ({
    id: `e${index}`,
    name,
    targetSets: sets.length,
    targetReps: "8",
    restTime: 90,
    completed: true,
    sets: sets.map(([weight, reps]) => ({ weight, reps, completed: true })),
  })),
  stats: { totalSets: 0, completedSets: 0, totalVolume: 0, totalReps: 0 },
  ...extra,
})
const summarise = (target: CompletedWorkout, ...others: CompletedWorkout[]) => summariseWorkout(target, [target, ...others], [])

test("totals are measured against the same workout last time", () => {
  const summary = summarise(
    workout("now", 20, { Row: [[100, 10], [100, 8]], Curl: [[30, 10]] }),
    workout("last", 13, { Row: [[95, 10], [95, 8]], Curl: [[30, 10]] }),
    workout("other", 18, { Row: [[200, 10]] }, { name: "Upper 2" }),
  )
  assert.equal(summary.volume, 2100)
  assert.equal(summary.lastVolume, 2010)
  assert.equal(summary.setCount, 3)
  // The exercise's own last time was in the other workout.
  assert.equal(summary.exercises[0].delta, 1800 - 2000)
  assert.equal(summary.exercises[1].delta, 0)
  assert.equal(summary.exercises[1].beat, false)
  assert.deepEqual([summary.beaten, summary.outOf], [0, 2])
})

test("an older workout is never compared with a later one", () => {
  const old = workout("old", 6, { Row: [[90, 10]] })
  const summary = summarise(old, workout("later", 13, { Row: [[95, 10]] }))
  assert.equal(summary.lastVolume, null)
  assert.equal(summary.exercises[0].delta, null)
})

test("a deload week is not last time, and is not judged itself", () => {
  const full = workout("full", 6, { Row: [[100, 10]] })
  const deload = workout("deload", 13, { Row: [[70, 10]] }, { deload: true })
  const after = workout("after", 20, { Row: [[95, 10]] })
  const history = [after, deload, full]

  const summary = summariseWorkout(after, history, [])
  assert.equal(summary.lastVolume, 1000)
  assert.equal(summary.exercises[0].delta, -50)
  // Home counts the same way.
  assert.deepEqual(beatenExercises(after, history), [false])

  const light = summariseWorkout(deload, history, [])
  assert.equal(light.isDeload, true)
  assert.equal(light.lastVolume, null)
  assert.equal(light.exercises[0].delta, null)

  const earlier = workoutsBefore(after, history)
  assert.deepEqual(earlier.map((entry) => entry.id), ["deload", "full"])
  assert.equal(lastSameWorkout(after, earlier, [])?.id, "full")
  // Only ever done in a deload: better than nothing.
  assert.equal(lastTimeFor("Row", [deload], [])?.sets[0].weight, 70)
})

test("each set is held against the same set last time", () => {
  const [row] = summarise(
    workout("now", 20, { Row: [[100, 8], [95, 9], [90, 8]] }),
    workout("last", 13, { Row: [[100, 8], [95, 8]] }),
  ).exercises
  assert.deepEqual(row.sets.map((set) => set.comparison), ["Matched", "Personal best", "Recovery set"])
  assert.deepEqual(row.sets.map((set) => set.beat), [false, true, false])
  assert.deepEqual(row.sets[2].last, { weight: 95, reps: 8 })
  assert.equal(row.sets[1].size, 1)
  assert.deepEqual([row.best?.weight, row.best?.reps], [95, 9])
})

test("warm-ups can't be beaten, and sets with impossible numbers are left out", () => {
  const now = workout("now", 20, { "Leg day warmup": [[20, 10]], Row: [[100, 10], [100, 90]], Curl: [] })
  now.exercises[1].sets[1].validationFlags = ["reps_hard_invalid"]
  const last = workout("last", 13, { "Leg day warmup": [[10, 10]], Row: [[90, 10]], Curl: [[30, 10]] })
  const summary = summarise(now, last)
  assert.equal(summary.outOf, 2)
  assert.equal(summary.beaten, 1)
  assert.equal(summary.leftOut, 1)
  assert.equal(summary.setCount, 2)
  assert.equal(summary.volume, 200 + 1000)
  assert.equal(summary.exercises[1].sets[1].counted, false)
  assert.equal(summary.exercises[1].sets[1].comparison, null)
  // Skipped, which is not the same as doing worse.
  assert.equal(summary.exercises[2].delta, null)
})

test("bodyweight sets are sized by reps", () => {
  const [pullUp] = summarise(workout("now", 20, { "Pull Up": [[0, 10], [0, 5]] })).exercises
  assert.deepEqual(pullUp.sets.map((set) => set.size), [1, 0.5])
})
