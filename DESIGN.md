---
name: Auxiox Split
description: Local stem separation, drawn as tempered steel.
colors:
  ground: "oklch(0.955 0.005 250)"
  ground-dark: "oklch(0.178 0.014 258)"
  ground-sunk: "oklch(0.928 0.007 252)"
  ground-sunk-dark: "oklch(0.152 0.013 258)"
  lane: "oklch(0.972 0.006 248)"
  lane-dark: "oklch(0.152 0.013 258)"
  panel: "oklch(0.988 0.003 250)"
  panel-dark: "oklch(0.208 0.016 258)"
  panel-2: "oklch(0.945 0.006 252)"
  panel-2-dark: "oklch(0.24 0.018 258)"
  line: "oklch(0.872 0.009 252)"
  line-dark: "oklch(0.292 0.018 258)"
  line-strong: "oklch(0.78 0.013 254)"
  line-strong-dark: "oklch(0.37 0.02 258)"
  ink: "oklch(0.225 0.02 258)"
  ink-dark: "oklch(0.945 0.006 250)"
  ink-2: "oklch(0.4 0.02 258)"
  ink-2-dark: "oklch(0.78 0.014 252)"
  ink-3: "oklch(0.47 0.018 258)"
  ink-3-dark: "oklch(0.665 0.016 254)"
  rail: "oklch(0.3 0.064 260)"
  rail-dark: "oklch(0.262 0.058 260)"
  rail-2: "oklch(0.355 0.07 260)"
  rail-2-dark: "oklch(0.32 0.068 260)"
  rail-ink: "oklch(0.965 0.008 250)"
  rail-ink-dark: "oklch(0.955 0.01 250)"
  rail-ink-2: "oklch(0.83 0.03 255)"
  rail-ink-2-dark: "oklch(0.8 0.03 255)"
  straw: "oklch(0.84 0.11 86)"
  straw-dark: "oklch(0.885 0.088 92)"
  straw-hover: "oklch(0.8 0.12 84)"
  straw-hover-dark: "oklch(0.925 0.075 94)"
  straw-edge: "oklch(0.68 0.11 80)"
  straw-edge-dark: "oklch(0.885 0.088 92)"
  straw-ink: "oklch(0.24 0.04 75)"
  straw-ink-dark: "oklch(0.22 0.035 80)"
  straw-text: "oklch(0.5 0.1 75)"
  straw-text-dark: "oklch(0.885 0.088 92)"
  straw-tint: "oklch(0.84 0.11 86 / 0.16)"
  straw-tint-dark: "oklch(0.232 0.02 258)"
  heat: "oklch(0.7 0.135 78)"
  heat-dark: "oklch(0.885 0.088 92)"
  focus: "oklch(0.56 0.12 75)"
  focus-dark: "oklch(0.885 0.088 92)"
  ok: "oklch(0.55 0.13 155)"
  ok-dark: "oklch(0.8 0.12 155)"
  danger: "oklch(0.56 0.19 27)"
  danger-dark: "oklch(0.68 0.17 27)"
  danger-text: "oklch(0.5 0.18 27)"
  danger-text-dark: "oklch(0.79 0.12 27)"
  stem-vocals: "oklch(0.64 0.14 66)"
  stem-vocals-dark: "oklch(0.77 0.135 70)"
  stem-drums: "oklch(0.55 0.13 42)"
  stem-drums-dark: "oklch(0.67 0.125 44)"
  stem-bass: "oklch(0.5 0.15 262)"
  stem-bass-dark: "oklch(0.63 0.14 262)"
  stem-guitar: "oklch(0.52 0.16 318)"
  stem-guitar-dark: "oklch(0.65 0.15 318)"
  stem-piano: "oklch(0.6 0.095 232)"
  stem-piano-dark: "oklch(0.8 0.08 230)"
  stem-other: "oklch(0.55 0.025 250)"
  stem-other-dark: "oklch(0.7 0.022 250)"
typography:
  display:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 620
    lineHeight: "32px"
    letterSpacing: "-0.012em"
    fontVariation: "'wdth' 112"
  title:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 640
    lineHeight: "26px"
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 112"
  body:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 420
    lineHeight: "20px"
  body-small:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 420
    lineHeight: "17px"
  label:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 560
    lineHeight: "20px"
  stamp:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 640
    lineHeight: "14px"
    letterSpacing: "0.085em"
    fontVariation: "'wdth' 76"
  figures:
    fontFamily: "Archivo Variable, ui-sans-serif, system-ui, sans-serif"
    fontFeature: "'tnum' 1"
