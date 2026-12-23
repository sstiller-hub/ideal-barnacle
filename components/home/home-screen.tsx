"use client"

import type React from "react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { motion } from "motion/react"
import { ChevronLeft, ChevronRight, Clock, Settings } from "lucide-react"
import { SPRINGS } from "@/lib/motion"
import {
  HOME_FACES,
  monthCellPosition,
  monthCellTextIsDark,
  STAGE,
  weekColumnX,
  WEEKDAY_LABEL_Y,
  type HomeFace,
  type MonthCell,
  type Shape,
} from "@/lib/home-faces"
import { RollingNumber } from "@/components/cluster/rolling-number"
import { FaceStage } from "./face-stage"

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"]
const DIAL_NUMERAL_SIZE = 76

export type HomeRow = {
  key: string
  label: string
  value?: string
  /** Green: only for something that beat last time. */
  good?: boolean
  onClick?: () => void
  /** Shows that the row leads somewhere. */
  chevron?: boolean
}

/** What one face says around its picture. */
export type HomeFaceView = {
  tab: string
  title: string
  titleGood?: boolean
  /** Makes the title a button, with a caret. */
  onTitleClick?: () => void
  titleMenuOpen?: boolean
  sub: React.ReactNode
  shapes: Shape[]
  rows: HomeRow[]
  /** Arrows beside the title: another month, another lift. */
  stepper?: { previousLabel: string; nextLabel: string; onPrevious?: () => void; onNext?: () => void }
}

export type MonthDay = MonthCell & { key: string; label: string; day: number; today: boolean; onSelect: () => void }

/**
 * Home. Four faces drawn with the same 31 shapes, with the words around them
 * swapping as they move. Everything here is presentation: `app/page.tsx` works
 * out what each face has to say.
 */
