import test from "node:test"
import assert from "node:assert/strict"
import {
  addSaturdayCableCrunch,
  applyOct27Swaps,
  applyUpper1ShoulderFly,
  applyGrowthV2TemplateOps,
  dropRetiredCoreExercises,
  isRetiredCoreExercise,
} from "../lib/growth-v2-template-migration"
import type { WorkoutRoutine } from "../lib/routine-storage"

const nowIso = "2026-08-01T00:00:00.000Z"

/** A Legs 2 / Upper 2 snapshot as it looked before this template change. */
function storedRoutines(): WorkoutRoutine[] {
  return [
    {
      id: "growth-v2-legs-2",
      name: "Legs 2 – Glutes + Hamstrings",
      description: "Posterior chain day (glutes + hamstrings).",
      estimatedTime: "57 min",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "legs2-seated-ham", name: "Seated Hamstring Curl", type: "strength", targetSets: 3, targetReps: "8-10" },
        { id: "legs2-hip-thrust", name: "Hip Thrust", type: "strength", targetSets: 4, targetReps: "6-10" },
        { id: "legs2-belt-rdl", name: "Belt Squat RDL", type: "strength", targetSets: 3, targetReps: "8-10" },
        { id: "legs2-single-rdl", name: "Single-Leg RDL (supported)", type: "strength", targetSets: 2, targetReps: "8-10" },
        { id: "legs2-glute-ext", name: "Glute-Biased Extension", type: "strength", targetSets: 3, targetReps: "12-15" },
        { id: "legs2-calf", name: "Machine Calf Raise", type: "strength", targetSets: 4, targetReps: "10-12" },
      ],
    },
    {
      id: "growth-v2-upper-2",
      name: "Upper 2 – Back Thickness + Chest",
      description: "Row-driven upper day + upper chest, arms, core.",
      estimatedTime: "45 min",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "upper2-overhand-row", name: "Overhand Row", type: "strength", targetSets: 4, targetReps: "6-9" },
        { id: "upper2-incline-db", name: "Incline Dumbbell Bench", type: "strength", targetSets: 4, targetReps: "6-9" },
        { id: "upper2-preacher-hammer", name: "Preacher-Supported DB Hammer Curl", type: "strength", targetSets: 3, targetReps: "8-12" },
        { id: "upper2-side-crunch", name: "Side Crunch (Roman Chair)", type: "other", targetSets: 3, targetReps: "12-15" },
        { id: "upper2-decline-knee", name: "Decline Bench Knee Raise", type: "other", targetSets: 3, targetReps: "12-15" },
      ],
    },
    {
      id: "growth-v2-upper-1",
      name: "Upper 1 – Chest + Lats",
      description: "Chest and lats day.",
      estimatedTime: "50 min",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "upper1-chest-press", name: "Machine Chest Press", type: "strength", targetSets: 3, targetReps: "8-10" },
        // Snapshotted when the delts machine still ran four sets.
        { id: "upper1-delts", name: "Technogym Delts Machine", type: "strength", targetSets: 4, targetReps: "12-20" },
        { id: "upper1-cable-crunch", name: "Cable Crunch", type: "other", targetSets: 3, targetReps: "12" },
      ],
    },
    {
      id: "growth-v2-shoulders-arms",
      name: "Shoulders & Arms – Joint-Smart",
      description: "Shoulders and arms day.",
      estimatedTime: "45 min",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "sa-delts", name: "Technogym Delts Machine", type: "strength", targetSets: 4, targetReps: "12-20" },
        { id: "sa-tri-machine", name: "Technogym Triceps Extension Machine", type: "strength", targetSets: 3, targetReps: "10-12" },
      ],
    },
    {
      id: "my-custom-day",
      name: "Custom Day",
      description: "User created.",
      estimatedTime: "30 min",
      category: "Custom",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [{ id: "custom-1", name: "Single-Leg RDL (supported)", type: "strength", targetSets: 2, targetReps: "8-10" }],
    },
  ]
}

const ids = (routines: WorkoutRoutine[], routineId: string) =>
  routines.find((routine) => routine.id === routineId)!.exercises.map((exercise) => exercise.id)

const names = (routines: WorkoutRoutine[], routineId: string) =>
  routines.find((routine) => routine.id === routineId)!.exercises.map((exercise) => exercise.name)

test("Legs 2 swaps Single-Leg RDL for Seated Hip Abduction in the same slot", () => {
  const { routines, changed } = applyGrowthV2TemplateOps(storedRoutines())
  assert.equal(changed, true)

  assert.deepEqual(ids(routines, "growth-v2-legs-2"), [
    "legs2-seated-ham",
    "legs2-hip-thrust",
    "legs2-belt-rdl",
    "legs2-seated-hip-abduction",
    "legs2-glute-ext",
    "legs2-calf",
  ])

  const added = routines
    .find((routine) => routine.id === "growth-v2-legs-2")!
    .exercises.find((exercise) => exercise.id === "legs2-seated-hip-abduction")!
  assert.equal(added.name, "Seated Hip Abduction")
  assert.equal(added.targetSets, 3)
  assert.equal(added.targetReps, "12-15")
  assert.match(added.notes ?? "", /double progression/i)
})

