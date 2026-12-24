"use client"

import type React from "react"
import { useId } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ExpandIcon } from "@/components/icons"
import { FLAG_LABELS, type WorkoutAlert } from "@/hooks/useWorkoutAlerts"
import { formatVolume } from "@/lib/home-faces"
import { SPRINGS } from "@/lib/motion"
import { plural } from "@/lib/utils"
import type { SummaryExercise } from "@/lib/workout-summary"

/** "+145 lb", "−30 lb" */
export const signedPounds = (value: number) => `${value > 0 ? "+" : "−"}${Math.abs(Math.round(value)).toLocaleString()} lb`

/** One exercise of a finished workout: how it went, and its sets when opened. */
export function ExerciseTile({
  exercise,
  index,
  open,
  onToggle,
  flag = null,
  onDismissFlag,
  onOpenExercise,
}: {
  exercise: SummaryExercise
  index: number
  open: boolean
  onToggle: () => void
  flag?: WorkoutAlert | null
  onDismissFlag?: (id: string) => void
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
  const bodyId = useId()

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
              {Math.round(delta) === 0 ? "Matched" : signedPounds(delta)}
            </span>
          ) : null}
        </span>
        <motion.span aria-hidden="true" initial={false} animate={{ rotate: open ? 180 : 0 }} transition={SPRINGS.snap} style={{ flexShrink: 0 }}>
          <ExpandIcon size={18} strokeWidth={2} color="var(--ink-50)" style={{ display: "block" }} />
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
                      onClick={() => onDismissFlag?.(flag.id)}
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
                            <Aside color={set.beat ? "var(--good)" : "var(--ink-70)"}>{set.comparison}</Aside>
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
                  <button type="button" onClick={onOpenExercise} className="cluster-pill" aria-label={`${exercise.name} history`} style={{ background: "var(--ink-08)" }}>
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
