---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/features"]
---

# Auxiox Split app UI

Scope: the whole app window (Separate, Results, Models, Settings, first-run onboarding, engine states). Mode: Operate.

Audience and job: producers/remixers and DJs, 1–3 tracks a session, beside a DAW. Separate in one drag + one click; audition stems and drag them into a session. Auditioning results is the moment that must feel best.

Constraints: runs against a typed mock engine in a browser for now (Tauri + Python engine later, same API contract). Must not feel like an intimidating pro tool, a generic SaaS dashboard, or a consumer toy. No invented benchmarks, SDR scores or licenses; demo audio and tracks are synthesized and labelled as such.

Memorable moment: a job's progress bar splitting into its stem bands, which then become the Results mixer's lanes.

## Direction contract

THESIS: Separation made visible as tempering. Each stem takes its colour from the steel-tempering scale, and the job bar that heated through the stages splits into those bands when it lands. Refuses the category default: a neutral-grey DAW clone with one blue accent and rainbow waveforms.

OWN-WORLD: Blackened-steel ground (cool blue-black) under a gun-blue rail that stays blued in both themes; light theme is planished steel. Straw (pale temper yellow) is the only action/selection colour. Stems: vocals dark straw, drums bronze, bass deep temper-blue, guitar peacock purple, piano light temper-blue, other steel grey. Archivo variable: UI at normal width; labels as condensed stamped caps like a maker's mark; tabular figures for time and size. No textures, glows, metal gradients, or knobs.

STORY: The visitor understands that the song is split on this machine, believes the stage and ETA readout, auditions every stem against the original, and drags the keepers out.

FIRST VIEWPORT: Separate screen at 1280×800. Gun-blue rail (wordmark, four screens, "Local · offline" footer) at left; a slim header carries the screen title and the engine pill at right. The drop field takes the top ~40% of the content. A row of five preset cards follows, each showing its stems as a mini split bar. The output-folder chip and format sit at the bottom left, the straw "Separate" button at bottom right, and the queue is below. Signature interaction: the split bar (preset preview → running fill → split bands → Results lanes).

FORM: Tempered Steel, candidate 7 of 7 on the grounded list (the forge, the literal reading of the name), degraded roll with no challengers. seed:12d062da9c49afe2

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
