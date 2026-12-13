import { test } from "node:test"
import assert from "node:assert/strict"
import {
  inferWeightStep,
  parseWeightStepFromNotes,
  resolveWeightStep,
  roundToStep,
  stepAbove,
  stepBelow,
} from "../lib/weight-step"
import { dropWeightPlan } from "../lib/volume-target"
import { usesWeightStack } from "../lib/equipment"

test("inferWeightStep reads the step every logged weight fits", () => {
  assert.equal(inferWeightStep([70, 80, 90, 80]), 10)
  assert.equal(inferWeightStep([75, 80, 90]), 5)
  assert.equal(inferWeightStep([45, 60, 75]), 15)
  assert.equal(inferWeightStep([42.5, 45, 50]), 2.5)
  assert.equal(inferWeightStep([80, 90]), null) // too few distinct weights to tell
  assert.equal(inferWeightStep([null, 0, 80, 90, 100]), 10)
})

test("parseWeightStepFromNotes reads Claude's photo notes", () => {
  assert.equal(parseWeightStepFromNotes("Weight stack in 10 lb increments"), 10)
  assert.equal(parseWeightStepFromNotes("Stack moves in 15-lb increments, independent arms"), 15)
  assert.equal(parseWeightStepFromNotes("Converging arms, independent sides"), null)
  assert.equal(parseWeightStepFromNotes(null), null)
})

test("resolveWeightStep: user choice, then photo, then history, then 5", () => {
  assert.deepEqual(resolveWeightStep({ stored: 2.5, equipmentNotes: "10 lb increments" }), { step: 2.5, source: "set" })
  assert.deepEqual(resolveWeightStep({ equipmentNotes: "10 lb increments", historyWeights: [75, 80, 85] }), {
    step: 10,
    source: "photo",
  })
  assert.deepEqual(resolveWeightStep({ historyWeights: [70, 80, 90] }), { step: 10, source: "history" })
  assert.deepEqual(resolveWeightStep({}), { step: 5, source: "default" })
})

test("step rounding lands on weights the machine can be set to", () => {
  assert.equal(roundToStep(72.5, 10), 70)
  assert.equal(roundToStep(76, 10), 80)
  assert.equal(stepBelow(105, 10), 100)
  assert.equal(stepBelow(100, 10), 90)
  assert.equal(stepAbove(100, 10), 110)
  assert.equal(stepAbove(95, 10), 100)
})

test("GO LIGHTER on a 10 lb stack drops 10, never to 95", () => {
  const last = { weight: 100, reps: 10 }
  assert.deepEqual(dropWeightPlan(null, last, 20, 10), { weight: 90, reps: 12 })
  assert.deepEqual(dropWeightPlan(90, last, 20, 10), { weight: 80, reps: 13 })
})

test("usesWeightStack: stack machines get no plate math", () => {
  assert.equal(usesWeightStack({ equipment_type: "selectorized machine", notes: null }), true)
  assert.equal(usesWeightStack({ equipment_type: "cable", notes: null }), true)
  assert.equal(usesWeightStack({ equipment_type: "plate-loaded machine", notes: null }), false)
  assert.equal(usesWeightStack({ equipment_type: "other", notes: "Weight stack in 10 lb increments" }), true)
  assert.equal(usesWeightStack(null), false)
})
