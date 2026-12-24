"use client"

import { memo, useMemo } from "react"
import { AnimatePresence, motion } from "motion/react"
import { CheckIcon, FeltGoodIcon, FeltRoughIcon } from "@/components/icons"
import { SPRINGS } from "@/lib/motion"
import type { Box, ClusterLayout, ClusterPose, GaugePose } from "@/lib/cluster-layout"
import { TITLE_HEIGHT } from "@/lib/cluster-layout"
import { compareSet, targetForSet, type LastSet } from "@/lib/set-comparison"
import { dropWeightPlan, lighterSetTarget } from "@/lib/volume-target"
import { isMissingReps, isMissingWeight, isSetIncomplete, REP_MAX } from "@/lib/set-validation"
import { GYM_LABELS, otherGymReference, stripGymSuffix } from "@/lib/gym"
import { formatWorkoutDate } from "@/lib/workout-date"
import { haptic } from "@/lib/session-feedback"
import { plural } from "@/lib/utils"
import { GAUGE_NUMERAL_SIZE } from "./gauge"
import { SetField, type SetFieldHandlers, type SetFieldName } from "./set-field"

// Past ~20 reps a lighter set stops being the same lift, so the "go lighter"
// helper never asks for more than this.
const LIGHTER_SET_REP_CAP = 20

export type ExerciseRating = "thumbs_up" | "thumbs_down" | null

/** The finished exercise waiting to be rated, which may be the one just left. */
export type RatingTarget = { exerciseIndex: number; label: string; rating: ExerciseRating }

type ClusterExercisePageProps = {
  exercise: any
  label: string
  exerciseIndex: number
  currentExerciseIndex: number
  isDeload: boolean
  layout: ClusterLayout
  pose: ClusterPose
  isResting: boolean
  selectedField: SetFieldName
  onSelectField: (field: SetFieldName) => void
  focusedInput: string | null
  validationTrigger: number
  repCapErrors: Record<string, boolean>
  /** The same sets last time, by set index. */
  lastSets: Array<LastSet | null>
  maxSetVolume: number
  weightStep: number
  /** Still finding the right weight here, so nothing suggests a lighter one. */
  isCalibrating: boolean
  ratingTarget: RatingTarget | null
  nextExercise: { index: number; label: string } | null
  handlers: SetFieldHandlers
  onSelectExercise: (exerciseIndex: number) => void
  rateExercise: (exerciseIndex: number, rating: ExerciseRating) => void
  endExerciseHere: (exerciseIndex: number) => void
  restoreTrimmedSets: (exerciseIndex: number) => void
  addSet: (exerciseIndex: number) => void
  onOpenExercise: (name: string) => void
}

/**
 * One exercise in the pager. It draws no gauges: those are fixed behind the
 * pager and roll to the new values as pages slide past. This carries the name,
 * the inputs that sit over the dials, the comparison, and the set list.
 *
 * Memoised and fed stable props, so the rest timer's tick re-renders none of
 * the pages. All changes go back through the handlers.
 */
