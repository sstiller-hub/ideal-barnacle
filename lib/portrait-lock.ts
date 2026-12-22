// Shared state for the software portrait lock (components/portrait-lock.tsx).
//
// While the phone is held sideways the whole app is drawn inside a box rotated
// by ±90°. CSS follows along on its own, but anything that reads raw screen
// coordinates or the document's scroll position does not. Those callers go
// through the helpers here, which are no-ops while the phone is upright.

type CounterRotation = 0 | 90 | -90

let counterRotation: CounterRotation = 0
let scroller: HTMLElement | null = null

export function setPortraitLockState(rotation: CounterRotation, pageScroller: HTMLElement | null) {
  counterRotation = rotation
  scroller = pageScroller
}

/**
 * Maps a screen-space point (or delta) onto the app's own axes, so "x" is
 * always across the portrait layout and "y" always down it. The origin is not
 * adjusted: compare points with each other, not with element positions.
 */
export function toPortraitPoint<T extends { x: number; y: number }>(point: T): { x: number; y: number } {
  if (counterRotation === -90) return { x: -point.y, y: point.x }
  if (counterRotation === 90) return { x: point.y, y: -point.x }
  return point
}

/** Scroll offset of the page: the document upright, the rotated box sideways. */
export function getPageScrollTop() {
  return counterRotation === 0 || !scroller ? window.scrollY : scroller.scrollTop
}

export function scrollPageTo(top: number) {
  if (counterRotation === 0 || !scroller) window.scrollTo({ top, behavior: "instant" })
  else scroller.scrollTop = top
}
