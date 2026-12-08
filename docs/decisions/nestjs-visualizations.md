# NestJS visualizations: decisions

Why the NestJS views are built the way they are. Newest first; an entry is not edited after it is written, a later one replaces it. What the views are and how to use them is in [nestjs-visualizations.md](../nestjs-visualizations.md).

## 2026-12-08: edges are drawn in pieces, cards are drawn without their contents far out, and the picture is a layer only while it is small on screen

**Changed** after the author found that panning and zooming an application of the design size lagged too much to use, worst with every module unfolded. React Flow and ELK stay: the time went into how the browser painted the picture, not into the renderer.

**What was wrong.** In the author's Chrome on a 2019 Intel laptop (its built-in Intel UHD 630 GPU), a Retina screen at a pixel ratio of 2 and a 1792 × 1008 window, with everything unfolded (420 cards, about 480 edges) and the whole of it on screen, zooming ran at 3 frames a second and panning at 4. Every step of a pan or zoom drew every card and every edge again, and two things made that dear:

- **The edges.** Each was one path as big as its whole route, and an import can run 20,000 pixels across the map. The browser draws the screen in tiles and leaves out what lies outside a tile, but a long route's bounds cover nearly every tile, so each tile worked through most of the routes. Close in, with a few cards on screen, panning ran at 21 frames a second, and at 60 with the edges hidden.
- **The whole application on screen at once** far out: hundreds of cards of small text.

Scripts, React included, took a small part of each frame, and the development server measured the same as the production build.

**What changed:**

| Change | Why |
|---|---|
| An edge is drawn as a piece per straight run and per corner, each knowing how far along the route it starts so dashes carry on (`roundedPieces`, `path.ts`) | Each piece is as big as it looks, and the browser skips those outside the tile it draws. Panning close in went from 21 frames a second to 60, and at zoom 0.4 from 14 to 32 |
| Below zoom 0.25 cards keep their boxes and colours and leave out what is in them, and lines are solid; their contents come back above 0.28 (`FAR_ZOOM`, `.is-far`) | Names there are under 3.5 pixels and can't be read, and dashes are finer than a pixel. Drawing the picture costs a fraction as much |
| While the whole picture is at most 3 screens big at the current zoom, it is a layer of its own (`will-change: transform` under `.is-layered`, `LAYER_SCREENS`). At rest the layer is dropped for two frames, so it is drawn afresh at the new scale; during a move it is dropped as soon as it grows past the limit | A pan or zoom then moves what is already drawn: everything unfolded, far out, went from 15 frames a second without a layer to 51 to 60. Past a few screens Chrome draws a layer below the screen's resolution. Compared with plain drawing, 1 % of pixels differed at 3 screens and 10 % at 7, where text was visibly soft |
| An icon is a span painted through a CSS mask of its drawing, not an inline `<svg>` (`icons.tsx`) | Everything unfolded holds about a thousand icons, and each `<svg>` was a separate piece of paint. With the picture moving as a layer, sorting those pieces (Chrome's "Layerize" step) took longer than a frame |
| React Flow's handles are `visibility: hidden`, not `opacity: 0` | A transparent handle is still painted, two per card |
| Only cards on screen are rendered while cards slide to a new layout, and every card at rest (`onlyRenderVisibleElements={moving}`) | Always on, it added and removed cards at the screen's edge on every frame of a pan, and each change drew the layer again. Always off, the slide after "Unfold all" fell to 18 frames a second, because its first frame painted all 420 cards |

**What was measured after**, the same Chrome, laptop and window, frames a second:

| | Zoom | Pan |
|---|---|---|
| Everything unfolded, all of it on screen (zoom 0.08) | 35 | 54 |
| Everything unfolded, zoom 0.22 | 30 | 26 |
| Everything unfolded, zoom 0.4 | 38 | 30 |
| Everything unfolded, zoom 1 | 59 | 60 |
| The folded map, all of it on screen (zoom 0.25) | 34 | 60 |
| The folded map, zoom 0.5 | 40 | 55 |
| The folded map, zoom 1 | 60 | 60 |

The slowest single frame in any of these was 117 ms. After zooming in close and back out, the picture at rest matched plain drawing (0.05 % of pixels differed).

[`tools/nest-frame-probe.js`](../../tools/nest-frame-probe.js) takes these numbers: it sends one wheel or drag step per frame and counts the frames that come. The 2026-12-07 entry could not measure panning and zooming by a script. Where the time went came from Chrome's own trace, and sharpness from screenshots of the same view with and without the layer, compared pixel by pixel.

**What was tried and was not enough.**

- **The picture as a layer at every size**, the first version of this change. In headless Chrome at a pixel ratio of 1 it ran at 60 frames a second and looked right; in the author's Chrome it was fast but went blurry when zoomed in, lost whole cards when zoomed out after that, and flickered while zooming, with single frames of 300 to 530 ms.
- **A layer only while the view moves**, dropped at rest: sharp at rest, but every pan and zoom started with a stall of about 300 ms while the whole picture was drawn into the new layer.
- **Edges as a few long paths in one SVG, or drawn on a canvas**: as slow, because the cost was in the length of the strokes, not the number of elements.
- **Cheaper strokes** (solid instead of dashed, `shape-rendering: optimizeSpeed`, `vector-effect: non-scaling-stroke`): some frames, far from enough.
- **No minimap, no dot background**: a few frames at most.
- **Hiding edges while the view moves**, as graph libraries such as Sigma do: smooth, but no lines while moving. Not needed after the changes above.

**What it costs.**

- Everything unfolded between zoom 0.2 and 0.4 stays at 26 to 38 frames a second: too much small text on screen for this GPU at a pixel ratio of 2, and the picture is too big there to be one sharp layer. Showing less at once is the way past it, not this engine.
- Far out, cards carry no names.
- The slide after "Unfold all" is the least smooth move, because its first frame paints all 420 cards.
- At rest every card is in the page: 420 at this size, and an application several times bigger would feel it first in memory and in the time to draw the picture once.
- The 3-screen limit is Chrome's behaviour as measured on one laptop and window; Chrome does not document it. Safari and Firefox are not measured. The unprefixed CSS mask needs Chrome 120, Safari 15.4 or Firefox 53.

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
