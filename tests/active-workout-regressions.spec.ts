import { test, expect } from "@playwright/test"

const routine = {
  id: "test-routine-regressions",
  name: "Upper Body – Rows, Chest & Arms",
  description: "Demo routine",
  estimatedTime: "45 min",
  category: "Test",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  exercises: [
    { id: "ex-1", name: "Overhand Row", type: "strength", targetSets: 2, targetReps: "6-8", notes: "Rest 2m" },
    { id: "ex-2", name: "Incline Dumbbell Bench", type: "strength", targetSets: 2, targetReps: "6-8", notes: "Rest 2m" },
  ],
}

const buildHistory = (weight: number, reps: number, bestSet?: { weight: number; reps: number }) => [
  {
    id: "hist-1",
    name: "Test Workout",
    date: new Date(Date.now() - 86400000).toISOString(),
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        restTime: 120,
        completed: true,
        sets: [
          { id: "hist-set-1", reps, weight, completed: true },
          { id: "hist-set-2", reps: bestSet?.reps ?? reps, weight: bestSet?.weight ?? weight, completed: true },
        ],
      },
    ],
    stats: {
      totalSets: 2,
      completedSets: 2,
      totalVolume: weight * reps * 2,
      totalReps: reps * 2,
    },
  },
]

// Opens on the set list by default, where every set's fields are on screen.
const seedBaseStorage = (
  page: any,
  options?: { history?: any[]; session?: any; layout?: "gauges" | "focus" | "sets" },
) =>
  page.addInitScript(
    ({
      routineSeed,
      historySeed,
      sessionSeed,
      layoutSeed,
    }: {
      routineSeed: any
      historySeed: any
      sessionSeed: any
      layoutSeed: string
    }) => {
      if (localStorage.getItem("__pw_seeded") === "true") return
      localStorage.clear()
      localStorage.setItem("akt_cluster_layout_v1", layoutSeed)
      localStorage.setItem("workout_routines_v2", JSON.stringify([routineSeed]))
      if (historySeed) {
        localStorage.setItem("workout_history", JSON.stringify(historySeed))
      }
      if (sessionSeed) {
        localStorage.setItem("workoutSessions", JSON.stringify([sessionSeed]))
        localStorage.setItem("currentSessionId", sessionSeed.id)
      }
      localStorage.setItem("__pw_seeded", "true")
    },
    {
      routineSeed: routine,
      historySeed: options?.history,
      sessionSeed: options?.session,
      layoutSeed: options?.layout ?? "sets",
    },
  )

const openOptions = async (page: any) => {
  await page.getByRole("button", { name: "Exercise options" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
}

const closeOptions = async (page: any) => {
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
}

test("Home shows sets remaining for active workout", async ({ page }) => {
  const session = {
    id: "session-1",
    routineId: routine.id,
    routineName: routine.name,
    status: "in_progress",
    startedAt: new Date().toISOString(),
    activeDurationSeconds: 0,
    currentExerciseIndex: 0,
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        completed: false,
        sets: [
          { id: "s1", reps: 8, weight: 100, completed: true },
          { id: "s2", reps: null, weight: null, completed: false },
        ],
      },
      {
        id: "ex-2",
        name: "Incline Dumbbell Bench",
        targetSets: 2,
        targetReps: "6-8",
        completed: false,
        sets: [
          { id: "s3", reps: null, weight: null, completed: false },
          { id: "s4", reps: null, weight: null, completed: false },
        ],
      },
    ],
  }
  await seedBaseStorage(page, { session })
  await page.goto("/")
  await expect(page.getByTestId("face-sub")).toHaveText("In progress, 3 sets left")
  await expect(page.getByTestId("face-stage")).toContainText("sets left")
})

test("Home treats legacy active status as resumable session", async ({ page }) => {
  const session = {
    id: "session-active-legacy",
    routineId: routine.id,
    routineName: routine.name,
    status: "active",
    startedAt: new Date().toISOString(),
    activeDurationSeconds: 0,
    currentExerciseIndex: 0,
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        completed: false,
        sets: [
          { id: "s1", reps: 8, weight: 100, completed: true },
          { id: "s2", reps: null, weight: null, completed: false },
        ],
      },
    ],
  }
  await seedBaseStorage(page, { session })
  await page.goto("/")
  await expect(page.getByRole("button", { name: /^Resume / })).toBeVisible()
  await expect(page.getByRole("button", { name: "Discard workout" })).toBeVisible()
})

