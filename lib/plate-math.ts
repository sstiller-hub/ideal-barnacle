import { normalizeExerciseName } from "./workout-storage"

export type PlateMode = "per-side" | "total"
export type PlateCount = { plate: number; count: number }

// Some exercises are named for a specific machine that only accepts plates up
// to a certain size. Keyed by normalized exercise name → the heaviest plate
// (lb) that machine's pegs will take. Plates above the cap are excluded from
// the plate-math suggestion for that exercise.
const MAX_PLATE_BY_EXERCISE: Record<string, number> = {
  "arsenal reloaded incline fly": 25,
}

export function getMaxPlateForExercise(name: string): number | null {
  return MAX_PLATE_BY_EXERCISE[normalizeExerciseName(name)] ?? null
}

export function calculatePlates(
  weight: number,
  startingWeight: number,
  mode: PlateMode,
  maxPlate: number | null = null,
): PlateCount[] {
  const adjusted = Math.max(0, weight - startingWeight)
  const plateWeight = mode === "per-side" ? adjusted / 2 : adjusted

  if (plateWeight <= 0) return []

  const availablePlates = [45, 35, 25, 10, 5, 2.5].filter((plate) => maxPlate === null || plate <= maxPlate)
  const plates: PlateCount[] = []
  let remaining = plateWeight

  for (const plate of availablePlates) {
    const count = Math.floor(remaining / plate)
    if (count > 0) {
      plates.push({ plate, count })
      remaining -= plate * count
    }
  }

  return plates
}

export function platesText(plates: PlateCount[]): string {
  return plates.map(({ plate, count }) => (count > 1 ? `${count}×${plate}` : `${plate}`)).join(" + ")
}
