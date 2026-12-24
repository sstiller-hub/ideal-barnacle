"use client"

import type { ClusterPose } from "@/lib/cluster-layout"
import { repsScale, weightScale } from "@/lib/cluster-layout"
import { compareSet, type LastSet } from "@/lib/set-comparison"
import type { PlateCount } from "@/lib/plate-math"
import { Gauge } from "./gauge"
import type { SetFieldName } from "./set-field"

export type RestClock = { remaining: number; total: number }

export function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

/**
 * The two dials, fixed behind the exercise pager. During rest they trade
 * places and the reps dial becomes the timer. The plates stay on the big dial
 * either way: rest is when the bar gets loaded, so they are the next set's.
 */
export function ClusterStage({
  exercise,
  lastSets,
  maxSetVolume,
  pose,
  selectedField,
  focusedInput,
  rest,
  plates,
  platesNote,
}: {
  exercise: any
  lastSets: Array<LastSet | null>
  maxSetVolume: number
  pose: ClusterPose
  selectedField: SetFieldName
  focusedInput: string | null
  rest: RestClock | null
  plates: PlateCount[] | null
  platesNote: string
}) {
  const sets: any[] = exercise?.sets ?? []
  const openIndex = sets.findIndex((set) => !set.completed)
  const index = openIndex === -1 ? sets.length - 1 : openIndex
  const set = sets[index] ?? null
  const last = lastSets[index] ?? null
  const weight: number | null = typeof set?.weight === "number" ? set.weight : null
  const reps: number | null = typeof set?.reps === "number" ? set.reps : null
  const beat = set ? Boolean(compareSet(set, last, maxSetVolume)?.beat) : false

  const maxWeight = weightScale(last?.weight, weight)
  const maxReps = repsScale(last?.reps, exercise?.targetReps)
  const setKey = set?.id ?? `${exercise?.id}-${index}`

  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
      <Gauge
        pose={pose.weight}
        value={weight === null ? "–" : String(weight)}
        fraction={weight === null ? 0 : weight / maxWeight}
        unit="lb"
        tone={beat ? "good" : "ink"}
        goodFrom={beat && last?.weight ? 0.5 : undefined}
        selected={!rest && selectedField === "weight"}
        hideValue={pose.list === null && focusedInput === `${setKey}-weight`}
        plates={rest ? undefined : (plates ?? undefined)}
        platesNote={platesNote}
      />
      <Gauge
        pose={pose.reps}
        value={rest ? formatClock(rest.remaining) : reps === null ? "–" : String(reps)}
        // Heads for where the hand will be at the next tick, so it never pauses.
        fraction={rest ? Math.max(0, rest.remaining - 1) / Math.max(1, rest.total) : reps === null ? 0 : reps / maxReps}
        countdown={rest !== null}
        unit={rest ? "rest" : "reps"}
        tone={rest && rest.remaining <= 10 ? "warn" : "ink"}
        goodFrom={!rest && beat && last?.reps ? last.reps / maxReps : undefined}
        selected={rest !== null || selectedField === "reps"}
        hideValue={!rest && pose.list === null && focusedInput === `${setKey}-reps`}
        plates={rest ? (plates ?? undefined) : undefined}
        platesNote={platesNote}
      />
    </div>
  )
}