export function HomeScreen({
  face,
  onFaceChange,
  views,
  dateLabel,
  dateDetail,
  onDateTap,
  onToday,
  flags,
  onHistory,
  onSettings,
  dial,
  weekLabels,
  weekSummary,
  month,
  notices,
  titleMenu,
  banner,
  action,
}: {
  face: HomeFace
  onFaceChange: (face: HomeFace) => void
  views: Record<HomeFace, HomeFaceView>
  dateLabel: string
  dateDetail: string
  onDateTap: () => void
  /** Present when another day is being looked at. */
  onToday?: () => void
  flags: { count: number; urgent: boolean; label: string; onClick: () => void } | null
  onHistory: () => void
  onSettings: () => void
  /** The number in the middle of the day's dial. */
  dial: { value: string; label: string }
  /** The Monday each column starts on, oldest first. */
  weekLabels: string[]
  /** The columns as text, for screen readers. */
  weekSummary: string
  month: { days: MonthDay[]; blanks: number }
  /** Deload lines, between the title and the picture. */
  notices?: React.ReactNode
  titleMenu?: React.ReactNode
  /** A workout in progress that this face is not about. */
  banner?: React.ReactNode
  action: { label: string; quiet: boolean; onClick: () => void } | null
}) {
  const view = views[face]
  const index = HOME_FACES.indexOf(face)
  const previousFace = HOME_FACES[index - 1]
  const nextFace = HOME_FACES[index + 1]

  const stageBox = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState<number | null>(null)
  useLayoutEffect(() => {
    const box = stageBox.current
    if (!box) return
    const measure = () => {
      const fit = Math.min(box.clientWidth / STAGE.width, box.clientHeight / STAGE.height, 1.5)
      if (fit > 0) setScale(fit)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  // On a short screen the picture shrinks; its labels shouldn't shrink with it.
  const labelSize = (size: number) => size * Math.min(1.4, Math.max(1, 1 / (scale ?? 1)))

  return (
    <main className="home-screen cluster-shell">
      <header className="home-header">
        <button type="button" onClick={onDateTap} className="home-date" tabIndex={-1}>
          <span data-testid="selected-day-label" style={{ display: "block", fontSize: 17, lineHeight: "22px", fontWeight: 500 }}>
            {dateLabel}
          </span>
          <span style={{ display: "block", fontSize: 13, lineHeight: "18px", color: "var(--ink-50)" }}>{dateDetail}</span>
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {flags ? (
            <button type="button" onClick={flags.onClick} aria-label={flags.label} className="cluster-pill" style={{ gap: 7, padding: "0 14px" }}>
              <span
                aria-hidden="true"
                style={{ width: 8, height: 8, borderRadius: 4, background: flags.urgent ? "var(--flag)" : "var(--warn)" }}
              />
              {flags.count}
            </button>
          ) : null}
          {onToday ? (
            <button type="button" onClick={onToday} className="cluster-pill" aria-label="Back to today" style={{ padding: "0 14px" }}>
              Today
            </button>
          ) : null}
          <button type="button" onClick={onHistory} aria-label="History" className="cluster-round" style={{ width: 44, height: 44 }}>
            <Clock size={20} strokeWidth={1.8} />
          </button>
          <button type="button" onClick={onSettings} aria-label="Settings" className="cluster-round" style={{ width: 44, height: 44 }}>
            <Settings size={20} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      <div className="home-title">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h1
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: view.title.length > 13 ? 34 : 40,
              lineHeight: "48px",
              fontWeight: 500,
              letterSpacing: "-0.02em",
              color: view.titleGood ? "var(--good)" : "#fff",
            }}
          >
            {view.onTitleClick ? (
              <button
                type="button"
                onClick={view.onTitleClick}
                aria-expanded={view.titleMenuOpen}
                aria-haspopup={view.titleMenuOpen === undefined ? undefined : "menu"}
                className="home-title-button"
              >
                <Rising text={view.title} />
                {view.titleMenuOpen === undefined ? null : (
                  <motion.svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="var(--ink-50)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    initial={false}
                    animate={{ rotate: view.titleMenuOpen ? 180 : 0 }}
                    transition={SPRINGS.snap}
                    style={{ flexShrink: 0, marginTop: 8 }}
                  >
                    <path d="m4 6.500 5 5 5-5" />
                  </motion.svg>
                )}
              </button>
            ) : (
              <Rising text={view.title} />
            )}
          </h1>
          {view.stepper ? (
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                className="cluster-round"
                style={{ width: 44, height: 44 }}
                aria-label={view.stepper.previousLabel}
                disabled={!view.stepper.onPrevious}
                onClick={view.stepper.onPrevious}
              >
                <ChevronLeft size={20} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="cluster-round"
                style={{ width: 44, height: 44 }}
                aria-label={view.stepper.nextLabel}
                disabled={!view.stepper.onNext}
                onClick={view.stepper.onNext}
              >
                <ChevronRight size={20} strokeWidth={2} />
              </button>
            </div>
          ) : null}
        </div>
        <p data-testid="face-sub" className="home-line" style={{ fontSize: 16, lineHeight: "22px", color: "var(--ink-70)" }}>
          {view.sub}
        </p>
        {titleMenu}
        {notices}
      </div>

      <div ref={stageBox} className="home-stage">
        {scale !== null ? (
          <FaceStage
            shapes={view.shapes}
            previous={previousFace ? views[previousFace].shapes : null}
            next={nextFace ? views[nextFace].shapes : null}
            onSwipe={(direction) => onFaceChange(HOME_FACES[index + direction])}
            scale={scale}
          >
            <Layer shown={face === "day"}>
              <span style={{ position: "absolute", left: STAGE.width / 2, top: 112 }}>
                <RollingNumber text={dial.value} fontSize={DIAL_NUMERAL_SIZE} maxWidth={170} />
              </span>
              <span style={{ position: "absolute", left: 95, width: 200, top: 202, textAlign: "center", fontSize: labelSize(16), color: "var(--ink-70)" }}>
                <span className="sr-only">{dial.value} </span>
                {dial.label}
              </span>
            </Layer>

            <Layer shown={face === "week"}>
              <span className="sr-only">{weekSummary}</span>
              {weekLabels.map((label, column) => (
                <span
                  key={label}
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: weekColumnX(column) - 28,
                    width: 56,
                    top: 308,
                    whiteSpace: "nowrap",
                    textAlign: "center",
                    fontSize: labelSize(13),
                    color: column === weekLabels.length - 1 ? "#fff" : "var(--ink-50)",
                  }}
                >
                  {/* Shrunk columns have no room for every date, but this week always has one. */}
                  {(scale ?? 1) < 0.8 && (weekLabels.length - 1 - column) % 2 === 1 ? null : label}
                </span>
              ))}
            </Layer>

            <Layer shown={face === "month"}>
              {WEEKDAYS.map((label, column) => (
                <span
                  key={`${label}-${column}`}
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: STAGE.width / 2 + (column - 3) * 49 - 20,
                    width: 40,
                    top: WEEKDAY_LABEL_Y - 9,
                    textAlign: "center",
                    fontSize: labelSize(13),
                    lineHeight: "18px",
                    color: "var(--ink-50)",
                  }}
                >
                  {label}
                </span>
              ))}
              {month.days.map((cell) => {
                const { x, y, size } = monthCellPosition(cell.day, month.blanks, month.days.length)
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={cell.onSelect}
                    aria-label={cell.label}
                    aria-current={cell.selected ? "date" : undefined}
                    data-testid={`calendar-day-${cell.key}`}
                    data-heat={cell.level}
                    data-status={cell.status}
                    style={{
                      position: "absolute",
                      left: x - size / 2,
                      top: y - size / 2,
                      width: size,
                      height: size,
                      padding: 0,
                      border: "none",
                      borderRadius: 15,
                      background: "transparent",
                      boxShadow: cell.today && !cell.selected ? "inset 0 0 0 2px #fff" : "none",
                      fontSize: 15,
                      fontWeight: 500,
                      color: monthCellTextIsDark(cell) ? "#000" : cell.status === "fut" || cell.status === "empty" ? "var(--ink-50)" : "#fff",
                      cursor: "pointer",
                    }}
                  >
                    {cell.day}
                  </button>
                )
              })}
            </Layer>
          </FaceStage>
        ) : null}
      </div>

      <ul className="home-rows" data-testid="face-rows">
        {view.rows.map((row, position) => {
          const content = (
            <>
              <Rising text={row.label} delay={0.05 + position * 0.04} className="home-line" style={{ minWidth: 0 }} />
              <span style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                {row.value ? (
                  <Rising
                    text={row.value}
                    delay={0.07 + position * 0.04}
                    style={{ color: row.good ? "var(--good)" : "var(--ink-70)", whiteSpace: "nowrap" }}
                  />
                ) : null}
                {row.chevron ? <ChevronRight size={18} strokeWidth={2} color="var(--ink-50)" aria-hidden="true" /> : null}
              </span>
            </>
          )
          return (
            // Keyed by place, so a row's words change without the row leaving.
            <li key={position} data-row={row.key}>
              {row.onClick ? (
                <button type="button" onClick={row.onClick} className="home-row">
                  {content}
                </button>
              ) : (
                <div className="home-row">{content}</div>
              )}
            </li>
          )
        })}
      </ul>

      <div className="home-actions">
        {banner}
        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            data-testid="home-day-action"
            style={{
              width: "100%",
              height: "var(--cluster-control)",
              borderRadius: 999,
              border: "none",
              padding: "0 24px",
              background: action.quiet ? "var(--tray)" : "#fff",
              color: action.quiet ? "#fff" : "#000",
              fontSize: 19,
              fontWeight: 600,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              transition: "background 300ms, color 300ms",
              cursor: "pointer",
              touchAction: "manipulation",
            }}
          >
            {action.label}
          </button>
        ) : null}
        <div role="group" aria-label="View" className="home-switcher">
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: `${index * 100}%` }}
            transition={SPRINGS.snap}
            className="home-switcher__pill"
            style={{ width: `calc((100% - 10px) / ${HOME_FACES.length})` }}
          />
          {HOME_FACES.map((option) => (
            <button key={option} type="button" aria-pressed={option === face} onClick={() => onFaceChange(option)}>
              {views[option].tab}
            </button>
          ))}
        </div>
      </div>
    </main>
  )
}

