import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import type { AddressInfo } from "node:net"

// Saving a workout deletes the sets it has and writes the ones sent. This runs
// the real route against a stand-in for Supabase to check that a finished
// workout is never cut down to a partial copy of itself.

const saved = { completedAt: null as string | null, sets: 0 }
let writes: string[] = []

const supabase = http.createServer((request, response) => {
  let body = ""
  request.on("data", (chunk) => (body += chunk))
  request.on("end", () => {
    const url = decodeURIComponent(request.url ?? "")
    const table = url.split("?")[0].split("/").pop()
    const reply = (value: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" })
      response.end(JSON.stringify(value))
    }
    if (url.includes("/auth/v1/user")) return reply({ id: "11111111-1111-4111-8111-111111111111", aud: "authenticated" })
    if (request.method !== "GET") {
      writes.push(`${request.method} ${table}`)
      if (table !== "workout_exercises" || request.method !== "POST") return reply([], 201)
      return reply(JSON.parse(body).map((row: any, index: number) => ({ id: `e${index}`, exercise_id: row.exercise_id })), 201)
    }
    if (table === "workouts" && url.includes("select=completed_at")) return reply([{ completed_at: saved.completedAt }])
    if (table === "workout_exercises" && url.includes("workout_sets(completed)")) {
      return reply([{ id: "e0", workout_sets: Array.from({ length: saved.sets }, () => ({ completed: true })) }])
    }
    reply([])
  })
})

let POST: (request: Request) => Promise<Response>

before(async () => {
  await new Promise<void>((resolve) => supabase.listen(0, "127.0.0.1", resolve))
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test"
  ;({ POST } = await import("../app/api/workouts/commit/route"))
})

after(() => {
  supabase.close()
  supabase.closeAllConnections()
})

async function commit(setCount: number, { finished = true } = {}) {
  writes = []
  const response = await POST(
    new Request("http://akt.test/api/workouts/commit", {
      method: "POST",
      headers: { authorization: "Bearer test" },
      body: JSON.stringify({
        workout: {
          workout_id: "550e8400-e29b-41d4-a716-446655440000",
          started_at: "2026-03-23T14:00:00Z",
          completed_at: finished ? "2026-03-23T15:00:00Z" : null,
          updated_at_client: 1,
          schema_version: 1,
        },
        sets: Array.from({ length: setCount }, (_, index) => ({
          set_id: `550e8400-e29b-41d4-a716-4466554400${String(index).padStart(2, "0")}`,
          exercise_id: "row",
          exercise_name: "Row",
          set_index: index,
          reps: 8,
          weight: 100,
          completed: true,
        })),
      }),
    }),
  )
  return { status: response.status, body: await response.json() }
}

test("a finished workout is not replaced by one with fewer sets, and nothing is touched", async () => {
  Object.assign(saved, { completedAt: "2026-03-23T15:00:00Z", sets: 21 })
  const { status, body } = await commit(1)
  assert.equal(status, 409)
  assert.equal(body.code, "fewer_sets")
  assert.deepEqual(writes, [])
})

test("the same sets again, or more of them, are saved", async () => {
  Object.assign(saved, { completedAt: "2026-03-23T15:00:00Z", sets: 21 })
  assert.equal((await commit(21)).status, 200)
  assert.equal((await commit(24)).status, 200)
  assert.ok(writes.includes("POST workout_sets"))
})

test("a workout still running may lose sets", async () => {
  Object.assign(saved, { completedAt: null, sets: 5 })
  assert.equal((await commit(1, { finished: false })).status, 200)
})
