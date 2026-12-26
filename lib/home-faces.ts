// Home's four faces, as pure geometry.
//
// One set of 31 shapes (a long month has 31 days) is every picture on Home:
// today's sets as a dial, the last six weeks as columns, the month as a grid,
// a lift's history as bars. Changing face moves the same shapes, so each face
// is just 31 places to be. Shapes a face has no use for fade out where they
// can be picked up from again.

import type { DayStatus, HeatLevel } from "./home-calendar"

export const SHAPE_COUNT = 31
/** Everything is drawn on this size, then scaled to fit. */
export const STAGE = { width: 390, height: 330 }

export const HOME_FACES = ["day", "week", "month", "best"] as const
export type HomeFace = (typeof HOME_FACES)[number]

export type Shape = {
  /** Centre. */
  x: number
  y: number
  w: number
  h: number
  /** Degrees. */
  r: number
  radius: number
  opacity: number
  red: number
  green: number
  blue: number
}

const WHITE = { red: 255, green: 255, blue: 255 }
/** --good. Only for something that beat last time. */
const GOOD = { red: 52, green: 211, blue: 153 }
const grey = (value: number) => ({ red: value, green: value, blue: value })

const CENTRE_X = STAGE.width / 2

function fill(shapes: Shape[], spare: (index: number) => Shape): Shape[] {
  return Array.from({ length: SHAPE_COUNT }, (_, index) => shapes[index] ?? { ...spare(index), opacity: 0 })
}

// ---- Day: one tick per set, gathered by exercise --------------------------

export type SetMark = "open" | "done" | "beat"

const DIAL = { y: 166, orbit: 132, sweep: 270, tickWidth: 6, tickHeight: 27 }
/** The gap between exercises, in ticks, on top of the ordinary spacing. */
const EXERCISE_GAP = 0.67
/** A short workout keeps its ticks together at the top instead of spreading them thin. */
const MAX_STEP = 20

export function dayFace(exercises: SetMark[][], { dimmed = false }: { dimmed?: boolean } = {}): Shape[] {
  let groups = exercises.filter((sets) => sets.length > 0)
  const total = groups.reduce((sum, sets) => sum + sets.length, 0)
  // More sets than shapes: one evenly spaced run, still in proportion.
  if (total > SHAPE_COUNT) {
    const all = groups.flat()
    groups = [Array.from({ length: SHAPE_COUNT }, (_, index) => all[Math.floor((index * total) / SHAPE_COUNT)])]
  }

  const count = Math.min(total, SHAPE_COUNT)
  const units = Math.max(1, count - 1 + Math.max(0, groups.length - 1) * EXERCISE_GAP)
  const step = Math.min(DIAL.sweep / units, MAX_STEP)
  let angle = (-step * units) / 2

  const place = (degrees: number): Pick<Shape, "x" | "y" | "w" | "h" | "r" | "radius"> => {
    const radians = (degrees * Math.PI) / 180
    return {
      x: CENTRE_X + DIAL.orbit * Math.sin(radians),
      y: DIAL.y - DIAL.orbit * Math.cos(radians),
      w: DIAL.tickWidth,
      h: DIAL.tickHeight,
      r: degrees,
      radius: DIAL.tickWidth / 2,
    }
  }

  // Anything still open is dim only when something else is lit to compare with.
  const started = groups.some((sets) => sets.some((mark) => mark !== "open"))
  const shapes: Shape[] = []
  groups.forEach((sets, group) => {
    if (group > 0) angle += step * EXERCISE_GAP
    sets.forEach((mark) => {
      shapes.push({
        ...place(angle),
        opacity: dimmed ? 0.28 : mark === "open" && started ? 0.24 : 1,
        ...(mark === "beat" ? GOOD : WHITE),
      })
      angle += step
    })
  })

  return fill(shapes, (index) => shapes[index % Math.max(1, shapes.length)] ?? { ...place(index * 9 - 135), opacity: 0, ...WHITE })
}

// ---- Week: six weeks of volume, the current one filling up -----------------

export const WEEKS_SHOWN = 6
const BLOCKS = 5
const COLUMN = { pitch: 57, width: 46, base: 300, tallest: 256, gap: 5 }

export const weekColumnX = (index: number) => CENTRE_X + (index - (WEEKS_SHOWN - 1) / 2) * COLUMN.pitch

/** `volumes` is oldest first and ends with the current week. */
export function weekFace(volumes: number[]): Shape[] {
  const weeks = Array.from({ length: WEEKS_SHOWN }, (_, index) => volumes[volumes.length - WEEKS_SHOWN + index] ?? 0)
  const current = weeks[WEEKS_SHOWN - 1]
  const previous = weeks[WEEKS_SHOWN - 2]
  const highest = Math.max(...weeks, 1)

  const shapes = weeks.flatMap((volume, week) => {
    const isCurrent = week === WEEKS_SHOWN - 1
    // This week stands as tall as last week and fills towards it; past that,
    // it grows on its own and turns green.
    const goal = isCurrent ? Math.max(current, previous) : volume
    const height = (goal / highest) * COLUMN.tallest
    const block = Math.max(6, height / BLOCKS)
    const filled = isCurrent && goal > 0 ? (current / goal) * BLOCKS : 0
    const beat = isCurrent && previous > 0 && current > previous
    return Array.from({ length: BLOCKS }, (_, index): Shape => {
      const lit = Math.min(1, Math.max(0, filled - index))
      return {
        x: weekColumnX(week),
        // An empty week is a single line on the floor, not a gap.
        y: goal > 0 ? COLUMN.base - block * (index + 0.5) : COLUMN.base - 3,
        w: COLUMN.width,
        h: Math.max(3, block - (goal > 0 ? COLUMN.gap : 3)),
        r: 0,
        radius: goal > 0 ? Math.min(9, block / 3) : 2,
        opacity: goal === 0 ? (index === 0 ? 0.16 : 0) : isCurrent ? 0.14 + 0.86 * lit : 0.36,
        ...(beat ? GOOD : WHITE),
      }
    })
  })

  return fill(shapes, () => shapes[shapes.length - 1])
}

