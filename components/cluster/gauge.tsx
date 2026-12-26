"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react"
import { SPRINGS } from "@/lib/motion"
import { GAUGE_RADIUS, type GaugePose } from "@/lib/cluster-layout"
import type { PlateCount } from "@/lib/plate-math"
import { platesText } from "@/lib/plate-math"
import { RollingNumber } from "./rolling-number"

const TICKS = 49
const SWEEP_START = -135
const SWEEP_STEP = 270 / (TICKS - 1)
const TICK_ORBIT = 98
const TICK_LENGTH = 16
const TICK_WIDTH = 2.5
/** Fits the ticks at their tallest. */
const FACE_SIZE = 2 * GAUGE_RADIUS + 4
/** The largest scale a layout uses, so the face stays sharp when it is big. */
const FACE_OVERSAMPLE = 1.45

export const GAUGE_NUMERAL_SIZE = 62

type GaugeTone = "ink" | "good" | "warn"

/**
 * The ring of ticks, on a canvas. As 49 elements it cost a style pass over all
 * of them on every frame of every sweep, which a phone can feel.
 */
function drawTicks(canvas: HTMLCanvasElement, progress: number, tone: GaugeTone, goodFrom: number | undefined) {
  const context = canvas.getContext("2d")
  if (!context) return
  const density = Math.min(3, window.devicePixelRatio || 1) * FACE_OVERSAMPLE
  const size = Math.round(FACE_SIZE * density)
  if (canvas.width !== size) {
    canvas.width = size
    canvas.height = size
  }
  const styles = getComputedStyle(canvas)
  const ink = tone === "warn" ? styles.getPropertyValue("--warn") : "#fff"
  const good = styles.getPropertyValue("--good")

  context.setTransform(density, 0, 0, density, size / 2, size / 2)
  context.clearRect(-FACE_SIZE / 2, -FACE_SIZE / 2, FACE_SIZE, FACE_SIZE)
  context.lineWidth = TICK_WIDTH
  context.lineCap = "round"

  const head = progress * (TICKS - 1)
  const goodTick = goodFrom === undefined ? Infinity : goodFrom * (TICKS - 1) + 0.01
  for (let index = 0; index < TICKS; index += 1) {
    const distance = index - head
    const lit = Math.min(1, Math.max(0, 0.5 - distance))
    // Ticks near the head stand taller, so the end of the sweep reads as a needle.
    const half = (TICK_LENGTH / 2) * (1 + 0.75 * Math.exp((-distance * distance) / 5)) - TICK_WIDTH / 2
    const angle = ((SWEEP_START + index * SWEEP_STEP) * Math.PI) / 180
    const x = Math.sin(angle)
    const y = -Math.cos(angle)
    context.globalAlpha = 0.18 + 0.82 * lit
    context.strokeStyle = lit > 0 && index > goodTick ? good : ink
    context.beginPath()
    context.moveTo(x * (TICK_ORBIT - half), y * (TICK_ORBIT - half))
    context.lineTo(x * (TICK_ORBIT + half), y * (TICK_ORBIT + half))
    context.stroke()
  }
}

// The hue is the plate's identity in the gym, so it reads at a glance mid-set:
// competition coding for the big three, neutral for the change plates.
const PLATE_LOOK: Record<number, { color: string; height: number }> = {
  45: { color: "#2F6FE4", height: 24 },
  35: { color: "#E8B92B", height: 21 },
  25: { color: "#28A76A", height: 18 },
  10: { color: "#E8E8E8", height: 14 },
  5: { color: "#9A9A9A", height: 11 },
  2.5: { color: "#6A6A6A", height: 9 },
}

/**
 * One dial of the cluster. Drawn at a fixed size around its own centre and
 * placed by `pose`, so changing layout is a move rather than a redraw.
 * Purely visual: the exercise page in front holds the real controls.
 */
