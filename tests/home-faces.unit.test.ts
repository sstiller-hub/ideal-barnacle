import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bestFace,
  dayFace,
  formatMinutes,
  formatVolume,
  mixFaces,
  monthFace,
  SHAPE_COUNT,
  splitRoutineName,
  STAGE,
  weekFace,
  type MonthCell,
  type SetMark,
  type Shape,
} from "../lib/home-faces"

const seen = (shapes: Shape[]) => shapes.filter((shape) => shape.opacity > 0)
const isGreen = (shape: Shape) => shape.red === 52 && shape.green === 211
const open = (count: number): SetMark[] => Array.from({ length: count }, () => "open")
const month = (days: number): MonthCell[] =>
  Array.from({ length: days }, () => ({ status: "completed", level: 2, selected: false }))

test("every face is 31 finite shapes, and what shows stays on the stage", () => {
  const faces: Record<string, Shape[]> = {
    upper: dayFace([open(4), open(3), open(3), open(3), open(3), open(3), open(3)]),
    "one set": dayFace([open(1)]),
    "no sets": dayFace([]),
    "too many sets": dayFace(Array.from({ length: 12 }, () => open(4))),
    week: weekFace([31000, 33000, 28900, 34800, 36100, 12900]),
    "week past last": weekFace([1000, 2000, 3000, 4000, 5000, 9000]),
    "empty weeks": weekFace([]),
    "five rows": monthFace(month(31), 1),
    "six rows": monthFace(month(31), 6),
    february: monthFace(month(28), 0),
    best: bestFace(Array.from({ length: 40 }, (_, index) => 200 + index)),
    "one session": bestFace([247]),
    "never logged": bestFace([]),
  }
  for (const [name, shapes] of Object.entries(faces)) {
    assert.equal(shapes.length, SHAPE_COUNT, name)
    for (const shape of shapes) assert.ok(Object.values(shape).every(Number.isFinite), `${name}: finite`)
    for (const shape of seen(shapes)) {
      const reach = shape.r ? Math.hypot(shape.w, shape.h) / 2 : 0
      const halfW = Math.max(reach, shape.w / 2)
      const halfH = Math.max(reach, shape.h / 2)
      assert.ok(shape.x - halfW >= 0 && shape.x + halfW <= STAGE.width, `${name}: x ${shape.x}`)
      assert.ok(shape.y - halfH >= 0 && shape.y + halfH <= STAGE.height, `${name}: y ${shape.y}`)
    }
  }
})

test("the day shows one tick per set, green only for a gain", () => {
  assert.equal(seen(dayFace([open(4), open(3)])).length, 7)
  assert.ok(seen(dayFace([open(4), open(3)])).every((shape) => shape.opacity === 1 && !isGreen(shape)))

  const underway = dayFace([["done", "beat", "open"]])
  assert.equal(underway.filter(isGreen).filter((shape) => shape.opacity > 0).length, 1)
  assert.ok(underway[2].opacity < 0.5, "a set still to do is dim once others are lit")
})

test("this week fills towards last week, and only turns green past it", () => {
  const behind = weekFace([0, 0, 0, 0, 10000, 4000]).slice(25, 30)
  assert.deepEqual(behind.map((shape) => shape.opacity > 0.9), [true, true, false, false, false])
  assert.ok(!behind.some(isGreen))
  assert.ok(weekFace([0, 0, 0, 0, 10000, 10500]).slice(25, 30).every((shape) => isGreen(shape) && shape.opacity === 1))
  // Nothing to beat is not a win.
  assert.ok(!weekFace([0, 0, 0, 0, 0, 10500]).some(isGreen))
})

test("a month hides the shapes it has no days for, and the chosen day is white", () => {
  const cells = month(30)
  cells[22].selected = true
  const shapes = monthFace(cells, 1)
  assert.equal(seen(shapes).length, 30)
  assert.equal(shapes.filter((shape) => shape.red === 255 && shape.opacity > 0).length, 1)
  assert.equal(shapes[22].red, 255)
})

test("the best session is the one green bar, and the latest wins a tie", () => {
  const shapes = bestFace([200, 247, 240, 247, 230])
  assert.deepEqual(shapes.map((shape, index) => (isGreen(shape) ? index : -1)).filter((index) => index >= 0), [3])
})

test("mixFaces is halfway at a half", () => {
  const from = weekFace([1, 2, 3, 4, 5, 6])
  const to = monthFace(month(31), 0)
  assert.deepEqual(mixFaces(from, to, 0), from)
  assert.equal(mixFaces(from, to, 0.5)[7].x, (from[7].x + to[7].x) / 2)
})

test("words", () => {
  assert.deepEqual(splitRoutineName("Upper 1 – Chest + Lats"), { title: "Upper 1", focus: "Chest + Lats" })
  assert.deepEqual(splitRoutineName("Shoulders & Arms – Joint-Smart"), { title: "Shoulders & Arms", focus: "Joint-Smart" })
  assert.deepEqual(splitRoutineName("Full Body"), { title: "Full Body", focus: null })
  assert.equal(formatVolume(26140), "26.1K")
  assert.equal(formatVolume(850), "850")
  assert.equal(formatMinutes(3400), "57 min")
  assert.equal(formatMinutes(4800), "1 hr 20 min")
  assert.equal(formatMinutes(3600), "1 hr")
})
