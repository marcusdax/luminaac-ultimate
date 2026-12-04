# LuminAAC design system

One system for the talker, the calm space, visual plans and the caregiver area.
Tokens live in `tokens.css`; components in `app.css`; vocabulary in `vocab.js`.
Open `index.html` through any static server (`python -m http.server` in this folder).

**v0.19 — Motion.** One first-run gate sets Still, Calm or More. Tapped words travel to the sentence bar, the bar can become a Word Train, and Calm has four breathing skies. The full rules are in **Motion system (v0.19)** below.

## Audit of what was in the folder (Oct 2026)

**Summary:** 4 overlapping versions reviewed · 3 competing visual systems · 0 shared tokens · score 34/100

| Version | Palette | Type | Status |
|---|---|---|---|
| `luminaac/original`, `Deepseekmodded` | Gold `#F4A261`, teal `#2A9D8F`, charcoal `#264653` (a stock Coolors palette) | Suisse International + Tiempos (paid licences, never loaded, so it fell back to system sans) | Tailwind utility classes, hex values repeated inline |
| `LuminAAC-Repository` | Navy `#1E3A8A`, indigo `#6366F1`, mint `#34D399` | Nunito Sans | Generic SaaS card kit, separate CSS copy per page |
| `ENHANCED LUMINAAC` | Blue `#64B5F6`, orange `#FF9800` on `#0F1419` | none set | Logo/brand demo only |
| Root (`index.html`, `src/`, `public/`) | WebStorm starter | JetBrains fonts | Not LuminAAC |

| Category | Defined | Problems found |
|---|---|---|
| Colors | 3 unrelated palettes | Word types were not colour-coded at all; tile colours were decorative |
| Typography | 3 stacks | 2 of 3 never loaded; no scale |
| Spacing | 8px scale on paper only | Arbitrary Tailwind values in code |
| Components | Grid, tile, dashboard cards | No shared tile; mobile `AACButton.js` / `AACGrid.js` are empty files |

**Content gaps:** `lunascript/*.json`, `mobile/components/*`, `docs/*.md`, `backend/main.py`, `backend/gemini.py` and 86 other files are 0 bytes.

**Interaction risk:** the old spec says tiles "rearrange based on context". In AAC that breaks motor planning, so people can't build automatic reach habits. This system keeps every core word in a fixed place and puts context-driven ideas in a separate "Next" row.

### Priority actions (done in this folder)
1. One token file with day, night and high-contrast themes that share names.
2. Colour that means something: the modified Fitzgerald Key, so a learner's colour habits carry over from other boards.
3. A real, free, legibility-first typeface that loads.
4. Fill the empty content: core vocabulary, folders, plans, calm tools.

## Principles

1. **Same place, every time.** Core tiles never move. Prediction lives in its own row.
2. **Colour is grammar.** A tile's colour tells you its word type; nothing else uses those colours.
3. **Calm by default.** Cool, low-glare surfaces, no idle animation, one lit element.
4. **The person's voice comes first.** Caregiver tools sit behind press-and-hold and never edit the board while it's in use.
5. **Private by default.** Everything is stored on the device. Export is the user's choice.

## Tokens

### Surfaces (day / night / contrast)
| Token | Day | Night | Use |
|---|---|---|---|
| `--fog` | `#E9EEEC` | `#151C22` | App background |
| `--paper` | `#F7F9F8` | `#1E2830` | Tiles, panels |
| `--ink` | `#1C2630` | `#E6ECEF` | Text (13.9:1 on paper, day) |
| `--ink-soft` | `#4B5864` | `#A9B6BF` | Secondary text (7:1) |
| `--dusk` | `#22313D` | `#0E141A` | Sentence strip, breathing room |
| `--lumen` | `#F2B33D` | same | Lit word, focus ring, Speak button |

### Word classes (modified Fitzgerald Key)
| Class | Band | Tint (day) | Examples |
|---|---|---|---|
| people | `#C99A00` yellow | `#FBF1CC` | I, you, mom |
| action | `#2F8A4C` green | `#DCEFE1` | want, go, help |
| describe | `#2F6FB3` blue | `#DBE7F5` | more, big, happy |
| thing | `#C7651C` orange | `#FAE3CF` | water, home, tablet |
| social | `#B84A80` pink | `#F5DBE8` | please, yes, hi |
| question | `#6E4FAE` purple | `#E6DDF3` | what, where |
| negate | `#B8372F` red | `#F6D9D6` | stop, not, no |
| little | `#7A858D` grey | `#ECEFF0` | that, here |

