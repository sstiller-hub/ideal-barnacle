import test from "node:test"
import assert from "node:assert/strict"
import { GROWTH_V2_WEEKLY } from "../lib/growth-v2-plan"
import { getSchedule, resetScheduleToGrowthV2FixedDays, runUpper1WednesdayMigration } from "../lib/schedule-storage"

const store: Record<string, string> = {}
const mockStorage = {
  getItem: (key: string) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
  setItem: (key: string, value: string) => {
    store[key] = value
  },
  removeItem: (key: string) => {
    delete store[key]
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k]
  },
}
;(globalThis as any).window = globalThis
;(globalThis as any).localStorage = mockStorage

const UPPER1 = { routineId: "growth-v2-upper-1", routineName: "Upper 1 – Chest + Lats" }
const LEGS2 = { routineId: "growth-v2-legs-2", routineName: "Legs 2 – Glutes + Hamstrings" }

function key(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function nextTuesday(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + ((2 - d.getDay() + 7) % 7 || 7))
  return d
}

function plusDays(date: Date, n: number) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}

test("default plan: Tuesday rests, Wednesday is Upper 1", () => {
  assert.equal(GROWTH_V2_WEEKLY[2], null)
  assert.equal(GROWTH_V2_WEEKLY[3]?.routineId, "growth-v2-upper-1")
})

test("moves a stored Tuesday Upper 1 onto a rest Wednesday", () => {
  mockStorage.clear()
  const tue = nextTuesday()
  const wed = plusDays(tue, 1)
  store.workout_schedule = JSON.stringify({ [key(tue)]: UPPER1, [key(wed)]: null })

  assert.equal(runUpper1WednesdayMigration(), true)
  const schedule = getSchedule()
  assert.equal(schedule[key(tue)], null)
  assert.deepEqual(schedule[key(wed)], UPPER1)
})

test("leaves Tuesday alone when Wednesday already holds a workout", () => {
  mockStorage.clear()
  const tue = nextTuesday()
  const wed = plusDays(tue, 1)
  store.workout_schedule = JSON.stringify({ [key(tue)]: UPPER1, [key(wed)]: LEGS2 })

  assert.equal(runUpper1WednesdayMigration(), false)
  const schedule = getSchedule()
  assert.deepEqual(schedule[key(tue)], UPPER1)
  assert.deepEqual(schedule[key(wed)], LEGS2)
})

test("runs once", () => {
  mockStorage.clear()
  const tue = nextTuesday()
  store.workout_schedule = JSON.stringify({})
  runUpper1WednesdayMigration()
  store.workout_schedule = JSON.stringify({ [key(tue)]: UPPER1 })
  assert.equal(runUpper1WednesdayMigration(), false)
  assert.deepEqual(getSchedule()[key(tue)], UPPER1)
})

test("reset to plan writes Tuesday rest and Wednesday Upper 1", () => {
  mockStorage.clear()
  resetScheduleToGrowthV2FixedDays(14)
  const tue = nextTuesday()
  const schedule = getSchedule()
  assert.equal(schedule[key(tue)], null)
  assert.deepEqual(schedule[key(plusDays(tue, 1))], UPPER1)
})
