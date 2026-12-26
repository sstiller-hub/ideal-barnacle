import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

// The two sheets used mid-workout: the exercise order, and the equipment page
// inside the exercise options.

const exercise = (id: string, name: string) => ({
  id,
  name,
  type: "strength",
  targetSets: 2,
  targetReps: "8-10",
  notes: "Rest 2m",
})

const routine = {
  id: "sheets-routine",
  name: "Sheets Routine",
  description: "Demo routine",
  estimatedTime: "30 min",
  category: "Test",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  exercises: [exercise("ex-1", "Overhand Row"), exercise("ex-2", "Incline Dumbbell Bench"), exercise("ex-3", "Cable Curl")],
}

const equipment = {
  id: "eq-1",
  exercise_name: "overhand row",
  equipment_name: "Iso-Lateral Row",
  brand: "Hammer Strength",
  equipment_type: "plate-loaded machine",
  notes: null,
  scope: "standing",
  valid_on: null,
  created_at: new Date().toISOString(),
}

async function start(page: Page, { withEquipment = false } = {}) {
  await page.addInitScript(
    ({ routineSeed, equipmentSeed }) => {
      if (localStorage.getItem("sheets-seeded")) return
      localStorage.clear()
      localStorage.setItem("sheets-seeded", "1")
      localStorage.setItem("workout_routines_v2", JSON.stringify([routineSeed]))
      if (equipmentSeed) localStorage.setItem("akt_exercise_equipment_v1", JSON.stringify([equipmentSeed]))
    },
    { routineSeed: routine, equipmentSeed: withEquipment ? equipment : null },
  )
  await page.goto(`/workout/session?routineId=${routine.id}&gym=sowa`)
  await expect(page.getByRole("heading", { name: "Overhand Row" })).toBeVisible()
}

const workoutOrder = (page: Page) =>
  page.evaluate(() => {
    const id = localStorage.getItem("currentSessionId")
    const session = JSON.parse(localStorage.getItem("workoutSessions") || "[]").find((item: any) => item.id === id)
    return session.exercises.map((item: any) => item.name)
  })
const routineOrder = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("workout_routines_v2") || "[]")[0].exercises.map((item: any) => item.name))

const orderSheet = (page: Page) => page.getByRole("dialog", { name: "Exercise order" })
const handle = (page: Page, name: string) => orderSheet(page).getByRole("button", { name: new RegExp(`^Move ${name}`) })
const original = ["Overhand Row", "Incline Dumbbell Bench", "Cable Curl"]

async function openOrder(page: Page) {
  await page.getByRole("button", { name: "Reorder exercises" }).click()
  await expect(orderSheet(page)).toBeVisible()
  // Dragging measures rows, so let the sheet finish arriving.
  await page.waitForTimeout(700)
}

