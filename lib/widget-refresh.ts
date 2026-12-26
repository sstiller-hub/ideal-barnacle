// Akt's Home Screen widget is drawn from a file that a scheduled Claude task
// writes. The task runs every evening; this starts it as soon as a workout is
// finished, so the widget doesn't wait for that.
//
// Needs two settings on the server, both from the task's API trigger
// (claude.ai/code/routines → the task → Edit → Trigger → API). Without them
// nothing is sent and the evening run is the only one.
//   WIDGET_TASK_URL    the Fire URL
//   WIDGET_TASK_TOKEN  its token, which can only start this one task

const TIMEOUT_MS = 5_000

/** Catching up on old workouts is no news for the widget, and each run costs. */
const RECENT_MS = 24 * 60 * 60 * 1000

/** Whether saving this workout is the moment it was finished. */
export function isNewlyFinished(
  completedAt: string | null | undefined,
  savedCompletedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!completedAt || savedCompletedAt) return false
  const age = now - Date.parse(completedAt)
  return Number.isFinite(age) && age < RECENT_MS
}

/** Starts the task. Never throws: a stale widget must not fail a saved workout. */
export async function refreshWidget(): Promise<void> {
  const url = process.env.WIDGET_TASK_URL
  const token = process.env.WIDGET_TASK_TOKEN
  if (!url || !token) return
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      // Nothing about the workout is sent. The task reads what it needs itself.
      body: "{}",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) console.error(`Widget refresh was refused (${response.status})`)
  } catch (error) {
    console.error("Widget refresh failed:", error instanceof Error ? error.message : error)
  }
}
