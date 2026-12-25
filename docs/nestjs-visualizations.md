# NestJS visualizations

A visual language for NestJS: a drawn form for each concept of the framework, and the tools that draw an application with it. [The plan](plans/nestjs-visualizations.md) says what is being built and in which order, [the decisions](decisions/nestjs-visualizations.md) say why it is built this way, and this page holds what already exists.

⚠️ **First draft.** The components are waiting for review, so their names and variants can still change. The sections on each concept (its mark, its edges, what it leaves out) are written after that review.

## Where the design lives

The design system is a Figma file, [NestJS Design System](https://www.figma.com/design/uXleHZDGwIuBGfobMzhrZl). Its page **Components** holds the tokens and components; its page **Examples** holds pictures built from them.

Each concept family has one hue: module violet, controller blue, provider emerald, middleware slate, guard amber, interceptor cyan, pipe pink, exception filter red, decorator lime. Colours, sizes and text styles are Figma variables and styles, in Light and Dark modes.

## Two views

One picture can't carry everything, so an application is drawn as two views.

- **Structure view**: what the application is made of. Modules contain controllers and providers; edges show who imports and injects whom. Every arrow points at the thing depended on. A provider injected from another module appears as a reference inside the module that injects it, so an injection line never leaves its module and a line between modules always means an import.
- **Request view**: what one request to one route runs through, in the order Nest runs it, with where each step was bound (global, controller or route). Exception filters sit apart from the row, because they run only when a step throws.

## From an application to a picture

A picture is made in three steps, and each step has one home in the repository.

| Step | What it is | Where |
|---|---|---|
| 1. Application model | The application in Nest's own terms, as YAML | [`examples/nestjs/`](../examples/nestjs), read by [`src/core/nest/model.ts`](../src/core/nest/model.ts) |
| 2. Scene | Which components, variants, text and slots draw it | [`src/core/nest/scene.ts`](../src/core/nest/scene.ts) |
| 3. Picture | The scene built from the design system's components in Figma | [`tools/nest-figma.ts`](../tools/nest-figma.ts) and [`tools/lib/nestFigmaRuntime.js`](../tools/lib/nestFigmaRuntime.js) |

### 1. The application model

A YAML file describing the application in Nest's own terms. Nothing in it is about drawing. Today it is written by reading the code; phase 3 of the plan decides how it is extracted.

```yaml
name: Cats
pipes: [ValidationPipe]              # bound for the whole application

modules:
  - name: AppModule
    imports: [CatsModule]

  - name: CatsModule
    controllers:
      - name: CatsController
        path: cats                   # as in @Controller("cats")
        injects: [CatsService]       # constructor parameters
        routes:
          - { method: GET, handler: findAll }
          - { method: GET, path: ":id", handler: findOne, pipes: [ParseIntPipe] }
          - { method: POST, handler: create, guards: [AuthGuard] }
    providers:
      - { name: CatsService, injects: [CatsRepository] }
      - CatsRepository
```

| Key | On | Meaning |
|---|---|---|
| `middleware`, `guards`, `interceptors`, `pipes`, `filters` | the application, a controller, a route | Class names of what is bound there. Middleware is declared in a module's `configure()`: list it on what its `forRoutes()` names |
| `global`, `dynamic` | a module | `@Global()`; configured where it is imported (`forRoot()`, `register()`) |
| `imports`, `exports` | a module | Names of modules and providers |
| `path` | a controller, a route | As written in the decorator, relative. Left out for `@Get()` |
| `method` | a route | `GET`, `POST`, `PUT`, `PATCH` or `DELETE` |
| `kind` | a provider | `class` (the default), `value`, `factory` or `alias`, for `useValue`, `useFactory` and `useExisting` |
| `injects` | a controller, a provider | The tokens it receives. For an alias, the provider it stands for |

A mistake in the file is reported with its place, for example `modules[0].controllers[0].routes[2].method: expected one of GET, POST, PUT, PATCH, DELETE, got "OPTIONS"`. Two complete models are in [`examples/nestjs/`](../examples/nestjs).

### 2. The mapping

[`src/core/nest/scene.ts`](../src/core/nest/scene.ts) decides which component draws each part of the model. Its output, the scene, is a tree of component instances by name. It knows nothing about Figma, so frontend components with the same names and properties can render the same scene later.

| In the application | Component | Variant | Text | Where it goes |
|---|---|---|---|---|
| Module | Module | Type: `Global` for `@Global()`, `Dynamic` for a configured import, else `Standard` | Name | A column of the structure row, to the right of the modules that import it |
| Controller | Controller | none | Name, Path | The module's Content slot, first column |
| Route | Route | Method | Path (joined with the controller's), Handler | The controller's Routes slot |
| Provider | Provider | Kind: `Class`, `Value`, `Factory`, `Alias` | Name | The module's Content slot, in the column after whatever injects it |
| Provider injected from another module | Provider reference | none | Name, Module (where it comes from) | The Content slot of the module that injects it, in the column after whatever injects it. One per provider, however many members inject it |
| Middleware, guard, interceptor, pipe or filter bound to a route or a controller | Badge | Type | Label | The Enhancers slot of that route, or of the controller's header |
| Constructor parameter | Edge | Kind: `Injection` | | From the class to the provider it injects, or to its reference when the provider is in another module |
| `imports: [...]` | Edge | Kind: `Import` | | From the module to the module it imports |
| One step of a request | Step | Type; the nested Scope tag: `Global`, `Controller`, `Route` | Name; Note `before` or `after` on interceptors | The request view's row |
| A step to the next | Edge | Kind: `Request flow` | | Between neighbouring steps |

The request view's order is computed, not written in the model: middleware, guards, interceptors, pipes, the handler, then the interceptors again. Going in, global bindings run first, then the controller's, then the route's; coming out, the reverse. Exception filters run the route's first.

Whatever the model has and the picture can't show is listed as a note when the scene is made, never dropped silently. For example, an import of a module that is not in the model.

### 3. Drawing it in Figma

```bash
npm run nest:figma -- examples/nestjs/cats.model.yaml --route "POST /cats" --scene
```

prints the scene as JSON: the way to check the mapping without touching Figma. Without `--scene` the command prints a script instead, the scene followed by [`tools/lib/nestFigmaRuntime.js`](../tools/lib/nestFigmaRuntime.js). Claude runs that script in the design file through its Figma connector, so in practice a picture is one request: "draw `examples/nestjs/shop.model.yaml` in Figma, with the request view for `DELETE /orders/:id`". The connector's account needs edit rights on the file.

| Option | Effect |
|---|---|
| `--route "POST /cats"` | Adds a request view for that route. Also accepts `CatsController.create`. Repeat it for several |
| `--name <picture>` | The picture's name on the page; the application's name by default |
| `--page`, `--library` | The page the picture goes on (`Examples`) and the page the components are taken from (`Components`) |
| `--replace` | Removes the earlier picture of the same name and puts the new one in its place. Without it the picture goes beside what is there |
| `--no-dark` | Skips the dark copy that otherwise goes below |
| `--out <file>` | Writes to a file instead of printing |

The script finds everything by name: components, variants, properties, slots, variables and text styles. So it works in any copy of the design file, and a renamed component fails with a message that names it.

**What the builder can't do yet:**

- **It doesn't route edges around cards.** Nodes are laid out in rows and columns, and each edge is one curve between two of them. An edge that skips a column can run across the cards in between. The Shop example shows it: the import from `AppModule` to `DatabaseModule` runs across `OrdersModule`.
- **It is for examples, not for real applications.** A real application is far too big for one picture, and its names don't belong in a public design file. Real applications are shown by the viewer the [plan](plans/nestjs-visualizations.md) is choosing libraries for, folded by default.
- **One script is at most 50,000 characters**, the connector's limit. The Shop example is 20,000.

**Traps met drawing a report by hand through the plugin interface** (2026-12-11):

- **A node moved into an instance's slot after it was made can no longer be found by its id**, and later scripts fail on it. Build what goes in a slot inside it, or keep the box as a plain frame with the component's instance behind it.
- **A vector inside an instance cannot be overridden** ("vector-data"): a legend row's sample line is changed in the library's Edge component, not on the picture.
- **Edges are vectors laid on top of the frame**, so they do not follow when a box grows: after any change of size or layout, remove them and draw them again from the boxes' new bounds.
- **A library change reaches a file that uses it only after the library is published and the update accepted in that file**, and neither can be done through the plugin interface or the REST API: both are clicks in Figma's own window.

## The viewer

A real application is explored in the viewer, a page of the web app. It opens as a map of folded modules. Click a module and it unfolds in place to its controllers and providers; click a controller for its routes; click a route for its request view. Nothing is drawn that is not open.

```bash
npm run web
```

then open `http://localhost:5173/nest.html`. It starts with the invented Shop example; Cats is in the list beside it. **Open a model file**, or drop one on the page, to see another application.

**An application of your own.** Its model stays in its own project and is never copied here. Tell the development server where the models are, and the viewer lists every `*.model.yaml` it finds there:

```bash
SHCHN_NEST_DIR=/path/to/your/app/.shchn npm run web
```

A link at `out/nest`, which git ignores, does the same without the variable. `npm run web:build` followed by `npm run web:preview` serves the built page the same way, which is the one to measure. Measure in an ordinary browser window at the screen's own pixel ratio, not headless: headless Chrome at a ratio of 1 once showed smooth and sharp what a Retina screen showed blurry and with parts missing ([why](decisions/nestjs-visualizations.md)).

| On the page | What it does |
|---|---|
| Two fingers on a trackpad, or the mouse wheel | Move the view, as in Figma. Shift turns the wheel sideways |
| A pinch, or the wheel with ⌘ held (Ctrl off a Mac) | Zooms |
| Dragging the background | Moves the view |
| Far out | Cards show only their boxes and colours, because their names would be too small to read. And while the whole picture is at most about three screens big, a move shifts it as one drawn image instead of drawing it again on every frame; both keep a whole application smooth ([why](decisions/nestjs-visualizations.md)) |
| A module's header | Folds or unfolds it, and selects it: its imports stand out and the rest dims |
| A selected module | Also shows, dotted, the imports the map leaves out |
| A provider reference | Goes to the module the provider comes from |
| Find a module | Goes to a module by name |
| All imports | Puts back the imports that a longer path already implies. The map hides them, because more than half of all imports are of this kind and they cause most of the crossings |
| Fold all, Unfold all | Unfold all is the heaviest thing the page can be asked to draw |
| The line at the bottom | How long the last layout and drawing took, and the frame rate of the last move |

**How it is built.**

| Part | Where |
|---|---|
| The application as a graph: modules, members, imports with the implied ones marked | [`src/core/nest/graph.ts`](../src/core/nest/graph.ts), from the same mapping as the Figma pictures |
| The components, with their Figma names and properties | [`src/web/nest/components.tsx`](../src/web/nest/components.tsx), [`icons.tsx`](../src/web/nest/icons.tsx) |
| The tokens, copied from the Figma variables | [`src/web/nest/tokens.css`](../src/web/nest/tokens.css). Change them in Figma first |
| Each card's size, worked out from its text before it is drawn | [`src/web/nest/sizes.ts`](../src/web/nest/sizes.ts). Its numbers and the paddings in `nest.css` describe the same boxes |
| Layout: ELK, in a worker, module by module | [`src/web/nest/layout.ts`](../src/web/nest/layout.ts) |
| The page: React Flow, folding, the move to a new layout | [`src/web/nest/NestView.tsx`](../src/web/nest/NestView.tsx), [`flow.tsx`](../src/web/nest/flow.tsx) |
| Edges along the routes ELK gives, a piece per straight run and per corner | [`src/web/nest/path.ts`](../src/web/nest/path.ts) |

Layout is done module by module. No injection leaves a module, so the inside of each open module is laid out alone and kept, and then the map is laid out from the modules' sizes. Unfolding a module costs that module and the map, not the application.

**Not in Figma yet.** The viewer draws three things the design file does not have: a folded module with counts of its controllers and providers, a folded controller with a count of its routes, and the chevron that marks them as foldable. They follow the existing components, and belong in Figma before they are called designed.

## The general layer

Since 2026-12-09 the design system draws more than a Nest application: where a system runs, and how far work on it has got ([plan, phase 7](plans/nestjs-visualizations.md#phase-7--draw-where-a-system-runs-and-report-on-work-as-it-lands-)). Its first set, drawn that day, is what a report on an installation's first phase needs. ⚠️ First draft, waiting for review, like the rest.

🔑 **Colour means state here, not kind.** Hosts, services and stores are neutral greys. What a thing is shows in its icon and its outline: solid for running, dashed for off or emulated, faded for idle, grey-filled for a system that is not ours. Colour is kept for three things a report is read for: how far a piece of work has got (Status), what this report changed (Change), and which installation it is (Environment badge): on a picture of two or more environments, each part carries its environment's badge (since 2026-12-23). The NestJS family hues stay at their own level, inside a process.

**Tokens**, in the Color collection with Light and Dark modes, and in CSS as `--shchn-*`:

| Group | Variables | Meaning |
|---|---|---|
| `infra/` | `zone/border`, `zone/fg`, `host/bg`, `host/border`, `card/bg`, `card/border`, `external/bg`, `external/border`, `chip/bg`, `fg` | The neutral surfaces, borders and icons of the general layer |
| `status/` | `done`, `progress`, `waiting`, `blocked`, `not-started` | Emerald, blue, amber, red, slate |
| `change/` | `bg`, `fg` | Fuchsia: a highlighter that nothing else uses |
| `env/` | `production/bg`, `production/fg`, `development/bg`, `development/fg`, `outline`, and since 2026-12-23 `preview/bg`, `preview/fg`, `staging/bg`, `staging/fg` | Orange for production, the one colour that means care; dark slate for development; an outline for a rehearsal or a temporary machine; violet 600 for preview and teal 600 for staging, two hues nothing else on a picture uses (the primitives `violet/600`, `teal/500` and `teal/600` were added for them) |
| `verdict/` | `pass`, `fail`, `pending` | The same hues as done, blocked and waiting, kept apart because they mean a proof and not progress |
| `state/` | `not-yet/bg`, `not-yet/border`, `real/bg`, `real/border` | A state's step, on its Tag: amber 50 on amber 500 for not there yet, blue 50 on blue 300 for real (since 2026-12-11). The middle step keeps the plain chip |
| `plan/` | `done`, `in-review`, `in-progress/bg`, `in-progress/border`, `not-started/bg`, `not-started/border`, `current/border` | A phase's bar on a Plan strip (since 2026-12-11): slate for done, which needs no attention; solid blue for in review; blue 50 on blue 500 for in progress; slate 100 on slate 300 for not started; a dark outline for the phase the report is on |
| `action/`, `outcome/`, `actor/` | `action/stop/bg`, `action/stop/fg`, `action/redirect/bg`, `action/redirect/fg`, `outcome/refused/bg`, `outcome/refused/border`, `outcome/redirected/bg`, `outcome/redirected/border`, `actor/threat/border` | What a check does to a request and where a request ends (since 2026-12-22): red 100 on red 700 for what stops it, blue 50 on blue 700 for a redirect, an outcome in its chip's colour with a 1 px outline (red 300, blue 300), and red 400 around a sender that means harm. The primitives `red/100` and `blue/100` were added for them |

Two primitive families were added for them, `orange` and `fuchsia`, and three text styles, `Heading/Title` (Inter Semi Bold 20), `Body/Lead` (Inter Regular 16 on 24, for a report's summary) and `Body/Small` (Inter Regular 12). The general layer's icons (32 at first, 42 since 2026-12-22: Filter, Person, Bot, Refused, Edge, Script, Key, Redirect and Engine were added) are on the Components page beside the NestJS ones; they follow the same 16 px grid and stroke.

**Components**, on the Components page under "General layer":

| Component | Variants | Properties | Used for |
|---|---|---|---|
| Zone | Kind: Network (dashed), Internet (dashed), Owner (thin solid), Account (thin solid, a wallet, since 2026-12-23: an owner zone that is an account on a cloud, where OWNER would leave the reader asking "owner of what?"), Site (dotted), Engine (solid, its own icon since 2026-12-22), and since 2026-12-22 Edge (thin solid, a shield), Service (dashed), Script (dashed, a file of code), Step (dashed, a funnel, "STEP 1") | Name, Show name; Logo, Show logo (top-right, every kind); Step; Content slot | A boundary: what can reach what, whose it is, where it is. Zones nest. Engine is what the containers run on, such as Docker Engine on Linux: the same on every machine, unlike the machine around it, so what runs inside it and what runs on the machine itself are told apart. ⚠️ Drawn for a first review |
| Host | Kind: Development, Production, Rehearsal, Temporary | Name, Detail, Show detail; Show content (since 2026-12-23); Content slot | One machine. Its Environment badge says the kind; production is also outlined in orange. A host that holds nothing on a picture is drawn by its header alone, Show content off, with no empty space under it |
| Service | State: Running, One-shot, Off, Idle | Name, Image, Show image, Show badges; Badges slot | A container. The variant says how it runs; how far it is proved, its [state](#how-a-reports-picture-is-built), is a Tag, first in Badges, with Endpoint chips and other Tags after it |
| Store | Kind: Database, Volume, Archive, Folder, Remote copy, Account (since 2026-12-18, its icon Icon/Account), List (since 2026-12-22: a list a check reads for every request; the Folder icon) | Name, Detail, Show detail, Show badges; Badges slot | Where something is kept, and for how long. Laid out as a Service is since 2026-12-11: the kind beside the name, its state a Tag in Badges. Account is an account kept on another system, such as a trading account on a broker's server: what is kept there is a balance and its positions |
| External system | Kind: Live, Development, Emulated | Name, Detail, Show detail, Show badges; Badges slot | A system we do not run; Emulated is our stand-in for it. Laid out as a Service is since 2026-12-11, its state a Tag in Badges |
| Endpoint chip | Exposure: Internal, Private, Public | Label | A port and who can reach it |
| Tag | Step: Proved (the default, the plain chip), Not yet, Real (since 2026-12-11) | Label | A plain fact: an image, a restart policy, a profile; a part's state and the note on it; the label at the middle of a line that carries nothing. Only a state's own Tag takes a Step other than Proved: [its step](#how-a-reports-picture-is-built) |
| Edge | Kind: Call, Read (since 2026-12-22), Stands in for (added beside the three NestJS kinds) | — | Call: a service calling another, the arrow at the one called. Read: a part reading something every time it runs, dashed and lighter, the arrow at the one that reads; every `reads` is drawn so, and a dashed Call still means planned. Stands in for: an emulator and what it imitates, dotted and with no arrowhead since 2026-12-11, because nothing flows along it; a picture labels it with a Stands in for Tag at its middle |
| Status | Done, In progress, Waiting, Blocked, Not started | — | How far a piece of work has got: a phase's, on a report's header or a phase card. Never on a box, which has a state instead |
| Change | New, Changed, Removed | — | What this report changed. Laid on a node's top-left corner |
| Environment badge | Development (a wrench), Production (a person: the real clients it serves; a shield until 2026-12-23, which read as a defence), Rehearsal, Temporary, and since 2026-12-23 Preview (a pencil: every change) and Staging (a checked page: released versions only) | — | In a Host's header and a Report frame's; first in a part's Badges on a picture of two or more environments, and in the legend. Every kind has its icon |
| Proof card | Verdict: Pass, Fail, Pending | Id, Claim, Proof, Evidence, Show evidence | One item of a phase and how it was proved |
| Legend row, Legend | — | Meaning; Sample slot. Heading; Rows slot | Only the marks that appear on the picture. The Sample slot is a column 96 wide (since 2026-12-22), so the meanings start on one edge; a legend with a wider sample makes every slot hug a column frame that wide |
| Action chip | Tone: Stop (red), Redirect (blue), Change (grey) | Label | What a check or a transform does to a request, in a word ("Blocks", "Refuses", "Redirects", "Adds"), in JetBrains Mono 11. Exposed inside Check, Rule and Transform, so a picture sets its tone and word; a legend's sample (since 2026-12-22) |
| Check | — | Name, Stops; the Action chip, exposed | A protection a request passes: its name, what it stops in a reader's words, and what it does to a request it stops. 220 wide, a Service's corners and border, a funnel icon (since 2026-12-22) |
| Rule | — | Name, Stops, Lets through; the Action chip, exposed | One rule of a check, as a wide row, for a picture of a check's rules in the order they run: its name and chip in a 220 px column, then what it stops and what it lets through, each under a small heading (since 2026-12-22) |
| Transform | — | Name, Does; the Action chip, exposed | Something a request passes that changes it rather than stopping it, such as a header added on the way: a Check's shape with a key and a grey chip (since 2026-12-22) |
| Actor | Kind: Person, Bot; Threat: No, Yes | Name, Caption | Who sends requests to a system: a white pill, fully rounded, so it is never read as a part of it; a threat has a red outline and nothing else changes (since 2026-12-22) |
| Outcome | Kind: Refused, Redirected | Caption | Where a request ends: in its chip's colours, 4 px corners, so it reads as what the chip said would happen while the system's own parts keep 8 (since 2026-12-22) |
| Where it sits, Where it sits item | Item: Current: No, Yes | Path slot; an item's Show arrow and its Tag, exposed | A strip above a picture that shows one part of a larger one: the path the series follows, the current step outlined (since 2026-12-22) |
| Logo | Traefik, NGINX, Next.js, NestJS, PostgreSQL, Bash, GitHub Actions; for a Host's operating system, since 2026-12-11, macOS (the Apple mark), Linux, Ubuntu, Debian; Docker and Kubernetes; Cloudflare (since 2026-12-22) | — | The technology behind a box, or the operating system a Host runs, 16 px in its top-right corner: Service, Store, External system, Host and, since 2026-12-22, every Zone take it by `Logo` (a swap) and `Show logo` (off by default). Monochrome, in the neutral text colour, because colour means state in this layer. Drawn from Simple Icons (CC0); a new one is added the same way, one component per technology |
| Report frame | — | Eyebrow, Title, Summary, Show summary, Show meta (off by default: the badge, date and version are metadata the model keeps, not something the reader needs), Date and version, Source, Show plan (off by default, since 2026-12-11); Content slot; the badge exposed; a nested Plan strip, "Plan", between the eyebrow and the title | The page a report is exported from, 1440 px wide. Written for a reader who knows nothing of the plan: the eyebrow names the product, the plan strip says where this report stands in its plan, the title says in plain words what the picture shows, and the summary is a bulleted list in `Body/Lead`, 960 px wide, that says how to read it |
| Plan strip | — | Title, Count, Note; Steps slot, Key slot | Where a report stands in its plan (since 2026-12-11): one bar a phase, grouped by the phase's number, as wide as the phase's share of the work. The count, at the right of the title's row, says how many phases are in each status; the key under the bars lists only the statuses shown. The Steps slot holds a frame a group, its bars 2 px apart, the groups 12 px apart |
| Plan step | Status: Done, In review, In progress, Not started; Current: No, Yes | Label, Marker | One phase's bar and its number under it. Its width is set by whoever draws it, from the phase's share; Current outlines the phase the report is on and marks it "This report" above |
| Plan key item | Status: the same four | — | A line of a Plan strip's key: the status's swatch and its name |

**The example** is "Example / Shop installation" on the Examples page, in the light theme, the only one pictures are drawn in: the invented Shop's installation kit rehearsed on a laptop, as the report on phase 1 of its plan. Its edges and Change marks were placed by hand on top of the Report frame; a picture is now drawn from data instead ([system-pictures.md](system-pictures.md)), and the Shop's own model and view are in [`examples/system/shop/`](../examples/system/shop/.shchn). ⚠️ It was drawn before the rules below and breaks several of them: it has no single goal (the parts, the proof cards and the changes on one page), Status marks where states belong, images and ports nobody needs to see who reads which part calls which, lower-case names, and an arrowhead on its stand-in line; and since Store and External system took a header like a Service's, its emulator's name runs into its kind. It is to be redrawn by them ([plan, phase 7](plans/nestjs-visualizations.md#phase-7--draw-where-a-system-runs-and-report-on-work-as-it-lands-)).

### How a report's picture is built

Agreed with the user on 2026-12-11, while the first real report was reviewed. They hold for every picture of the general layer, and are written in each report's file as it is drawn.

1. **One goal first.** The one idea a reader takes away, written in the report as `goal`: for the Shop's phase 1, "which services the phase builds, and which of them calls which". The same parts can be on several pictures, each built for its own goal; what the parts were proved by is another goal, and so another picture.
2. **Only what the goal needs.** Every box, label and mark is there because the goal needs it. What is true and not needed is left out: an image, a port, a restart policy, how the stack is started, the machine that runs the checks.
3. **What the picture does not show is said beside it**, in the plan's text or the report's summary, in plain words, so that a reader guesses nothing.
4. **Names are titles**: each starts with a capital letter, in plain words ("Payment emulator", not `payments-emulator`).
5. **An arrow means that something flows or is called along it**, and points at the one called. A line between two things that carries nothing, as between an emulator and the system it stands in for, has no arrowhead and says what it means at its middle, with a Tag, so that it reads without the legend.
6. **The legend has a band of its own**, under the picture and across its width, set apart by a rule. No part of the picture shares its row, so the picture can grow in any direction without running into it.
7. **A column lines up on its leading edge.** A picture flows one way, and each step of the flow is a column whose boxes start at the same edge: the left one, when it flows to the right. A box set apart from the flow, as an outside system under the stand-in that imitates it, starts at the edge of the column it hangs from, not centred under one box.
8. **A report says where it stands in its plan, without dates or days** (agreed with the user on 2026-12-11). A Plan strip at its top shows every phase as a bar as wide as its share of the work, and marks the one the report is on. No date and no number of days is written on it: the sizes behind the bars are estimates, and a reader takes a number as a promise. The strip is drawn from the plan's own tables, never typed in, and shows the statuses as they were at the moment the report is pinned to.

9. **Plain words, each thing said once** (agreed with the user on 2026-12-23). The title says in everyday words what the picture shows, and names it: a phrase built on nouns ("The shop's services and their databases, machine by machine"), never a clause that opens with What, Where or How ("Where the shop's data lives and how it connects") (the user, 2026-12-25); each point of the summary is one fact a reader outside the team follows: no jargon where a plain sentence does ("if any one machine goes down, the cluster keeps working", not "etcd keeps a majority"), no ids, file names or internal references. The summary never says again what the legend says (what a colour means), nor what any reader already knows (that a proposal is not ordered yet).
10. **Every word and icon on a box means something to this reader** (2026-12-23). A kind word that explains nothing is swapped for one that does: the zone of a cloud account is an Account, not an Owner. An icon keeps one meaning on every picture, so one taken from another picture's sense is replaced (a shield says defence: it is not production's). Every badge of a kind carries its icon.
11. **A line is drawn only if the goal needs it and it leaves the others readable** (2026-12-23). A line whose meaning a box already says, and that makes its neighbours' labels read as each other's, is left out: an emulator's "stands in for" line, when its name and its Emulated tag say what it imitates.
12. **A picture can be shared as it is** (2026-12-23). Its source line says only where it stands, "Proposed on 2026-12-23" for a proposal; the documents it was drawn from and their paths stay in the view's comments. A proposal says it is one: nothing on a picture is agreed until someone said yes to it.
13. **Wide or narrow, decided for the screen it is read on** (2026-12-23). A picture for a wide screen flows left to right; one for a narrow screen is no wider than its text, what everything calls set under the rest ([placing rule 10](#placing-the-boxes)).

🔑 **Work has a status; things have a state.** Done, in progress and in review are words for work: a phase's, on the report's header, and never on a box. A box saying "Done" is read as "it works in production" when all that is meant is that it was built. So each part on a picture gets the state that answers its own kind's question, weakest to strongest:

| Kind | The question its state answers | Its states |
|---|---|---|
| Service | Does it work, and where? | planned · built · rehearsed · deployed · live |
| Store | Is the data kept, and can it come back? | planned · written · restorable · restorable to a second |
| External system | What may we do with it? | stand-in · no access yet · can connect · can read · can write |
| Connection | Does this call work? | planned (a dashed line) · works on the rehearsal · works on a real host (solid lines; the legend says which) |
| Host | Is the machine there? | planned · ordered · handed over · ready · running the suite (in its Detail line) |

- **A state is never stronger than its proof.** Nothing on a rehearsal's picture says deployed or live.
- **Partial is a note on a state, not a state**: a second Tag after the state, "Partial: 10 of 13 commands".
- **States may be left off the boxes only when the header says them all at once** ("Everything here is rehearsed on a laptop").
- **Each state is read from the plan's ticked boxes**, and changes when they do.

🔑 **A state's colour is its step, the same on every picture** (agreed with the user on 2026-12-11). Each kind's scale falls on three steps of how real a thing is, and the state's Tag takes its step's variant. Only the weakest and the strongest step take a colour: a picture stays grey where things are as its header says, and the colour shows where they are not. Green is never used for a state, since a green box is read as finished and working; it stays with Status and verdicts.

| Step | Tag | Service | Store | External system | Connection | Host |
|---|---|---|---|---|---|---|
| Not there yet | Not yet: amber | planned, built | planned | stand-in, no access yet | planned (dashed; the line takes no colour) | planned, ordered, handed over |
| Proved on a rehearsal | Proved: plain | rehearsed | written | can connect | works on the rehearsal | ready, and running the suite on a rehearsal or temporary host |
| Real | Real: blue | deployed, live | restorable, restorable to a second | can read, can write | works on a real host | running the suite on a production or development host |

A note on a state (partial, no restore until a later phase) stays a plain Tag: it qualifies the state, it is not a step of its own. Nothing on a rehearsal host is on the real step, whatever its state says.

On the boxes a state is the first Tag in the Badges slot, and its note the second; the Service's own State variant (running, one-shot, off, idle) says how it runs, not how far it is proved. In the report's file each part has `is:` for its state and `note:` for the note on it.

#### Placing the boxes

Agreed with the user on 2026-12-11, after a layout engine's placement of the first real report read worse than the one drawn by hand: **where each box goes is decided once per picture, by Claude or a person, by the rules below, and kept with the picture as data.** Every redraw follows it, so a changed state, note or name needs no one to place anything again. Placement is decided again only when the picture gains or loses a box. A layout engine may offer a first draft; it does not decide.

The placement is columns, each a list of boxes from top to bottom, for each container on the picture (a host, a zone), and the boxes set apart from the flow, each with the box it hangs from. For the Shop's installation:

```yaml
layout:
  direction: right
  columns:
    private: [[gateway, monitor], [router], [web, admin, api], [migrations, db, payments-emulator]]
    laptop: [[private], [ops, backups]]
  below: { payments: payments-emulator }
```

1. **The columns follow the flow the goal is about.** The first column is where the flow enters (for an installation, what is reached from outside); each next column is what the one before hands its work to. For the Shop: the entry, the routing, what the router sends to, and what those reach.
2. **A column holds boxes of one role in the flow**, and you can name it: the entry, the routing, the applications, the data and its stand-ins. A box that fits no column's name is in the wrong one.
3. **What watches or runs the others does not start the flow**, even when its arrows point into it. A watcher sits in the column of the first thing it checks, under it. A person's tool, or anything else that acts on the whole, comes after the flow, in a column of its own, outside the zone it acts on when it runs outside it.
4. **What belongs to a box sits next to it**: a store under the one that alone writes it (the backups under the operator's tool); a real system under the stand-in that imitates it, set apart from the flow (rule 7).
5. **Within a column, a box sits level with what calls it**, or with most of its callers, so that lines run short and straight; the box the main path goes through stays in the middle. A column is centred on its row, so a box alone in a column beside a taller one can end up level with nothing: then the placement says which box it sits level with, under `level`, and its column moves until the two share a middle.
6. **Fewer crossings first, then shorter lines, then fewer bends.** A line never runs under a box.
7. **A planned box takes the place it will have when built**, so the picture does not move when it lands.
8. **When a box comes or goes, move as few others as possible.** Readers lay the pictures of successive phases side by side.
9. **The legend is not placed**: it has its own band (rule 6).
10. **A narrow picture keeps one column** (2026-12-23): what everything calls goes under the container it is called from, in the same column, and the lines into it run down a channel beside the column, each label on its own run out of the container; its frame says `width: narrow` ([system-pictures.md](system-pictures.md#drawing-a-view)).

**A real system's report** is drawn in a private file that takes the design file as a published library, and what it shows is kept beside the system's code, in its `.shchn/reports/` (the [plan's decision](plans/nestjs-visualizations.md#decisions-this-forces)).

**Drawn from data since 2026-12-11.** A picture of the general layer is made from a project's model and a view, its boxes placed once by the rules above and kept in the view, and drawn from the published library, by a Figma plugin with no LLM or through the connector: [system-pictures.md](system-pictures.md). **Not built yet:** the general layer in `tokens.css` and the web viewer's components. The rest of phase 7's list (Process, Actor, the other edges, the safety, time, progress and number components) is drawn when a report first needs it.

## Adding a concept

A component or variant a picture needs is drawn first in that picture's own file, next to it, and moved into the library once the picture is finished, with an invented example (agreed with the user on 2026-12-23): the picture's review shapes it, and the library only gains what a finished picture used. A variant cloned inside its set loses its bindings and is bound again by hand ([the trap](system-pictures.md#traps-of-the-plugin-interface-met-building-it)).

1. Draw it in Figma as a component or a new variant, with its tokens.
2. Add what it needs to the model in [`src/core/nest/model.ts`](../src/core/nest/model.ts).
3. Add its rule to [`src/core/nest/scene.ts`](../src/core/nest/scene.ts) and its row to the mapping table.
4. Cover the rule in [`test/nest.test.ts`](../test/nest.test.ts).
5. Build it as a React component in [`src/web/nest/components.tsx`](../src/web/nest/components.tsx), with its size in `sizes.ts`.
6. Add it to an example model, draw the picture in Figma and open it in the viewer.

## Not drawn yet

- Which providers a module exports. A reference names the module it points into, but nothing in that module marks the provider as exported.
- A module that is both global and dynamic: the Module component shows one of the two, and the mapping picks Global.
- Routes with other methods (`@All`, `@Options`, `@Head`): the Route component has five.
- Global enhancers in the structure view: they appear only in request views.
- The Decorator component (param, composed, metadata) has no place in either view yet.
- The way from a route to its request view, in the Figma pictures. In the viewer a click on the route opens it.