rounded:
  band: "2px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  full: "9999px"
spacing:
  band-gap: "3px"
  card: "14px"
  row: "20px"
  section: "28px"
  gutter: "32px"
  gutter-narrow: "20px"
  header: "56px"
  rail: "208px"
  rail-collapsed: "60px"
components:
  button-primary:
    backgroundColor: "{colors.straw}"
    textColor: "{colors.straw-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.straw-hover}"
  button-primary-disabled:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink-2}"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "32px"
  button-secondary-hover:
    backgroundColor: "{colors.panel-2}"
  button-ghost:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "32px"
  button-ghost-hover:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
  button-danger:
    textColor: "{colors.danger-text}"
    rounded: "{rounded.md}"
    height: "32px"
  preset-picker:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.xl}"
    padding: "20px 24px"
  preset-tile:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 12px 10px"
  preset-tile-hover:
    backgroundColor: "{colors.panel-2}"
  preset-tile-checked:
    backgroundColor: "{colors.straw-tint}"
  segmented:
    backgroundColor: "{colors.ground-sunk}"
    rounded: "{rounded.md}"
    padding: "3px"
    height: "28px"
  segmented-item-checked:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  lane-toggle-solo:
    backgroundColor: "{colors.straw}"
    textColor: "{colors.straw-ink}"
    typography: "{typography.stamp}"
    rounded: "{rounded.sm}"
    width: "26px"
    height: "22px"
  rail-item:
    textColor: "{colors.rail-ink-2}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "36px"
  rail-item-active:
    backgroundColor: "{colors.rail-2}"
    textColor: "{colors.rail-ink}"
  engine-pill:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.full}"
    padding: "0 12px"
    height: "28px"
  stem-bands:
    rounded: "{rounded.band}"
    height: "8px"
---

# Design System: Auxiox Split

## Overview

**Creative North Star: "Tempered Steel"**

Auxiox Split is drawn as a forge's workbench: a cool blue-black ground of blackened steel (planished, near-white steel in the light theme), a gun-blued rail that stays blued in both themes, and a single pale straw temper colour for whatever you act on or select. Separation is shown as tempering. A job's bar heats through its stages as one continuous straw-hot piece, then splits into one band per stem, and each stem keeps its tempering-scale colour everywhere it appears: the preset picker, the queue, the Results list, the mixer lanes, the waveforms, the volume fills, the wordmark.

The density is a desktop tool's, sized beside a DAW: 14px body, 32px buttons, 76px mixer lanes, tabular figures for every time and size. Structure comes from hairlines and tonal steps between ground, sunk wells and panels. There are no textures, glows, metal gradients, or knobs; the steel is in the colour temperature and the stamped labels, not in rendered material.

**Key Characteristics:**
- One family, Archivo variable, set at three widths: wide for titles, normal for UI, condensed stamped caps for labels.
- Straw is the only action and selection colour; stems carry the only other chroma.
- Flat, hairline-bordered surfaces; shadow only on things that float.
- The split bar is the signature: the preset picker's split preview, running fill, split bands, Results lanes.

## Colors

Cool, low-chroma steel neutrals (hue 248–260) carry the whole interface; chroma is spent on straw and the six tempering colours. Every token has a light and a dark value (`-dark` keys); dark is the reference theme.

### Primary
- **Temper Straw** (`straw`): the one action colour. Primary button fill, the Results play button, solo-on toggles, selected preset check, the busy dot in the engine pill, the Results badge on the rail, the active rail icon, and text selection. Its border is **Straw Edge** and the text on it is **Straw Ink** (deep brown, never white).
- **Heat** (`heat`): the running fill of a job bar and the starting colour of the quench animation. In dark it equals straw; in light it is a deeper amber so the fill reads on pale steel.
- **Straw Tint** (`straw-tint`): the selected-card and drag-over field. In light it is straw at 16% alpha; in dark it is an opaque lifted steel, so the straw border does the selecting.

