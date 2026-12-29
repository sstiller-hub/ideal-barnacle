import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

// On the iPhone Duo's outer display the workout controls stand in the status
// icons' strip, under the camera. Everywhere else they stay at the bottom.

const DUO = { width: 461, height: 678 }
const STRIP = 84
// Where the camera, two Live Activities, the time and the battery end.
const ICONS_END = 237
const HOME_INDICATOR = 34

const NAMES = ["Overhand Row", "Incline Dumbbell Bench"]
const routine = {
  id: "rail-routine",
  name: "Rail Routine",
  description: "",
  estimatedTime: "30 min",
  category: "Test",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  exercises: NAMES.map((name, i) => ({ id: `ex-${i}`, name, type: "strength", targetSets: 1, targetReps: "8-10", notes: "Rest 2m" })),
}
const past = {
  id: "past",
  name: "Rail Routine",
  date: new Date(Date.now() - 7 * 86400000).toISOString(),
  duration: 1800,
  exercises: NAMES.map((name, i) => ({
    id: `ex-${i}`,
    name,
    targetSets: 1,
    targetReps: "8-10",
    completed: true,
    sets: [{ id: `p-${i}`, weight: 102.5, reps: 12, completed: true }],
  })),
  stats: { totalSets: 2, completedSets: 2, totalVolume: 2460, totalReps: 24 },
}

async function setInsets(page: Page, right: number) {
  const client = await page.context().newCDPSession(page)
  await client.send("Emulation.setSafeAreaInsetsOverride" as any, {
    insets: { top: 0, left: 0, right, bottom: HOME_INDICATOR },
  } as any)
  return client
}

async function start(page: Page) {
  await page.addInitScript(
    ([routineSeed, historySeed]) => {
      if (localStorage.getItem("rail-seeded")) return
      localStorage.setItem("rail-seeded", "1")
      localStorage.setItem("workout_routines_v2", JSON.stringify([routineSeed]))
      localStorage.setItem("workout_history", JSON.stringify([historySeed]))
    },
    [routine, past] as const,
  )
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)
  await expect(page.getByRole("heading", { name: NAMES[0] })).toBeVisible()
}

const controls = (page: Page) => page.getByTestId("cluster-controls")
const action = (page: Page) => page.getByTestId("cluster-action")

/** Every button is under the icons, inside the strip, big enough, and apart from the others. */
async function expectInStrip(page: Page) {
  await page.waitForTimeout(600)
  const boxes = await controls(page)
    .getByRole("button")
    .evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const { left, right, top, bottom } = node.getBoundingClientRect()
          return { name: node.getAttribute("aria-label") ?? node.textContent ?? "", left, right, top, bottom }
        })
        .sort((a, b) => a.top - b.top),
    )
  expect(boxes).toHaveLength(7)
  boxes.forEach((box, index) => {
    expect(box.left, box.name).toBeGreaterThanOrEqual(DUO.width - STRIP)
    expect(box.right, box.name).toBeLessThanOrEqual(DUO.width - 8)
    expect(box.top, box.name).toBeGreaterThan(ICONS_END)
    expect(box.bottom, box.name).toBeLessThanOrEqual(DUO.height - HOME_INDICATOR + 0.5)
    expect(box.right - box.left, box.name).toBeGreaterThanOrEqual(44)
    expect(box.bottom - box.top, box.name).toBeGreaterThanOrEqual(43.5)
    if (index > 0) expect(box.top, box.name).toBeGreaterThanOrEqual(boxes[index - 1].bottom - 0.5)
  })
  return boxes.map((box) => box.name)
}

/** The label's corners stay inside the round ends of the button. */
async function expectLabelFits(page: Page) {
  const spill = await action(page).evaluate((button) => {
    const outer = button.getBoundingClientRect()
    const radius = Math.min(outer.width, outer.height) / 2
    const cx = outer.left + outer.width / 2
    const [topY, bottomY] = [outer.top + radius, outer.bottom - radius]
    return Array.from(button.querySelectorAll("span span")).flatMap((line) => {
      const range = document.createRange()
      range.selectNodeContents(line)
      const text = range.getBoundingClientRect()
      // Letters fill the middle of their line box, not all of it.
      const [top, bottom] = [text.top + text.height * 0.2, text.bottom - text.height * 0.2]
      return [text.left, text.right]
        .flatMap((x) => [[x, top], [x, bottom]])
        .filter(([x, y]) => Math.hypot(x - cx, y - Math.min(Math.max(y, topY), bottomY)) > radius)
        .map(() => line.textContent)
    })
  })
  expect(spill).toEqual([])
}

