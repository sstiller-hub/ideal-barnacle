"use client"

import type React from "react"
import { useEffect, useLayoutEffect, useRef } from "react"
import { useReducedMotion } from "motion/react"
import { SPRINGS } from "@/lib/motion"
import { mixFaces, SHAPE_COUNT, STAGE, type Shape } from "@/lib/home-faces"
import { toPortraitPoint } from "@/lib/portrait-lock"

const KEYS = ["x", "y", "w", "h", "r", "radius", "opacity", "red", "green", "blue"] as const

// Each shape is a slightly different weight, spread around the house spring,
// so a change of face arrives as a flock rather than a slab.
const { stiffness, damping } = SPRINGS.glide
const DAMPING_RATIO = damping / (2 * Math.sqrt(stiffness))
const SHAPE_SPRINGS = Array.from({ length: SHAPE_COUNT }, (_, index) => {
  const own = stiffness * (0.75 + (((index * 37) % SHAPE_COUNT) / SHAPE_COUNT) * 0.7)
  return { stiffness: own, damping: 2 * Math.sqrt(own) * DAMPING_RATIO }
})

const TIMESTEP = 1 / 120
/** Sideways travel before a touch counts as a swipe rather than a tap. */
const SWIPE_SLOP = 8
/** Dragging this much of the width is a whole face. */
const SWIPE_TRAVEL = 0.78

/**
 * The 31 shapes, on one canvas. Give it a face and they spring there from
 * wherever they are, so taps can overlap; drag it and they follow the finger
 * towards the next face.
 */
