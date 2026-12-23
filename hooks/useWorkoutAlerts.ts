"use client"

import { useEffect, useState } from "react"
import { supabase } from "@/lib/supabase"

export interface WorkoutAlert {
  id: string
  exercise_name: string
  flag: "BUMP_DUE" | "REGRESSION" | "STALE" | "BUMP_TOO_AGGRESSIVE"
  tier: 1 | 2
  message: string
  action: string
  created_at: string
  workout_id: string
}

export const FLAG_LABELS = {
  BUMP_DUE: "Ready for more weight",
  REGRESSION: "Slipping",
  STALE: "Stalled",
  BUMP_TOO_AGGRESSIVE: "Last jump was too big",
} as const

async function fetchUnseenAlerts(workoutId: string): Promise<WorkoutAlert[]> {
  if (!supabase) return []

  const { data, error } = await supabase
    .from("workout_alerts")
    .select("id, exercise_name, flag, tier, message, action, created_at, workout_id")
    .is("seen_at", null)
    .lte("tier", 2)
    .eq("workout_id", workoutId)
    .order("tier", { ascending: true }) // Tier 1 first
    .order("created_at", { ascending: false }) // Newest first within tier

  if (error) {
    console.error("Failed to fetch workout alerts:", error)
    return []
  }
  return data || []
}

/** A dismissed alert never comes back. */
async function markAlertSeen(alertId: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from("workout_alerts")
    .update({ seen_at: new Date().toISOString() })
    .eq("id", alertId)

  if (error) console.error("Failed to mark alert seen:", error)
}

/** How long to wait before looking, each time. */
const LOOKS = [0, 2000, 4500]

/**
 * The exercises one workout flagged, for its summary. Home deliberately shows
 * none: across every past workout they pile up into a number nobody acts on.
 *
 * The server works these out while it saves the workout, which starts only
 * moments before the summary opens. So look again a couple of times, and stop
 * as soon as something is there.
 */
export function useWorkoutAlerts(workoutId: string | null) {
  const [alerts, setAlerts] = useState<WorkoutAlert[]>([])

  useEffect(() => {
    setAlerts([])
    if (!workoutId || !supabase) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const look = (attempt: number) => {
      void fetchUnseenAlerts(workoutId).then((data) => {
        if (cancelled) return
        if (data.length > 0) setAlerts(data)
        else if (attempt + 1 < LOOKS.length) timer = setTimeout(() => look(attempt + 1), LOOKS[attempt + 1])
      })
    }
    look(0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [workoutId])

  const dismiss = async (alertId: string) => {
    setAlerts((prev) => prev.filter((alert) => alert.id !== alertId))
    await markAlertSeen(alertId)
  }

  return { alerts, dismiss }
}
