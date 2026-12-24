import { CloseIcon } from "@/components/icons"

type TranscriptionHeaderProps = {
  workoutName: string
  exerciseOrdinal: number
  exerciseTotal: number
  checkedSets: number
  totalSets: number
  onClose: () => void
}

export default function TranscriptionHeader({
  workoutName,
  exerciseOrdinal,
  exerciseTotal,
  checkedSets,
  totalSets,
  onClose,
}: TranscriptionHeaderProps) {
  const progress = totalSets > 0 ? (checkedSets / totalSets) * 100 : 0

  return (
    <div
      className="sticky top-0 z-10"
      style={{
        background: "rgba(10, 10, 12, 0.92)",
        backdropFilter: "blur(8px)",
        // The bar itself runs to both edges, whatever is held clear beside it.
        margin: "0 calc(-1 * var(--safe-right)) 0 calc(-1 * var(--safe-left))",
        padding: "0 var(--safe-right) 0 var(--safe-left)",
      }}
    >
      <div
        className="max-w-2xl mx-auto px-4 pb-2 flex items-start justify-between gap-4"
        style={{ paddingTop: "calc(12px + env(safe-area-inset-top, 0px))" }}
      >
        <div>
          <p
            className="text-ink-50"
            style={{
              fontFamily: "var(--font-label)",
              fontSize: "10px",
              fontWeight: 600,
              letterSpacing: "0.2em",
              textTransform: "uppercase",
            }}
          >
            Log to Whoop
          </p>
          <p className="text-ink-70" style={{ fontSize: "13px", letterSpacing: "0.02em" }}>
            {workoutName}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <span
            className="text-ink-50"
            style={{
              fontSize: "12px",
            }}
          >
            {exerciseOrdinal}/{exerciseTotal}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="tap-target text-ink-50 hover:text-ink-70 transition-colors duration-base"
            style={{ background: "transparent", border: "none", padding: "4px", cursor: "pointer" }}
            aria-label="Close Whoop transcription"
          >
            <CloseIcon size={16} strokeWidth={2} />
          </button>
        </div>
      </div>
      <div
        style={{ height: "2px", background: "var(--ink-06)" }}
        role="progressbar"
        aria-valuenow={checkedSets}
        aria-valuemin={0}
        aria-valuemax={totalSets}
        aria-label="Sets entered into Whoop"
      >
        <div
          style={{
            height: "100%",
            width: `${progress}%`,
            background: "var(--ink-70)",
            transition: "width 180ms ease",
          }}
        />
      </div>
    </div>
  )
}
