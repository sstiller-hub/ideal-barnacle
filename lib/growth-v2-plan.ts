import type { WorkoutRoutine } from "@/lib/routine-storage"
import type { ScheduledWorkout } from "@/lib/schedule-storage"

const nowIso = () => new Date().toISOString()

const ex = (p: {
  id: string
  name: string
  type: "strength" | "cardio" | "other"
  targetSets?: number
  targetReps?: string
  targetWeight?: number
  notes?: string
}) => p

export const GROWTH_V2_ROUTINES: WorkoutRoutine[] = [
  {
    id: "growth-v2-legs-1",
    name: "Legs 1 – Quad Dominant",
    description: "Quad-dominant hypertrophy day.",
    estimatedTime: "50 min",
    category: "Growth v2",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    exercises: [
      ex({ id: "legs1-hip-adduction", name: "Hip Adduction", type: "strength", targetSets: 3, targetReps: "12-15" }),
      ex({ id: "legs1-pendulum", name: "Arsenal Pendulum Squat", type: "strength", targetSets: 3, targetReps: "6-9" }),
      ex({
        id: "legs1-bb-split-squat",
        name: "Split Squat",
        type: "strength",
        targetSets: 3,
        targetReps: "8-10",
      }),
      ex({
        id: "legs1-leg-ext",
        name: "Leg Extension",
        type: "strength",
        targetSets: 3,
        targetReps: "8-10 / 8-10 / 12-15",
        notes: "Last set: slow or drop set.",
      }),
      ex({ id: "legs1-seated-ham", name: "Seated Hamstring Curl", type: "strength", targetSets: 3, targetReps: "6-8" }),
      ex({
        id: "legs1-single-ham",
        name: "Single-Leg Hamstring Curl",
        type: "strength",
        targetSets: 2,
        targetReps: "8-10",
      }),
      ex({ id: "legs1-donkey-calf", name: "Arsenal Donkey Calf Raise", type: "strength", targetSets: 4, targetReps: "10-12" }),
    ],
  },
  {
    id: "growth-v2-upper-1",
    name: "Upper 1 – Chest + Lats",
    description: "Chest + lats focus, elbow-friendly triceps.",
    estimatedTime: "57 min",
    category: "Growth v2",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    exercises: [
      ex({ id: "upper1-incline-smith", name: "Incline Press Machine", type: "strength", targetSets: 4, targetReps: "6-9" }),
      ex({ id: "upper1-chest-press", name: "Machine Chest Press", type: "strength", targetSets: 3, targetReps: "8-10" }),
      ex({ id: "upper1-lat-pd", name: "Lat Pulldown", type: "strength", targetSets: 3, targetReps: "8-12" }),
      ex({
        id: "upper1-hi-lo-row",
        name: "Bench-Supported Hi-Lo Cable Row",
        type: "strength",
        targetSets: 3,
        targetReps: "10-12",
      }),
      ex({
        id: "upper1-arsenal-fly",
        name: "Arsenal Reloaded Incline Fly",
        type: "strength",
        targetSets: 3,
        targetReps: "12-15",
      }),
      ex({
        id: "upper1-tri-machine",
        name: "Technogym Triceps Extension Machine",
        type: "strength",
        targetSets: 3,
        targetReps: "10-12",
      }),
      // Own slot id, not the Shoulders & Arms cable lateral: a different
      // machine, so it keeps its own history and progression.
      ex({
        id: "upper1-shoulder-fly",
        name: "Technogym Shoulder Fly",
        type: "strength",
        targetSets: 3,
        targetReps: "12-20",
        notes: "Replaced the Single-Arm Cable Lateral Raise on Upper 1 on Dec 9.",
      }),
    ],
  },
  {
    id: "growth-v2-legs-2",
    name: "Legs 2 – Glutes + Hamstrings",
    description: "Posterior chain day (glutes + hamstrings).",
    estimatedTime: "57 min",
    category: "Growth v2",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    exercises: [
      ex({ id: "legs2-seated-ham", name: "Seated Hamstring Curl", type: "strength", targetSets: 3, targetReps: "8-10" }),
      ex({ id: "legs2-hip-thrust", name: "Hip Thrust", type: "strength", targetSets: 4, targetReps: "6-10" }),
      ex({
        id: "legs2-belt-rdl",
        name: "Belt Squat RDL",
        type: "strength",
        targetSets: 3,
        targetReps: "8-10",
        notes: "Cue hips back; hamstrings first.",
      }),
      ex({
        id: "legs2-seated-hip-abduction",
        name: "Seated Hip Abduction",
        type: "strength",
        targetSets: 3,
        targetReps: "12-15",
        notes: "Double progression: hit 15 on all sets before adding weight.",
      }),
      ex({
        id: "legs2-glute-ext",
        name: "Glute-Biased Extension",
        type: "strength",
        targetSets: 3,
        targetReps: "12-15",
      }),
      ex({
        id: "legs2-leg-ext-light",
        name: "Single-Leg Leg Extension (light)",
        type: "strength",
        targetSets: 2,
        targetReps: "12-15",
        targetWeight: 70,
      }),
      ex({ id: "legs2-calf", name: "Machine Calf Raise", type: "strength", targetSets: 4, targetReps: "10-12" }),
    ],
  },
  {
    id: "growth-v2-upper-2",
    name: "Upper 2 – Back Thickness + Chest",
    description: "Row-driven upper day + upper chest, arms, core.",
    estimatedTime: "45 min",
    category: "Growth v2",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    exercises: [
      ex({ id: "upper2-overhand-row", name: "Overhand Row", type: "strength", targetSets: 4, targetReps: "6-9" }),
      ex({
        id: "upper2-neutral-grip-row",
        name: "Neutral-Grip Row",
        type: "strength",
        targetSets: 3,
        targetReps: "10-12",
        notes: "Same machine as Overhand Row, vertical handles. Tracked separately.",
      }),
      ex({ id: "upper2-incline-db", name: "Incline Dumbbell Bench", type: "strength", targetSets: 4, targetReps: "6-9" }),
      ex({ id: "upper2-chest-fly", name: "Machine Chest Fly", type: "strength", targetSets: 3, targetReps: "10-15" }),
      ex({
        id: "upper2-overhead-tri",
        name: "Overhead Cable Triceps Extension",
        type: "strength",
        targetSets: 3,
        targetReps: "10-15",
        notes: "Long-head stretch. Replaced the Tricep Dip Machine on Oct 27.",
      }),
      ex({
        id: "upper2-preacher-hammer",
        name: "Preacher-Supported DB Hammer Curl",
        type: "strength",
        targetSets: 3,
        targetReps: "8-12",
      }),
      // Same slot id as the Shoulders & Arms entry on purpose: server-side PRs,
      // stall alerts and the rating views all group by workout_exercises.exercise_id,
      // so sharing the id keeps one unified history across both days.
      ex({
        id: "sa-curl-machine",
        name: "Biceps Curl Machine",
        type: "strength",
        targetSets: 2,
        targetReps: "8-12",
        notes: "Replaced the Bayesian Cable Curl. Stay loaded in the long stretch.",
      }),
    ],
  },
  {
    id: "growth-v2-shoulders-arms",
    name: "Shoulders & Arms – Joint-Smart",
    description: "Delt-driven + elbow-friendly triceps + biceps + controlled core.",
    estimatedTime: "58 min",
    category: "Growth v2",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    exercises: [
      ex({
        id: "sa-shoulder-press-hi",
        name: "Technogym Plate-Loaded Shoulder Press",
        type: "strength",
        targetSets: 4,
        targetReps: "6-10",
      }),
      ex({ id: "sa-incline-press", name: "Wide Chest Press Machine", type: "strength", targetSets: 3, targetReps: "8-10" }),
      ex({
        id: "sa-rear-delt-single",
        name: "Rear Delt Fly (single-arm machine)",
        type: "strength",
        targetSets: 3,
        targetReps: "12-15",
      }),
      ex({
        id: "sa-cable-lateral",
        name: "Single-Arm Cable Lateral Raise",
        type: "strength",
        targetSets: 3,
        targetReps: "12-20",
        notes: "Cable low, behind the body. Replaced the Technogym Delts Machine on Oct 27.",
      }),
      ex({
        id: "sa-tri-machine",
        name: "Technogym Triceps Extension Machine",
        type: "strength",
        targetSets: 3,
        targetReps: "10-12",
      }),
      ex({
        id: "sa-curl-machine",
        name: "Biceps Curl Machine",
        type: "strength",
        targetSets: 3,
        targetReps: "8-12",
        notes: "Replaced the Bayesian Cable Curl. Stay loaded in the long stretch.",
      }),
      // Cable crunch was retired with the rest of direct core when it moved to
      // Solidcore, then brought back on Saturday only.
      ex({ id: "sa-cable-crunch", name: "Cable Crunch", type: "other", targetSets: 3, targetReps: "12-15" }),
    ],
  },
]

export const GROWTH_V2_WEEKLY: Record<number, ScheduledWorkout | null> = {
  0: null, // Sun
  1: { routineId: "growth-v2-legs-1", routineName: "Legs 1 – Quad Dominant" }, // Mon
  2: null, // Tue rest
  3: { routineId: "growth-v2-upper-1", routineName: "Upper 1 – Chest + Lats" }, // Wed
  4: { routineId: "growth-v2-legs-2", routineName: "Legs 2 – Glutes + Hamstrings" }, // Thu
  5: { routineId: "growth-v2-upper-2", routineName: "Upper 2 – Back Thickness + Chest" }, // Fri
  6: { routineId: "growth-v2-shoulders-arms", routineName: "Shoulders & Arms – Joint-Smart" }, // Sat
}
