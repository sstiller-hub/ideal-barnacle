"use client"

import { useEffect, useState } from "react"

/**
 * How much of the page's bottom the on-screen keyboard covers, in pixels.
 *
 * The layout viewport does not shrink for the keyboard in a standalone web
 * app, but the visual viewport does: its bottom edge is the keyboard.
 */
export function useKeyboardInset(active = true): number {
  const [inset, setInset] = useState(0)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport || !active) return
    const update = () => setInset(Math.max(0, window.innerHeight - (viewport.offsetTop + viewport.height)))
    update()
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
    }
  }, [active])

  return active ? inset : 0
}