test("Upper 2 gains Neutral-Grip Row and Bayesian Cable Curl and drops the knee raise", () => {
  const { routines } = applyGrowthV2TemplateOps(storedRoutines())

  assert.deepEqual(ids(routines, "growth-v2-upper-2"), [
    "upper2-overhand-row",
    "upper2-neutral-grip-row",
    "upper2-incline-db",
    "upper2-preacher-hammer",
    "sa-bayesian",
    "upper2-side-crunch",
  ])

  const upper2 = routines.find((routine) => routine.id === "growth-v2-upper-2")!
  const row = upper2.exercises.find((exercise) => exercise.id === "upper2-neutral-grip-row")!
  assert.equal(row.name, "Neutral-Grip Row")
  assert.equal(row.targetSets, 3)
  assert.equal(row.targetReps, "10-12")

  const curl = upper2.exercises.find((exercise) => exercise.id === "sa-bayesian")!
  assert.equal(curl.name, "Bayesian Cable Curl")
  assert.equal(curl.targetSets, 2)
  assert.equal(curl.targetReps, "8-12")

  assert.ok(!names(routines, "growth-v2-upper-2").includes("Decline Bench Knee Raise"))
})

test("Neutral-Grip Row stays a distinct slot from Overhand Row", () => {
  const { routines } = applyGrowthV2TemplateOps(storedRoutines())
  const upper2 = routines.find((routine) => routine.id === "growth-v2-upper-2")!
  const rowIds = upper2.exercises.filter((exercise) => exercise.name.endsWith("Row")).map((ex) => ex.id)
  assert.deepEqual(rowIds, ["upper2-overhand-row", "upper2-neutral-grip-row"])
})

test("the Upper 2 curl reuses the Shoulders & Arms slot id so history unifies", () => {
  const { routines } = applyGrowthV2TemplateOps(storedRoutines())
  const upper2 = routines.find((routine) => routine.id === "growth-v2-upper-2")!
  assert.ok(upper2.exercises.some((exercise) => exercise.id === "sa-bayesian"))
})

test("user-created routines are left untouched", () => {
  const before = storedRoutines()
  const { routines } = applyGrowthV2TemplateOps(before)
  const custom = routines.find((routine) => routine.id === "my-custom-day")!
  assert.deepEqual(custom, before.find((routine) => routine.id === "my-custom-day"))
})

test("re-running is a no-op", () => {
  const first = applyGrowthV2TemplateOps(storedRoutines())
  const second = applyGrowthV2TemplateOps(first.routines)
  assert.equal(second.changed, false)
  assert.deepEqual(ids(second.routines, "growth-v2-upper-2"), ids(first.routines, "growth-v2-upper-2"))
  assert.deepEqual(ids(second.routines, "growth-v2-legs-2"), ids(first.routines, "growth-v2-legs-2"))
})

test("user reordering inside a built-in routine is preserved", () => {
  const routinesIn = storedRoutines()
  const upper2 = routinesIn.find((routine) => routine.id === "growth-v2-upper-2")!
  // User moved the preacher curl to the front.
  upper2.exercises = [upper2.exercises[2], ...upper2.exercises.filter((_, i) => i !== 2)]

  const { routines } = applyGrowthV2TemplateOps(routinesIn)
  assert.deepEqual(ids(routines, "growth-v2-upper-2"), [
    "upper2-preacher-hammer",
    "sa-bayesian",
    "upper2-overhand-row",
    "upper2-neutral-grip-row",
    "upper2-incline-db",
    "upper2-side-crunch",
  ])
})

const slot = (routines: WorkoutRoutine[], routineId: string, exerciseId: string) =>
  routines.find((routine) => routine.id === routineId)!.exercises.find((exercise) => exercise.id === exerciseId)!

test("the delts machine drops its fourth set on both days it appears on", () => {
  const { routines } = applyGrowthV2TemplateOps(storedRoutines())
  assert.equal(slot(routines, "growth-v2-upper-1", "upper1-delts").targetSets, 3)
  assert.equal(slot(routines, "growth-v2-shoulders-arms", "sa-delts").targetSets, 3)
})

