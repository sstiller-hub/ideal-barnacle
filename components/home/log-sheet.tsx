"use client"

import { useMemo, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ForwardIcon } from "@/components/icons"
import { Sheet, sheetPage } from "@/components/cluster/sheet"
import { ExerciseTile, signedPounds } from "@/components/summary/exercise-tile"
import { Fact } from "@/components/summary/fact"
import { getDeloadWindows } from "@/lib/deload-history"
import { startOfWeek, workoutsInWeek } from "@/lib/home-calendar"
import { formatMinutes, formatVolume, splitRoutineName } from "@/lib/home-faces"
import { plural } from "@/lib/utils"
import type { CompletedWorkout } from "@/lib/workout-storage"
import { summariseWorkout } from "@/lib/workout-summary"

/** What was tapped: a week's column, or a logged day. */
export type LogView = { kind: "week"; start: Date } | { kind: "workout"; id: string }

const shortDate = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
const dayAndDate = (workout: CompletedWorkout) =>
  new Date(workout.startedAt ?? workout.date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/**
 * What is behind Home's squares. A week lists its workouts; a workout, reached
 * from there or straight from its day in the month, shows its exercises and
 * their sets.
 */
export function LogSheet({
  view,
  onClose,
  history,
  inProgress,
  onOpenSummary,
  onOpenExercise,
}: {
  view: LogView | null
  onClose: () => void
  history: CompletedWorkout[]
  /** A workout running now, which counts towards this week but isn't logged yet. */
  inProgress: { name: string; volume: number } | null
  onOpenSummary: (workoutId: string) => void
  onOpenExercise: (name: string) => void
}) {
  const [lastView, setLastView] = useState(view)
  /** The workout opened from a week's list. */
  const [pickedId, setPickedId] = useState<string | null>(null)
  if (view !== lastView) {
    setLastView(view)
    if (view) setPickedId(null)
  }

  const week = view?.kind === "week" ? view.start : null
  const workoutId = view?.kind === "workout" ? view.id : pickedId
  const workout = workoutId ? (history.find((candidate) => candidate.id === workoutId) ?? null) : null
  const weekTitle = week ? `${shortDate(week)} – ${shortDate(addDays(week, 6))}` : ""
  const workoutTitle = workout ? splitRoutineName(workout.name).title : ""

  return (
    <Sheet
      open={view !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      label={workout ? `${workoutTitle}, ${dayAndDate(workout)}` : `Week of ${weekTitle}`}
      title={workout ? workoutTitle : weekTitle}
      onBack={week && workout ? () => setPickedId(null) : undefined}
      footer={
        workout ? (
          <button
            type="button"
            onClick={() => onOpenSummary(workout.id)}
            className="cluster-pill sheet-button"
            data-primary="true"
            style={{ width: "100%" }}
          >
            Open full workout
          </button>
        ) : undefined
      }
    >
      <AnimatePresence initial={false} mode="popLayout">
        {workout ? (
          <motion.div key={workout.id} {...sheetPage(1)}>
            <WorkoutPage workout={workout} history={history} onOpenExercise={onOpenExercise} />
          </motion.div>
        ) : week ? (
          <motion.div key="week" {...sheetPage(-1)}>
            <WeekPage start={week} history={history} inProgress={inProgress} onOpen={setPickedId} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </Sheet>
  )
}

function WeekPage({
  start,
  history,
  inProgress,
  onOpen,
}: {
  start: Date
  history: CompletedWorkout[]
  inProgress: { name: string; volume: number } | null
  onOpen: (workoutId: string) => void
}) {
  const { workouts, weekBefore } = useMemo(() => {
    const windows = getDeloadWindows()
    return {
      workouts: workoutsInWeek(history, start).map((workout) => ({ workout, summary: summariseWorkout(workout, history, windows) })),
      weekBefore: workoutsInWeek(history, addDays(start, -7)).reduce((sum, workout) => sum + (workout.stats?.totalVolume ?? 0), 0),
    }
  }, [history, start])
  const isThisWeek = startOfWeek(new Date()).getTime() === start.getTime()
  const running = isThisWeek ? inProgress : null
  const volume = workouts.reduce((sum, { workout }) => sum + (workout.stats?.totalVolume ?? 0), 0) + (running?.volume ?? 0)
  const delta = volume - weekBefore

  return (
    <>
      <dl>
        <Fact label="Volume" value={`${formatVolume(volume)} lb`} />
        {weekBefore > 0 ? (
          // A week that isn't over has nothing to answer for yet.
          isThisWeek && delta <= 0 ? (
            <Fact label="Last week" value={`${formatVolume(weekBefore)} lb`} />
          ) : (
            <Fact label="Against the week before" value={delta === 0 ? "Matched" : signedPounds(delta)} good={delta > 0} />
          )
        ) : null}
      </dl>

      <ul style={{ display: "grid", gap: 8, marginTop: 8 }}>
        {workouts.map(({ workout, summary }) => {
          const change = summary.lastVolume === null ? null : summary.volume - summary.lastVolume
          return (
            <li key={workout.id}>
              <button
                type="button"
                onClick={() => onOpen(workout.id)}
                className="summary-exercise"
                style={{ background: "var(--tray)", borderRadius: "var(--radius-tray)" }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 17, lineHeight: "22px" }}>{splitRoutineName(workout.name).title}</span>
                  <span style={{ display: "block", fontSize: 13, lineHeight: "18px", marginTop: 2, color: "var(--ink-50)" }}>
                    {[
                      dayAndDate(workout),
                      `${summary.setCount} ${plural(summary.setCount, "set")}`,
                      workout.duration ? formatMinutes(workout.duration) : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
                <span style={{ flexShrink: 0, textAlign: "right" }}>
                  <span style={{ display: "block", fontSize: 17, lineHeight: "22px" }}>{formatVolume(summary.volume)} lb</span>
                  {change !== null ? (
                    <span
                      style={{ display: "block", fontSize: 13, lineHeight: "18px", marginTop: 2, color: change > 0 ? "var(--good)" : "var(--ink-50)" }}
                    >
                      {Math.round(change) === 0 ? "Matched" : signedPounds(change)}
                    </span>
                  ) : null}
                </span>
                <ForwardIcon size={18} strokeWidth={2} color="var(--ink-50)" aria-hidden="true" style={{ flexShrink: 0 }} />
              </button>
            </li>
          )
        })}
        {running ? (
          <li className="home-row" style={{ minHeight: 60, padding: "0 18px" }}>
            <span>{running.name}, in progress</span>
            <span style={{ color: "var(--ink-70)" }}>{formatVolume(running.volume)} lb</span>
          </li>
        ) : null}
      </ul>
      {workouts.length === 0 && !running ? (
        <p style={{ padding: "6px 0 10px", fontSize: 17, lineHeight: "24px", color: "var(--ink-70)" }}>No workouts logged this week.</p>
      ) : null}
    </>
  )
}

function WorkoutPage({
  workout,
  history,
  onOpenExercise,
}: {
  workout: CompletedWorkout
  history: CompletedWorkout[]
  onOpenExercise: (name: string) => void
}) {
  const [openKey, setOpenKey] = useState<string | null>(null)
  const summary = useMemo(() => summariseWorkout(workout, history), [workout, history])
  const delta = summary.lastVolume === null ? null : summary.volume - summary.lastVolume

  return (
    <>
      <p style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)" }}>
        {[dayAndDate(workout), workout.duration ? formatMinutes(workout.duration) : null].filter(Boolean).join(", ")}
      </p>
      <dl style={{ marginTop: 6 }}>
        <Fact label="Volume" value={`${formatVolume(summary.volume)} lb`} />
        {delta !== null ? (
          <Fact label="Against last time" value={Math.round(delta) === 0 ? "Matched" : signedPounds(delta)} good={delta > 0} />
        ) : null}
      </dl>
      <ul className="log-exercises" style={{ marginTop: 8 }}>
        {summary.exercises.map((exercise, index) => (
          <ExerciseTile
            key={exercise.key}
            exercise={exercise}
            index={index}
            open={openKey === exercise.key}
            onToggle={() => setOpenKey(openKey === exercise.key ? null : exercise.key)}
            onOpenExercise={() => onOpenExercise(exercise.name)}
          />
        ))}
      </ul>
    </>
  )
}
