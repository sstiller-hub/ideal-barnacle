import { supabase } from "@/lib/supabase"
import { withoutDeloadWorkouts } from "./deload-history"
import type { CoachNote } from "@/lib/coach-notes"
import type { WorkoutRoutine } from "@/lib/routine-storage"
import {
  getExerciseHistory,
  getLatestPerformance,
  getWorkoutHistory,
  normalizeExerciseName,
  type CompletedWorkout,
} from "@/lib/workout-storage"
import { isSetEligibleForStats, isValidNumber } from "@/lib/set-validation"
import { getWeightStepForExercise } from "@/lib/exercise-weight-step"
import { roundToStep } from "@/lib/weight-step"

/**
 * Two gyms, one program.
 *
 * SoWa (Boston) is home: every routine is written against its machines. At
 * BodyStrong (Cape) a machine exercise is logged under its own name,
 * "<SoWa name> [Cape]", so every name-keyed system (history, prefill, PRs,
 * stall detection, machine settings) keeps the two load scales apart without
 * knowing gyms exist. Free-weight and bodyweight lifts keep their name and
 * share history across both gyms.
 *
 * Cross-gym comparison lives in Supabase: `exercise_variants` maps each
 * movement to its Cape machine, and `v_gym_calibration` computes a Cape/SoWa
 * e1RM ratio per movement from logged sessions.
 */

export type Gym = "sowa" | "bodystrong"

export const GYM_LABELS: Record<Gym, { name: string; place: string }> = {
  sowa: { name: "SoWa", place: "Boston" },
  bodystrong: { name: "BodyStrong", place: "Cape" },
}

export const CAPE_SUFFIX = " [Cape]"

/** Sessions on a Cape machine before its conversion ratio is trusted. */
export const CALIBRATION_SESSIONS = 2

export function isCapeName(name: string | null | undefined): boolean {
  return (name ?? "").trim().endsWith(CAPE_SUFFIX)
}

export function stripGymSuffix(name: string): string {
  const trimmed = name.trim()
  return trimmed.endsWith(CAPE_SUFFIX) ? trimmed.slice(0, -CAPE_SUFFIX.length).trim() : trimmed
}

export function toCapeName(name: string): string {
  return isCapeName(name) ? name.trim() : `${name.trim()}${CAPE_SUFFIX}`
}

/** Matches exercise_variants.movement and v_gym_calibration.movement. */
export function gymMovementKey(name: string): string {
  return stripGymSuffix(name).toLowerCase()
}

/** A session is a Cape session when any exercise carries the Cape name. */
export function detectSessionGym(exercises: Array<{ name?: string }> | null | undefined): Gym {
  return (exercises ?? []).some((exercise) => isCapeName(exercise?.name)) ? "bodystrong" : "sowa"
}

export type ExerciseVariant = {
  movement: string
  machine_name: string | null
  shares_history: boolean
  calibration_status: "calibrated" | "needs_calibration" | "tbd"
  notes: string | null
}

export type GymCalibration = {
  movement: string
  cape_sessions: number
  ratio: number | null
}

export type CapeContext = {
  variants: Map<string, ExerciseVariant>
  calibration: Map<string, GymCalibration>
}

const CACHE_KEY = "akt_cape_context_v1"

/** The last good copy of the Cape context, for screens that can't wait on the network. */
export function readCapeCache(): CapeContext | null {
  if (typeof window === "undefined") return null
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { variants: ExerciseVariant[]; calibration: GymCalibration[] }
    return toContext(parsed.variants ?? [], parsed.calibration ?? [])
  } catch {
    return null
  }
}

function writeCache(variants: ExerciseVariant[], calibration: GymCalibration[]) {
  if (typeof window === "undefined") return
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ variants, calibration }))
  } catch {
    // Storage full or blocked: the live fetch still worked, nothing to do.
  }
}

