# Pictures of a system, drawn from data — a model, views, extractors and a renderer that need no LLM

Today a picture of where a system runs (the general layer of the design system) is drawn by hand: its contents are kept in a report file by hand, and Claude builds it in Figma one call at a time, placing every box and every arrow, which go stale the moment a box changes size. This plan makes such a picture a function of data. A **system model**, one per project and shared by all its pictures, is merged from fragments, each written by one writer (an extractor or a person) and each fact saying where it was read. A **view** per picture picks what to draw from the model and carries the picture's own text. A **renderer** turns a view and the model into a scene, lays it out with ELK and draws it from the design system's published components, through a Figma plugin that needs no LLM, or as a script for Claude's Figma connector when a session must draw. **Extractors** replace hand-written facts one kind at a time, chosen by counting which hand facts the pictures lean on. The NestJS pipeline (`src/core/nest/`), the viewer and the speech pipeline are left alone. **This file is temporary.** When the last box is ticked it is deleted, and what survives it is [`docs/system-pictures.md`](../system-pictures.md) (the format, the commands, what each extractor reads) and [`decisions/system-pictures.md`](../decisions/system-pictures.md) (why this shape). Anything durable written here is in the wrong place.

Decided before drafting (the user, 2026-12-11): **the model is not tied to any picture.** It holds more than any one picture draws (images, profiles, health checks, what is behind a box), and a picture is a selection from it. **Facts are fetched, not made up**: what an extractor can read is read, and what a person or Claude writes is marked as theirs and listed, so the next extractor is the one that removes the most of it. **Pictures are first built with Claude and the extractors that exist**; extractors follow once a picture looks right.

