import test from "node:test"
import assert from "node:assert/strict"
import { completedSetsInWorkout, mergeCloudWorkouts } from "../lib/set-counts"

const workout = (id: string, sets: number, extra = {}) => ({
  id,
  exercises: [{ sets: Array.from({ length: sets }, () => ({ completed: true })) }, { sets: [{ completed: false }] }],
  ...extra,
})

test("only completed sets count", () => {
  assert.equal(completedSetsInWorkout(workout("a", 3)), 3)
  assert.equal(completedSetsInWorkout({ exercises: null }), 0)
})

test("the cloud never replaces a workout with fewer sets", () => {
  const merged = mergeCloudWorkouts([workout("full", 21, { from: "phone" })], [workout("full", 1, { from: "cloud" })])
  assert.equal(merged.length, 1)
  assert.equal(completedSetsInWorkout(merged[0]), 21)
  assert.equal((merged[0] as any).from, "phone")
})

test("otherwise the cloud wins, and what only the phone knew is kept", () => {
  const merged = mergeCloudWorkouts(
    [workout("same", 3, { name: "Old", startedAt: "9:00" }), workout("short", 1), workout("mine", 2)],
    [workout("same", 3, { name: "Renamed" }), workout("short", 4), workout("theirs", 5)],
  )
  const byId = new Map(merged.map((entry: any) => [entry.id, entry]))
  assert.equal(byId.get("same").name, "Renamed")
  assert.equal(byId.get("same").startedAt, "9:00")
  assert.equal(completedSetsInWorkout(byId.get("short")), 4)
  assert.deepEqual([...byId.keys()].sort(), ["mine", "same", "short", "theirs"])
})
