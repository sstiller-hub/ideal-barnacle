# Cluster Design Language

**Status:** Approved direction, December 2026. Replaces `00-ledger-design-language.md` one screen at a time.

The reference is a car's instrument cluster: a black field, one large reading you can take in at a glance, and parts that move into a new arrangement instead of being swapped for another screen.

Approved mockups: <https://claude.ai/artifact/FWaZ87cau2AbhCC3L25xpd> (private to the owner). Board **D · Cluster** is the workout screen and **G · Faces** is Home. The other boards are options that were not chosen.

## Where each rule set applies

| Screen | Follows |
|---|---|
| Everything, today | §1 type and §2 motion (shipped with this file) |
| Workout session | This file (`components/cluster/`) |
| Home | This file (`components/home/`) |
| Workout summary | This file (`components/summary/`) |
| Everything else | Ledger layout until someone rebuilds it on purpose |

Don't mix layouts within a screen: a half-converted screen looks worse than either.

## 1. Type

One family, Google Sans Flex, at three widths. The font file is in the repo (`app/fonts/`), so it needs no network at runtime and the app looks the same offline.

| Role | Token | Cut | Use |
|---|---|---|---|
| Text | `--font-sans` (default) | normal width | Titles, names, body, buttons |
| Numerals | `--font-display` | 110% width, weight 500 and up | Headline numbers and timers only, never words |
| Small labels | `--font-label` | 80% width | The tracked capitals on Ledger screens. Rebuilt screens don't use it |
| Code | `--font-mono` | system monospace | The CSV sample and error digests. Never for figures |

- **Names keep their own capitalisation.** The old display face drew everything in capitals; this one doesn't, and shouldn't be made to.
- **`tabular-nums` is only for numbers that change in place** (timers, weight and rep inputs). In this font it also widens spaces, "×" and punctuation, so "80 × 11" looks gappy.
- The gauges' rolling numerals are the one exception to the tokens: `components/cluster/rolling-number.tsx` uses the text face and sets the width axis itself, so a gain can widen the figures.
- Rebuilt screens use sentence case and nothing below 13px.
- Exercise names run to 35 characters ("Technogym Triceps Extension Machine"). Design titles for that length.

## 2. Motion

Springs live in `lib/motion.ts`. Use one of the three; don't write a stiffness inline.

| Spring | For |
|---|---|
| `SPRINGS.snap` | Small things under a finger: selection pills, switch thumbs |
| `SPRINGS.glide` | Floating elements arriving or changing place: docks, gauges, readouts |
| `SPRINGS.sheet` | Full-width sheets |

- **Move what is there.** When a state changes, the same element travels to its new place and size. Fade something in only if it is genuinely new.
- **Never block input.** Every animation can be interrupted, and a tap mid-animation acts on the new state.
- **Animate `transform` and `opacity` only.** For anything that updates every frame, write to the element from a motion value; don't set React state per frame. Dozens of small moving marks belong on a canvas: the gauge ticks were 49 elements each, and restyling them cost more than everything else on the screen.
- **No transform on a page wrapper.** It re-anchors every `position: fixed` child, which is why page transitions only fade (`app/template.tsx`).
- **Reduce Motion** is handled by `MotionProvider` for `motion` elements: they jump to position and may still fade. CSS animations need their own media query.

This replaces Ledger's rules that state may change ink but never layout, and that only one element may move.

## 3. Colour

Unchanged in spirit from Ledger, and stricter:

- Black field, white ink. Secondary text no dimmer than `--ink-50`.
- `--good` green only when you beat last time. A lower number is never red or amber; the app records, it does not judge.
- `--warn` amber only for something that needs attention now, such as the last ten seconds of rest or a deload week.
- Plate colours appear only on drawings of plates.

## 4. Surfaces, for rebuilt screens

- No hairlines or 1px-radius boxes. Group with space first, then with a tile.
- Tiles are `--tile` with `--radius-tile` (30px); a tray inside a tile is `--tray` with `--radius-tray` (23px), so the corners stay concentric.
- Buttons are full pills. The main action is white with black text; there is one per screen.
- Touch targets are at least 44px, and up to 68px for the controls used mid-set (`--cluster-control`).
- Shared shapes: `.cluster-round`, `.cluster-pill`, `.cluster-input`.

- **Side strips.** Some displays keep the status icons in a strip down the right (`--safe-left`, `--safe-right`). `app/template.tsx` holds every page clear of it. A screen that runs to the edge opts out in `.page-inset` and holds back its own content. Anything `position: fixed` has to do it itself; centre it with `--safe-shift`.

## 5. Icons

- The set is Iconoir. Never use Google's icons (Material Icons or Material Symbols).
- Import icons from `components/icons.tsx`, never from a library. They are named for their job (`BackIcon`, `HistoryIcon`), so the set can change in one file.
- Line weight is 1.8 to 2.4, heavier for smaller or busier controls. The two layout icons in the workout toolbar are drawn by hand to match.

