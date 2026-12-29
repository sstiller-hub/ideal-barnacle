"use client"

import type React from "react"
import { useEffect, useRef } from "react"
import { AnimatePresence, motion } from "motion/react"
import { MinusIcon, OptionsIcon, OrderIcon, PlusIcon } from "@/components/icons"
import { SPRINGS } from "@/lib/motion"
import { CLUSTER_LAYOUTS, type ClusterLayout } from "@/lib/cluster-layout"

const LAYOUT_LABEL: Record<ClusterLayout, string> = {
  gauges: "Both gauges",
  sets: "Gauges and set list",
}

function LayoutIcon({ layout }: { layout: ClusterLayout }) {
  return (
    <svg width="26" height="24" viewBox="0 0 26 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {layout === "gauges" ? (
        <>
          <circle cx="9.5" cy="9.5" r="7" />
          <circle cx="20" cy="18" r="4" />
        </>
      ) : (
        <>
          <circle cx="8" cy="6" r="3.5" />
          <circle cx="18" cy="6" r="3.5" />
          <path d="M4 15h18M4 20h18" />
        </>
      )}
    </svg>
  )
}

/** Order, layout, options: a row above the main buttons, or a column beside the page. */
export function ClusterToolbar({
  vertical = false,
  layout,
  onLayoutChange,
  onReorder,
  onOptions,
}: {
  vertical?: boolean
  layout: ClusterLayout
  onLayoutChange: (layout: ClusterLayout) => void
  /** Omitted when there is only one exercise to order. */
  onReorder?: () => void
  onOptions: () => void
}) {
  const index = CLUSTER_LAYOUTS.indexOf(layout)
  const share = `calc((100% - 8px) / ${CLUSTER_LAYOUTS.length})`
  const round = vertical ? { width: 44, height: 44 } : undefined
  return (
    <div
      style={{
        display: "flex",
        flexDirection: vertical ? "column" : "row",
        flexShrink: 0,
        gap: vertical ? 6 : 0,
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      {onReorder ? (
        <button type="button" onClick={onReorder} aria-label="Reorder exercises" className="cluster-round" style={round}>
          <OrderIcon size={20} strokeWidth={1.8} />
        </button>
      ) : vertical ? null : (
        <span style={{ width: 52 }} />
      )}
      <div
        role="group"
        aria-label="Layout"
        style={{
          position: "relative",
          display: "flex",
          flexDirection: vertical ? "column" : "row",
          width: vertical ? 52 : 136,
          height: vertical ? 96 : 52,
          padding: 4,
          borderRadius: 26,
          background: "var(--ios-glass-bg)",
          boxShadow: "var(--ios-glass-ring)",
        }}
      >
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={vertical ? { x: 0, y: `${index * 100}%` } : { x: `${index * 100}%`, y: 0 }}
          transition={SPRINGS.snap}
          style={{
            position: "absolute",
            top: 4,
            left: 4,
            width: vertical ? "calc(100% - 8px)" : share,
            height: vertical ? share : "calc(100% - 8px)",
            borderRadius: 22,
            background: "var(--ink-15)",
          }}
        />
        {CLUSTER_LAYOUTS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onLayoutChange(option)}
            aria-pressed={option === layout}
            aria-label={LAYOUT_LABEL[option]}
            style={{
              position: "relative",
              flex: 1,
              display: "grid",
              placeItems: "center",
              background: "transparent",
              border: "none",
              color: option === layout ? "#fff" : "var(--ink-70)",
              cursor: "pointer",
              touchAction: "manipulation",
            }}
          >
            <LayoutIcon layout={option} />
          </button>
        ))}
      </div>
      <button type="button" onClick={onOptions} aria-label="Exercise options" className="cluster-round" style={round}>
        <OptionsIcon size={20} strokeWidth={1.8} />
      </button>
    </div>
  )
}

