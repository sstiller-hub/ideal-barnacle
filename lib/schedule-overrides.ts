// Doing a different workout than the plan says, on one day.
//
// The phone's own schedule is what every screen reads, so a pick takes effect
// at once and stays. It is then sent to Supabase so other devices can follow;
// if that fails, it is kept and tried again. A failed save never undoes a pick.

import type { SupabaseClient } from "@supabase/supabase-js"
import { setRestDay, setScheduledWorkout, type ScheduledWorkout } from "@/lib/schedule-storage"
import { supabase } from "@/lib/supabase"
import { deriveWorkoutType } from "@/lib/workout-type"

type Client = SupabaseClient | null

/** Picks not sent yet: day → workout, or null for rest. */
const UNSENT_KEY = "schedule_overrides_unsent_v1"
/** The version of each day's online pick this phone already has. */
const SEEN_KEY = "schedule_overrides_seen_v1"
const UNIQUE_VIOLATION = "23505"

function read<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, T>
  } catch {
    return {}
  }
}
const write = (key: string, value: Record<string, unknown>) => localStorage.setItem(key, JSON.stringify(value))

const getDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

function dateFromKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number)
  return new Date(year, month - 1, day)
}

function applyLocally(dateKey: string, workout: ScheduledWorkout | null) {
  if (workout) setScheduledWorkout(dateFromKey(dateKey), workout)
  else setRestDay(dateFromKey(dateKey))
}

/** Makes `workout` (null for rest) that day's workout, here and now. */
export function chooseWorkoutForDate(date: Date, workout: ScheduledWorkout | null): void {
  const dateKey = getDateKey(date)
  applyLocally(dateKey, workout)
  write(UNSENT_KEY, { ...read(UNSENT_KEY), [dateKey]: workout })
}

async function send(client: SupabaseClient, userId: string, dateKey: string, workout: ScheduledWorkout | null) {
  const pick = {
    routine_id: workout?.routineId ?? null,
    routine_name: workout?.routineName ?? null,
    is_override: true,
    workout_type: deriveWorkoutType(workout?.routineName),
  }
  // Not an upsert: the unique index on these columns is a partial one, and
  // Postgres refuses ON CONFLICT against it.
  const update = () =>
    client
      .from("workout_sessions")
      .update(pick)
      .eq("user_id", userId)
      .eq("status", "scheduled")
      .eq("scheduled_date", dateKey)
      .select("updated_at")
  const updated = await update()
  if (updated.error || (updated.data && updated.data.length > 0)) return updated

  const inserted = await client
    .from("workout_sessions")
    .insert({
      ...pick,
      user_id: userId,
      status: "scheduled",
      scheduled_date: dateKey,
      // Nothing has started, but the column is required.
      started_at: dateFromKey(dateKey).toISOString(),
    })
    .select("updated_at")
  // Another device got there between the two.
  return inserted.error?.code === UNIQUE_VIOLATION ? update() : inserted
}

async function pushUnsent(client: SupabaseClient, userId: string): Promise<void> {
  for (const [dateKey, workout] of Object.entries(read<ScheduledWorkout | null>(UNSENT_KEY))) {
    const { data, error } = await send(client, userId, dateKey, workout)
    if (error || !data?.[0]) {
      console.warn("Schedule change not sent yet", error)
      continue
    }
    write(SEEN_KEY, { ...read(SEEN_KEY), [dateKey]: data[0].updated_at })
    // Unless it was changed again while this was on its way.
    const unsent = read<ScheduledWorkout | null>(UNSENT_KEY)
    if (JSON.stringify(unsent[dateKey]) === JSON.stringify(workout)) {
      delete unsent[dateKey]
      write(UNSENT_KEY, unsent)
    }
  }
}

/** Takes on picks made elsewhere. Returns whether anything here changed. */
async function pullPicks(client: SupabaseClient, userId: string): Promise<boolean> {
  const today = getDateKey(new Date())
  const { data, error } = await client
    .from("workout_sessions")
    .select("scheduled_date,routine_id,routine_name,updated_at")
    .eq("user_id", userId)
    .eq("status", "scheduled")
    .gte("scheduled_date", today)
  if (error || !data) return false

  const unsent = read<ScheduledWorkout | null>(UNSENT_KEY)
  const seen = read<string>(SEEN_KEY)
  // Only versions not seen before, so an old pick can't undo a newer change to
  // the weekly schedule.
  const fresh = data.filter((row) => !(row.scheduled_date in unsent) && seen[row.scheduled_date] !== row.updated_at)
  for (const row of fresh) {
    applyLocally(
      row.scheduled_date,
      row.routine_id && row.routine_name ? { routineId: row.routine_id, routineName: row.routine_name } : null,
    )
    seen[row.scheduled_date] = row.updated_at
  }
  write(SEEN_KEY, Object.fromEntries(Object.entries(seen).filter(([dateKey]) => dateKey >= today)))
  return fresh.length > 0
}

let running: Promise<boolean> = Promise.resolve(false)

/**
 * Sends picks made here and fetches ones made elsewhere. One at a time, in the
 * order asked for. Resolves to whether this phone's schedule changed.
 */
export function syncScheduleOverrides(client: Client = supabase): Promise<boolean> {
  running = running
    .catch(() => false)
    .then(async () => {
      if (!client) {
        localStorage.removeItem(UNSENT_KEY)
        return false
      }
      const { data } = await client.auth.getSession()
      const userId = data.session?.user?.id
      if (!userId) return false
      await pushUnsent(client, userId)
      return pullPicks(client, userId)
    })
    .catch((error) => {
      console.warn("Schedule sync failed", error)
      return false
    })
  return running
}
