import { test, expect } from "@playwright/test"

// Settings is a tab root now, not a pushed page, so it has no back button —
// you leave it the way you leave any tab, by picking another one.
test("the tab bar moves between the three roots", async ({ page }) => {
  await page.goto("/settings")
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible()

  await page.getByRole("button", { name: "Home" }).click()
  await expect(page).toHaveURL(/\/$/)

  await page.getByRole("button", { name: "History" }).click()
  await expect(page).toHaveURL(/\/history$/)

  await page.getByRole("button", { name: "Settings" }).click()
  await expect(page).toHaveURL(/\/settings$/)
})

// The page transition once scaled the page wrapper, which re-anchors
// position: fixed children: the bar jumped to the end of the page and back.
test("the tab bar stays put while the page changes", async ({ page }) => {
  await page.goto("/settings")
  const nav = page.getByRole("navigation", { name: "Primary" })
  await expect(nav).toBeVisible()
  const resting = Math.round((await nav.boundingBox())!.y)

  await page.evaluate(() => {
    const seen = new Set<number>()
    ;(window as any).__tabBarTops = seen
    const sample = () => {
      const bar = document.querySelector('nav[aria-label="Primary"]')
      if (bar) seen.add(Math.round(bar.getBoundingClientRect().top))
      requestAnimationFrame(sample)
    }
    sample()
  })
  await page.getByRole("button", { name: "History" }).click()
  await expect(page).toHaveURL(/\/history$/)
  await page.waitForTimeout(600)

  const tops = await page.evaluate(() => [...(window as any).__tabBarTops])
  expect(tops).toEqual([resting])
})

test("the settings root pushes to Account & Sync", async ({ page }) => {
  await page.goto("/settings")
  await page.getByRole("button", { name: /Not signed in|Sign in to sync/ }).first().click()
  await expect(page).toHaveURL(/\/settings\/account$/)
})
