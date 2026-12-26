import type { Transition } from "motion/react"

// The app's three springs. Everything that moves uses one of these, so motion
// feels like one material. They are springs rather than timed curves because a
// spring can be interrupted: tap twice quickly and the element changes course
// from where it is instead of restarting.
//
// Reduced motion is handled once, by MotionProvider: with the system setting
// on, position and scale jump to their end state and only opacity still fades.

/** Small things directly under a finger: selection pills, switch thumbs. */
const snap = { type: "spring", stiffness: 260, damping: 25 } satisfies Transition

/** Floating elements arriving or changing place: docks, gauges, readouts. */
const glide = { type: "spring", stiffness: 150, damping: 20 } satisfies Transition

/** Full-width sheets. Barely overshoots, so the bottom edge never lifts. */
const sheet = { type: "spring", stiffness: 320, damping: 34 } satisfies Transition

export const SPRINGS = { snap, glide, sheet }