// ---- Month: a cell per day --------------------------------------------------

export type MonthCell = { status: DayStatus; level: HeatLevel; selected: boolean }

const CELL = { pitch: 49, size: 43, top: 48 }
export const WEEKDAY_LABEL_Y = 12

const LEVEL_GREY: Record<HeatLevel, number> = { 0: 20, 1: 52, 2: 74, 3: 100, 4: 168 }

/** Rows sit closer together in a month that needs six of them. */
export function monthCellPosition(day: number, blanks: number, daysInMonth: number): { x: number; y: number; size: number } {
  const rows = Math.ceil((blanks + daysInMonth) / 7)
  const pitch = rows > 5 ? 49 : 54
  const slot = blanks + day - 1
  return {
    x: CENTRE_X + ((slot % 7) - 3) * CELL.pitch,
    y: CELL.top + Math.floor(slot / 7) * pitch,
    size: CELL.size,
  }
}

/** White text reads on every cell except the two brightest. */
export const monthCellTextIsDark = (cell: MonthCell) => cell.selected || cell.level === 4

export function monthFace(cells: MonthCell[], blanks: number): Shape[] {
  const shapes = cells.map((cell, index): Shape => {
    const { x, y, size } = monthCellPosition(index + 1, blanks, cells.length)
    const shade = cell.status === "completed" ? LEVEL_GREY[cell.level] : cell.status === "plan" ? 32 : LEVEL_GREY[0]
    return {
      x,
      y,
      w: size,
      h: size,
      r: 0,
      radius: 15,
      // Selection wins over every heat level, so a heavy day is never mistaken
      // for the one being looked at.
      ...(cell.selected ? WHITE : grey(shade)),
      opacity: 1,
    }
  })
  return fill(shapes, () => ({ ...shapes[shapes.length - 1], w: 8, h: 8, radius: 4 }))
}

// ---- Best: a lift's sessions, the best one lit -----------------------------

const BARS = { base: 306, shortest: 44, range: 226, span: 340, maxPitch: 40 }

/** `values` is oldest first: how strong the best set of each session was. With none, a row of dots waits. */
export function bestFace(values: number[]): Shape[] {
  const recent = values.slice(-SHAPE_COUNT)
  const low = Math.min(...recent)
  const high = Math.max(...recent)
  const pitch = Math.min(BARS.span / Math.max(1, recent.length), BARS.maxPitch)
  const width = Math.max(5, pitch * 0.58)
  // The latest session to reach the top: the one the title is about.
  const bestIndex = recent.lastIndexOf(high)

  const shapes = recent.map((value, index): Shape => {
    const share = high > low ? (value - low) / (high - low) : 0.6
    const h = BARS.shortest + share * BARS.range
    return {
      x: CENTRE_X + (index - (recent.length - 1) / 2) * pitch,
      y: BARS.base - h / 2,
      w: width,
      h,
      r: 0,
      radius: Math.min(8, width / 2),
      opacity: index === bestIndex ? 1 : 0.28 + 0.3 * ((index + 1) / recent.length),
      ...(index === bestIndex ? GOOD : WHITE),
    }
  })

  return fill(shapes, (index) => ({
    x: CENTRE_X + (index / (SHAPE_COUNT - 1) - 0.5) * BARS.span,
    y: BARS.base,
    w: 5,
    h: 5,
    r: 0,
    radius: 2.5,
    opacity: 0,
    ...WHITE,
  })).map((shape) => (recent.length > 0 ? shape : { ...shape, opacity: 0.2 }))
}

/** Part of the way from one face to another, for a finger dragging between them. */
export function mixFaces(from: Shape[], to: Shape[], amount: number): Shape[] {
  return from.map((shape, index) => {
    const next = { ...shape }
    for (const key of Object.keys(shape) as (keyof Shape)[]) {
      next[key] = shape[key] + (to[index][key] - shape[key]) * amount
    }
    return next
  })
}

// ---- Words -------------------------------------------------------------------

/** "Upper 1 – Chest + Lats" is a name and what it is about. */
export function splitRoutineName(name: string): { title: string; focus: string | null } {
  const [title, ...rest] = name.split(/\s+[–—-]\s+/)
  return { title: title.trim(), focus: rest.length > 0 ? rest.join(" – ").trim() : null }
}

/** "30.6K" from a thousand up, a whole number below. */
export function formatVolume(value: number): string {
  const size = Math.abs(value)
  return size >= 1000 ? `${(size / 1000).toFixed(1)}K` : `${Math.round(size)}`
}

/** "56 min", "1 hr 20 min". */
export function formatMinutes(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""}`
}
