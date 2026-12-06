# NestJS visualizations — a drawn form for every Nest concept, then our applications drawn with it

shchn draws one kind of picture today: entities and their relations, laid out with dagre in the web app. This plan gives NestJS a visual language, a drawn form for every concept in the framework, from modules and guards to queues and GraphQL resolvers, and uses it to draw our own Nest applications. It runs in the order set on 2026-12-06. First, design the core building blocks. Then choose the frontend libraries and work out how a whole application is drawn. Then turn the features our applications use into a design system. Then work through the rest of the catalogue by popularity. Finally, make the result known to the people who already use NestJS graph tools. The entity diagram and the speech pipeline are left alone: Nest views are added beside them. **This file is temporary.** When the last box is ticked it is deleted. What survives it is `docs/nestjs-visualizations.md` (the visual language and design system: what each concept looks like) and `docs/decisions/nestjs-visualizations.md` (why these libraries, this data source and this home for the views). Anything durable written here is in the wrong place.

Decided before drafting: **the drawings come before the libraries**, so a library is chosen because it can draw what was designed, and the designs are not bent to fit whatever library is easiest. The catalogue of features is the NestJS docs navigation as of 2026-12-06 (phase 0). Each feature's "visualization" is assumed to be **its mark on an application diagram**, for example a guard shown as a badge on a route. Phase 1's first box confirms or replaces that assumption.

