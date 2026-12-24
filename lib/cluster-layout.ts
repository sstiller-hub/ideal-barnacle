// Where everything sits on the workout cluster, as pure geometry.
//
// The gauges are drawn once, behind the exercise pager, and the pages in front
// carry the inputs and buttons that sit on top of them. Both read their
// positions from here, so a tap always lands on the thing you can see.

export const CLUSTER_LAYOUTS = ["gauges", "focus", "sets"] as const
export type ClusterLayout = (typeof CLUSTER_LAYOUTS)[number]

/** Centre of a gauge in the page, and its scale. A gauge is 2 × GAUGE_RADIUS wide at scale 1. */
export type GaugePose = { x: number; y: number; s: number }
export type Box = { x: number; y: number; w: number }

export type ClusterPose = {
  weight: GaugePose
  /** The reps gauge, which becomes the timer during rest. */
  reps: GaugePose
  /** Last time and the comparison. Null when the set list carries them. */
  info: Box | null
  /** The "go lighter" shortcut. */
  action: Box | null
  /** `row` is how tall each set can be for all of them to fit, if they can. */
  list: (Box & { h: number; row: number }) | null
}

export const GAUGE_RADIUS = 112
/** Exercise name and set line, at the top of every page. */
export const TITLE_HEIGHT = 60

type Canvas = {
  w: number
  h: number
  weight: GaugePose
  reps: GaugePose
  info: Box
  action: Box
}

// Drawn on fixed canvases, then scaled to fit. "Tall" is a phone, "short" a
// small phone with browser bars on it, "wide" an unfolded foldable.
const TALL: Record<"gauges" | "focus", { live: Canvas; rest: Canvas }> = {
  gauges: {
    live: {
      w: 390, h: 440,
      weight: { x: 150, y: 142, s: 1.16 },
      reps: { x: 290, y: 343, s: 0.78 },
      info: { x: 24, y: 298, w: 172 },
      action: { x: 24, y: 384, w: 172 },
    },
    rest: {
      w: 390, h: 440,
      weight: { x: 304, y: 376, s: 0.56 },
      reps: { x: 178, y: 160, s: 1.34 },
      info: { x: 24, y: 318, w: 200 },
      action: { x: 24, y: 384, w: 200 },
    },
  },
  focus: {
    live: {
      w: 390, h: 466,
      weight: { x: 195, y: 172, s: 1.4 },
      reps: { x: 195, y: 408, s: 0.5 },
      info: { x: 20, y: 366, w: 116 },
      action: { x: 254, y: 374, w: 116 },
    },
    rest: {
      w: 390, h: 466,
      weight: { x: 195, y: 412, s: 0.42 },
      reps: { x: 195, y: 172, s: 1.42 },
      info: { x: 20, y: 358, w: 124 },
      action: { x: 254, y: 374, w: 116 },
    },
  },
}

const SHORT: typeof TALL = {
  gauges: {
    live: {
      w: 390, h: 268,
      weight: { x: 128, y: 116, s: 1 },
      reps: { x: 312, y: 76, s: 0.6 },
      info: { x: 256, y: 148, w: 128 },
      action: { x: 256, y: 220, w: 128 },
    },
    rest: {
      w: 390, h: 268,
      weight: { x: 312, y: 76, s: 0.56 },
      reps: { x: 128, y: 116, s: 1.02 },
      info: { x: 256, y: 148, w: 128 },
      action: { x: 256, y: 220, w: 128 },
    },
  },
  focus: {
    live: {
      w: 390, h: 268,
      weight: { x: 138, y: 122, s: 1.08 },
      reps: { x: 324, y: 62, s: 0.42 },
      info: { x: 262, y: 126, w: 118 },
      action: { x: 262, y: 206, w: 118 },
    },
    rest: {
      w: 390, h: 268,
      weight: { x: 324, y: 62, s: 0.42 },
      reps: { x: 138, y: 122, s: 1.08 },
      info: { x: 256, y: 126, w: 126 },
      action: { x: 262, y: 206, w: 118 },
    },
  },
}

const WIDE: typeof TALL = {
  gauges: {
    live: {
      w: 660, h: 300,
      weight: { x: 170, y: 150, s: 1.24 },
      reps: { x: 400, y: 172, s: 0.86 },
      info: { x: 512, y: 96, w: 140 },
      action: { x: 512, y: 180, w: 140 },
    },
    rest: {
      w: 660, h: 300,
      weight: { x: 440, y: 186, s: 0.6 },
      reps: { x: 230, y: 150, s: 1.3 },
      info: { x: 512, y: 96, w: 140 },
      action: { x: 512, y: 180, w: 140 },
    },
  },
  focus: {
    live: {
      w: 660, h: 300,
      weight: { x: 330, y: 150, s: 1.3 },
      reps: { x: 548, y: 190, s: 0.55 },
      info: { x: 24, y: 96, w: 140 },
      action: { x: 24, y: 180, w: 140 },
    },
    rest: {
      w: 660, h: 300,
      weight: { x: 548, y: 190, s: 0.5 },
      reps: { x: 330, y: 150, s: 1.3 },
      info: { x: 24, y: 96, w: 140 },
      action: { x: 24, y: 180, w: 140 },
    },
  },
}

