"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { CameraIcon } from "@/components/icons"
import { toast } from "sonner"
import { IosSegmentedControl } from "@/components/ios/controls"
import { SPRINGS } from "@/lib/motion"
import {
  describeEquipment,
  getCachedEquipment,
  identifyEquipment,
  loadActiveEquipment,
  saveEquipment,
  type EquipmentRecord,
  type EquipmentScope,
  type EquipmentSuggestion,
} from "@/lib/equipment"

type Step =
  | { kind: "idle" }
  | { kind: "identifying" }
  | { kind: "confirm"; suggestion: EquipmentSuggestion }
  | { kind: "saving"; suggestion: EquipmentSuggestion }

/** The equipment in effect for an exercise, looked up afresh when `active` turns on. */
export function useActiveEquipment(
  exerciseName: string,
  active: boolean,
  /** Told whenever the equipment in effect changes (load or new photo). */
  onChange: (record: EquipmentRecord | null) => void,
) {
  const [record, setRecord] = useState<EquipmentRecord | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const update = useCallback((next: EquipmentRecord | null) => {
    setRecord(next)
    onChangeRef.current(next)
  }, [])

  useEffect(() => {
    if (!active) return
    let cancelled = false
    setRecord(getCachedEquipment(exerciseName))
    void loadActiveEquipment(exerciseName).then((next) => {
      if (!cancelled) update(next)
    })
    return () => {
      cancelled = true
    }
  }, [exerciseName, active, update])

  return [record, update] as const
}

/**
 * What the exercise is done on. Photo → Claude's suggestion → the user
 * confirms (or edits) it and picks "Keep using" or "Today only". Nothing is
 * saved without that confirmation.
 */
export function EquipmentPage({
  exerciseName,
  current,
  onSaved,
  onDone,
}: {
  exerciseName: string
  current: EquipmentRecord | null
  onSaved: (record: EquipmentRecord) => void
  /** Saved, and this page is still the one showing. */
  onDone: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const isShowing = useRef(true)
  const [step, setStep] = useState<Step>({ kind: "idle" })
  const [photo, setPhoto] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [scope, setScope] = useState<EquipmentScope>("standing")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    isShowing.current = true
    return () => {
      isShowing.current = false
    }
  }, [])

  useEffect(() => {
    if (!photo) return
    return () => URL.revokeObjectURL(photo)
  }, [photo])

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setPhoto(URL.createObjectURL(file))
    setStep({ kind: "identifying" })
    try {
      const suggestion = await identifyEquipment(file, exerciseName)
      setName(suggestion.equipment_name)
      setStep({ kind: "confirm", suggestion })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not identify the equipment.")
      setPhoto(null)
      setStep({ kind: "idle" })
    } finally {
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const handleSave = async () => {
    if (step.kind !== "confirm" || !name.trim()) return
    const { suggestion } = step
    setError(null)
    setStep({ kind: "saving", suggestion })
    try {
      const edited = name.trim() !== suggestion.equipment_name.trim()
      const record = await saveEquipment({
        exerciseName,
        equipmentName: name,
        brand: suggestion.brand,
        equipmentType: suggestion.equipment_type,
        notes: suggestion.notes,
        scope,
        identifiedBy: edited ? "manual" : "claude",
      })
      toast.success(scope === "today" ? "Equipment set for today" : "Equipment saved")
      onSaved(record)
      if (isShowing.current) onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save equipment.")
      setStep({ kind: "confirm", suggestion })
    }
  }

  const suggestion = step.kind === "confirm" || step.kind === "saving" ? step.suggestion : null
  const isSaving = step.kind === "saving"
  const takePhoto = () => fileRef.current?.click()

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(event) => void handleFile(event.target.files?.[0])}
        data-testid="equipment-file-input"
      />

      {photo ? (
        <motion.div
          // Once there are fields below it, the photo gives them its room.
          initial={{ opacity: 0, scale: 0.94, height: 180 }}
          animate={{ opacity: 1, scale: 1, height: suggestion ? 112 : 180 }}
          transition={SPRINGS.glide}
          style={{ position: "relative", borderRadius: "var(--radius-tray)", overflow: "hidden", background: "var(--tray)" }}
        >
          {/* A blob the browser already has; there is nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="Your photo" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          <AnimatePresence>
            {step.kind === "identifying" ? (
              <motion.div
                role="status"
                className="equipment-looking"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                Working out what it is
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.div>
      ) : (
        <div style={{ background: "var(--tray)", borderRadius: "var(--radius-tray)", padding: "16px 18px" }}>
          <p style={{ fontSize: 17, lineHeight: "22px" }}>{current ? describeEquipment(current) : "Nothing saved yet"}</p>
          <p style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)", marginTop: 4 }}>
            {!current
              ? "Take a photo of the machine, bench or bar."
              : current.scope === "today"
                ? "Today only"
                : "Used until you save another"}
          </p>
          {current?.notes ? (
            <p style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)", marginTop: 4 }}>{current.notes}</p>
          ) : null}
        </div>
      )}

      {suggestion ? (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRINGS.glide}
          style={{ marginTop: 16 }}
        >
          <label htmlFor="equipment-name" style={{ fontSize: 15, color: "var(--ink-70)" }}>
            {suggestion.identified ? "Looks like this. Fix it if it's wrong." : "Not sure this is equipment. What is it?"}
          </label>
          <input
            id="equipment-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur()
            }}
            enterKeyHint="done"
            autoComplete="off"
            className="cluster-input"
            style={{ width: "100%", height: 52, marginTop: 8, padding: "0 16px", textAlign: "left" }}
          />
          {suggestion.brand || suggestion.equipment_type || suggestion.notes ? (
            <p style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)", marginTop: 8 }}>
              {[[suggestion.brand, suggestion.equipment_type].filter(Boolean).join(", "), suggestion.notes]
                .filter(Boolean)
                .join(". ")}
            </p>
          ) : null}

          <div style={{ marginTop: 18 }}>
            <IosSegmentedControl<EquipmentScope>
              ariaLabel="How long to use this equipment"
              options={[
                { value: "standing", label: "Keep using" },
                { value: "today", label: "Today only" },
              ]}
              value={scope}
              onChange={setScope}
            />
            <p style={{ fontSize: 15, lineHeight: "21px", color: "var(--ink-70)", marginTop: 8 }}>
              {scope === "today" ? "Back to your usual equipment tomorrow." : "Until you save another."}
            </p>
          </div>
        </motion.div>
      ) : null}

      {error ? (
        <p role="alert" style={{ marginTop: 14, fontSize: 15, lineHeight: "21px", color: "var(--flag)" }}>
          {error}
        </p>
      ) : null}

      {step.kind === "identifying" ? null : (
        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          {suggestion ? (
            <>
              <button type="button" disabled={isSaving} onClick={takePhoto} className="cluster-pill sheet-button">
                Retake
              </button>
              <button
                type="button"
                disabled={isSaving || !name.trim()}
                onClick={() => void handleSave()}
                className="cluster-pill sheet-button"
                data-primary="true"
              >
                {isSaving ? "Saving" : "Save"}
              </button>
            </>
          ) : (
            <button type="button" onClick={takePhoto} className="cluster-pill sheet-button" data-primary="true">
              <CameraIcon size={20} strokeWidth={1.8} aria-hidden="true" />
              {current ? "Take a new photo" : "Take a photo"}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