test("Home treats missing status as resumable when session has no end time", async ({ page }) => {
  const session = {
    id: "session-no-status",
    routineId: routine.id,
    routineName: routine.name,
    startedAt: new Date().toISOString(),
    activeDurationSeconds: 0,
    currentExerciseIndex: 0,
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        completed: false,
        sets: [
          { id: "s1", reps: 8, weight: 100, completed: true },
          { id: "s2", reps: null, weight: null, completed: false },
        ],
      },
    ],
  }
  await seedBaseStorage(page, { session })
  await page.goto("/")
  await expect(page.getByRole("button", { name: /^Resume / })).toBeVisible()
  await expect(page.getByRole("button", { name: "Discard workout" })).toBeVisible()
})

test("Home shows resume for active session started yesterday", async ({ page }) => {
  const startedAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const session = {
    id: "session-yesterday",
    routineId: routine.id,
    routineName: routine.name,
    status: "in_progress",
    startedAt,
    activeDurationSeconds: 0,
    currentExerciseIndex: 0,
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        completed: false,
        sets: [
          { id: "s1", reps: 8, weight: 100, completed: true },
          { id: "s2", reps: null, weight: null, completed: false },
        ],
      },
    ],
  }
  await seedBaseStorage(page, { session })
  await page.goto("/")
  await expect(page.getByRole("button", { name: /^Resume / })).toBeVisible()
  await expect(page.getByRole("button", { name: "Discard workout" })).toBeVisible()
})

test("completed set persists after reload", async ({ page }) => {
  await seedBaseStorage(page)
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  const weightInput = page.locator('input[type="number"]').nth(0)
  const repsInput = page.locator('input[type="number"]').nth(1)
  await weightInput.fill("100")
  await repsInput.fill("8")

  await page.locator('button[aria-label="Complete Set"]:not([disabled])').first().click()
  await expect(page.locator('button[aria-label="Mark Set Incomplete"]')).toBeVisible()

  await page.reload()
  await page.waitForFunction(() => {
    try {
      const sessions = JSON.parse(localStorage.getItem("workoutSessions") || "[]")
      return sessions.some((session: any) =>
        Array.isArray(session.exercises) &&
        session.exercises.some((exercise: any) =>
          Array.isArray(exercise.sets) &&
          exercise.sets.some((set: any) => set?.completed)
        )
      )
    } catch {
      return false
    }
  })

  await expect(page.locator('button[aria-label="Mark Set Incomplete"]')).toBeVisible({ timeout: 15000 })
})

test("a personal best is called out on the set", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8) })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  const weightInput = page.locator('input[type="number"]').nth(0)
  const repsInput = page.locator('input[type="number"]').nth(1)
  await weightInput.fill("110")
  await repsInput.fill("8")

  await expect(page.getByText("Personal best")).toBeVisible()
})

test("lighter than last shows the reps that still beat last time's volume", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8, { weight: 110, reps: 10 }) })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  const weightInput = page.locator('input[type=\"number\"]').nth(0)
  const repsInput = page.locator('input[type=\"number\"]').nth(1)
  await weightInput.fill("90")
  await repsInput.fill("8")

  // 100 × 8 = 800; at 90 lb it takes 9 reps (810) to out-lift it.
  // The all-time best set is 110 × 10 = 1,100: 13 reps at 90 lb.
  await expect(page.getByTestId("lighter-target")).toHaveText("9 reps to beat it")
  await expect(page.getByText("Last 100 × 8, 13 for a best")).toBeVisible()
  await page.getByTestId("lighter-target").click()
  await expect(repsInput).toHaveValue("9")
  await expect(page.getByText("+10 lb volume")).toBeVisible()
})

test("lighter set that out-lifts last time counts as a gain, not a recovery set", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8, { weight: 110, reps: 10 }), layout: "gauges" })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  await page.locator('input[type="number"]').nth(0).fill("80")
  await page.locator('input[type="number"]').nth(1).fill("11")

  await expect(page.getByText("+80 lb volume")).toBeVisible()
  await expect(page.getByText("Recovery set")).toHaveCount(0)
})

