"use client"

import type React from "react"
import { AnimatePresence, motion } from "motion/react"
import { SPRINGS } from "@/lib/motion"

/** The sheet every rebuilt screen uses: a title, Done, and whatever it holds. */
export function Sheet({
  open,
  onOpenChange,
  label,
  title,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** For screen readers. */
  label: string
  title: React.ReactNode
  children: React.ReactNode
}) {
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
          style={{ background: "rgba(0,0,0,0.6)" }}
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
              <h2 style={{ fontSize: 20, lineHeight: "26px", fontWeight: 500, letterSpacing: "-0.01em" }}>{title}</h2>
              <button type="button" onClick={() => onOpenChange(false)} className="cluster-pill" style={{ flexShrink: 0 }}>
                Done
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
