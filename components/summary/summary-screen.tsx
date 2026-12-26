"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { CopyIcon, ForwardIcon } from "@/components/icons"
import { Gauge } from "@/components/cluster/gauge"
import type { WorkoutAlert } from "@/hooks/useWorkoutAlerts"
import { formatVolume } from "@/lib/home-faces"
import { plural } from "@/lib/utils"
import type { WorkoutSummary } from "@/lib/workout-summary"
import { ExerciseTile } from "./exercise-tile"
import { Fact } from "./fact"

export type SummaryLink = { label: string; onClick: () => void }

/**
 * A finished workout. The weight gauge's rule, for the whole session: last
 * time is at twelve o'clock and anything past it is a gain. Presentation only;
 * `app/workout-summary/page.tsx` finds the workout and what to say about it.
 */
export function SummaryScreen({
  title,
  detail,
  time,
  summary,
  flagFor,
  onDismissFlag,
  clearedNotes,
  onCopy,
  onOpenExercise,
  links,
  onWhoop,
  onDone,
}: {
  title: string
  /** Its focus and when it was. */
  detail: string[]
  time: string | null
  summary: WorkoutSummary
  flagFor: (exerciseName: string) => WorkoutAlert | null
  onDismissFlag: (id: string) => void
  clearedNotes: { id: string; text: string }[]
  onCopy: () => void
  onOpenExercise: (name: string) => void
  links: SummaryLink[]
  onWhoop: () => void
  onDone: () => void
}) {
  const [openKey, setOpenKey] = useState<string | null>(null)

  return (
    <main className="summary-screen">
      <header className="summary-header">
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: title.length > 13 ? 30 : 40, lineHeight: title.length > 13 ? "36px" : "48px", fontWeight: 500, letterSpacing: "-0.02em" }}>
            {title}
          </h1>
          {detail.map((line) => (
            <p key={line} style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)" }}>
              {line}
            </p>
          ))}
        </div>
        <button type="button" onClick={onCopy} aria-label="Copy workout" className="cluster-round" style={{ width: 44, height: 44 }}>
          <CopyIcon size={19} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </header>

      <section className="summary-result" aria-label="Result">
        <Result summary={summary} />
        <dl>
          {time ? <Fact label="Time" value={time} /> : null}
          <Fact label="Sets" value={String(summary.setCount)} />
          {!summary.exercises.some((exercise) => exercise.delta !== null) ? null : (
            <Fact label="Beat last time" value={`${summary.beaten} of ${summary.outOf} ${plural(summary.outOf, "exercise")}`} good={summary.beaten > 0} />
          )}
          {summary.leftOut > 0 ? (
            <Fact label="Left out of totals" value={`${summary.leftOut} ${plural(summary.leftOut, "set")}`} warn />
          ) : null}
        </dl>
      </section>

      <section className="summary-exercises" aria-label="Exercises">
        <ul>
          {summary.exercises.map((exercise, index) => (
            <ExerciseTile
              key={exercise.key}
              exercise={exercise}
              index={index}
              open={openKey === exercise.key}
              onToggle={() => setOpenKey(openKey === exercise.key ? null : exercise.key)}
              flag={flagFor(exercise.name)}
              onDismissFlag={onDismissFlag}
              onOpenExercise={() => onOpenExercise(exercise.name)}
            />
          ))}
        </ul>

        {clearedNotes.length > 0 ? (
          <div className="summary-tile" style={{ marginTop: 10, padding: "16px 18px" }}>
            <h2 style={{ fontSize: 17, lineHeight: "22px", fontWeight: 500 }}>Coach notes cleared</h2>
            {clearedNotes.map((note) => (
              <p key={note.id} style={{ fontSize: 15, lineHeight: "21px", color: "var(--good)", marginTop: 4 }}>
                {note.text}
              </p>
            ))}
          </div>
        ) : null}

        <nav aria-label="More" style={{ marginTop: 14 }}>
          {links.map((link) => (
            <button key={link.label} type="button" onClick={link.onClick} className="home-row" style={{ minHeight: 48 }}>
              {link.label}
              <ForwardIcon size={18} strokeWidth={2} color="var(--ink-50)" aria-hidden="true" />
            </button>
          ))}
        </nav>
      </section>

      <div className="summary-actions">
        <button type="button" onClick={onWhoop} className="cluster-pill sheet-button">
          Log to Whoop
        </button>
        <button type="button" onClick={onDone} className="cluster-pill sheet-button" data-primary="true">
          Done
        </button>
      </div>
    </main>
  )
}

function Result({ summary }: { summary: WorkoutSummary }) {
  const { volume, lastVolume, isDeload } = summary
  // The dial starts empty and fills once the page is in view, so the sweep
  // past last time is something you see happen.
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArrived(true), 260)
    return () => clearTimeout(timer)
  }, [])

  const delta = lastVolume === null ? null : volume - lastVolume
  const beat = delta !== null && delta > 0
  const text = formatVolume(volume)
  const verdict = isDeload
    ? "Deload week, light on purpose"
    : volume === 0
      ? "No weight logged"
      : delta === null
        ? "First time, so this is the one to beat"
        : Math.round(delta) === 0
          ? "Matched last time"
          : `${formatVolume(delta)} lb ${delta > 0 ? "more" : "less"} than last time`

  return (
    <div style={{ position: "relative", height: 322 }} data-testid="summary-result">
      <p className="sr-only">{Math.round(volume).toLocaleString()} lb lifted</p>
      <div aria-hidden="true" style={{ position: "absolute", left: "50%", top: 0 }}>
        {lastVolume !== null ? (
          <span
            style={{ position: "absolute", left: -90, top: 0, width: 180, textAlign: "center", fontSize: 13, lineHeight: "18px", color: "var(--ink-50)" }}
          >
            Last time {formatVolume(lastVolume)}
          </span>
        ) : null}
        <Gauge
          pose={{ x: 0, y: 156, s: 1.12 }}
          value={arrived ? text : text.replace(/\d/g, "0")}
          // With nothing to compare to there is no twelve o'clock to pass: just fill it.
          fraction={!arrived || volume === 0 ? 0 : lastVolume === null ? 1 : volume / (lastVolume * 2)}
          unit="lb lifted"
          tone={arrived && beat ? "good" : "ink"}
          goodFrom={beat ? 0.5 : undefined}
          selected
        />
      </div>
      <p
        data-testid="summary-verdict"
        style={{ position: "absolute", left: 0, right: 0, bottom: 14, textAlign: "center", fontSize: 17, lineHeight: "24px", color: beat ? "var(--good)" : "#fff" }}
      >
        {verdict}
      </p>
    </div>
  )
}
