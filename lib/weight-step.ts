// The smallest weight change a piece of equipment allows: a Cape chest fly
// stack that moves in 10 lb jumps can't be set to 95, so nothing the app
// suggests for it should say 95.
//
// Where the step comes from, strongest first:
//   1. set   — the user picked it on the exercise (STEP chip)
//   2. photo — the confirmed equipment photo's notes ("15 lb increments")
//   3. history — every weight ever logged for the exercise is a multiple of it
//   4. default — 5 lb

export type WeightStepSource = "set" | "photo" | "history" | "default"

export type WeightStep = { step: number; source: WeightStepSource }

export const DEFAULT_WEIGHT_STEP = 5

/** Steps offered in the picker. */
export const WEIGHT_STEP_CHOICES = [1, 2.5, 5, 10, 15, 20] as const

// Checked in this order: 10 before 15 because a history of 30/60/90 is far
// more often a 10 lb stack than a 15 lb one.
const INFERRED_STEPS = [10, 15, 5, 2.5] as const

// Fewer distinct weights than this is not enough to tell a 10 lb stack from
// a 5 lb one that happened to land on round numbers.
const MIN_DISTINCT_WEIGHTS = 3

function isMultiple(weight: number, step: number): boolean {
  const ratio = weight / step
  return Math.abs(ratio - Math.round(ratio)) < 1e-6
}

/** The step every logged weight fits, or null when history can't say. */
export function inferWeightStep(weights: Array<number | null | undefined>): number | null {
  const distinct = Array.from(
    new Set(
      weights.filter((weight): weight is number => typeof weight === "number" && weight > 0).map((w) => Math.round(w * 100) / 100),
    ),
  )
  if (distinct.length < MIN_DISTINCT_WEIGHTS) return null
  return INFERRED_STEPS.find((step) => distinct.every((weight) => isMultiple(weight, step))) ?? null
}

/** "Weight stack in 10 lb increments" → 10. */
export function parseWeightStepFromNotes(notes: string | null | undefined): number | null {
  if (!notes) return null
  const match = notes.match(/(\d+(?:\.\d+)?)\s*-?\s*(?:lb|lbs|pound|pounds)?\s*(?:increments?|steps?|jumps?|plates? each)/i)
  if (!match) return null
  const step = Number(match[1])
  return step > 0 && step <= 50 ? step : null
}

export function resolveWeightStep(input: {
  stored?: number | null
  equipmentNotes?: string | null
  historyWeights?: Array<number | null | undefined>
}): WeightStep {
  if (typeof input.stored === "number" && input.stored > 0) return { step: input.stored, source: "set" }
  const fromPhoto = parseWeightStepFromNotes(input.equipmentNotes)
  if (fromPhoto !== null) return { step: fromPhoto, source: "photo" }
  const fromHistory = inferWeightStep(input.historyWeights ?? [])
  if (fromHistory !== null) return { step: fromHistory, source: "history" }
  return { step: DEFAULT_WEIGHT_STEP, source: "default" }
}

function clean(weight: number): number {
  return Math.round(weight * 100) / 100
}

/** Round to the nearest weight the equipment can be set to. */
export function roundToStep(weight: number, step: number): number {
  if (!(step > 0)) return weight
  return Math.max(0, clean(Math.round(weight / step) * step))
}

/** The heaviest settable weight strictly below `weight`. */
export function stepBelow(weight: number, step: number): number {
  if (!(step > 0)) return weight
  return Math.max(0, clean((Math.ceil(weight / step - 1e-9) - 1) * step))
}

/** The lightest settable weight strictly above `weight`. */
export function stepAbove(weight: number, step: number): number {
  if (!(step > 0)) return weight
  return clean((Math.floor(weight / step + 1e-9) + 1) * step)
}

// --- Per-exercise choice (localStorage) -----------------------------------

const STORAGE_KEY = "akt_weight_step_v1"

function stepKey(exerciseName: string): string {
  return exerciseName.toLowerCase().trim()
}

function readAll(): Record<string, number> {
  if (typeof window === "undefined") return {}
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function getStoredWeightStep(exerciseName: string): number | null {
  const value = readAll()[stepKey(exerciseName)]
  return typeof value === "number" && value > 0 ? value : null
}

/** Save the user's step for an exercise; null goes back to automatic. */
export function saveWeightStep(exerciseName: string, step: number | null): void {
  if (typeof window === "undefined") return
  const all = readAll()
  if (step === null) delete all[stepKey(exerciseName)]
  else all[stepKey(exerciseName)] = step
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage blocked: the step falls back to automatic.
  }
}
