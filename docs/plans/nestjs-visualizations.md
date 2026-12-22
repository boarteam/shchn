# NestJS visualizations — a drawn form for every Nest concept, then our applications drawn with it

shchn draws one kind of picture today: entities and their relations, laid out with dagre in the web app. This plan gives NestJS a visual language, a drawn form for every concept in the framework, from modules and guards to queues and GraphQL resolvers, and uses it to draw our own Nest applications. It runs in the order set on 2026-12-06. First, design the core building blocks. Then choose the frontend libraries and work out how a whole application is drawn. Then turn the features our applications use into a design system. Then work through the rest of the catalogue by popularity. Finally, make the result known to the people who already use NestJS graph tools. The entity diagram and the speech pipeline are left alone: Nest views are added beside them. **This file is temporary.** When the last box is ticked it is deleted. What survives it is `docs/nestjs-visualizations.md` (the visual language and design system: what each concept looks like) and `docs/decisions/nestjs-visualizations.md` (why these libraries, this data source and this home for the views). Anything durable written here is in the wrong place.

Decided on 2026-12-09 (the user's call): **the design system is not only for NestJS.** Phase 7 adds a general layer: where a system runs, what may reach what, what keeps a dangerous action off, and how far a phased piece of work has got. A Nest application is then one level of such a picture, what a process holds when it is opened. Its first use is reporting on work as it lands.

Decided before drafting: **the drawings come before the libraries**, so a library is chosen because it can draw what was designed, and the designs are not bent to fit whatever library is easiest. The catalogue of features is the NestJS docs navigation as of 2026-12-06 (phase 0). Each feature's "visualization" is assumed to be **its mark on an application diagram**, for example a guard shown as a badge on a route. Phase 1's first box confirms or replaces that assumption.

Decided on 2026-12-06, after the largest of our applications was read into a model (the user's call): **nobody needs the whole picture with all its detail.** An application is shown folded and unfolded on demand, on the principle of C4's levels of detail but with our own look. So real applications are drawn by a dynamic viewer, chosen for performance and flexibility, and **Figma stays the place where the design system is worked on**, not where applications are drawn. A target application's data stays in its own project, in a `.shchn/` folder beside its `nest-cli.json`. This repository and the design file are public, so nothing about a private application goes into either.

| Document | Why it matters here |
|---|---|
| [`nav-items.ts` in nestjs/docs.nestjs.com](https://github.com/nestjs/docs.nestjs.com/blob/master/src/app/shared/nav/nav-items.ts) | **Where the catalogue came from.** Re-read it before phase 5, because it keeps changing: Application, Data, HTTP, Observability, Reliability, MCP and AI are all sections of their own now |
| [Request lifecycle](https://docs.nestjs.com/faq/request-lifecycle) | **The order phase 1's request view must draw**: middleware → guards → interceptors → pipes → handler → interceptors → exception filters, each bound globally, per controller or per route |
| [Devtools](https://docs.nestjs.com/devtools/overview) | **Nest already draws its own dependency graph.** What it shows and what it leaves out is the bar for phase 3, and its snapshot is one of phase 3's candidate data sources |
| [nest-graph-inspector](https://github.com/albasyir/nest-graph-inspector) and [nestjs-graph-studio](https://github.com/Isqanderm/nestjs-graph-studio) | **The closest open-source prior art** (both MIT, both active in November 2026; surveyed 2026-12-06). They extract the graph and draw it as generic node-and-line diagrams, with no visual language per concept, so they are sources of data and of library evidence, not of design. Read both before phases 2 and 3 |
| [src/web/diagramLayout.ts](../../src/web/diagramLayout.ts) | **The only diagram code in shchn today**: dagre layout, card sizes estimated from monospace text. Phase 2 decides whether Nest views build on it or replace it |
| [development.md](../development.md) | **The checks every implementation box must pass**: `npm test`, `npm run typecheck`, `npm run web:build` |
| [nestjs-visualizations.md](../nestjs-visualizations.md) (started 2026-12-06) | **The heir.** Every drawing decision lands there as it is made, not in a sweep at the end. It already holds the application model, the mapping table and how a picture is built |
| [decisions/nestjs-visualizations.md](../decisions/nestjs-visualizations.md) (started 2026-12-07) | **The reasoning** behind React Flow and ELK, folding, references and where models live, with what was measured. Read it before reopening any of them |
| The project's private notes (a separate, private repository; not linked from here) | **Where everything about real applications lives**: which ones are the references, their sizes, what extraction found in them, and which features each uses. This repository and the design file are public, so this plan names and describes none of them |

## Status

| | # | Phase | Status |
|---|---|---|---|
| ✅ | 0 | Catalogue NestJS features | **Done 2026-12-06.** 138 features in 17 groups, taken from the docs navigation. The catalogue is phase 5's coverage table |
| 🟡 | 1 | Design the core building blocks | **First draft done 2026-12-06, waiting for review.** All nine blocks exist as Figma components. A picture is now built from an application model by a mapping and a builder, tried on two examples. Open: the definition of "a visualization", how an exported provider is marked, and the link between the two views |
| 🟢 | 2 | Choose the frontend libraries | **Chosen 2026-12-07: React Flow for the canvas, ELK for layout, on a second page of the web app.** Built and measured on a real application of the design size. Left: an invented application of that size, so the measurements can be repeated by anyone |
| 🟡 | 3 | Work out how a whole application is drawn | **A first viewer works, 2026-12-07**: the module map, a module's inside, a controller's routes and a route's request view, each opened by a click. Nest's own graph is the data source. Open: the reference applications, the extractor's review, the folded forms in Figma, what is hidden by default |
| ⬜ | 4 | Design the features our applications use, as a design system | Not started, gated on 3. Its inventory box can run at any time |
| ⬜ | 5 | Visualize the rest of the catalogue, by popularity | Not started, **gated on 4** |
| ⬜ | 6 | Make it known to the people who already use NestJS graph tools | Not started, gated on 5. The list of tools, and so of where the audience is, was saved 2026-12-06 |
| ⏳ | 7 | Draw where a system runs, and report on work as it lands | **Started 2026-12-09** (the user's call). About thirty components listed in six groups. **The first report's set drawn the same day**, with its tokens and an invented example, waiting for review; **the first real report drawn with it** the same day, in a private file. **2026-12-11**: rules for building a picture and a state per kind of thing, the first real report rebuilt by them, Store, External system and Stands in for changed and published. Open: the Shop's example redrawn by the rules, how proofs are drawn, a state's colour. Not in code yet |

**Sequencing.** 1 → 2 is the order on purpose: libraries chosen before the drawings exist decide the drawings. 4 must close before 5 starts. Every feature drawn before the design system's tokens and components exist will have to be redrawn once they do, and phase 5 has over a hundred of them. The inventory in phase 4 only reads code and draws nothing, so it can start any time. Phase 7 was started on 2026-12-09 at the user's direction, beside 3 and ahead of 4: the reports it serves come when the work they report on lands, so each group of its components is drawn when a report first needs it. Phases 2 and 3 were started on 2026-12-06 with phase 1 still in review, at the user's direction: the first draft and a real application's model were enough to know what a library has to draw.

## Phase 1 — Design the core building blocks 🟡

🔑 **The nine core blocks make two pictures, not one.** Modules, controllers and providers form a *structure*: what contains, exports and injects what. Middleware, guards, interceptors, pipes and exception filters form a *sequence* that one request runs through, bound globally, per controller or per route. One diagram that carries both becomes a tangle. Design two views, and the route that leads from one to the other.

- [ ] 🔴 **Settle what "a visualization" of a concept is.** It could be its mark on an application diagram, a standalone explainer of how the concept works, or both. Everything below assumes the first, and the answer changes this phase and phase 5
- [x] **Design tool chosen 2026-12-06: Figma**, for its components and variants. The drafts live in the folder [NestJS Visualizations](https://www.figma.com/files/team/1625926101989042631/folder/706404309) on BOAR TEAM, which is on the Professional plan. Figma lets Claude write to a file only on Professional and above, and only through an account with a Full seat
- [x] **Design file created 2026-12-06**: [NestJS Design System](https://www.figma.com/design/uXleHZDGwIuBGfobMzhrZl), pages Components and Examples. Tokens: 60 primitive colours, 36 semantic colours in Light and Dark modes, 13 sizes, 5 text styles. Each concept family has its own hue (module violet, controller blue, provider emerald, middleware slate, guard amber, interceptor cyan, pipe pink, exception filter red, decorator lime)
  - [x] ⚠️ **Claude's Figma connector has to be signed in with the user's work account.** The personal account has only a View seat on BOAR TEAM, and Figma then refuses to create or edit files. If writes fail again, check which account the connector reports first
- [ ] **Structure view.** Draw a module (imports, exports, global and dynamic modules), a controller with its routes, a provider in each of its four forms (class, value, factory, alias) and the injection edge. Draw them on a realistically shaped example: a module importing two others, and a controller injecting a service that injects a repository
  - [x] **First draft 2026-12-06, waiting for review**: Module (standard, global, dynamic), Controller with a routes slot, Route (five HTTP methods, with a slot for badges), Provider (class, value, factory, alias), Badge for an enhancer bound to a route or controller, Injection and Import edges. Arrows point at the thing depended on. Not drawn yet: what a module exports
  - [x] **The realistically shaped example drawn 2026-12-06**: "Built / Shop" on the Examples page, from [`examples/nestjs/shop.model.yaml`](../../examples/nestjs/shop.model.yaml). A root module importing three others, a global and a dynamic module, all four kinds of provider, a guard on a whole controller, a service injecting three things, one of them from another module
    - [x] **Decided 2026-12-06 (the user): a provider injected from another module is drawn as a reference inside the module that injects it.** The component `Provider reference` is a thin provider outline with no fill, the name in the secondary colour, and a tag naming the module the provider comes from. Two layouts were drafted, and the one with the tag on the same row was chosen. The first drawing had a line from `OrdersService` across two modules to `AuthService`, running over the controller. Now no injection edge leaves its module, lines between modules mean imports only, and one reference serves every member that injects the same provider. "Built / Shop" was rebuilt this way: 37 instances, 19 edges
    - [ ] **Mark an exported provider in its own module.** A reference names the module it points into, but nothing there shows which providers are exported. This is what is left of "what a module exports"
    - [ ] ⚠️ **A module can be both global and dynamic** (`ConfigModule.forRoot({ isGlobal: true })` is the common case), but the Module component has one Type property. Make them two properties, or decide which one wins
    - [ ] ⚠️ **Route has five methods**; Nest also has `@All`, `@Options`, `@Head` and `@Search`. Add them or decide how they are shown
- [ ] **Request view.** Draw one route's pipeline: middleware, guards, interceptors before and after the handler, pipes (including parameter pipes), the handler and exception filters. Label each step with where it was bound: global, controller or route
  - [x] **First draft 2026-12-06, waiting for review**: Step (middleware, guard, interceptor, pipe, handler, exception filter) carrying a Scope tag (global solid, controller outlined, route dotted) and a before/after note, joined by Request flow edges. The exception filter sits apart from the row, because it runs only when a step throws
- [ ] Draw custom decorators. Show parameter decorators (`@User()`) in the request view, and composed decorators (`applyDecorators`) as what they expand to
  - [x] **First draft 2026-12-06, waiting for review**: a Decorator chip with three kinds (param, composed, metadata). Not drawn yet: a param decorator inside the request view, and what a composed decorator expands to
- [ ] Draw the way between the views: from a route in the structure view to its pipeline, and back
- [x] **Pictures are built from a model, not by hand, since 2026-12-06.** An application is written as a YAML model ([`src/core/nest/model.ts`](../../src/core/nest/model.ts)). The mapping ([`src/core/nest/scene.ts`](../../src/core/nest/scene.ts)) turns it into a scene: which component, variant, text and slot for each part. `npm run nest:figma` joins the scene to a script that builds it in Figma from the components, found by name. Measured: the Cats model gives 19 instances and 8 edges and matches the hand-built example except for spacing (4 px more between steps, 8 px less between the two views); Shop gave 35 instances and 19 edges; both ran without an error or a warning. 17 tests in `test/nest.test.ts`
  - [x] ⭐ **Writing the mapping found the holes in the design.** The three open boxes under the structure view came from mapping a model that the hand-drawn example never had to face. Map each new concept before calling its drawing done
  - [x] **Columns are ordered to cut crossings, 2026-12-06**: within a column, things follow the order of whatever depends on them. It removed a crossing between a reference and a provider and left the Cats picture unchanged
  - [x] ⚠️ **The builder doesn't route edges.** It lays nodes out in rows and columns and draws each edge as one curve. An edge that skips a column crosses the cards in between: in Shop, the import `AppModule` → `DatabaseModule` runs across `OrdersModule`. Routing is a layout engine's job, so it is phase 2's: see the box there
  - [x] ~~Build pictures in a file other than the design file~~ **Dropped 2026-12-06**: real applications are not drawn in Figma any more (the decision at the top). The builder stays, for examples and for trying a new component on a model
- [ ] Start `docs/nestjs-visualizations.md` with one section per block: its mark, its edges, and what it deliberately leaves out
  - [x] **Started 2026-12-06** with what is settled: the two views, the application model, the mapping table, how a picture is built, and what is not drawn yet. The sections per block wait for the review

## Phase 2 — Choose the frontend libraries 🟢

This phase makes choices, so its outcome is recorded in the decision log, not here. The web app today is React 19 and Vite 8, with dagre for layout and plain SVG and HTML for drawing. The criteria are the user's: **performance and flexibility**.

🔑 **Folding changes what performance means.** The viewer never shows a whole application at full detail, so the load is not the application's size but what is open at once. The default view of an application of the size below is about 80 folded modules. Everything open at once is over 400 nodes and 600 edges, on a canvas of roughly 17,000 by 11,000 pixels that nobody will read. At that scale every candidate draws fast enough, so the choice turns on flexibility: our own components as nodes, nesting, edges that follow computed routes, and motion when something unfolds.

- [x] **The size to design for, set 2026-12-06** from the largest of our applications, rounded: 80 modules, 50 controllers with 200 routes, 150 providers and as many references, 300 imports and 350 injections. The biggest module has about 30 members and most have only a few. One module imports about half of the others. The exact figures stay in the private notes
- [x] **Two layout engines timed on a real graph of that size, 2026-12-06** (Node 22, the median of five runs, card sizes estimated from text; ELK is elkjs 0.12.2, dagre is the 3.1.3 already in the repo):

  | View | ELK, layered | dagre |
  |---|---|---|
  | Module map with all imports | 283 ms, about 2,700 crossings | 372 ms, about 3,800 crossings |
  | Module map with implied imports hidden | 122 ms, about 170 crossings | 117 ms, about 200 crossings |
  | The inside of one module, the slowest | 67 ms | 38 ms |
  | The inside of every module, one by one | 519 ms | 185 ms |
  | Three times the map | 703 ms | 1,334 ms |

  Both are fast enough. ELK crosses fewer edges and makes a more compact map (a little less tall), and it routes edges at right angles from ports. dagre is quicker on small graphs and already a dependency
  - [x] 🔑 **Hide the imports that a longer path already implies.** A imports B and C, and B imports C: the line from A to C says nothing new. More than half of the imports are of this kind, and hiding them takes away over nine crossings in ten on the map. A selected module shows all of its imports. ⚠️ With import cycles the implied edges have to be dropped one at a time, each checked against what is left; dropping every edge that has another path at once cut modules off (`impliedEdges` in `src/core/nest/graph.ts`)
  - [x] 🔑 **Layout is done module by module, because no edge crosses a module's border.** That follows from phase 1's reference rule. A module's inside is laid out alone and can be kept; the map is laid out from the modules' sizes. Unfolding a module lays out that module and the map again, not the application, and no engine needs to support nested graphs
- [x] **The viewer lives in shchn's web app, as a second page, decided 2026-12-07** (the user's call). `nest.html` beside `index.html`: it shares React, the model and the mapping, keeps React Flow and ELK out of the first page's bundle, and has a content security policy of its own, with no API in it
- [x] **What the viewer demands from a library, rewritten for folding 2026-12-06**: our own React components as nodes, so the design system is built once as components with the Figma names and properties; nesting (members inside a module); folding and unfolding in place, with the picture moving to its new layout, not jumping; edges drawn along the routes the layout engine computed; edge anchors on rows (a route to its request view); pan, zoom and fit; only what is on screen rendered; selected, dimmed and hover states; SVG or PNG export
- [x] **React Flow and ELK chosen 2026-12-07** (the user's call, on the recommendation), then built and measured on a real application of the design size, production build:

  | | |
  |---|---|
  | First picture, the folded map | placed in about 0.4 s, engine start included; drawn in 20 ms |
  | Unfolding a module | placed in 130 to 220 ms, drawn in 17 ms, at rest 0.45 s after the click, 64 frames a second while it moves |
  | Everything unfolded, 420 cards | placed in about 0.5 s, drawn in 60 ms, 46 frames a second |
  | The page | 286 kB of script (99 kB gzipped), plus ELK's 1.6 MB worker |

  The demand was an unfold under 150 ms. Placing meets it for most modules and the whole click-to-rest does not, because the move is given 280 ms on purpose. The choice, the runners-up and what ruled each out are in the [decision log](../decisions/nestjs-visualizations.md)
  - [x] ⚠️ **Moving the cards through React was too slow**: a state change per frame cost 15 ms a frame, 28 frames a second. Now a change is drawn once and the browser slides each card from where it was. React Flow's own example of this is paid; ours is in `NestView.tsx`
  - [x] ⚠️ **The development server is no place to measure**: Vite serves ELK's worker with a source map, 10 MB against 1.6, and the first layout took 3 s against 0.4. Measure on `npm run web:build` and `npm run web:preview`
  - [x] ℹ️ Rendering only what is on screen (`onlyRenderVisibleElements`) is on only while cards slide to a new layout, since 2026-12-08. Always on, it made every frame of a pan draw the picture again; always off, the slide after "Unfold all" ran at 18 frames a second
  - [x] ⚠️ **Panning and zooming were too slow, measured by a script 2026-12-08** ([`tools/nest-frame-probe.js`](../../tools/nest-frame-probe.js)): 3 to 4 frames a second with everything unfolded and on screen, in Chrome on a 2019 Intel laptop's built-in GPU at a pixel ratio of 2. Edges are now drawn in pieces, cards are drawn without their contents far out, and the picture is a layer only while it is at most 3 screens big: 26 to 60 frames a second at every zoom, sharp at rest. A first version kept the picture a layer at every size and was fast but blurry and lost cards. Why, and what else was tried: the [decision log](../decisions/nestjs-visualizations.md)
  - [ ] Write a generator for an invented application of the design size and shape. The real model stays in its own project, so tests, these measurements and anyone outside need a stand-in they can run
  - ℹ️ Not tried: our own SVG renderer. React Flow met every demand, so there was nothing for it to win. Ruled out before: canvas and WebGL renderers (Cytoscape.js, Sigma, G6, PixiJS), tldraw, d3-hierarchy and d3-force

## Phase 3 — Work out how a whole application is drawn 🟡

How was settled on 2026-12-06: folded by default, unfolded on demand. This phase settles the levels, what is hidden, and where an application's model comes from. There are 31 Nest applications on the author's machine (found by `nest-cli.json`, archives excluded).

- [ ] 🔴 **Choose 2–3 reference applications** (the user's call): one small, one large, and one with GraphQL, WebSockets or microservices if any of ours has them. ⚠️ The choice is recorded in the private notes, not here: this plan names no application
- [x] **Nest's own graph works as the data source, tried 2026-12-06** on a real package that holds several applications, in a fork of this session. The extractor loads the root module under the application's own packages, creates the application context in preview mode, and reads Nest's container and the decorators' metadata. Middleware comes from calling each module's `configure()` with a consumer that only records. Every model loads and maps without an error, and one controller was checked by hand against its source. The models sit in the application's own `.shchn/` folder, beside a `config.yaml` that lists its applications
  - [ ] Review the extractor (`tools/nest-extract.cjs`, committed 2026-12-07 as it came from the fork: it parses, and was checked only for names that must not be public). Then give it a command, tests and a place in the docs. It is CommonJS on purpose: it has to run under the target's packages
  - [ ] ⚠️ **Fit the model to what a real application needs.** Extraction showed what the model can't say yet; the findings themselves are in the private notes. Nest can hold one module several times, when it is imported both bare and configured, and the model has one entry per name. Where a codebase registers controllers through `forRoot()`-style factories, nearly every module is dynamic, so a dashed border for dynamic would dash everything. Modules from libraries are in the model by name only, so whatever is injected from them resolves to nothing. And features beyond the core blocks have no place in the model until phase 4 designs them
  - [ ] Static analysis (the TypeScript compiler API) and LLM extraction (shchn's own code → Claude → model path) are untried. Try them only for an application that can't be loaded under Node
- [x] **The levels, as first built 2026-12-07**: the applications of a package (a list to choose from), one application's module map, the inside of a module, a controller's routes, one route's request view. A folded module shows how many controllers and providers it has; a folded controller, how many routes. Each level opens in place by a click, and the module that was clicked stays where it is on screen while the rest moves
- [ ] Decide what is hidden by default: imports that a longer path implies (phase 2), modules that come from libraries, and the edges every global module would otherwise have
- [ ] **Bring the folded forms into Figma.** The viewer draws them in code first: a module without its content with its counts, a controller without its routes with its count, the chevron. Design them there, with the selected, dimmed and hover states the viewer also made up
- [ ] Show a reference application to the user in the viewer, and ask them to find a given route's guards without opening the code
- [ ] Record the data source and why in the decision log

## Phase 4 — Design the features our applications use, as a design system ⬜

- [ ] Inventory which catalogue features each of our applications uses, from the `@nestjs/*` packages in `package.json` and from decorators in the source (`@UseGuards`, `@WebSocketGateway`, `@Cron`, `@Processor`, `@Resolver`, `@MessagePattern` and others). ⚠️ The features × applications table is built in the private notes, because it describes private applications. What comes back here is only the list of features to design, ordered by how many applications use each. This box can run at any time
- [ ] Draw each feature in use with phase 1's vocabulary, most used first. Note every feature that needs a new kind of mark rather than a variant of an existing one
- [ ] Extract the design system:
  - [ ] tokens: a colour per concept family, and a line style per edge kind (injection, import, request flow, message)
  - [ ] components: node and group components, and badges for bound enhancers
  - [ ] a legend
  - [ ] selected, dimmed and error states
  - [ ] light and dark themes, since the web app already follows `prefers-color-scheme`
- [ ] Build those components in code with phase 2's libraries, and redraw the reference applications with them
- [ ] Write the design system into `docs/nestjs-visualizations.md`

## Phase 5 — Visualize the rest of the catalogue, by popularity ⬜

🔑 **From here on, popularity and our applications part ways.** A feature none of our apps uses has no real code to draw from, so it needs a small fixture app first. Writing that fixture is part of each feature's cost, not an extra.

- [ ] Define popularity and rank the catalogue. For features with a package of their own (`@nestjs/config`, `@nestjs/swagger`, `@nestjs/typeorm` and others), use weekly npm downloads. For features built into `@nestjs/core`, which download numbers cannot tell apart, use how many of our 31 applications use them. Write the rank into the table below
- [ ] Re-read the docs navigation before starting and again every 20 features or so. Add new features and strike removed ones
- [ ] Work down the ranked table. A feature is done when it has all four of these, and then its count in the table goes up:
  - a fixture under `examples/nestjs/<feature>/`, unless a reference app already uses the feature
  - its mark, following the design system
  - a test that the fixture draws
  - a section in `docs/nestjs-visualizations.md`

| Group | Features | Done |
|---|---|---|
| Core building blocks | Modules, controllers, providers, middleware, exception filters, pipes, guards, interceptors, custom decorators | in phase 1 |
| Dependency injection and structure | Custom providers, async providers, dynamic modules, injection scopes, circular dependencies, module reference, lazy-loading modules, execution context, lifecycle events, discovery service, platform agnosticism, testing utilities, standalone applications | 0 / 13 |
| Application | Configuration, validation, serialization, logging, events, task scheduling, queues, HTTP client, internationalization, mail, file storage | 0 / 11 |
| Data | TypeORM, Drizzle, MongoDB (Mongoose), Prisma, MikroORM, Sequelize, caching | 0 / 7 |
| Security | Authentication, authorization, encryption and hashing, security headers (Helmet), CORS, CSRF protection, rate limiting | 0 / 7 |
| HTTP | Versioning, cookies, sessions, file upload and streaming, compression, streaming responses, Server-Sent Events, MVC, HTTP adapters, webhooks, global prefix, raw body, HTTPS and multiple servers, keep-alive, request lifecycle | 0 / 15 |
| Observability | SDK, manual instrumentation, distributed tracing, error monitoring, dashboard, MCP server, OpenTelemetry | 0 / 7 |
| Reliability | Resilience, idempotency keys, transactional outbox, durable workflows, distributed locks, health checks | 0 / 6 |
| GraphQL | Resolvers, mutations, subscriptions, scalars, directives, interfaces, unions and enums, field middleware, mapped types, plugins, complexity, extensions, CLI plugin, generating SDL, sharing models, federation | 0 / 16 |
| WebSockets | Gateways, gateway filters/pipes/guards/interceptors, adapters | 0 / 3 |
| Microservices | Redis, MQTT, NATS, RabbitMQ, Kafka and gRPC transports, custom transporters, microservice filters/pipes/guards/interceptors, pre-request hooks, hybrid applications | 0 / 10 |
| MCP | Primitives, transports, testing | 0 / 3 |
| AI | Models, tools, agents, embeddings, testing | 0 / 5 |
| OpenAPI | Types and parameters, operations, security, mapped types, decorators, CLI plugin | 0 / 6 |
| CLI and tooling | CLI, workspaces, libraries, scripts, REPL, CRUD generator, SWC, hot reload, Devtools | 0 / 9 |
| Recipes | Passport, router module, CQRS, serve static, Next.js, Supabase, Commander, async local storage, socket activation | 0 / 9 |
| Deployment targets | Serverless, Cloudflare Workers | 0 / 2 |

ℹ️ **Not every entry has anything in a running application to draw.** The CLI, SWC, hot reload, REPL, the CLI plugins and SDL generation are tooling. The ranking box decides for each of them: drawn, folded into another feature's mark, or struck from this table with a reason.

## Phase 6 — Make it known to the people who already use NestJS graph tools ⬜

🔑 **The audience is already gathered around the existing tools.** Whoever installed a NestJS graph viewer wanted to see their application's structure, which is what this work gives them in a more readable form. Decided by the user on 2026-12-06: the target audience is the same as these tools'. The rest of this phase is planned when phase 5 is near its end.

| Tool | What its users get today | Reach, as surveyed 2026-12-06 |
|---|---|---|
| [NestJS Devtools](https://docs.nestjs.com/devtools/overview) (official) | The application graph and each route's guards, interceptors and pipes, in a hosted dashboard | Paid service; only the integration package is open source. Its users are the largest group and reachable through the NestJS community, not through a repository |
| [nestjs-spelunker](https://github.com/jmcdo29/nestjs-spelunker) | The module dependency graph as text or Mermaid | MIT, 416 stars, last push January 2025. The best-known open-source one |
| [nest-graph-inspector](https://github.com/albasyir/nest-graph-inspector) | A live graph of modules, providers and controllers, a JSON export, sequence diagrams | MIT, 15 stars, last push 2026-11-30. The most active |
| [nestjs-graph-studio](https://github.com/Isqanderm/nestjs-graph-studio) | A dependency graph and a routes table listing guards, pipes and interceptors | MIT, 2 stars, last push 2026-11-02 |
| [NestLens](https://github.com/rostislaw9/nestlens) | An interactive map built by reading the TypeScript source | MIT, 0 stars, created July 2026 |
| [ArchRift](https://github.com/Voraes/ArchRift) | A graph from the source, dependency rules, pull-request reports | MIT, 0 stars, created August 2026 |
| [nestjs-graph](https://www.npmjs.com/package/nestjs-graph) | The module graph served as a Mermaid page | MIT, last published December 2022 |
| [awesome-nestjs](https://github.com/nestjs/awesome-nestjs) | Not a tool: the curated list where NestJS developers look for such tools | The official list, so the likeliest place for a developer looking for such a tool to find this one |

- [ ] Survey the tools again before starting. This list is a snapshot, and three of the tools were under a year old when it was taken
- [ ] For each tool, find where its users talk (issues, discussions, chat) and what they ask for that it does not give them
- [ ] Plan the rest of this phase: what is offered (the Figma design system, the viewer, or both), under which licence, and where it is announced

## Phase 7 — Draw where a system runs, and report on work as it lands ⏳

Decided by the user on 2026-12-09: over the next weeks the design system draws whole systems, and NestJS architecture is one part of that. The first use is a plan that builds an installation in phases: at the end of several of them, a picture of what landed and the proof of it. The components are generic, and their examples are invented applications, as everywhere in the file. Pictures of real systems are private (the decision at the top).

🔑 **Three levels and one vocabulary.** Zone and Host are where things run, Service and Process what runs, and phase 1's Module and the rest what a process is made of. A picture opens a level by a click, as the viewer already does from a module to a route. The progress overlays (status and change) can lie on a node of any level.

- [x] **Tokens beside the NestJS ones, drawn 2026-12-09**, as far as the first report needs them: `infra/`, `status/`, `change/`, `env/` and `verdict/`, as `--shchn-*` in code; the primitives `orange` and `fuchsia`; the text styles `Heading/Title` and `Body/Small` ([what each means](../nestjs-visualizations.md#the-general-layer)). Still to come with their components: line styles for the other edges. The plan as first written: a namespace of their own, since every token today is `--nest-*`; a status scale (done, in progress, waiting, blocked, not started), which the file does not have; hues for an installation's kind (development, production, rehearsal) that cannot be mistaken for a status or a NestJS family; line styles for the new edges; borders for zones
- [x] **What the first report needs, drawn 2026-12-09, waiting for review.** The phase it reports on builds a kit of services and rehearses it on one machine, with an emulator standing in for an outside system. 🔑 Colour means state in this layer (status, change, environment), and a thing's kind shows in its icon and outline. Besides the list below it took a Tag (a plain fact such as an image or a restart policy) and a Legend row, and 32 icons:
  - [x] Zone: a network (private, public, the internet), an owner (ours, a third party's, a customer's), a site
  - [x] Host: its role (development, production, rehearsal, temporary), OS, size and address
  - [x] Service: its state (running, one-shot, off until a later phase, idle colour), image and version, restart policy, and blue/green colour for a deploy that hands over
  - [x] Store: a database, a volume, an archive, a folder or a remote copy; how long it keeps things, and whose it is
  - [x] External system: ours or a third party's; live, development or emulated
  - [x] Endpoint chip: protocol, port, and who it is open to
  - [x] Two edge kinds: Call (with its protocol) and Stands in for (from an emulator to what it imitates)
  - [x] Status overlay and Change overlay (new, changed or removed since the last report), laid on any node
  - [x] Proof card: a claim, its proof, the verdict and the evidence (a commit, a test, a screenshot)
  - [x] Environment badge
  - [x] Legend, built from what is on the picture
  - [x] Report frame: the title, the installation's name and kind, the date, the version, and the plan it reports on
  - [x] An invented example on the Examples page: "Example / Shop installation", in the light theme (pictures are drawn light only; a Dark copy was dropped the same day), as the report on phase 1 of the Shop's plan. Its edges and Change marks were placed by hand
- [x] **The first real report, drawn 2026-12-09**, in a private file that takes this one as a published library, from its instances alone ([where it lives](#decisions-this-forces)). Its picture: a rehearsal host with the stack's services, what lives on the host beside the stack, a second host for the CI checks that run the same stack, a stood-in outside system, and a proof card per item of the phase in a grid under the picture. Its edges were placed by hand, as in the Shop's. What it showed the components lack:
  - The Report frame has no place for the phase's own status (in review, done), so the summary says it
  - An operator's command-line tool had no component; it is drawn as a one-shot Service until Process and Actor exist
  - Change marks are noise on a phase's first report, where everything is new; it has none, and its legend says what is built and what waits
  - A stack of several services, each with its badges, makes a picture near 2,000 px wide; the Report frame must grow to its content, which was done by hand
- [x] **The Report frame, read by someone outside the work** (2026-12-09, from the first report's review): the eyebrow names the product, not "report" or the phase; the title is a plain sentence about what is drawn, and wraps; the summary is larger (`Body/Lead`, 16 on 24, the title's colour) and a bulleted list. The corner with the environment badge, the date and the version is hidden by default (`Show meta`): it is the authors' metadata, kept in the model. The Shop's example was rewritten the same way, and its edges and Change marks moved by hand with the taller header
- [x] **Logos for the technology behind a box** (2026-12-09, from the first report's review: "I can't tell what technology is behind it"): seven monochrome logo components, and a swappable logo in the top-right corner of Service, Store, External system and Host, off by default. Change marks moved to a box's top-left so they do not cover it. Room for the logo is kept in each header, so cards are up to 24 px wider
- [x] **Rules for building a picture, from the first real report's second review** (2026-12-11, the user's): one goal, only what it needs, what it does not show said in the text beside it, names as titles, and an arrow only where something flows or is called ([the rules](../nestjs-visualizations.md#how-a-reports-picture-is-built)). The first real report was rebuilt by them the same day: its goal became which parts the phase builds and which calls which, so the machine that runs the checks, the images, the ports and the proof cards left the picture
- [x] **A state for each kind of thing, and status for work only** (2026-12-11, the user's: a box marked done is read as fully working when all it means is that the box was made). Service, store, external system, connection and host each have their own scale, never stronger than its proof; partial is a note ([the scales](../nestjs-visualizations.md#how-a-reports-picture-is-built))
- [x] **Store and External system laid out as a Service is** (2026-12-11, the user's: on the picture they looked as if from another design system): the kind beside the name, and a Badges slot for the state. **Stands in for has no arrowhead**, since nothing flows along it, and a picture labels it with a Tag at its middle. The library was published again and the update accepted in the private file
- [ ] **Redraw the Shop's example by the rules**: one goal, states in place of Status marks, names as titles, no images or ports, its stand-in line without an arrowhead and with its label, and its emulator's header, which the new layout broke. Its proof cards move to a picture of their own (next box)
- [ ] **Decide how a report's proofs are drawn**, now that they are not on the picture of its parts: a second picture of the same report with its own goal (what each item was proved by), the Proof cards in a grid, or the plan's checklist alone. Decide with the next report that needs them
- [x] **A state's Tag takes its step's colour, agreed 2026-12-11** (the user's question and call): three steps for every kind, not there yet (amber), proved on a rehearsal (plain) and real (blue), as `state/` tokens and a Step variant on Tag, published, and drawn on the first real report in its private file, where three tags turned amber. Green is kept off states, since a green box reads as finished ([the steps](../nestjs-visualizations.md#how-a-reports-picture-is-built))
- [ ] **Where things run, the rest**: Process (a main process and its forked workers, with a memory cap; it opens into the module map). Actor, for a sender of requests (a person or a program), is drawn with the checks above (2026-12-22); a role is not yet
- [ ] **The other edge kinds**: Stream (a database's change log to its archive), Copies to, Deploys (from a registry to a host), and Forbidden, crossed out, for what must never happen
- [ ] **Control and safety**: Gate (open, closed or absent, and who may open it), Check (pass, fail, waiting or unknown, with its source and age), Stop (soft, hard or external, who triggers it, and the seconds it took), Secret (its name, file, what it opens and the phase it arrives in; never its value)
- [ ] **The other edge kinds**: Stream (a database's change log to its archive), Copies to, Deploys (from a registry to a host), and Forbidden, crossed out, for what must never happen
- [ ] **Control and safety**: Gate (open, closed or absent, and who may open it), Check (pass, fail, waiting or unknown, with its source and age), Stop (soft, hard or external, who triggers it, and the seconds it took), Secret (its name, file, what it opens and the phase it arrives in; never its value)
- [ ] ⏳ **The checks on a request's path**, agreed with the user on 2026-12-22 after a private project's pictures of its protections were drawn with local components and reviewed. The example is invented: the Shop behind an edge service that filters requests, a cart guard on its server, a shopper and a bot. Code: [pictures-from-data.md, phase 10](pictures-from-data.md#phase-10--the-checks-on-a-requests-path-drawn-from-data-)
  - [ ] **Icons**, 16 px on the library's grid and stroke: Check (a funnel), Person, Bot, Refused, Edge (a shield), Script (a file of code), Key, Redirect, and an icon of its own for the Engine zone; **Logo/Cloudflare**, from Simple Icons (CC0), monochrome like the other logos
  - [ ] **Action chip**, Tone: Stop (red), Redirect (blue), Change (grey): what a check or a transform does to a request, in a word ("Blocks", "Refuses", "Redirects", "Adds")
  - [ ] **Check**: a protection a request passes. Its icon and name, what it stops, and an Action chip. A Service's corners and border; the name in the mono style a Service's has
  - [ ] **Rule**: a check as a wide row, for a picture of one check's rules: the name and its chip, then what it stops and what it lets through, each under a small heading
  - [ ] **Transform**: something a request passes that changes it rather than stopping it (a header added on the way). A Check's shape with the Key icon and a grey chip
  - [ ] **Actor**, Kind: Person, Bot; Threat: No, Yes. Who sends requests: a pill, fully rounded and white; a threat has a red outline and nothing else changes. The plan's Actor below, for a sender of requests
  - [ ] **Outcome**, Kind: Refused (red), Redirected (blue): where a request ends. 4 px corners, so it reads as what the chip said would happen, while the system's own parts keep 8; a 1 px outline in its colour
  - [ ] **Where it sits** and its item (Current: No, Yes): a strip naming a part's place in the path a series of pictures follows, the current one outlined
  - [ ] **Zone**, Kinds Edge (solid, a shield: a service every request passes first), Service (dashed: the parts of one service), Script (dashed: code that runs inside another program) and Step (dashed, the Check icon, "STEP 1": one step of checks run in order); `Show name`, off for a zone whose name only repeats its kind ("INTERNET", not "INTERNET The internet"); a logo in the top-right corner of every kind, by `Logo` and `Show logo`, the Engine's included, which takes an icon of its own (the user's call: "logos go to the right")
  - [ ] **Store**, Kind: List, a list a check reads for every request
  - [ ] **Edge**, Kind: Read, dashed in the zone border's grey with an arrowhead at the reader: a read made every time. The dashed Call still means planned
  - [ ] **Legend row**: its samples in a column of one width, so the meanings line up as the SVG's do; an Action chip and the Read line as samples
- [ ] **Time**: Lane, Event (instant, duration, milestone), Time window (how long a store keeps things, how far back a restore reaches, a window announced for breaking things on purpose), State and transition
- [ ] **Progress**: Phase card (its id, stage, status, boxes done of total, and gate), Waits-on edge (with a variant for what someone outside still owes), Callout (a note, a warning, a key point, a rule not to break)
- [ ] **Tables and numbers**: Matrix (who does what; two installations side by side), Metric tile, Budget bar (parts against a cap) and Time series (with event markers and thresholds), all four drawn by one charting method
- [ ] **Build them in code** once the drawings settle, beside the NestJS components, with a report's model read from the target's `.shchn/` ([below](#decisions-this-forces))
  - [x] **Drawn from data in Figma, 2026-12-11**: a model of fragments, a view per picture with its placement, and a plugin; carried by [its own plan](pictures-from-data.md). The report file of the decision below became a view and the model's fragments. Left: the web viewer's components
- [ ] Write the general layer into `docs/nestjs-visualizations.md`, a section per component as it is drawn. Done so far: the components' table, and how a report's picture is built (2026-12-11)

---

## Decisions this forces

**Where report pictures are drawn: decided by the user on 2026-12-09, with the first report.** A real system's reports are drawn in a private design file of their own, one for all of a target's pictures until it grows too big, and that file takes this one as a published library. What each picture shows is kept in the target project's `.shchn/`: a `config.yaml` naming the design file and the library, on the target's main branch, and a `reports/<plan>-<phase>.yaml` per report, added on the branch of the work it reports on. The report file holds the hosts, zones, services, stores, outside systems and edges with the design system's own kinds and states, the proof cards, and the ids of the frames it is drawn in. Until the builder draws a report from that file, the two are kept in step by hand; its shape is the first draft of the model the builder will read.

**The design file's name.** "NestJS Design System" no longer covers what is in it since phase 7.

**The viewer reaches a model in another project through the local server, for now.** The web app is browser-only, with no server of its own. So the development and preview servers serve the folder named in `SHCHN_NEST_DIR`, and the built page takes a model file by hand. A command run inside the target project, which starts the viewer on that project's models, would be the finished form; decide it with the extractor's command.

**The model and the mapping sit in `src/core/nest/` before phase 2 has decided where the Nest views live.** They are platform-neutral, which is what `src/core` is for, and the Figma builder needed them now. If phase 2 puts the views in a separate app, this folder moves with them.

**ELK's licence is EPL-2.0 (or GPL-3.0), not MIT.** Depending on it doesn't change shchn's own licence, but it would be the first dependency here that isn't permissive, and it adds about 1.6 MB that has to load on demand. If the trial picks it, pick it knowingly.

**Fixture applications are code to maintain.** By the end of phase 5, `examples/nestjs/` may hold dozens of small Nest apps, each with dependencies that move with Nest. Decide before the first one whether they are pinned and frozen or kept current.

## Deliberately out of scope

**Drawing real applications in Figma.** Figma holds the design system and its examples; applications are shown by the viewer. **Editing an application from its diagram.** The views are read-only, and generating or changing Nest code would be another project. **Other frameworks**, such as plain Express, Fastify or Hono apps: the design may carry over, but this plan does not test that. **The entity diagram and the speech pipeline** stay as they are.