test("GO LIGHTER drops 5 lb and fills reps that beat last time's volume", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8, { weight: 110, reps: 10 }) })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  const weightInput = page.locator('input[type="number"]').nth(0)
  const repsInput = page.locator('input[type="number"]').nth(1)
  await weightInput.fill("100")
  await repsInput.fill("8")

  await page.getByTestId("go-lighter").click()
  await expect(weightInput).toHaveValue("95")
  await expect(repsInput).toHaveValue("9")
  await page.getByTestId("go-lighter").click()
  await expect(weightInput).toHaveValue("90")
  await expect(repsInput).toHaveValue("9")
  await page.getByTestId("go-lighter").click()
  await expect(weightInput).toHaveValue("85")
  await expect(repsInput).toHaveValue("10")
})

// A 10 lb weight stack can't be set to 95: once every logged weight is a
// multiple of 10, GO LIGHTER drops by 10.
test("GO LIGHTER follows the equipment's 10 lb step learned from the log", async ({ page }) => {
  // Newest first, as history is stored: last time was 100 × 8.
  const history = [100, 90, 80].map((weight, index) => ({
    ...buildHistory(weight, 8)[0],
    id: `hist-step-${index}`,
    date: new Date(Date.now() - (index + 1) * 86400000).toISOString(),
  }))
  await seedBaseStorage(page, { history })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  await openOptions(page)
  await expect(page.getByTestId("weight-step-value")).toHaveText("±10 lb")
  await closeOptions(page)
  const weightInput = page.locator('input[type="number"]').nth(0)
  const repsInput = page.locator('input[type="number"]').nth(1)
  await weightInput.fill("100")
  await repsInput.fill("8")

  await expect(page.getByTestId("go-lighter")).toHaveText("Lighter: 90")
  await page.getByTestId("go-lighter").click()
  await expect(weightInput).toHaveValue("90")
  await expect(repsInput).toHaveValue("9")
})

test("picking a weight step in the options changes GO LIGHTER", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8) })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  await openOptions(page)
  await expect(page.getByTestId("weight-step-value")).toHaveText("±5 lb")
  await page.getByTestId("weight-step-chip").locator("select").selectOption("10")
  await expect(page.getByTestId("weight-step-value")).toHaveText("±10 lb")
  await closeOptions(page)

  await page.locator('input[type="number"]').nth(0).fill("100")
  await page.locator('input[type="number"]').nth(1).fill("8")
  await expect(page.getByTestId("go-lighter")).toHaveText("Lighter: 90")
})

test("a weight-stack machine has no plate options and uses the photo's step", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8) })
  // After the base seed, which clears storage first.
  await page.addInitScript(() => {
    localStorage.setItem(
      "akt_exercise_equipment_v1",
      JSON.stringify([
        {
          id: "equip-1",
          exercise_name: "overhand row",
          equipment_name: "Seated Row",
          brand: null,
          equipment_type: "selectorized machine",
          notes: "Weight stack in 10 lb increments",
          scope: "standing",
          valid_on: null,
          created_at: new Date().toISOString(),
        },
      ]),
    )
  })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  await openOptions(page)
  await expect(page.getByTestId("weight-step-value")).toHaveText("±10 lb")
  // Row is the stack machine; the bench next to it still has plates.
  await expect(page.getByRole("switch", { name: "Show plates" })).toHaveCount(0)
  await closeOptions(page)
  await page.getByRole("button", { name: /^Exercise 2 of 2/ }).click()
  await openOptions(page)
  await expect(page.getByRole("switch", { name: "Show plates" })).toBeVisible()
})

test("below last performance with no volume target reads as a recovery set", async ({ page }) => {
  await seedBaseStorage(page, { history: buildHistory(100, 8), layout: "gauges" })
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  // 30 lb would need 27 reps to beat 800 — past the cap, so no target.
  await page.locator('input[type="number"]').nth(0).fill("30")
  await page.locator('input[type="number"]').nth(1).fill("8")

  await expect(page.getByTestId("set-comparison").first()).toHaveText("Recovery set")
  await expect(page.getByTestId("lighter-target")).toHaveCount(0)
})

