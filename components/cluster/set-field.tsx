"use client"

import type React from "react"
import { isSetIncomplete, parseNumber, REP_MAX, REP_MIN } from "@/lib/set-validation"

export type SetFieldName = "weight" | "reps"

/** What a set field needs from the session, identical for every field on a page. */
export type SetFieldHandlers = {
  updateSetData: (
    exerciseIndex: number,
    setIndex: number,
    field: SetFieldName,
    value: number | null,
    also?: Partial<Record<SetFieldName, number | null>>,
  ) => void
  onFieldFocus: (setId: string, field: SetFieldName) => void
  onFieldBlur: (setId: string, field: SetFieldName) => void
  onAutoSelect: (event: React.FocusEvent<HTMLInputElement>) => void
  setFocusedInput: (value: string | null) => void
  setRepCapErrors: (updater: (prev: Record<string, boolean>) => Record<string, boolean>) => void
  setValidationTrigger: (value: number) => void
  completeSet: (setIndex: number, options?: { startRest?: boolean; exerciseIndex?: number }) => void
  registerWeightRef: (setId: string, node: HTMLInputElement | null) => void
  registerRepsRef: (setId: string, node: HTMLInputElement | null) => void
  focusSetField: (setId: string, field: SetFieldName) => void
}

/** A weight or reps input. One implementation for the gauges and the set list. */
export function SetField({
  field,
  set,
  setKey,
  setIndex,
  exerciseIndex,
  isCurrentSet,
  repCapError,
  disabled,
  handlers,
  placeholder = "–",
  style,
}: {
  field: SetFieldName
  set: any
  setKey: string
  setIndex: number
  exerciseIndex: number
  isCurrentSet: boolean
  repCapError: boolean
  disabled: boolean
  handlers: SetFieldHandlers
  placeholder?: string
  style: React.CSSProperties
}) {
  const isWeight = field === "weight"

  const change = (raw: string) => {
    if (disabled) return
    if (!raw.trim()) {
      if (!isWeight) handlers.setRepCapErrors((prev) => ({ ...prev, [setKey]: false }))
      handlers.updateSetData(exerciseIndex, setIndex, field, null)
      return
    }
    const parsed = parseNumber(raw)
    if (parsed === null) return
    if (isWeight) {
      if (parsed < 0) return
      handlers.updateSetData(exerciseIndex, setIndex, "weight", parsed)
      return
    }
    if (parsed > REP_MAX) {
      handlers.setRepCapErrors((prev) => ({ ...prev, [setKey]: true }))
      return
    }
    handlers.setRepCapErrors((prev) => ({ ...prev, [setKey]: false }))
    handlers.updateSetData(exerciseIndex, setIndex, "reps", Math.max(REP_MIN, parsed))
  }

  return (
    <input
      type="number"
      ref={(node) => {
        if (!set.id) return
        if (isWeight) handlers.registerWeightRef(set.id, node)
        else handlers.registerRepsRef(set.id, node)
      }}
      value={set[field] ?? ""}
      onChange={(event) => change(event.target.value)}
      onFocus={(event) => {
        if (set.id) handlers.onFieldFocus(set.id, field)
        handlers.onAutoSelect(event)
        handlers.setFocusedInput(`${setKey}-${field}`)
      }}
      onBlur={() => {
        if (set.id) handlers.onFieldBlur(set.id, field)
        handlers.setFocusedInput(null)
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return
        event.preventDefault()
        if (isWeight) {
          if (set.id) handlers.focusSetField(set.id, "reps")
          return
        }
        event.currentTarget.blur()
        if (disabled || set.completed) return
        if (isSetIncomplete(set) || repCapError) {
          handlers.setValidationTrigger(Date.now())
          return
        }
        handlers.completeSet(setIndex, { exerciseIndex, startRest: isCurrentSet })
      }}
      inputMode={isWeight ? "decimal" : "numeric"}
      enterKeyHint={isWeight ? "next" : "done"}
      placeholder={placeholder}
      aria-label={`${isWeight ? "Weight" : "Reps"}, set ${setIndex + 1}`}
      disabled={disabled}
      style={{
        background: "transparent",
        border: "none",
        outline: "none",
        padding: 0,
        textAlign: "center",
        fontWeight: 500,
        ...style,
      }}
    />
  )
}
