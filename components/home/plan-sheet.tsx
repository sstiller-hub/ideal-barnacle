"use client"

import { ForwardIcon } from "@/components/icons"
import { Sheet } from "@/components/cluster/sheet"

export type PlanExercise = {
  key: string
  name: string
  /** "4 × 6–9" */
  target: string
  /** "195 × 8", or with which set it was when one stood out. */
  last: string | null
}

/** The whole workout: every exercise, its target, and what to beat. */
export function PlanSheet({
  open,
  onOpenChange,
  title,
  exercises,
  lastTime,
  onShowDay,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  exercises: PlanExercise[]
  /** The last time this workout was done, as a link to it. */
  lastTime: { label: string; value: string; onClick: () => void } | null
  /** When it was opened from the month: the way to the day itself. */
  onShowDay?: () => void
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      label={`${title} exercises`}
      title={title}
      footer={
        onShowDay ? (
          <button type="button" onClick={onShowDay} className="cluster-pill sheet-button" style={{ width: "100%" }}>
            Go to this day
          </button>
        ) : undefined
      }
    >
      {lastTime ? (
        <button
          type="button"
          onClick={lastTime.onClick}
          className="home-row"
          style={{ background: "var(--tray)", borderRadius: "var(--radius-tray)", padding: "0 18px", marginBottom: 10, minHeight: 54 }}
        >
          <span>{lastTime.label}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--ink-70)" }}>
            {lastTime.value}
            <ForwardIcon size={18} strokeWidth={2} color="var(--ink-50)" aria-hidden="true" />
          </span>
        </button>
      ) : null}
      <ul>
        {exercises.map((exercise) => (
          <li
            key={exercise.key}
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 56 }}
          >
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 17, lineHeight: "22px" }}>{exercise.name}</span>
              {exercise.last ? (
                <span style={{ display: "block", fontSize: 13, lineHeight: "18px", color: "var(--ink-50)" }}>Last {exercise.last}</span>
              ) : null}
            </span>
            <span style={{ flexShrink: 0, fontSize: 17, color: "var(--ink-70)" }}>{exercise.target}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