// A set row's fields are born at their final size and never resize on
// completion, so the next tap lands where the last one did.
test("completed set keeps fixed geometry (no size morph)", async ({ page }) => {
  await seedBaseStorage(page)
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  const set1Weight = page.locator('input[type="number"]').nth(0)
  const set1Reps = page.locator('input[type="number"]').nth(1)
  const set2Weight = page.locator('input[type="number"]').nth(2)
  await set1Weight.fill("100")
  await set1Reps.fill("8")

  await page.locator('button[aria-label="Complete Set"]:not([disabled])').first().click()
  // set 1 is now completed; set 2 is the current set. Both inputs are measured
  // at the same instant (no web-font-load boundary between the two reads).
  await expect(page.locator('button[aria-label="Mark Set Incomplete"]')).toBeVisible()

  const completedBox = await set1Weight.boundingBox()
  const activeBox = await set2Weight.boundingBox()
  expect(completedBox && activeBox).toBeTruthy()
  if (completedBox && activeBox) {
    expect(completedBox.height).toBeCloseTo(activeBox.height, 1)
  }
})

test("counting plates per side or in total changes the plates shown and is remembered", async ({ page }) => {
  await seedBaseStorage(page)
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)

  const weightInput = page.locator('input[type="number"]').nth(0)
  await weightInput.fill("135")

  await expect(page.getByText("45 + 2×10 + 2.5 per side")).toBeVisible()

  await openOptions(page)
  await page.getByRole("tab", { name: "Total" }).click()
  await closeOptions(page)
  await expect(page.getByText("3×45 total")).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem("plate_mode_Overhand Row"))).toBe("total")

  // With a bar, only what goes on it is counted.
  await openOptions(page)
  await page.getByLabel("Bar weight").fill("45")
  await closeOptions(page)
  await expect(page.getByText("2×45 total")).toBeVisible()
})

// Checking off a set should unselect all text boxes (drop the keyboard) and
// must NOT auto-focus the next set's weight — that value is already prefilled
// from progression, so it's left selectable but un-focused.
test("checking a set clears selection and does not auto-focus the next weight", async ({ page }) => {
  const session = {
    id: "auto-select-session",
    routineId: routine.id,
    routineName: routine.name,
    status: "in_progress",
    startedAt: new Date().toISOString(),
    activeDurationSeconds: 0,
    currentExerciseIndex: 0,
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        restTime: 120,
        completed: false,
        sets: [
          { id: "s1", reps: 8, weight: 100, completed: false },
          { id: "s2", reps: 8, weight: 105, completed: false },
        ],
      },
    ],
  }
  await seedBaseStorage(page, { session })
  await page.goto("/workout/session?routineId=" + routine.id + "&gym=sowa")

  // Focus set 1's weight so a text box is selected / keyboard is up.
  const set1Weight = page.locator('input[type="number"]').nth(0)
  await set1Weight.focus()
  await expect(set1Weight).toBeFocused()

  // Complete set 1 (already valid: weight + reps filled).
  await page.locator('button[aria-label="Complete Set"]:not([disabled])').first().click()
  await expect(page.locator('button[aria-label="Mark Set Incomplete"]')).toBeVisible()

  // No text box stays selected, and set 2's weight is NOT auto-focused — but its
  // prefilled value is still there, ready to be tapped if the user wants it.
  const set2Weight = page.locator('input[type="number"]').nth(2)
  await expect(set2Weight).not.toBeFocused()
  const activeIsInput = await page.evaluate(() => document.activeElement?.tagName === "INPUT")
  expect(activeIsInput).toBe(false)
  await expect(set2Weight).toHaveValue("105")
})

test("resumes active session when routine is missing from library", async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("__resume_missing_routine_seeded") === "true") return
    localStorage.clear()
    localStorage.setItem("workout_routines_v2", JSON.stringify([]))
    localStorage.setItem(
      "workoutSessions",
      JSON.stringify([
        {
          id: "legacy-session-1",
          routineId: "legacy-routine-id",
          routineName: "Legacy Routine",
          status: "in_progress",
          startedAt: new Date().toISOString(),
          activeDurationSeconds: 0,
          currentExerciseIndex: 0,
          exercises: [
            {
              id: "legacy-ex-1",
              name: "Legacy Row",
              targetSets: 2,
              targetReps: "6-8",
              completed: false,
              sets: [
                { id: "legacy-s1", reps: 8, weight: 100, completed: true },
                { id: "legacy-s2", reps: null, weight: null, completed: false },
              ],
            },
          ],
        },
      ]),
    )
    localStorage.setItem("currentSessionId", "legacy-session-1")
    localStorage.setItem("__resume_missing_routine_seeded", "true")
  })

  await page.goto("/workout/session?routineId=legacy-routine-id&gym=sowa")
  await expect(page.getByText("LEGACY ROW")).toBeVisible()
})

