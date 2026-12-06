# NestJS visualizations: decisions

Why the NestJS views are built the way they are. Newest first; an entry is not edited after it is written, a later one replaces it. What the views are and how to use them is in [nestjs-visualizations.md](../nestjs-visualizations.md).

## 2026-12-07: React Flow draws the picture and ELK places it, on a second page of the web app

**Decided** by the author, on a recommendation backed by measurements: the viewer is a page of shchn's own web app (`nest.html`, beside `index.html`), its canvas is React Flow 13 (`@xyflow/react`), and its layout engine is ELK (`elkjs`).

**Why React Flow.** Its nodes are ordinary React components, so the design system is built once as components with the names and properties it has in Figma, and CSS draws them from the same tokens. Nesting, pan, zoom, fit and a minimap come with it. An application is shown folded, so at most a few hundred cards are on screen and a renderer built for speed alone buys nothing.

**Why ELK.** On a real application's module map it crossed fewer edges than dagre and made a shorter picture, at the same speed. It routes edges at right angles around the cards, which dagre does not, and it takes ports, which the request view's link to a route will need.

**Why a second page, not a second app.** The viewer shares React, the model and the mapping with what is here. A separate page keeps React Flow and ELK out of the first page's bundle and gives the viewer a stricter content security policy: it holds no keys and calls no API.

**What was measured**, on a production build, with an application of about 80 modules, 190 routes, 140 providers and 300 imports:

| | |
|---|---|
| First picture: the map of folded modules | placed in about 0.4 s, which includes starting the engine; drawn in 20 ms |
| Unfolding one module | placed in 130 to 220 ms, drawn in about 17 ms, at rest about 0.45 s after the click, of which 0.28 s is the move itself, at 64 frames a second |
| Everything unfolded at once: 420 cards, about 480 edges | placed in about 0.5 s, drawn in about 60 ms, 46 frames a second during the move |
| What the page costs | 286 kB of script (99 kB gzipped) and ELK's 1.6 MB worker, loaded by this page only |

The frame rate while panning and zooming could not be measured by a script; the page shows it after each move of the view.

**What was ruled out, and by what.**

- **Our own SVG renderer**, as the entity diagram has: not tried. It would give full control, and pan, zoom, culling and selection would all be ours to build. React Flow met every demand in the trial, so there was nothing for it to win.
- **dagre**, already a dependency: as fast, but more crossings, no routing around cards, no ports.
- **Canvas and WebGL libraries** (Cytoscape.js, Sigma, G6, PixiJS): their speed matters in the thousands of nodes, and the design system would have to be drawn again outside HTML and CSS.
- **tldraw**: its licence is its own, not an open-source one.

**What it costs us.**

- ELK is licensed EPL-2.0 (or GPL-3.0), not MIT. Depending on it does not change shchn's licence, but it is the first dependency here that is not permissive.
- React Flow's own examples for moving cards to a new layout and for expand and collapse are paid. Ours are written here: one render per change, and the browser slides each card from where it was (`NestView.tsx`).
- Moving the cards through React, a state change per frame, cost 15 ms a frame and halved the frame rate. That was tried first and replaced.

## 2026-12-06: an application is shown folded, and Figma is for the design system only

**Decided** by the author, after the largest application was read into a model: nobody needs the whole picture with all its detail, so an application opens folded and unfolds on demand, on the principle of C4's levels of detail but with our own look. Real applications are shown by a viewer; Figma holds the design system and its invented examples.

**Why.** A whole application does not fit one picture: everything unfolded is about 17,000 by 11,000 pixels. And the design file is public, while an application's names are not.

**What follows.** Layout is done module by module, which the next entry makes possible. An import that a longer path already implies is left off the map: more than half of them are, and hiding them removed over nine edge crossings in ten.

## 2026-12-06: a provider of another module is drawn as a reference, inside the module that injects it

**Decided** by the author, on a draft in Figma: the injecting module shows a `Provider reference` that names the module the provider comes from. The alternative was a line from one module into another.

**Why.** Lines across modules ran over the cards between them, and their number grows with the application. With references, no injection edge leaves its module and a line between modules always means an import.

**What follows.** A folded module hides its inside whole, with no edge to re-attach, and a module's inside can be laid out on its own.

## 2026-12-06: a target application's model stays in its own project

**Decided** by the author: the tool is run from the application's project, which keeps its models in a `.shchn/` folder beside its `nest-cli.json`.

**Why.** This repository and the design file are public. Nothing about a private application, its name, its structure or what was found in it, goes into either. The examples here are invented.

## 2026-12-06: the design system is made in Figma

**Decided** by the author, for Figma's components and variants: every concept has several forms, and a design system for the whole of NestJS will be worked on in detail. Figma lets Claude write to a file only on a Professional plan and through an account with a Full seat.
