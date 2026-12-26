// Akt's Home Screen widgets are drawn from files that scheduled Claude tasks
// write, one task for each widget. The tasks run every evening; this starts them
// as soon as a workout is finished, so the widgets don't wait for that.
//
// Each needs two settings on the server, both from its task's API trigger
// (claude.ai/code/routines → the task → Edit → Trigger → API): the Fire URL, and
// a token that can only start that one task. A widget without both is skipped
// and has only its evening run.
const WIDGETS = [
  { name: "Akt Progress", url: "WIDGET_TASK_URL", token: "WIDGET_TASK_TOKEN" },
  { name: "Akt Today", url: "WIDGET_TODAY_TASK_URL", token: "WIDGET_TODAY_TASK_TOKEN" },
] as const

const TIMEOUT_MS = 5_000

/** Catching up on old workouts is no news for the widgets, and each run costs. */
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

/** Starts the tasks. Never throws: a stale widget must not fail a saved workout. */
export async function refreshWidgets(): Promise<void> {
  await Promise.all(WIDGETS.map(({ name, url, token }) => startTask(name, process.env[url], process.env[token])))
}

async function startTask(name: string, url: string | undefined, token: string | undefined) {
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
    if (!response.ok) console.error(`Refreshing ${name} was refused (${response.status})`)
  } catch (error) {
    console.error(`Refreshing ${name} failed:`, error instanceof Error ? error.message : error)
  }
}
