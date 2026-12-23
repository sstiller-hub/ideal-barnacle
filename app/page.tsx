"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { getWorkoutHistory, normalizeExerciseName as normalizeStoredExerciseName, type CompletedWorkout } from "@/lib/workout-storage"
import { getRoutines } from "@/lib/routine-storage"
import {
  deleteSession,
  deleteSetsForSession,
  getCurrentInProgressSession,
  saveCurrentSessionId,
  type WorkoutSession,
} from "@/lib/autosave-workout-storage"
import { clearActiveWorkoutRoute, getActiveWorkoutRoute } from "@/lib/active-workout-route"
import { deleteWorkoutDraft } from "@/lib/workout-draft-storage"
import { abandonActiveSessions } from "@/lib/supabase-session-sync"
import { GROWTH_V2_ROUTINES, GROWTH_V2_WEEKLY } from "@/lib/growth-v2-plan"
import {
  getScheduledWorkoutForDate,
  removeScheduledWorkout,
  runUpper1WednesdayMigration,
  setRestDay,
  setScheduledWorkout,
  type ScheduledWorkout,
} from "@/lib/schedule-storage"
import {
  clearScheduleOverride,
  getScheduleOverrideForDate,
  setScheduleOverride,
  type ScheduleOverrideResult,
} from "@/lib/supabase-schedule-overrides"
import { deriveWorkoutType } from "@/lib/workout-type"
import { topSetWithContext } from "@/lib/top-set"
import { computeWeekOverWeek, computeWeeklyPace } from "@/lib/workout-analytics"
import { supabase } from "@/lib/supabase"
import { isSetEligibleForStats, isSetIncomplete } from "@/lib/set-validation"
import { getPrExcludedExercises } from "@/lib/pr-exclusions"
import { Check } from "lucide-react"
import {
  beatenExercises,
  buildDaySummaries,
  getDateKey,
  leadingBlankCount,
  liftSessions,
  recentWeeks,
  scheduledSessionsInWeek,
  startOfDay,
  startOfWeek,
  summariseMonth,
} from "@/lib/home-calendar"
import {
  bestFace,
  dayFace,
  formatMinutes,
  formatVolume,
  monthFace,
  splitRoutineName,
  weekFace,
  WEEKS_SHOWN,
  type HomeFace,
  type SetMark,
} from "@/lib/home-faces"
import { targetForSet } from "@/lib/set-comparison"
import { HomeScreen, type HomeFaceView, type HomeRow, type MonthDay } from "@/components/home/home-screen"
import { PlanSheet } from "@/components/home/plan-sheet"
import { plural } from "@/lib/utils"
import { useWorkoutAlerts } from "@/hooks/useWorkoutAlerts"
import WorkoutAlertsSheet from "@/components/workout-alerts-sheet"
import { CoachNoteList } from "@/components/coach-note-card"
import { useCoachNotes } from "@/hooks/useCoachNotes"
import { useDeloadWeek } from "@/hooks/useDeloadWeek"
import { runExerciseRenameMigration } from "@/lib/exercise-rename-migration"

// "today", "yesterday", "5 days ago", "3 weeks ago". Counts calendar days, so
// last night's workout is yesterday's this morning.
function relativeDate(dateStr: string): string {
  const days = Math.round((startOfDay(new Date()).getTime() - startOfDay(new Date(dateStr)).getTime()) / 86400000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 7) return `${days} days ago`
  if (days < 30) return `${Math.floor(days / 7)} ${plural(Math.floor(days / 7), "week", "weeks")} ago`
  return `${Math.floor(days / 30)} ${plural(Math.floor(days / 30), "month", "months")} ago`
}

const shortDate = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric" })

// Duration a completed workout took, in seconds. Prefer the stored `duration`
// field; fall back to endedAt − startedAt for older records that predate it.
function getWorkoutDurationSeconds(workout: CompletedWorkout): number | null {
  if (typeof workout.duration === "number" && workout.duration > 0) return workout.duration
  if (workout.startedAt && workout.endedAt) {
    const secs = Math.floor(
      (new Date(workout.endedAt).getTime() - new Date(workout.startedAt).getTime()) / 1000
    )
    return secs > 0 ? secs : null
  }
  return null
}

// The clock window a completed workout ran, e.g. "4:47 PM – 6:07 PM". Mirrors
// the range shown on the workout summary. Null when either endpoint is missing.
function formatWorkoutTimeRange(workout: CompletedWorkout): string | null {
  if (!workout.startedAt || !workout.endedAt) return null
  const format = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  return `${format(workout.startedAt)} – ${format(workout.endedAt)}`
}

type WorkoutRoutine = {
  id: string
  name: string
  exercises: any[]
}

type PersonalRecord = {
  name: string
  weight: number
  reps: number
  workoutId?: string
  workoutName?: string
  achievedAt?: string
  trendPct: number | null
  chartData: number[]
}

type WeeklySummary = {
  volumeLb: number
  sessions: number
  wowPercent: number
  previousVolumeLb: number
}

type LastWorkoutSummary = {
  id: string
  name: string
  performedAt: string
  totalVolumeLb: number
  prCount: number
}

type WorkoutPrEvent = {
  id: string
  exercise_name: string
  pr_type: "e1rm" | "volume" | "weight_for_reps"
  value: number
  previous_value: number | null
}

type DayState = "scheduled" | "rest" | "completed" | "activeSession"

// Workouts whose stored total_volume_lb is 0/null may simply have failed the
// analytics pass at commit time (e.g. a large history query aborted before the
// volume write). Their sets are still in the DB, so we re-run analytics once to
// repair the stored value. This set prevents re-hitting the endpoint for the
// same workout on every focus/refresh of the home screen.
const repairAttemptedWorkoutIds = new Set<string>()