## 6. The screens

**Workout, Cluster.** Weight and reps are two gauges; two layouts rearrange them (both gauges, gauges with the set list). Last time's weight sits at the top of the weight gauge, so anything past twelve o'clock is a gain. During rest the gauges trade places and the larger one becomes the timer. A bar across the top shows the whole workout, one block per set grouped by exercise, with sets and minutes left spelled out above it and the time elapsed always under that. It stays visible in every layout and during rest.

How it fits together:

- The gauges are drawn once, behind the exercise pager. Pages slide past and carry only the name, the inputs and the list, so the dials roll to new values instead of sliding away.
- `lib/cluster-layout.ts` holds every position, as plain geometry. The gauges and the inputs on top of them both read it, so a tap always lands on what you see. It has arrangements for a phone, a phone that is wide for its height, a short screen and an unfolded foldable. The owner's phone is 461 × 678 with 84 reserved down the right for status icons: check that size first.
- The main button is always the next step: log, skip rest, next exercise, finish. It ignores taps for a moment after logging, because it changes meaning under the same thumb.
- On a display with a status strip (the iPhone Duo), the controls stand in it, below the camera and the status icons, and the page gets the height they had. Top to bottom: order, layout, options, +, main button, −. The main button's label goes on two lines. `hooks/useSideRail.ts` decides; without a strip that is wide and tall enough they are the two rows at the bottom. No web API gives the height of the camera and icons, so `SIDE_RAIL.top` is measured from a screenshot with two Live Activities running, their tallest. They are the only things allowed in the strip.
- Set once, then left alone (equipment, seat, weight step, plate math, set count) lives in the options sheet, not on the screen.
- Sheets use `components/cluster/sheet.tsx`. It grows and shrinks to fit, clears the keyboard, and stays inside the safe area on all four sides: some displays put the status icons down the right. Never open a sheet on top of a sheet; give the first one a second page with `onBack`, as equipment does.
- Standing reminders do not go on Home. They pushed the picture and the face switcher off short screens.
- Nor does a count of flagged exercises. Flags show in the summary of the workout that raised them.
- Plates are on whichever dial is big: the weight during a set, the timer during rest. Rest is when the bar gets loaded, so never hide them then.
- The line under the progress bar is the exercise on screen, finished or not. The tall block is its next set. Never rely on the tall block alone: a finished exercise has none.
- A finished exercise and one still being calibrated open on the set list, whatever layout is saved. A layout picked there lasts for that exercise only.
- Every set should be on screen at once in the set list. The dials shrink, then the rows, before anything scrolls.
- Nothing asks how an exercise felt. Ratings were removed; old ones stay in the database, and the sync code still carries them so that a re-sync does not erase them.

**Home, Faces.** One set of 31 shapes rearranges into the day's sets, six weeks of volume, the month and a lift's best sessions. Swiping drags the rearrangement directly.

How it fits together:

- `lib/home-faces.ts` holds every face as 31 places to be, as plain geometry. To add or change a face, change where the shapes go; `components/home/face-stage.tsx` gets them there. It draws on one canvas, with each shape's spring spread a little around `SPRINGS.glide` so they arrive as a flock.
- The first face is the *day*, not always today. Picking a day in Month changes it, and the first tab takes that day's name.
- What a square stands for is one tap away: a week's column lists its workouts, a logged day opens its workout, a planned day its exercises (`log-sheet.tsx`, `plan-sheet.tsx`).
- Switching the day's workout changes the phone's schedule first (`lib/schedule-overrides.ts`) and is sent to the cloud after. A failed save is retried, never undone on screen.
- The main button is the day's one action and is the same on every face. A workout in progress always takes it over.
- Home has no tab bar: the face switcher sits there. History and Settings are buttons at the top.
- Green is for this week once it passes last week, for exercises that beat last time, and for a best. This week is measured against last week *up to the same day*, and today only counts once it is done.
- Until the schedule is read, Home shows nothing. A training day must never open as "Rest".

**Workout summary.** The weight gauge's rule for the whole session: last time's total is at twelve o'clock, so a better workout sweeps past it and the rest of the sweep is green. Below it, one tile per exercise with a bar per set; tapping one opens its sets, and what was flagged about it.

How it fits together:

- `lib/last-time.ts` is the one definition of "last time" for logged workouts: earlier than this one, and never a deload week. Home and the summary both use it.
- `lib/workout-summary.ts` works out every number on the screen; `components/summary/` only draws them.
- Flags and cleared notes are produced by the server while it saves the workout, so the screen looks for them again after a few seconds.

Numbers in the mockups are samples. Real screens show only logged data, and say so when there is none.