test.describe("exercise order", () => {
  test("dragging a handle moves the exercise, and only this workout changes", async ({ page }) => {
    await start(page)
    await openOrder(page)
    const from = (await handle(page, "Cable Curl").boundingBox())!
    const to = (await handle(page, "Overhand Row").boundingBox())!
    const x = from.x + from.width / 2
    await page.mouse.move(x, from.y + from.height / 2)
    await page.mouse.down()
    for (let step = 1; step <= 12; step += 1) {
      await page.mouse.move(x, from.y + from.height / 2 + ((to.y - from.y) * step) / 12)
      await page.waitForTimeout(20)
    }
    await page.mouse.up()
    await expect(handle(page, "Cable Curl")).toHaveAccessibleName("Move Cable Curl, 1 of 3")
    await orderSheet(page).getByRole("button", { name: "Use this order" }).click()
    await expect(orderSheet(page)).toBeHidden()
    await expect.poll(() => workoutOrder(page)).toEqual(["Cable Curl", "Overhand Row", "Incline Dumbbell Bench"])
    expect(await routineOrder(page)).toEqual(original)
    // Still on the exercise you were doing.
    await expect(page.getByTestId("cluster-action")).toBeVisible()
    await expect(page.getByRole("button", { name: /^Exercise 2 of 3/ })).toHaveAttribute("aria-current", /.+/)
  })

  test("arrow keys move it too, and the routine follows when asked", async ({ page }) => {
    await start(page)
    await openOrder(page)
    await handle(page, "Overhand Row").focus()
    await page.keyboard.press("ArrowDown")
    await expect(handle(page, "Overhand Row")).toHaveAccessibleName("Move Overhand Row, 2 of 3")
    await expect(handle(page, "Overhand Row")).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("ArrowDown")
    await expect(handle(page, "Overhand Row")).toHaveAccessibleName("Move Overhand Row, 3 of 3")
    await orderSheet(page).getByRole("switch", { name: "Use for future workouts too" }).click()
    await orderSheet(page).getByRole("button", { name: "Use this order" }).click()
    const moved = ["Incline Dumbbell Bench", "Cable Curl", "Overhand Row"]
    await expect.poll(() => workoutOrder(page)).toEqual(moved)
    await expect.poll(() => routineOrder(page)).toEqual(moved)
  })

  test("Cancel forgets what was moved", async ({ page }) => {
    await start(page)
    await openOrder(page)
    await handle(page, "Overhand Row").focus()
    await page.keyboard.press("ArrowDown")
    await orderSheet(page).getByRole("button", { name: "Cancel" }).click()
    await expect(orderSheet(page)).toBeHidden()
    expect(await workoutOrder(page)).toEqual(original)
    await openOrder(page)
    await expect(handle(page, "Overhand Row")).toHaveAccessibleName("Move Overhand Row, 1 of 3")
  })
})

test.describe("equipment", () => {
  const options = (page: Page) => page.getByRole("dialog", { name: "Options for Overhand Row" })
  const equipmentPage = (page: Page) => page.getByRole("dialog", { name: "Equipment for Overhand Row" })

  test("is a page of the options sheet, with a way back", async ({ page }) => {
    await start(page, { withEquipment: true })
    await page.getByRole("button", { name: "Exercise options" }).click()
    await options(page).getByRole("button", { name: /Equipment.*Hammer Strength Iso-Lateral Row/ }).click()
    await expect(equipmentPage(page)).toContainText("Used until you save another")
    await expect(equipmentPage(page).getByRole("button", { name: "Take a new photo" })).toBeVisible()
    await expect(page.getByRole("dialog")).toHaveCount(1)

    await equipmentPage(page).getByRole("button", { name: "Back" }).click()
    await expect(options(page)).toContainText("Weight step")

    // Closing from the second page starts from the first again next time.
    await options(page).getByRole("button", { name: /^Equipment/ }).click()
    await equipmentPage(page).getByRole("button", { name: "Done" }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.getByRole("button", { name: "Exercise options" }).click()
    await expect(options(page)).toBeVisible()
  })

  test("a photo that can't be identified says why and lets you try again", async ({ page }) => {
    await start(page)
    await page.getByRole("button", { name: "Exercise options" }).click()
    await options(page).getByRole("button", { name: /Equipment.*Add a photo/ }).click()
    await page.getByTestId("equipment-file-input").setInputFiles({
      name: "machine.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
    })
    await expect(equipmentPage(page).getByRole("alert")).toHaveText(/\w/)
    await expect(equipmentPage(page).getByRole("button", { name: "Take a photo" })).toBeVisible()
  })
})

test("both sheets pass the accessibility check", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await start(page, { withEquipment: true })
  const check = async (what: string) => {
    await page.waitForTimeout(500)
    const results = await new AxeBuilder({ page: page as any }).include('[role="dialog"]').analyze()
    expect(results.violations, what).toEqual([])
  }
  await openOrder(page)
  await check("order")
  await orderSheet(page).getByRole("button", { name: "Cancel" }).click()
  await expect(orderSheet(page)).toBeHidden()
  await page.getByRole("button", { name: "Exercise options" }).click()
  await page.getByRole("button", { name: /^Equipment/ }).click()
  await check("equipment")
})
