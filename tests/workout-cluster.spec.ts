import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

// The workout cluster: two gauges set with − and +, one main button that is
// always the next step, two layouts of the same parts, and a progress bar
// for the whole workout.

const routine = {
  id: "cluster-routine",
  name: "Cluster Routine",
  description: "Demo routine",
  estimatedTime: "30 min",
  category: "Test",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  exercises: [
    { id: "ex-1", name: "Overhand Row", type: "strength", targetSets: 2, targetReps: "8-10", notes: "Rest 2m" },
    { id: "ex-2", name: "Incline Dumbbell Bench", type: "strength", targetSets: 1, targetReps: "8-10", notes: "Rest 2m" },
  ],
}

const pastWorkout = {
  id: "past-1",
  name: "Cluster Routine",
  date: new Date(Date.now() - 7 * 86400000).toISOString(),
  duration: 1800,
  exercises: [
    {
      id: "ex-1",
      name: "Overhand Row",
      targetSets: 2,
      targetReps: "8-10",
      completed: true,
      sets: [
        { id: "p1", weight: 100, reps: 8, completed: true },
        { id: "p2", weight: 100, reps: 8, completed: true },
      ],
    },
    {
      id: "ex-2",
      name: "Incline Dumbbell Bench",
      targetSets: 1,
      targetReps: "8-10",
      completed: true,
      sets: [{ id: "p3", weight: 60, reps: 9, completed: true }],
    },
  ],
  stats: { totalSets: 3, completedSets: 3, totalVolume: 2140, totalReps: 25 },
}

async function start(page: Page, { history = true, layout }: { history?: boolean; layout?: string } = {}) {
  await page.addInitScript(
    ({ routineSeed, historySeed, layoutSeed }) => {
      if (localStorage.getItem("cluster-seeded")) return
      localStorage.clear()
      localStorage.setItem("cluster-seeded", "1")
      localStorage.setItem("workout_routines_v2", JSON.stringify([routineSeed]))
      if (historySeed) localStorage.setItem("workout_history", JSON.stringify([historySeed]))
      if (layoutSeed) localStorage.setItem("akt_cluster_layout_v1", layoutSeed)
    },
    { routineSeed: routine, historySeed: history ? pastWorkout : null, layoutSeed: layout ?? null },
  )
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)
  await expect(page.getByRole("heading", { name: "Overhand Row" })).toBeVisible()
}

const action = (page: Page) => page.getByTestId("cluster-action")
const readout = (page: Page) => page.getByTestId("workout-readout")
const savedSession = (page: Page) =>
  page.evaluate(() => {
    const id = localStorage.getItem("currentSessionId")
    return JSON.parse(localStorage.getItem("workoutSessions") || "[]").find((session: any) => session.id === id)
  })
const savedSets = (page: Page) =>
  savedSession(page).then((current) => {
    return current.exercises.flatMap((exercise: any) =>
      exercise.sets.map((set: any) => [set.weight, set.reps, Boolean(set.completed)]),
    )
  })
// The main button ignores a second tap for a moment after logging.
const pastTheBounce = (page: Page) => page.waitForTimeout(450)

test("a whole workout runs on the main button", async ({ page }) => {
  await start(page)
  await expect(readout(page)).toHaveText(/3 sets\s*30 min left/)

  await expect(action(page)).toHaveAccessibleName("Log 100 × 8")
  await action(page).click()
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  await expect(readout(page)).toHaveText(/2 sets\s*20 min left/)
  await pastTheBounce(page)
  await action(page).click()

  await action(page).click()
  // The last set of an exercise hands over to the next one.
  await expect(page.locator('[aria-current="step"]')).toHaveAccessibleName(/^Exercise 2 of 2/)
  await pastTheBounce(page)
  await action(page).click()

  await expect(action(page)).toHaveAccessibleName("Log 60 × 9")
  await action(page).click()
  // Nothing left to rest for.
  await expect(action(page)).toHaveAccessibleName("Finish workout")
  await expect(readout(page)).toHaveText("All sets done")
  await pastTheBounce(page)
  await action(page).click()
  await page.waitForURL(/workout-summary/)

  const history = await page.evaluate(() => JSON.parse(localStorage.getItem("workout_history") || "[]"))
  expect(history[0].stats).toMatchObject({ completedSets: 3, totalVolume: 100 * 8 * 2 + 60 * 9 })
})

