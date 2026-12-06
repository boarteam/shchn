# NestJS visualizations

A visual language for NestJS: a drawn form for each concept of the framework, and the tools that draw an application with it. [The plan](plans/nestjs-visualizations.md) says what is being built and in which order; this page holds what already exists.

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
- **The picture must be in the design file itself.** Drawing in another file, which is where pictures of private applications belong, needs the components published as a library and imported by key.
- **One script is at most 50,000 characters**, the connector's limit. The Shop example is 20,000.

## Adding a concept

1. Draw it in Figma as a component or a new variant, with its tokens.
2. Add what it needs to the model in [`src/core/nest/model.ts`](../src/core/nest/model.ts).
3. Add its rule to [`src/core/nest/scene.ts`](../src/core/nest/scene.ts) and its row to the table above.
4. Cover the rule in [`test/nest.test.ts`](../test/nest.test.ts).
5. Add it to an example model and draw the picture.

## Not drawn yet

- Which providers a module exports. A reference names the module it points into, but nothing in that module marks the provider as exported.
- A module that is both global and dynamic: the Module component shows one of the two, and the mapping picks Global.
- Routes with other methods (`@All`, `@Options`, `@Head`): the Route component has five.
- Global enhancers in the structure view: they appear only in request views.
- The Decorator component (param, composed, metadata) has no place in either view yet.
- The way from a route in the structure view to its request view.
