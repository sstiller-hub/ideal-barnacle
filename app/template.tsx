"use client"

import type React from "react"
import { useEffect } from "react"
import { motion } from "motion/react"

// The fade-in is a navigation transition, so the very first load skips
// it. That also keeps the server HTML at full opacity — the server can't know
// the user's motion preference, and starting at opacity 0 left every page
// faded until hydration caught up.
//
// Opacity only, on purpose: a transform here would make this wrapper the
// containing block for `position: fixed`, so the tab bar and rest dock would
// jump to the end of the page for the length of every transition.
let hasNavigated = false

export default function Template({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    hasNavigated = true
  }, [])

  return (
    <motion.div
      initial={hasNavigated ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={{
        duration: 0.2,
        ease: [0.4, 0, 0.2, 1],
      }}
      className="page-inset"
      style={{ height: "100%" }}
    >
      {children}
    </motion.div>
  )
}
