import test from "node:test"
import assert from "node:assert/strict"
import { dropWeightPlan, lighterSetTarget, repsToBeatVolume } from "../lib/volume-target"

test("reps to beat volume is strictly above, never a tie", () => {
  assert.equal(repsToBeatVolume(800, 90), 9) // 810 > 800
  assert.equal(repsToBeatVolume(800, 80), 11) // 80 × 10 = 800 only ties
  assert.equal(repsToBeatVolume(810, 115), 8) // 920
  assert.equal(repsToBeatVolume(740, 92.5), 9) // 92.5 × 8 = 740 exactly
  assert.equal(repsToBeatVolume(800, 0), null)
})

test("lighter target only appears for a lighter weight", () => {
  const last = { weight: 100, reps: 8 }
  assert.equal(lighterSetTarget(100, last, 800, 20), null)
  assert.equal(lighterSetTarget(105, last, 800, 20), null)
  assert.equal(lighterSetTarget(null, last, 800, 20), null)
  assert.deepEqual(lighterSetTarget(90, last, 800, 20), { weight: 90, repsToBeatLast: 9, repsForPr: null })
})

test("lighter target adds the all-time PR reps when they differ", () => {
  const last = { weight: 100, reps: 8 }
  assert.deepEqual(lighterSetTarget(90, last, 1000, 20), { weight: 90, repsToBeatLast: 9, repsForPr: 12 })
  // PR target past the cap is dropped, last-time target kept.
  assert.deepEqual(lighterSetTarget(90, last, 2000, 20), { weight: 90, repsToBeatLast: 9, repsForPr: null })
  // Last-time target past the cap: nothing useful to offer.
  assert.equal(lighterSetTarget(30, last, 800, 20), null)
})

test("go lighter steps down 5 lb from the entered or last weight", () => {
  const last = { weight: 100, reps: 8 }
  assert.deepEqual(dropWeightPlan(null, last, 20), { weight: 95, reps: 9 })
  assert.deepEqual(dropWeightPlan(95, last, 20), { weight: 90, reps: 9 })
  assert.deepEqual(dropWeightPlan(85, last, 20), { weight: 80, reps: 11 })
  assert.equal(dropWeightPlan(45, last, 20), null) // 40 lb needs 21 reps
  assert.equal(dropWeightPlan(5, last, 20), null)
})
