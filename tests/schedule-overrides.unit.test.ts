import test, { beforeEach } from "node:test"
import assert from "node:assert/strict"

const store: Record<string, string> = {}
;(globalThis as any).window = globalThis
;(globalThis as any).localStorage = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => {
    store[key] = value
  },
  removeItem: (key: string) => {
    delete store[key]
  },
}

import { chooseWorkoutForDate, syncScheduleOverrides } from "../lib/schedule-overrides"
import { getScheduledWorkoutForDate, setScheduledWorkout } from "../lib/schedule-storage"

const LEGS = { routineId: "legs-1", routineName: "Legs 1 – Quad Dominant" }
const UPPER = { routineId: "upper-1", routineName: "Upper 1 – Chest + Lats" }
const today = new Date()
const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`

/** The parts of workout_sessions that matter, with the rules the real table has. */
function fakeDatabase() {
  let clock = 0
  const rows: any[] = []
  const state = { rows, offline: false }
  const from = () => {
    const filters: ((row: any) => boolean)[] = []
    let act: () => any = () => ({ data: rows.filter((row) => filters.every((filter) => filter(row))), error: null })
    const query: any = {
      select: () => query,
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), query),
      gte: (column: string, value: string) => (filters.push((row) => row[column] >= value), query),
      update: (values: any) => {
        act = () => {
          const matched = rows.filter((row) => filters.every((filter) => filter(row)))
          matched.forEach((row) => Object.assign(row, values, { updated_at: `t${++clock}` }))
          return { data: matched, error: null }
        }
        return query
      },
      insert: (row: any) => {
        act = () => {
          if (!row.started_at) return { data: null, error: { code: "23502", message: "started_at is null" } }
          if (rows.some((other) => other.scheduled_date === row.scheduled_date && other.status === row.status))
            return { data: null, error: { code: "23505", message: "duplicate" } }
          const saved = { ...row, updated_at: `t${++clock}` }
          rows.push(saved)
          return { data: [saved], error: null }
        }
        return query
      },
      upsert: () => {
        act = () => ({ data: null, error: { code: "42P10", message: "no matching unique constraint" } })
        return query
      },
      then: (resolve: any) => resolve(state.offline ? { data: null, error: { message: "offline" } } : act()),
    }
    return query
  }
  return { state, client: { from, auth: { getSession: async () => ({ data: { session: { user: { id: "me" } } } }) } } as any }
}

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key]
})

test("a pick shows at once, reaches the database, and stays", async () => {
  const { state, client } = fakeDatabase()
  setScheduledWorkout(today, UPPER)
  chooseWorkoutForDate(today, LEGS)
  assert.deepEqual(getScheduledWorkoutForDate(today), LEGS)
  assert.equal(await syncScheduleOverrides(client), false)
  assert.equal(state.rows.length, 1)
  assert.equal(state.rows[0].routine_id, "legs-1")
  assert.deepEqual(getScheduledWorkoutForDate(today), LEGS)

  // Changing your mind updates the same row; rest is a pick like any other.
  chooseWorkoutForDate(today, null)
  await syncScheduleOverrides(client)
  assert.equal(state.rows.length, 1)
  assert.equal(state.rows[0].routine_id, null)
  assert.equal(getScheduledWorkoutForDate(today), null)
})

test("offline, the pick is kept and sent later", async () => {
  const { state, client } = fakeDatabase()
  state.offline = true
  chooseWorkoutForDate(today, LEGS)
  await syncScheduleOverrides(client)
  assert.deepEqual(getScheduledWorkoutForDate(today), LEGS)
  assert.equal(state.rows.length, 0)
  state.offline = false
  await syncScheduleOverrides(client)
  assert.equal(state.rows[0].routine_id, "legs-1")
})

test("a pick made on another device arrives, but never over one made here", async () => {
  const { state, client } = fakeDatabase()
  const theirs = {
    user_id: "me",
    status: "scheduled",
    scheduled_date: todayKey,
    routine_id: UPPER.routineId,
    routine_name: UPPER.routineName,
    updated_at: "a",
  }
  state.rows.push(theirs)
  assert.equal(await syncScheduleOverrides(client), true)
  assert.deepEqual(getScheduledWorkoutForDate(today), UPPER)

  chooseWorkoutForDate(today, LEGS)
  await syncScheduleOverrides(client)
  assert.deepEqual(getScheduledWorkoutForDate(today), LEGS)
  assert.equal(state.rows[0].routine_id, "legs-1")
})

test("an old pick doesn't undo a later change to the weekly schedule", async () => {
  const { client } = fakeDatabase()
  chooseWorkoutForDate(today, LEGS)
  await syncScheduleOverrides(client)
  setScheduledWorkout(today, UPPER)
  assert.equal(await syncScheduleOverrides(client), false)
  assert.deepEqual(getScheduledWorkoutForDate(today), UPPER)
})
