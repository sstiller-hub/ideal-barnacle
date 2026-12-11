import { plural } from "./utils"
import { DEFAULT_WEIGHT_STEP, inferWeightStep } from "./weight-step"

export type StallSetInput = {
  reps: number | null
  weight: number | null
  completed: boolean
}

export type ExerciseSessionInput = {
  workoutId: string
  performedAt: string
  sets: StallSetInput[]
}

export type DeloadRange = {
  start: string
  end: string
}

export type StallDetectionOptions = {
  /** Consecutive non-improving sessions required before flagging a stall. */
  stallSessionThreshold?: number
  /** Relative margin a session must beat the running best by to count as progress. */
  improvementTolerance?: number
  /** Relative drop below the running best that escalates a stall to a regression. */
  regressionThreshold?: number
  /** Sessions older than this are ignored so ancient PRs don't poison the baseline. */
  baselineWindowDays?: number
  /** Sessions inside these ranges (deload weeks) are excluded from the analysis. */
  deloadRanges?: DeloadRange[]
  /** Reference time for the baseline window; defaults to the latest session. */
  now?: Date
}

export type StallMetric = "load" | "reps"

export type StallResult = {
  flag: "STALE" | "REGRESSION"
  tier: 1 | 2
  metric: StallMetric
  stalledSessions: number
  bestWeight: number
  bestReps: number
  bestAt: string
  latestWeight: number
  latestReps: number
  latestAt: string
  sessionsAnalyzed: number
}

const DEFAULT_OPTIONS = {
  stallSessionThreshold: 4,
  improvementTolerance: 0.005,
  regressionThreshold: 0.05,
  baselineWindowDays: 180,
} as const

function isWithinRange(timestamp: number, range: DeloadRange): boolean {
  const start = Date.parse(range.start)
  const end = Date.parse(range.end)
  if (Number.isNaN(start) || Number.isNaN(end)) return false
  return timestamp >= start && timestamp <= end
}

type TopSet = { weight: number; reps: number }

/**
 * The heaviest completed working set of a session, with the best reps achieved
 * at that weight. This is the unit of double progression: you add reps at a
 * weight until the top of your range, then add load and the reps reset down.
 */
function topWorkingSet(sets: StallSetInput[]): TopSet | null {
  let best: TopSet | null = null
  sets.forEach((set) => {
    if (!set.completed) return
    if (typeof set.reps !== "number" || set.reps <= 0) return
    if (typeof set.weight !== "number" || set.weight < 0) return
    if (best === null || set.weight > best.weight || (set.weight === best.weight && set.reps > best.reps)) {
      best = { weight: set.weight, reps: set.reps }
    }
  })
  return best
}

/** Epley estimated one-rep max. */
function e1rm(weight: number, reps: number): number {
  return weight * (1 + reps / 30)
}

type SessionPoint = {
  performedAt: string
  timestamp: number
  weight: number
  reps: number
}

/**
 * Detect a progressive-overload stall for a single exercise.
 *
 * Progress is judged by double progression on the top working set: a session
 * counts as progress when its top weight beats the running best (by
 * `improvementTolerance`), OR it adds reps at that same weight. Adding load
 * while reps drop is therefore always progress — it never reads as a decline.
 * Judging only happens within the current training modality: starting from
 * the latest session and walking backward, sessions stop counting the moment
 * the exercise switches between added load and strict bodyweight. A
 * deliberate switch to bodyweight-only work is never compared against an
 * older weighted best (or vice versa) — that's a modality change, not a
 * decline. Within a bodyweight-only streak, best reps per session is used in
 * place of weight. A REGRESSION (the working weight actually dropping) is
 * distinguished from a plain STALE (stuck at the same weight without adding
 * reps). Returns null when the exercise is progressing or there is not enough
 * history in the current modality to judge.
 */
