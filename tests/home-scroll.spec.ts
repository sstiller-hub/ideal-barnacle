import { test, expect } from "@playwright/test"

// Home fits a phone, but on a very short screen it still has to scroll. A
// leftover mount effect once set overflow:hidden on <html>/<body>, which
// blocked every touch scroll while window.scrollTo() kept working — so only a
// real touch gesture catches it.
test.use({ viewport: { width: 375, height: 480 }, isMobile: true, hasTouch: true })

const history = Array.from({ length: 4 }, (_, k) => ({
  id: `w${k}`,
  name: "Upper",
  date: new Date(Date.now() - k * 2 * 86400000 - 3600_000).toISOString(),
  duration: 3600,
  exercises: Array.from({ length: 8 }, (_, i) => ({
    id: `e${i}`,
    name: `Exercise ${i}`,
    targetSets: 3,
    targetReps: "8",
    completed: true,
    sets: [0, 1, 2].map(() => ({ weight: 100, reps: 8, completed: true })),
  })),
  stats: { totalSets: 24, completedSets: 24, totalVolume: 19200, totalReps: 192 },
}))

test("Home scrolls with a touch swipe from the lower half of the screen", async ({ page }) => {
  await page.addInitScript((seed) => {
    if (localStorage.getItem("__home_scroll_seeded") === "true") return
    localStorage.setItem("workout_history", JSON.stringify(seed))
    localStorage.setItem("__home_scroll_seeded", "true")
  }, history)
  await page.goto("/")
  await expect(page.getByTestId("home-day-action")).toBeVisible()

  const overflow = await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)
  expect(overflow).not.toBe("hidden")

  // Real touch events. (CDP's synthesizeScrollGesture does nothing at all in
  // some Chromium builds, even on a blank page.)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 180, y }] })
  await touch("touchStart", 420)
  for (let y = 408; y >= 240; y -= 12) {
    await touch("touchMove", y)
    await page.waitForTimeout(12)
  }
  await touch("touchEnd")
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60)
})