The band (6px, 10px in high contrast) carries the class; the tint is a quiet fill. Labels are always ink, so contrast never depends on the class colour. Screen readers hear the class name ("want, Actions").

### Type
Atkinson Hyperlegible Next (Braille Institute, free on Google Fonts), one family throughout. Its letterforms are drawn to stay distinct (I/l/1, O/0) for low vision.

| Token | Size | Use |
|---|---|---|
| `--fs-xxl` | 44 | Scale numbers |
| `--fs-xl` | 32 | Sentence strip, page titles |
| `--fs-lg` | 24 | Section titles, plan "now" |
| `--fs-md` | 20 | Calm buttons, step titles |
| tile label | 18 bold | Tiles |
| `--fs-sm` | 16 | Body |
| `--fs-xs` | 14 | Meta, form labels |

### Space, radius, touch
- Space: 4, 8, 12, 16, 24, 32, 48.
- Radius follows hierarchy: chip 999, tile 14, strip 18, sheet 22. Folder tabs have one square corner so they read as folders.
- Tiles are at least 104px tall (92px on phones); other targets at least 56px.

### Motion
- `--t-press` 90ms: tile press scale (answers a touch).
- `--t-glow` 420ms: words light up one by one as they're spoken.
- `--t-land` 300ms: the carriage drop on the Word Train (More only).
- `--t-view` 150ms: section change fade.
- `--t-sky` 8s: the Calm sky and orb breathe (4s in, 4s out); scene drift runs 26–54s per sky.
- A word travels for 430ms, or 520ms in More. The old "Keep the screen still" checkbox is replaced by the three motion levels below. Still turns all of it off, including the 3D coupling and the view fade.

## Motion system (v0.19)

One gate, three levels, one switch. Motion is chosen once on the first open and can be changed in Caregiver → Motion.

| Level | What moves | Where it comes from |
|---|---|---|
| **Still** | Nothing. Words appear in place; the sky holds still and the orb rests. | Gate, settings |
| **Calm** (default) | A tapped word travels to the sentence bar; the Calm sky and orb breathe; skies drift slowly. | Gate, settings |
| **More** | Calm, plus a 3D carriage drop when a word lands on the train and a deeper sky breathe in Calm. | Gate, settings |

- `prefers-reduced-motion: reduce` preselects **Still** at the gate. After the person answers, their explicit choice is kept; the media query only covers the moment before JS sets `data-motion`.
- The gate is the only first-run question: **Still**, **Calm motion**, **More motion**, with "Start here" on Calm (the tag hides when the system asks for reduced motion). Esc keeps the preselected level. Choosing More at the gate also turns on the Word Train, so the card's promise is true.
- `applySettings()` writes `data-motion` on `<html>`. CSS removes every animation and transition in Still; new motion must read the level instead of inventing its own switch.
- The flying word is `aria-hidden`; the sentence bar's `aria-live` region is the only thing announced.
- All sky layers animate transform and opacity only, inside a `contain: layout paint` scene, and pause when the tab is hidden.

### Travelling word
A tapped tile (or Next chip) sends its label to its place in the sentence bar as a ghost chip in the word's class tint and band. The destination word waits hidden until the chip lands, then glows for 440ms. Still has no ghost: the word is simply there, which is also the fallback when Web Animations is missing. The strip is rebuilt on every word, so the ghost measures its destination after render and handles wrapping and font changes.

### Word Train
Off by default. Caregiver → Motion → **Word train on the sentence bar**.
- On: a small loco sits at the start and the words become carriages on a 2px rail, joined by couplers.
- Words stay flat and legible at every level; the train changes containers, never type size, colour classes or targets.
- In **More**, a landed carriage swings down into place with `rotateX` (the only 3D motion). Calm and Still are flat.
- The look is its own switch, not a fourth motion level; it can be combined with any level.

