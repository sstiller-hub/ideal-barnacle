"use client"

import type React from "react"
import { AnimatePresence, motion } from "motion/react"
import { SPRINGS } from "@/lib/motion"
import { WEIGHT_STEP_CHOICES, type WeightStep } from "@/lib/weight-step"
import type { PlateMode } from "@/lib/plate-math"
import type { EquipmentRecord } from "@/lib/equipment"
import { EquipmentChip } from "@/components/equipment-capture"
import { IosSegmentedControl, IosSwitch } from "@/components/ios/controls"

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
  const auto = weightStep.source !== "set"
  const choices: number[] = [...WEIGHT_STEP_CHOICES]
  if (!choices.includes(weightStep.step)) choices.push(weightStep.step)
  choices.sort((a, b) => a - b)
  const autoReason =
    weightStep.source === "photo" ? "from photo" : weightStep.source === "history" ? "from your log" : "default"

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="options-overlay"
          className="fixed inset-0 z-[80] flex flex-col justify-end"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          style={{ background: "rgba(0,0,0,0.6)" }}
          onClick={() => onOpenChange(false)}
        >
          <motion.div
            key="options-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Options for ${label}`}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRINGS.sheet}
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 560,
              margin: "0 auto",
              maxHeight: "85%",
              overflowY: "auto",
              background: "var(--tile)",
              borderRadius: "var(--radius-tile) var(--radius-tile) 0 0",
              padding: "10px 20px calc(20px + env(safe-area-inset-bottom, 0px))",
            }}
          >
            <span
              aria-hidden="true"
              style={{ display: "block", width: 36, height: 4, borderRadius: 2, background: "var(--ink-20)", margin: "0 auto 14px" }}
            />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
              <h2 style={{ fontSize: 20, lineHeight: "26px", fontWeight: 500, letterSpacing: "-0.01em" }}>{label}</h2>
              <button type="button" onClick={() => onOpenChange(false)} className="cluster-pill" style={{ flexShrink: 0 }}>
                Done
              </button>
            </div>

            <div style={{ background: "var(--tray)", borderRadius: "var(--radius-tray)", padding: "4px 18px" }}>
              <OptionRow label="Equipment">
                <EquipmentChip exerciseName={exerciseName} onActiveChange={onEquipmentChange} />
              </OptionRow>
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
        </motion.div>
      ) : null}
    </AnimatePresence>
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