### Secondary
- **Gun Blue** (`rail`, `rail-2`): the navigation rail only, with `rail-2` as the active and hover row. Rail text uses **Rail Ink** and **Rail Ink Muted**.

### Tertiary: the tempering scale (stems)
- **Vocals, dark straw** (`stem-vocals`), **Drums, bronze** (`stem-drums`), **Bass, deep temper-blue** (`stem-bass`), **Guitar, peacock purple** (`stem-guitar`), **Piano, light temper-blue** (`stem-piano`), **Other, steel grey** (`stem-other`). The Instrumental stem reuses piano blue. These colours identify stems and nothing else.

### Neutral
- **Blackened Steel / Planished Steel** (`ground`): the window ground.
- **Sunk Well** (`ground-sunk`): the drop field, segmented-control trough, switch track.
- **Lane** (`lane`): behind waveforms in the mixer.
- **Panel / Panel Raised** (`panel`, `panel-2`): cards, queue, mixer, dialogs; `panel-2` for hover and checked segments.
- **Hairline / Strong Hairline** (`line`, `line-strong`): all borders and dividers; strong for control outlines, slider tracks and scrollbars.
- **Ink, Ink Muted, Ink Faint** (`ink`, `ink-2`, `ink-3`): primary text, secondary text, metadata and table headers.
- **Status:** `ok` (ready dot), `danger` with `danger-text` and a 9–12% `danger-tint` for failed rows, the engine-down banner and the error pill.

### Named Rules
**The One Temper Rule.** Straw marks the action you take or the thing you selected, and nothing else. If two straw things compete on one screen, one of them is wrong.

**The Stem Identity Rule.** A stem's colour comes from `stemColor()` and is the same in every view, in the order vocals, drums, bass, guitar, piano, other. Stem colours never decorate non-stem UI.

**The Blued Rail Rule.** The rail is gun blue in both themes; theme changes the ground, never the rail's identity.

## Typography

**Display Font:** Archivo Variable at 112% width (with ui-sans-serif, system-ui)
**Body Font:** Archivo Variable at normal width
**Label/Mono Font:** Archivo Variable at 76% width, uppercase (the stamp)

**Character:** One grotesque family stretched across its width axis, like the same steel drawn out wide for names and struck narrow for maker's marks. Weights sit between the usual steps (420, 540, 560, 580, 620, 640) for a slightly firm, engineered colour.

### Hierarchy
- **Display** (620, 26px/32px, wide): the drop-field call to action and the track name heading Results. One per screen at most.
- **Title** (640, 20px/26px, wide): screen titles in the header, the staged-files heading, empty states, dialog titles.
- **Body** (420, 14px/20px): default text; item names step up to 540–620 at 14–14.5px. Prose blocks cap at 56ch.
- **Body Small** (420, 12.5px/17px): metadata lines, help text, ETA and stage readouts, footnotes.
- **Label** (560, 13–13.5px): button and control text; 15px on large buttons.
- **Stamp** (640, 11px/14px, 76% width, +0.085em, uppercase): section headings (Split into, Queue, Separated, settings groups), the Stems and Quality row labels of the preset picker, table column heads, stem names under the split preview, in lanes (placeholder lanes included) and the split fan, S/M toggles, the Default tag.
- **Figures** (tabular numerals): every time, size, count, dB value, version and step number.

### Named Rules
**The Stamp Rule.** Stamped caps name a section, a column or a stem; they never sit above a headline as a decorative kicker.

**The Tabular Rule.** Any number that changes or lines up with another number is set in tabular figures.

## Layout

A two-column window: a 208px rail (collapsing to a 60px icon rail below 900px) and a content column topped by a 56px header holding the screen title and the engine pill. Screen content sits in a centred column up to 1240px wide with 32px side gutters (20px below 900px), 24px top and 48px bottom padding, and 28px between sections. Results uses a fixed list column beside a full-height mixer.

The Separate screen opens with input beside output: the drop field and the preset picker side by side (`minmax(0,1fr) minmax(0,1.08fr)`, 20px gap, stacking to one column below 1100px). Then a hairline-ruled action strip with the output-folder chip, the format and the primary Separate action, then the queue. Settings uses a 260px label column and a control column, collapsing to one column below 760px. The mixer grid is a 212px key column, a fluid waveform column and a 116px action column, at 76px per lane.

