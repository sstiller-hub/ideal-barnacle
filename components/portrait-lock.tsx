"use client"

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { usePathname } from "next/navigation"
import { getPageScrollTop, scrollPageTo, setPortraitLockState } from "@/lib/portrait-lock"

// When to rotate the portrait layout: a touch phone held sideways. The
// aspect-ratio floor keeps near-square screens out — the unfolded inner
// display of a foldable (iPhone Duo) is only slightly wider than tall when
// held sideways, so rotating it would turn the whole app on its side for no
// gain. A regular phone held sideways is ~2:1, so 4:3 leaves plenty of margin.
export const LANDSCAPE_MOBILE_QUERY =
  "(orientation: landscape) and (max-width: 1024px) and (pointer: coarse) and (min-aspect-ratio: 4/3)"

// Which way the device was turned. screen.orientation.angle reports how far the
// content has been rotated away from the device's natural orientation, so we
// counter-rotate by the same amount to land back on portrait. Hardcoding -90
// leaves one of the two landscape directions upside down.
function readCounterRotation(): 90 | -90 {
  if (typeof window === "undefined") return -90
  const angle =
    window.screen?.orientation?.angle ??
    (typeof window.orientation === "number" ? window.orientation : 90)
  return angle === 270 || angle === -90 ? 90 : -90
}

const PortalContainerContext = createContext<HTMLElement | null>(null)

/**
 * Where overlays must be portaled. Content portaled to <body> escapes the
 * rotated box and shows up in landscape on top of the portrait app.
 * Null until mounted.
 */
export function usePortraitPortalContainer() {
  return useContext(PortalContainerContext)
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

export default function PortraitLock({ children }: { children: ReactNode }) {
  const [isLandscapeMobile, setIsLandscapeMobile] = useState(false)
  const [rotation, setRotation] = useState<90 | -90>(-90)
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const wasLandscapeRef = useRef(false)
  const scrollTopRef = useRef(0)
  const pathname = usePathname()

  useIsomorphicLayoutEffect(() => {
    const mediaQuery = window.matchMedia(LANDSCAPE_MOBILE_QUERY)
    const update = () => {
      setIsLandscapeMobile(mediaQuery.matches)
      setRotation(readCounterRotation())
    }

    // The page's scroll position moves between the document and the rotated
    // scroller on a flip and has to be carried across. Tracked as it happens,
    // not read at the flip: by then the browser has already relaid the page out
    // at the new width and shifted it.
    const trackScroll = () => {
      if (mediaQuery.matches === wasLandscapeRef.current) scrollTopRef.current = getPageScrollTop()
    }

    update()
    // The page may already have been scrolled before hydration.
    scrollTopRef.current = getPageScrollTop()
    window.addEventListener("scroll", trackScroll, { passive: true, capture: true })
    mediaQuery.addEventListener("change", update)
    window.addEventListener("orientationchange", update)
    window.addEventListener("resize", update)

    return () => {
      window.removeEventListener("scroll", trackScroll, { capture: true })
      mediaQuery.removeEventListener("change", update)
      window.removeEventListener("orientationchange", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  useIsomorphicLayoutEffect(() => {
    setPortraitLockState(isLandscapeMobile ? rotation : 0, scrollerRef.current)
    if (wasLandscapeRef.current === isLandscapeMobile) return
    wasLandscapeRef.current = isLandscapeMobile
    scrollPageTo(scrollTopRef.current)
  }, [isLandscapeMobile, rotation])

  // Next resets the document's scroll on navigation, but not the rotated box's.
  useEffect(() => {
    if (wasLandscapeRef.current) scrollPageTo(0)
  }, [pathname])

  // Rotate the portrait-designed content to fill the landscape viewport, so the
  // app looks identical to portrait no matter how the phone is held. In
  // landscape: vw > vh. We size the inner box as (100dvh x 100vw) — portrait
  // dimensions — then center and rotate so it visually fills the landscape screen.
  //
  // --app-vh is the height of that rotated box (100vw here, 100dvh normally),
  // set in globals.css along with --app-vw and the rotated safe-area insets.
  // Anything sizing itself to the full screen must use it rather than raw
  // dvh/vh units, which still resolve against the short landscape viewport and
  // would leave the bottom half of the box empty.
  //
  // The scroller is a separate element inside the rotated box because the
  // transform makes that box the containing block for position: fixed. Were the
  // box itself to scroll, the tab bar and sheets would scroll away with it.
  //
  // Both branches render the same three wrapper elements. Returning bare children
  // in portrait and a wrapped tree in landscape changes the element type at this
  // position, so React tore down and rebuilt every page below on each rotation —
  // during a workout that re-ran session init, re-synced every exercise draft,
  // dropped keyboard focus mid-set, closed open sheets and replayed the page
  // transition. `display: contents` keeps the portrait wrappers out of layout
  // entirely, so they render identically to passing children straight through
  // while giving React a stable tree to reconcile against.
  const outerStyle: CSSProperties = isLandscapeMobile
    ? { position: "fixed", inset: 0, width: "100vw", height: "100dvh", overflow: "hidden" }
    : { display: "contents" }

  const innerStyle: CSSProperties = isLandscapeMobile
    ? {
        position: "absolute",
        top: "50%",
        left: "50%",
        width: "100dvh",
        height: "100vw",
        transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
        transformOrigin: "center center",
        overflow: "hidden",
      }
    : { display: "contents" }

  const scrollerStyle: CSSProperties = isLandscapeMobile
    ? { position: "absolute", inset: 0, overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain" }
    : { display: "contents" }

  return (
    <PortalContainerContext.Provider value={portalContainer}>
      <div style={outerStyle}>
        <div
          ref={setPortalContainer}
          className={
            isLandscapeMobile
              ? `portrait-lock-rotated ${rotation === 90 ? "portrait-lock-cw" : "portrait-lock-ccw"}`
              : undefined
          }
          style={innerStyle}
        >
          <div ref={scrollerRef} style={scrollerStyle}>
            {children}
          </div>
        </div>
      </div>
    </PortalContainerContext.Provider>
  )
}
