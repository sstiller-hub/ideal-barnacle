"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ChevronDown, ChevronRight, Copy } from "lucide-react"
import { Gauge } from "@/components/cluster/gauge"
import { FLAG_LABELS, type WorkoutAlert } from "@/hooks/useWorkoutAlerts"
import { formatVolume } from "@/lib/home-faces"
import { SPRINGS } from "@/lib/motion"
import { plural } from "@/lib/utils"
import type { SummaryExercise, WorkoutSummary } from "@/lib/workout-summary"

export type SummaryLink = { label: string; onClick: () => void }

const signed = (value: number) => `${value > 0 ? "+" : "−"}${Math.abs(Math.round(value)).toLocaleString()} lb`
const good = (isGood: boolean) => (isGood ? "var(--good)" : "var(--ink-70)")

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
          <Copy size={19} strokeWidth={1.8} aria-hidden="true" />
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
            <ExerciseRow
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
              <ChevronRight size={18} strokeWidth={2} color="var(--ink-50)" aria-hidden="true" />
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

function Fact({ label, value, good = false, warn = false }: { label: string; value: string; good?: boolean; warn?: boolean }) {
  return (
    <div className="home-row">
      <dt>{label}</dt>
      <dd style={{ color: warn ? "var(--warn)" : good ? "var(--good)" : "var(--ink-70)" }}>{value}</dd>
    </div>
  )
}

function ExerciseRow({
  exercise,
  index,
  open,
  onToggle,
  flag,
  onDismissFlag,
  onOpenExercise,
}: {
  exercise: SummaryExercise
  index: number
  open: boolean
  onToggle: () => void
  flag: WorkoutAlert | null
  onDismissFlag: (id: string) => void
  onOpenExercise: () => void
}) {
  const { sets, best, delta } = exercise
  const setCount = `${sets.length} ${plural(sets.length, "set")}`
  const sub =
    sets.length === 0
      ? "Skipped"
      : exercise.isWarmup
        ? `Warm-up, ${setCount}`
        : best
          ? `${setCount}, best ${best.weight} × ${best.reps}`
          : setCount
  const bodyId = `exercise-${index}`

  return (
    <motion.li
      className="summary-tile"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRINGS.glide, delay: 0.18 + Math.min(index, 8) * 0.045 }}
    >
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={bodyId} className="summary-exercise">
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 17, lineHeight: "22px" }}>{exercise.name}</span>
          <span style={{ display: "block", fontSize: 13, lineHeight: "18px", marginTop: 2, color: "var(--ink-50)" }}>{sub}</span>
          {flag ? (
            <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, lineHeight: "18px", marginTop: 2, color: "var(--warn)" }}>
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 3, background: "currentColor" }} />
              {FLAG_LABELS[flag.flag] ?? "Needs a look"}
            </span>
          ) : null}
        </span>
        <SetBars exercise={exercise} index={index} />
        <span style={{ flexShrink: 0, minWidth: 74, textAlign: "right" }}>
          {exercise.volume > 0 ? (
            <span style={{ display: "block", fontSize: 17, lineHeight: "22px" }}>{formatVolume(exercise.volume)} lb</span>
          ) : null}
          {delta !== null ? (
            <span style={{ display: "block", fontSize: 13, lineHeight: "18px", marginTop: 2, color: delta > 0 ? "var(--good)" : "var(--ink-50)" }}>
              {Math.round(delta) === 0 ? "Matched" : signed(delta)}
            </span>
          ) : null}
        </span>
        <motion.span aria-hidden="true" initial={false} animate={{ rotate: open ? 180 : 0 }} transition={SPRINGS.snap} style={{ flexShrink: 0 }}>
          <ChevronDown size={18} strokeWidth={2} color="var(--ink-50)" style={{ display: "block" }} />
        </motion.span>
      </button>

      <div id={bodyId}>
        <AnimatePresence initial={false}>
          {open ? (
            <motion.div
              key="body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={SPRINGS.glide}
              style={{ overflow: "hidden" }}
            >
              <div style={{ padding: "0 18px 14px" }}>
                {flag ? (
                  <div style={{ background: "var(--tray)", borderRadius: "var(--radius-tray)", padding: "14px 16px", marginBottom: 8 }}>
                    <p style={{ fontSize: 15, lineHeight: "21px" }}>{flag.message}</p>
                    {flag.action ? (
                      <p style={{ fontSize: 15, lineHeight: "21px", marginTop: 4, color: "var(--ink-70)" }}>{flag.action}</p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onDismissFlag(flag.id)}
                      className="cluster-pill"
                      style={{ marginTop: 10, background: "var(--ink-15)" }}
                    >
                      Got it
                    </button>
                  </div>
                ) : null}
                {sets.length > 0 ? (
                  <ol>
                    {sets.map((set, setIndex) => (
                      <li key={setIndex} style={{ display: "flex", alignItems: "baseline", gap: 12, padding: "8px 0", fontSize: 17, lineHeight: "22px" }}>
                        <span style={{ width: 14, fontSize: 13, color: "var(--ink-50)" }}>{setIndex + 1}</span>
                        <span style={{ flex: 1 }}>
                          {set.weight} × {set.reps}
                        </span>
                        {!set.counted ? (
                          <Aside color="var(--warn)">Not counted</Aside>
                        ) : set.last && set.comparison ? (
                          <>
                            <Aside color={good(set.beat)}>{set.comparison}</Aside>
                            <Aside color="var(--ink-50)">
                              was {set.last.weight} × {set.last.reps}
                            </Aside>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : null}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 8 }}>
                  <span style={{ fontSize: 15, color: "var(--ink-70)" }}>
                    {exercise.rating === "thumbs_up" ? "Felt good" : exercise.rating === "thumbs_down" ? "Felt rough" : ""}
                  </span>
                  <button type="button" onClick={onOpenExercise} className="cluster-pill" aria-label={`${exercise.name} history`}>
                    History
                  </button>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.li>
  )
}

function Aside({ color, children }: { color: string; children: React.ReactNode }) {
  return <span style={{ fontSize: 13, whiteSpace: "nowrap", color }}>{children}</span>
}

/** One bar per set, as tall as the set was strong. Green ones beat last time. */
function SetBars({ exercise, index }: { exercise: SummaryExercise; index: number }) {
  const width = exercise.sets.length > 5 ? 4 : 6
  return (
    <span aria-hidden="true" style={{ display: "flex", alignItems: "flex-end", flexShrink: 0, gap: 4, height: 32 }}>
      {exercise.sets.slice(0, 10).map((set, setIndex) => (
        <motion.span
          key={setIndex}
          initial={{ scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ ...SPRINGS.glide, delay: 0.34 + Math.min(index, 8) * 0.045 + setIndex * 0.03 }}
          style={{
            width,
            height: Math.max(width, 32 * set.size),
            borderRadius: 3,
            transformOrigin: "50% 100%",
            background: set.beat ? "var(--good)" : set.counted && !exercise.isWarmup ? "rgba(255,255,255,0.72)" : "var(--ink-20)",
          }}
        />
      ))}
    </span>
  )
}