/** Fires once on a tap, and keeps firing, faster, while held. */
function HoldButton({
  size = "var(--cluster-control)",
  onStep,
  disabled,
  ariaLabel,
  children,
}: {
  size?: number | string
  onStep: () => void
  disabled?: boolean
  ariaLabel?: string
  children: React.ReactNode
}) {
  const latest = useRef(onStep)
  latest.current = onStep
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const repeated = useRef(false)

  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  useEffect(() => {
    if (disabled) stop()
  }, [disabled])

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      className="cluster-round"
      style={{ width: size, height: size, fontSize: 17, fontWeight: 500 }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        repeated.current = false
        const repeat = (wait: number) => {
          timer.current = setTimeout(() => {
            repeated.current = true
            latest.current()
            repeat(110)
          }, wait)
        }
        repeat(420)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        stop()
        // The hold already did the stepping; its click is not one more.
        if (repeated.current) {
          repeated.current = false
          return
        }
        onStep()
      }}
    >
      {children}
    </button>
  )
}

export type StepLabels =
  | { kind: "value"; decrease: string; increase: string }
  /** Rest: the buttons take 30 seconds off or add them. */
  | { kind: "rest"; decrease: string; increase: string }

/** A label for a button too narrow for one line: "Log" over "75×10". */
function StackedLabel({ label }: { label: string }) {
  const [first, ...rest] = label.split(" ")
  const second = rest.join(rest.includes("×") ? "" : " ")
  return (
    <>
      <span style={{ display: "block" }}>{first}</span>
      <span style={{ display: "block", fontSize: second.length > 6 ? 13 : 17 }}>{second}</span>
    </>
  )
}

/** −, the one main action, +. Standing up, + is at the top. */
export function ClusterActions({
  vertical = false,
  label,
  quiet,
  steps,
  canDecrease,
  canIncrease,
  onStep,
  onAction,
}: {
  vertical?: boolean
  label: string
  /** Rest and other states where the main action is optional, so it recedes. */
  quiet: boolean
  steps: StepLabels
  canDecrease: boolean
  canIncrease: boolean
  onStep: (direction: 1 | -1) => void
  onAction: () => void
}) {
  const isRest = steps.kind === "rest"
  const stepSize = vertical ? 52 : undefined
  return (
    <div
      style={{
        display: "flex",
        flexDirection: vertical ? "column-reverse" : "row",
        alignItems: "center",
        gap: vertical ? 8 : 10,
        ...(vertical ? { flex: "0 1 230px", minHeight: 0 } : null),
      }}
    >
      <HoldButton
        size={stepSize}
        onStep={() => onStep(-1)}
        disabled={!canDecrease}
        ariaLabel={isRest ? undefined : steps.decrease}
      >
        {isRest ? steps.decrease : <MinusIcon size={24} strokeWidth={2.2} />}
      </HoldButton>
      <button
        type="button"
        onClick={onAction}
        aria-label={label}
        data-testid="cluster-action"
        style={{
          position: "relative",
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          width: vertical ? 68 : undefined,
          height: vertical ? undefined : "var(--cluster-control)",
          padding: vertical ? 0 : undefined,
          borderRadius: 999,
          border: "none",
          overflow: "hidden",
          fontSize: vertical ? 17 : 19,
          lineHeight: vertical ? "21px" : undefined,
          fontWeight: 600,
          background: quiet ? "var(--tray)" : "#fff",
          color: quiet ? "#fff" : "#000",
          transition: "background 300ms, color 300ms",
          cursor: "pointer",
          touchAction: "manipulation",
        }}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={label}
            aria-hidden="true"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={SPRINGS.snap}
            style={{ display: "block", whiteSpace: "nowrap" }}
          >
            {vertical ? <StackedLabel label={label} /> : label}
          </motion.span>
        </AnimatePresence>
      </button>
      <HoldButton size={stepSize} onStep={() => onStep(1)} disabled={!canIncrease} ariaLabel={isRest ? undefined : steps.increase}>
        {isRest ? steps.increase : <PlusIcon size={24} strokeWidth={2.2} />}
      </HoldButton>
    </div>
  )
}
