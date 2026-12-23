# Cluster Design Language

**Status:** Approved direction, December 2026. Replaces `00-ledger-design-language.md` one screen at a time.

The reference is a car's instrument cluster: a black field, one large reading you can take in at a glance, and parts that move into a new arrangement instead of being swapped for another screen.

Approved mockups: <https://claude.ai/artifact/FWaZ87cau2AbhCC3L25xpd> (private to the owner). Board **D · Cluster** is the workout screen and **G · Faces** is Home. The other boards are options that were not chosen.

## Where each rule set applies

| Screen | Follows |
|---|---|
| Everything, today | §1 type and §2 motion (shipped with this file) |
| Workout session | This file, once rebuilt as Cluster. Until then, Ledger layout |
| Home | This file, once rebuilt as Faces. Until then, Ledger layout |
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
- **Animate `transform` and `opacity` only.** For anything that updates every frame, write to the element from a motion value; don't set React state per frame.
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
- Tiles are `#131313` with a 30px radius; a tray inside a tile is `#1f1f1f` with a 23px radius, so the corners stay concentric.
- Buttons are full pills. The main action is white with black text; there is one per screen.
- Touch targets are at least 44px, and 68px for the controls used mid-set.
- Add these as tokens in the pull request that first uses them.

## 5. The two screens

**Workout, Cluster.** Weight and reps are two gauges; three layouts rearrange them (both gauges, one large gauge, gauges with the set list). Last time's weight sits at the top of the weight gauge, so anything past twelve o'clock is a gain. During rest the gauges trade places and the larger one becomes the timer. A bar across the top shows the whole workout, one block per set grouped by exercise, with sets and minutes left spelled out above it. It stays visible in every layout and during rest.

**Home, Faces.** One set of 31 shapes rearranges into today's sets, weekly volume, the month and a best lift. Swiping drags the rearrangement directly.

Numbers in the mockups are samples. Real screens show only logged data, and say so when there is none.
