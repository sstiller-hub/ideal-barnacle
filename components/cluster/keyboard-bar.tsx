"use client"

import type React from "react"
import { useEffect, useState } from "react"

/**
 * The keyboard accessory bar: glass strip on the visual viewport's bottom edge
 * (above the on-screen keyboard) while a set field is focused. Its buttons
 * cancel pointerdown so the field keeps focus and the keyboard stays up; the
 * one that logs the set drops both on purpose.
 */
export function SetKeyboardBar({
  field,
  isLogged,
  canLog,
  hasNext,
  onStep,
  onNext,
  onLog,
  weightStep,
}: {
  field: "reps" | "weight"
  /** The machine's own increment, so a 10 lb stack never steps to 95. */
  weightStep: number
  isLogged: boolean
  canLog: boolean
  hasNext: boolean
  onStep: (delta: number) => void
  onNext: () => void
  onLog: () => void
}) {
  const [inset, setInset] = useState(0)
  // iOS floats its own ▲ ▼ ✓ form-assistant pill over the page just above
  // the keyboard — roughly 20–60pt up from the keyboard's top edge, outside
  // what the visual viewport reports. A bar parked on the viewport's bottom
  // edge ends up underneath it, half covered and half untappable, so on iOS
  // the bar lifts clear of it while a keyboard is up.
  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
  const assistantClearance = inset > 0 && isIOS ? 64 : 0

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    // The layout viewport does not shrink for the keyboard in a standalone
    // web app, but the visual viewport does: its bottom edge is the keyboard.
    const update = () =>
      setInset(Math.max(0, window.innerHeight - (viewport.offsetTop + viewport.height)))
    update()
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
    }
  }, [])

  const step = field === "weight" ? weightStep : 1
  const keepFocus = (event: React.PointerEvent) => event.preventDefault()

  const button = (
    label: string,
    onClick: () => void,
    options: { primary?: boolean; dim?: boolean; testId?: string } = {},
  ) => (
    <button
      type="button"
      onPointerDown={keepFocus}
      onClick={onClick}
      data-testid={options.testId}
      className="flex items-center justify-center transition-opacity duration-150"
      style={{
        minWidth: options.primary ? "92px" : "56px",
        height: "44px",
        padding: "0 14px",
        borderRadius: "999px",
        border: "none",
        background: options.primary ? "#fff" : "var(--ink-12)",
        boxShadow: options.primary ? "none" : "inset 0 0 0 0.5px var(--ink-15)",
        color: options.primary ? "#000" : "#fff",
        fontSize: "15px",
        fontWeight: 600,
        fontVariantNumeric: "tabular-nums",
        opacity: options.dim ? 0.5 : 1,
        touchAction: "manipulation",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  )

  return (
    <div
      role="toolbar"
      aria-label={field === "weight" ? "Weight entry" : "Reps entry"}
      data-testid="set-keyboard-bar"
      className="ios-glass fixed z-[95] flex items-center"
      style={{
        // Lifted clear of the iOS pill it floats as a toolbar; on the edge it
        // runs edge to edge like a keyboard row.
        left: assistantClearance ? 12 : 0,
        right: assistantClearance ? 12 : 0,
        bottom: inset + assistantClearance,
        gap: "8px",
        padding: "6px 12px",
        // With no keyboard (hardware keyboard, desktop) the bar sits on the
        // home indicator instead, so it clears that.
        paddingBottom: inset > 0 ? "6px" : "calc(6px + env(safe-area-inset-bottom, 0px))",
        borderRadius: assistantClearance ? 20 : 0,
      }}
    >
      {button(`−${step}`, () => onStep(-step), { testId: "kb-step-down" })}
      {button(`+${step}`, () => onStep(step), { testId: "kb-step-up" })}
      <span
        style={{
          flex: 1,
          textAlign: "center",
          fontSize: "15px",
          color: "var(--ink-70)",
        }}
      >
        {field === "weight" ? "lb" : "reps"}
      </span>
      {hasNext ? button("Next", onNext, { testId: "kb-next" }) : null}
      {isLogged
        ? button("Done", onLog, { primary: true, testId: "kb-log" })
        : button("Log set", onLog, { primary: true, dim: !canLog, testId: "kb-log" })}
    </div>
  )
}