test("a double tap on Log does not also skip the rest it started", async ({ page }) => {
  await start(page)
  await action(page).dblclick()
  await page.waitForTimeout(500)
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  expect(await savedSets(page)).toEqual([[100, 8, true], [100, 8, false], [60, 9, false]])
})

test("the plates for the next set stay up during rest, into the next exercise too", async ({ page }) => {
  await start(page)
  const plates = page.getByTestId("plates")
  const expectPlates = async (text: string) => {
    // The dials cross-fade them as they trade places.
    await expect(plates).toHaveCount(1)
    await expect(plates).toHaveText(text)
    await expect(plates).toBeVisible()
  }
  await expectPlates("45 + 5 per side")
  await action(page).click()
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  await expectPlates("45 + 5 per side")

  // A different weight for the next set is a different load.
  await pastTheBounce(page)
  await action(page).click()
  await action(page).click()
  await expect(page.locator('[aria-current="step"]')).toHaveAccessibleName(/^Exercise 2 of 2/)
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  await expectPlates("25 + 5 per side")

  // In both layouts.
  await page.getByRole("button", { name: "Gauges and set list" }).click()
  await expectPlates("25 + 5 per side")
})

test("a finished exercise is marked as the one on screen, says Done and lists its sets", async ({ page }) => {
  await start(page)
  const group = (index: number) => page.getByRole("button", { name: new RegExp(`^Exercise ${index} of 2`) })
  const here = "workout-progress-here"
  // Finishing an exercise moves on; its list must not flash up on the way out.
  await page.evaluate(() => {
    const seen = () => {
      if (document.querySelector('[data-testid="set-list"]')) document.documentElement.dataset.listSeen = "1"
    }
    new MutationObserver(seen).observe(document.body, { childList: true, subtree: true })
  })
  await expect(group(1).getByTestId(here)).toBeVisible()
  for (let tap = 0; tap < 3; tap += 1) {
    await action(page).click()
    await pastTheBounce(page)
  }
  await expect(group(2).getByTestId(here)).toBeVisible()
  await expect(page.getByTestId("set-list")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.dataset.listSeen)).toBeUndefined()

  await group(1).click()
  await expect(page.getByTestId(here)).toHaveCount(1)
  await expect(group(1).getByTestId(here)).toBeVisible()
  const finished = page.getByTestId("exercise-page").first()
  await expect(finished.getByTestId("set-line")).toHaveText("Done · 2 sets")
  await expect(finished.getByTestId("set-row")).toHaveCount(2)
  // Correcting a set keeps the list where it is.
  await finished.getByRole("button", { name: "Mark Set Incomplete" }).first().click()
  await expect(finished.getByRole("button", { name: "Complete Set" })).toBeVisible()
  await expect(finished.getByTestId("set-row")).toHaveCount(2)
  await finished.getByRole("button", { name: "Complete Set" }).click()

  // Opening the list here is not a choice of layout: the next exercise keeps its dials.
  await group(2).click()
  await expect(page.getByTestId("set-list")).toHaveCount(0)
})

test("a machine being calibrated shows every set and moves by 5", async ({ page }) => {
  const cape = "Overhand Row [Cape]"
  await page.setViewportSize({ width: 375, height: 667 })
  await page.route(/supabase\.co/, (route) => route.abort())
  await page.addInitScript(
    ({ routineSeed, pastSeed, cape }) => {
      if (localStorage.getItem("cluster-seeded")) return
      localStorage.clear()
      localStorage.setItem("cluster-seeded", "1")
      const [row, bench] = routineSeed.exercises
      localStorage.setItem(
        "workout_routines_v2",
        JSON.stringify([{ ...routineSeed, exercises: [{ ...row, targetSets: 4 }, bench] }]),
      )
      // One session, worked up in tens: not proof that the machine only moves in tens.
      const sets = [180, 190, 200, 210].map((weight, index) => ({ id: `c${index}`, weight, reps: 10, completed: true }))
      const [first] = pastSeed.exercises
      localStorage.setItem(
        "workout_history",
        JSON.stringify([{ ...pastSeed, exercises: [{ ...first, name: cape, targetSets: 4, sets }] }]),
      )
      localStorage.setItem(
        "akt_cape_context_v1",
        JSON.stringify({
          variants: [
            {
              movement: "overhand row",
              machine_name: "Overhand Row Machine",
              shares_history: false,
              calibration_status: "needs_calibration",
              notes: null,
            },
          ],
          calibration: [{ movement: "overhand row", cape_sessions: 1, ratio: 0.53 }],
        }),
      )
    },
    { routineSeed: routine, pastSeed: pastWorkout, cape },
  )
  await page.goto(`/workout/session?routineId=${routine.id}&gym=bodystrong`)
  await expect(page.getByRole("heading", { name: cape })).toBeVisible()

  const rows = page.getByTestId("exercise-page").first().getByTestId("set-row")
  await expect(rows).toHaveCount(4)
  for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 })
  const before = Number((await savedSets(page))[0][0])
  await page.getByRole("button", { name: "Increase weight by 5 pounds" }).click()
  await expect.poll(async () => (await savedSets(page))[0][0]).toBe(before + 5)

  // Another layout can still be picked, for this exercise only.
  await page.getByRole("button", { name: "Both gauges" }).click()
  await expect(page.getByTestId("set-list")).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem("akt_cluster_layout_v1"))).toBeNull()
})