export const ClusterExercisePage = memo(function ClusterExercisePage({
  exercise,
  label,
  exerciseIndex,
  currentExerciseIndex,
  isDeload,
  layout,
  pose,
  isResting,
  selectedField,
  onSelectField,
  focusedInput,
  validationTrigger,
  repCapErrors,
  lastSets,
  maxSetVolume,
  weightStep,
  isCalibrating,
  ratingTarget,
  nextExercise,
  handlers,
  onSelectExercise,
  rateExercise,
  endExerciseHere,
  restoreTrimmedSets,
  addSet,
  onOpenExercise,
}: ClusterExercisePageProps) {
  // Read once per name: history does not change mid-session in a way that
  // matters here (this session's own sets are not in history yet).
  const otherGymRef = useMemo(() => otherGymReference(exercise.name), [exercise.name])

  const sets: any[] = exercise.sets
  const isCurrentExercise = exerciseIndex === currentExerciseIndex
  const canEdit = exerciseIndex <= currentExerciseIndex
  const firstOpenIndex = sets.findIndex((set) => !set.completed)
  const isComplete = sets.length > 0 && firstOpenIndex === -1
  const activeIndex = firstOpenIndex === -1 ? sets.length - 1 : firstOpenIndex
  const activeSet = sets[activeIndex] ?? null
  const trimmedCount = Array.isArray(exercise.trimmedSets) ? exercise.trimmedSets.length : 0
  const completedCount = sets.filter((set) => set.completed).length

  const keyOf = (set: any, setIndex: number): string => set.id ?? `${exercise.id}-${setIndex}`
  const hasRepCapError = (set: any, setIndex: number) =>
    Boolean(repCapErrors[keyOf(set, setIndex)] || set.validationFlags?.includes("reps_hard_invalid"))

  const problem = (() => {
    if (!activeSet || !isCurrentExercise) return null
    if (hasRepCapError(activeSet, activeIndex)) return `Reps can't go past ${REP_MAX}`
    if (!validationTrigger || activeSet.completed) return null
    if (isMissingWeight(activeSet.weight)) return "Enter weight"
    if (isMissingReps(activeSet.reps)) return "Enter reps"
    return null
  })()

  const last = activeSet ? (lastSets[activeIndex] ?? null) : null
  const comparison = activeSet ? compareSet(activeSet, last, maxSetVolume) : null

  // Going lighter than last time: how many reps still out-lift it.
  const canGoLighter = !isCalibrating && isCurrentExercise && !isComplete && activeSet && last
  const lighterTarget = canGoLighter
    ? lighterSetTarget(activeSet.weight, last, maxSetVolume, LIGHTER_SET_REP_CAP)
    : null
  const wantsMoreReps =
    lighterTarget !== null && !(typeof activeSet?.reps === "number" && activeSet.reps >= lighterTarget.repsToBeatLast)
  const lighterPlan =
    canGoLighter && last ? dropWeightPlan(activeSet.weight, last, LIGHTER_SET_REP_CAP, weightStep) : null

  const lighterAction =
    wantsMoreReps && lighterTarget ? (
      <QuietPill
        testId="lighter-target"
        ariaLabel={`Set reps to ${lighterTarget.repsToBeatLast}, enough to beat last time's volume`}
        onClick={() => {
          haptic("tap")
          handlers.setRepCapErrors((prev) => ({ ...prev, [keyOf(activeSet, activeIndex)]: false }))
          handlers.updateSetData(exerciseIndex, activeIndex, "reps", lighterTarget.repsToBeatLast)
        }}
      >
        {lighterTarget.repsToBeatLast} {plural(lighterTarget.repsToBeatLast, "rep", "reps")} to beat it
      </QuietPill>
    ) : lighterPlan ? (
      <QuietPill
        testId="go-lighter"
        ariaLabel={`Go lighter: ${lighterPlan.weight} lb for ${lighterPlan.reps} reps still beats last time's volume`}
        onClick={() => {
          haptic("tap")
          handlers.setRepCapErrors((prev) => ({ ...prev, [keyOf(activeSet, activeIndex)]: false }))
          handlers.updateSetData(exerciseIndex, activeIndex, "weight", lighterPlan.weight, { reps: lighterPlan.reps })
        }}
      >
        Lighter: {lighterPlan.weight}
      </QuietPill>
    ) : null

  const comparisonText =
    wantsMoreReps && lighterTarget?.repsForPr ? `${lighterTarget.repsForPr} for a best` : comparison?.text

  const target = targetForSet(exercise.targetReps, Math.max(0, activeIndex))
  const setLine = [
    sets.length === 0
      ? "Skipped"
      : isComplete
        ? `${sets.length} ${plural(sets.length, "set", "sets")}`
        : `Set ${activeIndex + 1} of ${sets.length}`,
    activeSet && !isComplete && target ? `target ${target} reps` : null,
    exercise.machineSettings?.seat ? `seat ${exercise.machineSettings.seat}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const undoTrim =
    trimmedCount > 0 && isCurrentExercise ? (
      <QuietPill onClick={() => restoreTrimmedSets(exerciseIndex)}>
        Undo {completedCount > 0 ? "end" : "skip"}
      </QuietPill>
    ) : null

  const rating = isCurrentExercise ? ratingTarget : null

  return (
    <section
      aria-label={label}
      data-testid="exercise-page"
      style={{
        position: "relative",
        scrollSnapAlign: "start",
        width: "100%",
        height: "100%",
        flexShrink: 0,
        overflow: "hidden",
      }}
    >
      <div style={{ position: "relative", zIndex: 2, height: TITLE_HEIGHT, padding: "0 24px" }}>
        <h1
          onClick={() => onOpenExercise(exercise.name)}
          style={{
            fontSize: label.length > 26 ? "19px" : "24px",
            fontWeight: 500,
            letterSpacing: "-0.01em",
            lineHeight: "30px",
            color: "#fff",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            cursor: "pointer",
          }}
        >
          {label}
        </h1>
        <p
          data-testid="set-line"
          style={{
            fontSize: "15px",
            lineHeight: "21px",
            color: "var(--ink-70)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {isDeload ? <span style={{ color: "var(--warn)" }}>Deload week · </span> : null}
          {isComplete ? (
            <span style={{ color: "#fff", fontWeight: 500 }}>
              <CheckIcon
                size={16}
                strokeWidth={3}
                aria-hidden="true"
                style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }}
              />
              Done
              <span style={{ color: "var(--ink-70)", fontWeight: 400 }}> · </span>
            </span>
          ) : null}
          {setLine}
        </p>
      </div>

      {layout !== "sets" && activeSet ? (
        <>
          <GaugeInput
            pose={pose.weight}
            field="weight"
            selected={selectedField === "weight" || isResting}
            onSelect={() => onSelectField("weight")}
          >
            {(style) => (
              <SetField
                field="weight"
                set={activeSet}
                setKey={keyOf(activeSet, activeIndex)}
                setIndex={activeIndex}
                exerciseIndex={exerciseIndex}
                isCurrentSet={isCurrentExercise}
                repCapError={hasRepCapError(activeSet, activeIndex)}
                disabled={!canEdit || isComplete}
                handlers={handlers}
                // The dial behind already draws the empty dash.
                placeholder=""
                style={{
                  ...style,
                  color: focusedInput === `${keyOf(activeSet, activeIndex)}-weight` ? "#fff" : "transparent",
                }}
              />
            )}
          </GaugeInput>
          {/* During rest this dial is the timer, so its input steps out of the way. */}
          <GaugeInput
            pose={pose.reps}
            field="reps"
            selected={selectedField === "reps"}
            onSelect={() => onSelectField("reps")}
            hidden={isResting}
          >
            {(style) => (
              <SetField
                field="reps"
                set={activeSet}
                setKey={keyOf(activeSet, activeIndex)}
                setIndex={activeIndex}
                exerciseIndex={exerciseIndex}
                isCurrentSet={isCurrentExercise}
                repCapError={hasRepCapError(activeSet, activeIndex)}
                disabled={!canEdit || isComplete}
                handlers={handlers}
                // The dial behind already draws the empty dash.
                placeholder=""
                style={{
                  ...style,
                  color: focusedInput === `${keyOf(activeSet, activeIndex)}-reps` ? "#fff" : "transparent",
                }}
              />
            )}
          </GaugeInput>
        </>
      ) : null}

      <Placed box={pose.info}>
        {problem ? (
          <InfoLines label="Before you log" value={problem} valueSize={17} alert />
        ) : rating ? (
          <RatingPrompt target={rating} onRate={rateExercise} named={rating.exerciseIndex !== exerciseIndex} />
        ) : sets.length === 0 ? (
          <InfoLines
            label="Skipped"
            value={`${trimmedCount} ${plural(trimmedCount, "set", "sets")} dropped`}
            valueSize={17}
          />
        ) : trimmedCount > 0 && isComplete ? (
          <InfoLines
            label={`Ended after set ${completedCount}`}
            value={`${trimmedCount} ${plural(trimmedCount, "set", "sets")} dropped`}
            valueSize={17}
          />
        ) : isResting && activeSet && !isComplete ? (
          <InfoLines
            label={`Up next, set ${activeIndex + 1}`}
            value={`${activeSet.weight ?? "–"} × ${activeSet.reps ?? "–"}`}
          />
        ) : last ? (
          <InfoLines
            label="Last time"
            value={`${last.weight} × ${last.reps}`}
            note={comparisonText}
            good={comparison?.beat && !wantsMoreReps}
          />
        ) : otherGymRef ? (
          <InfoLines
            testId="other-gym-reference"
            label={[GYM_LABELS[otherGymRef.gym].name, formatWorkoutDate(otherGymRef.date, { month: "short", day: "numeric" }, "")]
              .filter(Boolean)
              .join(", ")}
            value={`${otherGymRef.weight} × ${otherGymRef.reps}`}
            note="First time here"
          />
        ) : (
          <InfoLines label="First time" value="No history yet" valueSize={17} />
        )}
      </Placed>

      <Placed box={pose.action}>
        {problem || rating ? null : (undoTrim ?? (isResting ? null : lighterAction))}
      </Placed>

      <AnimatePresence initial={false}>
        {pose.list ? (
          <motion.div
            key="set-list"
            data-testid="set-list"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={SPRINGS.glide}
            style={{
              position: "absolute",
              zIndex: 2,
              left: pose.list.x,
              top: pose.list.y,
              width: pose.list.w,
              height: pose.list.h,
              // The list scrolls itself; the pager only scrolls across. overflow-x
              // must be pinned: overflow-y alone computes overflow-x to auto, and a
              // page that can scroll sideways (by even a pixel) captures the
              // horizontal swipe meant for the pager.
              overflowY: "auto",
              overflowX: "hidden",
              overscrollBehaviorY: "contain",
              WebkitOverflowScrolling: "touch",
              padding: "4px 20px 24px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            {rating ? (
              <div style={{ background: "var(--tile)", borderRadius: 22, padding: "0 10px 0 18px", flexShrink: 0, height: Math.max(46, pose.list.row), display: "grid", alignItems: "center" }}>
                <RatingPrompt target={rating} onRate={rateExercise} named={rating.exerciseIndex !== exerciseIndex} inline />
              </div>
            ) : null}

            {sets.map((set, setIndex) => {
              const isCurrentSet = isCurrentExercise && setIndex === firstOpenIndex
              const lastSet = lastSets[setIndex] ?? null
              const result = compareSet(set, lastSet, maxSetVolume)
              const repCapError = hasRepCapError(set, setIndex)
              const cannotLog = !set.completed && (isSetIncomplete(set) || repCapError)
              const setKey = keyOf(set, setIndex)
              const ink = set.completed
                ? result?.beat
                  ? "var(--good)"
                  : "#fff"
                : isCurrentSet
                  ? "#fff"
                  : "var(--ink-70)"
              const inputStyle = (field: SetFieldName): React.CSSProperties => ({
                width: field === "weight" ? 72 : 44,
                textAlign: field === "weight" ? "right" : "left",
                padding: field === "weight" ? "0 8px 0 0" : "0 0 0 8px",
                height: 44,
                fontSize: 21,
                color: ink,
                borderRadius: 14,
                background: focusedInput === `${setKey}-${field}` ? "var(--ink-15)" : "transparent",
              })
              return (
                <div
                  key={setKey}
                  data-testid="set-row"
                  style={{
                    flexShrink: 0,
                    borderRadius: 22,
                    background: "var(--tile)",
                    boxShadow: isCurrentSet ? "inset 0 0 0 2px #fff" : "none",
                    transition: "box-shadow var(--duration-base)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", height: pose.list?.row ?? 62, padding: "0 14px 0 8px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!canEdit) return
                        if (cannotLog) {
                          handlers.setValidationTrigger(Date.now())
                          return
                        }
                        handlers.completeSet(setIndex, { exerciseIndex, startRest: isCurrentSet })
                      }}
                      disabled={!canEdit || cannotLog}
                      aria-label={set.completed ? "Mark Set Incomplete" : "Complete Set"}
                      style={{
                        width: 44,
                        height: 44,
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                        opacity: !canEdit || cannotLog ? 0.4 : 1,
                        touchAction: "manipulation",
                      }}
                    >
                      <span
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 13,
                          display: "grid",
                          placeItems: "center",
                          background: set.completed ? "#fff" : "transparent",
                          boxShadow: set.completed ? "none" : "inset 0 0 0 1.5px var(--ink-50)",
                        }}
                      >
                        {set.completed ? <CheckIcon size={16} strokeWidth={2.6} color="#000" /> : null}
                      </span>
                    </button>
                    <div style={{ flex: 1, minWidth: 0, paddingLeft: 6 }}>
                      <div style={{ fontSize: 17, lineHeight: "22px", color: isCurrentSet ? "#fff" : "var(--ink-70)" }}>
                        Set {setIndex + 1}
                      </div>
                      {lastSet ? (
                        <div
                          style={{
                            fontSize: 13,
                            lineHeight: "17px",
                            color: result?.beat && (isCurrentSet || set.completed) ? "var(--good)" : "var(--ink-50)",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {result?.beat && (isCurrentSet || set.completed)
                            ? result.text
                            : `Last ${lastSet.weight} × ${lastSet.reps}${
                                isCurrentSet && wantsMoreReps && lighterTarget?.repsForPr
                                  ? `, ${lighterTarget.repsForPr} for a best`
                                  : ""
                              }`}
                        </div>
                      ) : isCurrentSet && otherGymRef ? (
                        <div
                          data-testid="other-gym-reference"
                          style={{ fontSize: 13, lineHeight: "17px", color: "var(--ink-50)", whiteSpace: "nowrap" }}
                        >
                          {GYM_LABELS[otherGymRef.gym].name} {otherGymRef.weight} × {otherGymRef.reps}
                        </div>
                      ) : null}
                    </div>
                    {(["weight", "reps"] as const).map((field) => (
                      <div key={field} style={{ display: "contents" }}>
                        {field === "reps" ? (
                          <span aria-hidden="true" style={{ fontSize: 17, color: "var(--ink-50)" }}>
                            ×
                          </span>
                        ) : null}
                        <SetField
                          field={field}
                          set={set}
                          setKey={setKey}
                          setIndex={setIndex}
                          exerciseIndex={exerciseIndex}
                          isCurrentSet={isCurrentSet}
                          repCapError={repCapError}
                          disabled={!canEdit}
                          handlers={handlers}
                          style={inputStyle(field)}
                        />
                      </div>
                    ))}
                  </div>
                  {isCurrentSet && (problem || (lighterAction && !isResting)) ? (
                    <div style={{ padding: "0 14px 12px 58px" }}>
                      {problem ? (
                        <span role="alert" style={{ fontSize: 15, color: "#fff" }}>
                          {problem}
                        </span>
                      ) : (
                        lighterAction
                      )}
                    </div>
                  ) : null}
                </div>
              )
            })}

            {trimmedCount > 0 ? (
              <div style={{ fontSize: 15, color: "var(--ink-70)", padding: "6px 4px 0" }}>
                {completedCount > 0 ? `Ended after set ${completedCount}` : "Skipped"}, {trimmedCount}{" "}
                {plural(trimmedCount, "set", "sets")} dropped
              </div>
            ) : null}

            {isCurrentExercise ? (
              <div data-testid="set-list-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, paddingTop: 4 }}>
                {undoTrim ?? (
                  <>
                    <QuietPill onClick={() => addSet(exerciseIndex)}>Add set</QuietPill>
                    {firstOpenIndex !== -1 ? (
                      <QuietPill onClick={() => endExerciseHere(exerciseIndex)}>
                        {completedCount > 0 ? "End here" : "Skip exercise"}
                      </QuietPill>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {isCurrentExercise && nextExercise ? (
              <button
                type="button"
                onClick={() => onSelectExercise(nextExercise.index)}
                style={{
                  flexShrink: 0,
                  minHeight: 44,
                  padding: "6px 4px",
                  background: "transparent",
                  border: "none",
                  textAlign: "left",
                  fontSize: 15,
                  color: "var(--ink-70)",
                  cursor: "pointer",
                }}
              >
                Next: {nextExercise.label}
              </button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  )
})

/**
 * The tappable half of a gauge: first tap picks the dial for − and +, a tap on
 * the picked dial's number opens the keyboard to type one.
 */
function GaugeInput({
  pose,
  field,
  selected,
  hidden = false,
  onSelect,
  children,
}: {
  pose: GaugePose
  field: SetFieldName
  selected: boolean
  hidden?: boolean
  onSelect: () => void
  children: (style: React.CSSProperties) => React.ReactNode
}) {
  const size = 176 * pose.s
  const fontSize = GAUGE_NUMERAL_SIZE * pose.s
  return (
    <div
      style={{
        position: "absolute",
        zIndex: 1,
        left: pose.x - size / 2,
        top: pose.y - size / 2,
        width: size,
        height: size,
        borderRadius: "50%",
        visibility: hidden ? "hidden" : "visible",
      }}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={field === "weight" ? "Adjust weight" : "Adjust reps"}
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          touchAction: "manipulation",
        }}
      />
      {children({
        position: "absolute",
        left: 0,
        width: "100%",
        top: size / 2 - Math.max(22, 38 * pose.s),
        height: Math.max(44, 76 * pose.s),
        fontSize: Math.max(16, fontSize),
        pointerEvents: selected ? "auto" : "none",
      })}
    </div>
  )
}

/** Moves its content to wherever the layout puts it. */
function Placed({ box, children }: { box: Box | null; children: React.ReactNode }) {
  if (!box) return null
  return (
    <motion.div
      initial={false}
      animate={{ x: box.x, y: box.y }}
      transition={SPRINGS.glide}
      style={{ position: "absolute", zIndex: 2, left: 0, top: 0, width: box.w, pointerEvents: "none" }}
    >
      {children}
    </motion.div>
  )
}

function InfoLines({
  label,
  value,
  valueSize = 21,
  note,
  good = false,
  alert = false,
  testId,
}: {
  label: string
  value: string
  valueSize?: number
  note?: string
  good?: boolean
  alert?: boolean
  testId?: string
}) {
  return (
    <div role={alert ? "alert" : undefined} data-testid={testId}>
      <div style={{ fontSize: 13, lineHeight: "18px", color: "var(--ink-50)" }}>{label}</div>
      <div style={{ fontSize: valueSize, lineHeight: "27px", fontWeight: 500, color: "#fff" }}>{value}</div>
      {note ? (
        <div
          data-testid="set-comparison"
          style={{ fontSize: 15, lineHeight: "21px", color: good ? "var(--good)" : "var(--ink-70)" }}
        >
          {note}
        </div>
      ) : null}
    </div>
  )
}

function RatingPrompt({
  target,
  onRate,
  named,
  inline = false,
}: {
  target: RatingTarget
  onRate: (exerciseIndex: number, rating: ExerciseRating) => void
  /** Says which exercise, when it is not the one on screen. */
  named: boolean
  inline?: boolean
}) {
  const { exerciseIndex, label, rating } = target
  // Short, to share its line with the question.
  const shortLabel = stripGymSuffix(label).replace(/ Machine$/, "")
  const felt = rating === "thumbs_up" ? "Felt good" : "Felt rough"
  return (
    <div
      style={{
        pointerEvents: "auto",
        display: inline ? "flex" : "block",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}
      data-testid="exercise-rating"
    >
      <div style={{ minWidth: 0 }}>
        {named && inline ? (
          <div
            style={{
              fontSize: 13,
              lineHeight: "18px",
              color: "var(--ink-50)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {label}
          </div>
        ) : null}
        {/* On one line: a second one pushes the buttons off the bottom. */}
        <div
          style={{
            fontSize: inline ? 17 : 16,
            lineHeight: "24px",
            fontWeight: 500,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {named && !inline
            ? rating
              ? `${felt}: ${shortLabel}`
              : `How was ${shortLabel}?`
            : rating
              ? felt
              : "How did it feel?"}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: inline ? 0 : 6 }}>
        {rating ? (
          <QuietPill onClick={() => onRate(exerciseIndex, rating)}>Undo</QuietPill>
        ) : (
          <>
            <RateButton label="Rough" onClick={() => onRate(exerciseIndex, "thumbs_down")}>
              <FeltRoughIcon size={20} strokeWidth={1.8} />
            </RateButton>
            <RateButton label="Good" onClick={() => onRate(exerciseIndex, "thumbs_up")}>
              <FeltGoodIcon size={20} strokeWidth={1.8} />
            </RateButton>
          </>
        )}
      </div>
    </div>
  )
}

function RateButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Felt ${label.toLowerCase()}`}
      className="cluster-round"
      style={{ width: 44, height: 44 }}
    >
      {children}
    </button>
  )
}

export function QuietPill({
  onClick,
  children,
  ariaLabel,
  testId,
}: {
  onClick: () => void
  children: React.ReactNode
  ariaLabel?: string
  testId?: string
}) {
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel} data-testid={testId} className="cluster-pill">
      {children}
    </button>
  )
}
