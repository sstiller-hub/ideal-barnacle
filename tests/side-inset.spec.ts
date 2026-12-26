import { test, expect, type Page } from "@playwright/test"

// Some displays keep the status icons in a strip down the right-hand side.
// Nothing to read or tap may sit underneath it, on any screen.

const VIEW = { width: 461, height: 678 }
const STRIP = 84

const workout = {
  id: "w1",
  name: "Upper 1 – Chest + Lats",
  date: new Date(Date.now() - 86400000).toISOString(),
  duration: 1800,
  exercises: [
    {
      id: "e1",
      name: "Overhand Row",
      targetSets: 2,
      targetReps: "8-10",
      completed: true,
      sets: [
        { id: "s1", weight: 100, reps: 8, completed: true },
        { id: "s2", weight: 100, reps: 8, completed: true },
      ],
    },
  ],
  stats: { totalSets: 2, completedSets: 2, totalVolume: 1600, totalReps: 16 },
}

async function underTheStrip(page: Page) {
  return page.evaluate((edge) => {
    const found: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const add = (box: DOMRect, name: string) => {
      if (box.width > 0 && box.height > 0 && box.right > edge + 1) found.push(`${name.slice(0, 40)} → ${Math.round(box.right)}`)
    }
    while (walker.nextNode()) {
      const node = walker.currentNode
      const parent = node.parentElement
      if (!node.textContent?.trim() || !parent || parent.closest("script, style, .sr-only, nextjs-portal")) continue
      if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      // A name too long for its line is cut off by its own box.
      const own = parent.getBoundingClientRect()
      const text = range.getBoundingClientRect()
      const clipped = getComputedStyle(parent).overflowX !== "visible"
      add(clipped ? own : text, node.textContent.trim())
    }
    document.querySelectorAll("button, a, input, select, svg").forEach((node) => {
      if (node.closest("nextjs-portal") || !node.checkVisibility()) return
      if (node.closest('[data-testid="exercise-pager"]')) return
      add(node.getBoundingClientRect(), node.getAttribute("aria-label") ?? node.textContent ?? node.tagName)
    })
    return found
  }, VIEW.width - STRIP)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEW)
  const client = await page.context().newCDPSession(page)
  await client.send("Emulation.setSafeAreaInsetsOverride" as any, {
    insets: { top: 0, left: 0, right: STRIP, bottom: 34 },
  } as any)
  await page.addInitScript((seed) => localStorage.setItem("workout_history", JSON.stringify([seed])), workout)
})

for (const [name, path] of Object.entries({
  Home: "/",
  History: "/history",
  "a past workout": "/history/w1",
  "an exercise": "/exercise/Overhand%20Row",
  Volume: "/volume",
  Records: "/prs",
  Progress: "/progress",
  Schedule: "/schedule",
  Routines: "/workout",
  "a new routine": "/workout/routine/create",
  Settings: "/settings",
  Account: "/settings/account",
  "the summary": "/workout-summary?workoutId=w1",
  "Log to Whoop": "/workout-summary/transcribe?workoutId=w1",
  "the gym question": "/workout/session?routineId=growth-v2-upper-1",
})) {
  test(`${name} stays clear of the status icons`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator("h1, h2, button").first()).toBeVisible()
    await page.waitForTimeout(700)
    expect(await underTheStrip(page)).toEqual([])
  })
}

test("the tab bar is centred in the space beside the icons", async ({ page }) => {
  await page.goto("/history")
  const box = await page.getByRole("navigation", { name: "Primary" }).boundingBox()
  expect(Math.abs(box!.x + box!.width / 2 - (VIEW.width - STRIP) / 2)).toBeLessThan(1.5)
})

test("dialogs and messages stay clear of the status icons", async ({ page }) => {
  await page.goto("/settings")
  await page.getByRole("button", { name: "Training" }).click()
  await page.getByRole("button", { name: "Start deload week" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  await page.waitForTimeout(400)
  const right = async (locator: ReturnType<Page["locator"]>) => {
    const box = await locator.boundingBox()
    return box!.x + box!.width
  }
  expect(await right(dialog)).toBeLessThanOrEqual(VIEW.width - STRIP)

  await dialog.getByRole("button", { name: "Start Deload" }).click()
  const message = page.locator("[data-sonner-toast]")
  await expect(message).toContainText("Deload week started")
  await page.waitForTimeout(400)
  expect(await right(message)).toBeLessThanOrEqual(VIEW.width - STRIP)
  expect((await message.boundingBox())!.width).toBeGreaterThan(300)
})