test("dropping the set leaves the rest of the slot and the day alone", () => {
  const { routines } = applyGrowthV2TemplateOps(storedRoutines())
  const delts = slot(routines, "growth-v2-upper-1", "upper1-delts")
  assert.equal(delts.name, "Technogym Delts Machine")
  assert.equal(delts.targetReps, "12-20")
  // Same slot, same position, and nothing else on the day moved.
  assert.deepEqual(ids(routines, "growth-v2-upper-1"), [
    "upper1-chest-press",
    "upper1-delts",
    "upper1-cable-crunch",
  ])
  assert.equal(slot(routines, "growth-v2-shoulders-arms", "sa-tri-machine").targetSets, 3)
})

test("re-running does not touch the delts slot again", () => {
  const first = applyGrowthV2TemplateOps(storedRoutines())
  const second = applyGrowthV2TemplateOps(first.routines)
  assert.equal(second.changed, false)
  assert.equal(slot(second.routines, "growth-v2-upper-1", "upper1-delts").targetSets, 3)
})

test("the retired core slots are dropped from every routine that carries them", () => {
  const { routines, changed } = dropRetiredCoreExercises(storedRoutines())
  assert.equal(changed, true)

  assert.deepEqual(ids(routines, "growth-v2-upper-1"), ["upper1-chest-press", "upper1-delts"])
  assert.deepEqual(ids(routines, "growth-v2-upper-2"), [
    "upper2-overhand-row",
    "upper2-incline-db",
    "upper2-preacher-hammer",
    "upper2-decline-knee",
  ])
  // Decline Bench Knee Raise is core too but was not on the list — only the
  // four named movements go.
  assert.ok(names(routines, "growth-v2-upper-2").includes("Decline Bench Knee Raise"))
})

test("the drop is name-based, so superset spellings and casing go too", () => {
  assert.equal(isRetiredCoreExercise("Cable Crunch"), true)
  assert.equal(isRetiredCoreExercise("  cable crunch (superset)  "), true)
  assert.equal(isRetiredCoreExercise("Side Crunch (Roman Chair)"), true)
  assert.equal(isRetiredCoreExercise("Hanging Leg Raise (superset)"), true)
  assert.equal(isRetiredCoreExercise("Oblique Cable Crunch"), true)
  assert.equal(isRetiredCoreExercise("Decline Bench Knee Raise"), false)
  assert.equal(isRetiredCoreExercise("Cable Rotation"), false)
  assert.equal(isRetiredCoreExercise(null), false)
})

test("the drop reaches user-created routines as well", () => {
  const routinesIn = storedRoutines()
  const custom = routinesIn.find((routine) => routine.id === "my-custom-day")!
  custom.exercises = [
    ...custom.exercises,
    { id: "custom-crunch", name: "Cable crunch (superset)", type: "other", targetSets: 3, targetReps: "12" },
  ]

  const { routines } = dropRetiredCoreExercises(routinesIn)
  assert.deepEqual(ids(routines, "my-custom-day"), ["custom-1"])
})

test("dropping is idempotent and leaves untouched routines identical", () => {
  const before = storedRoutines()
  const first = dropRetiredCoreExercises(before)
  const second = dropRetiredCoreExercises(first.routines)

  assert.equal(second.changed, false)
  // A routine with nothing to drop is returned by reference, so no stored
  // snapshot is rewritten for it and updatedAt does not churn.
  const untouched = before.find((routine) => routine.id === "growth-v2-shoulders-arms")!
  assert.equal(
    first.routines.find((routine) => routine.id === "growth-v2-shoulders-arms"),
    untouched
  )
})

test("Saturday gets three sets of Cable Crunch after the Bayesian curl", () => {
  const routinesIn = storedRoutines()
  const saturday = routinesIn.find((routine) => routine.id === "growth-v2-shoulders-arms")!
  saturday.exercises = [
    ...saturday.exercises,
    { id: "sa-bayesian", name: "Bayesian Cable Curl", type: "strength", targetSets: 3, targetReps: "8-12" },
  ]
  // Same order as the runner: the drop first, so it cannot strip the new slot.
  const dropped = dropRetiredCoreExercises(routinesIn)
  const { routines, changed } = addSaturdayCableCrunch(dropped.routines)
  assert.equal(changed, true)

  const sa = ids(routines, "growth-v2-shoulders-arms")
  assert.equal(sa[sa.length - 1], "sa-cable-crunch")
  assert.equal(sa[sa.indexOf("sa-bayesian") + 1], "sa-cable-crunch")
  const crunch = slot(routines, "growth-v2-shoulders-arms", "sa-cable-crunch")
  assert.equal(crunch.name, "Cable Crunch")
  assert.equal(crunch.targetSets, 3)

  // Saturday only: the other days stay crunch-free.
  assert.deepEqual(ids(routines, "growth-v2-upper-1"), ["upper1-chest-press", "upper1-delts"])
})