function toContext(variants: ExerciseVariant[], calibration: GymCalibration[]): CapeContext {
  return {
    variants: new Map(variants.map((variant) => [variant.movement, variant])),
    calibration: new Map(
      calibration.map((row) => [
        row.movement,
        { ...row, ratio: row.ratio === null ? null : Number(row.ratio), cape_sessions: Number(row.cape_sessions) },
      ])
    ),
  }
}

/**
 * The Cape machine map plus current calibration ratios. Falls back to the
 * last good copy in localStorage so a Cape session can start offline.
 */
export async function fetchCapeContext(): Promise<CapeContext> {
  const cached = readCapeCache()
  if (!supabase) return cached ?? toContext([], [])
  try {
    const [variantsRes, calibrationRes] = await Promise.all([
      supabase
        .from("exercise_variants")
        .select("movement, machine_name, shares_history, calibration_status, notes")
        .eq("gym", "bodystrong"),
      supabase.from("v_gym_calibration").select("movement, cape_sessions, ratio"),
    ])
    if (variantsRes.error || calibrationRes.error) return cached ?? toContext([], [])
    const variants = (variantsRes.data ?? []) as ExerciseVariant[]
    const calibration = (calibrationRes.data ?? []) as GymCalibration[]
    writeCache(variants, calibration)
    return toContext(variants, calibration)
  } catch {
    return cached ?? toContext([], [])
  }
}

function usesCapeMachine(name: string, context: CapeContext): boolean {
  const variant = context.variants.get(gymMovementKey(name))
  return Boolean(variant && !variant.shares_history)
}

function latestTopWeight(name: string): number | null {
  const latest = getLatestPerformance(name)
  if (!latest?.sets) return null
  const weights = latest.sets
    .filter((set) => isSetEligibleForStats(set))
    .map((set) => set.weight)
    .filter((weight): weight is number => typeof weight === "number" && weight > 0)
  return weights.length > 0 ? Math.max(...weights) : null
}

/**
 * The routine as it runs at BodyStrong. Machine exercises take their Cape
 * name; the first time one is done there, its starting weight is the SoWa
 * weight scaled by the calibration ratio (or the SoWa weight itself when
 * there is no ratio yet, to be corrected by the calibration session).
 */
export function buildCapeRoutine(routine: WorkoutRoutine, context: CapeContext): WorkoutRoutine {
  return {
    ...routine,
    exercises: routine.exercises.map((exercise) => {
      const sowaName = stripGymSuffix(exercise.name)
      if (!usesCapeMachine(sowaName, context)) return { ...exercise, name: sowaName }

      const capeName = toCapeName(sowaName)
      const capeExercise = { ...exercise, id: `${exercise.id.replace(/@cape$/, "")}@cape`, name: capeName }
      if (getExerciseHistory(capeName).length > 0) return capeExercise

      const sowaWeight = latestTopWeight(sowaName)
      if (sowaWeight === null) return capeExercise
      const ratio = context.calibration.get(gymMovementKey(sowaName))?.ratio ?? 1
      // Round to a weight the Cape machine can actually be set to.
      const variant = context.variants.get(gymMovementKey(sowaName))
      const { step } = getWeightStepForExercise(capeName, variant?.notes)
      return { ...capeExercise, targetWeight: roundToStep(sowaWeight * ratio, step) }
    }),
  }
}

/** A Cape machine without enough sessions to trust its conversion yet. */
export function isCalibrating(name: string, context: CapeContext | null): boolean {
  if (!context || !isCapeName(name)) return false
  const key = gymMovementKey(name)
  if (!context.variants.has(key)) return false
  const calibration = context.calibration.get(key)
  return (calibration?.cape_sessions ?? 0) < CALIBRATION_SESSIONS || calibration?.ratio == null
}

/**
 * The in-workout card for a Cape machine: which machine to use, and either
 * calibration instructions or how its loads compare to SoWa. Shaped as a
 * coach note so it renders in the existing note slot; ids start with "gym:"
 * so dismissal stays local.
 */
