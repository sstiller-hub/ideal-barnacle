import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

// Home's four faces: the day, the week, the month and your bests, all drawn
// with the same shapes. Swiping the picture or tapping the switcher changes
// face; the main button stays the day's one action throughout.

const NAMES = ["Upper 1 – Chest + Lats", "Legs 2 – Glutes + Hamstrings"]

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

const daysAgo = (days: number) => {
  const date = new Date()
  date.setHours(9, 0, 0, 0)
  date.setDate(date.getDate() - days)
  return date
}

const workout = (id: string, days: number, name: string, weight: number) => ({
  id,
  name,
  date: daysAgo(days).toISOString(),
  duration: 3000,
  exercises: [
    {
      id: "e1",
      name: "Incline Press Machine",
      targetSets: 2,
      targetReps: "6-9",
      completed: true,
      sets: [
        { weight, reps: 8, completed: true },
        { weight, reps: 7, completed: true },
      ],
    },
  ],
  stats: { totalSets: 2, completedSets: 2, totalVolume: weight * 15, totalReps: 15 },
})

async function open(page: Page, { history = [workout("w14", 14, NAMES[0], 180), workout("w7", 7, NAMES[0], 190)], rest = false } = {}) {
  await page.addInitScript(
    ({ seed, today, planned }) => {
      if (localStorage.getItem("faces-seeded")) return
      localStorage.setItem("faces-seeded", "1")
      localStorage.setItem("workout_history", JSON.stringify(seed))
      localStorage.setItem("workout_schedule", JSON.stringify({ [today]: planned }))
    },
    {
      seed: history,
      today: dayKey(new Date()),
      planned: rest ? null : { routineId: "growth-v2-upper-1", routineName: NAMES[0] },
    },
  )
  await page.goto("/")
  await expect(page.getByTestId("face-stage")).toBeVisible()
}

const title = (page: Page) => page.getByRole("heading", { level: 1 })
const rows = (page: Page) => page.getByTestId("face-rows")
const face = (page: Page, name: string) => page.getByRole("group", { name: "View" }).getByRole("button", { name })

// Share of the canvas with anything on it, to a tenth of a percent.
const inkOnCanvas = (page: Page) =>
  page.getByTestId("face-stage").locator("canvas").evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height)
    let painted = 0
    for (let index = 3; index < data.length; index += 4) if (data[index] > 20) painted += 1
    return Math.round((painted / (data.length / 4)) * 1000) / 10
  })

test("the shapes are drawn on every face, and settle", async ({ page }) => {
  await open(page)
  await expect.poll(() => inkOnCanvas(page)).toBeGreaterThan(2)
  for (const [option, least] of [["Week", 5], ["Month", 35], ["Best", 1], ["Today", 2]] as const) {
    await face(page, option).click()
    await page.waitForTimeout(1500)
    const settled = await inkOnCanvas(page)
    expect(settled, option).toBeGreaterThan(least)
    await page.waitForTimeout(200)
    expect(await inkOnCanvas(page), `${option} is still`).toBe(settled)
  }
})

test("the day: what it is, what to beat, and the whole plan a tap away", async ({ page }) => {
  await open(page)
  await expect(title(page)).toHaveText("Upper 1")
  await expect(page.getByTestId("face-sub")).toHaveText("Chest + Lats, 50 min, 2.9K to beat")
  await expect(page.getByTestId("face-stage")).toContainText("22 sets")
  await expect(rows(page)).toContainText("5 more")

  await page.getByRole("button", { name: /5 more/ }).click()
  const plan = page.getByRole("dialog", { name: "Upper 1 exercises" })
  await expect(plan.getByRole("listitem")).toHaveCount(7)
  await expect(plan).toContainText("Last 190 × 8, set 1")
  await plan.getByRole("button", { name: /Last time, 1 week ago/ }).click()
  await expect(page).toHaveURL(/\/history\/w7$/)
})

test("each face has its own title, and the main button never changes", async ({ page }) => {
  await open(page)
  const start = page.getByRole("button", { name: "Start Upper 1" })
  await expect(start).toBeVisible()

  await face(page, "Week").click()
  await expect(title(page)).toHaveText(/lb$/)
  await expect(rows(page)).toContainText("Last week")
  await expect(start).toBeVisible()

  await face(page, "Month").click()
  await expect(title(page)).toHaveText(new Date().toLocaleDateString("en-US", { month: "long" }))
  await expect(start).toBeVisible()

  await face(page, "Best").click()
  await expect(title(page)).toHaveText("190 × 8")
  await expect(page.getByTestId("face-sub")).toHaveText("Incline Press Machine, 1 week ago")
  await start.click()
  await expect(page).toHaveURL(/\/workout\/session\?routineId=growth-v2-upper-1/)
})

