"use client"

import type React from "react"
import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ChevronRight } from "lucide-react"
import { WEIGHT_STEP_CHOICES, type WeightStep } from "@/lib/weight-step"
import type { PlateMode } from "@/lib/plate-math"
import { describeEquipment, type EquipmentRecord } from "@/lib/equipment"
import { IosSegmentedControl, IosSwitch } from "@/components/ios/controls"
import { SPRINGS } from "@/lib/motion"
import { EquipmentPage, useActiveEquipment } from "./equipment-page"
import { Sheet } from "./sheet"

const pageMotion = (side: -1 | 1) => ({
  initial: { x: `${side * 60}%`, opacity: 0 },
  animate: { x: 0, opacity: 1 },
  exit: { x: `${side * 60}%`, opacity: 0 },
  transition: SPRINGS.glide,
})

/**
 * Everything about an exercise that is set once and then left alone: the
 * machine, its seat and weight step, plate math, and how many sets there are.
 */
export function ExerciseOptionsSheet({
  open,
  onOpenChange,
  exerciseName,
  label,
  seat,
  onSeatChange,
  weightStep,
  onWeightStepChange,
  onEquipmentChange,
  plates,
  setActions,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  exerciseName: string
  label: string
  /** Undefined for exercises with no seat to set. */
  seat?: string
  onSeatChange: (value: string) => void
  weightStep: WeightStep
  onWeightStepChange: (step: number | null) => void
  onEquipmentChange: (record: EquipmentRecord | null) => void
  /** Null on a weight stack, which has no plates to count. */
  plates: {
    shown: boolean
    onShownChange: (shown: boolean) => void
    mode: PlateMode
    onModeChange: (mode: PlateMode) => void
    barWeight: number
    onBarWeightChange: (value: number) => void
  } | null
  setActions: { label: string; onClick: () => void }[]
}) {
  const [page, setPage] = useState<"options" | "equipment">("options")
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setPage("options")
  }
  const [equipment, setEquipment] = useActiveEquipment(exerciseName, open, onEquipmentChange)

  const auto = weightStep.source !== "set"
  const choices: number[] = [...WEIGHT_STEP_CHOICES]
  if (!choices.includes(weightStep.step)) choices.push(weightStep.step)
  choices.sort((a, b) => a - b)
  const autoReason =
    weightStep.source === "photo" ? "from photo" : weightStep.source === "history" ? "from your log" : "default"

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      label={page === "equipment" ? `Equipment for ${label}` : `Options for ${label}`}
      title={page === "equipment" ? "Equipment" : label}
      onBack={page === "equipment" ? () => setPage("options") : undefined}
    >
      {/* The two pages pass each other sideways while the sheet changes height. */}
      <AnimatePresence initial={false} mode="popLayout">
        {page === "options" ? (
          <motion.div key="options" {...pageMotion(-1)}>
              <div style={{ background: "var(--tray)", borderRadius: "var(--radius-tray)", padding: "4px 18px" }}>
                <button type="button" onClick={() => setPage("equipment")} className="home-row" style={{ minHeight: 54 }}>
                  <span>Equipment</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, color: "var(--ink-70)" }}>
                    <span className="home-line">
                      {equipment ? `${describeEquipment(equipment)}${equipment.scope === "today" ? ", today" : ""}` : "Add a photo"}
                    </span>
                    <ChevronRight size={18} strokeWidth={2} color="var(--ink-50)" aria-hidden="true" style={{ flexShrink: 0 }} />
                  </span>
                </button>
                {seat !== undefined ? (
                  <OptionRow label="Seat">
                    <input
                      type="number"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={seat}
                      onChange={(event) => onSeatChange(event.target.value)}
                      placeholder="Not set"
                      aria-label="Seat setting"
                      className="cluster-input"
                    />
                  </OptionRow>
                ) : null}
                <OptionRow label="Weight step">
                  <label className="ios-chip" style={{ position: "relative", fontSize: 15 }} data-testid="weight-step-chip">
                    <span data-testid="weight-step-value">±{weightStep.step} lb</span>
                    <select
                      aria-label={`Weight step for ${label}: ${weightStep.step} lb${auto ? `, automatic (${autoReason})` : ""}`}
                      value={auto ? "auto" : String(weightStep.step)}
                      onChange={(event) =>
                        onWeightStepChange(event.target.value === "auto" ? null : Number(event.target.value))
                      }
                      style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer" }}
                    >
                      <option value="auto">Auto ({auto ? `${weightStep.step} lb, ${autoReason}` : "photo or log"})</option>
                      {choices.map((step) => (
                        <option key={step} value={String(step)}>
                          {step} lb steps
                        </option>
                      ))}
                    </select>
                  </label>
                </OptionRow>
                {plates ? (
                  <OptionRow label="Show plates">
                    <IosSwitch checked={plates.shown} onChange={plates.onShownChange} ariaLabel="Show plates" />
                  </OptionRow>
                ) : null}
                {plates?.shown ? (
                  <>
                    <OptionRow label="Count plates">
                      <div style={{ width: 170 }}>
                        <IosSegmentedControl
                          ariaLabel="Count plates"
                          options={[
                            { value: "per-side" as const, label: "Per side" },
                            { value: "total" as const, label: "Total" },
                          ]}
                          value={plates.mode}
                          onChange={plates.onModeChange}
                        />
                      </div>
                    </OptionRow>
                    <OptionRow label="Bar weight">
                      <input
                        type="number"
                        inputMode="decimal"
                        value={plates.barWeight || ""}
                        onChange={(event) => {
                          const value = Number(event.target.value)
                          plates.onBarWeightChange(Number.isNaN(value) ? 0 : Math.max(0, value))
                        }}
                        placeholder="0"
                        aria-label="Bar weight"
                        className="cluster-input"
                      />
                    </OptionRow>
                  </>
                ) : null}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
                {setActions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    className="cluster-pill"
                    onClick={() => {
                      action.onClick()
                      onOpenChange(false)
                    }}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
          </motion.div>
        ) : (
          <motion.div key="equipment" {...pageMotion(1)}>
            <EquipmentPage
              exerciseName={exerciseName}
              current={equipment}
              onSaved={setEquipment}
              onDone={() => setPage("options")}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  )
}

function OptionRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 54 }}>
      <span style={{ fontSize: 17 }}>{label}</span>
      {children}
    </div>
  )
}