export function capeNoteForExercise(name: string, context: CapeContext): CoachNote | null {
  if (!isCapeName(name)) return null
  const key = gymMovementKey(name)
  const variant = context.variants.get(key)
  if (!variant) return null
  const calibration = context.calibration.get(key)
  const sessions = calibration?.cape_sessions ?? 0
  const calibrated = !isCalibrating(name, context)
  const machine = variant.machine_name ?? "Cape machine"
  const remaining = Math.max(1, CALIBRATION_SESSIONS - sessions)

  let detail: string
  if (calibrated) {
    const pct = Math.round(((calibration!.ratio as number) - 1) * 100)
    detail =
      pct === 0
        ? "Loads here match SoWa."
        : `Loads here run ${Math.abs(pct)}% ${pct > 0 ? "heavier" : "lighter"} than SoWa for the same effort.`
  } else {
    detail = `Calibration: work up to 2 reps in reserve at your normal rep target and log honestly. ${remaining} more Cape ${remaining === 1 ? "session" : "sessions"} sets the conversion.`
  }
  if (variant.notes) detail = `${detail} ${variant.notes}.`

  const now = new Date().toISOString()
  return {
    id: `gym:${key}`,
    user_id: "",
    created_at: now,
    source_date: now.slice(0, 10),
    scope: "exercise",
    target: key,
    kind: calibrated ? "reminder" : "flag",
    body: calibrated ? machine : `${machine}: calibrate`,
    detail,
    resolve_rule: { type: "manual" },
  }
}

export type OtherGymReference = {
  /** The gym the reference session was done at. */
  gym: Gym
  /** Heaviest working set of that session (more reps breaks a weight tie). */
  weight: number
  reps: number
  /** The session's date, as stored in workout history. */
  date: string
}

/**
 * For an exercise with no logged sets at the gym it is being done at, the most
 * recent session of the same movement at the other gym. A reference to show,
 * never a prefill: the two gyms' machines load differently, which is why their
 * histories are kept apart in the first place.
 *
 * "No logged sets here" uses the same test as the set list's LAST line (a
 * completed set with a weight and reps), so the reference appears exactly when
 * LAST does not. Free-weight lifts share one name across gyms, so they always
 * have history "here" when they have any, and never get a reference.
 */
export function otherGymReference(
  name: string,
  history: CompletedWorkout[] = getWorkoutHistory()
): OtherGymReference | null {
  const here = normalizeExerciseName(name)
  const otherGym: Gym = isCapeName(name) ? "sowa" : "bodystrong"
  const there = normalizeExerciseName(otherGym === "sowa" ? stripGymSuffix(name) : toCapeName(name))
  if (here === there) return null

  const loggedHere = history.some((workout) =>
    workout.exercises?.some(
      (exercise) =>
        normalizeExerciseName(exercise.name) === here &&
        exercise.sets?.some((set) => set.completed && isValidNumber(set.weight) && isValidNumber(set.reps))
    )
  )
  if (loggedHere) return null

  // The other gym's last full-weight session, not a deload-week one.
  const withExercise = history.filter((workout) =>
    workout.exercises?.some((ex) => normalizeExerciseName(ex.name) === there)
  )
  const byRecency = withoutDeloadWorkouts(withExercise).sort(
    (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)
  )
  for (const workout of byRecency) {
    const exercise = workout.exercises?.find((ex) => normalizeExerciseName(ex.name) === there)
    if (!exercise?.sets) continue
    let top: { weight: number; reps: number } | null = null
    for (const set of exercise.sets) {
      if (!isSetEligibleForStats(set)) continue
      const weight = set.weight as number
      const reps = set.reps as number
      if (!top || weight > top.weight || (weight === top.weight && reps > top.reps)) top = { weight, reps }
    }
    if (top) return { gym: otherGym, ...top, date: workout.date }
  }
  return null
}