test.describe("swiping the picture", () => {
  const swipe = async (page: Page, from: number, to: number) => {
    const box = (await page.getByTestId("face-stage").boundingBox())!
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * from, y)
    await page.mouse.down()
    for (let step = 1; step <= 8; step += 1) {
      await page.mouse.move(box.x + box.width * (from + ((to - from) * step) / 8), y)
      await page.waitForTimeout(16)
    }
    await page.mouse.up()
  }

  test("moves one face at a time and stops at the ends", async ({ page }) => {
    await open(page)
    await swipe(page, 0.2, 0.9)
    await expect(face(page, "Today")).toHaveAttribute("aria-pressed", "true")
    await swipe(page, 0.9, 0.2)
    await expect(face(page, "Week")).toHaveAttribute("aria-pressed", "true")
    await swipe(page, 0.9, 0.2)
    await expect(face(page, "Month")).toHaveAttribute("aria-pressed", "true")
    await swipe(page, 0.2, 0.9)
    await expect(face(page, "Week")).toHaveAttribute("aria-pressed", "true")
  })

  test("across the month does not also pick the day under the finger", async ({ page }) => {
    await open(page)
    await face(page, "Month").click()
    await page.waitForTimeout(700)
    await swipe(page, 0.85, 0.15)
    await expect(face(page, "Best")).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByTestId("selected-day-label")).toHaveText("Today")
  })
})

test("picking a day in the month shows it, opens it, and Today comes back", async ({ page }) => {
  const history = [workout("w14", 14, NAMES[0], 180), workout("w7", 7, NAMES[0], 190)]
  await open(page, { history })
  await face(page, "Month").click()
  const day = daysAgo(7)
  if (day.getMonth() !== new Date().getMonth()) await page.getByRole("button", { name: "Previous month" }).click()
  const cell = page.getByTestId(`calendar-day-${dayKey(day)}`)
  await expect(cell).toHaveAttribute("data-status", "completed")
  await cell.click()
  await expect(rows(page)).toContainText("Upper 1")
  await expect(rows(page)).toContainText("1 of 1 exercises")

  await cell.click()
  await expect(title(page)).toHaveText("Upper 1")
  await expect(page.getByTestId("face-sub")).toHaveText(/^Done in 50 min/)
  await expect(rows(page)).toContainText("+150 lb")
  await expect(page.getByRole("button", { name: "View workout" })).toBeVisible()

  await page.getByRole("button", { name: "Back to today" }).click()
  await expect(page.getByTestId("selected-day-label")).toHaveText("Today")
  await expect(page.getByRole("button", { name: "Start Upper 1" })).toBeVisible()
})

test("a rest day points at the next workout", async ({ page }) => {
  await open(page, { rest: true })
  await expect(title(page)).toHaveText("Rest")
  await expect(page.getByTestId("face-sub")).toHaveText(/ is next, /)
  await expect(page.getByTestId("home-day-action")).toHaveText(/^Start .+ anyway$/)
  await rows(page).getByRole("button", { name: /^Next, / }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
})

test("with nothing logged, every face still has something true to say", async ({ page }) => {
  await open(page, { history: [] })
  await face(page, "Week").click()
  await expect(title(page)).toHaveText("0 lb")
  await face(page, "Month").click()
  await expect(page.getByTestId("face-sub")).toHaveText("No workouts logged")
  await face(page, "Best").click()
  await expect(title(page)).toHaveText("No bests yet")
})

test.describe("fits", () => {
  for (const [name, viewport] of Object.entries({
    phone: { width: 390, height: 844 },
    "small phone": { width: 375, height: 667 },
    "unfolded foldable": { width: 880, height: 780 },
  })) {
    test(`${name} without scrolling`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await open(page)
      for (const option of ["Today", "Week", "Month", "Best"]) {
        await face(page, option).click()
        const [height, width] = await page.evaluate(() => [
          document.documentElement.scrollHeight - window.innerHeight,
          document.documentElement.scrollWidth - window.innerWidth,
        ])
        expect(height, option).toBeLessThanOrEqual(0)
        expect(width, option).toBeLessThanOrEqual(0)
      }
    })
  }
})

test("every face passes the accessibility check", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  for (const option of ["Today", "Week", "Month", "Best"]) {
    await face(page, option).click()
    await page.waitForTimeout(500)
    const results = await new AxeBuilder({ page: page as any }).exclude("nextjs-portal").analyze()
    expect(results.violations, option).toEqual([])
  }
})