export function detectProgressStall(
  sessions: ExerciseSessionInput[],
  options: StallDetectionOptions = {}
): StallResult | null {
  const config = { ...DEFAULT_OPTIONS, ...options }
  const deloadRanges = options.deloadRanges ?? []

  const dedupedByWorkout = new Map<string, ExerciseSessionInput>()
  sessions.forEach((session) => {
    const existing = dedupedByWorkout.get(session.workoutId)
    if (!existing) {
      dedupedByWorkout.set(session.workoutId, session)
    } else {
      dedupedByWorkout.set(session.workoutId, {
        ...existing,
        sets: existing.sets.concat(session.sets),
      })
    }
  })

  const ordered = Array.from(dedupedByWorkout.values())
    .map((session) => ({ session, timestamp: Date.parse(session.performedAt) }))
    .filter(({ timestamp }) => !Number.isNaN(timestamp))
    .filter(({ timestamp }) => !deloadRanges.some((range) => isWithinRange(timestamp, range)))
    .sort((a, b) => a.timestamp - b.timestamp)

  if (ordered.length === 0) return null

  const referenceTime = config.now?.getTime() ?? ordered[ordered.length - 1].timestamp
  const windowStart = referenceTime - config.baselineWindowDays * 24 * 60 * 60 * 1000
  const windowed = ordered.filter(({ timestamp }) => timestamp >= windowStart)

  const topSets = windowed.map(({ session, timestamp }) => ({
    timestamp,
    performedAt: session.performedAt,
    top: topWorkingSet(session.sets),
  }))

  const allPoints: SessionPoint[] = []
  topSets.forEach(({ performedAt, timestamp, top }) => {
    if (top === null) return
    allPoints.push({ performedAt, timestamp, weight: top.weight, reps: top.reps })
  })

  if (allPoints.length === 0) return null

  // Only compare sessions within the exercise's current modality. Walk back
  // from the latest session and stop at the first modality switch so an
  // older weighted best never reads as a "decline" once the user has settled
  // into strict bodyweight work (or vice versa).
  const latestIsWeighted = allPoints[allPoints.length - 1].weight > 0
  let streakStart = allPoints.length - 1
  while (streakStart > 0 && allPoints[streakStart - 1].weight > 0 === latestIsWeighted) {
    streakStart -= 1
  }
  const points = allPoints.slice(streakStart)
  const metric: StallMetric = latestIsWeighted ? "load" : "reps"

  if (points.length < config.stallSessionThreshold + 1) return null

  let bestWeight = points[0].weight
  let bestReps = points[0].reps
  let bestAt = points[0].performedAt
  let lastImprovementIndex = 0
  points.forEach((point, index) => {
    if (index === 0) return
    const addedLoad = metric === "load" && point.weight > bestWeight * (1 + config.improvementTolerance)
    // Same working weight (within tolerance) for loaded exercises; always true for bodyweight.
    const sameWeight = metric === "reps" || point.weight >= bestWeight * (1 - config.improvementTolerance)
    const addedReps = sameWeight && point.reps > bestReps

    if (addedLoad) {
      // New top weight is progress regardless of reps — the user's whole point.
      bestWeight = point.weight
      bestReps = point.reps
      bestAt = point.performedAt
      lastImprovementIndex = index
    } else if (addedReps) {
      // Added a rep at the established weight.
      bestReps = point.reps
      bestAt = point.performedAt
      lastImprovementIndex = index
    }
  })

  const stalledSessions = points.length - 1 - lastImprovementIndex
  if (stalledSessions < config.stallSessionThreshold) return null

  const latest = points[points.length - 1]
  // A regression is the working weight genuinely sliding back, not reps dropping
  // because load went up.
  const regressionValue = metric === "load" ? latest.weight : latest.reps
  const regressionBest = metric === "load" ? bestWeight : bestReps
  // Trading load for reps (140 × 15 after 155 × 12) isn't a decline either:
  // only call it a regression when estimated strength dropped too.
  const strengthHeld = metric === "load" && e1rm(latest.weight, latest.reps) >= e1rm(bestWeight, bestReps) * (1 - config.regressionThreshold)
  const isRegression = regressionValue < regressionBest * (1 - config.regressionThreshold) && !strengthHeld

  return {
    flag: isRegression ? "REGRESSION" : "STALE",
    tier: isRegression ? 1 : 2,
    metric,
    stalledSessions,
    bestWeight,
    bestReps,
    bestAt,
    latestWeight: latest.weight,
    latestReps: latest.reps,
    latestAt: latest.performedAt,
    sessionsAnalyzed: points.length,
  }
}

function formatTopSet(weight: number, reps: number, metric: StallMetric): string {
  if (metric === "reps") return `${Math.round(reps)} ${plural(Math.round(reps), "rep", "reps")}`
  return `${Math.round(weight)} lb × ${Math.round(reps)}`
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

export type StallAlertContent = {
  flag: StallResult["flag"]
  tier: StallResult["tier"]
  message: string
  action: string
  context: Record<string, unknown>
}

export function buildStallAlertContent(
  exerciseId: string,
  exerciseName: string,
  result: StallResult,
  /** The equipment's weight step (10 on a 10 lb stack). */
  weightStep: number = DEFAULT_WEIGHT_STEP
): StallAlertContent {
  const best = formatTopSet(result.bestWeight, result.bestReps, result.metric)
  const latest = formatTopSet(result.latestWeight, result.latestReps, result.metric)

  const since = formatDate(result.bestAt)

  if (result.flag === "REGRESSION") {
    return {
      flag: result.flag,
      tier: result.tier,
      message: `Top set slipped to ${latest}, down from ${best} on ${since}.`,
      action: `Next time: go back to ${best} before adding more weight.`,
      context: buildContext(exerciseId, result),
    }
  }

  const nextTarget = formatTopSet(result.bestWeight, result.bestReps + 1, result.metric)
  return {
    flag: result.flag,
    tier: result.tier,
    message: `Stuck at ${best} for ${result.stalledSessions} ${plural(result.stalledSessions, "session", "sessions")} (since ${since}).`,
    action:
      result.metric === "reps"
        ? `Next time: aim for ${nextTarget}.`
        : `Next time: aim for ${nextTarget}, or add ${weightStep} lb and take fewer reps.`,
    context: buildContext(exerciseId, result),
  }
}

function buildContext(exerciseId: string, result: StallResult): Record<string, unknown> {
  return {
    source: "progressive_overload_v2",
    exercise_id: exerciseId,
    metric: result.metric,
    stalled_sessions: result.stalledSessions,
    sessions_analyzed: result.sessionsAnalyzed,
    best_weight: Number(result.bestWeight.toFixed(2)),
    best_reps: result.bestReps,
    best_at: result.bestAt,
    latest_weight: Number(result.latestWeight.toFixed(2)),
    latest_reps: result.latestReps,
    latest_at: result.latestAt,
  }
}

/** The weight step the logged sessions imply, or the 5 lb default. */
export function weightStepFromSessions(sessions: ExerciseSessionInput[]): number {
  return inferWeightStep(sessions.flatMap((session) => session.sets.map((set) => set.weight))) ?? DEFAULT_WEIGHT_STEP
}
