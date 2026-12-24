"use client"

import type React from "react"

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { type WorkoutRoutine, getRoutineById, saveRoutine } from "@/lib/routine-storage"
import {
  getExerciseHistory,
  getLatestPerformance,
  getMostRecentCompletedSetPerformance,
  getWorkoutHistory,
  normalizeExerciseName,
  saveWorkout,
} from "@/lib/workout-storage"
import { toast } from "sonner"
import {
  getDefaultSetValues,
  getSetFlags,
  isIncomplete,
  isMissingReps,
  isMissingWeight,
  parseNumber,
  isSetEligibleForStats,
  isSetIncomplete,
  REP_MAX,
  REP_MIN,
} from "@/lib/set-validation"
import { withoutDeloadWorkouts } from "@/lib/deload-history"
import { roundToStep, saveWeightStep } from "@/lib/weight-step"
import { getWeightStepForExercise } from "@/lib/exercise-weight-step"
import { getOrCreateActiveSession, upsertSet } from "@/lib/supabase-session-sync"
import { supabase } from "@/lib/supabase"
import { isWarmupExercise } from "@/lib/exercise-heuristics"
import { capeNoteForExercise, fetchCapeContext, isCalibrating, readCapeCache, type CapeContext, type Gym } from "@/lib/gym"
import {
  getCurrentInProgressSession,
  deleteSession,
  deleteSetsForSession,
  type WorkoutSession,
  saveSession,
  saveCurrentSessionId,
} from "@/lib/autosave-workout-storage"
import {
  createWorkoutDraft,
  markWorkoutError,
  markWorkoutPending,
  updateWorkoutDraft,
  upsertSet as upsertSetDraft,
  deleteSet as deleteSetDraft,
  upsertAllSets,
  getWorkoutDraft,
  type WorkoutSetDraft,
  type SyncState,
} from "@/lib/workout-draft-storage"
import { attemptWorkoutSync, ensureWorkoutSync } from "@/lib/workout-sync"
import { clearActiveWorkoutRoute } from "@/lib/active-workout-route"
import { computeAverageSecondsPerSet } from "@/lib/workout-analytics"
import { getMachineSettings, saveMachineSettings } from "@/lib/machine-settings-storage"
import { loadExerciseSettings, saveExerciseSettings } from "@/lib/supabase-exercise-settings"
import { recordRestExtension } from "@/lib/rest-extension-storage"
import {
  buildTransitionSample,
  loadPendingTransition,
  loadTransitionSamples,
  predictTransitionSeconds,
  recordTransitionSample,
  savePendingTransition,
} from "@/lib/exercise-transition-storage"
import { BackIcon } from "@/components/icons"
import { ReorderExercisesSheet } from "@/components/reorder-exercises-sheet"
import { LANDSCAPE_MOBILE_QUERY } from "@/components/portrait-lock"
import { SessionClock } from "@/components/ledger/session-clock"
import { plural } from "@/lib/utils"
import { haptic, playRestChime, primeRestChime } from "@/lib/session-feedback"
import { CoachNoteList } from "@/components/coach-note-card"
import { describeEquipment, getCachedEquipment, loadActiveEquipment, usesWeightStack } from "@/lib/equipment"
import { useCoachNotes } from "@/hooks/useCoachNotes"
import { CLUSTER_LAYOUTS, clusterPose, type ClusterLayout } from "@/lib/cluster-layout"
import { compareSet, type LastSet } from "@/lib/set-comparison"
import { calculatePlates, getMaxPlateForExercise } from "@/lib/plate-math"
import { minutesLeft } from "@/lib/time-left"
import type { SetFieldHandlers } from "@/components/cluster/set-field"
import { ClusterExercisePage, type ExerciseRating, type RatingTarget } from "@/components/cluster/exercise-page"
import { ClusterStage, formatClock, type RestClock } from "@/components/cluster/stage"
import { ClusterActions, ClusterToolbar } from "@/components/cluster/controls"
import { WorkoutProgressBar, type ProgressExercise } from "@/components/cluster/progress-bar"
import { ExerciseOptionsSheet } from "@/components/cluster/options-sheet"
import { SetKeyboardBar } from "@/components/cluster/keyboard-bar"

type Exercise = {
  id: string
  name: string
  targetSets: number
  targetReps: string
  targetWeight?: string
  restTime: number
  completed: boolean
  rating?: ExerciseRating
  machineSettings?: {
    seat?: string
  }
  sets: {
    id: string
    reps: number | null
    weight: number | null
    completed: boolean
    validationFlags?: string[]
    isOutlier?: boolean
    isIncomplete?: boolean
  }[]
  previousPerformance?: {
    weight: number
    avgReps: number
    progress: string
  }
}

// Run synchronous DOM-affecting reads (e.g. localStorage-backed UI state)
// before paint on the client, while falling back to useEffect on the server
// to avoid React's "useLayoutEffect does nothing on the server" warning.
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect

function extractRestSeconds(notes?: string): number {
  if (!notes) return 90
  const minutes = notes.match(/rest\s*(\d+)\s*m/i)
  const seconds = notes.match(/rest\s*(\d+)\s*s/i)
  if (minutes) return Number(minutes[1]) * 60
  if (seconds) return Number(seconds[1])
  return 90
}

const LAYOUT_KEY = "akt_cluster_layout_v1"
const REST_ADJUST_SECONDS = 30
const NO_LAST_SETS: Array<LastSet | null> = []

// Headline volume in the ledger's k-vocabulary: "1.2K", "22.9K", "850".
function formatVolumeK(value: number): string {
  const abs = Math.abs(Math.round(value))
  if (abs >= 1000) return `${(abs / 1000).toFixed(1)}K`
  return `${abs}`
}

function getExerciseLabel(name: string): string {
  const lower = name.trim().toLowerCase()
  if (lower === "leg extension (light)") {
    return "Single-Leg Leg Extension"
  }
  return name
}

function isMachineExercise(name: string): boolean {
  const lower = name.toLowerCase()
  return (
    lower.includes("machine") ||
    lower.includes("cable") ||
    lower.includes("smith") ||
    lower.includes("lever") ||
    lower.includes("hack") ||
    lower.includes("pendulum")
  )
}

function getRecentPerformanceSnapshots(
  exerciseName: string,
  history: any[],
  count = 3,
): Array<{ reps: number; weight: number }> {
  const normalizedName = normalizeExerciseName(exerciseName)
  const snapshots: Array<{ reps: number; weight: number }> = []

  for (const workout of history) {
    const exercise = workout.exercises?.find(
      (ex: any) => normalizeExerciseName(ex.name) === normalizedName,
    )
    if (!exercise?.sets) continue
    const validSets = exercise.sets.filter((set: any) => isSetEligibleForStats(set))
    if (validSets.length === 0) continue
    const firstSet = validSets[0]
    if (typeof firstSet.reps !== "number" || typeof firstSet.weight !== "number") continue
    snapshots.push({ reps: firstSet.reps, weight: firstSet.weight })
    if (snapshots.length >= count) break
  }

  return snapshots
}

function applyProgressiveOverload(
  snapshots: Array<{ reps: number; weight: number }>,
  weightStep: number,
): { reps: number | null; weight: number | null; mode: "reps" | "weight" | null } {
  const latest = snapshots[0]
  if (!latest) return { reps: null, weight: null, mode: null }
  if (snapshots.length < 3) {
    return { reps: latest.reps, weight: latest.weight, mode: null }
  }

  const chronological = [...snapshots].reverse()
  const weightSteps = chronological.slice(1).map((set, idx) => set.weight - chronological[idx].weight)
  const repSteps = chronological.slice(1).map((set, idx) => set.reps - chronological[idx].reps)
  const repsStable = chronological.every((set) => set.reps === chronological[0].reps)
  const weightStable = chronological.every((set) => Math.abs(set.weight - chronological[0].weight) <= 0.5)

  // Adding one equipment step each session (5 lb on most machines, 10 on a
  // 10 lb stack): keep going by that same step.
  const weightPattern = repsStable && weightSteps.every((step) => Math.abs(step - weightStep) <= 0.5)
  const repsPattern = weightStable && repSteps.every((step) => step === 1)

  if (weightPattern) {
    return { reps: latest.reps, weight: Math.max(0, latest.weight + weightStep), mode: "weight" }
  }

  if (repsPattern) {
    const nextReps = Math.min(REP_MAX, Math.max(REP_MIN, latest.reps + 1))
    return { reps: nextReps, weight: latest.weight, mode: "reps" }
  }

  return { reps: latest.reps, weight: latest.weight, mode: null }
}

