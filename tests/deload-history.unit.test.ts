import test from "node:test"
import assert from "node:assert/strict"
import {
  DELOAD_ENDED_KEY,
  DELOAD_HISTORY_KEY,
  getDeloadWindows,
  isDeloadWorkout,
  recordDeloadWindows,
  withoutDeloadWorkouts,
} from "../lib/deload-history"
import { getLatestPerformance, getMostRecentCompletedSetPerformance } from "../lib/workout-storage"

const store: Record<string, string> = {}
const mockStorage = {
  getItem: (key: string) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
  setItem: (key: string, value: string) => {
    store[key] = value
  },
  removeItem: (key: string) => {
    delete store[key]
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k]
  },
}
;(globalThis as any).window = globalThis
;(globalThis as any).localStorage = mockStorage

function workout(id: string, startedAt: string, weight: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: "Upper 1",
    date: startedAt,
    startedAt,
    endedAt: startedAt,
    exercises: [
      {
        id: "bench",
        name: "Bench Press",
        targetSets: 2,
        targetReps: "8-10",
        restTime: 120,
        completed: true,
        sets: [
          { reps: 8, weight, completed: true },
          { reps: 8, weight, completed: true },
        ],
      },
    ],
    stats: { totalSets: 2, completedSets: 2, totalVolume: weight * 16, totalReps: 16 },
    ...extra,
  }
}

// Newest first, as stored.
const full = workout("full", "2026-12-01T15:00:00.000Z", 200)
const deload1 = workout("deload-1", "2026-12-08T15:00:00.000Z", 145)
const deload2 = workout("deload-2", "2026-12-10T15:00:00.000Z", 145)

test("a session inside a recorded deload window is a deload session", () => {
  mockStorage.clear()
  recordDeloadWindows([{ startedAt: "2026-12-07T12:00:00.000Z", endsAt: "2026-12-14T12:00:00.000Z" }])
  assert.equal(isDeloadWorkout(deload1), true)
  assert.equal(isDeloadWorkout(full), false)
})

test("a deload that only left its end date still covers the seven days before it", () => {
  mockStorage.clear()
  store[DELOAD_ENDED_KEY] = "2026-12-14T12:00:00.000Z"
  assert.equal(getDeloadWindows().length, 1)
  assert.equal(isDeloadWorkout(deload2), true)
  assert.equal(isDeloadWorkout(full), false)
})

test("a workout flagged deload is skipped even with no window", () => {
  mockStorage.clear()
  assert.equal(isDeloadWorkout({ ...full, deload: true }), true)
})

test("a cancelled deload ends where it was cancelled", () => {
  mockStorage.clear()
  recordDeloadWindows([{ startedAt: "2026-12-07T12:00:00.000Z", endsAt: "2026-12-14T12:00:00.000Z" }])
  recordDeloadWindows([{ startedAt: "2026-12-07T12:00:00.000Z", endsAt: "2026-12-09T12:00:00.000Z" }])
  assert.equal(JSON.parse(store[DELOAD_HISTORY_KEY]).length, 1)
  assert.equal(isDeloadWorkout(deload1), true)
  assert.equal(isDeloadWorkout(deload2), false)
})

test("an exercise only ever done in a deload still has a last time", () => {
  mockStorage.clear()
  store[DELOAD_ENDED_KEY] = "2026-12-14T12:00:00.000Z"
  assert.deepEqual(withoutDeloadWorkouts([deload2, deload1]).map((w) => w.id), ["deload-2", "deload-1"])
})

test("after a deload, last time is the prior full-weight session", () => {
  mockStorage.clear()
  store[DELOAD_ENDED_KEY] = "2026-12-14T12:00:00.000Z"
  store.workout_history = JSON.stringify([deload2, deload1, full])
  assert.deepEqual(getMostRecentCompletedSetPerformance("Bench Press", 0), { weight: 200, reps: 8 })
  assert.equal(getLatestPerformance("Bench Press")?.sets[0].weight, 200)
})
