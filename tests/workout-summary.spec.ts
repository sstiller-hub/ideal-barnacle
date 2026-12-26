import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

// The workout summary: the session against last time on one dial, then a tile
// per exercise that opens to its sets.

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString()

const exercise = (id: string, name: string, sets: [number, number][], extra = {}) => ({
  id,
  name,
  targetSets: sets.length,
  targetReps: "6-8",
  restTime: 90,
  completed: true,
  sets: sets.map(([weight, reps]) => ({ weight, reps, completed: true })),
  ...extra,
})

const workout = (id: string, days: number, exercises: unknown[]) => ({
  id,
  name: "Upper Body – Rows, Chest & Arms",
  date: daysAgo(days),
  duration: 1800,
  exercises,
  stats: { totalSets: 0, completedSets: 0, totalVolume: 0, totalReps: 0 },
})

const now = workout("now", 0, [
  exercise("ex-1", "Overhand Row", [[105, 8], [100, 7]], { rating: "thumbs_up" }),
  exercise("ex-2", "Cable Curl", [[30, 10]]),
])
const last = workout("last", 7, [
  exercise("ex-1", "Overhand Row", [[100, 8], [100, 7]]),
  exercise("ex-2", "Cable Curl", [[30, 11]]),
])

async function open(page: Page, history: unknown[], id = "now") {
  await page.addInitScript((seed) => localStorage.setItem("workout_history", JSON.stringify(seed)), history)
  await page.goto(`/workout-summary?workoutId=${id}`)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Upper Body")
}

const tile = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name })
const toggle = (page: Page, name: string) => tile(page, name).getByRole("button", { expanded: false })

test("says what the workout was and how it compares", async ({ page }) => {
  await open(page, [now, last])
  await expect(page.getByText("Rows, Chest & Arms", { exact: true })).toBeVisible()
  // 1,840 lb against 1,830.
  await expect(page.getByTestId("summary-result")).toContainText("1,840 lb lifted")
  await expect(page.getByTestId("summary-result")).toContainText("Last time 1.8K")
  await expect(page.getByTestId("summary-verdict")).toHaveText("10 lb more than last time")
  await expect(page.getByText("1 of 2 exercises")).toBeVisible()
  await expect(tile(page, "Overhand Row")).toContainText("+40 lb")
  await expect(tile(page, "Cable Curl")).toContainText("−30 lb")
})

test("an exercise opens to its sets, one at a time", async ({ page }) => {
  await open(page, [now, last])
  await toggle(page, "Overhand Row").click()
  const row = tile(page, "Overhand Row")
  await expect(row).toContainText("105 × 8")
  await expect(row).toContainText("Personal best")
  await expect(row).toContainText("was 100 × 8")
  // Logged back when exercises were rated: kept, but not shown.
  await expect(row).not.toContainText("Felt good")

  await toggle(page, "Cable Curl").click()
  await expect(tile(page, "Cable Curl")).toContainText("was 30 × 11")
  await expect(row).not.toContainText("was 100 × 8")

  await page.getByRole("button", { name: "Cable Curl history" }).click()
  await expect(page).toHaveURL(/\/exercise\/Cable%20Curl/)
})

test("the first time through there is nothing to beat, and it says so", async ({ page }) => {
  await open(page, [now])
  await expect(page.getByTestId("summary-verdict")).toHaveText("First time, so this is the one to beat")
  await expect(page.getByText("Beat last time")).toHaveCount(0)
})

test("every way on from here", async ({ page }) => {
  await open(page, [now, last])
  for (const [name, url] of [
    ["Workout details", /\/history\/now$/],
    ["All workouts", /\/history$/],
    ["Start another workout", /\/workout$/],
    ["Done", /:\d+\/$/],
  ] as const) {
    await page.getByRole("button", { name }).click()
    await expect(page).toHaveURL(url)
    await page.goto("/workout-summary?workoutId=now")
  }
})

test("four sets that happen to pair up are still four sets", async ({ page }) => {
  const fours: [number, number][] = [[165, 8], [165, 8], [165, 7], [165, 7]]
  const old = { ...workout("old", 0, [exercise("ex-1", "Overhand Row", fours)]), date: "2026-06-01T12:00:00.000Z" }
  await open(page, [workout("now", 0, [exercise("ex-1", "Overhand Row", fours)]), old])
  await expect(tile(page, "Overhand Row")).toContainText("4 sets")
  await expect(page.getByTestId("summary-result")).toContainText("4,950 lb lifted")
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("workout_history")!).map((entry: any) => entry.exercises[0].sets.length),
  )
  // Workouts from when sets really were saved twice are still repaired.
  expect(stored).toEqual([4, 2])
})

test("a workout that isn't there leads home", async ({ page }) => {
  await page.goto("/workout-summary?workoutId=nope")
  await expect(page.getByRole("heading", { name: "Workout not found" })).toBeVisible()
  await page.getByRole("button", { name: "Back to Home" }).click()
  await expect(page).toHaveURL(/:\d+\/$/)
})

test("passes the accessibility check, open and closed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page, [now, last])
  const check = async (what: string) => {
    await page.waitForTimeout(900)
    const results = await new AxeBuilder({ page: page as any }).exclude("nextjs-portal").analyze()
    expect(results.violations, what).toEqual([])
  }
  await check("closed")
  await toggle(page, "Overhand Row").click()
  await check("open")
})