test.describe("Browsing other days during an active workout", () => {
  test.use({ hasTouch: true })

  // Days are picked on the Month face. The
  // behaviour under test is the same — browsing off the session's day — only
  // the gesture that gets you there changed.
  const selectDayOffset = async (page: any, offset: number) => {
    const target = new Date()
    target.setHours(0, 0, 0, 0)
    target.setDate(target.getDate() + offset)
    const key = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-${String(
      target.getDate(),
    ).padStart(2, "0")}`
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Month" }).click()
    const cell = page.getByTestId(`calendar-day-${key}`)
    // Near the end of a month, tomorrow is on the next page.
    if (!(await cell.count())) await page.getByRole("button", { name: offset > 0 ? "Next month" : "Previous month" }).click()
    await cell.click()
    await expect(cell).toHaveAttribute("aria-current", "date")
    // A planned day opens its exercises; from there, or for a rest day by the
    // first tab, on to the day itself.
    const plan = page.getByRole("dialog")
    if (await plan.isVisible()) await plan.getByRole("button", { name: "Go to this day" }).click()
    else await page.getByRole("group", { name: "View" }).getByRole("button").first().click()
    await expect(plan).toHaveCount(0)
  }

  const activeSession = {
    id: "session-browse-days",
    routineId: routine.id,
    routineName: routine.name,
    status: "in_progress",
    startedAt: new Date().toISOString(),
    currentExerciseIndex: 0,
    exercises: [
      {
        id: "ex-1",
        name: "Overhand Row",
        targetSets: 2,
        targetReps: "6-8",
        completed: false,
        sets: [
          { id: "s1", reps: 8, weight: 100, completed: true },
          { id: "s2", reps: null, weight: null, completed: false },
        ],
      },
    ],
  }

  // The session is read from localStorage in a mount effect, which then snaps the
  // selected day to the session's day. Swiping before that lands would be undone,
  // so wait for the active-session view before touching the day header.
  const gotoHomeWithActiveSession = async (page: any) => {
    await seedBaseStorage(page, { session: activeSession })
    await page.goto("/")
    await expect(page.getByRole("button", { name: /^Resume / })).toBeVisible()
    await expect(page.getByTestId("selected-day-label")).toHaveText("Today")
  }

  test("picking another day leaves the active session view and says what is still running", async ({ page }) => {
    await gotoHomeWithActiveSession(page)

    await selectDayOffset(page, 1)

    await expect(page.getByTestId("selected-day-label")).toHaveText("Tomorrow")
    // The day is no longer rendered as the active session…
    await expect(page.getByTestId("face-sub")).not.toContainText("In progress")
    await expect(page.getByRole("button", { name: "Discard workout" })).toHaveCount(0)
    // …but the workout stays one tap away, and named.
    await expect(page.getByTestId("session-banner")).toContainText("Upper Body in progress")
    await expect(page.getByRole("button", { name: "Resume Upper Body" })).toBeVisible()

    await selectDayOffset(page, 0)
    await expect(page.getByTestId("selected-day-label")).toHaveText("Today")
    await expect(page.getByRole("button", { name: /^Resume / })).toBeVisible()
    await expect(page.getByTestId("session-banner")).toHaveCount(0)
  })

  test("the main button returns to the in-progress session from any day", async ({ page }) => {
    await gotoHomeWithActiveSession(page)
    await selectDayOffset(page, 1)
    await expect(page.getByTestId("selected-day-label")).toHaveText("Tomorrow")

    await page.getByRole("button", { name: "Resume Upper Body" }).click()
    await expect(page).toHaveURL(new RegExp(`/workout/session\\?routineId=${routine.id}`))
  })

  test("View day returns to the day the session was started on", async ({ page }) => {
    await gotoHomeWithActiveSession(page)
    await selectDayOffset(page, 1)
    await expect(page.getByTestId("selected-day-label")).toHaveText("Tomorrow")
    await selectDayOffset(page, 2)
    await expect(page.getByTestId("selected-day-label")).not.toHaveText(/Today|Tomorrow/)

    await page.getByRole("button", { name: "View day" }).click()
    await expect(page.getByTestId("selected-day-label")).toHaveText("Today")
    await expect(page.getByRole("button", { name: /^Resume / })).toBeVisible()
  })
})