/** Text that rises into place when it changes. The old words simply go. */
function Rising({
  text,
  delay = 0,
  className,
  style,
}: {
  text: string
  delay?: number
  className?: string
  style?: React.CSSProperties
}) {
  // What the page opens with is simply there; only a change moves.
  const opened = useRef(false)
  useEffect(() => {
    opened.current = true
  }, [])
  return (
    <motion.span
      key={text}
      initial={opened.current ? { opacity: 0, y: 9 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRINGS.glide, delay }}
      className={className}
      style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...style }}
    >
      {text}
    </motion.span>
  )
}

/** A face's own words over the shapes, there only while the shapes are. */
function Layer({ shown, children }: { shown: boolean; children: React.ReactNode }) {
  // Off-face layers leave the accessibility tree and can't be tapped.
  const hidden = useMemo(() => ({ visibility: "hidden" as const }), [])
  return (
    <motion.div
      initial={false}
      animate={shown ? { opacity: 1, scale: 1, visibility: "visible" } : { opacity: 0, scale: 0.94, transitionEnd: hidden }}
      // Leaves fast so nothing sits on top of shapes that have moved on, and
      // arrives once they are nearly in place.
      transition={shown ? { ...SPRINGS.glide, delay: 0.2, visibility: { duration: 0 } } : { duration: 0.1 }}
      style={{ position: "absolute", inset: 0, pointerEvents: shown ? "auto" : "none" }}
    >
      {children}
    </motion.div>
  )
}
