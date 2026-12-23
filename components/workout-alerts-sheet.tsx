"use client"

import { X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { type WorkoutAlert } from "@/hooks/useWorkoutAlerts"
import WorkoutAlertsBanner from "@/components/workout-alerts-banner"
import { SPRINGS } from "@/lib/motion"

interface WorkoutAlertsSheetProps {
  alerts: WorkoutAlert[]
  onDismiss: (id?: string) => void
  onClose: () => void
}

/**
 * Alerts live behind a dashboard telltale (see the indicator dot next to
 * settings) instead of an inline banner — surfacing them here, in a sheet the
 * user opens on purpose, keeps them from ever pushing the core layout around.
 *
 * Stacks above the floating tab bar (z-90), which otherwise covers its last
 * alert and the Dismiss button.
 */
export default function WorkoutAlertsSheet({ alerts, onDismiss, onClose }: WorkoutAlertsSheetProps) {
  return (
    <AnimatePresence>
      {alerts.length > 0 ? (
        <motion.div
          key="alerts-backdrop"
          className="fixed inset-0 z-[95]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          style={{ background: "rgba(0, 0, 0, 0.6)" }}
          onClick={onClose}
        />
      ) : null}
      {alerts.length > 0 ? (
        <motion.div
          key="alerts-sheet"
          className="fixed left-0 right-0 bottom-0 z-[96] px-5 pt-5"
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={SPRINGS.sheet}
          style={{
            background: "var(--background)",
            borderTop: "1px solid var(--ink-08)",
            borderRadius: "var(--radius-lg) var(--radius-lg) 0 0",
            paddingBottom: "calc(24px + env(safe-area-inset-bottom, 0px))",
            maxHeight: "70vh",
            overflowY: "auto",
          }}
        >
          <div className="flex items-center justify-between mb-4">
            <span
              className="font-label"
              style={{ fontSize: "9px", fontWeight: 600, letterSpacing: "0.14em", color: "var(--ink-50)", textTransform: "uppercase" as const }}
            >
              Flagged
            </span>
            <button
              onClick={onClose}
              aria-label="Close"
              type="button"
              style={{ background: "transparent", border: "none", color: "var(--ink-50)", padding: "4px", cursor: "pointer" }}
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>

          <WorkoutAlertsBanner alerts={alerts} onDismiss={onDismiss} className="" />
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