const SETS_STRIP = {
  w: 390, h: 180,
  live: { weight: { x: 112, y: 88, s: 0.76 }, reps: { x: 284, y: 88, s: 0.62 } },
  rest: { weight: { x: 284, y: 88, s: 0.58 }, reps: { x: 112, y: 88, s: 0.78 } },
}

// Padding is the list's own above the first row, and a little air under the last.
const ROW = { max: 62, min: 44, gap: 8, padding: 10 }

/** How far the dials may move apart to use up a tall screen. */
const MAX_STRETCH = 1.16

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export function clusterPose({
  layout,
  resting,
  width,
  height,
  rows = 0,
}: {
  layout: ClusterLayout
  resting: boolean
  /** Size of one exercise page. */
  width: number
  height: number
  /** Rows the set list has to show. */
  rows?: number
}): ClusterPose {
  const stage = Math.max(0, height - TITLE_HEIGHT)
  const wide = width >= 560 && width / Math.max(1, stage) > 1.2
  const phase = resting ? "rest" : "live"

  if (layout === "sets") {
    const paneWidth = wide ? width * 0.46 : width
    const gaps = ROW.padding + Math.max(0, rows - 1) * ROW.gap
    // The dials give way so that every set is on screen at once.
    const spare = stage - (rows * ROW.max + gaps)
    const scale = Math.min(
      paneWidth / SETS_STRIP.w,
      wide ? stage / SETS_STRIP.h : clamp(Math.min(stage * 0.42, spare) / SETS_STRIP.h, 0.6, 1),
      1.25,
    )
    const left = (paneWidth - SETS_STRIP.w * scale) / 2
    const top = TITLE_HEIGHT + (wide ? (stage - SETS_STRIP.h * scale) / 2 : 0)
    const place = ({ x, y, s }: GaugePose): GaugePose => ({ x: left + x * scale, y: top + y * scale, s: s * scale })
    const listTop = wide ? TITLE_HEIGHT : top + SETS_STRIP.h * scale
    const listHeight = Math.max(0, height - listTop)
    return {
      weight: place(SETS_STRIP[phase].weight),
      reps: place(SETS_STRIP[phase].reps),
      info: null,
      action: null,
      list: {
        x: wide ? paneWidth : 0,
        y: listTop,
        w: wide ? width - paneWidth : width,
        h: listHeight,
        row: rows ? clamp(Math.floor((listHeight - gaps) / rows), ROW.min, ROW.max) : ROW.max,
      },
    }
  }

  const canvas = (wide ? WIDE : stage < width * 0.85 ? SHORT : TALL)[layout][phase]
  const scale = Math.min(width / canvas.w, stage / canvas.h, 1.4)
  const left = (width - canvas.w * scale) / 2
  // Spare height first goes between the parts, so it doesn't pool above the
  // toolbar. What is left goes mostly below: the big reading stays near the title.
  const stretch = clamp(stage / (canvas.h * scale), 1, MAX_STRETCH)
  const top = TITLE_HEIGHT + (stage - canvas.h * scale * stretch) * 0.4
  const down = (y: number) => top + y * scale * stretch
  const place = ({ x, y, s }: GaugePose): GaugePose => ({ x: left + x * scale, y: down(y), s: s * scale })
  const box = ({ x, y, w }: Box): Box => {
    // Text on the left edge lines up with the title, however narrow the dials get.
    const atEdge = !wide && x <= 24
    const start = atEdge ? 24 : left + x * scale
    return { x: start, y: down(y), w: left + (x + w) * scale - start }
  }
  return {
    weight: place(canvas.weight),
    reps: place(canvas.reps),
    info: box(canvas.info),
    action: box(canvas.action),
    list: null,
  }
}

/**
 * The weight gauge's full scale: twice last time, which puts last time at
 * twelve o'clock and makes anything past it a gain you can see. With nothing
 * to compare to, the first round number with some room above the weight.
 */
export function weightScale(lastWeight: number | null | undefined, weight: number | null | undefined): number {
  if (lastWeight && lastWeight > 0) return lastWeight * 2
  return [50, 100, 200, 400, 800].find((full) => full >= (weight ?? 0) * 1.2) ?? 1600
}

/** Full scale for reps: 20 covers most targets, and it grows for high-rep work. */
export function repsScale(lastReps: number | null | undefined, target: string | undefined): number {
  const top = Math.max(lastReps ?? 0, ...(target?.match(/\d+/g) ?? []).map(Number), 0)
  if (top <= 15) return 20
  if (top <= 24) return 30
  return Math.ceil((top * 1.25) / 10) * 10
}