export default function WorkoutSessionComponent({
  routine,
  isDeload = false,
  gym = "sowa",
}: {
  routine: WorkoutRoutine
  isDeload?: boolean
  gym?: Gym
}) {
  const router = useRouter()
  // At the Cape, each machine exercise carries a card naming the Cape machine
  // and its calibration state. Those cards are local (id "gym:…"), so
  // dismissing one only hides it for this session.
  const [capeContext, setCapeContext] = useState<CapeContext | null>(() =>
    // The saved copy first, so the screen doesn't rearrange when the fetch lands.
    gym === "bodystrong" ? readCapeCache() : null,
  )
  const [dismissedGymNotes, setDismissedGymNotes] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (gym !== "bodystrong") return
    let cancelled = false
    void fetchCapeContext().then((context) => {
      if (!cancelled) setCapeContext(context)
    })
    return () => {
      cancelled = true
    }
  }, [gym])
  // Coach notes for this session. Queried once at workout start and matched to
  // exercises by lower(trim(name)); scope="global" notes belong to the
  // pre-workout screen and are deliberately not surfaced in here.
  const {
    notesForExercise,
    workoutNotes: coachWorkoutNotes,
    dismiss: dismissCoachNote,
  } = useCoachNotes({ workoutName: routine.name })
  const notesForExerciseAtGym = useCallback(
    (exerciseName: string) => {
      const notes = notesForExercise(exerciseName)
      if (!capeContext) return notes
      const capeNote = capeNoteForExercise(exerciseName, capeContext)
      if (!capeNote || dismissedGymNotes.has(capeNote.id)) return notes
      return [capeNote, ...notes]
    },
    [notesForExercise, capeContext, dismissedGymNotes]
  )
  const dismissNoteAtGym = useCallback(
    async (noteId: string): Promise<boolean> => {
      if (noteId.startsWith("gym:")) {
        setDismissedGymNotes((prev) => new Set(prev).add(noteId))
        return true
      }
      return dismissCoachNote(noteId)
    },
    [dismissCoachNote]
  )
  const [session, setSession] = useState<WorkoutSession | null>(null)
  const [exercises, setExercises] = useState<any[]>([])
  const [isHydrated, setIsHydrated] = useState(false)
  const [isFinishing, setIsFinishing] = useState(false)
  const [restState, setRestState] = useState<WorkoutSession["restTimer"]>(undefined)
  const [validationTrigger, setValidationTrigger] = useState(0)
  const [focusedInput, setFocusedInput] = useState<string | null>(null)
  const [uiNow, setUiNow] = useState(() => Date.now())
  const restStartAtRef = useRef<number | null>(null)
  const [showPlateCalc, setShowPlateCalc] = useState(() => {
    if (typeof window === "undefined") return true
    const savedPref = localStorage.getItem(`plate_viz_${routine.exercises[0]?.name}`)
    return savedPref !== null ? JSON.parse(savedPref) : true
  })
  const lastSeenSetUpdatedAtRef = useRef<Map<string, string>>(new Map())
  const lastSeenSessionUpdatedAtRef = useRef<Map<string, string>>(new Map())
  const [editingSetId, setEditingSetId] = useState<string | null>(null)
  const [editingField, setEditingField] = useState<"reps" | "weight" | null>(null)
  const editingSetIdRef = useRef<string | null>(null)
  const editingFieldRef = useRef<"reps" | "weight" | null>(null)
  const [, setPendingRemoteUpdates] = useState<Record<string, boolean>>({})
  const [progressiveAutofillEnabled, setProgressiveAutofillEnabled] = useState(true)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const isScrollingProgrammatically = useRef(false)
  const hasInitialScrollRef = useRef(false)
  const scrollRafRef = useRef<number | null>(null)
  const scrollSettleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // While this is set, scroll events are relayout noise rather than the user
  // choosing an exercise, so no index is written. Always released through
  // holdIndexWrites' single timer — two timers racing is how a rotation used
  // to slip an index write through mid-flip.
  const isOrientationChangingRef = useRef(false)
  const indexWriteHoldRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const indexWriteHoldUntilRef = useRef(0)
  // Set by the input that starts a swipe, consumed when the scroll settles.
  // Layout, the browser's own snapping and our own scrollTo all emit scroll
  // events indistinguishable from a swipe's — and because the pager is
  // scroll-behavior: smooth, a single stray scrollLeft write animates for the
  // better part of a second and ends on a clean snap point, so neither a timer
  // nor an "is it on a boundary" test can tell them apart. Whether the user
  // actually touched the thing can.
  const userDrivenScrollRef = useRef(false)
  // Last width the carousel was aligned against, so a relayout can be told
  // apart from a scroll.
  const pageWidthRef = useRef(0)
  const [repCapErrors, setRepCapErrors] = useState<Record<string, boolean>>({})
  const weightInputRefs = useRef<Map<string, HTMLInputElement | null>>(new Map())
  const repsInputRefs = useRef<Map<string, HTMLInputElement | null>>(new Map())
  const restNotificationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restNotificationEndsAtRef = useRef<number | null>(null)
  // Set while the running rest is the gap between two exercises and its length
  // came from the user's learned transition times, so a skip to a different
  // exercise mid-rest can re-target it. userDeltaSeconds keeps ±30 taps.
  const transitionRestRef = useRef<{
    from: string
    planned: string
    startedAtMs: number
    candidatesKey: string
    userDeltaSeconds: number
  } | null>(null)
  const [plateDisplayMode, setPlateDisplayMode] = useState<"per-side" | "total">("per-side")
  const [plateStartingWeight, setPlateStartingWeight] = useState(0)
  const [userId, setUserId] = useState<string | null>(null)
  const [, setSyncState] = useState<SyncState>("draft")
  const [, setLastSyncedAt] = useState<string | null>(null)
  const hasSyncedDraftRef = useRef(false)
  const sessionRef = useRef<WorkoutSession | null>(null)
  const exercisesRef = useRef<any[]>([])
  const [uiExerciseIndex, setUiExerciseIndex] = useState(0)
  const [isReorderOpen, setIsReorderOpen] = useState(false)
  const [isOptionsOpen, setIsOptionsOpen] = useState(false)
  const [layout, setLayout] = useState<ClusterLayout>(() => {
    if (typeof window === "undefined") return "gauges"
    const stored = localStorage.getItem(LAYOUT_KEY)
    return CLUSTER_LAYOUTS.find((option) => option === stored) ?? "gauges"
  })
  // Picks made on an exercise that opened on its set list by itself. They last
  // for that exercise and leave the saved layout alone.
  const [layoutPicks, setLayoutPicks] = useState<Record<string, ClusterLayout>>({})
  const [opened, setOpened] = useState<{ id: string | null; finished: boolean }>({ id: null, finished: false })
  // Which dial the − and + buttons act on.
  const [selectedField, setSelectedField] = useState<"weight" | "reps">("weight")
  const [showSoFar, setShowSoFar] = useState(false)
  // Bumped when an exercise's equipment or weight step changes, so what is
  // read from storage below is read again.
  const [machineVersion, setMachineVersion] = useState(0)
  // Null until measured. Nothing is drawn before that: a gauge placed for a
  // guessed size would have to be seen moving to its real one.
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null)
  const restTotalRef = useRef(0)
  const lastLoggedAtRef = useRef(0)
  const currentExerciseIndexRef = useRef(0)
  const historyRepsCacheRef = useRef<Map<string, number[]>>(new Map())
  const maxSetVolumeByExercise = useMemo(() => {
    const history = getWorkoutHistory()
    const map = new Map<string, number>()
    history.forEach((workout) => {
      workout.exercises?.forEach((exercise: any) => {
        const key = normalizeExerciseName(exercise.name)
        const maxForExercise = map.get(key) ?? 0
        const maxForWorkout = (exercise.sets || [])
          .filter((set: any) => isSetEligibleForStats(set))
          .reduce((max: number, set: any) => {
            const volume = (set.weight ?? 0) * (set.reps ?? 0)
            return volume > max ? volume : max
          }, 0)
        if (maxForWorkout > maxForExercise) {
          map.set(key, maxForWorkout)
        }
      })
    })
    return map
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    const stored = localStorage.getItem("progressive_autofill_enabled")
    if (stored === null) return
    setProgressiveAutofillEnabled(stored === "true")
  }, [])

  useEffect(() => {
    ensureWorkoutSync()
    if (supabase) {
      supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null))
    }
  }, [])

  useEffect(() => {
    hasSyncedDraftRef.current = false
  }, [session?.id])

  useEffect(() => {
    historyRepsCacheRef.current.clear()
  }, [session?.id])

  useEffect(() => {
    sessionRef.current = session
  }, [session])

  useEffect(() => {
    exercisesRef.current = exercises
  }, [exercises])

  // Stop reading scroll events as swipes for a while. Rotation, the keyboard
  // and a return from the background all move the scroller on their own; every
  // such move used to be able to land as "the user picked a different
  // exercise".
  const holdIndexWrites = useCallback((ms: number) => {
    const until = Date.now() + ms
    // Never shorten a hold already in flight: an alignment landing inside a
    // rotation's window must not release the guard before the flip is over.
    if (indexWriteHoldRef.current && until <= indexWriteHoldUntilRef.current) return
    indexWriteHoldUntilRef.current = until
    isOrientationChangingRef.current = true
    if (indexWriteHoldRef.current) clearTimeout(indexWriteHoldRef.current)
    indexWriteHoldRef.current = setTimeout(() => {
      isOrientationChangingRef.current = false
      indexWriteHoldRef.current = null
      indexWriteHoldUntilRef.current = 0
    }, ms)
  }, [])

  useEffect(
    () => () => {
      if (indexWriteHoldRef.current) clearTimeout(indexWriteHoldRef.current)
    },
    [],
  )

  useEffect(() => {
    const query = window.matchMedia(LANDSCAPE_MOBILE_QUERY)
    const update = (isFlip: boolean) => {
      if (scrollSettleTimeoutRef.current) {
        clearTimeout(scrollSettleTimeoutRef.current)
        scrollSettleTimeoutRef.current = null
      }
      // The app is orientation-locked in software: PortraitLock rotates the
      // portrait layout to fill a landscape screen. This effect runs on rotation to
      // block index writes while the viewport is mid-flip; re-aligning the
      // carousel afterwards belongs to the resize observer below, which reacts
      // to the container actually changing width.
      // Long enough to cover the whole flip. The rotation animation and the
      // relayout that follows run well past a couple of frames, and the old
      // 300ms release could expire mid-flip — leaving the tail of the relayout
      // to be read as a swipe. holdIndexWrites owns the only release timer, so
      // an alignment landing inside this window extends it rather than racing
      // it.
      //
      // Only on a real flip. Arming it on mount as well made the pager deaf
      // to a swipe for its first 700ms (longer under React's dev double
      // mount), and the initial alignment already holds for its own scroll.
      if (isFlip) holdIndexWrites(700)
    }
    const onFlip = () => update(true)
    update(false)
    query.addEventListener("change", onFlip)
    window.addEventListener("orientationchange", onFlip)
    return () => {
      query.removeEventListener("change", onFlip)
      window.removeEventListener("orientationchange", onFlip)
    }
  }, [holdIndexWrites])

  const generateSetId = () => {
    const c: Crypto | undefined = typeof globalThis !== "undefined" ? globalThis.crypto : undefined
    return c?.randomUUID ? c.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }

  const isUuid = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    )

  const generateWorkoutId = () => {
    const c: Crypto | undefined = typeof globalThis !== "undefined" ? globalThis.crypto : undefined
    return c?.randomUUID ? c.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }

  const resolveWorkoutId = (currentSession: WorkoutSession) => {
    if (currentSession.workoutId && isUuid(currentSession.workoutId)) return currentSession.workoutId
    if (isUuid(currentSession.id)) return currentSession.id
    return generateWorkoutId()
  }

  const touchDraft = async (workoutId: string) => {
    await updateWorkoutDraft(workoutId, {
      updated_at_client: Date.now(),
      sync_state: "draft",
      last_sync_error: null,
    })
  }

  const persistSetDraft = async (
    workoutId: string,
    exercise: Exercise,
    set: Exercise["sets"][number],
    setIndex: number
  ) => {
    if (!set?.id) return
    await upsertSetDraft(workoutId, {
      set_id: set.id,
      workout_id: workoutId,
      exercise_id: exercise.id,
      exercise_name: exercise.name,
      set_index: setIndex,
      reps: set.reps ?? null,
      weight: set.weight ?? null,
      completed: Boolean(set.completed),
      updated_at_client: Date.now(),
    })
  }

  const syncExerciseDraft = async (
    workoutId: string,
    exercise: Exercise,
    sets: Exercise["sets"]
  ) => {
    const tasks = sets.map((set, idx) => persistSetDraft(workoutId, exercise, set, idx))
    await Promise.all(tasks)
  }

  const isGhostSet = (set: any) => {
    const repsEmpty = set.reps === null || set.reps === undefined || set.reps === 0
    const weightEmpty = set.weight === null || set.weight === undefined
    return !set.completed && repsEmpty && weightEmpty
  }

  const canCutOffFinalSet = (exercise: any) => {
    const sets = Array.isArray(exercise?.sets) ? exercise.sets : []
    if (sets.length === 0) return false
    const lastSet = sets[sets.length - 1]
    return Boolean(lastSet) && !lastSet.completed
  }

  const canExerciseBeFinished = (exercise: any) => {
    const sets = Array.isArray(exercise?.sets) ? exercise.sets : []
    if (sets.length === 0) return true
    return sets.every((set: any) => set.completed && !isSetIncomplete(set))
  }

  const getCachedHistoryReps = (exerciseName: string) => {
    const key = normalizeExerciseName(exerciseName)
    const cached = historyRepsCacheRef.current.get(key)
    if (cached) return cached
    const reps = getExerciseHistory(exerciseName).flatMap((workout) =>
      workout.exercises
        .filter((ex: any) => ex.name === exerciseName)
        .flatMap((ex: any) =>
          ex.sets.filter((set: any) => isSetEligibleForStats(set)).map((set: any) => set.reps ?? 0)
        )
    )
    historyRepsCacheRef.current.set(key, reps)
    return reps
  }

  useEffect(() => {
    const buildExercises = (seed?: any[]) => {
      if (seed && seed.length > 0) {
        return seed.map((exercise: any) => ({
          ...exercise,
          restTime: exercise.restTime ?? extractRestSeconds(exercise.notes),
          sets: Array.isArray(exercise.sets)
            ? exercise.sets.map((set: any) => ({
                ...set,
                id: set.id || generateSetId(),
              }))
            : [],
        }))
      }
      return routine.exercises.map((exercise: any) => {
        const lastPerformance = getLatestPerformance(exercise.name)

        let previousPerformance = {
          weight: 0,
          avgReps: 0,
          progress: "First time",
        }

        if (lastPerformance) {
          const completedSets = lastPerformance.sets.filter((s: any) => isSetEligibleForStats(s))
          if (completedSets.length > 0) {
            const maxWeight = Math.max(...completedSets.map((s: any) => s.weight ?? 0))
            const avgReps = Math.round(
              completedSets.reduce((acc: any, s: any) => acc + (s.reps ?? 0), 0) / completedSets.length
            )
            previousPerformance = {
              weight: maxWeight,
              avgReps,
              progress: "View history →",
            }
          }
        }

        const targetSets = exercise.targetSets ?? 3
        // Deload: reduce sets by ~50% (round up so minimum is 1)
        const effectiveSets = isDeload ? Math.max(1, Math.ceil(targetSets / 2)) : targetSets
        const targetReps = exercise.targetReps ?? "8-10"
        const restTime = extractRestSeconds(exercise.notes)

        const isWarmup = isWarmupExercise(exercise.name)
        const normalizeName = (name: string) => name.toLowerCase().trim().replace(/\s+/g, " ")
        const exerciseHistory = getExerciseHistory(exercise.name)
        // Deload-week sessions are light by design: prefill reads from the
        // last full-weight session instead.
        const normalizedHistory = withoutDeloadWorkouts(
          exerciseHistory.length > 0
            ? exerciseHistory
            : getWorkoutHistory().filter((workout) =>
                workout.exercises.some(
                  (ex: any) => normalizeName(ex.name) === normalizeName(exercise.name)
                )
              )
        )

        const historyReps = normalizedHistory.flatMap((workout) =>
          workout.exercises
            .filter((ex: any) => normalizeName(ex.name) === normalizeName(exercise.name))
            .flatMap((ex: any) =>
              ex.sets
                .filter((set: any) => isSetEligibleForStats(set))
                .map((set: any) => set.reps)
                .filter((reps: any) => typeof reps === "number")
            )
        )
        const weightStep = getWeightStepForExercise(exercise.name).step
        const baseDefaults = getDefaultSetValues({
          sets: [],
          targetReps,
          targetWeight: exercise.targetWeight,
        })
        const progressiveDefaults =
          progressiveAutofillEnabled && !isWarmup
            ? applyProgressiveOverload(
                getRecentPerformanceSnapshots(exercise.name, normalizedHistory, 3),
                weightStep,
              )
            : { reps: null, weight: null, mode: null }
        const defaults = {
          reps: progressiveDefaults.reps ?? baseDefaults.reps,
          weight: progressiveDefaults.weight ?? baseDefaults.weight,
        }
        if (defaults.reps === null && defaults.weight === 0) {
          defaults.reps = REP_MIN
        }

        const warmupDefaults = (() => {
          const lastWorkout = normalizedHistory.find((workout) =>
            workout.exercises.some(
              (ex: any) => normalizeName(ex.name) === normalizeName(exercise.name)
            )
          )
          if (!lastWorkout) return defaults
          const lastExercise = lastWorkout.exercises.find(
            (ex: any) => normalizeName(ex.name) === normalizeName(exercise.name)
          )
          if (!lastExercise?.sets) return defaults
          const firstEligible = lastExercise.sets.find(
            (set: any) =>
              isSetEligibleForStats(set) && set.reps !== null && set.reps !== undefined && set.weight !== null && set.weight !== undefined
          )
          if (!firstEligible) return defaults
          return { reps: firstEligible.reps, weight: firstEligible.weight }
        })()

        const warmupSets: Array<{
          id: string
          reps: number | null
          weight: number | null
          completed: boolean
          isOutlier: boolean
          validationFlags: string[]
          isIncomplete: boolean
        }> = []
        for (let idx = 0; idx < effectiveSets; idx += 1) {
          const prev = warmupSets[idx - 1]
          const reps = prev?.reps ?? warmupDefaults.reps ?? null
          const weight = prev?.weight ?? warmupDefaults.weight ?? null
          const warmupFlags = getSetFlags({
            reps,
            weight,
            targetReps,
            historyReps,
          }).flags.filter((flag) => flag !== "rep_outlier")
          warmupSets.push({
            id: generateSetId(),
            reps,
            weight,
            completed: false,
            isOutlier: false,
            validationFlags: warmupFlags,
            isIncomplete: isIncomplete(warmupFlags),
          })
        }

        const savedMachineSettings = getMachineSettings(exercise.name)
        return {
          id: exercise.id,
          name: exercise.name,
          targetSets,
          targetReps,
          targetWeight: exercise.targetWeight,
          restTime,
          completed: false,
          machineSettings: Object.keys(savedMachineSettings).length > 0 ? savedMachineSettings : undefined,
          sets: isWarmup
            ? warmupSets
            : Array.from({ length: effectiveSets }, (_, setIndex) => {
                const lastSet = getMostRecentCompletedSetPerformance(exercise.name, setIndex, session?.id)
                const nextReps = lastSet?.reps ?? defaults.reps
                const rawWeight = lastSet?.weight ?? defaults.weight
                // Deload: scale weight to 72.5% of working weight, rounded to a
                // weight the equipment can be set to. Only applied when there is
                // an actual previous weight to scale from.
                const nextWeight =
                  isDeload && rawWeight
                    ? roundToStep(rawWeight * 0.725, weightStep)
                    : rawWeight
                const flagsResult = getSetFlags({
                  reps: nextReps,
                  weight: nextWeight,
                  targetReps,
                  historyReps,
                })
                return {
                  id: generateSetId(),
                  reps: nextReps,
                  weight: nextWeight,
                  completed: false,
                  isOutlier: flagsResult.flags.includes("rep_outlier"),
                  validationFlags: flagsResult.flags,
                  isIncomplete: flagsResult.isIncomplete,
                }
              }),
          previousPerformance,
        }
      })
    }

    const initSession = async () => {
      let currentSession = getCurrentInProgressSession()
      if (currentSession) {
        if (currentSession.status === "paused") {
          const resumedSession: WorkoutSession = {
            ...currentSession,
            status: "in_progress",
          }
          currentSession = resumedSession
          setSession(resumedSession)
          await saveSession(resumedSession)
        }
        const normalizedStatus =
          (currentSession as any).status === "active"
            ? "in_progress"
            : currentSession.status

        const normalizedSession: WorkoutSession = {
          ...currentSession,
          id: currentSession.id || (currentSession as any).sessionId || Date.now().toString(),
          startedAt: currentSession.startedAt ?? new Date().toISOString(),
          status: normalizedStatus,
          activeDurationSeconds: currentSession.activeDurationSeconds ?? 0,
          workoutId: currentSession.workoutId,
        }

        const ensuredWorkoutId = resolveWorkoutId(normalizedSession)
        const sessionWithWorkoutId =
          normalizedSession.workoutId === ensuredWorkoutId
            ? normalizedSession
            : { ...normalizedSession, workoutId: ensuredWorkoutId }

        saveCurrentSessionId(normalizedSession.id)

        const restTimer =
          sessionWithWorkoutId.restTimer && !sessionWithWorkoutId.restTimer.startedAt
            ? { ...sessionWithWorkoutId.restTimer, startedAt: new Date().toISOString() }
            : sessionWithWorkoutId.restTimer
        const hydratedSession = restTimer ? { ...sessionWithWorkoutId, restTimer } : sessionWithWorkoutId

        setSession(hydratedSession)
        setExercises(buildExercises(hydratedSession.exercises))
        setRestState(restTimer)
        restStartAtRef.current = restTimer?.startedAt
          ? new Date(restTimer.startedAt).getTime()
          : restTimer
            ? Date.now()
            : null
        await saveSession(hydratedSession)
        setIsHydrated(true)
      } else {
        const newSessionId = Date.now().toString()
        const newExercises = buildExercises()
        const workoutId = generateWorkoutId()
        const newSession: WorkoutSession = {
          id: newSessionId,
          workoutId,
          routineId: routine.id,
          routineName: routine.name,
          status: "in_progress",
          startedAt: new Date().toISOString(),
          activeDurationSeconds: 0,
          currentExerciseIndex: 0,
          exercises: newExercises,
          restTimer: undefined,
        }

        saveCurrentSessionId(newSessionId)
        setSession(newSession)
        setExercises(newExercises)
        setRestState(undefined)
        restStartAtRef.current = null
        await saveSession(newSession)
        setIsHydrated(true)
      }

      const remote = await getOrCreateActiveSession()
      if (remote) {
        setSession((prev) => {
          if (!prev) return prev
          const updated = { ...prev, remoteSessionId: remote.id }
          saveSession(updated)
          return updated
        })
      }
    }

    initSession()
  }, [routine])

  useEffect(() => {
    if (!isHydrated) return

    if (!session?.id) {
      // startSession(routine.id, routine.name)
    } else if (session.routineId !== routine.id) {
      // User is trying to start different workout - should handle via confirmation
      console.warn("[v0] Different routine detected, session mismatch")
    }
  }, [isHydrated, session?.id, session?.routineId, routine.id, routine.name])

  useEffect(() => {
    if (!isHydrated || !session || !userId) return
    const workoutId = resolveWorkoutId(session)
    if (session.workoutId !== workoutId) {
      const updatedSession: WorkoutSession = {
        ...session,
        workoutId,
      }
      setSession(updatedSession)
      void saveSession(updatedSession)
    }

    if (hasSyncedDraftRef.current) return
    hasSyncedDraftRef.current = true

    const hydrateDraft = async () => {
      const existing = await getWorkoutDraft(workoutId)
      if (!existing) {
        await createWorkoutDraft({
          workout_id: workoutId,
          user_id: userId,
          started_at: session.startedAt,
          routine_id: routine.id,
          routine_name: routine.name,
          gym,
        })
      } else {
        await updateWorkoutDraft(workoutId, {
          routine_id: routine.id,
          routine_name: routine.name,
          gym,
        })
      }

      const exercisesToSync = exercises.length > 0 ? exercises : session.exercises || []
      const syncTasks: Promise<void>[] = []
      exercisesToSync.forEach((exercise: any) => {
        if (!exercise?.sets) return
        syncTasks.push(syncExerciseDraft(workoutId, exercise, exercise.sets))
      })
      await Promise.all(syncTasks)

      const draft = await getWorkoutDraft(workoutId)
      if (draft) {
        setSyncState(draft.sync_state)
      }
    }

    void hydrateDraft()
  }, [isHydrated, session, userId, exercises, routine.id, routine.name])

  const resolvedExerciseIndex = Number.isFinite(Number(session?.currentExerciseIndex))
    ? Number(session?.currentExerciseIndex)
    : 0
  const currentExerciseIndex = Math.min(
    Math.max(resolvedExerciseIndex, 0),
    Math.max(0, exercises.length - 1)
  )
  useEffect(() => {
    currentExerciseIndexRef.current = currentExerciseIndex
    setUiExerciseIndex(currentExerciseIndex)
  }, [currentExerciseIndex])
  // The pager is on screen. Not the same as isHydrated: React can commit that a
  // render before the exercises it was set with, and an effect keyed on
  // isHydrated alone then runs against a null container and never again.
  const isPagerReady = isHydrated && exercises.length > 0
  const currentExercise = exercises[currentExerciseIndex]
  const firstIncompleteIndex =
    currentExercise?.sets?.findIndex((set: any) => !set.completed) ?? -1
  const currentSetIndex = firstIncompleteIndex === -1 ? 0 : firstIncompleteIndex
  // Two kinds of exercise open on their set list, whatever layout is saved. A
  // finished one has nothing left to dial in, and calibrating a machine means
  // comparing every set to home in on the right weight.
  // "Finished" is decided on arrival: logging the last set of an exercise moves
  // straight on, so the list must not flash up on the way out, and correcting a
  // finished set must not pull the list away.
  const isExerciseDone = Boolean(currentExercise?.sets?.length) && firstIncompleteIndex === -1
  if (currentExercise && opened.id !== currentExercise.id) {
    setOpened({ id: currentExercise.id, finished: isExerciseDone })
  } else if (isExerciseDone && !opened.finished && exercises.every(canExerciseBeFinished)) {
    // The last one of the workout: there is nowhere to move on to.
    setOpened({ ...opened, finished: true })
  }
  const listKey = currentExercise && opened.finished && opened.id === currentExercise.id
    ? `${currentExercise.id}:done`
    : currentExercise && isCalibrating(currentExercise.name, capeContext)
      ? currentExercise.id
      : null
  const shownLayout: ClusterLayout = listKey ? (layoutPicks[listKey] ?? "sets") : layout
  const isResting = Boolean(restState) && typeof restState?.remainingSeconds === "number"
  const canFinishWorkout = exercises.every((exercise) => canExerciseBeFinished(exercise))

  const adjustRest = (deltaSeconds: number) => {
    if (!isResting || !restState) return
    // The floor keeps a -30 tap from silently ending rest; SKIP is the explicit
    // way to do that.
    const next = Math.max(5, restRemainingSeconds + deltaSeconds)
    if (next === restRemainingSeconds) return
    haptic("tap")
    void setRestStateAndPersist({ ...restState, remainingSeconds: next })
    scheduleRestNotification(next)
    if (transitionRestRef.current) transitionRestRef.current.userDeltaSeconds += next - restRemainingSeconds
    if (deltaSeconds > 0) {
      recordRestExtension(session?.id ?? "unknown")
    }
  }

  const totalVolume = exercises.reduce((sum: number, exercise: any) => {
    const sets = Array.isArray(exercise?.sets) ? exercise.sets : []
    const volume = sets.reduce((acc: number, set: any) => {
      if (!set?.completed) return acc
      if (typeof set.weight !== "number" || typeof set.reps !== "number") return acc
      return acc + set.weight * set.reps
    }, 0)
    return sum + volume
  }, 0)

  const averageSecondsPerSet = useMemo(() => {
    const history = getWorkoutHistory()
    const sameRoutine = history.filter(
      (workout) => normalizeExerciseName(workout.name ?? "") === normalizeExerciseName(routine.name)
    )
    return computeAverageSecondsPerSet(sameRoutine) ?? computeAverageSecondsPerSet(history)
  }, [routine.name])

  const fireRestNotification = async () => {
    if (typeof window === "undefined") return
    if (!("Notification" in window)) return
    if (Notification.permission !== "granted") return
    if ("serviceWorker" in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready
        await registration.showNotification("Akt", {
          body: "Rest is over. Start your next set.",
        })
        return
      } catch {
        // fall back to in-page notification
      }
    }
    try {
      new Notification("Akt", {
        body: "Rest is over. Start your next set.",
      })
    } catch {
      // ignore notification errors
    }
  }

  const scheduleRestNotification = (seconds: number) => {
    if (typeof window === "undefined") return
    if (restNotificationTimeoutRef.current) {
      clearTimeout(restNotificationTimeoutRef.current)
      restNotificationTimeoutRef.current = null
    }
    restNotificationEndsAtRef.current = Date.now() + seconds * 1000
    if (!("Notification" in window)) return
    if (Notification.permission === "default") {
      void Notification.requestPermission()
      return
    }
    if (Notification.permission !== "granted") return
    restNotificationTimeoutRef.current = setTimeout(() => {
      void fireRestNotification()
    }, seconds * 1000)
  }

  const restRemainingSeconds = (() => {
    if (!isResting || !restState) return 0
    const startAt = restState.startedAt
      ? new Date(restState.startedAt).getTime()
      : restStartAtRef.current ?? uiNow
    const elapsed = Math.floor((uiNow - startAt) / 1000)
    return Math.max(0, restState.remainingSeconds - elapsed)
  })()

  const setRestStateAndPersist = async (
    nextState: WorkoutSession["restTimer"] | null,
    latestExercises?: any[]
  ) => {
    const nextWithStart = nextState
      ? {
          ...nextState,
          startedAt: new Date().toISOString(),
        }
      : null

    restStartAtRef.current = nextWithStart?.startedAt
      ? new Date(nextWithStart.startedAt).getTime()
      : null
    setRestState(nextWithStart || undefined)
    setUiNow(Date.now())
    if (!nextWithStart && restNotificationTimeoutRef.current) {
      clearTimeout(restNotificationTimeoutRef.current)
      restNotificationTimeoutRef.current = null
    }
    if (!nextWithStart) {
      restNotificationEndsAtRef.current = null
    }
    // Built off the ref, not the render closure: completeSet advances the
    // exercise right after starting rest, and that write reads sessionRef — so
    // the two have to agree or one of them silently loses the other's field.
    const baseSession = sessionRef.current ?? session
    if (baseSession) {
      const updatedSession: WorkoutSession = {
        ...baseSession,
        ...(latestExercises !== undefined ? { exercises: latestExercises } : {}),
        restTimer: nextWithStart || undefined,
      }
      sessionRef.current = updatedSession
      setSession(updatedSession)
      await saveSession(updatedSession)
    }
  }

  useEffect(() => {
    if (!isResting) return
    if (!restStartAtRef.current) {
      restStartAtRef.current = restState?.startedAt
        ? new Date(restState.startedAt).getTime()
        : Date.now()
    }
    const interval = setInterval(() => {
      setUiNow(Date.now())
    }, 1000)
    return () => clearInterval(interval)
  }, [isResting])

  // Skipping ahead mid-transition: if the user lands on an exercise other than
  // the one that came next in order, the countdown becomes the average of the
  // learned transitions toward both — the one actually after it and the one
  // they skipped to — measured from when the last set was logged.
  useEffect(() => {
    if (!isResting) {
      transitionRestRef.current = null
      return
    }
    const transition = transitionRestRef.current
    if (!transition || !restState) return
    const currentKey = normalizeExerciseName(exercises[currentExerciseIndex]?.name ?? "")
    if (!currentKey) return
    const candidates =
      currentKey === transition.planned || currentKey === transition.from
        ? [transition.planned]
        : [transition.planned, currentKey]
    const candidatesKey = candidates.join("|")
    if (candidatesKey === transition.candidatesKey) return
    const predicted = predictTransitionSeconds(loadTransitionSamples(), transition.from, candidates)
    if (predicted === null) return
    transition.candidatesKey = candidatesKey
    const elapsed = Math.floor((Date.now() - transition.startedAtMs) / 1000)
    const remaining = Math.max(5, predicted + transition.userDeltaSeconds - elapsed)
    void setRestStateAndPersist({ ...restState, remainingSeconds: remaining })
    scheduleRestNotification(remaining)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isResting, currentExerciseIndex])

  useEffect(() => {
    if (!isResting) return
    if (restRemainingSeconds <= 0) {
      haptic("restOver")
      playRestChime()
      void setRestStateAndPersist(null)
      if (restNotificationTimeoutRef.current) {
        clearTimeout(restNotificationTimeoutRef.current)
        restNotificationTimeoutRef.current = null
      }
      restNotificationEndsAtRef.current = null
    }
  }, [isResting, restRemainingSeconds])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return
      const endsAt = restNotificationEndsAtRef.current
      if (!endsAt) return
      if (Date.now() >= endsAt) {
        void fireRestNotification()
        restNotificationEndsAtRef.current = null
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("focus", handleVisibility)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("focus", handleVisibility)
    }
  }, [])

  // Reload plate settings synchronously before paint on exercise switch. Using
  // useEffect here painted the new active exercise with the previous exercise's
  // plate visibility/mode/starting weight for one frame, then corrected it after
  // the effect ran — the visible flicker. A layout effect commits the new
  // exercise's settings before the browser paints, so there is no stale frame.
  useIsomorphicLayoutEffect(() => {
    if (currentExercise?.name && typeof window !== "undefined") {
      const savedPref = localStorage.getItem(`plate_viz_${currentExercise.name}`)
      setShowPlateCalc(savedPref !== null ? JSON.parse(savedPref) : true)
      // Apply localStorage values first (instant), then overlay with Supabase values
      const savedMode = localStorage.getItem(`plate_mode_${currentExercise.name}`)
      if (savedMode === "total" || savedMode === "per-side") {
        setPlateDisplayMode(savedMode)
      }
      const savedStarting = localStorage.getItem(`plate_start_${currentExercise.name}`)
      if (savedStarting) {
        const parsed = Number(savedStarting)
        if (!Number.isNaN(parsed) && parsed >= 0) {
          setPlateStartingWeight(parsed)
        }
      } else {
        setPlateStartingWeight(0)
      }
      if (userId) {
        void loadExerciseSettings(userId, currentExercise.name).then((remote) => {
          if (!remote) return
          if (remote.barWeight !== undefined) {
            setPlateStartingWeight(remote.barWeight)
            localStorage.setItem(`plate_start_${currentExercise.name}`, String(remote.barWeight))
          }
          if (remote.plateDisplayMode) {
            setPlateDisplayMode(remote.plateDisplayMode)
            localStorage.setItem(`plate_mode_${currentExercise.name}`, remote.plateDisplayMode)
          }
          if (remote.seat !== undefined) {
            const machineSeat = remote.seat
            setExercises((prev: any[]) =>
              prev.map((ex: any) =>
                ex.name === currentExercise.name
                  ? { ...ex, machineSettings: { ...(ex.machineSettings ?? {}), seat: machineSeat } }
                  : ex
              )
            )
            saveMachineSettings(currentExercise.name, { seat: machineSeat })
          }
        })
      }
    }
  }, [currentExercise?.name, userId])

  useEffect(() => {
    setRepCapErrors({})
  }, [currentExercise?.id, currentExercise?.sets?.length])

  // The one definition of "put the carousel on page N". Returns false when the
  // container has no width yet, so callers can retry on the next frame instead
  // of scrolling to 0 × 0 and landing on the first exercise.
  const alignCarousel = useCallback(
    (index: number) => {
      const container = scrollContainerRef.current
      if (!container) return false
      const width = container.offsetWidth
      if (!width) return false
      pageWidthRef.current = width
      // Held across the scroll events our own scrollTo is about to emit. One
      // frame is not enough: iOS can dispatch them a frame or two later.
      holdIndexWrites(250)
      container.scrollTo({ left: index * width, behavior: "instant" })
      hasInitialScrollRef.current = true
      return true
    },
    [holdIndexWrites],
  )

  // Align as soon as the container has a width, retrying across frames. Used
  // wherever the carousel has to be put back after a relayout that may not have
  // settled yet.
  const alignCarouselWhenReady = useCallback(
    (index: number) => {
      let rafId = 0
      let attempts = 0
      const attempt = () => {
        if (alignCarousel(index)) return
        if (attempts >= 20) return
        attempts += 1
        rafId = requestAnimationFrame(attempt)
      }
      rafId = requestAnimationFrame(attempt)
      return () => cancelAnimationFrame(rafId)
    },
    [alignCarousel],
  )

  useEffect(() => {
    if (!scrollContainerRef.current) return
    const container = scrollContainerRef.current

    if (!hasInitialScrollRef.current) {
      // Restore the carousel to the persisted exercise after a (re)mount or
      // orientation change. Rotating back from landscape remounts this
      // container with scrollLeft 0, and the new portrait layout width is not
      // always ready on the first animation frame — reading offsetWidth too
      // early resolves to 0 and scrolls to exercise 0.
      return alignCarouselWhenReady(currentExerciseIndex)
    }

    if (isScrollingProgrammatically.current) return
    isScrollingProgrammatically.current = true
    container.scrollTo({ left: currentExerciseIndex * container.offsetWidth, behavior: "smooth" })

    const timeout = window.setTimeout(() => {
      isScrollingProgrammatically.current = false
    }, 400)

    return () => window.clearTimeout(timeout)
  }, [alignCarouselWhenReady, currentExerciseIndex, isPagerReady])

  // Re-align the carousel whenever the layout moves under it.
  //
  // Turning the phone re-lays out PortraitLock's rotated box, and the width the
  // carousel pages against can wobble for a few frames before it settles. The
  // scroll offset left over from the old width then divides into a different
  // exercise, and the first scroll event after the flip persists that as the
  // active one — so rotating the phone silently moved the workout to another
  // exercise. Snapping back to the active exercise fixes that, and also covers
  // the on-screen keyboard and the URL bar collapsing.
  //
  // A changed width is not the only way the offset goes wrong: the scroller can
  // also be handed back sitting on the wrong page at the same width (a return
  // from the background, a snap the browser redid across the resize). So the
  // trigger is "the offset is no longer on the active page", not "the width
  // changed" — the width-only check left exactly those cases unaligned.
  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return
    if (typeof ResizeObserver === "undefined") return

    const observer = new ResizeObserver(() => {
      const width = container.offsetWidth
      // Mid-relayout the container can report 0; there is nothing to align to.
      if (!width) return
      // A swipe in flight is not drift. A late layout change (fonts settling,
      // a row growing) used to fire this mid-swipe and snap the pager back to
      // the page the user was leaving; scrollend records where it lands.
      if (userDrivenScrollRef.current) return
      const target = currentExerciseIndexRef.current * width
      if (width === pageWidthRef.current && Math.abs(container.scrollLeft - target) <= 1) return
      alignCarousel(currentExerciseIndexRef.current)
    })
    observer.observe(container)
    return () => observer.disconnect()
    // The container only mounts post-hydration; without isPagerReady the effect
    // runs once against a null ref and never attaches.
  }, [alignCarousel, isPagerReady])

  // Coming back to the app is its own way of losing the carousel's place.
  //
  // Backgrounding a phone browser can hand the page back with the scroller
  // reset or parked on a different page, at the very same width — so the
  // resize observer never fires, nothing re-aligns, and the first scroll event
  // after the return persists whatever page the offset now divides into. That
  // is the "left the app and came back on the wrong exercise" case. Re-align on
  // every return, and hold index writes while the layout settles.
  useEffect(() => {
    if (!isPagerReady) return
    let cancel: (() => void) | undefined
    const realign = () => {
      if (document.visibilityState !== "visible") return
      holdIndexWrites(600)
      cancel?.()
      cancel = alignCarouselWhenReady(currentExerciseIndexRef.current)
    }
    document.addEventListener("visibilitychange", realign)
    window.addEventListener("pageshow", realign)
    return () => {
      document.removeEventListener("visibilitychange", realign)
      window.removeEventListener("pageshow", realign)
      cancel?.()
    }
  }, [alignCarouselWhenReady, holdIndexWrites, isPagerReady])

  // Mark scrolling as the user's. Anything that reaches the pager as input is a
  // swipe; everything else that moves it is not.
  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return
    const mark = () => {
      userDrivenScrollRef.current = true
    }
    container.addEventListener("pointerdown", mark, { passive: true })
    container.addEventListener("touchstart", mark, { passive: true })
    container.addEventListener("wheel", mark, { passive: true })
    container.addEventListener("keydown", mark)
    // Each page scrolls its own set column, and that gesture reaches the pager
    // as input too. When a page's vertical scroll settles with the pager still
    // parked on the current exercise, the gesture was not a swipe: release the
    // mark, or the next layout drift would be read as the user's choice.
    // (Scroll events do not bubble, so this listens in the capture phase.)
    let settle: ReturnType<typeof setTimeout> | null = null
    const onPageScroll = (event: Event) => {
      if (event.target === container) return
      if (settle) clearTimeout(settle)
      settle = setTimeout(() => {
        settle = null
        const pageWidth = container.offsetWidth
        if (!pageWidth) return
        const parked = currentExerciseIndexRef.current * pageWidth
        if (Math.abs(container.scrollLeft - parked) <= 2) userDrivenScrollRef.current = false
      }, 150)
    }
    container.addEventListener("scroll", onPageScroll, { capture: true, passive: true })
    return () => {
      container.removeEventListener("pointerdown", mark)
      container.removeEventListener("touchstart", mark)
      container.removeEventListener("wheel", mark)
      container.removeEventListener("keydown", mark)
      container.removeEventListener("scroll", onPageScroll, { capture: true })
      if (settle) clearTimeout(settle)
    }
  }, [isPagerReady])

  // Commit the exercise index the moment the swipe settles, using the native
  // scrollend event where available. This replaces the fixed settle-debounce
  // (the "wakes up late" feel); the debounce in handleScroll remains only as the
  // fallback branch. setExerciseIndex is ref-based, so a once-attached listener
  // never persists a stale session.
  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return
    if (!("onscrollend" in window)) return
    const handleScrollEnd = () => {
      const wasUserDriven = userDrivenScrollRef.current
      userDrivenScrollRef.current = false

      if (isScrollingProgrammatically.current) {
        isScrollingProgrammatically.current = false
        return
      }
      const pageWidth = container.offsetWidth
      if (!pageWidth) return
      const nextIndex = Math.round(container.scrollLeft / pageWidth)

      // Nobody swiped, so whatever moved the pager — a rotation, the keyboard,
      // the browser handing the page back after a spell in the background — has
      // parked it on the wrong exercise. Put it back rather than recording where
      // it drifted to. This is the whole bug: the pager used to keep the drift
      // and write it down as the user's choice.
      if (!wasUserDriven || isOrientationChangingRef.current) {
        if (nextIndex !== currentExerciseIndexRef.current) {
          alignCarousel(currentExerciseIndexRef.current)
        }
        return
      }

      // A settled swipe always lands exactly on a snap point.
      if (Math.abs(container.scrollLeft - nextIndex * pageWidth) > 2) return
      if (nextIndex !== currentExerciseIndexRef.current) {
        void setExerciseIndex(nextIndex)
      }
    }
    container.addEventListener("scrollend", handleScrollEnd)
    return () => container.removeEventListener("scrollend", handleScrollEnd)
    // isPagerReady is a dep because the scroll container only mounts post-hydration;
    // without it the effect runs once against a null ref and never re-attaches.
  }, [alignCarousel, isPagerReady])


  useEffect(() => {
    if (!session?.remoteSessionId) return
    if (!supabase) return

    const channel = supabase.channel(`workout-session-${session.remoteSessionId}`)

    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "workout_sets",
        filter: `session_id=eq.${session.remoteSessionId}`,
      },
      (payload) => {
        const row = payload.new as any
        if (!row?.id || !row.updated_at) return
        const lastSeen = lastSeenSetUpdatedAtRef.current.get(row.id)
        if (lastSeen && new Date(row.updated_at).getTime() <= new Date(lastSeen).getTime()) {
          return
        }
        lastSeenSetUpdatedAtRef.current.set(row.id, row.updated_at)

        setExercises((prev) => {
          const next = prev.map((exercise) => {
            if (exercise.id !== row.exercise_id) return exercise
            const updatedSets = [...exercise.sets]
            const existingIndex = updatedSets.findIndex((set: any) => set.id === row.id)
            const existingSet = existingIndex >= 0 ? updatedSets[existingIndex] : null
            const incomingReps = row.reps
            const incomingWeight = row.weight
            const isEditingSame = editingSetIdRef.current === row.id && editingFieldRef.current
            let mergedReps = incomingReps
            let mergedWeight = incomingWeight
            if (existingSet && isEditingSame) {
              if (editingFieldRef.current === "reps" && incomingReps !== existingSet.reps) {
                mergedReps = existingSet.reps
                setPendingRemoteUpdates((prevPending) => ({ ...prevPending, [row.id]: true }))
              }
              if (editingFieldRef.current === "weight" && incomingWeight !== existingSet.weight) {
                mergedWeight = existingSet.weight
                setPendingRemoteUpdates((prevPending) => ({ ...prevPending, [row.id]: true }))
              }
            }

            const flagsResult = row.validation_flags
              ? { flags: row.validation_flags, isIncomplete: isIncomplete(row.validation_flags) }
              : getSetFlags({
                  reps: mergedReps,
                  weight: mergedWeight,
                  targetReps: exercise.targetReps,
                  historyReps: getCachedHistoryReps(exercise.name),
                })

            const resolvedCompleted = row.completed ?? existingSet?.completed ?? false
            const nextSet = {
              ...(existingSet ?? {}),
              id: row.id,
              reps: mergedReps,
              weight: mergedWeight,
              completed: resolvedCompleted,
              validationFlags: row.validation_flags ?? flagsResult.flags,
              isIncomplete: flagsResult.isIncomplete ?? false,
              isOutlier: (row.validation_flags ?? flagsResult.flags)?.includes?.("rep_outlier"),
            }
            if (existingIndex >= 0) {
              updatedSets[existingIndex] = { ...updatedSets[existingIndex], ...nextSet }
            } else if (typeof row.set_index === "number" && row.set_index >= 0) {
              updatedSets.splice(row.set_index, 0, nextSet)
            } else {
              updatedSets.push(nextSet)
            }
            return { ...exercise, sets: updatedSets }
          })
          return next
        })
      }
    )

    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "workout_sessions",
        filter: `id=eq.${session.remoteSessionId}`,
      },
      (payload) => {
        const row = payload.new as any
        if (!row?.id || !row.updated_at) return
        const lastSeen = lastSeenSessionUpdatedAtRef.current.get(row.id)
        if (lastSeen && new Date(row.updated_at).getTime() <= new Date(lastSeen).getTime()) {
          return
        }
        lastSeenSessionUpdatedAtRef.current.set(row.id, row.updated_at)
        setSession((prev) => {
          if (!prev) return prev
          if (row.status && row.status !== prev.status) {
            const updated = {
              ...prev,
              status: row.status === "active" ? "in_progress" : row.status,
            }
            saveSession(updated)
            return updated
          }
          return prev
        })
      }
    )

    channel.subscribe()

    return () => {
      supabase?.removeChannel(channel)
    }
  }, [session?.remoteSessionId])

  const updateSetDataForExercise = async (
    exerciseIndex: number,
    setIndex: number,
    field: "reps" | "weight",
    value: number | null,
    // Other fields to change in the same update (one state write, so a
    // weight + reps change never races on a stale copy of the sets).
    also?: Partial<Record<"reps" | "weight", number | null>>,
  ) => {
    if (!session) return
    const workoutId = session.workoutId
    const newExercises = exercises.map((exercise: any, exerciseIdx: number) => {
      if (exerciseIdx !== exerciseIndex) {
        return exercise
      }

      const historyReps = getCachedHistoryReps(exercise.name)

      const newSets = exercise.sets.map((set: any, idx: number) => {
        if (idx !== setIndex) {
          return set
        }

        const newSet = {
          ...set,
          ...also,
          [field]: value,
        }

        const flagsResult = getSetFlags({
          reps: newSet.reps,
          weight: newSet.weight,
          targetReps: exercise.targetReps,
          historyReps,
        })

        const updatedSet = {
          ...newSet,
          isOutlier: flagsResult.flags.includes("rep_outlier"),
          validationFlags: flagsResult.flags,
          isIncomplete: flagsResult.isIncomplete,
        }
        if (workoutId) {
          void persistSetDraft(workoutId, exercise, updatedSet, idx)
        }
        if (session?.remoteSessionId) {
          void upsertSet({
            sessionId: session.remoteSessionId,
            setId: updatedSet.id,
            exerciseId: exercise.id,
            setIndex: idx,
            reps: updatedSet.reps,
            weight: updatedSet.weight,
            completed: updatedSet.completed,
            validationFlags: updatedSet.validationFlags,
          }).then(() => {
            setPendingRemoteUpdates((prev) => {
              if (!prev[updatedSet.id]) return prev
              const next = { ...prev }
              delete next[updatedSet.id]
              return next
            })
          })
        }
        return updatedSet
      })

      return {
        ...exercise,
        sets: newSets,
      }
    })

    exercisesRef.current = newExercises
    setExercises(newExercises)

    const updatedSession: WorkoutSession = {
      ...session,
      exercises: newExercises,
    }

    sessionRef.current = updatedSession
    setSession(updatedSession)
    await saveSession(updatedSession)
  }

  // Replace one exercise's set list and persist it everywhere the live session
  // lives. Removed sets are deleted from the draft store explicitly: its bulk
  // write merges by set id, so a set merely absent from the list would still
  // ride into the committed workout.
  const commitSetList = async (
    exerciseIndex: number,
    nextSets: any[],
    removedSets: any[],
    extra: Record<string, unknown> = {},
  ) => {
    if (!session) return null
    const workoutId = session.workoutId
    const newExercises = exercises.map((exercise: any, idx: number) => {
      if (idx !== exerciseIndex) return exercise
      return {
        ...exercise,
        ...extra,
        sets: nextSets,
        // An emptied exercise is finishable but not "completed": nothing was
        // done, so it earns no rating prompt.
        completed:
          nextSets.length > 0 && nextSets.every((set: any) => set.completed && !isSetIncomplete(set)),
      }
    })
    const exercise = newExercises[exerciseIndex]
    if (workoutId) {
      removedSets.forEach((set: any) => {
        if (set?.id) void deleteSetDraft(workoutId, set.id)
      })
      void syncExerciseDraft(workoutId, exercise, nextSets)
    }
    if (session.remoteSessionId) {
      nextSets.forEach((set: any, idx: number) => {
        void upsertSet({
          sessionId: session.remoteSessionId!,
          setId: set.id,
          exerciseId: exercise.id,
          setIndex: idx,
          reps: set.reps,
          weight: set.weight,
          completed: set.completed,
          validationFlags: set.validationFlags,
        })
      })
    }

    exercisesRef.current = newExercises
    setExercises(newExercises)
    const updatedSession: WorkoutSession = { ...session, exercises: newExercises }
    sessionRef.current = updatedSession
    setSession(updatedSession)
    await saveSession(updatedSession)
    return newExercises
  }

  // Drop every unlogged set so the exercise is finishable as it stands. The
  // dropped sets are kept on the exercise for UNDO and never reach the record.
  const endExerciseHere = async (exerciseIndex: number) => {
    const exercise = exercises[exerciseIndex]
    if (!exercise) return
    const kept = exercise.sets.filter((set: any) => set.completed)
    const dropped = exercise.sets.filter((set: any) => !set.completed)
    if (dropped.length === 0) return
    haptic("tap")
    const newExercises = await commitSetList(exerciseIndex, kept, dropped, {
      trimmedSets: [...(Array.isArray(exercise.trimmedSets) ? exercise.trimmedSets : []), ...dropped],
    })
    if (!newExercises) return

    toast(kept.length > 0 ? `Ended after set ${kept.length}` : `Skipped ${getExerciseLabel(exercise.name)}`, {
      duration: 5000,
      action: { label: "Undo", onClick: () => void restoreTrimmedSets(exerciseIndex) },
    })

    // Same hand-off as logging the last set: on to the next exercise that
    // still has work, and no rest timer counting down to nothing.
    const finishable = newExercises.every((ex: any) => canExerciseBeFinished(ex))
    if (finishable && restState) await setRestStateAndPersist(null, newExercises)
    if (!finishable && exerciseIndex === currentExerciseIndex) {
      const nextIndex = newExercises.findIndex(
        (ex: any, idx: number) => idx > exerciseIndex && !canExerciseBeFinished(ex),
      )
      if (nextIndex !== -1) await setExerciseIndex(nextIndex)
    }
  }

  const restoreTrimmedSets = async (exerciseIndex: number) => {
    const exercise = exercisesRef.current[exerciseIndex]
    const trimmed = exercise?.trimmedSets
    if (!Array.isArray(trimmed) || trimmed.length === 0) return
    haptic("tap")
    await commitSetList(exerciseIndex, [...exercise.sets, ...trimmed], [], { trimmedSets: undefined })
  }

  // One more set, prefilled from the row above it so the common case (same
  // weight, see how many reps are left) is a single check away.
  const addSet = async (exerciseIndex: number) => {
    const exercise = exercises[exerciseIndex]
    if (!exercise) return
    const last = exercise.sets[exercise.sets.length - 1]
    const reps = last?.reps ?? null
    const weight = last?.weight ?? null
    const flagsResult = getSetFlags({
      reps,
      weight,
      targetReps: exercise.targetReps,
      historyReps: getCachedHistoryReps(exercise.name),
    })
    const newSet = {
      id: generateSetId(),
      reps,
      weight,
      completed: false,
      isOutlier: flagsResult.flags.includes("rep_outlier"),
      validationFlags: flagsResult.flags,
      isIncomplete: flagsResult.isIncomplete,
    }
    haptic("tap")
    await commitSetList(exerciseIndex, [...exercise.sets, newSet], [])
  }

  const updateExerciseMachineSetting = async (
    exerciseIndex: number,
    field: "seat",
    value: string
  ) => {
    if (!session) return
    const normalizedValue = field === "seat" ? value.replace(/\D/g, "") : value
    const newExercises = exercises.map((exercise: any, exerciseIdx: number) => {
      if (exerciseIdx !== exerciseIndex) {
        return exercise
      }
      const nextSettings = {
        ...(exercise.machineSettings || {}),
        [field]: normalizedValue,
      }
      saveMachineSettings(exercise.name, nextSettings)
      if (userId && field === "seat") {
        void saveExerciseSettings(userId, exercise.name, { seat: normalizedValue })
      }
      return { ...exercise, machineSettings: nextSettings }
    })

    exercisesRef.current = newExercises
    setExercises(newExercises)

    const updatedSession: WorkoutSession = {
      ...session,
      exercises: newExercises,
    }

    sessionRef.current = updatedSession
    setSession(updatedSession)
    await saveSession(updatedSession)
  }

  const completeSet = async (
    setIndex: number,
    options?: {
      startRest?: boolean
      exerciseIndex?: number
    }
  ) => {
    if (!session) return
    // WebAudio only unlocks from a user gesture. This runs before the first
    // await, so it is still the tap that started rest — the chime can then fire
    // later off a bare timer.
    primeRestChime()
    const workoutId = session.workoutId
    const targetExerciseIndex = options?.exerciseIndex ?? currentExerciseIndex
    const shouldAutoRest = options?.startRest ?? targetExerciseIndex === currentExerciseIndex
    let shouldStartRest = false
    let restSecondsToStart: number | null = null
    const newExercises = exercises.map((exercise: any, exerciseIdx: number) => {
      if (exerciseIdx !== targetExerciseIndex) {
        return exercise
      }

      const historyReps = getCachedHistoryReps(exercise.name)

      const newSets = exercise.sets.map((set: any, idx: number) => {
        if (idx !== setIndex) {
          return set
        }

        const isCompleted = !set.completed
        const flagsResult = getSetFlags({
          reps: set.reps,
          weight: set.weight,
          targetReps: exercise.targetReps,
          historyReps,
        })

        if (
          shouldAutoRest &&
          isCompleted &&
          exercise.restTime > 0
        ) {
          shouldStartRest = true
          restSecondsToStart = exercise.restTime
        }

        const updatedSet = {
          ...set,
          completed: isCompleted,
          validationFlags: flagsResult.flags,
          isOutlier: flagsResult.flags.includes("rep_outlier"),
          isIncomplete: flagsResult.isIncomplete,
        }
        if (workoutId) {
          void persistSetDraft(workoutId, exercise, updatedSet, idx)
        }
        if (session?.remoteSessionId) {
          void upsertSet({
            sessionId: session.remoteSessionId,
            setId: updatedSet.id,
            exerciseId: exercise.id,
            setIndex: idx,
            reps: updatedSet.reps,
            weight: updatedSet.weight,
            completed: updatedSet.completed,
            validationFlags: updatedSet.validationFlags,
          }).then(() => {
            setPendingRemoteUpdates((prev) => {
              if (!prev[updatedSet.id]) return prev
              const next = { ...prev }
              delete next[updatedSet.id]
              return next
            })
          })
        }
        return updatedSet
      })

      const allSetsCompleted = newSets.every((set: any) => set.completed && !isSetIncomplete(set))

      return {
        ...exercise,
        sets: newSets,
        completed: allSetsCompleted,
      }
    })

    exercisesRef.current = newExercises
    setExercises(newExercises)

    const updatedSession: WorkoutSession = {
      ...session,
      exercises: newExercises,
    }

    sessionRef.current = updatedSession
    setSession(updatedSession)
    await saveSession(updatedSession)

    const workoutNowFinishable = newExercises.every((ex: any) => canExerciseBeFinished(ex))
    if (workoutNowFinishable) shouldStartRest = false

    // Learn exercise-to-exercise transition times: the clock starts when an
    // exercise's last set is checked off and stops when the first set of a
    // different exercise is logged.
    const loggedAt = Date.now()
    const transitionWorkoutId = workoutId ?? session.id
    const toggledExercise = newExercises[targetExerciseIndex]
    const toggledKey = normalizeExerciseName(toggledExercise?.name ?? "")
    const toggledNowCompleted = Boolean(toggledExercise?.sets?.[setIndex]?.completed)
    let transitionRest: { from: string; planned: string } | null = null
    const pendingTransition = loadPendingTransition()
    if (pendingTransition && pendingTransition.workoutId === transitionWorkoutId) {
      if (toggledNowCompleted && pendingTransition.from !== toggledKey) {
        const sample = buildTransitionSample(pendingTransition, toggledKey, loggedAt)
        if (sample) recordTransitionSample(sample)
        savePendingTransition(null)
      } else if (pendingTransition.from === toggledKey) {
        // Another set (or an un-check) on the exercise just finished: it wasn't
        // done after all. A fresh pending entry is written below if it is now.
        savePendingTransition(null)
      }
    } else if (pendingTransition) {
      savePendingTransition(null)
    }
    if (toggledNowCompleted && !workoutNowFinishable && canExerciseBeFinished(toggledExercise)) {
      const plannedIndex = (() => {
        const after = newExercises.findIndex(
          (ex: any, idx: number) => idx > targetExerciseIndex && !canExerciseBeFinished(ex),
        )
        return after !== -1 ? after : newExercises.findIndex((ex: any) => !canExerciseBeFinished(ex))
      })()
      const plannedKey = plannedIndex !== -1 ? normalizeExerciseName(newExercises[plannedIndex]?.name ?? "") : ""
      savePendingTransition({
        workoutId: transitionWorkoutId,
        from: toggledKey,
        planned: plannedKey,
        completedAt: loggedAt,
      })
      if (plannedKey) {
        const predicted = predictTransitionSeconds(loadTransitionSamples(), toggledKey, [plannedKey])
        if (predicted !== null && restSecondsToStart !== null) {
          restSecondsToStart = predicted
          transitionRest = { from: toggledKey, planned: plannedKey }
        }
      }
    }

    if (shouldAutoRest && shouldStartRest) {
      const restSeconds =
        restSecondsToStart ??
        exercises[targetExerciseIndex]?.restTime ??
        extractRestSeconds(exercises[targetExerciseIndex]?.notes)
      transitionRestRef.current = transitionRest
        ? {
            ...transitionRest,
            startedAtMs: loggedAt,
            candidatesKey: transitionRest.planned,
            userDeltaSeconds: 0,
          }
        : null
      await setRestStateAndPersist({
        exerciseIndex: targetExerciseIndex,
        setIndex,
        remainingSeconds: restSeconds,
      }, newExercises)
      scheduleRestNotification(restSeconds)
    }

    // Checking off a set clears any text-box selection so nothing stays
    // highlighted from the set the user just logged, and drops the keyboard. The
    // next set's weight is already prefilled from progression, so it is left
    // un-focused — selectable if the user chooses to change it, but rarely their
    // next move, so we don't force focus there. Only runs when a set was actually
    // completed (not un-checked) on the exercise currently on screen.
    const toggledSet = newExercises[targetExerciseIndex]?.sets?.[setIndex]
    if (toggledSet?.completed && targetExerciseIndex === currentExerciseIndex) {
      if (typeof document !== "undefined") {
        const active = document.activeElement as HTMLElement | null
        if (active && typeof active.blur === "function") active.blur()
      }
      setFocusedInput(null)
    }
    // Confirms the tap landed without the user having to look at the screen —
    // the whole point of a check button you hit with a bar still in your hands.
    if (toggledSet?.completed) haptic("logged")

    // Nothing left to rest for. Without this the timer lingers over a Finish
    // button counting down to a set that does not exist.
    if (workoutNowFinishable && restState) {
      await setRestStateAndPersist(null, newExercises)
    }

    // Clearing an exercise used to leave the user parked on a finished page,
    // having to swipe or hit the rail before they could log anything else.
    // Advance for them — but without the keyboard: rest has just started.
    if (
      toggledSet?.completed &&
      targetExerciseIndex === currentExerciseIndex &&
      !workoutNowFinishable &&
      canExerciseBeFinished(newExercises[targetExerciseIndex])
    ) {
      const nextIndex = newExercises.findIndex(
        (ex: any, idx: number) => idx > targetExerciseIndex && !canExerciseBeFinished(ex),
      )
      if (nextIndex !== -1) await setExerciseIndex(nextIndex)
    }
  }

  const rateExercise = async (exerciseIndex: number, rating: ExerciseRating) => {
    if (!session) return
    const newExercises = exercises.map((exercise: any, idx: number) => {
      if (idx !== exerciseIndex) return exercise
      return { ...exercise, rating: exercise.rating === rating ? null : rating }
    })
    exercisesRef.current = newExercises
    setExercises(newExercises)
    const updatedSession: WorkoutSession = { ...session, exercises: newExercises }
    sessionRef.current = updatedSession
    setSession(updatedSession)
    await saveSession(updatedSession)
  }

  // Reads the latest session/exercises via refs so it is safe to call from a
  // once-attached scrollend listener as well as from fresh render closures.
  const setExerciseIndex = async (nextIndex: number) => {
    const baseSession = sessionRef.current
    if (!baseSession) return
    if (nextIndex < 0 || nextIndex >= exercisesRef.current.length) return
    if (nextIndex === currentExerciseIndexRef.current) return

    const updatedSession: WorkoutSession = {
      ...baseSession,
      currentExerciseIndex: nextIndex,
    }
    sessionRef.current = updatedSession
    setSession(updatedSession)
    await saveSession(updatedSession)
    setValidationTrigger(0)
  }

  const canSaveToRoutine = useMemo(
    () => Boolean(session?.routineId && getRoutineById(session.routineId)),
    [session?.routineId],
  )

  // Apply a new exercise order coming from the reorder sheet.
  // Reordering moves whole exercise objects (with their logged sets) so no set
  // data is lost. The active exercise is tracked by id so it stays active.
  const applyReorder = async (orderedIds: string[], saveToRoutine: boolean) => {
    if (!session) return

    const byId = new Map<string, any>(exercises.map((exercise: any) => [exercise.id, exercise]))
    // Rebuild from the requested order, dropping unknown ids and appending any
    // exercise the sheet somehow omitted so nothing is ever lost.
    const seen = new Set<string>()
    const newExercises: any[] = []
    for (const id of orderedIds) {
      if (seen.has(id)) continue
      const exercise = byId.get(id)
      if (!exercise) continue
      seen.add(id)
      newExercises.push(exercise)
    }
    for (const exercise of exercises) {
      if (!seen.has(exercise.id)) newExercises.push(exercise)
    }

    if (newExercises.length !== exercises.length) {
      setIsReorderOpen(false)
      return
    }

    // Keep the active exercise active after the move.
    const activeId = exercises[currentExerciseIndex]?.id
    const remappedIndex = activeId ? newExercises.findIndex((e: any) => e.id === activeId) : -1
    const nextIndex = remappedIndex >= 0 ? remappedIndex : 0

    const orderChanged = newExercises.some((exercise: any, idx: number) => exercise.id !== exercises[idx]?.id)

    if (orderChanged) {
      setExercises(newExercises)
      const updatedSession: WorkoutSession = {
        ...session,
        exercises: newExercises,
        currentExerciseIndex: nextIndex,
      }
      setSession(updatedSession)
      await saveSession(updatedSession)
      // If the active exercise's index changed, the currentExerciseIndex effect
      // re-runs and smooth-scrolls the carousel to it (managing the programmatic
      // scroll guard itself). If the index is unchanged, the carousel is already
      // positioned correctly and the reordered pages just re-key in place.
      setValidationTrigger(0)
    }

    if (saveToRoutine && session.routineId) {
      const routine = getRoutineById(session.routineId)
      if (routine) {
        const normalize = (name: string) => name.toLowerCase().trim().replace(/\s+/g, " ")
        const remaining = [...routine.exercises]
        const reordered: typeof routine.exercises = []
        for (const exercise of newExercises) {
          let matchIdx = remaining.findIndex((r) => r.id === exercise.id)
          if (matchIdx === -1) {
            matchIdx = remaining.findIndex((r) => normalize(r.name) === normalize(exercise.name))
          }
          if (matchIdx >= 0) {
            reordered.push(remaining[matchIdx])
            remaining.splice(matchIdx, 1)
          }
        }
        // Keep any routine exercises that weren't part of this session at the end.
        reordered.push(...remaining)
        saveRoutine({ ...routine, exercises: reordered })
        toast.success("Order saved to routine")
      }
    }

    setIsReorderOpen(false)
  }

  const handleScroll = () => {
    const container = scrollContainerRef.current
    if (!container) return

    if (isOrientationChangingRef.current) return

    // A smooth scrollTo emits a stream of scroll events. Clearing the guard on
    // the first of them left the rest — and the scrollend that follows — being
    // read as a swipe. The guard is released by scrollend, or by the timeout in
    // the effect that set it.
    if (isScrollingProgrammatically.current) return

    if (scrollRafRef.current) return
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      const pageWidth = container.offsetWidth
      // Mid-relayout (e.g. an orientation flip) the container can briefly
      // report a 0 width and scrollLeft 0. Ignore those frames so a spurious
      // exercise index 0 is never written to the session.
      if (!pageWidth) return
      const nextIndex = Math.round(container.scrollLeft / pageWidth)
      // Optimistic: highlight the rail segment while the swipe is still moving.
      // Only for a real swipe — a relayout dragging the offset across pages must
      // not walk the header and rail through exercises the user never went to.
      if (userDrivenScrollRef.current && nextIndex !== uiExerciseIndex) {
        setUiExerciseIndex(nextIndex)
      }

      // Persist the index. Prefer the native scrollend event (handled by its own
      // listener); only fall back to the settle-debounce where scrollend is
      // unavailable (e.g. older iOS Safari).
      if (!("onscrollend" in window)) {
        if (scrollSettleTimeoutRef.current) {
          clearTimeout(scrollSettleTimeoutRef.current)
        }
        scrollSettleTimeoutRef.current = setTimeout(() => {
          const wasUserDriven = userDrivenScrollRef.current
          userDrivenScrollRef.current = false
          if (isOrientationChangingRef.current) return
          if (!wasUserDriven) {
            if (nextIndex !== currentExerciseIndexRef.current) {
              alignCarousel(currentExerciseIndexRef.current)
            }
            return
          }
          if (Math.abs(container.scrollLeft - nextIndex * pageWidth) > 2) return
          if (nextIndex !== currentExerciseIndexRef.current) {
            void setExerciseIndex(nextIndex)
          }
        }, 120)
      }
    })
  }

  const finishWorkout = async () => {
    if (!session) return
    if (isFinishing) return
    setIsFinishing(true)
    const cleanedExercises = exercises.map((exercise: any) => {
      const nonGhostSets = exercise.sets.filter((set: any) => !isGhostSet(set))
      const trimmedSets = canCutOffFinalSet({ ...exercise, sets: nonGhostSets })
        ? nonGhostSets.slice(0, -1)
        : nonGhostSets
      const allCompleted = trimmedSets.every((set: any) => set.completed && !isSetIncomplete(set))
      // The equipment in effect today (today-only, else standing), from the
      // cache the equipment chip keeps current. History stores the name only.
      const equipment = exercise?.name ? getCachedEquipment(exercise.name) : null
      return {
        ...exercise,
        ...(equipment ? { equipmentName: describeEquipment(equipment) } : {}),
        sets: trimmedSets,
        completed: allCompleted,
      }
    })
    const firstInvalidExerciseIndex = cleanedExercises.findIndex(
      (exercise: any) => !canExerciseBeFinished(exercise)
    )
    if (firstInvalidExerciseIndex !== -1) {
      if (firstInvalidExerciseIndex !== currentExerciseIndex) {
        const updatedSession: WorkoutSession = {
          ...session,
          currentExerciseIndex: firstInvalidExerciseIndex,
        }
        setSession(updatedSession)
        await saveSession(updatedSession)
      }
      setValidationTrigger(Date.now())
      setIsFinishing(false)
      return
    }
    const completedSets = cleanedExercises.reduce((total: number, ex: any) => {
      return total + ex.sets.filter((s: any) => isSetEligibleForStats(s)).length
    }, 0)

    const totalSets = cleanedExercises.reduce((total: number, ex: any) => total + ex.sets.length, 0)

    const totalVolume = cleanedExercises.reduce((vol: number, ex: any) => {
      return (
        vol +
        ex.sets.filter((s: any) => isSetEligibleForStats(s)).reduce((sum: number, set: any) => {
          return sum + (set.weight ?? 0) * (set.reps ?? 0)
        }, 0)
      )
    }, 0)

    const totalReps = cleanedExercises.reduce((reps: number, ex: any) => {
      return (
        reps +
        ex.sets
          .filter((s: any) => isSetEligibleForStats(s))
          .reduce((sum: number, set: any) => sum + (set.reps ?? 0), 0)
      )
    }, 0)

    const completedWorkoutId =
      session.workoutId ?? (isUuid(session.id) ? session.id : generateWorkoutId())
    const completedAtDate = new Date()
    const completedAt = completedAtDate.toISOString()
    const localDateForDisplay = new Date(completedAtDate)
    localDateForDisplay.setHours(12, 0, 0, 0)
    const sessionStartedAt = session.startedAt ?? completedAt
    const durationSeconds = Math.floor(
      (completedAtDate.getTime() - new Date(sessionStartedAt).getTime()) / 1000
    )
    const completedWorkout = {
      id: completedWorkoutId,
      name: routine.name,
      date: localDateForDisplay.toISOString(),
      startedAt: sessionStartedAt,
      endedAt: completedAt,
      duration: durationSeconds,
      durationUnit: "seconds" as const,
      ...(isDeload ? { deload: true } : {}),
      exercises: cleanedExercises.map((ex: any) => ({
        id: ex.id,
        name: ex.name,
        targetSets: ex.targetSets,
        targetReps: ex.targetReps,
        targetWeight: ex.targetWeight,
        restTime: ex.restTime,
        completed: ex.completed,
        rating: ex.rating ?? null,
        sets: ex.sets,
        previousPerformance: ex.previousPerformance,
      })),
      stats: {
        totalSets,
        completedSets,
        totalVolume,
        totalReps,
      },
    }

    try {
      await Promise.resolve(saveWorkout(completedWorkout))
    } catch (error) {
      console.error("Failed to save workout", error)
      toast.error("Couldn't save workout. Please try again.")
      setIsFinishing(false)
      return
    }

    try {
      if (userId) {
        const existingDraft = await getWorkoutDraft(completedWorkoutId)
        if (!existingDraft) {
          await createWorkoutDraft({
            workout_id: completedWorkoutId,
            user_id: userId,
            started_at: session.startedAt,
            routine_id: routine.id,
            routine_name: routine.name,
            gym,
          })
        }
        const exerciseRatings: Record<string, ExerciseRating> = {}
        const exerciseEquipment: Record<string, string> = {}
        cleanedExercises.forEach((exercise: any) => {
          const exId = exercise?.id || exercise?.name
          if (exId) exerciseRatings[exId] = exercise.rating ?? null
          if (exId && exercise.equipmentName) exerciseEquipment[exId] = exercise.equipmentName
        })
        await updateWorkoutDraft(completedWorkoutId, {
          completed_at: completedAt,
          routine_id: routine.id,
          routine_name: routine.name,
          gym,
          exercise_ratings: exerciseRatings,
          ...(Object.keys(exerciseEquipment).length > 0 ? { exercise_equipment: exerciseEquipment } : {}),
        })
        await markWorkoutPending(completedWorkoutId)
        const allSetDrafts: WorkoutSetDraft[] = []
        cleanedExercises.forEach((exercise: any) => {
          if (!exercise?.sets) return
          exercise.sets.forEach((set: any, idx: number) => {
            if (!set?.id) return
            allSetDrafts.push({
              set_id: set.id,
              workout_id: completedWorkoutId,
              exercise_id: exercise.id,
              exercise_name: exercise.name,
              set_index: idx,
              reps: set.reps ?? null,
              weight: set.weight ?? null,
              completed: Boolean(set.completed),
              updated_at_client: Date.now(),
            })
          })
        })
        await upsertAllSets(completedWorkoutId, allSetDrafts)
        setSyncState("syncing")
        void attemptWorkoutSync({ workoutId: completedWorkoutId }).then((result) => {
          setSyncState(result.status)
          if (result.status === "synced") {
            setLastSyncedAt(result.syncedAt ?? new Date().toISOString())
          }
        })
      }
    } catch (error) {
      console.warn("Workout commit failed", error)
      void markWorkoutError(completedWorkoutId, "Commit failed")
      setSyncState("error")
    }

    if (session) {
      const completedSession: WorkoutSession = {
        ...session,
        status: "completed",
        endedAt: completedAt,
        activeDurationSeconds: 0,
        restTimer: undefined,
        exercises: cleanedExercises,
      }
      void saveSession(completedSession)
    }

    deleteSetsForSession(session.id)
    deleteSession(session.id)
    saveCurrentSessionId(null)
    clearActiveWorkoutRoute()
    setSession(null)
    setValidationTrigger(0)
    router.push(`/workout-summary?workoutId=${completedWorkoutId}`)
  }

  const handleExit = async () => {
    if (session?.status === "in_progress") {
      const updatedSession: WorkoutSession = {
        ...session,
        status: "paused",
      }

      setSession(updatedSession)
      await saveSession(updatedSession)
    }
    // The user chose to leave the session screen, so home is now where they
    // are. Drop the breadcrumb so a cold start lands on home rather than
    // yanking them back into the workout.
    clearActiveWorkoutRoute()
    router.push("/")
  }


  const pauseSession = async () => {
    const baseSession = sessionRef.current
    if (baseSession?.status !== "in_progress") return
    const persistedRestTimer = baseSession.restTimer ?? restState ?? undefined
    const updatedSession: WorkoutSession = {
      ...baseSession,
      status: "paused",
      restTimer: persistedRestTimer,
      exercises: exercisesRef.current.length > 0 ? exercisesRef.current : baseSession.exercises,
    }
    setSession(updatedSession)
    await saveSession(updatedSession)
  }

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void pauseSession()
      }
    }
    const handlePageHide = () => {
      void pauseSession()
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("pagehide", handlePageHide)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("pagehide", handlePageHide)
    }
  }, [session?.id, session?.status, restState])


  // Plate settings are remembered per exercise, on this device and in the
  // account when signed in.
  const setPlatesShown = (shown: boolean) => {
    setShowPlateCalc(shown)
    if (currentExercise?.name) localStorage.setItem(`plate_viz_${currentExercise.name}`, JSON.stringify(shown))
  }

  const changePlateMode = (mode: "per-side" | "total") => {
    setPlateDisplayMode(mode)
    if (!currentExercise?.name) return
    localStorage.setItem(`plate_mode_${currentExercise.name}`, mode)
    if (userId) void saveExerciseSettings(userId, currentExercise.name, { plateDisplayMode: mode })
  }

  const changeBarWeight = (value: number) => {
    setPlateStartingWeight(value)
    if (!currentExercise?.name) return
    localStorage.setItem(`plate_start_${currentExercise.name}`, String(value))
    if (userId) void saveExerciseSettings(userId, currentExercise.name, { barWeight: value })
  }

  const changeLayout = (next: ClusterLayout) => {
    haptic("tap")
    if (listKey) {
      setLayoutPicks((prev) => ({ ...prev, [listKey]: next }))
      return
    }
    setLayout(next)
    localStorage.setItem(LAYOUT_KEY, next)
  }

  const handleSetFieldFocus = (setId: string, field: "reps" | "weight") => {
    setEditingSetId(setId)
    setEditingField(field)
    editingSetIdRef.current = setId
    editingFieldRef.current = field
  }

  const handleSetFieldBlur = (setId: string, field: "reps" | "weight") => {
    if (editingSetId === setId && editingField === field) {
      setEditingSetId(null)
      setEditingField(null)
    }
    if (editingSetIdRef.current === setId && editingFieldRef.current === field) {
      editingSetIdRef.current = null
      editingFieldRef.current = null
    }
  }

  const handleInputAutoSelect = (event: React.FocusEvent<HTMLInputElement>) => {
    const target = event.currentTarget
    window.setTimeout(() => {
      try {
        target.select()
      } catch {
        // ignore selection errors
      }
    }, 0)
  }

  // Stable prop identities for the memoized exercise pages. The heavy data
  // handlers close over session/exercises, so they are wrapped through a "latest
  // handlers" ref: the wrapper identity is stable (empty deps), but it always
  // dispatches to the freshest handler — no stale closures, no touched internals.
  const exercisePageHandlersRef = useRef({
    updateSetDataForExercise,
    handleSetFieldFocus,
    handleSetFieldBlur,
    handleInputAutoSelect,
    completeSet,
    rateExercise,
    endExerciseHere,
    restoreTrimmedSets,
    addSet,
    setExerciseIndex,
  })
  exercisePageHandlersRef.current = {
    updateSetDataForExercise,
    handleSetFieldFocus,
    handleSetFieldBlur,
    handleInputAutoSelect,
    completeSet,
    rateExercise,
    endExerciseHere,
    restoreTrimmedSets,
    addSet,
    setExerciseIndex,
  }
  const stableUpdateSetData = useCallback(
    (
      i: number,
      s: number,
      f: "reps" | "weight",
      v: number | null,
      also?: Partial<Record<"reps" | "weight", number | null>>,
    ) => exercisePageHandlersRef.current.updateSetDataForExercise(i, s, f, v, also),
    [],
  )
  const stableSetFieldFocus = useCallback(
    (id: string, f: "reps" | "weight") => exercisePageHandlersRef.current.handleSetFieldFocus(id, f),
    [],
  )
  const stableSetFieldBlur = useCallback(
    (id: string, f: "reps" | "weight") => exercisePageHandlersRef.current.handleSetFieldBlur(id, f),
    [],
  )
  const stableInputAutoSelect = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => exercisePageHandlersRef.current.handleInputAutoSelect(e),
    [],
  )
  const stableCompleteSet = useCallback(
    (s: number, o?: { startRest?: boolean; exerciseIndex?: number }) =>
      exercisePageHandlersRef.current.completeSet(s, o),
    [],
  )
  const stableRateExercise = useCallback(
    (i: number, r: ExerciseRating) => exercisePageHandlersRef.current.rateExercise(i, r),
    [],
  )
  const stableEndExerciseHere = useCallback(
    (i: number) => exercisePageHandlersRef.current.endExerciseHere(i),
    [],
  )
  const stableRestoreTrimmedSets = useCallback(
    (i: number) => exercisePageHandlersRef.current.restoreTrimmedSets(i),
    [],
  )
  const stableAddSet = useCallback((i: number) => exercisePageHandlersRef.current.addSet(i), [])
  const stableSetExerciseIndex = useCallback(
    (i: number) => void exercisePageHandlersRef.current.setExerciseIndex(i),
    [],
  )
  const registerWeightRef = useCallback((setId: string, node: HTMLInputElement | null) => {
    if (node) weightInputRefs.current.set(setId, node)
    else weightInputRefs.current.delete(setId)
  }, [])
  const registerRepsRef = useCallback((setId: string, node: HTMLInputElement | null) => {
    if (node) repsInputRefs.current.set(setId, node)
    else repsInputRefs.current.delete(setId)
  }, [])
  // Lets a set row hand focus to its sibling field (weight -> reps on Enter)
  // without the ref maps leaking out of the parent.
  const focusSetField = useCallback((setId: string, field: "reps" | "weight") => {
    const node =
      field === "weight" ? weightInputRefs.current.get(setId) : repsInputRefs.current.get(setId)
    if (!node) return
    try {
      node.focus()
      node.select()
    } catch {
      // ignore focus errors
    }
  }, [])
  const setFieldHandlers = useMemo<SetFieldHandlers>(
    () => ({
      updateSetData: stableUpdateSetData,
      onFieldFocus: (setId, field) => {
        stableSetFieldFocus(setId, field)
        setSelectedField(field)
      },
      onFieldBlur: stableSetFieldBlur,
      onAutoSelect: stableInputAutoSelect,
      setFocusedInput,
      setRepCapErrors,
      setValidationTrigger,
      completeSet: stableCompleteSet,
      registerWeightRef,
      registerRepsRef,
      focusSetField,
    }),
    [
      stableUpdateSetData,
      stableSetFieldFocus,
      stableSetFieldBlur,
      stableInputAutoSelect,
      stableCompleteSet,
      registerWeightRef,
      registerRepsRef,
      focusSetField,
    ],
  )

  // The same sets last time. Reading them parses the whole workout history, so
  // it happens when the exercises or their set counts change, not per render.
  const setShape = exercises.map((exercise) => `${exercise.id}:${exercise.name}:${exercise.sets.length}`).join("|")
  const lastSetsByExercise = useMemo(() => {
    const map = new Map<string, Array<LastSet | null>>()
    exercises.forEach((exercise) => {
      map.set(
        exercise.id,
        exercise.sets.map((_: unknown, index: number) =>
          getMostRecentCompletedSetPerformance(exercise.name, index, session?.id),
        ),
      )
    })
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setShape, session?.id])

  const progress: ProgressExercise[] = exercises.map((exercise) => {
    const lastSets = lastSetsByExercise.get(exercise.id) ?? NO_LAST_SETS
    const maxVolume = maxSetVolumeByExercise.get(normalizeExerciseName(exercise.name)) ?? 0
    return {
      id: exercise.id,
      label: getExerciseLabel(exercise.name),
      sets: exercise.sets.map((set: any, index: number) => ({
        id: set.id ?? `${exercise.id}-${index}`,
        done: Boolean(set.completed),
        beat: Boolean(set.completed && compareSet(set, lastSets[index] ?? null, maxVolume)?.beat),
      })),
    }
  })
  const plannedSets = progress.reduce((sum, exercise) => sum + exercise.sets.length, 0)
  const setsLeft = progress.reduce((sum, exercise) => sum + exercise.sets.filter((set) => !set.done).length, 0)
  const timeLeft = minutesLeft({
    setsLeft,
    totalSets: plannedSets,
    averageSecondsPerSet,
    plannedTime: routine.estimatedTime,
  })

  // The timer dial needs to know how long this rest was, and the session only
  // stores what is left. Longest seen since rest began: adding time refills
  // the dial, taking time off drops it.
  restTotalRef.current = isResting ? Math.max(restTotalRef.current, restState?.remainingSeconds ?? 0) : 0
  const rest: RestClock | null = isResting
    ? { remaining: restRemainingSeconds, total: restTotalRef.current }
    : null

  const currentName: string | undefined = currentExercise?.name
  const refreshMachine = useCallback(() => setMachineVersion((version) => version + 1), [])
  // Which machine this is today, from the account. It decides the weight step
  // and whether there are plates, and it is saved with the workout.
  useEffect(() => {
    if (!currentName) return
    let cancelled = false
    void loadActiveEquipment(currentName).then(() => {
      if (!cancelled) refreshMachine()
    })
    return () => {
      cancelled = true
    }
  }, [currentName, refreshMachine])
  const weightStep = useMemo(
    () => getWeightStepForExercise(currentName ?? ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentName, machineVersion],
  )
  // A pin-selected stack has no plates to count.
  const isWeightStack = useMemo(
    () => (currentName ? usesWeightStack(getCachedEquipment(currentName)) : false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentName, machineVersion],
  )
  const stagePlates = (() => {
    if (!showPlateCalc || isWeightStack || uiExerciseIndex !== currentExerciseIndex) return null
    const weight = currentExercise?.sets?.[firstIncompleteIndex]?.weight
    if (typeof weight !== "number") return null
    return calculatePlates(weight, plateStartingWeight, plateDisplayMode, getMaxPlateForExercise(currentExercise.name))
  })()

  const coachNotes = currentName ? [...coachWorkoutNotes, ...notesForExerciseAtGym(currentName)] : coachWorkoutNotes

  // Finishing an exercise moves straight on to the next, so the question about
  // how it felt follows you there and is asked while you rest.
  const ratingIndex = (() => {
    if (isResting && restState && exercises[restState.exerciseIndex]?.completed) return restState.exerciseIndex
    return currentExercise?.completed ? currentExerciseIndex : -1
  })()
  const ratingLabel = ratingIndex === -1 ? "" : getExerciseLabel(exercises[ratingIndex].name)
  const ratingValue: ExerciseRating = ratingIndex === -1 ? null : (exercises[ratingIndex].rating ?? null)
  const ratingTarget = useMemo<RatingTarget | null>(
    () => (ratingIndex === -1 ? null : { exerciseIndex: ratingIndex, label: ratingLabel, rating: ratingValue }),
    [ratingIndex, ratingLabel, ratingValue],
  )

  const listRows = (currentExercise?.sets?.length ?? 0) + (ratingIndex === -1 ? 0 : 1)
  const pose = useMemo(
    () => (stageSize ? clusterPose({ layout: shownLayout, resting: isResting, rows: listRows, finished: isExerciseDone, ...stageSize }) : null),
    [shownLayout, isResting, listRows, isExerciseDone, stageSize],
  )

  const nextIndexInOrder = currentExerciseIndex + 1 < exercises.length ? currentExerciseIndex + 1 : -1
  const nextLabel = nextIndexInOrder === -1 ? "" : getExerciseLabel(exercises[nextIndexInOrder].name)
  const nextExercise = useMemo(
    () => (nextIndexInOrder === -1 ? null : { index: nextIndexInOrder, label: nextLabel }),
    [nextIndexInOrder, nextLabel],
  )

  // Every exercise starts on its weight.
  useEffect(() => {
    setSelectedField("weight")
  }, [currentExerciseIndex])

  // The gauges are laid out to the space the pager really has: notes, a small
  // screen and an unfolded one all change it.
  useIsomorphicLayoutEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = container
      if (!width || !height) return
      setStageSize((prev) => (prev?.width === width && prev.height === height ? prev : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [isPagerReady])

  // Keyboard accessory bar. The iOS number pad has no return key, so every
  // Enter shortcut on the set row never exists on the phone: changing a number
  // meant tap, type, tap away to drop the keyboard, hunt for the check. While
  // a set field is focused the bar sits on the visual viewport's bottom edge —
  // above the keypad — with the step the field wants, NEXT and LOG SET.
  const editingSet = (() => {
    if (!editingSetId || !editingField) return null
    for (let exerciseIndex = 0; exerciseIndex < exercises.length; exerciseIndex += 1) {
      const sets: any[] = exercises[exerciseIndex].sets ?? []
      const setIndex = sets.findIndex((set: any) => set.id === editingSetId)
      if (setIndex === -1) continue
      const set = sets[setIndex]
      const nextTarget: { setId: string; field: "reps" | "weight" } | null =
        editingField === "weight"
          ? { setId: set.id, field: "reps" }
          : shownLayout === "sets" && sets[setIndex + 1]?.id
            ? // Only the list shows more than one set at a time.
              { setId: sets[setIndex + 1].id, field: "weight" }
            : null
      return { exerciseIndex, setIndex, set, nextTarget }
    }
    return null
  })()

  const blurActiveInput = () => {
    if (typeof document === "undefined") return
    const active = document.activeElement as HTMLElement | null
    if (active && typeof active.blur === "function") active.blur()
    setFocusedInput(null)
  }

  const stepEditingField = (delta: number) => {
    if (!editingSet || !editingField) return
    const { exerciseIndex, setIndex, set } = editingSet
    haptic("tap")
    if (editingField === "weight") {
      const base = typeof set.weight === "number" ? set.weight : 0
      void updateSetDataForExercise(exerciseIndex, setIndex, "weight", Math.max(0, base + delta))
      return
    }
    const base = typeof set.reps === "number" ? set.reps : 0
    const next = Math.min(REP_MAX, Math.max(REP_MIN, base + delta))
    setRepCapErrors((prev) => ({ ...prev, [set.id]: false }))
    void updateSetDataForExercise(exerciseIndex, setIndex, "reps", next)
  }

  const advanceFromEditingField = () => {
    if (!editingSet) return
    if (editingSet.nextTarget) {
      focusSetField(editingSet.nextTarget.setId, editingSet.nextTarget.field)
      return
    }
    blurActiveInput()
  }

  const logEditingSet = () => {
    if (!editingSet) return
    const { exerciseIndex, setIndex, set } = editingSet
    if (set.completed) {
      blurActiveInput()
      return
    }
    if (isSetIncomplete(set) || repCapErrors[set.id]) {
      setValidationTrigger(Date.now())
      return
    }
    const isCurrent = exerciseIndex === currentExerciseIndex && setIndex === currentSetIndex
    void completeSet(setIndex, { exerciseIndex, startRest: isCurrent })
  }

  const openExercisePage = useCallback(
    (name: string) => {
      router.push(`/exercise/${encodeURIComponent(name)}?from=session`)
    },
    [router],
  )

  if (!isPagerReady) {
    return (
      <div
        className="min-h-screen"
        style={{
          background: "var(--background)",
        }}
      />
    )
  }

  const stageIndex = Math.min(uiExerciseIndex, exercises.length - 1)
  const stageExercise = exercises[stageIndex]
  const stageMaxVolume = maxSetVolumeByExercise.get(normalizeExerciseName(stageExercise.name)) ?? 0

  // What the main button does next, in the order a workout runs.
  const openSet = firstIncompleteIndex === -1 ? null : currentExercise.sets[firstIncompleteIndex]
  const nextOpenIndex = (() => {
    const isOpen = (exercise: any) => !canExerciseBeFinished(exercise)
    const after = exercises.findIndex((exercise, index) => index > currentExerciseIndex && isOpen(exercise))
    return after !== -1 ? after : exercises.findIndex((exercise, index) => index !== currentExerciseIndex && isOpen(exercise))
  })()
  const action: { label: string; quiet: boolean; run: () => void } = isResting
    ? {
        label: "Skip rest",
        quiet: true,
        run: () => {
          haptic("tap")
          void setRestStateAndPersist(null)
        },
      }
    : openSet
      ? {
          label: isSetIncomplete(openSet) ? "Log set" : `Log ${openSet.weight} × ${openSet.reps}`,
          quiet: false,
          run: () => {
            if (isSetIncomplete(openSet) || repCapErrors[openSet.id]) {
              const field = isMissingWeight(openSet.weight) ? "weight" : "reps"
              setValidationTrigger(Date.now())
              setSelectedField(field)
              if (openSet.id) focusSetField(openSet.id, field)
              return
            }
            lastLoggedAtRef.current = Date.now()
            setValidationTrigger(0)
            void completeSet(firstIncompleteIndex, { exerciseIndex: currentExerciseIndex, startRest: true })
          },
        }
      : canFinishWorkout || nextOpenIndex === -1
        ? { label: "Finish workout", quiet: false, run: () => void finishWorkout() }
        : { label: "Next exercise", quiet: false, run: () => void setExerciseIndex(nextOpenIndex) }

  // Logging turns this button into the next thing under the same thumb: Skip,
  // or on the last set Finish. A bounced tap must not land on that, nor undo
  // the log it follows.
  const runAction = () => {
    if (Date.now() - lastLoggedAtRef.current < 350) return
    action.run()
  }

  const stepSelectedField = (direction: 1 | -1) => {
    if (isResting) {
      adjustRest(direction * REST_ADJUST_SECONDS)
      return
    }
    // Through the ref: a held button steps faster than React re-renders.
    const set = exercisesRef.current[currentExerciseIndex]?.sets?.[firstIncompleteIndex]
    if (!set) return
    haptic("tap")
    const base = typeof set[selectedField] === "number" ? set[selectedField] : 0
    if (selectedField === "weight") {
      void updateSetDataForExercise(
        currentExerciseIndex,
        firstIncompleteIndex,
        "weight",
        Math.max(0, base + direction * weightStep.step),
      )
      return
    }
    if (repCapErrors[set.id]) setRepCapErrors((prev) => ({ ...prev, [set.id]: false }))
    void updateSetDataForExercise(
      currentExerciseIndex,
      firstIncompleteIndex,
      "reps",
      Math.min(REP_MAX, Math.max(REP_MIN, base + direction)),
    )
  }

  const selectedValue = openSet?.[selectedField]
  const trimmedCount = Array.isArray(currentExercise.trimmedSets) ? currentExercise.trimmedSets.length : 0
  const setActions =
    trimmedCount > 0
      ? [
          {
            label: `Bring back ${trimmedCount} ${plural(trimmedCount, "set", "sets")}`,
            onClick: () => void restoreTrimmedSets(currentExerciseIndex),
          },
        ]
      : [
          { label: "Add set", onClick: () => void addSet(currentExerciseIndex) },
          ...(openSet
            ? [
                {
                  label: currentExercise.sets.some((set: any) => set.completed) ? "End exercise here" : "Skip exercise",
                  onClick: () => void endExerciseHere(currentExerciseIndex),
                },
              ]
            : []),
        ]

  return (
    <main
      className="cluster-shell flex flex-col relative overflow-hidden"
      style={{
        height: "var(--app-vh)",
        background: "#000",
        color: "#fff",
      }}
    >
      <header
        style={{
          flexShrink: 0,
          // viewport-fit=cover means the page paints under the status bar, so
          // the header has to clear the Dynamic Island itself.
          padding:
            "calc(10px + env(safe-area-inset-top, 0px)) calc(20px + env(safe-area-inset-right, 0px)) 0 calc(20px + env(safe-area-inset-left, 0px))",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <button
            type="button"
            onClick={handleExit}
            aria-label="Exit workout"
            className="cluster-round"
            style={{ width: 44, height: 44 }}
          >
            <BackIcon size={22} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            onClick={() => setShowSoFar((value) => !value)}
            data-testid="workout-readout"
            style={{
              minHeight: 44,
              minWidth: 0,
              padding: "0 8px",
              background: "transparent",
              border: "none",
              color: "#fff",
              fontSize: 17,
              fontWeight: 500,
              whiteSpace: "nowrap",
              cursor: "pointer",
            }}
          >
            {showSoFar ? (
              <>
                {session?.startedAt ? (
                  <SessionClock
                    startedAt={session.startedAt}
                    render={(formatted) => <span style={{ fontVariantNumeric: "tabular-nums" }}>{formatted} in</span>}
                  />
                ) : null}
                <span style={{ marginLeft: 8, fontWeight: 400, color: "var(--ink-70)" }}>
                  {formatVolumeK(totalVolume)} lb lifted
                </span>
              </>
            ) : setsLeft === 0 ? (
              "All sets done"
            ) : (
              <>
                {setsLeft} {plural(setsLeft, "set", "sets")}
                {timeLeft !== null ? (
                  <span style={{ marginLeft: 8, fontWeight: 400, color: "var(--ink-70)" }}>{timeLeft} min left</span>
                ) : (
                  " left"
                )}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!canFinishWorkout) return
              void finishWorkout()
            }}
            disabled={!canFinishWorkout}
            className="cluster-pill"
            style={{ flexShrink: 0 }}
          >
            Finish
          </button>
        </div>

        <WorkoutProgressBar
          exercises={progress}
          currentIndex={stageIndex}
          onSelect={(index) => void setExerciseIndex(index)}
        />

        {/* The session's notes, then this exercise's. Out here rather than on
            the page, so the gauges simply take the height that is left. */}
        {coachNotes.length > 0 ? (
          <CoachNoteList
            tile
            notes={coachNotes}
            onDismiss={dismissNoteAtGym}
            style={{ maxHeight: 116, overflowY: "auto", marginBottom: 10 }}
          />
        ) : null}
      </header>

      {/* Inside the safe area: some displays put the status icons down one side. */}
      <div
        style={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          marginLeft: "env(safe-area-inset-left, 0px)",
          marginRight: "env(safe-area-inset-right, 0px)",
        }}
      >
        {pose ? (
          <ClusterStage
            exercise={stageExercise}
            lastSets={lastSetsByExercise.get(stageExercise.id) ?? NO_LAST_SETS}
            maxSetVolume={stageMaxVolume}
            pose={pose}
            selectedField={selectedField}
            focusedInput={focusedInput}
            rest={rest}
            plates={stagePlates}
            platesNote={plateDisplayMode === "per-side" ? "per side" : "total"}
          />
        ) : null}
        <div
          ref={scrollContainerRef}
          data-testid="exercise-pager"
          onScroll={handleScroll}
          className="flex overflow-x-auto overflow-y-hidden"
          style={{
            position: "relative",
            height: "100%",
            scrollSnapType: "x mandatory",
            scrollBehavior: "smooth",
            scrollbarWidth: "none",
            WebkitOverflowScrolling: "touch",
          }}
        >
          {pose
            ? exercises.map((exercise: any, exerciseIndex: number) => (
                <ClusterExercisePage
                  key={exercise.id}
                  exercise={exercise}
                  label={getExerciseLabel(exercise.name)}
                  exerciseIndex={exerciseIndex}
                  currentExerciseIndex={currentExerciseIndex}
                  isDeload={isDeload}
                  layout={shownLayout}
                  pose={pose}
                  isResting={isResting}
                  selectedField={selectedField}
                  onSelectField={setSelectedField}
                  focusedInput={focusedInput}
                  validationTrigger={validationTrigger}
                  repCapErrors={repCapErrors}
                  lastSets={lastSetsByExercise.get(exercise.id) ?? NO_LAST_SETS}
                  maxSetVolume={maxSetVolumeByExercise.get(normalizeExerciseName(exercise.name)) ?? 0}
                  weightStep={weightStep.step}
                  isCalibrating={isCalibrating(exercise.name, capeContext)}
                  ratingTarget={ratingTarget}
                  nextExercise={exerciseIndex === currentExerciseIndex ? nextExercise : null}
                  handlers={setFieldHandlers}
                  onSelectExercise={stableSetExerciseIndex}
                  rateExercise={stableRateExercise}
                  endExerciseHere={stableEndExerciseHere}
                  restoreTrimmedSets={stableRestoreTrimmedSets}
                  addSet={stableAddSet}
                  onOpenExercise={openExercisePage}
                />
              ))
            : null}
        </div>
      </div>

      <footer
        style={{
          position: "relative",
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          width: "100%",
          maxWidth: 560,
          margin: "0 auto",
          padding:
            "8px calc(20px + env(safe-area-inset-right, 0px)) max(16px, env(safe-area-inset-bottom, 0px)) calc(20px + env(safe-area-inset-left, 0px))",
        }}
      >
        <ClusterToolbar
          layout={shownLayout}
          onLayoutChange={changeLayout}
          onReorder={exercises.length > 1 ? () => setIsReorderOpen(true) : undefined}
          onOptions={() => setIsOptionsOpen(true)}
        />
        <ClusterActions
          label={action.label}
          quiet={action.quiet}
          onAction={runAction}
          onStep={stepSelectedField}
          canDecrease={
            isResting ? restRemainingSeconds > 5 : Boolean(openSet) && (selectedValue ?? 0) > (selectedField === "reps" ? REP_MIN : 0)
          }
          canIncrease={isResting || (Boolean(openSet) && !(selectedField === "reps" && (selectedValue ?? 0) >= REP_MAX))}
          steps={
            isResting
              ? { kind: "rest", decrease: `−${REST_ADJUST_SECONDS}`, increase: `+${REST_ADJUST_SECONDS}` }
              : selectedField === "weight"
                ? {
                    kind: "value",
                    decrease: `Decrease weight by ${weightStep.step} pounds`,
                    increase: `Increase weight by ${weightStep.step} pounds`,
                  }
                : { kind: "value", decrease: "Decrease reps by 1", increase: "Increase reps by 1" }
          }
        />
      </footer>

      {/* The dial is decorative, so the countdown is also here as text. Not a
          live region: a number read out every second would drown the workout. */}
      {rest ? (
        <span role="timer" aria-label="Rest left" className="sr-only">
          {formatClock(rest.remaining)}
        </span>
      ) : null}

      {editingSet && editingField ? (
        <SetKeyboardBar
          field={editingField}
          weightStep={getWeightStepForExercise(exercises[editingSet.exerciseIndex].name).step}
          isLogged={Boolean(editingSet.set.completed)}
          canLog={!isSetIncomplete(editingSet.set) && !repCapErrors[editingSet.set.id]}
          hasNext={editingSet.nextTarget !== null}
          onStep={stepEditingField}
          onNext={advanceFromEditingField}
          onLog={logEditingSet}
        />
      ) : null}

      <ExerciseOptionsSheet
        open={isOptionsOpen}
        onOpenChange={setIsOptionsOpen}
        exerciseName={currentExercise.name}
        label={getExerciseLabel(currentExercise.name)}
        seat={isMachineExercise(currentExercise.name) ? (currentExercise.machineSettings?.seat ?? "") : undefined}
        onSeatChange={(value) => void updateExerciseMachineSetting(currentExerciseIndex, "seat", value)}
        weightStep={weightStep}
        onWeightStepChange={(step) => {
          saveWeightStep(currentExercise.name, step)
          refreshMachine()
        }}
        onEquipmentChange={refreshMachine}
        plates={
          isWeightStack
            ? null
            : {
                shown: showPlateCalc,
                onShownChange: setPlatesShown,
                mode: plateDisplayMode,
                onModeChange: changePlateMode,
                barWeight: plateStartingWeight,
                onBarWeightChange: changeBarWeight,
              }
        }
        setActions={setActions}
      />

      <ReorderExercisesSheet
        open={isReorderOpen}
        onOpenChange={setIsReorderOpen}
        exercises={exercises}
        currentExerciseId={exercises[currentExerciseIndex]?.id}
        getLabel={getExerciseLabel}
        canSaveToRoutine={canSaveToRoutine}
        onApply={applyReorder}
      />
    </main>
  )
}