test("− and + set the chosen gauge: weight first, reps after tapping it", async ({ page }) => {
  await start(page)
  await page.getByRole("button", { name: "Increase weight by 5 pounds" }).click()
  await page.getByRole("button", { name: "Increase weight by 5 pounds" }).click()
  await expect(action(page)).toHaveAccessibleName("Log 110 × 8")
  await expect(page.getByTestId("set-comparison").first()).toHaveText("Personal best")

  await page.getByRole("button", { name: "Adjust reps" }).first().click()
  await page.getByRole("button", { name: "Decrease reps by 1" }).click()
  await expect(action(page)).toHaveAccessibleName("Log 110 × 7")
  expect((await savedSets(page))[0]).toEqual([110, 7, false])
})

test("holding + keeps stepping, and letting go adds nothing extra", async ({ page }) => {
  await start(page)
  const plus = page.getByRole("button", { name: "Increase weight by 5 pounds" })
  await plus.hover()
  await page.mouse.down()
  await page.waitForTimeout(1100)
  await page.mouse.up()
  const weight = (await savedSets(page))[0][0]
  expect(weight).toBeGreaterThanOrEqual(120)
  await page.waitForTimeout(400)
  expect((await savedSets(page))[0][0]).toBe(weight)
})

test("tapping the chosen gauge's number types a weight, decimals included", async ({ page }) => {
  await start(page)
  const weight = page.getByTestId("exercise-page").first().getByLabel("Weight, set 1")
  await weight.click()
  await expect(weight).toBeFocused()
  await expect(page.getByTestId("set-keyboard-bar")).toBeVisible()
  await weight.fill("87.5")
  await weight.blur()
  await expect(action(page)).toHaveAccessibleName("Log 87.5 × 8")
})

test("logging with a value missing asks for it instead of logging", async ({ page }) => {
  await start(page, { history: false })
  await expect(action(page)).toHaveAccessibleName("Log set")
  await action(page).click()
  await expect(page.getByText("Enter weight")).toBeVisible()
  await expect(page.getByTestId("exercise-page").first().getByLabel("Weight, set 1")).toBeFocused()
  expect((await savedSets(page))[0][2]).toBe(false)
})

test("the two layouts keep the same set, and the choice is remembered", async ({ page }) => {
  await start(page)
  await page.getByRole("button", { name: "Increase weight by 5 pounds" }).click()

  await page.getByRole("button", { name: "Gauges and set list" }).click()
  await expect(page.getByTestId("exercise-page").first().getByTestId("set-row")).toHaveCount(2)
  await expect(page.getByTestId("exercise-page").first().getByLabel("Weight, set 1")).toHaveValue("105")

  await page.reload()
  await expect(page.getByRole("button", { name: "Gauges and set list" })).toHaveAttribute("aria-pressed", "true")

  await page.getByRole("button", { name: "Both gauges" }).click()
  await expect(page.getByTestId("set-row")).toHaveCount(0)
  await expect(action(page)).toHaveAccessibleName("Log 105 × 8")
})

test("a saved layout that no longer exists opens as both gauges", async ({ page }) => {
  await start(page, { layout: "focus" })
  await expect(page.getByRole("group", { name: "Layout" }).getByRole("button")).toHaveCount(2)
  await expect(page.getByRole("button", { name: "Both gauges" })).toHaveAttribute("aria-pressed", "true")
})