Spacing runs on a 4px base with frequent half steps (10px, 14px); 12px and 20px are the commonest internal gaps.

## Elevation & Depth

Flat by default. Depth comes from tone (sunk wells below the ground, panels above it, `panel-2` on hover) and from 1px hairlines. One shadow, **Pop**, lifts things that float over the window: dialogs, menus, tooltips and toasts. Small contact shadows sit under the switch thumb, slider thumb and checked segment so they read as movable parts.

### Shadow Vocabulary
- **Pop** (`--shadow-pop`, light `0 12px 32px -8px` + `0 2px 6px` in steel-ink at 28%/12%; dark `0 16px 40px -8px` + `0 2px 8px` at 70%/40%): floating layers only.
- **Contact** (`0 1px 2px` to `0 1px 3px`, black at 18–35%): thumbs and the checked segment.

### Named Rules
**The Float-Only Rule.** A shadow means the layer floats above the window. Cards, rows and panels in the page never carry one.

## Shapes

Gently squared corners graded by size: 2px on stem bands and swatches, 4px on segment items and lane toggles, 6px on buttons, chips, rail rows, inputs and preset tiles, 8px on cards, lists and the queue, 12px on the drop field, the preset picker and dialogs. Pills (full radius) are reserved for the engine pill, counts, switches and slider thumbs. Borders are 1px hairlines throughout; waveforms are drawn as 2px bars with 1px gaps and 1px rounding.

## Components

### Buttons
Firm, compact and quiet until they are the action.
- **Shape:** gently squared (6px); press nudges down 1px.
- **Primary:** straw fill, straw-edge border, straw-ink text, 560 weight. Large (44px, 20px padding, 15px) for the one screen action such as Separate. Disabled primary turns to raised steel with a strong hairline, not a faded straw, and drops its trailing arrow so it never points at an action that cannot run.
- **Secondary (default):** panel fill, strong hairline, ink text; hover raises to `panel-2` with an `ink-3` border.
- **Ghost:** no border, `ink-2` text; hover gets a `panel-2` wash.
- **Danger:** danger-tint fill, half-strength danger border, danger-text.
- **Sizes:** 28px small, 32px medium, 44px large, 32px and 28px square icon buttons. Icons are 16px Lucide line icons at 1.75 stroke.

### Chips
- **Engine pill:** 28px full-radius panel pill with a 7px status dot (ok ready, straw busy, breathing `ink-3` starting, danger error), the state in ink and the device in `ink-3`. Turns to danger-tint on error.
- **Counts:** full-radius tabular counts in the rail; straw for unseen results, rail-line for queued jobs.

### Cards / Containers
- **Preset picker:** a 12px-radius panel (20px/24px padding) headed by the stamp "Split into" with an "Options" disclosure (overlap and TTA) at right. It asks two questions as rows with a stamp label column. **Stems**: one tile per stem count in the engine catalogue, with the tabular count, the word "stems" and a 6px mini stem-band preview at 2px gaps. **Quality**: Fast and Best tiles, each naming the preset behind it; presets are grouped by stem count and ordered by speed, quickest Fast, slowest Best. When a count has only one preset, Best is disabled with a dashed border and "Not offered for N stems". Below the rows, the split preview at size (see Split Bar); then, under a hairline, the preset name (14.5px/620) with the Default stamp, its description, numbered pipeline steps, and a 12.5px `ink-3` facts line: model count and size, "Last run here: X for a M:SS song" taken only from this machine's job history (never estimated), and the download size when models are missing.
- **Preset tile:** 6px radius, hairline border. Checked (`data-state`): straw-edge border on straw-tint. Hover: `line-strong` border on `panel-2`. The same stems × quality rows are reused in compact form for Default preset in Settings.
- **Lists (queue, staged files, models table):** one bordered 8px panel with hairline row dividers; rows 44px (files) to ~70px (jobs). Failed jobs take a danger-tint row. The staged list runs to 268px before it scrolls. In the models table, notes sit under the model name: name 14px/580 with its role in 12.5px `ink-3` beside it, notes in 13px `ink-2` up to 62ch, filename in 12px `ink-3`.
- **Drop field:** 12px radius sunk well, 28px/24px padding, at least 260px tall; drag-over swaps to straw-edge on straw-tint. A **mix strip** sits at its foot whether or not songs are staged: an inline SVG of the unsplit song as 2px bars every 4 units in `line-strong` (`ink-3` while a drag is over), with a fade-in envelope. It is the input the picker beside it splits into colour.
- **Loading:** content that is on its way keeps its shape. Skeleton bars (2px radius, `line` and `line` at 60%) stand in for the preset picker, the models summary and four models-table rows. Results placeholder lanes carry the stem swatch and stamped name in the key column, with a 2px centre line in the stem colour at 40% breathing (staggered 120ms) until the waveforms decode.

