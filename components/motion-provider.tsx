"use client"

import type { ReactNode } from "react"
import { MotionConfig } from "motion/react"

/** Makes every `motion` element honour the system's Reduce Motion setting. */
export default function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}
