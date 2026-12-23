"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import { SummaryScreen } from "@/components/summary/summary-screen"
import { useWorkoutAlerts } from "@/hooks/useWorkoutAlerts"
import {
  coachNoteTarget,
  fetchAutoResolvedCoachNotes,
  formatClearedNoteLine,
  type ResolvedCoachNote,
} from "@/lib/coach-notes"
import { formatMinutes, splitRoutineName } from "@/lib/home-faces"
import { copyWorkoutToClipboard } from "@/lib/workout-export"
import { getWorkoutHistory, normalizeExerciseName, type CompletedWorkout } from "@/lib/workout-storage"
import { summariseWorkout } from "@/lib/workout-summary"

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })

/** The date, and the hours when they are known. */
function describeWhen(workout: CompletedWorkout): string {
  // `date` is set to noon for grouping by day, so the clock comes from startedAt.
  const date = new Date(workout.startedAt ?? workout.date).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  })
  if (!workout.startedAt || !workout.endedAt) return date
  return `${date}, ${formatTime(workout.startedAt)} – ${formatTime(workout.endedAt)}`
}

function describeDuration(workout: CompletedWorkout): string | null {
  const seconds =
    workout.duration ??
    (workout.startedAt && workout.endedAt
      ? Math.floor((new Date(workout.endedAt).getTime() - new Date(workout.startedAt).getTime()) / 1000)
      : null)
  if (seconds === null) return null
  return seconds < 60 ? "Under a minute" : formatMinutes(seconds)
}

export default function WorkoutSummaryPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const workoutId = searchParams.get("workoutId") ?? searchParams.get("id")

  const { alerts, dismiss: dismissAlert } = useWorkoutAlerts(workoutId)
  const [found, setFound] = useState<{ workout: CompletedWorkout; history: CompletedWorkout[] } | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [clearedNotes, setClearedNotes] = useState<ResolvedCoachNote[]>([])

  useEffect(() => {
    if (!workoutId) {
      router.push("/")
      return
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    // The workout is normally there already; give a slow save a moment.
    const load = (attemptsLeft: number) => {
      const history = getWorkoutHistory()
      const workout = history.find((candidate) => candidate.id === workoutId)
      if (workout) {
        setFound({ workout, history })
        setNotFound(false)
      } else if (attemptsLeft > 0) {
        timer = setTimeout(() => load(attemptsLeft - 1), 250)
      } else {
        setNotFound(true)
      }
    }
    load(4)
    return () => clearTimeout(timer)
  }, [router, workoutId])

  const workout = found?.workout ?? null

  // Notes this session cleared. Resolution happens server-side inside the
  // commit request, which the finish handler fires just before routing here —
  // so the rows may not exist yet on first paint. Poll a few times, back off,
  // and stop the moment something lands (or nothing ever does).
  useEffect(() => {
    if (!workout) return

    const since = workout.startedAt ?? workout.date
    if (!since) return

    const targets = [...workout.exercises.map((exercise) => exercise.name), workout.name]

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const delays = [0, 2000, 4500]

    const poll = (attempt: number) => {
      void fetchAutoResolvedCoachNotes({ since, targets }).then((notes) => {
        if (cancelled) return
        if (notes.length > 0) {
          setClearedNotes(notes)
          return
        }
        const next = delays[attempt + 1]
        if (next === undefined) return
        timer = setTimeout(() => poll(attempt + 1), next)
      })
    }

    poll(0)

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [workout])

  const summary = useMemo(() => (found ? summariseWorkout(found.workout, found.history) : null), [found])

  const cleared = useMemo(() => {
    // The casing the exercise was actually logged under, so a cleared line
    // reads like the set list instead of like the note's lowercased target.
    const names = new Map((workout?.exercises ?? []).map((exercise) => [coachNoteTarget(exercise.name), exercise.name]))
    if (workout) names.set(coachNoteTarget(workout.name), workout.name)
    return clearedNotes.map((note) => ({ id: note.id, text: formatClearedNoteLine(note, names) }))
  }, [clearedNotes, workout])

  if (!workout || !summary) {
    return (
      <main style={{ display: "grid", placeItems: "center", minHeight: "var(--app-vh)", padding: 24, background: "#000" }}>
        {notFound ? (
          <div style={{ textAlign: "center" }}>
            <h1 style={{ fontSize: 20, lineHeight: "26px", fontWeight: 500 }}>Workout not found</h1>
            <p style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)", marginTop: 6 }}>It may have been deleted.</p>
            <button type="button" onClick={() => router.push("/")} className="cluster-pill" style={{ marginTop: 18 }}>
              Back to Home
            </button>
          </div>
        ) : null}
      </main>
    )
  }

  const { title, focus } = splitRoutineName(workout.name)
  const alertByExercise = new Map(alerts.map((alert) => [normalizeExerciseName(alert.exercise_name), alert]))

  return (
    <SummaryScreen
      title={title}
      detail={[focus, describeWhen(workout)].filter((line): line is string => Boolean(line))}
      time={describeDuration(workout)}
      summary={summary}
      flagFor={(name) => alertByExercise.get(normalizeExerciseName(name)) ?? null}
      onDismissFlag={(id) => void dismissAlert(id)}
      clearedNotes={cleared}
      onCopy={async () => {
        try {
          await copyWorkoutToClipboard(workout)
          toast.success("Workout copied")
        } catch {
          toast.error("Couldn't copy the workout")
        }
      }}
      onOpenExercise={(name) => router.push(`/exercise/${encodeURIComponent(name)}`)}
      links={[
        { label: "Workout details", onClick: () => router.push(`/history/${workout.id}`) },
        { label: "All workouts", onClick: () => router.push("/history") },
        { label: "Start another workout", onClick: () => router.push("/workout") },
      ]}
      onWhoop={() => router.push(`/workout-summary/transcribe?workoutId=${workout.id}`)}
      onDone={() => router.push("/")}
    />
  )
}