test("rest is adjusted with the same two buttons", async ({ page }) => {
  await start(page)
  await action(page).click()
  await expect(page.getByRole("timer")).toHaveText(/^(2:00|1:5\d)$/)
  await page.getByRole("button", { name: "+30" }).click()
  await expect(page.getByRole("timer")).toHaveText(/^2:[23]\d$/)
  await page.getByRole("button", { name: "−30" }).click()
  await page.getByRole("button", { name: "−30" }).click()
  await expect(page.getByRole("timer")).toHaveText(/^1:[23]\d$/)
})

test("the rest after an exercise is about the next one, with nothing to answer", async ({ page }) => {
  await start(page)
  await action(page).click()
  await pastTheBounce(page)
  await action(page).click()
  await action(page).click()
  await expect(page.locator('[aria-current="step"]')).toHaveAccessibleName(/^Exercise 2 of 2/)
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  const next = page.getByTestId("exercise-page").nth(1)
  await expect(next).toContainText("Up next, set 1")
  await expect(next).toContainText("60 × 9")
  await expect(page.getByRole("button", { name: /felt/i })).toHaveCount(0)
})

test("elapsed time is always on screen, through rest and a reload", async ({ page }) => {
  await start(page)
  const elapsed = page.getByTestId("elapsed-time")
  const seconds = async () => {
    const [minutes, rest] = (await elapsed.innerText()).match(/(\d+):(\d{2}) elapsed/)!.slice(1).map(Number)
    return minutes * 60 + rest
  }
  await expect(elapsed).toHaveText(/^\d+:\d{2} elapsed$/)
  const first = await seconds()
  await action(page).click()
  await expect(action(page)).toHaveAccessibleName("Skip rest")
  await expect(elapsed).toBeVisible()
  await expect.poll(seconds).toBeGreaterThan(first)

  const before = await seconds()
  await page.reload()
  await expect(elapsed).toBeVisible()
  expect(await seconds()).toBeGreaterThanOrEqual(before)
})

test("the readout switches to the volume so far", async ({ page }) => {
  await start(page)
  await action(page).click()
  await readout(page).click()
  await expect(readout(page)).toHaveText("800 lb lifted")
  await expect(page.getByTestId("elapsed-time")).toBeVisible()
})

test.describe("fits the screen", () => {
  for (const [name, viewport] of Object.entries({
    phone: { width: 390, height: 844 },
    "wide, short phone": { width: 461, height: 678 },
    "small Safari tab": { width: 375, height: 560 },
    "unfolded foldable": { width: 880, height: 780 },
  })) {
    test(name, async ({ page }) => {
      await page.setViewportSize(viewport)
      await start(page)
      for (const layout of ["Both gauges", "Gauges and set list"]) {
        await page.getByRole("button", { name: layout }).click()
        await page.waitForTimeout(700)
        // Every dial's numerals and every control stay inside the pager's box.
        const overflow = await page.evaluate(() => {
          const pager = document.querySelector('[data-testid="exercise-pager"]')!.getBoundingClientRect()
          const page0 = document.querySelector('[data-testid="exercise-page"]')!
          return Array.from(page0.querySelectorAll('input, .cluster-pill, [data-testid="set-comparison"]'))
            .filter((node) => !node.closest('[data-testid="set-list"]'))
            .map((node) => node.getBoundingClientRect())
            .filter((box) => box.left < pager.left - 1 || box.right > pager.right + 1 || box.bottom > pager.bottom + 1)
            .length
        })
        expect(overflow, layout).toBe(0)
      }
    })
  }
})

test.describe("accessibility", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
  })

  const check = async (page: Page, name: string) => {
    await page.waitForTimeout(500)
    const results = await new AxeBuilder({ page: page as any }).exclude("nextjs-portal").analyze()
    expect(results.violations, name).toEqual([])
  }

  test("every layout, rest and the options pass", async ({ page }) => {
    await start(page)
    await check(page, "gauges")
    await page.getByRole("button", { name: "Gauges and set list" }).click()
    await check(page, "set list")
    await page.getByRole("button", { name: "Exercise options" }).click()
    await check(page, "options")
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click()
    await page.getByRole("button", { name: "Both gauges" }).click()
    await action(page).click()
    await check(page, "rest")
  })
})
