"use client"

import { motion } from "motion/react"
import { SPRINGS } from "@/lib/motion"

export type ProgressExercise = {
  id: string
  label: string
  /** One entry per set still in the workout. */
  sets: { id: string; done: boolean; beat: boolean }[]
}

/**
 * The whole workout, one block per set, grouped by exercise. Each group is
 * also the way to jump to that exercise. The line underneath is the exercise on
 * screen, finished or not; the tall block is its next set.
 */
export function WorkoutProgressBar({
  exercises,
  currentIndex,
  onSelect,
}: {
  exercises: ProgressExercise[]
  currentIndex: number
  onSelect: (index: number) => void
}) {
  const current = exercises[currentIndex]
  const nextSetId = current?.sets.find((set) => !set.done)?.id

  return (
    <div style={{ display: "flex", gap: exercises.length > 9 ? "4px" : "7px" }} data-testid="workout-progress">
      {exercises.map((exercise, index) => {
        const done = exercise.sets.filter((set) => set.done).length
        const total = exercise.sets.length
        return (
          <button
            key={exercise.id}
            type="button"
            onClick={() => onSelect(index)}
            aria-label={`Exercise ${index + 1} of ${exercises.length}: ${exercise.label}, ${done} of ${total} sets`}
            aria-current={index === currentIndex ? "step" : undefined}
            style={{
              // A skipped exercise keeps a sliver, so it can still be reached.
              position: "relative",
              flex: `${Math.max(total, 0.8)} 1 0`,
              minWidth: 0,
              display: "flex",
              gap: "3px",
              padding: "14px 0",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              touchAction: "manipulation",
            }}
          >
            {index === currentIndex ? (
              <motion.span
                layoutId="workout-progress-here"
                data-testid="workout-progress-here"
                transition={SPRINGS.glide}
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 4,
                  height: 3,
                  borderRadius: 2,
                  background: "#fff",
                }}
              />
            ) : null}
            {total === 0 ? <span className="cluster-block" style={{ opacity: 0.5 }} /> : null}
            {exercise.sets.map((set) => (
              <motion.span
                key={set.id}
                className="cluster-block"
                data-current={set.id === nextSetId}
                initial={false}
                animate={{ scaleY: set.id === nextSetId ? 1.75 : 1 }}
                transition={SPRINGS.snap}
              >
                <motion.span
                  initial={false}
                  animate={{ x: set.done ? "0%" : "-110%" }}
                  transition={SPRINGS.glide}
                  style={{
                    display: "block",
                    height: "100%",
                    borderRadius: "inherit",
                    background: set.beat ? "var(--good)" : "#fff",
                  }}
                />
              </motion.span>
            ))}
          </button>
        )
      })}
    </div>
  )
}
