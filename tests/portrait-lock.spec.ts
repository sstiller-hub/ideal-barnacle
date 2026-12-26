/**
 * A phone held sideways must still get the complete portrait app: PortraitLock
 * rotates it, and scrolling, overlays and gestures have to follow the rotation.
 */
import { test, expect, type Page } from "@playwright/test"

const PORTRAIT = { width: 390, height: 844 }
const LANDSCAPE = { width: 844, height: 390 }

test.use({ viewport: LANDSCAPE, hasTouch: true, isMobile: true })

// Emulation reports angle 0 at any size, so set the angle the phone would.
const setAngle = (page: Page, angle: number) =>
  page.addInitScript((value) => {
    Object.defineProperty(ScreenOrientation.prototype, "angle", { configurable: true, get: () => value })
  }, angle)

const touchDrag = async (page: Page, from: { x: number; y: number }, by: { x: number; y: number }) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] })
  for (let i = 1; i <= 12; i += 1) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + (by.x * i) / 12, y: from.y + (by.y * i) / 12 }],
    })
    await page.waitForTimeout(20)
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}

const center = async (locator: ReturnType<Page["locator"]>) => {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

// Enough logged that History is taller than the screen.
const seedHistory = (page: Page) =>
  page.addInitScript(() => {
    localStorage.setItem("workout_history", JSON.stringify([0, 1, 2, 3].map((week) => ({
      id: `w${week}`, name: "Lock Workout", date: new Date(Date.now() - week * 7 * 86400000).toISOString(), duration: 1800,
      exercises: Array.from({ length: 10 }, (_, i) => ({
        id: `x${i}`, name: `Exercise ${i}`, targetSets: 3, targetReps: "8",
        sets: [0, 1, 2].map(() => ({ weight: 100, reps: 8, completed: true })),
      })),
      stats: { totalSets: 30, completedSets: 30, totalVolume: 24000, totalReps: 240 },
    }))))
  })

const seedRoutine = (page: Page) =>
  page.addInitScript(() => {
    const names = ["Bench Press", "Pull Up", "Overhead Press"]
    const now = new Date().toISOString()
    localStorage.setItem("workout_routines_v2", JSON.stringify([
      { id: "lock-r", name: "Lock Routine", description: "", estimatedTime: "30 min", category: "Test", createdAt: now, updatedAt: now,
        exercises: names.map((name, i) => ({ id: `e${i}`, name, type: "strength", targetSets: 2, targetReps: "6-8", notes: "" })) },
    ]))
  })

const rotated = (page: Page) => page.locator(".portrait-lock-rotated")
const scrollTop = (page: Page) => page.evaluate(() => document.querySelector(".portrait-lock-rotated > div")!.scrollTop)

// left: the portrait layout's "left" as a unit vector in screen axes.
// rowsToSwap: turned clockwise, Motion measures the rows mirrored and swaps one
// row later than it does otherwise.
for (const turn of [
  { name: "counter-clockwise", angle: 90, left: { x: 0, y: 1 }, rowsToSwap: 1.2 },
  { name: "clockwise", angle: 270, left: { x: 0, y: -1 }, rowsToSwap: 1.8 },
]) {
  test.describe(`Phone turned ${turn.name}`, () => {
    test.beforeEach(async ({ page }) => {
      test.slow()
      await setAngle(page, turn.angle)
    })

    test("History scrolls and the tab bar stays put", async ({ page }) => {
      await seedHistory(page)
      await page.goto("/history")
      await expect(rotated(page)).toBeVisible()
      const nav = page.getByRole("navigation", { name: "Primary" })
      await expect(nav).toBeVisible()
      const navBefore = await center(nav)

      // Wheel, because headless Chromium does not pan on simulated touches.
      await page.mouse.move(422, 195)
      await expect
        .poll(async () => {
          // Repeated: the first can land before the history has rendered.
          await page.mouse.wheel(0, 200)
          return scrollTop(page)
        })
        .toBeGreaterThan(50)

      const navAfter = await center(nav)
      expect(Math.abs(navAfter.x - navBefore.x)).toBeLessThan(15)
      expect(Math.abs(navAfter.y - navBefore.y)).toBeLessThan(15)
    })

    test("swiping left across a history card reveals Delete", async ({ page }) => {
      await seedHistory(page)
      await page.goto("/history")
      await expect(rotated(page)).toBeVisible()
      const card = page.getByText("Lock Workout").first()
      await card.scrollIntoViewIfNeeded()
      await touchDrag(page, await center(card), { x: turn.left.x * 80, y: turn.left.y * 80 })
      const row = page.locator("div[style*='touch-action']").first()
      await expect(row).toHaveCSS("transform", "matrix(1, 0, 0, 1, -84, 0)")
    })

    test("Home is one narrow column, and a swipe across it changes the view", async ({ page }) => {
      await seedHistory(page)
      await page.goto("/")
      await expect(rotated(page)).toBeVisible()
      const home = page.locator(".home-screen")
      await expect(home).toBeVisible()
      // One column, as on a phone held upright, not the wide-screen pair.
      expect(await home.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(1)
      expect(await home.evaluate((el) => (el as HTMLElement).offsetWidth)).toBe(LANDSCAPE.height)

      const view = (name: string) => page.getByRole("group", { name: "View" }).getByRole("button", { name })
      const stage = await center(page.getByTestId("face-stage"))
      await touchDrag(page, stage, { x: turn.left.x * 130, y: turn.left.y * 130 })
      await expect(view("Week")).toHaveAttribute("aria-pressed", "true")
    })

    test("the workout fits the rotated screen", async ({ page }) => {
      await seedRoutine(page)
      await page.goto("/workout/session?routineId=lock-r&gym=sowa")
      await expect(rotated(page)).toBeVisible()
      const main = page.locator("main.cluster-shell")
      expect(await main.evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight])).toEqual([
        LANDSCAPE.height,
        LANDSCAPE.width,
      ])
      await page.getByRole("button", { name: /^Increase weight/ }).click()
      await expect(page.getByTestId("cluster-action")).toBeInViewport({ ratio: 1 })
    })

    test("exercises can be dragged into a new order", async ({ page }) => {
      await seedRoutine(page)
      await page.goto("/workout/session?routineId=lock-r&gym=sowa")
      await expect(rotated(page)).toBeVisible()
      await page.getByRole("button", { name: "Reorder exercises" }).click()
      const handles = page.getByRole("button", { name: /^Move / })
      await expect(handles).toHaveCount(3)
      await page.waitForTimeout(800) // sheet spring

      const first = await center(handles.nth(0))
      const second = await center(handles.nth(1))
      await touchDrag(page, first, { x: (second.x - first.x) * turn.rowsToSwap, y: 0 })
      await expect(handles.nth(0)).toHaveAccessibleName(/^Move Pull Up, 1 of 3/)
      await expect(handles.nth(1)).toHaveAccessibleName(/^Move Bench Press, 2 of 3/)
    })
  })
}

test("dialogs open inside the rotated app", async ({ page }) => {
  test.slow()
  await page.goto("/settings")
  await expect(rotated(page)).toBeVisible()
  await page.getByRole("button", { name: "Training" }).click()
  await page.getByRole("button", { name: "Start deload week" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate((el) => Boolean(el.closest(".portrait-lock-rotated")))).toBe(true)
  // With a margin either side, as on a phone held upright.
  expect(await dialog.evaluate((el) => (el as HTMLElement).offsetWidth)).toBeLessThanOrEqual(LANDSCAPE.height - 32)
})

test("the scroll position survives turning the phone and back", async ({ page }) => {
  test.slow()
  await page.setViewportSize(PORTRAIT)
  await seedHistory(page)
  await page.goto("/history")
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible()
  await expect.poll(() => page.evaluate(() => { window.scrollTo(0, 100); return window.scrollY })).toBe(100)
  // Let the scroll event fire before the turn, as it always has on a real phone.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

  await page.setViewportSize(LANDSCAPE)
  await expect(rotated(page)).toBeVisible()
  await expect.poll(() => scrollTop(page)).toBe(100)

  await page.setViewportSize(PORTRAIT)
  await expect(rotated(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(100)
})
