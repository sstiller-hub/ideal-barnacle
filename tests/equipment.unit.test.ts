import test from "node:test"
import assert from "node:assert/strict"

import {
  describeEquipment,
  equipmentKey,
  localDateKey,
  resolveActiveEquipment,
  type EquipmentRecord,
} from "../lib/equipment"
import { draftExerciseMeta } from "../lib/workout-draft-storage"
import { validateWorkoutCommitPayload } from "../lib/workout-commit-validation"

function record(partial: Partial<EquipmentRecord>): EquipmentRecord {
  return {
    id: partial.id ?? Math.random().toString(36).slice(2),
    exercise_name: "seated row",
    equipment_name: "Iso-Lateral Row",
    brand: "Hammer Strength",
    equipment_type: "plate_loaded",
    notes: null,
    scope: "standing",
    valid_on: null,
    created_at: "2026-11-20T22:00:00.000Z",
    ...partial,
  }
}

test("equipmentKey matches the user_exercise_settings key", () => {
  assert.equal(equipmentKey("  Seated Row [Cape] "), "seated row [cape]")
})

test("localDateKey uses the local calendar date", () => {
  assert.equal(localDateKey(new Date(2026, 0, 5, 23, 59)), "2026-01-05")
})

test("today-only for today wins, otherwise the newest standing row", () => {
  const oldStanding = record({ id: "old", created_at: "2026-11-01T00:00:00.000Z" })
  const newStanding = record({ id: "new", equipment_name: "Cybex Row", created_at: "2026-11-10T00:00:00.000Z" })
  const todayOnly = record({ id: "today", scope: "today", valid_on: "2026-11-26", created_at: "2026-11-05T00:00:00.000Z" })
  const yesterday = record({ id: "yday", scope: "today", valid_on: "2026-11-25", created_at: "2026-11-25T00:00:00.000Z" })
  const all = [oldStanding, newStanding, todayOnly, yesterday]

  assert.equal(resolveActiveEquipment(all, "Seated Row", "2026-11-26")?.id, "today")
  assert.equal(resolveActiveEquipment(all, "Seated Row", "2026-11-27")?.id, "new")
  assert.equal(resolveActiveEquipment([yesterday], "Seated Row", "2026-11-26"), null)
})

test("Cape exercises keep their own equipment", () => {
  const cape = record({ id: "cape", exercise_name: "seated row [cape]" })
  assert.equal(resolveActiveEquipment([cape], "Seated Row", "2026-11-26"), null)
  assert.equal(resolveActiveEquipment([cape], "Seated Row [Cape]", "2026-11-26")?.id, "cape")
})

test("describeEquipment adds the brand only when the name lacks it", () => {
  assert.equal(describeEquipment({ equipment_name: "Iso-Lateral Row", brand: "Hammer Strength" }), "Hammer Strength Iso-Lateral Row")
  assert.equal(describeEquipment({ equipment_name: "Hammer Strength Row", brand: "hammer strength" }), "Hammer Strength Row")
  assert.equal(describeEquipment({ equipment_name: " Smith machine ", brand: null }), "Smith machine")
})

test("draftExerciseMeta merges ratings and equipment by exercise id", () => {
  assert.equal(draftExerciseMeta({}), undefined)
  assert.deepEqual(draftExerciseMeta({ exercise_ratings: {} }), [])
  const meta = draftExerciseMeta({
    exercise_ratings: { a: "thumbs_up", b: null },
    exercise_equipment: { b: "Cybex Seated Row", c: "Smith machine" },
  })
  assert.deepEqual(meta, [
    { exercise_id: "a", rating: "thumbs_up" },
    { exercise_id: "b", rating: null, equipment: "Cybex Seated Row" },
    { exercise_id: "c", rating: null, equipment: "Smith machine" },
  ])
})

test("commit payload accepts equipment and stays valid without it", () => {
  const base = {
    workout: {
      workout_id: "11111111-1111-4111-8111-111111111111",
      started_at: "2026-11-26T22:00:00.000Z",
      completed_at: "2026-11-26T23:00:00.000Z",
      routine_id: null,
      routine_name: "Pull",
      updated_at_client: 1,
      schema_version: 1,
    },
    sets: [
      {
        set_id: "22222222-2222-4222-8222-222222222222",
        workout_id: "11111111-1111-4111-8111-111111111111",
        exercise_id: "b",
        exercise_name: "Seated Row",
        set_index: 0,
        reps: 10,
        weight: 140,
        completed: true,
      },
    ],
  }
  const withEquipment = validateWorkoutCommitPayload({
    ...base,
    exercises: [{ exercise_id: "b", rating: null, equipment: "Cybex Seated Row" }],
  })
  assert.equal(withEquipment.exercises?.[0]?.equipment, "Cybex Seated Row")
  const without = validateWorkoutCommitPayload({ ...base, exercises: [{ exercise_id: "b", rating: null }] })
  assert.equal(without.exercises?.[0]?.equipment, undefined)
})