test("adding the Saturday crunch is idempotent", () => {
  const first = addSaturdayCableCrunch(storedRoutines())
  const second = addSaturdayCableCrunch(first.routines)
  assert.equal(second.changed, false)
  assert.equal(
    ids(second.routines, "growth-v2-shoulders-arms").filter((id) => id === "sa-cable-crunch").length,
    1
  )
})

test("Oct 27 swaps replace delts, dip, Bayesian and drop the rear delt cable fly in place", () => {
  const stored: WorkoutRoutine[] = [
    {
      id: "growth-v2-upper-1",
      name: "Upper 1 – Chest + Lats",
      description: "",
      estimatedTime: "",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "upper1-delts", name: "Technogym Delts Machine", type: "strength", targetSets: 3, targetReps: "12-20" },
        { id: "upper1-lat-pd", name: "Lat Pulldown", type: "strength", targetSets: 3, targetReps: "8-12" },
      ],
    },
    {
      id: "growth-v2-upper-2",
      name: "Upper 2 – Back Thickness + Chest",
      description: "",
      estimatedTime: "",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "sa-bayesian", name: "Bayesian Cable Curl", type: "strength", targetSets: 2, targetReps: "8-12" },
        { id: "upper2-overhand-row", name: "Overhand Row", type: "strength", targetSets: 4, targetReps: "6-9" },
        { id: "upper2-rear-delt", name: "Rear Delt Cable Fly", type: "strength", targetSets: 3, targetReps: "12-15" },
        { id: "upper2-tri-dip", name: "Tricep Dip Machine", type: "strength", targetSets: 3, targetReps: "8-12" },
      ],
    },
    {
      id: "growth-v2-shoulders-arms",
      name: "Shoulders & Arms – Joint-Smart",
      description: "",
      estimatedTime: "",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "sa-bayesian", name: "Bayesian Cable Curl", type: "strength", targetSets: 3, targetReps: "8-12" },
        { id: "sa-delts", name: "Technogym Delts Machine", type: "strength", targetSets: 3, targetReps: "12-20" },
        { id: "sa-cable-crunch", name: "Cable Crunch", type: "other", targetSets: 3, targetReps: "12-15" },
      ],
    },
  ]

  const { routines, changed } = applyOct27Swaps(stored)
  assert.equal(changed, true)
  const idsOf = (id: string) => routines.find((r) => r.id === id)!.exercises.map((e) => e.id)
  assert.deepEqual(idsOf("growth-v2-upper-1"), ["sa-cable-lateral", "upper1-lat-pd"])
  assert.deepEqual(idsOf("growth-v2-upper-2"), ["sa-curl-machine", "upper2-overhand-row", "upper2-overhead-tri"])
  assert.deepEqual(idsOf("growth-v2-shoulders-arms"), ["sa-curl-machine", "sa-cable-lateral", "sa-cable-crunch"])

  const sa = routines.find((r) => r.id === "growth-v2-shoulders-arms")!
  assert.equal(sa.exercises[0].name, "Biceps Curl Machine")
  assert.equal(sa.exercises[0].targetSets, 3)

  // Idempotent.
  assert.equal(applyOct27Swaps(routines).changed, false)
})

test("Dec 9: Upper 1 swaps the cable lateral for the Technogym Shoulder Fly, Shoulders & Arms keeps it", () => {
  const nowIso = "2026-12-01T00:00:00.000Z"
  const lateral = { id: "sa-cable-lateral", name: "Single-Arm Cable Lateral Raise", type: "strength" as const, targetSets: 3, targetReps: "12-20" }
  const stored = [
    {
      id: "growth-v2-upper-1",
      name: "Upper 1 – Chest + Lats",
      description: "",
      estimatedTime: "",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [
        { id: "upper1-lat-pd", name: "Lat Pulldown", type: "strength" as const, targetSets: 3, targetReps: "8-12" },
        { ...lateral },
      ],
    },
    {
      id: "growth-v2-shoulders-arms",
      name: "Shoulders & Arms – Joint-Smart",
      description: "",
      estimatedTime: "",
      category: "Growth v2",
      createdAt: nowIso,
      updatedAt: nowIso,
      exercises: [{ ...lateral }],
    },
  ]

  const { routines, changed } = applyUpper1ShoulderFly(stored)
  assert.equal(changed, true)
  const upper1 = routines.find((r) => r.id === "growth-v2-upper-1")!
  assert.deepEqual(upper1.exercises.map((e) => e.id), ["upper1-lat-pd", "upper1-shoulder-fly"])
  assert.equal(upper1.exercises[1].name, "Technogym Shoulder Fly")
  assert.equal(upper1.exercises[1].targetSets, 3)
  assert.deepEqual(routines.find((r) => r.id === "growth-v2-shoulders-arms")!.exercises.map((e) => e.id), ["sa-cable-lateral"])

  // Idempotent.
  assert.equal(applyUpper1ShoulderFly(routines).changed, false)
})