test("on the Duo a whole workout runs from the strip under the camera", async ({ page }) => {
  await page.setViewportSize(DUO)
  await setInsets(page, STRIP)
  await start(page)

  expect(await expectInStrip(page)).toEqual([
    "Reorder exercises",
    "Both gauges",
    "Gauges and set list",
    "Exercise options",
    expect.stringMatching(/^Increase weight/),
    "Log 102.5 × 12",
    expect.stringMatching(/^Decrease weight/),
  ])
  await expectLabelFits(page)

  await page.getByRole("button", { name: /^Increase weight/ }).click()
  await expect(action(page)).not.toHaveAccessibleName("Log 102.5 × 12")
  await page.getByRole("button", { name: /^Decrease weight/ }).click()
  await expect(action(page)).toHaveAccessibleName("Log 102.5 × 12")

  await action(page).click()
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  expect(await expectInStrip(page)).toEqual(expect.arrayContaining(["+30", "−30"]))
  await expectLabelFits(page)
  await action(page).click()

  // Back on the finished exercise, the button leads to the open one.
  await page.getByRole("button", { name: /^Exercise 1 of 2/ }).click()
  await expect(action(page)).toHaveAccessibleName("Next exercise")
  await expectInStrip(page)
  await expectLabelFits(page)
  await action(page).click()

  await action(page).click()
  await expect(action(page)).toHaveAccessibleName("Finish workout")
  await expectInStrip(page)
  await expectLabelFits(page)
  await action(page).click()
  await page.waitForURL(/workout-summary/)
})

test("the page takes the height the controls gave up", async ({ page }) => {
  await page.setViewportSize(DUO)
  await setInsets(page, STRIP)
  await start(page)
  await expectInStrip(page)
  const pager = (await page.getByTestId("exercise-pager").boundingBox())!
  expect(Math.round(pager.y + pager.height)).toBe(DUO.height - HOME_INDICATOR)
  expect(Math.round(pager.x + pager.width)).toBe(DUO.width - STRIP)

  await page.getByRole("button", { name: "Gauges and set list" }).click()
  await page.waitForTimeout(600)
  const list = await page.getByTestId("set-list").first().evaluate((node) => node.scrollHeight - node.clientHeight)
  expect(list).toBeLessThanOrEqual(0)
})

test("the sheets still open from the strip", async ({ page }) => {
  await page.setViewportSize(DUO)
  await setInsets(page, STRIP)
  await start(page)
  await page.getByRole("button", { name: "Exercise options" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("button", { name: "Reorder exercises" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
})

test("the controls make way while a number is typed, and come back", async ({ page }) => {
  await page.setViewportSize(DUO)
  await setInsets(page, STRIP)
  await start(page)
  await page.getByLabel("Weight, set 1").first().focus()
  await expect(page.getByTestId("set-keyboard-bar")).toBeVisible()
  await expect(controls(page)).toBeHidden()
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await expect(controls(page)).toBeVisible()
})

test("a display without the strip, or without room in it, keeps them at the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setInsets(page, 0)
  await start(page)
  const atTheBottom = async () => {
    await expect(controls(page)).toHaveAttribute("data-rail", "false")
    const [pager, box] = [await page.getByTestId("exercise-pager").boundingBox(), await action(page).boundingBox()]
    expect(box!.y).toBeGreaterThan(pager!.y + pager!.height)
    expect(box!.width).toBeGreaterThan(120)
  }
  await atTheBottom()

  await page.setViewportSize({ width: DUO.width, height: 600 })
  await setInsets(page, STRIP)
  await atTheBottom()
})

test("an inset reported late still moves them, and the exercise stays put", async ({ page }) => {
  await page.setViewportSize(DUO)
  await setInsets(page, 0)
  await start(page)
  await page.getByRole("button", { name: /^Exercise 2 of 2/ }).click()
  await page.waitForTimeout(600)
  await expect(controls(page)).toHaveAttribute("data-rail", "false")
  await setInsets(page, STRIP)
  await expect(controls(page)).toHaveAttribute("data-rail", "true")
  await expectInStrip(page)
  await expect(page.locator('[aria-current="step"]')).toHaveAccessibleName(/^Exercise 2 of 2/)
})

test("the strip passes the accessibility check", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize(DUO)
  await setInsets(page, STRIP)
  await start(page)
  await page.waitForTimeout(500)
  const check = () => new AxeBuilder({ page: page as any }).exclude("nextjs-portal").analyze()
  expect((await check()).violations).toEqual([])
  await action(page).click()
  await page.waitForTimeout(500)
  expect((await check()).violations).toEqual([])
})