export default function Home() {
  const router = useRouter()
  const [selectedDate, setSelectedDate] = useState(new Date())
  // The month the grid is showing, which is not always the selected day's month
  // once you start swiping through the calendar.
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [routinePool, setRoutinePool] = useState<WorkoutRoutine[]>([])
  const [workoutHistory, setWorkoutHistory] = useState<CompletedWorkout[]>([])
  const [scheduledRoutine, setScheduledRoutine] = useState<WorkoutRoutine | null>(null)
  const [baseScheduledRoutine, setBaseScheduledRoutine] = useState<WorkoutRoutine | null>(null)
  const [baseIsRestDay, setBaseIsRestDay] = useState(false)
  const [workoutForDate, setWorkoutForDate] = useState<CompletedWorkout | null>(null)
  const [todayPRs, setTodayPRs] = useState<PersonalRecord[]>([])
  const [showConflictDialog, setShowConflictDialog] = useState(false)
  const [pendingRoutineId, setPendingRoutineId] = useState<string | null>(null)
  const [session, setSession] = useState<WorkoutSession | null>(null)
  const [isRestoringSession, setIsRestoringSession] = useState(false)
  const [scheduleOverride, setScheduleOverrideState] = useState<ScheduleOverrideResult | undefined>(undefined)
  const [showWorkoutPicker, setShowWorkoutPicker] = useState(false)
  const [face, setFace] = useState<HomeFace>("day")
  const [showPlan, setShowPlan] = useState(false)
  const [bestIndex, setBestIndex] = useState(0)
  const hasOpenedRef = useRef(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [uiStateOverride, setUiStateOverride] = useState<DayState | null>(null)
  const [devModeEnabled, setDevModeEnabled] = useState(false)
  const [prExcludedNames, setPrExcludedNames] = useState<string[]>([])
  const [devModeTapCount, setDevModeTapCount] = useState(0)
  const [devModeTapTimeout, setDevModeTapTimeout] = useState<ReturnType<typeof setTimeout> | null>(null)
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummary | null>(null)
  const [lastWorkoutSummary, setLastWorkoutSummary] = useState<LastWorkoutSummary | null>(null)
  const [lastWorkoutPrs, setLastWorkoutPrs] = useState<WorkoutPrEvent[]>([])
  const selectedDateRef = useRef(selectedDate)
  const userIdRef = useRef(userId)
  const { alerts: workoutAlerts, dismiss: dismissWorkoutAlert } = useWorkoutAlerts()
  // scope="global" coach notes live here and nowhere else: they are standing
  // instructions for the block (nutrition, weigh-in gates), not something to
  // read between sets, so the active workout never surfaces them.
  const { globalNotes: globalCoachNotes, dismiss: dismissCoachNote } = useCoachNotes()
  const [showAlertsSheet, setShowAlertsSheet] = useState(false)
  const { isDeload, deloadEndsAt, lastCompletedDeloadEndsAt } = useDeloadWeek()
  const [showDeloadCompleteBanner, setShowDeloadCompleteBanner] = useState(false)

  useEffect(() => {
    if (!lastCompletedDeloadEndsAt || isDeload) return
    const seenKey = "deload_completed_banner_seen"
    const seen = typeof window !== "undefined" && localStorage.getItem(seenKey) === lastCompletedDeloadEndsAt.toISOString()
    if (!seen) setShowDeloadCompleteBanner(true)
  }, [isDeload, lastCompletedDeloadEndsAt])

  const dismissDeloadCompleteBanner = () => {
    if (lastCompletedDeloadEndsAt && typeof window !== "undefined") {
      localStorage.setItem("deload_completed_banner_seen", lastCompletedDeloadEndsAt.toISOString())
    }
    setShowDeloadCompleteBanner(false)
  }

  const normalizeExerciseName = useCallback((name: string) => normalizeStoredExerciseName(name), [])
  const getWeekRange = useCallback((date: Date) => {
    const start = new Date(date)
    start.setHours(0, 0, 0, 0)
    const day = start.getDay()
    const diffToMonday = (day + 6) % 7
    start.setDate(start.getDate() - diffToMonday)
    const end = new Date(start)
    end.setDate(start.getDate() + 7)
    return { start, end }
  }, [])

  const inProgressSessionVolume = useMemo(() => {
    if (!session?.exercises) return 0
    return session.exercises.reduce((sum: number, exercise: any) => {
      const sets = Array.isArray(exercise?.sets) ? exercise.sets : []
      const exerciseVolume = sets
        .filter((set: any) => isSetEligibleForStats(set))
        .reduce((setSum: number, set: any) => setSum + (set.weight ?? 0) * (set.reps ?? 0), 0)
      return sum + exerciseVolume
    }, 0)
  }, [session?.exercises])

  const isSessionInProgress = Boolean(session && session.status !== "completed" && !session.endedAt)
  const isInProgressSessionInCurrentWeek = useMemo(() => {
    if (!isSessionInProgress || !session?.startedAt) return false
    const startedAt = new Date(session.startedAt)
    if (Number.isNaN(startedAt.getTime())) return false
    const { start, end } = getWeekRange(new Date())
    return startedAt >= start && startedAt < end
  }, [isSessionInProgress, session?.startedAt, getWeekRange])

  useEffect(() => {
    runExerciseRenameMigration()
    if (runUpper1WednesdayMigration()) window.dispatchEvent(new Event("schedule:updated"))
    const currentSession = getCurrentInProgressSession()
    setSession(currentSession)
    setPrExcludedNames(getPrExcludedExercises())
  }, [])

  // Restore the user's place in an active workout after a cold start. The PWA
  // relaunches at start_url ("/"), so a workout screen that gets evicted from
  // memory while the app is backgrounded comes back as the home screen. When a
  // breadcrumb from the session screen is still set and the workout really is
  // still in progress, send the user back where they were. The breadcrumb is
  // consumed either way, so a later visit to home stays on home and browsing
  // other days mid-workout never bounces.
  useEffect(() => {
    const restoreRoute = getActiveWorkoutRoute()
    if (!restoreRoute) return
    clearActiveWorkoutRoute()
    if (!getCurrentInProgressSession()) return
    setIsRestoringSession(true)
    router.replace(restoreRoute)
  }, [router])

  useEffect(() => {
    const handleUpdate = () => {
      setPrExcludedNames(getPrExcludedExercises())
    }
    window.addEventListener("pr-exclusions:updated", handleUpdate)
    return () => window.removeEventListener("pr-exclusions:updated", handleUpdate)
  }, [])

  const refreshSession = useCallback(() => {
    const currentSession = getCurrentInProgressSession()
    setSession(currentSession)
  }, [])

  const handleDiscardActiveWorkout = async () => {
    if (!session) return
    const confirmed = window.confirm("Discard this workout? This will delete the active workout from this device.")
    if (!confirmed) return
    const workoutId = session.workoutId || (session.id && /^[0-9a-f-]{36}$/i.test(session.id) ? session.id : null)
    deleteSetsForSession(session.id)
    deleteSession(session.id)
    saveCurrentSessionId(null)
    if (workoutId) {
      await deleteWorkoutDraft(workoutId)
    }
    await abandonActiveSessions()
    setSession(null)
    loadDataForDate(selectedDate)
  }

  useEffect(() => {
    selectedDateRef.current = selectedDate
  }, [selectedDate])

  useEffect(() => {
    userIdRef.current = userId
  }, [userId])

  useEffect(() => {
    if (!session?.startedAt) return
    const sessionDate = new Date(session.startedAt)
    sessionDate.setHours(0, 0, 0, 0)
    setSelectedDate((prev) => {
      const next = new Date(prev)
      next.setHours(0, 0, 0, 0)
      if (next.getTime() === sessionDate.getTime()) return prev
      return sessionDate
    })
  }, [session?.id, session?.startedAt])

  useEffect(() => {
    if (!supabase) return

    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null))

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null)
    })

    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const handleScheduleUpdated = () => {
      loadDataForDate(selectedDate)
    }
    window.addEventListener("schedule:updated", handleScheduleUpdated)
    return () => window.removeEventListener("schedule:updated", handleScheduleUpdated)
  }, [selectedDate])

  useEffect(() => {
    loadDataForDate(selectedDate)
  }, [selectedDate])

  useEffect(() => {
    const handleFocus = () => {
      const currentDate = selectedDateRef.current
      const currentUserId = userIdRef.current
      loadDataForDate(currentDate)
      if (currentUserId) {
        void loadHomeAnalytics(currentUserId)
      }
      refreshSession()
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        const currentDate = selectedDateRef.current
        const currentUserId = userIdRef.current
        loadDataForDate(currentDate)
        if (currentUserId) {
          void loadHomeAnalytics(currentUserId)
        }
        refreshSession()
      }
    }
    window.addEventListener("focus", handleFocus)
    document.addEventListener("visibilitychange", handleVisibility)
    return () => {
      window.removeEventListener("focus", handleFocus)
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [refreshSession])

  useEffect(() => {
    let active = true
    if (!userId) {
      setScheduleOverrideState(undefined)
      return
    }
    getScheduleOverrideForDate(selectedDate).then((result) => {
      if (!active) return
      setScheduleOverrideState(result)
    })
    return () => {
      active = false
    }
  }, [selectedDate, userId])

  const repairWorkoutAnalytics = useCallback(async (workoutIds: string[]): Promise<boolean> => {
    if (!supabase || workoutIds.length === 0) return false
    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) return false

    const results = await Promise.all(
      workoutIds.map(async (workoutId) => {
        try {
          const response = await fetch(`/api/workouts/${workoutId}/complete`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
          })
          return response.ok
        } catch {
          return false
        }
      })
    )
    return results.some(Boolean)
  }, [])

  const loadHomeAnalytics = useCallback(async (targetUserId: string, allowRepair = true) => {
    if (!supabase) return
    const now = new Date()
    const { start, end } = getWeekRange(now)
    const previousStart = new Date(start)
    previousStart.setDate(previousStart.getDate() - 7)
    const previousEnd = new Date(start)

    const { data: currentWeek, error: currentWeekError } = await supabase
      .from("workouts")
      .select("id, total_volume_lb")
      .eq("user_id", targetUserId)
      .gte("performed_at", start.toISOString())
      .lt("performed_at", end.toISOString())

    if (currentWeekError) return

    const { data: previousWeek, error: previousWeekError } = await supabase
      .from("workouts")
      .select("id, total_volume_lb")
      .eq("user_id", targetUserId)
      .gte("performed_at", previousStart.toISOString())
      .lt("performed_at", previousEnd.toISOString())

    if (previousWeekError) return

    const currentVolume =
      currentWeek?.reduce((sum, row) => sum + (row.total_volume_lb ?? 0), 0) ?? 0
    const previousVolume =
      previousWeek?.reduce((sum, row) => sum + (row.total_volume_lb ?? 0), 0) ?? 0
    const { percent: wowPercent } = computeWeekOverWeek(currentVolume, previousVolume)

    setWeeklySummary({
      volumeLb: currentVolume,
      sessions: currentWeek?.length ?? 0,
      wowPercent,
      previousVolumeLb: previousVolume,
    })

    const { data: lastWorkoutData, error: lastWorkoutError } = await supabase
      .from("workouts")
      .select("id, name, performed_at, total_volume_lb, pr_count")
      .eq("user_id", targetUserId)
      .order("performed_at", { ascending: false })
      .limit(1)

    if (lastWorkoutError) return

    const lastWorkout = lastWorkoutData?.[0]
    if (!lastWorkout) {
      setLastWorkoutSummary(null)
      setLastWorkoutPrs([])
      return
    }

    setLastWorkoutSummary({
      id: lastWorkout.id,
      name: lastWorkout.name,
      performedAt: lastWorkout.performed_at,
      totalVolumeLb: lastWorkout.total_volume_lb ?? 0,
      prCount: lastWorkout.pr_count ?? 0,
    })

    const { data: prsData, error: prsError } = await supabase
      .from("workout_prs")
      .select("id, exercise_name, pr_type, value, previous_value")
      .eq("workout_id", lastWorkout.id)
      .order("created_at", { ascending: true })
      .limit(3)

    if (prsError) return

    setLastWorkoutPrs((prsData || []) as WorkoutPrEvent[])

    // Self-heal workouts whose analytics never wrote a volume. We only retry
    // each workout once per session to avoid hammering the endpoint for those
    // that are legitimately zero (e.g. no completed sets).
    if (allowRepair) {
      const zeroVolumeIds = [
        ...(currentWeek ?? []),
        ...(previousWeek ?? []),
        { id: lastWorkout.id, total_volume_lb: lastWorkout.total_volume_lb },
      ]
        .filter((row) => row?.id && !row.total_volume_lb)
        .map((row) => row.id as string)

      const idsToRepair = Array.from(new Set(zeroVolumeIds)).filter(
        (id) => !repairAttemptedWorkoutIds.has(id)
      )

      if (idsToRepair.length > 0) {
        idsToRepair.forEach((id) => repairAttemptedWorkoutIds.add(id))
        const repaired = await repairWorkoutAnalytics(idsToRepair)
        if (repaired) {
          await loadHomeAnalytics(targetUserId, false)
        }
      }
    }
  }, [getWeekRange, repairWorkoutAnalytics])

  useEffect(() => {
    if (!userId) {
      setWeeklySummary(null)
      setLastWorkoutSummary(null)
      setLastWorkoutPrs([])
      return
    }
    void loadHomeAnalytics(userId)
  }, [userId, loadHomeAnalytics])

  useEffect(() => {
    if (routinePool.length === 0) return
    const effectiveRoutine = scheduleOverride?.workout
      ? resolveRoutine(scheduleOverride.workout)
      : scheduleOverride?.workout === null
        ? null
        : baseScheduledRoutine

    setScheduledRoutine(effectiveRoutine)
  }, [routinePool, scheduleOverride, baseScheduledRoutine])

  useEffect(() => {
    if (workoutHistory.length === 0) {
      setTodayPRs([])
      return
    }

    const prByExerciseName = new Map<
      string,
      {
        name: string
        weight: number
        reps: number
        workoutId?: string
        workoutName?: string
        achievedAt?: string
      }
    >()
    const prTimelineByExercise = new Map<string, Array<{ weight: number; achievedAt: string }>>()
    const volumeTimelineByExercise = new Map<string, Array<{ volume: number; achievedAt: string }>>()

    const sortedHistory = [...workoutHistory].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )

    sortedHistory.forEach((workout) => {
      workout.exercises.forEach((exercise) => {
        const completedSets = exercise.sets.filter((s: any) => s.completed && s.weight > 0 && s.reps > 0)
        completedSets.forEach((set: any) => {
          const key = normalizeExerciseName(exercise.name)
          const existing = prByExerciseName.get(key)
          const existingTime = existing?.achievedAt ? new Date(existing.achievedAt).getTime() : 0
          const currentTime = workout.date ? new Date(workout.date).getTime() : 0
          const shouldReplace =
            !existing ||
            set.weight > existing.weight ||
            (set.weight === existing.weight && set.reps > existing.reps) ||
            (set.weight === existing.weight && set.reps === existing.reps && currentTime > existingTime)
          if (shouldReplace) {
            prByExerciseName.set(key, {
              name: exercise.name,
              weight: set.weight,
              reps: set.reps,
              workoutId: workout.id,
              workoutName: workout.name,
              achievedAt: workout.date,
            })
          }
        })

        const key = normalizeExerciseName(exercise.name)
        const maxWeight = completedSets.reduce((max: number, set: any) => Math.max(max, set.weight ?? 0), 0)
        if (!maxWeight) return
        const currentTimeline = prTimelineByExercise.get(key) ?? []
        const lastEntry = currentTimeline[currentTimeline.length - 1]
        if (!lastEntry || maxWeight > lastEntry.weight) {
          prTimelineByExercise.set(key, [
            ...currentTimeline,
            { weight: maxWeight, achievedAt: workout.date },
          ])
        }

        const volume = exercise.sets
          .filter((s: any) => s.completed && s.weight > 0 && s.reps > 0)
          .reduce((sum: number, s: any) => sum + s.weight * s.reps, 0)
        if (volume > 0) {
          const volumeTimeline = volumeTimelineByExercise.get(key) ?? []
          volumeTimelineByExercise.set(key, [
            ...volumeTimeline,
            { volume, achievedAt: workout.date },
          ])
        }
      })
    })

    const growthV2Names = new Set(
      GROWTH_V2_ROUTINES.flatMap((routine) =>
        routine.exercises.map((exercise: any) => normalizeExerciseName(exercise.name))
      )
    )
    const excludedPrExercises = new Set(
      ["side crunch", "decline bench knee raise", ...prExcludedNames].map(normalizeExerciseName)
    )
    const rawSourceNames = Array.from(prByExerciseName.keys())
    const sourceNames: string[] = rawSourceNames.filter(
      (name): name is string =>
        typeof name === "string" &&
        growthV2Names.has(name) &&
        !excludedPrExercises.has(name) &&
        !name.includes("side crunch") &&
        !name.includes("decline bench knee raise")
    )

    const filteredPRs = sourceNames
      .map((name: string) => {
        const pr = prByExerciseName.get(name)
        if (!pr) return null
        const volumeTimeline = volumeTimelineByExercise.get(name) ?? []
        const last = volumeTimeline[volumeTimeline.length - 1]
        const prev = volumeTimeline[volumeTimeline.length - 2]
        const trendPct =
          prev && prev.volume > 0 ? Math.round(((last.volume - prev.volume) / prev.volume) * 100) : null

        const chartData = volumeTimeline.slice(-7).map((entry) => entry.volume)

        return { ...pr, trendPct, chartData }
      })
      .filter((pr): pr is PersonalRecord => {
        if (!pr) return false
        const normalized = normalizeExerciseName(pr.name)
        return (
          !normalized.includes("side crunch") &&
          !normalized.includes("decline bench knee raise")
        )
      })

    const sortedPRs = [...filteredPRs].sort((a, b) => {
      const aTime = a.achievedAt ? new Date(a.achievedAt).getTime() : 0
      const bTime = b.achievedAt ? new Date(b.achievedAt).getTime() : 0
      return bTime - aTime
    })

    setTodayPRs(sortedPRs)
  }, [workoutHistory, prExcludedNames, normalizeExerciseName])

  // Mirrors resolveRoutineEntry in loadDataForDate: an override can point at a
  // Growth V2 routine that the stored pool doesn't carry (fresh install, other
  // device), so the plan is the last resort here too.
  const resolveRoutine = useCallback((entry: ScheduledWorkout | null | undefined): WorkoutRoutine | null => {
    if (!entry) return null
    return (
      routinePool.find((routine) => routine.id === entry.routineId) ||
      GROWTH_V2_ROUTINES.find((routine) => routine.id === entry.routineId) ||
      routinePool.find((routine) => routine.name === entry.routineName) ||
      GROWTH_V2_ROUTINES.find((routine) => routine.name === entry.routineName) ||
      null
    )
  }, [routinePool])

  const loadDataForDate = useCallback((date: Date) => {
    const history = getWorkoutHistory()
    setWorkoutHistory(history)

    const allRoutines = getRoutines()
    const pool = allRoutines.length > 0 ? allRoutines : GROWTH_V2_ROUTINES
    setRoutinePool(pool)

    const routineById = new Map(pool.map((routine) => [routine.id, routine]))
    const growthById = new Map(GROWTH_V2_ROUTINES.map((routine) => [routine.id, routine]))
    const resolveRoutineEntry = (entry: { routineId: string; routineName: string } | null | undefined) => {
      if (!entry) return null
      return (
        routineById.get(entry.routineId) ||
        growthById.get(entry.routineId) ||
        pool.find((routine) => routine.name === entry.routineName) ||
        GROWTH_V2_ROUTINES.find((routine) => routine.name === entry.routineName) ||
        null
      )
    }

    const targetDate = new Date(date)
    targetDate.setHours(0, 0, 0, 0)

    const completedWorkout = history.find((w) => {
      const workoutDate = new Date(w.date)
      workoutDate.setHours(0, 0, 0, 0)
      return workoutDate.getTime() === targetDate.getTime()
    })

    setWorkoutForDate(completedWorkout || null)

    const manualSchedule = getScheduledWorkoutForDate(date)
    const weeklySchedule = GROWTH_V2_WEEKLY[targetDate.getDay()] ?? null

    let nextRoutine: WorkoutRoutine | null = null
    let restDay = false

    const resolvedSchedule = manualSchedule !== undefined ? manualSchedule : weeklySchedule

    if (resolvedSchedule === null) {
      restDay = true
    } else if (resolvedSchedule) {
      nextRoutine = resolveRoutineEntry(resolvedSchedule)
    } else {
      nextRoutine = pool[0] ?? null
    }

    const resolvedRestDay = restDay || !nextRoutine
    setBaseScheduledRoutine(nextRoutine)
    setBaseIsRestDay(resolvedRestDay)
  }, [])

  const handleStartWorkout = (routineId: string) => {
    if (session) {
      setPendingRoutineId(routineId)
      setShowConflictDialog(true)
    } else {
      router.push(`/workout/session?routineId=${routineId}`)
    }
  }

  const handleResumeExisting = () => {
    setShowConflictDialog(false)
    setPendingRoutineId(null)
    if (session?.routineId) {
      router.push(`/workout/session?routineId=${session.routineId}`)
    }
  }

  const handleDiscardExisting = () => {
    if (session?.id) {
      deleteSetsForSession(session.id)
      deleteSession(session.id)
    }
    saveCurrentSessionId(null)
    setSession(null)

    setShowConflictDialog(false)
    if (pendingRoutineId) {
      router.push(`/workout/session?routineId=${pendingRoutineId}`)
    }
    setPendingRoutineId(null)
  }

  // Picking from the header caret. Signed in, the override state is the single
  // source of truth for what the day shows (scheduledRoutine is derived from it
  // by effect), so the pick is applied to that state first and the write to
  // Supabase follows; a failed write rolls the day back to what it showed
  // before. Setting scheduledRoutine directly here used to race the derive
  // effect, which could snap the list back to the previously scheduled routine
  // while the request was in flight.
  const handleSelectWorkoutType = async (routineId: string | null) => {
    if (isPastDay) return
    setShowWorkoutPicker(false)

    const baseRoutineId = baseScheduledRoutine?.id ?? null
    const routineName = routineId ? routineNameById.get(routineId) ?? null : null
    const workout = routineId && routineName ? { routineId, routineName } : null
    const matchesBaseSchedule =
      (routineId === null && baseIsRestDay) || (routineId !== null && routineId === baseRoutineId)

    if (userId) {
      const previousOverride = scheduleOverride
      setScheduleOverrideState(
        matchesBaseSchedule
          ? undefined
          : { workout, isOverride: true, workoutType: deriveWorkoutType(routineName) }
      )
      const persisted = matchesBaseSchedule
        ? await clearScheduleOverride(selectedDate)
        : await setScheduleOverride(selectedDate, workout)
      if (!persisted) {
        setScheduleOverrideState(previousOverride)
        return
      }
      loadDataForDate(selectedDate)
      window.dispatchEvent(new Event("schedule:updated"))
      return
    }

    if (matchesBaseSchedule) {
      removeScheduledWorkout(selectedDate)
    } else if (workout) {
      setScheduledWorkout(selectedDate, workout)
    } else {
      setRestDay(selectedDate)
    }
    loadDataForDate(selectedDate)
    window.dispatchEvent(new Event("schedule:updated"))
  }

  const goToSessionDay = () => {
    if (!session) return
    const target = session.startedAt ? new Date(session.startedAt) : new Date()
    target.setHours(0, 0, 0, 0)
    setSelectedDate(target)
  }

  const handleDevModeActivation = () => {
    const newCount = devModeTapCount + 1
    setDevModeTapCount(newCount)

    if (devModeTapTimeout) {
      clearTimeout(devModeTapTimeout)
    }

    if (newCount >= 5) {
      setDevModeEnabled((prev) => !prev)
      setDevModeTapCount(0)
      setDevModeTapTimeout(null)
      return
    }

    const timeout = setTimeout(() => {
      setDevModeTapCount(0)
    }, 1000)
    setDevModeTapTimeout(timeout)
  }

  const isToday = () => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const selected = new Date(selectedDate)
    selected.setHours(0, 0, 0, 0)
    return today.getTime() === selected.getTime()
  }

  const isPastDay = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const selected = new Date(selectedDate)
    selected.setHours(0, 0, 0, 0)
    return selected.getTime() < today.getTime()
  }, [selectedDate])
  const effectiveRestDay = scheduleOverride?.workout === null ? true : scheduleOverride ? false : baseIsRestDay
  const scheduledWorkoutType = effectiveRestDay
    ? "Rest"
    : scheduleOverride?.workoutType || deriveWorkoutType(scheduledRoutine?.name)
  const activeWorkoutType =
    session?.routineName ? deriveWorkoutType(session.routineName) : scheduledWorkoutType
  const isSelectedDateSessionDate = (() => {
    if (!session?.startedAt) return false
    const sessionDate = new Date(session.startedAt)
    sessionDate.setHours(0, 0, 0, 0)
    const selected = new Date(selectedDate)
    selected.setHours(0, 0, 0, 0)
    return sessionDate.getTime() === selected.getTime()
  })()
  // An active session belongs to the day it was started on. Any other day shows
  // that day's own schedule, so the week stays browsable mid-workout.
  const isSessionDay = session ? (session.startedAt ? isSelectedDateSessionDate : isToday()) : false
  const actualState =
    uiStateOverride ||
    (workoutForDate
      ? "completed"
      : isSessionDay
        ? "activeSession"
        : effectiveRestDay
          ? "rest"
          : "scheduled")

  const routineNameById = useMemo(() => new Map(routinePool.map((routine) => [routine.id, routine.name])), [routinePool])

  const workoutOptions = routinePool.map((routine) => ({ id: routine.id, name: routine.name }))

  // Rows in the routine pull-down carry "when you last did it · how much you
  // moved", so picking today's plan is a decision made against the record
  // rather than against a bare name.
  const routineMenuOptions = useMemo(() => {
    const latestByName = new Map<string, { date: string; volume: number }>()
    for (const workout of workoutHistory) {
      const existing = latestByName.get(workout.name)
      if (existing && new Date(existing.date) >= new Date(workout.date)) continue
      latestByName.set(workout.name, {
        date: workout.date,
        volume: workout.stats?.totalVolume ?? 0,
      })
    }
    return [
      { value: "rest", label: "Rest", detail: undefined as string | undefined },
      ...workoutOptions.map((routine) => {
        const last = latestByName.get(routine.name)
        return {
          value: routine.id,
          label: routine.name,
          detail: last
            ? `${new Date(last.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · ${formatVolume(last.volume)}`
            : "Not trained yet",
        }
      }),
    ]
  }, [workoutHistory, workoutOptions])

  // One pass per visible month, rebuilt when the history or the schedule moves.
  const daySummaries = useMemo(
    () =>
      buildDaySummaries({
        month: visibleMonth,
        history: workoutHistory,
        resolveRoutineName: (entry) =>
          routinePool.find((routine) => routine.id === entry.routineId)?.name ?? entry.routineName,
      }),
    [visibleMonth, workoutHistory, routinePool, scheduleOverride],
  )

  const monthTotals = useMemo(() => summariseMonth(daySummaries), [daySummaries])

  const selectedSummary = daySummaries[getDateKey(selectedDate)] ?? null

  const handleSelectDate = useCallback((date: Date) => {
    setShowWorkoutPicker(false)
    setSelectedDate(startOfDay(date))
  }, [])

  const handleChangeMonth = useCallback((delta: number) => {
    setVisibleMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1))
  }, [])

  // Following the selected day into its own month keeps the grid and the panel
  // in agreement when the date changes from somewhere other than a cell tap.
  useEffect(() => {
    setVisibleMonth((prev) => {
      if (prev.getFullYear() === selectedDate.getFullYear() && prev.getMonth() === selectedDate.getMonth()) {
        return prev
      }
      return new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
    })
  }, [selectedDate])

  const getExerciseLabel = (name: string) => {
    const lower = name.trim().toLowerCase()
    if (lower === "leg extension (light)") {
      return "Single-Leg Leg Extension"
    }
    return name
  }

  // A completed day is titled by what was actually trained, not by what the
  // schedule said. Doing Lower on an Upper day used to leave the header on
  // "UPPER" while every stat below it described the Lower session.
  const completedWorkoutType = workoutForDate ? deriveWorkoutType(workoutForDate.name) : null
  const selectedTitle =
    actualState === "completed" && completedWorkoutType
      ? completedWorkoutType
      : actualState === "activeSession"
        ? activeWorkoutType
        : scheduledWorkoutType
  // The caret picker highlights the same reality: the routine that was trained
  // on a completed day (matched by name), otherwise the scheduled one.
  const completedRoutineId =
    actualState === "completed" && workoutForDate
      ? routinePool.find((routine) => routine.name === workoutForDate.name)?.id ?? null
      : null
  const pickerRoutineId = actualState === "completed" ? completedRoutineId : scheduledRoutine?.id ?? null
  const pickerRestSelected = actualState !== "completed" && effectiveRestDay
  const displayExercises =
    actualState === "activeSession" && session?.exercises
      ? session.exercises
      : workoutForDate?.exercises || scheduledRoutine?.exercises
  const prRows = useMemo(() => {
    const splitEvenly = (prs: PersonalRecord[]) => {
      const splitIndex = Math.ceil(prs.length / 2)
      return {
        firstRow: prs.slice(0, splitIndex),
        secondRow: prs.slice(splitIndex),
      }
    }

    if (actualState === "rest") {
      return splitEvenly(todayPRs)
    }

    const todayExerciseNames = new Set(
      (displayExercises ?? [])
        .map((exercise: any) => (typeof exercise?.name === "string" ? normalizeExerciseName(exercise.name) : ""))
        .filter(Boolean)
    )

    if (todayExerciseNames.size === 0) {
      return splitEvenly(todayPRs)
    }

    const firstRow: PersonalRecord[] = []
    const secondRow: PersonalRecord[] = []

    todayPRs.forEach((pr) => {
      if (todayExerciseNames.has(normalizeExerciseName(pr.name))) {
        firstRow.push(pr)
      } else {
        secondRow.push(pr)
      }
    })

    return { firstRow, secondRow }
  }, [todayPRs, actualState, displayExercises, normalizeExerciseName])
  const activeSessionProgress = useMemo(() => {
    if (!session?.exercises) return null
    let totalSets = 0
    let remainingSets = 0
    session.exercises.forEach((exercise: any) => {
      const sets = Array.isArray(exercise?.sets) ? exercise.sets : []
      totalSets += sets.length
      sets.forEach((set: any) => {
        if (!set?.completed || isSetIncomplete(set)) {
          remainingSets += 1
        }
      })
    })
    return { totalSets, remainingSets }
  }, [session?.exercises])

  // --- Progressive-overload context for the home screen ---

  // Most recent top set (by e1RM) for each exercise, excluding the selected
  // day's own workout. Powers the "what to beat" hint next to today's plan.
  const lastPerformanceByExercise = useMemo(() => {
    const map = new Map<
      string,
      { weight: number; reps: number; date: string; ordinal: number; total: number; standsOut: boolean }
    >()
    const selected = new Date(selectedDate)
    selected.setHours(0, 0, 0, 0)
    const sorted = [...workoutHistory].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    )
    for (const workout of sorted) {
      const workoutDate = new Date(workout.date)
      workoutDate.setHours(0, 0, 0, 0)
      if (workoutDate.getTime() === selected.getTime()) continue
      for (const exercise of workout.exercises ?? []) {
        const key = normalizeExerciseName(exercise.name)
        if (map.has(key)) continue
        const top = topSetWithContext(exercise.sets)
        if (top) {
          map.set(key, {
            weight: top.weight,
            reps: top.reps,
            date: workout.date,
            ordinal: top.ordinal,
            total: top.total,
            standsOut: top.standsOut,
          })
        }
      }
    }
    return map
  }, [workoutHistory, selectedDate, normalizeExerciseName])

  // The last time this same workout was trained (matched by routine name, else
  // by Upper/Lower type). Gives the day full context: what you hit, what to beat.
  const lastSameWorkout = useMemo(() => {
    if (actualState !== "scheduled" && actualState !== "activeSession") return null
    const routineName =
      (actualState === "activeSession" ? session?.routineName : scheduledRoutine?.name) ?? null
    const selected = new Date(selectedDate)
    selected.setHours(0, 0, 0, 0)
    const notSelectedDay = (workout: CompletedWorkout) => {
      const workoutDate = new Date(workout.date)
      workoutDate.setHours(0, 0, 0, 0)
      return workoutDate.getTime() !== selected.getTime()
    }
    const sorted = [...workoutHistory].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    )
    const match =
      (routineName ? sorted.find((w) => notSelectedDay(w) && w.name === routineName) : undefined) ??
      sorted.find((w) => notSelectedDay(w) && deriveWorkoutType(w.name) === selectedTitle)
    if (!match) return null

    return {
      id: match.id,
      date: match.date,
      totalVolume: match.stats?.totalVolume ?? 0,
    }
  }, [actualState, session?.routineName, scheduledRoutine?.name, selectedDate, workoutHistory, selectedTitle])

  // How long the scheduled/active workout usually takes: the mean recorded
  // duration across every past session of the same routine (matched by name,
  // else by Upper/Lower type — mirroring lastSameWorkout). Sets a "this workout
  // typically runs ~N min" expectation before you train. Null until there's at
  // least one prior session with usable timing data.
  const averageWorkoutDuration = useMemo(() => {
    if (actualState !== "scheduled" && actualState !== "activeSession") return null
    const routineName =
      (actualState === "activeSession" ? session?.routineName : scheduledRoutine?.name) ?? null
    const selected = new Date(selectedDate)
    selected.setHours(0, 0, 0, 0)
    const notSelectedDay = (workout: CompletedWorkout) => {
      const workoutDate = new Date(workout.date)
      workoutDate.setHours(0, 0, 0, 0)
      return workoutDate.getTime() !== selected.getTime()
    }
    const byName = routineName
      ? workoutHistory.filter((w) => notSelectedDay(w) && w.name === routineName)
      : []
    const matches =
      byName.length > 0
        ? byName
        : workoutHistory.filter((w) => notSelectedDay(w) && deriveWorkoutType(w.name) === selectedTitle)
    const durations = matches
      .map((w) => getWorkoutDurationSeconds(w))
      .filter((secs): secs is number => secs !== null && secs > 0)
    if (durations.length === 0) return null
    const avgSeconds = durations.reduce((sum, secs) => sum + secs, 0) / durations.length
    return { seconds: avgSeconds, count: durations.length }
  }, [actualState, session?.routineName, scheduledRoutine?.name, selectedDate, workoutHistory, selectedTitle])

  // Overall progression signal: how many tracked exercises are trending up vs down.
  const progression = useMemo(() => {
    let up = 0
    let down = 0
    for (const pr of todayPRs) {
      if (pr.trendPct === null) continue
      if (pr.trendPct > 0) up += 1
      else if (pr.trendPct < 0) down += 1
    }
    return { up, down, tracked: up + down }
  }, [todayPRs])

  // For a completed day: compare it against the previous time the same workout
  // was trained (by routine name, else Upper/Lower type) so the finished day
  // answers "did I beat last time".
  const completedComparison = useMemo(() => {
    if (actualState !== "completed" || !workoutForDate) return null
    const current = workoutForDate
    const currentDay = new Date(current.date)
    currentDay.setHours(0, 0, 0, 0)
    const earlier = [...workoutHistory]
      .filter((w) => w.id !== current.id)
      .filter((w) => {
        const d = new Date(w.date)
        d.setHours(0, 0, 0, 0)
        return d.getTime() < currentDay.getTime()
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    // Only compare against the most recent prior session of the SAME routine
    // (matched by name). We intentionally do NOT fall back to the Upper/Lower
    // type: two different Lower routines (e.g. "Legs 1 – Quad Dominant" vs
    // "Legs 2 – Glutes + Hamstrings") have largely different exercise lists, so
    // a cross-routine volume delta would be apples-to-oranges. If there's no
    // prior session of this exact routine, the comparison is hidden.
    const prev = earlier.find((w) => w.name === current.name)
    if (!prev) return null

    const currentVolume = current.stats?.totalVolume ?? 0
    const prevVolume = prev.stats?.totalVolume ?? 0
    return { delta: currentVolume - prevVolume }
  }, [actualState, workoutForDate, workoutHistory])

  // A rest day is about what comes next, so find the next scheduled training
  // day. We walk
  // forward from the rest day until we hit a day that resolves to a workout,
  // honoring manual overrides before falling back to the Growth V2 plan.
  const nextWorkout = useMemo(() => {
    if (actualState !== "rest") return null

    const pool = routinePool.length > 0 ? routinePool : GROWTH_V2_ROUTINES
    const routineById = new Map(pool.map((routine) => [routine.id, routine]))
    const growthById = new Map(GROWTH_V2_ROUTINES.map((routine) => [routine.id, routine]))
    const resolveEntry = (entry: ScheduledWorkout | null | undefined) => {
      if (!entry) return null
      return (
        routineById.get(entry.routineId) ||
        growthById.get(entry.routineId) ||
        pool.find((routine) => routine.name === entry.routineName) ||
        GROWTH_V2_ROUTINES.find((routine) => routine.name === entry.routineName) ||
        null
      )
    }

    const today = new Date()
    today.setHours(0, 0, 0, 0)

    for (let offset = 1; offset <= 7; offset += 1) {
      const date = new Date(selectedDate)
      date.setHours(0, 0, 0, 0)
      date.setDate(date.getDate() + offset)

      const manual = getScheduledWorkoutForDate(date)
      const resolved = manual !== undefined ? manual : GROWTH_V2_WEEKLY[date.getDay()] ?? null
      if (resolved === null) continue

      const routine = resolveEntry(resolved)
      if (!routine) continue

      const dayDiff = Math.round((date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
      const label =
        dayDiff === 1
          ? "tomorrow"
          : dayDiff === 0
            ? "today"
            : date.toLocaleDateString("en-US", { weekday: "long" })

      return { routine, label }
    }

    return null
  }, [actualState, selectedDate, routinePool])

  // ---- What each face says ------------------------------------------------

  const now = new Date()
  const dayOffset = Math.round((startOfDay(selectedDate).getTime() - startOfDay(now).getTime()) / 86400000)
  const dateLabel =
    dayOffset === 0
      ? "Today"
      : dayOffset === 1
        ? "Tomorrow"
        : dayOffset === -1
          ? "Yesterday"
          : selectedDate.toLocaleDateString("en-US", { weekday: "long" })
  const dateDetail = selectedDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  const isThisWeek = startOfWeek(selectedDate).getTime() === startOfWeek(now).getTime()

  const dayRoutineName =
    actualState === "completed" && workoutForDate
      ? workoutForDate.name
      : actualState === "activeSession"
        ? (session?.routineName ?? null)
        : actualState === "rest"
          ? "Rest"
          : (scheduledRoutine?.name ?? null)
  const { title: dayTitle, focus: dayFocus } = splitRoutineName(dayRoutineName || selectedTitle)

  const setCountOf = (exercise: any): number =>
    typeof exercise?.targetSets === "number"
      ? exercise.targetSets
      : Array.isArray(exercise?.sets)
        ? exercise.sets.length
        : typeof exercise?.sets === "number"
          ? exercise.sets
          : 0
  const targetOf = (exercise: any): string => {
    const target = targetForSet(String(exercise?.targetReps ?? exercise?.reps ?? ""), 0)
    const sets = setCountOf(exercise)
    return target ? `${sets} × ${target}` : `${sets} ${plural(sets, "set", "sets")}`
  }

  // The exercises the plan sheet lists: the day's, or on a rest day the next
  // workout's.
  const planExercises: any[] =
    (actualState === "rest" ? nextWorkout?.routine.exercises : displayExercises) ?? []
  const planTitle = actualState === "rest" ? splitRoutineName(nextWorkout?.routine.name ?? "").title : dayTitle
  const planSets = planExercises.reduce((sum: number, exercise: any) => sum + setCountOf(exercise), 0)

  const dayMarks: SetMark[][] = (() => {
    if (actualState === "completed" && workoutForDate) {
      const beaten = beatenExercises(workoutForDate, workoutHistory)
      return (workoutForDate.exercises ?? []).map((exercise, index) =>
        (exercise.sets ?? []).filter((set) => set.completed).map((): SetMark => (beaten[index] ? "beat" : "done")),
      )
    }
    if (actualState === "activeSession") {
      return (session?.exercises ?? []).map((exercise: any) =>
        (Array.isArray(exercise?.sets) ? exercise.sets : []).map(
          (set: any): SetMark => (set?.completed && !isSetIncomplete(set) ? "done" : "open"),
        ),
      )
    }
    return planExercises.map((exercise: any) => Array.from({ length: setCountOf(exercise) }, (): SetMark => "open"))
  })()
  // Faces are rebuilt only when what they show changes, so a re-render never
  // disturbs a drag in progress.
  const dayKey = `${actualState}|${JSON.stringify(dayMarks)}`
  const dayShapes = useMemo(
    () => dayFace(dayMarks, { dimmed: actualState === "rest" }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayKey],
  )

  const setsLeft = activeSessionProgress?.remainingSets ?? 0
  const setsDone = dayMarks.flat().filter((mark) => mark !== "open").length
  const dial =
    actualState === "activeSession"
      ? { value: `${setsLeft}`, label: `${plural(setsLeft, "set", "sets")} left` }
      : actualState === "completed"
        ? { value: `${setsDone}`, label: `${plural(setsDone, "set", "sets")} done` }
        : { value: `${planSets}`, label: `${plural(planSets, "set", "sets")}${actualState === "rest" && nextWorkout ? ` ${nextWorkout.label.startsWith("to") ? "" : "on "}${nextWorkout.label}` : ""}` }

  const daySub = (() => {
    if (actualState === "completed" && workoutForDate) {
      const seconds = getWorkoutDurationSeconds(workoutForDate)
      const range = formatWorkoutTimeRange(workoutForDate)
      return [seconds !== null ? `Done in ${formatMinutes(seconds)}` : "Done", range].filter(Boolean).join(", ")
    }
    if (actualState === "activeSession") {
      return `In progress, ${setsLeft} ${plural(setsLeft, "set", "sets")} left`
    }
    if (actualState === "rest") {
      return nextWorkout ? `${splitRoutineName(nextWorkout.routine.name).title} is next, ${nextWorkout.label}` : "Nothing scheduled"
    }
    if (isPastDay) return "Planned, not logged"
    const usual = averageWorkoutDuration
      ? formatMinutes(averageWorkoutDuration.seconds)
      : ((scheduledRoutine as { estimatedTime?: string } | null)?.estimatedTime ?? null)
    return [dayFocus, usual, lastSameWorkout ? `${formatVolume(lastSameWorkout.totalVolume)} to beat` : null]
      .filter(Boolean)
      .join(", ")
  })()

  // ---- Week. Monday to Sunday, with today's unfinished workout counted in.
  const weeks = useMemo(() => recentWeeks(workoutHistory, WEEKS_SHOWN), [workoutHistory])
  const liveVolume = isInProgressSessionInCurrentWeek ? inProgressSessionVolume : 0
  const thisWeek = weeks[WEEKS_SHOWN - 1]
  const lastWeek = weeks[WEEKS_SHOWN - 2]
  const thisWeekVolume = thisWeek.volume + liveVolume
  const weekShapes = useMemo(
    () => weekFace([...weeks.slice(0, -1).map((week) => week.volume), thisWeekVolume]),
    [weeks, thisWeekVolume],
  )
  // Against last week up to the same day, not against all of it: on a Tuesday
  // the full week always looks far away. Until today's workout is done the
  // count stops at yesterday, or last week's would be held against it.
  const weekPace = (() => {
    const trainedToday = workoutHistory.some((workout) => getDateKey(new Date(workout.date)) === getDateKey(now))
    const upTo = new Date(now)
    if (!trainedToday) upTo.setDate(upTo.getDate() - 1)
    if (upTo < thisWeek.start) return null
    return computeWeeklyPace(
      workoutHistory.map((workout) => ({ date: workout.date, volume: workout.stats?.totalVolume ?? 0 })),
      upTo,
    )
  })()
  const paceLabel = (() => {
    if (!weekPace || weekPace.previousVolume <= 0 || weekPace.currentVolume <= 0) return "Lifted this week"
    const percent = Math.round(weekPace.percent)
    if (percent === 0) return "This week, level with last week so far"
    return `This week, ${Math.abs(percent)}% ${percent > 0 ? "ahead of" : "behind"} last week so far`
  })()
  const newBestsThisWeek = todayPRs.filter(
    (pr) => pr.achievedAt && startOfWeek(new Date(pr.achievedAt)).getTime() === thisWeek.start.getTime() && pr.chartData.length > 1,
  ).length
  const scheduledThisWeek = Math.max(scheduledSessionsInWeek(now), thisWeek.sessions)

  // ---- Month
  const monthBlanks = leadingBlankCount(visibleMonth)
  const selectedKey = getDateKey(selectedDate)
  const todayKey = getDateKey(now)
  const monthDays: MonthDay[] = Object.values(daySummaries).map((summary, index) => {
    const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), index + 1)
    const selected = summary.dateKey === selectedKey
    return {
      key: summary.dateKey,
      day: index + 1,
      label: date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
      status: summary.status,
      level: summary.level,
      selected,
      today: summary.dateKey === todayKey,
      // First tap picks the day, a second opens it.
      onSelect: () => (selected ? setFace("day") : handleSelectDate(date)),
    }
  })
  const monthShapes = useMemo(
    () =>
      monthFace(
        Object.values(daySummaries).map((summary) => ({
          status: summary.status,
          level: summary.level,
          selected: summary.dateKey === selectedKey,
        })),
        monthBlanks,
      ),
    [daySummaries, monthBlanks, selectedKey],
  )
  const monthRows: HomeRow[] = (() => {
    if (!selectedSummary) return [{ key: "pick", label: "Tap a day to see it" }]
    const name = selectedSummary.routineName ? splitRoutineName(selectedSummary.routineName).title : null
    const open: HomeRow = {
      key: "open",
      label: `${dayOffset === 0 ? "Today" : dateDetail}`,
      value: name ?? "Rest",
      onClick: () => setFace("day"),
      chevron: true,
    }
    if (selectedSummary.status === "completed") {
      return [
        open,
        { key: "volume", label: "Volume", value: `${formatVolume(selectedSummary.volume)} lb` },
        {
          key: "beat",
          label: "Beat last time",
          value: `${selectedSummary.beaten} of ${selectedSummary.total} exercises`,
          good: selectedSummary.beaten > 0,
        },
      ]
    }
    if (!name) return [open, { key: "status", label: selectedSummary.status === "empty" ? "Nothing logged" : "Nothing scheduled" }]
    return [
      open,
      {
        key: "status",
        label: actualState === "activeSession" ? "In progress" : selectedSummary.status === "empty" ? "Planned, not logged" : "Planned",
        value: planSets > 0 && actualState !== "rest" ? `${planExercises.length} exercises, ${planSets} sets` : undefined,
      },
    ]
  })()

  // ---- Best. Today's lifts first, then everything else, latest best first.
  const bests = [...prRows.firstRow, ...prRows.secondRow]
  const bestPosition = Math.min(bestIndex, Math.max(0, bests.length - 1))
  const best: PersonalRecord | undefined = bests[bestPosition]
  const bestName = best?.name
  const bestSessions = useMemo(
    () => (bestName ? liftSessions(workoutHistory, bestName) : []),
    [workoutHistory, bestName],
  )
  const bestShapes = useMemo(() => bestFace(bestSessions.map((entry) => entry.strength)), [bestSessions])
  const bestRows: HomeRow[] = [
    ...bestSessions
      .slice(-2)
      .reverse()
      .map((entry, index): HomeRow => ({
        key: `session-${index}`,
        label: shortDate(new Date(entry.date)),
        value: `${entry.weight} × ${entry.reps}`,
      })),
    ...(best
      ? [
          {
            key: "all",
            label: "All bests",
            value: progression.tracked > 0 ? `${progression.up} of ${progression.tracked} going up` : undefined,
            onClick: () => router.push("/prs"),
            chevron: true,
          },
        ]
      : []),
  ]

  const openPlan = () => setShowPlan(true)
  const dayRows: HomeRow[] = (() => {
    if (actualState === "completed" && workoutForDate) {
      const delta = completedComparison?.delta ?? null
      return [
        { key: "volume", label: "Volume", value: `${formatVolume(workoutForDate.stats?.totalVolume ?? 0)} lb` },
        delta === null
          ? { key: "delta", label: `First ${dayTitle}`, value: "Nothing to compare yet" }
          : {
              key: "delta",
              label: `Against last ${dayTitle}`,
              value: delta === 0 ? "Matched" : `${delta > 0 ? "+" : "−"}${formatVolume(delta)} lb`,
              good: delta > 0,
            },
        {
          key: "beat",
          label: "Beat last time",
          value: `${selectedSummary?.beaten ?? 0} of ${selectedSummary?.total ?? 0} exercises`,
          good: (selectedSummary?.beaten ?? 0) > 0,
        },
      ]
    }
    if (actualState === "activeSession") {
      const current = (session?.exercises ?? []).find((exercise: any) =>
        (exercise?.sets ?? []).some((set: any) => !set?.completed || isSetIncomplete(set)),
      ) as any
      const done = (current?.sets ?? []).filter((set: any) => set?.completed && !isSetIncomplete(set)).length
      return [
        current
          ? {
              key: "current",
              label: getExerciseLabel(current.name),
              value: `${done} of ${current.sets.length} sets`,
              onClick: openPlan,
              chevron: true,
            }
          : { key: "current", label: "All sets done", value: "Ready to finish" },
        { key: "volume", label: "Lifted so far", value: `${formatVolume(inProgressSessionVolume)} lb` },
        { key: "discard", label: "Discard workout", onClick: () => void handleDiscardActiveWorkout() },
      ]
    }
    if (actualState === "rest") {
      return [
        ...(nextWorkout
          ? [
              {
                key: "next",
                label: `Next, ${nextWorkout.label}`,
                value: planTitle,
                onClick: openPlan,
                chevron: true,
              },
            ]
          : []),
        ...(isThisWeek
          ? [
              { key: "week", label: "This week", value: `${formatVolume(thisWeekVolume)} lb` },
              { key: "sessions", label: "Workouts", value: `${thisWeek.sessions} of ${scheduledThisWeek}` },
            ]
          : []),
      ]
    }
    const rest = planExercises.slice(planExercises.length > 3 ? 2 : 3)
    const restSets = rest.reduce((sum: number, exercise: any) => sum + setCountOf(exercise), 0)
    return [
      ...planExercises.slice(0, planExercises.length > 3 ? 2 : 3).map(
        (exercise: any, index: number): HomeRow => ({
          key: `exercise-${index}`,
          label: getExerciseLabel(exercise.name),
          value: targetOf(exercise),
          onClick: openPlan,
          chevron: rest.length === 0,
        }),
      ),
      ...(rest.length > 0
        ? [{ key: "more", label: `${rest.length} more`, value: `${restSets} sets`, onClick: openPlan, chevron: true }]
        : []),
    ]
  })()

  const views: Record<HomeFace, HomeFaceView> = {
    day: {
      tab: dayOffset === 0 ? "Today" : selectedDate.toLocaleDateString("en-US", { weekday: "short" }),
      title: dayTitle,
      ...(isPastDay ? {} : { onTitleClick: () => setShowWorkoutPicker(!showWorkoutPicker), titleMenuOpen: showWorkoutPicker }),
      sub: daySub,
      shapes: dayShapes,
      rows: dayRows,
    },
    week: {
      tab: "Week",
      title: `${formatVolume(thisWeekVolume)} lb`,
      titleGood: lastWeek.volume > 0 && thisWeekVolume > lastWeek.volume,
      sub: paceLabel,
      shapes: weekShapes,
      rows: [
        { key: "last", label: "Last week", value: `${formatVolume(lastWeek.volume)} lb` },
        {
          key: "sessions",
          label: "Workouts",
          value: `${thisWeek.sessions} of ${scheduledThisWeek}${
            newBestsThisWeek > 0 ? `, ${newBestsThisWeek} new ${plural(newBestsThisWeek, "best", "bests")}` : ""
          }`,
        },
        { key: "volume", label: "Volume by exercise", onClick: () => router.push("/volume"), chevron: true },
      ],
    },
    month: {
      tab: "Month",
      title: visibleMonth.toLocaleDateString("en-US", {
        month: "long",
        ...(visibleMonth.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
      }),
      sub:
        monthTotals.sessions > 0
          ? `${monthTotals.sessions} ${plural(monthTotals.sessions, "workout", "workouts")}, ${formatVolume(monthTotals.volume)} lb`
          : "No workouts logged",
      shapes: monthShapes,
      rows: monthRows,
      stepper: {
        previousLabel: "Previous month",
        nextLabel: "Next month",
        onPrevious: () => handleChangeMonth(-1),
        onNext: () => handleChangeMonth(1),
      },
    },
    best: {
      tab: "Best",
      title: best ? `${best.weight} × ${best.reps}` : "No bests yet",
      titleGood: Boolean(best),
      ...(best ? { onTitleClick: () => router.push(`/exercise/${encodeURIComponent(best.name)}`) } : {}),
      sub: best
        ? [getExerciseLabel(best.name), best.achievedAt ? relativeDate(best.achievedAt) : null].filter(Boolean).join(", ")
        : "Your heaviest sets show up here",
      shapes: bestShapes,
      rows: bestRows,
      ...(bests.length > 1
        ? {
            stepper: {
              previousLabel: "Previous exercise",
              nextLabel: "Next exercise",
              ...(bestPosition > 0 ? { onPrevious: () => setBestIndex(bestPosition - 1) } : {}),
              ...(bestPosition < bests.length - 1 ? { onNext: () => setBestIndex(bestPosition + 1) } : {}),
            },
          }
        : {}),
    },
  }

  // One action, whichever face is showing. A workout in progress always wins:
  // it is the thing most likely to have been lost sight of.
  const action: { label: string; quiet: boolean; onClick: () => void } | null = (() => {
    if (session) {
      return {
        label: `Resume ${splitRoutineName(session.routineName || "workout").title}`,
        quiet: false,
        onClick: handleResumeExisting,
      }
    }
    if (actualState === "completed" && workoutForDate) {
      return { label: "View workout", quiet: true, onClick: () => router.push(`/history/${workoutForDate.id}`) }
    }
    if (actualState === "rest") {
      const routine = nextWorkout?.routine ?? scheduledRoutine ?? routinePool[0] ?? null
      if (!routine) return null
      return {
        label: `Start ${splitRoutineName(routine.name).title} anyway`,
        quiet: true,
        onClick: () => handleStartWorkout(routine.id),
      }
    }
    if (scheduledRoutine?.id) {
      const routineId = scheduledRoutine.id
      return { label: `Start ${dayTitle}`, quiet: false, onClick: () => handleStartWorkout(routineId) }
    }
    return null
  })()

  const changeFace = (next: HomeFace) => {
    setShowWorkoutPicker(false)
    setFace(next)
  }

  // Until the schedule and history are read, the day looks like a rest day.
  // Say nothing rather than something wrong; it is a frame or two.
  const knowsTheDay =
    routinePool.length > 0 && !(actualState === "scheduled" && !scheduledRoutine && baseScheduledRoutine)
  if (knowsTheDay) hasOpenedRef.current = true

  // A cold start that is being redirected back into the active workout paints
  // the session screen next; showing the home screen for those few frames would
  // be the same jarring "replaced my place" flash the redirect exists to fix.
  if (isRestoringSession || !hasOpenedRef.current) {
    return <main style={{ minHeight: "var(--app-vh)", background: "#000" }} />
  }

  return (
    <>
      <WorkoutAlertsSheet
        alerts={showAlertsSheet ? workoutAlerts : []}
        onDismiss={dismissWorkoutAlert}
        onClose={() => setShowAlertsSheet(false)}
      />

      <HomeScreen
        face={face}
        onFaceChange={changeFace}
        views={views}
        dateLabel={dateLabel}
        dateDetail={Math.abs(dayOffset) <= 1 ? dateDetail : shortDate(selectedDate)}
        onDateTap={handleDevModeActivation}
        onToday={dayOffset === 0 ? undefined : () => handleSelectDate(new Date())}
        flags={
          workoutAlerts.length > 0
            ? {
                count: workoutAlerts.length,
                urgent: workoutAlerts.some((alert) => alert.tier === 1),
                label: `${workoutAlerts.length} flagged ${plural(workoutAlerts.length, "exercise", "exercises")}`,
                onClick: () => setShowAlertsSheet(true),
              }
            : null
        }
        onHistory={() => router.push("/history")}
        onSettings={() => router.push("/settings")}
        dial={dial}
        weekLabels={weeks.map((week) => shortDate(week.start))}
        weekSummary={weeks
          .map((week, index) =>
            index === WEEKS_SHOWN - 1
              ? `This week ${formatVolume(thisWeekVolume)} pounds.`
              : `Week of ${shortDate(week.start)} ${formatVolume(week.volume)} pounds.`,
          )
          .join(" ")}
        month={{ days: monthDays, blanks: monthBlanks }}
        action={action}
        titleMenu={
          showWorkoutPicker && !isPastDay && face === "day" ? (
            <>
              {/* A UIMenu dims what it covers rather than sliding a tray in. */}
              <div
                className="fixed inset-0 z-[70]"
                onClick={() => setShowWorkoutPicker(false)}
                style={{ background: "rgba(0, 0, 0, 0.35)" }}
              />
              <div
                role="menu"
                className="ios-menu"
                style={{ top: "66px", left: "20px", width: "290px", maxHeight: "min(60vh, 520px)", overflowY: "auto" }}
              >
                {/* The menu edits the selected day, not necessarily today, so it
                    names the day it is about to change. */}
                <div className="ios-menu__header">{shortDate(selectedDate)} · routine</div>
                {routineMenuOptions.map((option) => {
                  const isSelected =
                    option.value === "rest" ? pickerRestSelected : pickerRoutineId === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      className="ios-menu__item"
                      style={{ minHeight: "56px" }}
                      onClick={() => {
                        setShowWorkoutPicker(false)
                        void handleSelectWorkoutType(option.value === "rest" ? null : option.value)
                      }}
                    >
                      <span style={{ minWidth: 0, flex: "1 1 auto" }}>
                        <span style={{ display: "block" }}>{option.label}</span>
                        {option.detail ? (
                          <span
                            style={{
                              display: "block",
                              fontSize: "13px",
                              color: "var(--ink-50)",
                              marginTop: "2px",
                            }}
                          >
                            {option.detail}
                          </span>
                        ) : null}
                      </span>
                      {isSelected ? <Check size={18} strokeWidth={2.4} /> : null}
                    </button>
                  )
                })}
              </div>
            </>
          ) : null
        }
        notices={
          <>
            {devModeEnabled ? (
              <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingTop: 8 }}>
                {(["scheduled", "rest", "completed", "activeSession"] as DayState[]).map((state) => (
                  <button
                    key={state}
                    type="button"
                    className="cluster-pill"
                    aria-pressed={uiStateOverride === state}
                    style={{ flexShrink: 0, padding: "0 12px", fontSize: 13, opacity: uiStateOverride === state ? 1 : 0.6 }}
                    onClick={() => setUiStateOverride(uiStateOverride === state ? null : state)}
                  >
                    {state}
                  </button>
                ))}
              </div>
            ) : null}
            {isDeload && deloadEndsAt ? (
              <p style={{ fontSize: 15, lineHeight: "21px", paddingTop: 4, color: "var(--warn)" }}>
                Deload week, ends{" "}
                {deloadEndsAt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
              </p>
            ) : showDeloadCompleteBanner ? (
              <div className="home-notice">
                <span>Deload done, back to full training</span>
                <button type="button" onClick={dismissDeloadCompleteBanner} className="cluster-pill" style={{ minHeight: 36 }}>
                  Got it
                </button>
              </div>
            ) : null}
            {/* scope="global" notes are for the block as a whole, so they stay
                put while the faces change. */}
            {globalCoachNotes.length > 0 ? (
              <CoachNoteList
                tile
                notes={globalCoachNotes}
                onDismiss={dismissCoachNote}
                style={{ marginTop: 10, maxHeight: 116, overflowY: "auto" }}
              />
            ) : null}
          </>
        }
        banner={
          // The session belongs to the day it was started on. Anywhere else,
          // say what is running and offer the way back to it.
          session && actualState !== "activeSession" ? (
            <div className="home-notice" data-testid="session-banner">
              <span className="home-line">
                {splitRoutineName(session.routineName || "Workout").title} in progress
              </span>
              <span style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                {!isSessionDay ? (
                  <button
                    type="button"
                    className="cluster-pill"
                    onClick={() => {
                      goToSessionDay()
                      setFace("day")
                    }}
                    style={{ padding: "0 12px" }}
                  >
                    View day
                  </button>
                ) : null}
                <button type="button" className="cluster-pill" onClick={handleDiscardActiveWorkout} style={{ padding: "0 12px" }}>
                  Discard
                </button>
              </span>
            </div>
          ) : null
        }
      />

      <PlanSheet
        open={showPlan}
        onOpenChange={setShowPlan}
        title={planTitle}
        exercises={planExercises.map((exercise: any, index: number) => {
          const last = lastPerformanceByExercise.get(normalizeExerciseName(exercise.name))
          return {
            key: exercise.id ?? `${exercise.name}-${index}`,
            name: getExerciseLabel(exercise.name),
            target: targetOf(exercise),
            last: last ? `${last.weight} × ${last.reps}${last.standsOut ? `, set ${last.ordinal}` : ""}` : null,
          }
        })}
        lastTime={
          lastSameWorkout
            ? {
                label: `Last time, ${relativeDate(lastSameWorkout.date)}`,
                value: `${formatVolume(lastSameWorkout.totalVolume)} lb`,
                onClick: () => router.push(`/history/${lastSameWorkout.id}`),
              }
            : null
        }
      />

      <AlertDialog open={showConflictDialog} onOpenChange={setShowConflictDialog}>
        <AlertDialogContent
          className="border-0"
          style={{ background: "var(--tile)", borderRadius: "var(--radius-tile)", padding: "24px" }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle style={{ fontSize: "20px", fontWeight: 500, letterSpacing: "-0.01em" }}>
              Active Workout Detected
            </AlertDialogTitle>
            <AlertDialogDescription style={{ fontSize: "15px", lineHeight: "21px", color: "var(--ink-70)" }}>
              You have an active workout in progress ({session?.routineName || "Workout"}). Would you like to resume it
              or start a new workout? Starting a new workout will discard your current progress.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex flex-col gap-2 sm:flex-col sm:space-x-0">
            <AlertDialogAction
              onClick={handleResumeExisting}
              className="w-full"
              uppercase={false}
              style={{ background: "#fff", color: "#000", borderRadius: "999px", fontSize: "17px" }}
            >
              Resume Existing
            </AlertDialogAction>
            <AlertDialogAction
              onClick={handleDiscardExisting}
              className="w-full"
              uppercase={false}
              style={{ background: "var(--tray)", color: "#fff", borderRadius: "999px", fontSize: "17px" }}
            >
              Discard & Start New
            </AlertDialogAction>
            <AlertDialogCancel
              onClick={() => setShowConflictDialog(false)}
              className="w-full"
              uppercase={false}
              style={{ background: "transparent", border: "none", color: "var(--ink-70)", fontSize: "17px" }}
            >
              Cancel
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