export function FaceStage({
  shapes,
  previous,
  next,
  onSwipe,
  scale,
  children,
}: {
  shapes: Shape[]
  /** The faces either side, or null at the ends. */
  previous: Shape[] | null
  next: Shape[] | null
  onSwipe: (direction: 1 | -1) => void
  /** Stage units to CSS pixels. */
  scale: number
  children?: React.ReactNode
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduceMotion = useReducedMotion()
  const values = useRef<Shape[] | null>(null)
  const speeds = useRef<Shape[]>([])
  const target = useRef(shapes)
  const frame = useRef(0)
  const latest = useRef({ shapes, previous, next, onSwipe, scale, reduceMotion })
  latest.current = { shapes, previous, next, onSwipe, scale, reduceMotion }

  const draw = useRef(() => {})
  draw.current = () => {
    const node = canvas.current
    const context = node?.getContext("2d")
    if (!node || !context || !values.current) return
    const density = Math.min(3, window.devicePixelRatio || 1) * latest.current.scale
    const width = Math.round(STAGE.width * density)
    const height = Math.round(STAGE.height * density)
    if (node.width !== width || node.height !== height) {
      node.width = width
      node.height = height
    }
    context.setTransform(density, 0, 0, density, 0, 0)
    context.clearRect(0, 0, STAGE.width, STAGE.height)
    for (const shape of values.current) {
      if (shape.opacity <= 0.004) continue
      const w = Math.max(0.5, shape.w)
      const h = Math.max(0.5, shape.h)
      context.save()
      context.translate(shape.x, shape.y)
      if (Math.abs(shape.r) > 0.05) context.rotate((shape.r * Math.PI) / 180)
      context.globalAlpha = Math.min(1, shape.opacity)
      context.fillStyle = `rgb(${Math.round(shape.red)} ${Math.round(shape.green)} ${Math.round(shape.blue)})`
      context.beginPath()
      context.roundRect(-w / 2, -h / 2, w, h, Math.max(0, Math.min(shape.radius, w / 2, h / 2)))
      context.fill()
      context.restore()
    }
  }

  const go = useRef((_: Shape[]) => {})
  go.current = (to: Shape[]) => {
    target.current = to
    if (!values.current || latest.current.reduceMotion) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      const opening = !values.current && !latest.current.reduceMotion
      // Opening the app, the shapes swing out from the middle into place.
      values.current = to.map((shape) =>
        opening
          ? { ...shape, x: (shape.x + STAGE.width / 2) / 2, y: (shape.y + STAGE.height / 2) / 2, r: shape.r - 70, opacity: 0 }
          : { ...shape },
      )
      speeds.current = to.map(() => Object.fromEntries(KEYS.map((key) => [key, 0])) as Shape)
      draw.current()
      if (!opening) return
    }
    if (frame.current) return
    let before = performance.now()
    const tick = (now: number) => {
      // A dropped frame slows the motion down instead of letting it jump.
      const steps = Math.max(1, Math.round(Math.min(1 / 24, (now - before) / 1000) / TIMESTEP))
      before = now
      let moving = false
      values.current!.forEach((shape, index) => {
        const spring = SHAPE_SPRINGS[index]
        const speed = speeds.current[index]
        const goal = target.current[index]
        for (const key of KEYS) {
          // Opacity runs 0 to 1 where everything else runs in tens, so its
          // idea of "arrived" is finer.
          const rest = key === "opacity" ? 0.002 : 0.05
          if (Math.abs(goal[key] - shape[key]) < rest && Math.abs(speed[key]) < rest * 10) {
            shape[key] = goal[key]
            speed[key] = 0
            continue
          }
          moving = true
          for (let step = 0; step < steps; step += 1) {
            speed[key] += (spring.stiffness * (goal[key] - shape[key]) - spring.damping * speed[key]) * TIMESTEP
            shape[key] += speed[key] * TIMESTEP
          }
        }
      })
      draw.current()
      frame.current = moving ? requestAnimationFrame(tick) : 0
    }
    frame.current = requestAnimationFrame(tick)
  }

  useLayoutEffect(() => {
    go.current(shapes)
  }, [shapes, reduceMotion])

  useLayoutEffect(() => {
    draw.current()
  }, [scale])

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      // A remount has to be able to start again from here.
      frame.current = 0
    },
    [],
  )

  // ---- Swipe ----
  const swipe = useRef<{ id: number; x: number; y: number; at: number; lastX: number; speed: number; active: boolean } | null>(null)

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return
    const { x, y } = toPortraitPoint({ x: event.clientX, y: event.clientY })
    swipe.current = {
      id: event.pointerId,
      x,
      y,
      at: event.timeStamp,
      lastX: x,
      speed: 0,
      active: false,
    }
  }

  const progressOf = (dx: number) => -dx / (STAGE.width * scale * SWIPE_TRAVEL)

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = swipe.current
    if (!drag || drag.id !== event.pointerId) return
    const { x, y } = toPortraitPoint({ x: event.clientX, y: event.clientY })
    const dx = x - drag.x
    if (!drag.active) {
      if (Math.abs(dx) < SWIPE_SLOP || Math.abs(dx) < Math.abs(y - drag.y)) return
      drag.active = true
      // From here the gesture is ours: no tap on whatever is under the finger.
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const elapsed = event.timeStamp - drag.at
    if (elapsed > 0) drag.speed = 0.6 * drag.speed + 0.4 * ((x - drag.lastX) / elapsed)
    drag.at = event.timeStamp
    drag.lastX = x

    const progress = progressOf(dx)
    const neighbour = progress > 0 ? next : previous
    // At either end there is nowhere to go, so it gives a little and resists.
    if (neighbour) go.current(mixFaces(shapes, neighbour, Math.min(1, Math.abs(progress))))
    else go.current(mixFaces(shapes, (progress > 0 ? previous : next) ?? shapes, Math.min(0.06, Math.abs(progress) * 0.12)))
  }

  const release = (event: React.PointerEvent, cancelled: boolean) => {
    const drag = swipe.current
    if (!drag || drag.id !== event.pointerId) return
    swipe.current = null
    if (!drag.active) return
    const progress = progressOf(drag.lastX - drag.x)
    const flicked = Math.abs(drag.speed) > 0.45 && Math.sign(-drag.speed) === Math.sign(progress)
    const direction = progress > 0 ? 1 : -1
    if (!cancelled && (Math.abs(progress) > 0.35 || flicked) && (direction === 1 ? next : previous)) {
      onSwipe(direction)
      return
    }
    go.current(shapes)
  }

  return (
    <div
      data-testid="face-stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => release(event, false)}
      onPointerCancel={(event) => release(event, true)}
      style={{
        position: "relative",
        width: STAGE.width * scale,
        height: STAGE.height * scale,
        // Up and down still scrolls the page; sideways is a change of face.
        touchAction: "var(--touch-pan-y)",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      <canvas ref={canvas} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: STAGE.width,
          height: STAGE.height,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
        }}
      >
        {children}
      </div>
    </div>
  )
}
