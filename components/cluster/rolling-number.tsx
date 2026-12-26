"use client"

import { useEffect, useRef } from "react"
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react"
import { SPRINGS } from "@/lib/motion"

// An odometer: each digit is a wheel that rolls the short way round to its new
// value, and can be redirected mid-roll. Decorative (aria-hidden); whatever
// owns the number exposes it as an input or as text.

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const STRETCH = 108
const STRETCH_GROWN = 118

// Google Sans Flex digit advances in em, measured at weight 500, width 108.
const TABULAR_ADVANCE = 0.713
const DIGIT_ADVANCE = [0.722, 0.419, 0.59, 0.603, 0.665, 0.629, 0.628, 0.553, 0.622, 0.628]
const MARK_ADVANCE = 0.27
const GROWN_BY = 1.115

function Wheel({ digit, height }: { digit: number; height: number }) {
  const cells = useRef<Array<HTMLSpanElement | null>>([])
  // Unbounded position: 9 → 0 keeps rolling up to 10 rather than back past 5.
  const position = useMotionValue(digit)
  const target = useRef(digit)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const paint = (value: number) => {
      cells.current.forEach((cell, index) => {
        if (!cell) return
        const offset = ((((index - value) % 10) + 15) % 10) - 5
        const shown = Math.abs(offset) < 1
        // At most two digits are ever in view; leave the other eight alone.
        if (shown) cell.style.transform = `translate(-50%, ${offset * height}px)`
        const visibility = shown ? "visible" : "hidden"
        if (cell.style.visibility !== visibility) cell.style.visibility = visibility
      })
    }
    paint(position.get())
    return position.on("change", paint)
  }, [height, position])

  useEffect(() => {
    const step = ((((digit - target.current) % 10) + 15) % 10) - 5
    target.current += step
    if (reduceMotion) {
      position.jump(target.current)
      return
    }
    const controls = animate(position, target.current, SPRINGS.glide)
    return () => controls.stop()
  }, [digit, position, reduceMotion])

  return (
    <>
      {DIGITS.map((value) => (
        <span
          key={value}
          ref={(node) => {
            cells.current[value] = node
          }}
          style={{
            position: "absolute",
            left: "50%",
            top: 0,
            transform: "translateX(-50%)",
            visibility: value === digit ? "visible" : "hidden",
          }}
        >
          {value}
        </span>
      ))}
    </>
  )
}

type Slot = { key: string; char: string }

// Slots are keyed by place value, so the ones digit stays the ones digit when
// a number gains a digit or turns into a time.
function toSlots(text: string): Slot[] {
  const [whole, fraction] = text.split(".")
  const slots: Slot[] = []
  let place = whole.replace(/\D/g, "").length
  for (const char of whole) {
    if (/\d/.test(char)) {
      place -= 1
      slots.push({ key: `place-${place}`, char })
    } else {
      slots.push({ key: `mark-${char}`, char })
    }
  }
  if (fraction !== undefined) {
    slots.push({ key: "mark-.", char: "." })
    Array.from(fraction).forEach((char, index) => slots.push({ key: `fraction-${index}`, char }))
  }
  return slots
}

export function RollingNumber({
  text,
  fontSize,
  grown = false,
  maxWidth,
}: {
  /** Digits with an optional "." or ":", e.g. "187.5" or "1:30". Anything else shows as is. */
  text: string
  fontSize: number
  /** Widens the numerals, for a set that beats last time. */
  grown?: boolean
  /** Long values shrink to stay inside this. */
  maxWidth?: number
}) {
  const reduceMotion = useReducedMotion()
  const stretch = grown ? STRETCH_GROWN : STRETCH
  const height = Math.round(fontSize * 1.22)
  const isTime = text.includes(":")
  const slots = toSlots(text)

  const widthOf = (char: string) => {
    const em = /[.:]/.test(char)
      ? MARK_ADVANCE
      : !/\d/.test(char)
        ? 0.6
        : // A running clock needs every digit to hold its column. Anything else
          // is set to its own width, so "195" has no holes in it.
          isTime
          ? TABULAR_ADVANCE
          : DIGIT_ADVANCE[Number(char)]
    return fontSize * em * (grown ? GROWN_BY : 1)
  }
  const widths = slots.map((slot) => widthOf(slot.char))
  const total = widths.reduce((sum, width) => sum + width, 0)
  const fit = maxWidth && total > maxWidth ? maxWidth / total : 1
  const transition = reduceMotion ? { duration: 0 } : SPRINGS.glide

  // Slots are placed by transform, centred on x = 0, so nothing here reflows.
  let edge = -total / 2
  const centres = widths.map((width) => {
    const centre = edge + width / 2
    edge += width
    return centre
  })

  return (
    <motion.span
      aria-hidden="true"
      initial={false}
      animate={{ scale: fit }}
      transition={transition}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 0,
        height,
        lineHeight: `${height}px`,
        fontSize,
        fontWeight: 500,
        fontStretch: `${stretch}%`,
        fontVariantNumeric: isTime ? "tabular-nums" : "proportional-nums",
        whiteSpace: "nowrap",
      }}
    >
      <AnimatePresence initial={false}>
        {slots.map(({ key, char }, index) => (
          <motion.span
            key={key}
            initial={{ x: centres[index], opacity: 0 }}
            animate={{ x: centres[index], opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transition}
            style={{
              position: "absolute",
              left: -fontSize / 2,
              top: 0,
              width: fontSize,
              height,
              // Digits roll in and out through soft edges.
              overflow: "hidden",
              maskImage: "linear-gradient(transparent, #000 16%, #000 84%, transparent)",
              WebkitMaskImage: "linear-gradient(transparent, #000 16%, #000 84%, transparent)",
            }}
          >
            {/\d/.test(char) ? (
              <Wheel digit={Number(char)} height={height} />
            ) : (
              <span
                style={{
                  position: "absolute",
                  inset: 0,
                  textAlign: "center",
                  // The colon is drawn for lowercase; lift it to the figures' middle.
                  top: char === ":" ? "-6%" : 0,
                }}
              >
                {char}
              </span>
            )}
          </motion.span>
        ))}
      </AnimatePresence>
    </motion.span>
  )
}
