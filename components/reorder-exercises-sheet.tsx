"use client"

import { useEffect, useRef, useState } from "react"
import { MotionConfig, Reorder, useDragControls } from "motion/react"
import { CheckIcon, DragIcon } from "@/components/icons"
import { Sheet } from "@/components/cluster/sheet"
import { IosSwitch } from "@/components/ios/controls"
import { SPRINGS } from "@/lib/motion"
import { toPortraitPoint } from "@/lib/portrait-lock"
import { plural } from "@/lib/utils"

type ReorderExercise = {
  id: string
  name: string
  sets?: { completed?: boolean }[]
}

/** The order of the exercises, dragged by the handles or moved with the arrow keys. */
export function ReorderExercisesSheet({
  open,
  onOpenChange,
  exercises,
  currentExerciseId,
  getLabel,
  canSaveToRoutine,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  exercises: ReorderExercise[]
  currentExerciseId?: string
  getLabel: (name: string) => string
  canSaveToRoutine: boolean
  onApply: (orderedExerciseIds: string[], saveToRoutine: boolean) => void
}) {
  const [order, setOrder] = useState<string[]>([])
  const [saveToRoutine, setSaveToRoutine] = useState(false)
  const [announcement, setAnnouncement] = useState("")
  const [wasOpen, setWasOpen] = useState(false)
  const movedByKey = useRef<string | null>(null)
  const handles = useRef(new Map<string, HTMLButtonElement>())

  // Each opening starts from the workout's own order, dropping any dragging
  // that was never used. Only then: a save landing while the sheet is open
  // must not undo what has been dragged so far.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setOrder(exercises.map((exercise) => exercise.id))
      setSaveToRoutine(false)
      setAnnouncement("")
    }
  }

  // Moving a row takes focus off its handle; the next arrow press needs it.
  useEffect(() => {
    if (!movedByKey.current) return
    handles.current.get(movedByKey.current)?.focus()
    movedByKey.current = null
  }, [order])

  const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]))

  const move = (id: string, by: -1 | 1) => {
    const from = order.indexOf(id)
    const to = from + by
    if (to < 0 || to >= order.length) return
    const next = [...order]
    next.splice(from, 1)
    next.splice(to, 0, id)
    movedByKey.current = id
    setOrder(next)
    setAnnouncement(`${getLabel(byId.get(id)?.name ?? "")}, ${to + 1} of ${order.length}`)
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      label="Exercise order"
      title="Exercise order"
      closeLabel="Cancel"
      footer={
        <>
          {canSaveToRoutine ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 44, marginBottom: 12 }}>
              <span style={{ fontSize: 17 }}>Use for future workouts too</span>
              <IosSwitch checked={saveToRoutine} onChange={setSaveToRoutine} ariaLabel="Use for future workouts too" />
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => onApply(order, canSaveToRoutine && saveToRoutine)}
            className="cluster-pill sheet-button"
            data-primary="true"
            style={{ width: "100%" }}
          >
            Use this order
          </button>
        </>
      }
    >
      {/* Drags arrive in screen axes; PortraitLock may have turned the list. */}
      <MotionConfig transformPagePoint={toPortraitPoint}>
        <Reorder.Group axis="y" values={order} onReorder={setOrder} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
          {order.map((id, index) => {
            const exercise = byId.get(id)
            if (!exercise) return null
            return (
              <ReorderRow
                key={id}
                id={id}
                label={getLabel(exercise.name)}
                sets={exercise.sets ?? []}
                position={index + 1}
                count={order.length}
                isCurrent={id === currentExerciseId}
                onMove={(by) => move(id, by)}
                handleRef={(node) => {
                  if (node) handles.current.set(id, node)
                  else handles.current.delete(id)
                }}
              />
            )
          })}
        </Reorder.Group>
      </MotionConfig>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </Sheet>
  )
}

function ReorderRow({
  id,
  label,
  sets,
  position,
  count,
  isCurrent,
  onMove,
  handleRef,
}: {
  id: string
  label: string
  sets: { completed?: boolean }[]
  position: number
  count: number
  isCurrent: boolean
  onMove: (by: -1 | 1) => void
  handleRef: (node: HTMLButtonElement | null) => void
}) {
  const controls = useDragControls()
  const logged = sets.filter((set) => set?.completed).length
  const isDone = sets.length > 0 && logged === sets.length
  const setCount = `${sets.length} ${plural(sets.length, "set")}`
  const progress = isDone
    ? "Done"
    : logged > 0
      ? `${logged} of ${setCount} done`
      : setCount

  return (
    <Reorder.Item
      value={id}
      dragListener={false}
      dragControls={controls}
      transition={SPRINGS.snap}
      initial={false}
      animate={{ backgroundColor: "#1F1F1F" }}
      whileDrag={{ scale: 1.03, backgroundColor: "#343434", boxShadow: "0 12px 32px rgba(0,0,0,0.6)" }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 60,
        padding: "8px 6px 8px 18px",
        borderRadius: "var(--radius-tray)",
        listStyle: "none",
      }}
    >
      <span
        aria-hidden="true"
        style={{ display: "grid", placeItems: "center", width: 18, flexShrink: 0, fontSize: 15, color: isCurrent ? "#fff" : "var(--ink-50)" }}
      >
        {isDone ? <CheckIcon size={18} strokeWidth={2.2} /> : position}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 17, lineHeight: "22px", color: isDone ? "var(--ink-70)" : "#fff" }}>
          {label}
        </span>
        <span style={{ display: "block", fontSize: 13, lineHeight: "18px", color: isCurrent ? "#fff" : "var(--ink-50)" }}>
          {isCurrent ? `Now, ${progress.charAt(0).toLowerCase()}${progress.slice(1)}` : progress}
        </span>
      </span>
      <button
        ref={handleRef}
        type="button"
        aria-label={`Move ${label}, ${position} of ${count}`}
        onPointerDown={(event) => controls.start(event)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
          event.preventDefault()
          onMove(event.key === "ArrowUp" ? -1 : 1)
        }}
        style={{
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          width: 48,
          height: 48,
          border: "none",
          borderRadius: 18,
          background: "transparent",
          color: "var(--ink-50)",
          touchAction: "none",
          cursor: "grab",
        }}
      >
        <DragIcon size={22} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </Reorder.Item>
  )
}
