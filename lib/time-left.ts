/**
 * Minutes of workout left. Uses your real average time per set (rest and
 * walking between machines included) and falls back to the plan's estimate
 * before there is any history. Null when neither is known.
 */
export function minutesLeft({
  setsLeft,
  totalSets,
  averageSecondsPerSet,
  plannedTime,
}: {
  setsLeft: number
  totalSets: number
  averageSecondsPerSet: number | null
  /** The routine's estimate, e.g. "57 min". */
  plannedTime?: string
}): number | null {
  if (setsLeft <= 0) return 0
  const planned = Number(plannedTime?.match(/(\d+)\s*min/i)?.[1] ?? NaN)
  const perSet =
    averageSecondsPerSet ?? (Number.isFinite(planned) && totalSets > 0 ? (planned * 60) / totalSets : null)
  if (perSet === null) return null
  return Math.max(1, Math.round((perSet * setsLeft) / 60))
}