| Document | Why it matters here |
|---|---|
| [`nav-items.ts` in nestjs/docs.nestjs.com](https://github.com/nestjs/docs.nestjs.com/blob/master/src/app/shared/nav/nav-items.ts) | **Where the catalogue came from.** Re-read it before phase 5, because it keeps changing: Application, Data, HTTP, Observability, Reliability, MCP and AI are all sections of their own now |
| [Request lifecycle](https://docs.nestjs.com/faq/request-lifecycle) | **The order phase 1's request view must draw**: middleware → guards → interceptors → pipes → handler → interceptors → exception filters, each bound globally, per controller or per route |
| [Devtools](https://docs.nestjs.com/devtools/overview) | **Nest already draws its own dependency graph.** What it shows and what it leaves out is the bar for phase 3, and its snapshot is one of phase 3's candidate data sources |
| [nest-graph-inspector](https://github.com/albasyir/nest-graph-inspector) and [nestjs-graph-studio](https://github.com/Isqanderm/nestjs-graph-studio) | **The closest open-source prior art** (both MIT, both active in November 2026; surveyed 2026-12-06). They extract the graph and draw it as generic node-and-line diagrams, with no visual language per concept, so they are sources of data and of library evidence, not of design. Read both before phases 2 and 3 |
| [src/web/diagramLayout.ts](../../src/web/diagramLayout.ts) | **The only diagram code in shchn today**: dagre layout, card sizes estimated from monospace text. Phase 2 decides whether Nest views build on it or replace it |
| [development.md](../development.md) | **The checks every implementation box must pass**: `npm test`, `npm run typecheck`, `npm run web:build` |
| [nestjs-visualizations.md](../nestjs-visualizations.md) (started 2026-12-06) | **The heir.** Every drawing decision lands there as it is made, not in a sweep at the end. It already holds the application model, the mapping table and how a picture is built |
| `docs/decisions/nestjs-visualizations.md` (started in phase 2) | **The reasoning** behind libraries, data source and where the views live. Read it before reopening any of them |

## Status

| | # | Phase | Status |
|---|---|---|---|
| ✅ | 0 | Catalogue NestJS features | **Done 2026-12-06.** 138 features in 17 groups, taken from the docs navigation. The catalogue is phase 5's coverage table |
| 🟡 | 1 | Design the core building blocks | **First draft done 2026-12-06, waiting for review.** All nine blocks exist as Figma components. A picture is now built from an application model by a mapping and a builder, tried on two examples. Open: the definition of "a visualization", how an exported provider is marked, and the link between the two views |
| ⬜ | 2 | Choose the frontend libraries | Not started, **gated on 1** |
| ⬜ | 3 | Work out how a whole application is drawn | Not started, gated on 2 |
| ⬜ | 4 | Design the features our applications use, as a design system | Not started, gated on 3. Its inventory box can run at any time |
| ⬜ | 5 | Visualize the rest of the catalogue, by popularity | Not started, **gated on 4** |
| ⬜ | 6 | Make it known to the people who already use NestJS graph tools | Not started, gated on 5. The list of tools, and so of where the audience is, was saved 2026-12-06 |

**Sequencing.** 1 → 2 is the order on purpose: libraries chosen before the drawings exist decide the drawings. 4 must close before 5 starts. Every feature drawn before the design system's tokens and components exist will have to be redrawn once they do, and phase 5 has over a hundred of them. The inventory in phase 4 only reads code and draws nothing, so it can start any time.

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
  - [ ] Build pictures in a file other than the design file, which is where pictures of private applications belong. It needs the components published as a team library and imported by key, and the variables and text styles the same way
- [ ] Start `docs/nestjs-visualizations.md` with one section per block: its mark, its edges, and what it deliberately leaves out
  - [x] **Started 2026-12-06** with what is settled: the two views, the application model, the mapping table, how a picture is built, and what is not drawn yet. The sections per block wait for the review

## Phase 2 — Choose the frontend libraries ⬜

This phase makes choices, so its outcome is recorded in the decision log, not here. The web app today is React 19 and Vite 8, with dagre for layout and plain SVG and HTML for drawing.

- [ ] Decide where the Nest views live: as a new view in shchn's web app (`src/web`), or as a separate app that shares only the drawing code. shchn turns text into an entity model, while a Nest viewer reads code into an architecture graph, so the drawing code is the only certain overlap
- [ ] List what phase 1's drawings demand from a library: nesting (providers inside modules), edges routed around nodes, edge anchors on rows (routes, constructor parameters), pan and zoom, a stepped or animated request view, and SVG/PNG export
  - ℹ️ The Shop picture (phase 1) is the test case for edge routing: its import `AppModule` → `DatabaseModule` skips a column of modules. Whichever layout engine is chosen should also give the Figma builder its positions and edge routes, so pictures and the frontend are laid out by the same code
- [ ] Find the size to design for: count `@Module`, `@Controller` and `@Injectable` across our 31 Nest applications, and take the largest one as the load test
- [ ] Try the shortlist on phase 1's example and on a graph of that size. Rendering candidates to start from: React Flow (xyflow), plain SVG as today, Cytoscape.js. Layout candidates: dagre (current), ELK (elkjs), d3-hierarchy and d3-force
  - ℹ️ Both open-source viewers chose a node canvas plus a layered layout: nestjs-graph-studio uses React Flow with dagre (compound clustering to group a module's members), nest-graph-inspector uses Vue Flow with ELK. Start the trial from those two pairings
- [ ] Record the choice and the runners-up, with what ruled each out, in `docs/decisions/nestjs-visualizations.md`. Then add the packages

## Phase 3 — Work out how a whole application is drawn ⬜

This is the first phase that touches real code, so it also has to decide where an application's graph comes from. There are 31 Nest applications on the author's machine (found by `nest-cli.json`, archives excluded).

- [ ] 🔴 **Choose 2–3 reference applications** (the user's call): one small, one large, and one with GraphQL, WebSockets or microservices if any of ours has them. Record them here
- [ ] Try the three ways of getting an application's graph on the smallest reference app. Each has to produce the application model that phase 1 defined ([`src/core/nest/model.ts`](../../src/core/nest/model.ts)), so what it can't fill in shows up as a missing field, and the pictures need no other change:
  - [ ] **Nest's own graph.** Create the app with `{ snapshot: true, preview: true }` and read `SerializedGraph` from `@nestjs/core`. Preview mode builds the graph without instantiating providers or controllers (checked in Nest's source, 2026-12-06), so no database is needed. ⚠️ The app's dependencies still have to be installed, and its modules still have to import cleanly Before writing an exporter, try `npx nest-graph-inspector export`: it already boots an app in preview mode and writes the graph as `nest-graph.json`
  - [ ] **Static analysis.** Read decorators and constructor parameters with the TypeScript compiler API. The app is never booted, but dynamic modules (`forRootAsync`) and factory providers resolve only at runtime
  - [ ] **LLM extraction.** Use shchn's existing path (code → Claude → model) with a schema shaped for Nest. It is the cheapest to try and the least exact
- [ ] Decide what a whole app looks like at a glance: a module map first, then drill into a module. Decide what is hidden by default, such as framework modules (`ConfigModule`, `TypeOrmModule`) and global providers
- [ ] Draw the smallest reference app end to end, both views, with phase 2's libraries. Then show it to the user and ask them to find a given route's guards without opening the code
- [ ] Record the data source and why in the decision log

## Phase 4 — Design the features our applications use, as a design system ⬜

- [ ] Inventory which catalogue features each of our 31 applications uses, from the `@nestjs/*` packages in `package.json` and from decorators in the source (`@UseGuards`, `@WebSocketGateway`, `@Cron`, `@Processor`, `@Resolver`, `@MessagePattern` and others). Put the result in a features × applications table. This box can run at any time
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

---

## Decisions this forces

**Reading the graph may need a Node side.** On 2026-11-13 the web app was settled as browser-only, with no server. If phase 3 picks Nest's own graph, the app has to be booted under Node with its dependencies installed, so the graph would come from a CLI step (for example a `./shchn` command that writes a graph file the web app opens) rather than from the browser. Static analysis with the TypeScript compiler API can run in the browser. Settle this together with the data source, not after it.

**The model and the mapping sit in `src/core/nest/` before phase 2 has decided where the Nest views live.** They are platform-neutral, which is what `src/core` is for, and the Figma builder needed them now. If phase 2 puts the views in a separate app, this folder moves with them.

**Fixture applications are code to maintain.** By the end of phase 5, `examples/nestjs/` may hold dozens of small Nest apps, each with dependencies that move with Nest. Decide before the first one whether they are pinned and frozen or kept current.

## Deliberately out of scope

**Editing an application from its diagram.** The views are read-only, and generating or changing Nest code would be another project. **Other frameworks**, such as plain Express, Fastify or Hono apps: the design may carry over, but this plan does not test that. **The entity diagram and the speech pipeline** stay as they are.
