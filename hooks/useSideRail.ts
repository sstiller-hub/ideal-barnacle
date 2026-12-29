import { useEffect, useLayoutEffect, useState } from "react"
import { LANDSCAPE_MOBILE_QUERY } from "@/components/portrait-lock"
import { fitsSideRail } from "@/lib/cluster-layout"

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect

/**
 * Whether the controls can stand in the strip that keeps the status icons, on
 * its right. CSS can't branch on a safe area, so put `probeRef` on an empty
 * `.side-rail-probe` directly inside the screen: it takes the size of the
 * insets, and is watched because iOS can report them late.
 *
 * Null until measured.
 */
export function useSideRail(): [probeRef: (node: HTMLElement | null) => void, rail: boolean | null] {
  const [probe, setProbe] = useState<HTMLElement | null>(null)
  const [rail, setRail] = useState<boolean | null>(null)

  useIsomorphicLayoutEffect(() => {
    const screen = probe?.parentElement
    if (!probe || !screen) return
    // Held sideways, the app is turned to stay upright but the insets are not.
    const sideways = window.matchMedia(LANDSCAPE_MOBILE_QUERY)
    const measure = () =>
      setRail(
        !sideways.matches &&
          fitsSideRail({ strip: probe.offsetWidth, bottom: probe.offsetHeight, height: screen.offsetHeight }),
      )
    measure()
    sideways.addEventListener("change", measure)
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    observer?.observe(probe)
    observer?.observe(screen)
    return () => {
      sideways.removeEventListener("change", measure)
      observer?.disconnect()
    }
  }, [probe])

  return [setProbe, rail]
}
