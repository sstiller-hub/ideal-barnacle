"use client"

import type React from "react"
import { useLayoutEffect, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { BackIcon } from "@/components/icons"
import { useKeyboardInset } from "@/hooks/useKeyboardInset"
import { SPRINGS } from "@/lib/motion"

const LEFT = "calc(20px + env(safe-area-inset-left, 0px))"
const RIGHT = "calc(20px + env(safe-area-inset-right, 0px))"

/**
 * How a sheet's pages pass each other: the first page is on the left (-1), the
 * one it leads to on the right (1). For `motion.div`s directly inside an
 * `AnimatePresence initial={false} mode="popLayout"`.
 */
export const sheetPage = (side: -1 | 1) => ({
  initial: { x: `${side * 60}%`, opacity: 0 },
  animate: { x: 0, opacity: 1 },
  exit: { x: `${side * 60}%`, opacity: 0 },
  transition: SPRINGS.glide,
})

/**
 * The sheet every rebuilt screen uses: a title, a way out, and whatever it
 * holds. It grows and shrinks to fit when what it holds changes, scrolls when
 * that is too much, and sits on top of the keyboard.
 */
export function Sheet({
  open,
  onOpenChange,
  label,
  title,
  closeLabel = "Done",
  onBack,
  footer,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** For screen readers. */
  label: string
  title: React.ReactNode
  /** "Cancel" where closing throws something away. */
  closeLabel?: string
  /** On a sheet's second page: the way back to its first. */
  onBack?: () => void
  /** Stays put while the rest scrolls. */
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const keyboard = useKeyboardInset(open)
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="overlay"
          className="fixed inset-0 z-[80] flex flex-col justify-end"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          style={{ background: "rgba(0,0,0,0.6)", paddingBottom: keyboard }}
          onClick={() => onOpenChange(false)}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRINGS.sheet}
            onClick={(event) => event.stopPropagation()}
            style={{
              display: "flex",
              flexDirection: "column",
              width: "100%",
              maxWidth: 560,
              margin: "0 auto",
              maxHeight: keyboard > 0 ? "96%" : "85%",
              overflow: "hidden",
              background: "var(--tile)",
              borderRadius: "var(--radius-tile) var(--radius-tile) 0 0",
              paddingTop: 10,
              paddingBottom: keyboard > 0 ? 16 : "calc(20px + env(safe-area-inset-bottom, 0px))",
            }}
          >
            <span
              aria-hidden="true"
              style={{ flexShrink: 0, width: 36, height: 4, borderRadius: 2, background: "var(--ink-20)", margin: "0 auto 14px", transform: "translateX(calc((env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)) / 2))" }}
            />
            <div
              style={{
                display: "flex",
                flexShrink: 0,
                alignItems: "center",
                gap: 12,
                padding: `0 ${RIGHT} 12px ${LEFT}`,
              }}
            >
              {onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back"
                  className="cluster-round"
                  style={{ width: 44, height: 44, marginLeft: -4 }}
                >
                  <BackIcon size={22} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
              <h2 style={{ flex: 1, minWidth: 0, fontSize: 20, lineHeight: "26px", fontWeight: 500, letterSpacing: "-0.01em" }}>
                {title}
              </h2>
              <button type="button" onClick={() => onOpenChange(false)} className="cluster-pill" style={{ flexShrink: 0 }}>
                {closeLabel}
              </button>
            </div>
            <SheetBody>{children}</SheetBody>
            {footer ? <div style={{ flexShrink: 0, padding: `14px ${RIGHT} 0 ${LEFT}` }}>{footer}</div> : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

function SheetBody({ children }: { children: React.ReactNode }) {
  const reduceMotion = useReducedMotion()
  const contentRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | null>(null)

  useLayoutEffect(() => {
    const content = contentRef.current
    if (!content || typeof ResizeObserver === "undefined") return
    const measure = () => setHeight(content.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])

  return (
    <motion.div
      initial={false}
      animate={{ height: height ?? "auto" }}
      transition={reduceMotion ? { duration: 0 } : SPRINGS.sheet}
      style={{ flexShrink: 1, minHeight: 0, overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain" }}
    >
      <div ref={contentRef} style={{ position: "relative", padding: `0 ${RIGHT} 0 ${LEFT}` }}>
        {children}
      </div>
    </motion.div>
  )
}
