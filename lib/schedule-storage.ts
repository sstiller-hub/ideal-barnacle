// Storage for manually scheduled workouts by date
import { GROWTH_V2_WEEKLY } from "@/lib/growth-v2-plan"

const SCHEDULE_KEY = "workout_schedule"
const UPPER1_WEDNESDAY_KEY = "upper1_wednesday_move_v1"
const UPPER1_ROUTINE_ID = "growth-v2-upper-1"

export type ScheduledWorkout = {
  routineId: string
  routineName: string
}

export type DayOfWeek = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun"

type ScheduleMap = Record<string, ScheduledWorkout | null> // key is YYYY-MM-DD, null means rest day

function getDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

const DAY_ORDER: DayOfWeek[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const DAY_TO_INDEX: Record<DayOfWeek, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}
const INDEX_TO_DAY: Record<number, DayOfWeek> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
}

export function getSchedule(): ScheduleMap {
  if (typeof window === "undefined") return {}
  const stored = localStorage.getItem(SCHEDULE_KEY)
  if (!stored) return {}
  try {
    return JSON.parse(stored) as ScheduleMap
  } catch {
    return {}
  }
}

export function getScheduledWorkoutForDate(date: Date): ScheduledWorkout | null | undefined {
  const schedule = getSchedule()
  const key = getDateKey(date)
  const entry = schedule[key]
  return entry // undefined means no manual override, null means rest day
}

export function setScheduledWorkout(date: Date, workout: ScheduledWorkout): void {
  const schedule = getSchedule()
  const key = getDateKey(date)
  schedule[key] = workout
  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule))
}

export function setRestDay(date: Date): void {
  const schedule = getSchedule()
  const key = getDateKey(date)
  schedule[key] = null
  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule))
}

export function removeScheduledWorkout(date: Date): void {
  const schedule = getSchedule()
  const key = getDateKey(date)
  delete schedule[key]
  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule))
}

export function clearSchedule(): void {
  localStorage.removeItem(SCHEDULE_KEY)
}

export function resetScheduleToGrowthV2FixedDays(daysAhead = 365): void {
  if (typeof window === "undefined") return
  const schedule: ScheduleMap = {}
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  for (let offset = 0; offset < daysAhead; offset += 1) {
    const date = new Date(today)
    date.setDate(today.getDate() + offset)
    const key = getDateKey(date)
    const day = date.getDay()
    schedule[key] = GROWTH_V2_WEEKLY[day] ?? null
  }

  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule))
}

export function getWeeklySchedule(): Record<DayOfWeek, ScheduledWorkout | null> {
  const schedule = getSchedule()
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const weekly: Record<DayOfWeek, ScheduledWorkout | null> = {
    Mon: null,
    Tue: null,
    Wed: null,
    Thu: null,
    Fri: null,
    Sat: null,
    Sun: null,
  }

  DAY_ORDER.forEach((dayKey) => {
    const targetDay = DAY_TO_INDEX[dayKey]
    const offset = (targetDay - today.getDay() + 7) % 7
    const date = new Date(today)
    date.setDate(today.getDate() + offset)
    const key = getDateKey(date)
    if (Object.prototype.hasOwnProperty.call(schedule, key)) {
      weekly[dayKey] = schedule[key] ?? null
      return
    }
    weekly[dayKey] = GROWTH_V2_WEEKLY[targetDay] ?? null
  })

  return weekly
}

export function setWeeklySchedule(next: Record<DayOfWeek, ScheduledWorkout | null>): void {
  if (typeof window === "undefined") return
  const schedule: ScheduleMap = {}
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  for (let offset = 0; offset < 365; offset += 1) {
    const date = new Date(today)
    date.setDate(today.getDate() + offset)
    const key = getDateKey(date)
    const dayKey = INDEX_TO_DAY[date.getDay()]
    schedule[key] = next[dayKey] ?? null
  }

  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule))
}

/**
 * One-time move of Upper 1 from Tuesday to Wednesday in a stored schedule.
 * "Reset to plan" and the weekly editor write a year of explicit days, so the
 * new default alone would never reach them. For each upcoming Tuesday that
 * still holds Upper 1, Upper 1 moves to the next day and Tuesday becomes rest —
 * but only when that Wednesday is a rest day or unset, so a workout someone
 * deliberately put on a Wednesday is left alone. Returns true if it changed
 * anything.
 */
export function runUpper1WednesdayMigration(): boolean {
  if (typeof window === "undefined") return false
  if (localStorage.getItem(UPPER1_WEDNESDAY_KEY)) return false

  const schedule = getSchedule()
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayKey = getDateKey(today)
  let changed = false

  for (const [key, entry] of Object.entries(schedule)) {
    if (key < todayKey || entry?.routineId !== UPPER1_ROUTINE_ID) continue
    const [y, m, d] = key.split("-").map(Number)
    const date = new Date(y, m - 1, d)
    if (date.getDay() !== 2) continue
    const wednesday = new Date(date)
    wednesday.setDate(date.getDate() + 1)
    const wedKey = getDateKey(wednesday)
    if (schedule[wedKey]) continue
    schedule[wedKey] = entry
    schedule[key] = null
    changed = true
  }

  if (changed) localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule))
  localStorage.setItem(UPPER1_WEDNESDAY_KEY, new Date().toISOString())
  return changed
}