| Document | Why it matters here |
|---|---|
| [nestjs-visualizations.md](../nestjs-visualizations.md#the-general-layer) | **The components this renderer draws with**, the rules a report's picture is built by (one goal, a state per kind of thing) and the traps of the plugin interface. The renderer must keep every rule there |
| [plans/nestjs-visualizations.md, phase 7](nestjs-visualizations.md#phase-7--draw-where-a-system-runs-and-report-on-work-as-it-lands-) | **The box "Build them in code" that this plan carries out**, and the decision on where report pictures live: the target's `.shchn/`, drawn in a private file that takes the design file as a published library |
| [`src/core/nest/scene.ts`](../../src/core/nest/scene.ts), [`tools/lib/nestFigmaRuntime.js`](../../tools/lib/nestFigmaRuntime.js) | **The pattern this follows**: a model, a mapping to a scene that knows nothing of Figma, and a runtime that builds the scene in Figma by name |
| [`tools/nest-extract.cjs`](../../tools/nest-extract.cjs) | **The first extractor of this kind**: it asks Nest itself rather than reading code. The Compose extractor asks Docker the same way |
| The project's private notes (a separate, private repository) | **The first real report and what it showed.** This repository is public, so this plan names no target project |

## Status

| | # | Phase | Status |
|---|---|---|---|
| ✅ | 1 | The format: model fragments, views, a check | **Done 2026-12-11**: the model, the merge, the view and the check; the invented Shop and 17 tests; the first real report moved onto it |
| ✅ | 2 | The renderer: scene, placement, layout, Figma, through the connector | **Done 2026-12-11**: the first real report drawn from its data beside the hand-drawn one, with the hand frame's columns as its placement, decided once and kept in the view; every size measured in Figma; rules 6 and 7 kept; lines routed through the gaps |
| 🟢 | 3 | The plugin: draw with no LLM | **Built 2026-12-11**: the plugin, and the local server that lays out and writes back where a picture is drawn, its routes tried with curl. Left: importing it in Figma's desktop app (the user's) and a first draw with it |
| ✅ | 4 | The first extractors: Compose and proxy routes | **Done 2026-12-11**: on the first real report, **0 of 103 facts extracted before, 33 of 105 after**; the picture unchanged. States are now the largest part of the backlog, so phase 5 is next |
| ⬜ | 5 | Evidence from a rehearsal: states and calls that were seen | Not started, gated on 4 |
| ⬜ | 6 | The next extractors, by the backlog | Not started, gated on 5 |
| ✅ | 7 | A report's plan, drawn from the plan | **Done 2026-12-11**: the plan extractor and the Plan strip; the first real report redrawn with it beside its hand-drawn frame, the same bars to a pixel's rounding |
| 🟢 | 8 | A report pinned: the state it was in, redrawn with today's renderer | **Built 2026-12-11**: `as_of` with each source's commit, extraction at those commits, the lock, evidence captured into files. Left: the first real report pins itself when its phase lands |
| ✅ | 9 | One scene, several outputs: an SVG, a teaser image, the post's text | **Done 2026-12-11**: the picture as one standalone SVG and PNG with no Figma, the same bytes every run, the first real report's matching its Figma frame; a plan's names. The scene as JSON, which the progress page draws from; the teaser card (card B) as PNG. The post's text is the site's. The progress site's template and bundle are the sharing work's |
| 🟢 | 10 | The checks on a request's path, drawn from data | **Built 2026-12-22**: the model's kinds and the mapping for checks, rules, transforms, senders and outcomes, the new zones, the read line and the chips' legend, in Figma and the SVG; a body-only image and project defaults. The runtime drew a private picture from the published library. Left: a check's rules inside a Step zone from data |

**Sequencing.** The format comes first because every other phase reads it. The renderer comes before the extractors so that a picture can be reproduced from hand-written data before any of it is extracted: that proves the format holds everything a picture needs. Phases 2 and 4 are independent once 1 is done.

## Phase 1 — The format: model fragments, views, a check ✅

A project's `.shchn/` gains `model/`, a folder of fragments merged by id, and `views/`, a file per picture. Each fragment has one writer; an extractor rewrites its own file and never another's.

- [x] **The model's format and its reader**, `src/core/system/model.ts`, 2026-12-11: elements (host, zone, service, store, external system) with `in`, `title`, kind-specific fields and free properties; relations (calls, starts after, stands in for, runs, reads, writes); states with their note and proof. Every fact keeps its writer and where it was read. Errors name their place, as the Nest model's do
- [x] **The fragments merged**, 2026-12-11: by id; a property two writers give differently is an error, unless the hand fragment overrides it and says why
- [x] **The view's format**, `src/core/system/view.ts`, 2026-12-11: the frame's text (eyebrow, title, goal, summary, source), what to show (an element with all it holds), what to hide, which relations, layout hints, and where it is drawn
- [x] **The check**, `src/core/system/check.ts` and `npm run system -- check <project>`, 2026-12-11: every id resolves; every drawn fact has a source; a state names its proof; titles start with a capital letter; and the **backlog**: the drawn facts only a hand fragment gives, counted by kind
- [x] **An invented example**, 2026-12-11, the Shop's installation, in `examples/system/shop/`: a hand fragment, a Compose fragment and a view (66 facts, 22 extracted), and 17 tests in `test/system.test.ts`, two of them seen to fail with their fix taken out
- [x] ⚠️ **The model's order decided the layout**, and moving a fact from the hand fragment to an extractor moved it. Elements now go in the hand fragment's order, relations in their ends' order, whoever gave them
- [x] **The first real report moved onto it**, 2026-12-11, in its own project: its report file split into a hand fragment and a view. The check passes: **103 facts drawn, 0 extracted**. By kind: 25 states, 15 variants, 14 elements, 14 titles, 12 containments, 13 relations, 10 technologies

## Phase 2 — The renderer: scene, placement, layout, Figma, through the connector ✅

A view and the model become a scene: which component draws each element, with which variant, text, logo and tags, which containers hold which boxes, and which edges join them. ⚠️ Planned with ELK placing the boxes; where they go is now the view's placement, decided once per picture (the box below), and ELK only drafts. Box sizes come from Figma itself, so the layout never guesses a text's width.

- [x] **The mapping**, `src/core/system/scene.ts`, 2026-12-11: element kinds to Host, Zone, Service, Store and External system; a state and its note to Tags in Badges; relations to Edge kinds, planned ones dashed, a stand-in line without an arrowhead and with its label; the Legend from what is on the picture; the Report frame's text from the view
- [x] **The layout**, `src/core/system/layout.ts`, 2026-12-11: ELK layered, nested containers, orthogonal routes, from measured sizes; layout hints for what goes below the rest
  - [x] ⚠️ **A layer constraint (`LAST`) routed a box's lines around the whole picture.** `first` and `last` now turn the box's edges around for ELK instead, and the routes back afterwards: the box lands after what it calls, with straight lines
  - [x] ℹ️ ELK gives an edge's points relative to the container it names (`container`), not to the root: they are shifted by that container's place
- [x] **The Figma runtime**, `tools/figma/systemRuntime.js`, 2026-12-11, in two passes: *measure* builds each box once and returns its size, *draw* builds the picture at the laid-out places, edges along ELK's routes, inside the Report frame, replacing the frame the view names. Components are imported by key from the library's index, so it works in any file that uses the published library
- [x] **The library's index**, `tools/figma/library.json`, 2026-12-11: each component's key, read from the design file by `tools/figma/libraryIndex.js`
  - [x] Its command, 2026-12-11: `npm run system -- library` prints the script, and the plugin's "Index the library" button writes `library.json` itself
- [x] **The command**, 2026-12-11: `npm run system -- scene` prints the scene; `draw --measure` the measure script; `draw --measures <file> [--replace [<id>] | --beside <id>]` lays it out and prints the draw script (23,700 characters for the first report)
- [x] **The first real report drawn from its data**, 2026-12-11, beside the hand-drawn one. Every size measured matched the hand-drawn boxes to the pixel. The layout differs: ELK puts the watcher before TLS, the backups above the network and the operator's command on the right
  - [x] ⚠️ **A Badges slot given one Tag is drawn at its empty size (16 px)**, though the API reports the right width: single tags showed two letters. Turning `Show badges` off and on lays the slot out again
  - [x] ⚠️ **Setting a text property drops its list formatting**: the summary lost its bullets. The runtime sets the list again on the property's text node
  - [x] ⚠️ **An emptied Content slot keeps its padding** (16 on three sides, none on top): a container's insets are measured from the slot's own padding, not from where the slot sits
- [x] **Rules 6 and 7 for a picture**, 2026-12-11 (the user's, from the first real report's hand-drawn frame): the legend in a band of its own under the picture, set apart by a rule, and never part of the layout; each column of the flow lined up on its leading edge (`elk.alignment`), and a box set below starting at its column's edge, its line down from its box's middle. Redrawn beside the hand-drawn frame, 160 px to its right, replacing only the generated one
  - [x] ⚠️ **Aligning every box pulled a box loose on the host across it** (the backups, with a line from the operator's command across the machine). Only the flow's boxes are aligned: those in a zone or at the top level
  - [x] ℹ️ Compared with the hand-drawn frame: a planned service's state and note are two Tags ("Planned", then the phase) where the hand drew one, which is the rule (a note is a second Tag), so it stays. Where ELK put the boxes differed from the hand (the watcher before the entry, a one-shot service in the wrong column, a store far from what writes it): see the next box
- [x] **Where the boxes go: a placement decided once per picture, by Claude or a person, kept in the view**, 2026-12-11 (the user's: automatic placement never looked as good as the hand-drawn one). `layout.columns` per container, `layout.below` as a map; the check fails on a box left out; ELK only drafts a picture with no placement, and says so. The rules are the docs' "Placing the boxes", read by the command, kept nowhere else
  - [x] **`npm run system -- place <project> <view>`** prints the brief (the rules, the boxes, the lines, the placement there is); **`--write <file>`** checks the answer and writes it into the view, keeping its comments. The first real report's placement, its hand-drawn frame's own columns, went in through it; a placement missing a box was refused with five errors
  - [x] **Positions and lines from the placement**: 40 px between columns, 80 beside a zone, 28 within one, each column centred on its row; lines through the gaps, straight across a shared row (20 px of it at least), straight down a column, backwards from the left side; a line under a box reported. The first real report redrawn beside its hand-drawn frame: its columns, and its lines, but for the measured paddings (2 px left, 14 px less at the top of the machine) and 28 px between Ops and the backups where the hand frame has 48
  - [x] ⚠️ **Writing a YAML document back reflowed the whole view** (`[ laptop, payments ]`, columns broken over many lines): it is written with no line folding and no padding inside brackets
  - [x] ⚠️ **A straight line through an 8 px shared row grazed both boxes' corners**: a line runs straight across only where the two share 20 px of a row
- [x] **A state's colour is its step**, 2026-12-11 (the user's, after seeing it drawn by hand: "Yes, switch on"): the Tag's Step variant (Not yet amber, Proved plain, Real blue) from each kind's scale (`stepOf` in the model, shared by the scene and the check), never real on a rehearsal host, a note plain, connections uncoloured; legend rows for the steps on the picture. The view's `states: steps` is the default, `plain` opts out. The first real report redrawn with it beside its hand-drawn frame: the same three amber Tags and the same two legend rows
  - [x] ⚠️ **The Not yet chip was 2 px taller than the plain one**: boxes measured with plain Tags were laid out 2 px short. The draw pass now warns when a box comes out at another size than it was laid out at, and that warning found a library bug (the Tag counted its stroke in its size), fixed the same day; measured again, every box is 59 px whatever its step
- [x] **A host's operating system as its logo**, 2026-12-11 (the user's): a host's `os` fact (macos, linux, ubuntu, debian) picks its Logo, as `tech` does for the other kinds; the first real report's machine shows the Apple mark
- [x] **An engine around the network**, 2026-12-11 (the user's, after approving a hand-drawn frame): a zone of type `engine` is the Zone's Engine variant, named with its `platform`, which is captured from the engine as evidence (`docker version`); a container that only wraps another takes its own sides out of the gap beside it, so the machine is no wider for it (44 px there, the hand-drawn frame's 48 counting the padding without the border); a line's label sits between the borders it crosses. The first real report redrawn with it

## Phase 3 — The plugin: draw with no LLM 🟢

The same runtime, inside a development plugin of Figma's desktop app. ⚠️ Planned with ELK in the plugin's window; built with the layout on the local server instead, which already runs ELK in Node, so the window is a page of plain HTML. One click measures, lays out and draws, with no limit on the script's size.

- [x] **The plugin**, 2026-12-11: `npm run system -- plugin` builds `out/figma-plugin/` from the runtime (main code), `libraryIndex.js` (its "Index the library" button) and `tools/figma/plugin/ui.html`, allowed to reach the local server and nothing else
- [x] **`npm run system -- serve <project>`**, 2026-12-11: the views, the measure pass's input, the layout from the measures, and `drawn.frame` written back into the view with its comments kept; every route tried with curl on a copy of the Shop
- [ ] **Imported once in Figma's desktop app, and run on the first real report**: one click redraws it from its files. The import is the user's

## Phase 4 — The first extractors: Compose and proxy routes ✅

- [x] **Compose**, 2026-12-11 (`tools/lib/extract/compose.ts`): asks Docker (`docker compose config --no-interpolate --format json`) and writes services, the networks they share, named volumes, profiles, one-shot services, health checks, published ports, start order and the technology an image names
- [x] **Proxy routes**, 2026-12-11 (`tools/lib/extract/proxy.ts`): reads an nginx configuration or template and writes a call per upstream, with its locations; the template's placeholders come from the project's settings
  - [x] ⚠️ **`docker compose config --profiles` fails on a file with a required variable unset**; `--profile '*'` reads every profile
- [x] **The first real report's backlog measured before and after**, 2026-12-11: 103 facts drawn, none extracted → 105 drawn (the emulator's kind override and one more relation), 33 extracted: 10 elements, 9 containments, 8 variants, 2 technologies, 2 calls, the network. Left by hand, most first: 25 states, 14 titles, 8 calls, 8 technologies

## Phase 5 — Evidence from a rehearsal: states and calls that were seen ⬜

🔑 **A state is only as strong as its proof, and the strongest proof is a run.** A rehearsal that passes says which parts it exercised; the connections open between its containers say which part calls which, including calls no configuration file states (an address kept in a database row, for one).

- [ ] **The evidence format**: a file the target's own check writes, with each step, whether it passed, and what it exercised
- [ ] **The calls seen**: during a rehearsal, read each container's open connections and map the far ends to services
- [ ] **States and calls from the evidence**, written as a fragment, each pointing at its step

## Phase 6 — The next extractors, by the backlog ⬜

- [ ] Run the check on every picture and rank the hand facts by kind. Likely candidates: a Dockerfile's base image and packages (the technology behind a box), the operator's script (what it runs, what it writes), Terraform and Helm (real hosts), the plan's checklist (what is planned for which phase)

---

## Phase 7 — A report's plan, drawn from the plan ✅

The user's, 2026-12-11, after the hand-drawn report gained a plan strip: the generated one must draw it from data. The library gained the Plan strip (in the Report frame, behind Show plan), the Plan step and the Plan key item.

- [x] **The plan extractor**, `tools/lib/extract/plan.ts`, 2026-12-11: a Markdown plan's status table (order, a mark per status) and size table (a number or a range, its middle); phases with a size only, grouped by their number; **shares written, never sizes**; tested on the Shop's invented plan
- [x] **The plan in another repository**, 2026-12-11: named by a source whose path, and the plan's, are in `.shchn/local.yaml`, which is not committed
- [x] **The strip in the scene and the layout**, `src/core/system/plan.ts`, 2026-12-11: the report's phase in the report's status, the count, the key; bars by share, none under 26 px, the gaps kept, rounded on the running total; the strip's inset measured from the library
- [x] **The runtime draws it**, 2026-12-11: the nested Plan's text, a group frame of Plan steps per number, each its width, and the key; the library's index gained the three components and the Docker logo
- [x] **The first real report redrawn with it**, 2026-12-11, beside its hand-drawn frame: the same title, count, marker, groups, labels and key; each bar within a pixel, the frame being 5 px wider

## Phase 8 — A report pinned: the state it was in, redrawn with today's renderer 🟢

The user's, 2026-12-11: pictures must be redrawable with future layouts and even gain new elements, yet show each phase's status as it was then. Designed and built the same day ([the decision](../decisions/system-pictures.md)).

- [x] **`as_of` with commits**, 2026-12-11: a date alone follows HEAD; `commits` names each source's commit (`self`, and each repository `local.yaml` names)
- [x] **Read at those commits by today's extractors**, `tools/lib/systemPin.ts` and `systemSources.ts`, 2026-12-11: each extractor's files unpacked from the commit by `git archive`; the hand fragment, the evidence and the plans read as committed; check, scene, draw, serve and place all read a pinned view this way
- [x] **The lock**, 2026-12-11: `locks/<view>.yaml`, the fragments and plans as read at the pin, used when the sources cannot be read, and said so
- [x] **Pinned by itself when the phase lands**, 2026-12-11: `extract` pins each done report that still follows HEAD; `pin` does it by hand; a pin refuses what is not committed
- [x] **Evidence captured into files**, 2026-12-11: `capture` runs the commands `config.yaml` lists and keeps each answer in `evidence/`; `extract` turns them into a fragment
- [x] **Tested**, 2026-12-11, on the Shop in repositories of its own, its plan in another: a pinned report keeps its plan's statuses, its titles and its evidence after all three move; it falls back to its lock when the plan's repository is gone; the tests went red with the pin ignored
- [ ] **The first real report pins itself** when its phase is merged: its status set to done, then `extract`

## Phase 9 — One scene, several outputs: an SVG, a teaser image, the post's text ✅

The user's direction, 2026-12-11: everything a report is shown in (the Figma picture, the parts of the progress page, a teaser image for the team's chat) is built by script from the same source, with as little LLM as possible and the same bytes every time. One scene, several outputs; the pinned state holds for every one.

- [x] **The scene as one standalone SVG**, `src/core/system/svg.ts`, 2026-12-11: the same placement, tokens (`svgTheme.ts`, the Light mode of the library's Color collection) and component insides as the Figma picture, the plan strip and the legend included; text measured by HarfBuzz with the same fonts; fonts embedded as WOFF2 subsets, icons and logos inline (`tools/figma/assets.json`, cut from the library's exported frames), nothing loaded from outside. `npm run system -- svg`. The first real report's SVG is 1485×1406 like its Figma frame, and drawn by resvg it is the Figma frame to a pixel or two
- [x] **Sizes from Figma, kept with the view**, 2026-12-11: the measure pass writes `measures/<view>.json` (the plugin's draw and `draw --measures`); the SVG refuses a view never measured. Text metrics for a view never measured are not built
- [x] **The same bytes every run**, 2026-12-11: the SVG and its PNG (resvg, the same font subsets) built twice and compared, in the tests and on the first real report
- [x] **The scene as JSON for a page that draws it**, 2026-12-11 (the user's: the page draws each picture itself, with an exporter of its own): `npm run system -- web`, `sceneJsonOf`, schema `shchn.scene/1` agreed with the progress site: placed boxes and routed lines, the strip's shares, every fact with its writer, source and commit, the icons it uses; the same bytes twice, a pinned report with its commits
- [x] **The teaser card**, `src/core/system/card.ts`, 2026-12-11 (the user picked card B: "it will suite to more cases without adaptation"; its type sized for a phone): 1200 px wide, nothing under 35 px; the eyebrow and status chip, the title, a stepper of the plan's groups by share (least 49 px), the parts in at most six rows from the view's `card:` list, each in its weakest part's state, a note under it; where it runs with its logos. The first real report's card matches the user's sketch, the stepper to the pixel
- [x] **The teaser as PNG**, `teaserOf` and `npm run system -- teaser`, 2026-12-11: the card's SVG rendered by resvg, 2400 px wide at the default scale, the same bytes every run; no browser, no Figma, no LLM
- [x] ⚠️ **The post's text is the progress site's**, 2026-12-11: written here first, then taken out, since the site's own `post.ts` builds it; the user's ruling the same day, no next steps in it: the phase, its status, what it built, the link
- [x] **Names in a plan file** for the page, 2026-12-11: the plan's title, its groups' names and each phase's name, all optional; read from the plan's own words only with `names: plan`; a hand file, `plans/<id>.names.yaml`, wins, and names nothing the plan lacks
- [x] **The interface with the progress site**, agreed with the session that builds it, 2026-12-11: `sceneSvg` (pure), `svgOf` and `teaserOf` with what `dataFor` returns; fonts embedded as subsets; names written here; one writer per file; the post's text is the site's

## Phase 10 — The checks on a request's path, drawn from data 🟢

Agreed with the user on 2026-12-22, with the components (the design plan's phase 7, *The checks on a request's path*). A picture of a system's protections draws who sends requests, the checks each request passes, what each does to it and where it ends; until now the model had a kind for none of them, and a private project's pictures were composed by hand. The example is the Shop: an edge in front of it with its rules, a cart guard on its server, a shopper and a bot.

- [x] **The model**: zone types `edge`, `service`, `script` and `step`; store type `list`; a `role: sender` (an outside system that sends requests) as an Actor, `actor: person | bot` and `threat: true`; a `role: check` as a Check, its chip from `does` and its text from `stops`; a Rule for a check with `lets_through` where the view says `checks: rows`; a service with `adds` and no role as a Transform; a kind `outcome`, `type: refused | redirected`
- [x] **The scene, the SVG and the runtime** draw each, from the library's keys in `tools/figma/library.json`; every zone's logo in its top-right corner, an engine's included
- [x] **A `reads` relation is the Read line** (the user's call: a read is not a call), in Figma, the SVG and the scene's JSON
- [x] **The legend** gains a row per chip word on the picture, its meaning from the view's `legend`, and one for the Read line
- [x] **A zone whose name repeats its kind shows the kind alone** (`Show name` off)
- [x] **The `cloudflare` extractor writes its zone as `type: edge`**
- [x] **The runtime sees a hidden slot**: the connector skips invisible instance children, so a box with Show badges off had "no slot Badges"; the runtime turns that off
- [x] **A body-only image**: `svg` and `png` without the frame's text, and the text printed for the page that carries the picture
- [x] **Project-level defaults** in `config.yaml`: `direction`, and whether the frame's text goes in the image
- [x] Tested on the Shop behind an edge (invented), 9 tests; `npm test` and `npm run typecheck` green. The runtime also drew a real picture from the published library once, in its private file, and the drawing was removed
- [ ] Later: a phase's rules drawn inside a Zone of kind Step, from the check they are part of

## Decisions this forces

**Where the model's history lives.** The model holds what is true now; git holds what was true. A report on a finished phase is pinned to the commits it reports on: built in phase 8.

**The plugin is a development plugin.** It runs in Figma's desktop app for whoever imported it. Publishing it privately needs the Organization plan, and publishing it publicly makes it everyone's to install; decide when someone besides the author draws.

## Deliberately out of scope

**Drawing NestJS applications this way.** They have their own model, mapping and viewer, and a process box opens into them later. **Editing the model from the picture.** Pictures are read-only. **The web viewer for these pictures.** The scene is platform-neutral so that one can follow, but this plan draws in Figma only.