### Calm skies
Four scenes, one at a time: **Lantern Sky** (lamps on a dark rail), **Tide Pool** (slow water lines), **Sound Garden** (quiet blooms of light, no sound at rest) and **Aurora Feelings** (soft bands and a few stars). Each is CSS-only, dark and low-contrast by intention, so the orb and the cue carry attention. Palettes live on `[data-sky="…"]` in app.css so the scene and its picker swatch always agree.
- The sky and orb share an 8s breathe (4s in, 4s out); the cue text changes every 4s.
- **Pause breathing** freezes the sky and the orb with `animation-play-state`, keeps the cue, and can be resumed.
- The chosen sky is saved on the device. In Still the scene is a still picture and the orb rests larger.
- On phones, choosing a high scale scrolls the room into view (`scroll-margin-top` clears the sticky strip); the scroll is instant in Still.

### Small motion
- A 150ms fade on section change, not a full-page snapshot.
- A 3px amber rail slides under the active nav button; `aria-current` stays the source of truth.
- Low-arousal mode dims the board with `filter: saturate()`, never `opacity`, so the sticky header can never reveal content scrolling under it.

### Performance and limits
- No WebGL and no render loop. The skies are four static gradient layers with long, alternating transforms; the orb is a radial gradient.
- `html.tab-paused` freezes every scene animation in a hidden tab.
- The 3D train is decorative depth on arrival only; there is no 3D model, no file to load, and no dependency.
- Motion never delays a tap: speech starts immediately, the ghost follows.
- Scope: this build has no Sound Path games or Bridge hub, so the slow "shader" skies became the four CSS Calm scenes and the Bridge's small motion became the sliding nav rail. The scroll-story site page is outside this app.

## Components

### Sentence strip
The lit bar at the top. Tap it or **Speak** to say the message; each word glows amber as it's spoken. Backspace removes the last word, ✕ clears.
- States: empty (hint text), filled, arriving (`.waiting` while a ghost is in flight, `.landed` for the 440ms glow), speaking (one word `.lit`, earlier words `.done`), train (`.strip.train`, a loco and carriages; `.couple` only in More).
- The Word Train is a look, not a different strip: the words stay flat, at the same size, in the same colours.
- A11y: `aria-live="polite"`; the button label reads the full message. The ghost is `aria-hidden`, so a word is never read twice.

### Feelings scale (Calm)
Five steps from Calm to Too much. Choosing 3+ opens the scene, "I need" requests and a short guide for the helper; on phones the scene scrolls into view. Choosing 4+ drains colour from the board (low-arousal mode). The scene is the breathing sky described above: Lantern Sky, Tide Pool, Sound Garden or Aurora Feelings, with a pause button.

### Tile
| Property | Values | Default |
|---|---|---|
| `data-c` | people, action, describe, thing, social, question, negate, little | little |
| `data-p` | ARASAAC pictogram id (pins the right sense, e.g. "stop" hand, not bus stop) | none |
| picture | ARASAAC image, else emoji | emoji until the image loads |

States: default, pressed (scale .96), focus (amber ring). Do: keep the label under the picture by default (setting can flip it). Don't: use class colours for anything that isn't a word.

### Quick phrase
Pill outside the grid; one tap speaks right away without touching the strip ("I need a break", "Wait, I'm still talking").

### Next row
Up to five ideas. Learned on the device from word pairs the person has actually spoken; falls back to class-based starters. Never reorders the grid.

### Folder tab
Switches the grid between Core words and fringe sets (Feelings, Body & needs, Food & drink, People, Places, Things, Chat).

### Plan
Now/Then cards plus numbered steps (numbers are used because these are sequences). Each step has phrases to say in that moment. Ships with grocery store, restaurant and doctor visit.

### Caregiver area
Press and hold the lock for 2 seconds (keyboard: hold Enter). Contains week stats, most-used words (bars use each word's class colour), Moments log (sign → meaning → context), add-a-word, settings, data export and erase.
Settings → **Motion** is the only place the level can be changed after the gate: Still / Calm / More, plus **Word train** and the sky choice in Calm. The system's reduced-motion preference preselects Still on first open but never overrides a choice made here.

## Content rules
- Write as the speaker: "I need a break", not "User requests break".
- Buttons say what happens: "Save moment" → toast "Moment saved".
- Errors say what to do: "Add a word first".

## Credits
Pictograms: Sergio Palao, ARASAAC (arasaac.org), CC BY-NC-SA, Government of Aragón. Non-commercial licence: a paid product needs its own symbol licence or set.
