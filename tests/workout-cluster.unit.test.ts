import { test } from "node:test"
import assert from "node:assert/strict"
import { CLUSTER_LAYOUTS, clusterPose, GAUGE_RADIUS, repsScale, weightScale } from "../lib/cluster-layout"
import { compareSet, targetForSet } from "../lib/set-comparison"
import { minutesLeft } from "../lib/time-left"
import { calculatePlates, platesText } from "../lib/plate-math"

const SCREENS = [
  [390, 520],
  [375, 330],
  [430, 640],
  [880, 470],
  [720, 560],
] as const

test("both gauges stay inside the page in every layout, resting or not", () => {
  for (const [width, height] of SCREENS) {
    for (const layout of CLUSTER_LAYOUTS) {
      for (const resting of [false, true]) {
        const pose = clusterPose({ layout, resting, width, height })
        for (const gauge of [pose.weight, pose.reps]) {
          const radius = GAUGE_RADIUS * gauge.s
          const where = `${layout} ${resting ? "rest" : "live"} at ${width}×${height}`
          assert.ok(gauge.s > 0, where)
          assert.ok(gauge.x - radius >= 0 && gauge.x + radius <= width, `${where}: sides`)
          // A dial is open at the bottom: its ticks end 0.71 of the way down.
          assert.ok(gauge.y - radius >= 0 && gauge.y + radius * 0.72 <= height + 1, `${where}: top and bottom`)
        }
      }
    }
  }
})

test("the two gauges never overlap, and rest makes the timer the larger one", () => {
  for (const [width, height] of SCREENS) {
    for (const layout of CLUSTER_LAYOUTS) {
      for (const resting of [false, true]) {
        const { weight, reps } = clusterPose({ layout, resting, width, height })
        const distance = Math.hypot(weight.x - reps.x, weight.y - reps.y)
        assert.ok(distance >= GAUGE_RADIUS * 0.9 * (weight.s + reps.s) * 0.95, `${layout} ${resting} ${width}×${height}`)
        assert.equal(reps.s > weight.s, resting)
      }
    }
  }
})

test("last time's weight sits at twelve o'clock", () => {
  assert.equal(weightScale(195, 200), 390)
  // Nothing to compare to: a round full scale with room above the weight.
  assert.equal(weightScale(null, 45), 100)
  assert.equal(weightScale(null, 135), 200)
  assert.equal(weightScale(0, null), 50)
})

test("the reps scale grows for high-rep work", () => {
  assert.equal(repsScale(8, "6-9"), 20)
  assert.equal(repsScale(15, "12-20"), 30)
  assert.equal(repsScale(30, "20-30"), 40)
  assert.equal(repsScale(null, undefined), 20)
})

test("compareSet: green only for a set that beats last time", () => {
  const last = { weight: 100, reps: 8 }
  assert.deepEqual(compareSet({ weight: 105, reps: 8 }, last, 2000), { beat: true, text: "+5 lb" })
  assert.deepEqual(compareSet({ weight: 100, reps: 9 }, last, 2000), { beat: true, text: "+1 rep" })
  assert.deepEqual(compareSet({ weight: 100, reps: 8 }, last, 2000), { beat: false, text: "Matched" })
  assert.deepEqual(compareSet({ weight: 90, reps: 9 }, last, 2000), { beat: true, text: "+10 lb volume" })
  assert.deepEqual(compareSet({ weight: 90, reps: 8 }, last, 2000), { beat: false, text: "Recovery set" })
  assert.deepEqual(compareSet({ weight: 100, reps: 9 }, last, 850), { beat: true, text: "Personal best" })
  assert.equal(compareSet({ weight: 100, reps: 9 }, null, 0), null)
  assert.equal(compareSet({ weight: null, reps: 9 }, last, 0), null)
})

test("targetForSet picks this set's target when each has its own", () => {
  assert.equal(targetForSet("8-10 / 8-10 / 12-15", 2), "12–15")
  assert.equal(targetForSet("8-10 / 12-15", 5), "12–15")
  assert.equal(targetForSet("6-9", 3), "6–9")
  assert.equal(targetForSet(undefined, 0), "")
})

test("minutesLeft uses your own pace, then the plan, then says nothing", () => {
  assert.equal(minutesLeft({ setsLeft: 10, totalSets: 20, averageSecondsPerSet: 150, plannedTime: "57 min" }), 25)
  assert.equal(minutesLeft({ setsLeft: 11, totalSets: 22, averageSecondsPerSet: null, plannedTime: "57 min" }), 29)
  assert.equal(minutesLeft({ setsLeft: 5, totalSets: 5, averageSecondsPerSet: null, plannedTime: "a while" }), null)
  assert.equal(minutesLeft({ setsLeft: 0, totalSets: 5, averageSecondsPerSet: 150 }), 0)
  assert.equal(minutesLeft({ setsLeft: 1, totalSets: 5, averageSecondsPerSet: 5 }), 1)
})

test("plates: per side with a bar, in total, and capped by the machine", () => {
  assert.equal(platesText(calculatePlates(225, 45, "per-side")), "2×45")
  assert.equal(platesText(calculatePlates(195, 0, "per-side")), "2×45 + 5 + 2.5")
  assert.equal(platesText(calculatePlates(90, 0, "total")), "2×45")
  assert.equal(platesText(calculatePlates(100, 0, "per-side", 25)), "2×25")
  assert.deepEqual(calculatePlates(45, 45, "per-side"), [])
})