### Inputs / Fields
- **Segmented control:** sunk trough, 3px inset, 4px items; checked item raises to `panel-2` (dark: `line`) with a contact shadow.
- **Switch:** 34×20 sunk pill with a strong hairline; on, it fills straw with a straw-ink thumb that slides on the expo ease.
- **Slider:** 3px track in strong hairline; fill in the stem's colour (ink-2 by default); 14px ink thumb ringed in ground.
- **Focus:** 2px `focus` outline at 2px offset, everywhere. Caret is `focus`.

### Navigation
The gun-blue rail: the four-band mark and wide 700-weight wordmark in a 56px top row, then 36px rows with 18px icons and 14px/540 labels. Active rows take `rail-2`, full rail ink and a straw icon; hover takes `rail-2` at 60%. A local-only reassurance and the version sit at the foot in 12px rail-ink-muted. Below 900px labels and the footer hide and rows centre their icons.

### Split Bar (signature)
One bar, four lives. As a **preview** in the preset picker it is 12px-tall bands with 3px gaps, each named with a stamp beneath; when the choice changes the gap opens over 520ms (`part`) and the bands fade in staggered 35ms. The stem tiles carry it in miniature at 6px with 2px gaps. While a job **runs** it is one continuous 8px bar on `line`, filled with `heat` and cut by 1px panel-coloured ticks at each stage boundary; cancelled fills turn `ink-3`, failed ones danger. When the job **lands** it parts into 2px-radius bands with 3px gaps: the gap opens over 520ms and each band cools from heat into its stem colour over 640ms, staggered 55ms after a 120ms delay. In **Results** the same colours become the mixer lanes.

### Split Fan
Only in the Results empty state, at 80% opacity beside the empty message: an inline SVG of one mixed waveform in `ink-3` converging to a point and fanning on hairline curves into one waveform per stem in its colour, each labelled with a 10px stamp.

### Mixer Lane
A 76px row: a 212px key (2px-radius swatch, stamped stem name, S and M toggles at 26×22, a stem-coloured volume slider with a tabular dB readout), the waveform on `lane`, and a draggable file-size handle with a reveal button. Solo-on is straw; mute-on is solid `ink-3` with ground text; an inaudible lane drops to 30% opacity.

### Motion
State changes are 150ms ease-out. Entrances use `cubic-bezier(0.16, 1, 0.3, 1)`: rows enter from 4px above in 200ms, dialogs rise 8px and settle in 220ms over a 160ms overlay fade. Loops are only for state: the engine dot breathes at 1.6s while starting, as do placeholder lanes while waveforms decode, and an indeterminate 1.2s sweep runs while a model loads. Reduced motion collapses all of it to 1ms.

## Do's and Don'ts

### Do:
- **Do** spend straw only on the primary action, the current selection and the solo state.
- **Do** colour stems with `stemColor()` and order them vocals, drums, bass, guitar, piano, other.
- **Do** set every changing or aligned number in tabular figures.
- **Do** use the stamp (11px, 76% width, uppercase) for section names, column heads and stem names.
- **Do** separate surfaces with 1px hairlines and tonal steps; keep the 2/4/6/8/12px radius ladder.
- **Do** keep the rail gun blue in both themes.

### Don't:
- **Don't** add textures, glows, metal gradients or skeuomorphic knobs; levels are sliders.
- **Don't** introduce a second accent colour or use a stem colour for non-stem UI.
- **Don't** put shadows on in-page cards, rows or panels; Pop is for floating layers only.
- **Don't** place a stamp above a headline as a kicker or eyebrow.
- **Don't** put white text on straw; text on straw is straw-ink.
