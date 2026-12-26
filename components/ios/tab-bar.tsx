"use client"

import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { HistoryIcon, HomeIcon, SettingsIcon } from "@/components/icons"
import { motion } from "motion/react"
import { SPRINGS } from "@/lib/motion"
import { getPageScrollTop } from "@/lib/portrait-lock"

type TabId = "home" | "history" | "settings"

const TABS: { id: TabId; href: string; label: string; Icon: typeof HomeIcon }[] = [
  { id: "home", href: "/", label: "Home", Icon: HomeIcon },
  { id: "history", href: "/history", label: "History", Icon: HistoryIcon },
  { id: "settings", href: "/settings", label: "Settings", Icon: SettingsIcon },
]

// Each root mounts its own tab bar, so the previous selection has to outlive
// the component for the pill to slide on from where it was. Null until the
// first bar has mounted: a cold start shows the pill in place, not arriving.
let lastSelectedIndex: number | null = null

/**
 * Floating glass tab bar for the three roots (Home, History, Settings).
 *
 * Replaces the gear-in-header navigation. It shrinks to a compact pill on
 * scroll-down and re-expands on scroll-up, the way the iOS 26 tab bar does.
 * Scroll containers on tab roots reserve `--ios-tabbar-clearance` so nothing
 * ends up trapped underneath it.
 */
export function IosTabBar({ active }: { active?: TabId }) {
  const router = useRouter()
  const pathname = usePathname()
  const [compact, setCompact] = useState(false)
  const lastScrollY = useRef(0)

  const current: TabId =
    active ??
    (pathname?.startsWith("/history")
      ? "history"
      : pathname?.startsWith("/settings")
        ? "settings"
        : "home")

  const selectedIndex = TABS.findIndex((tab) => tab.id === current)
  const [startIndex] = useState(() => lastSelectedIndex ?? selectedIndex)

  useEffect(() => {
    lastSelectedIndex = selectedIndex
  }, [selectedIndex])

  useEffect(() => {
    const onScroll = () => {
      const y = getPageScrollTop()
      // Hysteresis of 6px keeps a rubber-banding scroll from flickering the bar.
      if (Math.abs(y - lastScrollY.current) < 6) return
      setCompact(y > lastScrollY.current && y > 24)
      lastScrollY.current = y
    }
    // Capture: sideways, PortraitLock's box scrolls instead of the document,
    // and element scroll events do not bubble.
    window.addEventListener("scroll", onScroll, { passive: true, capture: true })
    return () => window.removeEventListener("scroll", onScroll, { capture: true })
  }, [])

  return (
    <nav
      className="ios-glass fixed z-[90] flex"
      aria-label="Primary"
      style={{
        left: "calc(50% + var(--safe-shift))",
        bottom: "calc(36px + var(--safe-bottom))",
        transform: "translateX(-50%)",
        padding: "5px",
        borderRadius: "999px",
        transition: "padding var(--duration-base) var(--ease-theatre)",
      }}
    >
      {/* Tabs are equal widths, so one step is exactly the pill's own width. */}
      <motion.span
        aria-hidden="true"
        initial={{ x: `${startIndex * 100}%` }}
        animate={{ x: `${selectedIndex * 100}%` }}
        transition={SPRINGS.snap}
        style={{
          position: "absolute",
          top: "5px",
          bottom: "5px",
          left: "5px",
          width: `calc((100% - 10px) / ${TABS.length})`,
          borderRadius: "999px",
          background: "var(--ink-15)",
        }}
      />
      {TABS.map(({ id, href, label, Icon }) => {
        const selected = id === current
        return (
          <button
            key={id}
            type="button"
            onClick={() => router.push(href)}
            aria-label={label}
            aria-current={selected ? "page" : undefined}
            className="relative flex items-center justify-center"
            style={{
              width: compact ? "52px" : "64px",
              height: compact ? "46px" : "54px",
              borderRadius: "999px",
              border: "none",
              background: "transparent",
              color: selected ? "#fff" : "var(--ink-50)",
              cursor: "pointer",
              transition:
                "width var(--duration-base) var(--ease-theatre), height var(--duration-base) var(--ease-theatre), color var(--duration-fast)",
            }}
          >
            <Icon size={compact ? 22 : 26} strokeWidth={1.8} />
          </button>
        )
      })}
    </nav>
  )
}

export default IosTabBar