export function Gauge({
  pose,
  value,
  fraction,
  countdown = false,
  unit,
  tone = "ink",
  goodFrom,
  selected,
  hideValue = false,
  plates,
  platesNote,
}: {
  pose: GaugePose
  /** What the numerals read. */
  value: string
  /** How far round the dial is lit, 0 to 1. */
  fraction: number
  /** Moves the dial steadily, one second at a time, instead of springing. */
  countdown?: boolean
  unit: string
  tone?: GaugeTone
  /** Where on the dial a gain starts, 0 to 1. Lit ticks past it turn green. */
  goodFrom?: number
  /** The dial the − and + buttons act on. The other one steps back. */
  selected: boolean
  /** While its input is being typed in, the input shows the number itself. */
  hideValue?: boolean
  plates?: PlateCount[]
  platesNote?: string
}) {
  const reduceMotion = useReducedMotion()
  const face = useRef<HTMLCanvasElement>(null)
  const sweep = useMotionValue(0)

  useLayoutEffect(() => {
    const draw = (progress: number) => {
      if (face.current) drawTicks(face.current, progress, tone, goodFrom)
    }
    draw(sweep.get())
    return sweep.on("change", draw)
  }, [goodFrom, sweep, tone])

  useEffect(() => {
    const target = Math.min(1, Math.max(0, fraction))
    if (reduceMotion) {
      sweep.jump(target)
      return
    }
    const controls = animate(sweep, target, countdown ? { duration: 1, ease: "linear" } : SPRINGS.glide)
    return () => controls.stop()
  }, [countdown, fraction, reduceMotion, sweep])

  // Small type is held near its full size as the dial shrinks.
  const labelScale = Math.min(2, Math.max(1, 0.95 / pose.s))
  const showPlates = Boolean(plates?.length) && pose.s > 0.45
  // On a small dial there is only room for the count.
  const drawPlates = pose.s >= 0.9
  const isGood = tone === "good"

  return (
    <motion.div
      initial={false}
      animate={{ x: pose.x, y: pose.y, scale: pose.s, opacity: selected ? 1 : 0.68 }}
      transition={SPRINGS.glide}
      style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, color: "#fff" }}
    >
      <Glow color="rgba(255,255,255,0.15)" edge="rgba(255,255,255,0.035)" shown={selected && !isGood} />
      <Glow color="rgba(52,211,153,0.34)" edge="rgba(52,211,153,0.09)" shown={isGood} />

      <canvas
        ref={face}
        style={{
          position: "absolute",
          left: -FACE_SIZE / 2,
          top: -FACE_SIZE / 2,
          width: FACE_SIZE,
          height: FACE_SIZE,
          maxWidth: "none",
        }}
      />

      <span
        style={{
          position: "absolute",
          left: 0,
          top: -38,
          opacity: hideValue ? 0 : 1,
        }}
      >
        <RollingNumber text={value} fontSize={GAUGE_NUMERAL_SIZE} grown={isGood} maxWidth={158} />
      </span>

      <motion.span
        initial={false}
        animate={{ scale: labelScale }}
        transition={SPRINGS.glide}
        style={{
          position: "absolute",
          left: -50,
          top: 38,
          width: 100,
          textAlign: "center",
          fontSize: 15,
          lineHeight: "18px",
          color: "var(--ink-70)",
          transformOrigin: "50% 0",
        }}
      >
        {unit}
      </motion.span>

      <AnimatePresence initial={false}>
        {showPlates && plates ? (
          <motion.span
            key="plates"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, scale: Math.min(1.6, Math.max(1, 1 / pose.s)) }}
            exit={{ opacity: 0 }}
            transition={SPRINGS.glide}
            data-testid="plates"
            style={{
              position: "absolute",
              left: -90,
              top: drawPlates ? 62 : 82,
              width: 180,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              transformOrigin: "50% 0",
            }}
          >
            <span style={{ display: drawPlates ? "flex" : "none", alignItems: "center", gap: 2, height: 24 }}>
              {plates.flatMap(({ plate, count }) =>
                Array.from({ length: count }, (_, index) => {
                  const look = PLATE_LOOK[plate] ?? PLATE_LOOK[2.5]
                  return (
                    <span
                      key={`${plate}-${index}`}
                      style={{ width: 5, height: look.height, borderRadius: 1.5, background: look.color }}
                    />
                  )
                }),
              )}
            </span>
            <span style={{ fontSize: 13, lineHeight: "16px", color: "var(--ink-70)", whiteSpace: "nowrap" }}>
              {platesText(plates)} {platesNote}
            </span>
          </motion.span>
        ) : null}
      </AnimatePresence>
    </motion.div>
  )
}

function Glow({ color, edge, shown }: { color: string; edge: string; shown: boolean }) {
  return (
    <motion.span
      initial={false}
      animate={{ opacity: shown ? 1 : 0 }}
      transition={SPRINGS.glide}
      style={{
        position: "absolute",
        left: -150,
        top: -150,
        width: 300,
        height: 300,
        borderRadius: "50%",
        background: `radial-gradient(closest-side, ${color}, ${edge} 60%, transparent)`,
      }}
    />
  )
}
