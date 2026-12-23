# Pictures of a system, drawn from data

How a picture of where a system runs (the general layer of the design system) is made from files rather than drawn by hand: a model of the system that every picture shares, a view per picture, extractors that write the model from what a project already has, and a renderer that draws a view in Figma with no LLM in the loop. [The plan](plans/pictures-from-data.md) says what is being built and in which order, [the decisions](decisions/system-pictures.md) say why it is built this way, and this page holds what exists.

| Document | Why it matters here |
|---|---|
| [nestjs-visualizations.md, the general layer](nestjs-visualizations.md#the-general-layer) | **The components the pictures are built from**, and the rules a picture is built by: one goal, only what it needs, a state per kind of thing |
| [`examples/system/shop/`](../examples/system/shop/.shchn) | **A whole project's pictures**, invented: a Compose fragment, a hand fragment, a plan and a view. The tests read it, and pin a copy of it in repositories of their own |
| [decisions/system-pictures.md](decisions/system-pictures.md) | **Why** fragments with one writer, provenance on every fact, sizes measured in Figma, placement as data decided once per picture, a plugin rather than the connector, a plan's shares and never its sizes, and a report pinned to its sources' commits |
| [nestjs-visualizations.md, "Placing the boxes"](nestjs-visualizations.md#placing-the-boxes) | **The rules a placement is decided by.** `npm run system -- place` reads them from there; they are kept nowhere else |

## The files

A project keeps its pictures beside its code, in `.shchn/`:

```
.shchn/
  config.yaml          the design file and the library; the extractors' settings; what to capture; defaults
  rules.md             the project's own rules for its pictures, read by the shchn skill after shchn's
  local.yaml           this machine's own, never committed: where other repositories are, settings kept private
  .gitignore           local.yaml
  model/               the system: fragments, merged by id
    compose.yaml       written by an extractor; never edited by hand
    evidence.yaml      written from evidence/
    hand.yaml          what no extractor reads yet
  plans/
    installation.yaml  a plan its reports draw, written by the plan extractor: phases, statuses, shares
  evidence/
    laptop-os.yaml     a command's answer, kept when captured
  views/
    installation-1.yaml   one picture
  locks/
    installation-1.yaml   what a pinned picture was drawn from, for when its sources cannot be read
  measures/
    installation-1.json   the sizes Figma measured, kept by the measure pass: what the SVG is laid out from
```

**`rules.md`** is what a session drawing the project's pictures follows beyond shchn's rules: who reads them, where they are drawn and shipped, the names that never go into shchn, and any rule of shchn's it replaces, named as "Instead of picture rule 13" or "Instead of step 2" of the [`shchn` skill](../skills/shchn/SKILL.md). A rule it does not name a replacement for adds to shchn's. The skill reads shchn's rules, the person's own and the project's at the start of every session that draws, and writes each rule a review states where it holds.

**`local.yaml`** is this machine's and stays out of git: `sources:` names the repositories outside the project by a name the committed files use (`plans: /home/me/projects/handbook`), and its `extract:` is laid over `config.yaml`'s, key by key, for a setting that must not be committed, such as the path of a plan in a private repository.

### The model

One model per project, shared by all its pictures, and not tied to any of them: it holds more than a picture draws (images, profiles, health checks, volumes). It is merged from **fragments, each with one writer**: an extractor, which writes its whole file every time it runs, or a person (`writer: hand`). **Every fact keeps its writer and where it was read**, so a picture can say what it rests on.

```yaml
writer: hand
read: [deploy/README.md]
elements:
  - { id: laptop, kind: host, type: rehearsal, title: A developer's laptop, source: deploy/README.md }
  - { id: api, title: API, tech: nestjs }            # the rest of api comes from the Compose fragment
relations:
  - { from: proxy, to: api, kind: calls, source: deploy/nginx.conf }
  - { from: payments-emulator, to: payments, kind: stands-in-for, label: Stands in for }
states:
  - { of: api, is: rehearsed, proof: "deploy/check.sh: step 3" }
  - { of: proxy -> api, is: works on the rehearsal, proof: "deploy/check.sh: step 3" }
overrides:
  - { fact: payments-emulator.kind, why: "a container to Compose, but the outside system it stands in for" }
```

| Element `kind` | What picks its variant | Its states, weakest to strongest |
|---|---|---|
| `host` | `type`: development, production, rehearsal, temporary | planned · ordered · handed over · ready · running the suite |
| `zone` | `type`: network, internet, owner, account (an owner zone that is an account on a cloud: "Our AWS account"), site, engine, edge, service, script, step (a step's `step`, its number) | planned · built |
| `service` | `runs`: always, one-shot; `off: true` while switched off | planned · built · rehearsed · deployed · live |
| `store` | `type`: database, volume, archive, folder, remote-copy, account | planned · written · restorable · restorable to a second |
| `external` | `type`: live, development, emulated. With `role: sender`, who sends requests: `actor` (person, bot), `threat: true`, `caption` | stand-in · no access yet · can connect · can read · can write; a sender has none |
| `outcome` | `type`: refused, redirected: where a request ends; `caption`, what the sender gets | none: it is as real as the check that sends a request there |
| a relation, as `from -> to` | | planned · works on the rehearsal · works on a real host |

Every element may have `in` (what holds it), `title` (its name on a picture, a title with a capital letter), `tech` (the technology behind it, for its logo; a zone's too, in its top-right corner), `env` (the environment it belongs to: development, production, rehearsal, temporary, preview, staging; any other is an error) and any other property. A `service` with `role: check` is a protection a request passes: `does` (what it does to a request it stops: blocks, challenges, refuses, redirects), `stops`, `lets_through`, and `action`, its chip's own words where `does` does not say them ("Blocks for a day"). A `service` with `adds` and no role is something a request passes that changes it. Relations are `calls`, `starts`, `reads`, `writes`, `starts-after` (start order, never drawn) and `stands-in-for`. A state has a `proof`, and is never stronger than it; `note` is said after it ("partial: no restore yet").

**Merging.** Elements join by id. A fact two writers give differently is an error, unless the hand fragment lists it under `overrides` with the reason, `<id>.kind` included. The same fact from a person and an extractor is the extractor's: it is read, not given. An element is declared by the extractor that saw it, where one did.

### A view

```yaml
goal: Which services phase 1 builds, and which of them calls which.
frame:
  eyebrow: SHOP · INSTALLATION · PHASE 1
  title: What the shop's installation kit is made of, and how its parts connect
  summary: ["Everything here is rehearsed on a laptop.", ...]
  source: "Reports on: the installation plan, phase 1"
  width: narrow                     # optional: as wide as its text, 1056 px, for a narrow picture; 1440 by default
show: [laptop, payments]            # each with everything it holds
hide: [mailer]                      # left out, with everything it holds
relations: [calls, starts, writes, stands-in-for]
titles: { worker: Order worker }    # this picture's own name for an element
legend: { call: "Calls, and works on the rehearsal; the arrow points at the one called", environments: { preview: "A part of preview, which gets every change" } }
layout:                             # where each box goes: decided once, see below
  direction: right
  columns:
    private: [[gateway, monitor], [router], [web, admin, api], [migrations, db, payments-emulator]]
    laptop: [[private], [ops, backups]]
  below: {payments: payments-emulator}
  level: {router: gateway}            # optional: a box whose column moves so that it sits level with another
drawn: { page: Installation, frame: "12:345" }
status: in review                   # a report's: its phase's status
as_of: 2026-12-11                   # follows HEAD; pinned when the phase lands (below)
plan: { id: installation, phase: "1", title: THE INSTALLATION PLAN }
```

The strip draws no title, no count and no marker over the report's own bar: the eyebrow above it already names the plan and the phase, the bars show where its phases stand, and the report's bar is outlined. `plan.title` and `plan.count` only name the strip for a screen reader on the page; a `marker` is still read and not drawn.

`logos` (on by default) and `images` turn those marks on and off. `states` is `steps` by default: each part's state is a Tag in its step's colour, amber for not there yet, the plain chip for proved, blue for real ([the mapping](nestjs-visualizations.md#how-a-reports-picture-is-built)), its note a plain Tag after it; `plain` draws every Tag alike, `none` draws no state and every line solid, for a picture whose header says the states at once (on a picture of plans, a dash would say nothing). `drawn` is where the picture is; the plugin writes `frame` back after it draws.

### Where the boxes go: the placement

**Where each box goes is decided once per picture, by Claude or a person, by the rules in ["Placing the boxes"](nestjs-visualizations.md#placing-the-boxes), and kept in the view** as `layout.columns`: for each container on the picture (a host, a zone; `picture` for the top level when it holds more than one box), its columns from left to right, each a list of the boxes it holds from top to bottom. A zone is a box of its host; a container holding one box needs no entry. `layout.below` maps a box set apart from the flow to the box it hangs from (an outside system under the emulator that stands in for it). `layout.level` maps a box to the box it sits level with (rule 5): a column is centred on its row, so a box alone in a column beside a tall one sits in the middle, wherever what calls it is; with `level` its column moves, inside its container, until the two share a middle, and a line between them runs straight across. The box named must be placed first, in an earlier column or container; otherwise the column stays centred and the layout says why. Every redraw follows the placement, so a changed state, note or name needs no one to place anything again; it is decided again only when the picture gains or loses a box.

```bash
npm run system -- place <project> <view>                  # the brief: the rules, the boxes, the lines, the placement there is
npm run system -- place <project> <view> --write <file>   # check the answer, a `layout:` block, and write it into the view
```

The brief is what Claude reads to place the boxes; the rules are read from the docs, never copied. `--write` refuses a placement that leaves a box out, places one twice or puts one in a container it does not sit in, and otherwise writes the block into the view, keeping the rest of the file and its comments. The check fails on a placement that misses a box; a view with none yet is drafted by ELK, and says so.

### A report's plan

A report names its plan (`plan:`), and the Report frame shows the plan as a strip across its header, the **Plan strip**: a bar per phase, in the plan's order, grouped by the phase's number, each as long as its **share of the work** and coloured by its status (Done, In review, In progress, Not started). The report's own phase is outlined (Current), **in the report's own status**, which knows first: a phase whose work waits for review is "in review" on its report while the plan still says in progress. Under the bars, the phases' ids and a key of the statuses drawn; a note beside the key only where the view gives one.

**Names**, for a page that lists the plan: its `title`, a name per group and per phase, all optional. The extractor writes them only when the project allows the plan's own words to be shown (`names: plan`: the first heading up to a dash, each "Phase 2 — …" heading, each status row's `Phase` cell, without their status marks). Three more settings, for a page that lays plans out side by side: `stage: Stage`, the status table's column of the delivery's stages, of which each phase takes the first number standing alone (`Before 3` is 3; `Before 4c`, which names a phase, and a cell starting "No stage" give none); `sizes: equal`, for a plan whose size table gives no size per phase, so that every phase is drawn with the same share; and `skip: ["0"]`, the phases left out, such as the drafting of the plan itself. A hand file beside the plan, `plans/<id>.names.yaml` (`title`, `groups: {"2": Backups}`, `phases: {2a: …}`), wins over them, and names nothing the plan does not have.

The plan comes from the **plan extractor**, which reads a plan written in Markdown and writes `plans/<id>.yaml`: each phase's id, group, status and share. **A plan's sizes are never written**, only shares, which add up to 1: sizes may be estimates no one has agreed to, and a picture shows proportions. The bars' widths are worked out in the layout ([`plan.ts`](../src/core/system/plan.ts)): the strip's width less 12 px between groups and 2 px between the bars of a group, shared in proportion; no bar under 26 px, those fixed at it and the rest shared again; rounded on the running total, so the bars end exactly at the strip's edge. The strip's width is the Report frame's, less an inset the measure pass reads from the library.

## Pinned: a report as it was

A report shows its phase **as it was when the phase landed**, however its sources move after. While the phase is open, the report **follows HEAD**: it is drawn from the sources as they are. When its status becomes done, it **pins itself** at the next `extract` (or `npm run system -- pin <project> <view>`): its `as_of` gets each source's commit, and a lock is written.

```yaml
as_of:
  date: 2026-12-14
  commits: {self: 3f2a9c1…, plans: 9b1e0d4…}   # the project's own repository, and each other one it reads
```

A pinned report is drawn from **its sources at those commits, by today's extractors**: each extractor reads its files as the commit has them (unpacked into a temporary folder by `git archive`), the hand fragment and the evidence are read as committed, and each plan as its own repository had it, so the strip keeps the statuses of that day. The view itself is today's: a redraw is today's renderer, library, placement and selection applied to the data as it was, and a newer extractor may find more in the old sources than the first drawing did. A pin refuses while anything it reads has changes not committed: it names commits.

**The lock**, `locks/<view>.yaml`, holds the fragments and plans as read at the pin. It is used only when the sources at those commits can no longer be read (a repository not on this machine, an old file today's extractor no longer reads), and the check says when a picture is drawn from it.

**Evidence: what no file holds.** A fact read from a running system (what `docker version` answers, a host's operating system) is captured into a committed file, so that a pin can name it like any source:

```yaml
# config.yaml
capture:
  laptop-os:
    run: uname -s                              # run by the shell, in the project's root, only by `capture`
    element: laptop
    fact: os
    values: { Darwin: macos, Linux: linux }    # optional: the answer's value in the model
  engine-platform:
    run: docker version --format '{{.Server.Os}}/{{.Server.Arch}}'
    element: engine                            # a zone of type engine, inside the host it runs on
    fact: platform
```

`npm run system -- capture <project> [<name>]` runs each command and writes `evidence/<name>.yaml` (the command, the day, its answer and the fact it gives); `extract` turns the evidence into `model/evidence.yaml`. A capture runs what `config.yaml` says: run it only in a project you trust.

## The check: what a picture rests on

```bash
npm run system -- check <project> [<view>]
```

Errors (an id the model lacks, a name that is not a title, a state with no proof, a plan or phase that is not there), warnings (a part with no state, a fact with no source, a done report that still follows HEAD, a pinned one drawn from its lock), and **the backlog**: every drawn fact that only the hand fragment gives, counted by kind. The next extractor is the one that takes the most of it away.

```
installation-1: 66 facts drawn, 22 of them extracted (33%), 44 by hand
  by hand, by kind (the backlog):
     11  state: proxy, web, api, ...
     10  title: private, proxy, web, ...
      6  relation: calls: proxy -> web, ...
```

## The extractors

```bash
npm run system -- extract <project> [<name>]
```

runs those `config.yaml` lists under `extract:`, each writing `model/<name>.yaml` (the plan extractor `plans/<id>.yaml`), turns `evidence/` into `model/evidence.yaml`, then loads the whole model so that a disagreement shows at once, and pins each report whose phase is done.

| Extractor | Reads | Writes |
|---|---|---|
| `compose` | Asks Docker (`docker compose config`, every profile, nothing interpolated) for `file`; `env` files name the images | Each network as a zone; each service (a database's image makes it a store) with `in`, `runs`, `profile`, `image`, `tech` for a known image, health check, published ports; named volumes; `depends_on` as `starts-after`; volume mounts as `reads` or `writes` |
| `proxy` | An nginx configuration or template (`file`), the proxy's service id (`service`), the template's placeholders (`env`) | A `calls` from the proxy to each upstream a `location` passes to, the locations in its source |
| `plan` | Per plan id: a Markdown plan (`file`, in the repository `from` names, the project's own by default) with a **status table** (a column of phase ids, `#`, and a mark in each row's first cell: ✅ done, 🔍 in review, ⏳ in progress, ⬜ not started) and a **size table** (a column naming the phase, `Part`, and its size, `Size`: a number or "a to b", whose middle counts; ¼ ½ ¾ allowed; only a cell's first number or range). Columns and marks can be renamed (`id`, `part`, `size`, `marks`) | `plans/<id>.yaml`: the phases that have a size, in the status table's order, grouped by the number their id starts with, each with its status and **its share of the sum**, never the size; the repository and the commit that last changed the plan, and its path only when it is the project's own |
| `cloudflare` | A reading of Cloudflare's API for one zone (`file`), which `fetch` writes: each Ruleset Engine phase's rules (id, name, action, enabled), its ruleset's version and day, and the zone's IP access rules (mode and the kind of thing named). Never an expression, a rate limit's numbers, an address, a header or a note | The zone, as a zone of type `edge`; each phase it uses as a check inside it (`role: check`, `does` from its enabled rules' actions, `rules` counted, `home` its page in the dashboard), with a `calls` from each phase to the next in the order Cloudflare runs them (custom rules, rate limiting, managed rules); the IP access rules as a check with no call, since Cloudflare evaluates them outside that order; a state per check, `live` while one of its rules is enabled in an active zone, its proof the ruleset's version. `checks` picks which (the request header transform only when named), `ids` names them as the model already does, and `rules: true` writes each rule as an element too, `part_of` its check, with the link to its own page, each enabled rule calling the next in its ruleset's order and the last of a phase the first of the next |
| `marks` | The `shchn:` comments in the files `files` lists, in the repository `from` names (the project's own by default), from its working tree or at `ref`: what a developer wrote beside the code it describes | An element per mark, with the facts it gives and its file as `source`; a relation for each id it names under a relation kind (`calls: [web]`, or `{ to: api, label: /api/ }`) |
| NestJS | [`tools/nest-extract.cjs`](../tools/nest-extract.cjs) | An application's inside: [nestjs-visualizations.md](nestjs-visualizations.md) |

### Fetched: what a service's API answers, kept as a file

```bash
npm run system -- fetch <project> [<name>]...
```

An extractor reads files, so that a pin can read it at a commit. What only a service's API can say is fetched first: the answer is cut down to what the extractor reads and written to the extractor's `file`, committed like any source, and `extract` reads that. A fact changed in the service's dashboard then shows as a change to a file, with a day. Only `cloudflare` fetches. It asks with GET only, with a read-only token taken from the variable `token` names (`CLOUDFLARE_API_TOKEN` by default), in the environment or the project's `.env`, and never printed:

```yaml
extract:
  cloudflare:
    file: .shchn/sources/cloudflare.yaml   # written by fetch, read by extract
    domain: shop.example                   # the zone, as Cloudflare names it
    token: CLOUDFLARE_API_TOKEN
    ids: { custom: edge-rules }            # optional: the ids the model already gives
```

The token needs, on that zone only: Zone Read, Zone WAF Read (the rulesets), Firewall Services Read (the IP access rules), and Transform Rules Read for the request header transforms. A phase the token may not read is noted and left out, never taken for absent; a managed ruleset that runs with no rule in the zone is not seen.

### Marked: what is written beside the code

Some facts live in code no extractor understands: an Apache section that refuses a request, the PHP file a server runs before every page, a script cron starts. Rather than keep them in the hand fragment, far from the code, a developer writes them **in a comment inside the code they describe**, and the `marks` extractor reads them back. The comment moves with the code, goes when the code goes, and is reviewed with it; a pin reads it as the pinned commit of its repository had it. It is still a person's words, not a reading of what the code does: the extractor proves only that the code carrying them is in the repository.

A mark starts with `shchn:` right after a comment leader (`#`, `;`, `//`, `/*`, `*`, `--`). It is YAML: a block of the comment lines indented under it, or a mapping on the same line. Every key is a fact of the element, except the relation kinds (`calls`, `reads`, `writes`, `starts`, `starts-after`, `stands-in-for`), which name the ids it points at; `id` is required, and `source` is the file itself:

```apache
# --- Only the edge reaches the shop ---
# shchn:
#   id: gateway
#   kind: service
#   role: check
#   does: [refuses]
#   title: Only the edge
#   calls: [web, { to: api, label: /api/ }]
<If "-z req('X-Edge')">
    Require all denied
</If>
```

```php
// shchn: { id: cart-guard, kind: service, title: Cart guard, reads: [db] }
```

```yaml
extract:
  marks:
    from: code                    # optional: a repository local.yaml names
    ref: origin/main              # optional: read the files at this ref, not from the working tree
    files: [deploy/gateway.conf, web/front.php]
    marker: diagram               # optional: the word that starts a mark; shchn by default
```

`marker` lets the code say what a comment is for rather than which tool reads it: with `marker: diagram`, a mark starts `# diagram:`, and the code's readers need not know shchn.

With `ref`, the files are read as that ref has them, as last fetched, whatever branch the repository's checkout is on: a picture of what runs follows the branch that is deployed, not a checkout someone else is working in. A pin then names the ref's commit, and a working tree with changes does not stop it.

A listed file with no mark is noted; a mark that is not a mapping, has no id, or marks an element another mark already has, stops the extraction with the file and line. A fact both a mark and the hand fragment give the same way counts as the mark's; one they give differently is an error unless the hand fragment overrides it.

## Drawing a view

A view and the model become a **scene** ([`src/core/system/scene.ts`](../src/core/system/scene.ts)): which component draws each box, with which variant, text, logo and tags, which container holds it, and the edges. Box sizes are never guessed from text: **Figma builds each box once and measures it**, and the places follow from those sizes and the placement ([`layout.ts`](../src/core/system/layout.ts)), with no choice left:

- each container's columns side by side, **40 px** apart, **80 px** beside a column that holds a container (a zone and what sits beside it on the host), **less the sides of a container that only wraps another** (an engine around a network), so that the wrapper does not widen its row, and never under 40, and **as wide as the widest label of a line that turns in the channel** with 12 px on each side of it; the boxes of a column **28 px** apart, **lined up on its leading edge** (rule 7); each column centred on its row;
- a container as large as its padding, measured from its Content slot, and its columns;
- a box set below **40 px** under everything, at the leading edge of the column of the box it hangs from, a straight line down from that box's middle;
- a line's label at the middle of the longest stretch between the container borders it crosses **that the label fits along** with 12 px at each end (the longest of all where none does), so that it sits in a gap and never on a border; a label no stretch is long enough for goes **beside its line**, right of one that runs down and above one that runs across, so that it hides no arrowhead; **a line that shares part of its way with another** (lines into one box, joining on the way) carries its label on **the first stretch of its own** it fits along, counted from the box it leaves, since a label on the shared part could be either line's;
- **a top-down flow** (`direction: down`) is the same placement turned a quarter: each list under `columns` is a row, top to bottom, its boxes left to right and lined up on the row's top, and every rule above holds turned (rows 40 px apart, lines through the gaps between rows, a label's channel as tall as it needs). `below` keeps its place under everything;
- **lines through the gaps between columns**: from the side facing the box called, turning in the channel just before that box's column (backwards from the left side, turning after it); straight across when the two share at least 20 px of a row; straight down within a column. **Lines into one box that turn in one channel**, one of them labelled, turn **32 px before that box's column**, the channel widened to hold the widest label as well, so that each keeps a run of its own across it for its label. A line that would still run under a box is reported, and the boxes are to be placed again;
- **down a channel beside a column**: a line between two boxes of one column, or between what two boxes of one column hold, that cannot run straight down (they share no width, or a box is in the way) leaves from its **right side**, runs down a channel right of the column, as wide as the widest label of a line in it with 12 px on each side, and comes back into the other box's right side. It is how **a narrow picture**, one no wider than its text, reaches what sits under everything: the placement puts that box in the same column, under the container it is called from (the Shop's `picture: [[laptop, payments]]` rather than `below: {payments: payments-emulator}`), and every line into it runs down the channel, each label on its own run out of the container. Its frame says `width: narrow`: the Report frame is then as wide as its text, 960 px and its margins, wider only for a picture that needs it, and never the usual 1440.

A view with no placement yet is drafted by **ELK** (layered, containers nested, the flow's columns on their leading edge) and the command says it is a draft.

| In the model | Component | Variant | On it |
|---|---|---|---|
| host | Host | Kind from `type` | Name; Detail = its state; its operating system's logo from `os` (macos, linux, ubuntu, debian); drawn by its header alone (`Show content` off) when it holds nothing on the picture, with no empty space under it |
| zone | Zone | Kind from `type`; each kind's icon is its own, and its `tech`'s logo goes in its top-right corner (`Logo`, `Show logo`), an engine's Docker's when it names none | Name, then its `platform` where it has one: "Docker Engine · linux/amd64"; hidden (`Show name`) when it only repeats the kind, as "The internet" does; a step's `Step`, "Step 1" |
| service | Service | State: Running, One-shot, Off | Name; its state, then its note, as Tags: the state's in its step's variant (Not yet, Proved, Real), the note's plain |
| `env`, on a picture of two or more environments | Environment badge, first in a Service's, Store's or External system's Badges | Kind from `env` (Preview, Staging, Production, Development, Rehearsal, Temporary) | Colour marks the environment as it marks a state; a picture of one environment draws none, and a host's kind is its own badge |
| store | Store | Kind from `type` | Name; state and note as Tags |
| external | External system | Kind from `type` | Name; state and note as Tags |
| external, `role: sender` | Actor | Kind from `actor` (Person, Bot); Threat Yes for `threat: true` | Name; Caption |
| service, `role: check` | Check, or Rule on a view with `checks: rows` when it says what it lets through | | Name; Stops (and Lets through); its exposed Action chip: `action`, or what it `does` ("Blocks or challenges"), Tone Redirect for a redirect, Stop otherwise |
| service with `adds`, no role | Transform | | Name; Does; a Change chip, "Adds" |
| outcome | Outcome | Kind from `type` (Refused, Redirected) | Caption |
| calls, starts, writes | Edge | Call | Dashed while the connection is planned |
| reads | Edge | Read | From what is read to the one that reads it, dashed grey; none where a call or a write joins the two already |
| stands-in-for | Edge | Stands in for | No arrowhead; a Tag at its middle |
| `tech` | Logo | | postgresql, traefik, nginx, nextjs, nestjs, bash, github-actions, docker, kubernetes, cloudflare |
| a report's plan | Plan strip, in the Report frame (Show plan) | Plan step: Status, Current; Plan key item: Status | A group of bars per phase number, each bar's width from the layout; the count, the key, the note |

The legend has a row for each chip word first ("Blocks", "Refuses"; a check's `action` as it is), in the model's order, its meaning the view's (`legend: { chips: { Refuses: "..." } }`) or a plain default; then a row for each environment whose badge marks a part, its meaning the view's (`legend: { environments: { preview: "..." } }`) or "A part of preview"; then a row per kind of line (`call`, `planned`, `read`, `stands-in-for`); then a row for each step on the picture when a Not yet or Real Tag is there, beside the Proved one, each with a Tag of its step and the states it names ("Not there yet: planned, a stand-in, no access yet"). The samples stand in one column, 96 wide or as wide as the widest sample, so that every meaning starts on one edge. The picture is a Report frame with the view's text, whose Content slot holds a Body: the Picture (containers resized to their places, edges as lines along ELK's routes in the library Edge's own style, then **each container's name over the lines, on a plate the colour of what is behind it**, boxes on top, labels), then **the legend in a band of its own** (rule 6): across the picture's width, 24 px below a 1 px rule drawn in the legend's own border colour, holding only the marks that appear. The legend is never part of the layout, so nothing of the picture shares its row. A line that crosses a container's name passes under it, wherever the layout routes the line: the name is never moved out of a line's way (a padding that shifts it only fits one route, and reads as a mistake). The SVG draws it the same way. Components are imported from the published library by the keys in [`tools/figma/library.json`](../tools/figma/library.json), so it draws in any file that uses the library.

### With the plugin: no LLM

```bash
npm run system -- plugin                 # once: builds out/figma-plugin
npm run system -- serve <project>        # while drawing: the project's views, on this machine
```

Import `out/figma-plugin/manifest.json` once in Figma's desktop app (Plugins → Development → Import plugin from manifest…). In the file the pictures live in, run **shchn: draw a system**, pick a view and where it goes (in place of its frame, beside it, or apart), and **Draw**: the plugin measures, the server lays out, the plugin draws, and the server writes the new frame into the view. A rebuild needs no new import. **Index the library**, run in the design file, writes `library.json` again after the library gains a component.

### Through the connector

When a session must draw (Claude's Figma connector, `use_figma`, at most 50,000 characters a script):

```bash
npm run system -- draw <project> <view> --measure --out measure.js       # run it; keep what it returns
npm run system -- draw <project> <view> --measures result.json [--replace [<id>]] [--beside <id>] --out draw.js
```

`--beside` puts the picture 160 px to the right of another frame, at its top, every time it is drawn; with `--replace` too, it takes the place of an earlier picture of its own there, so a redraw beside a reference picture (the hand-drawn one it is compared with) never touches the reference. `npm run system -- scene <project> <view>` prints the scene alone, the way to check the mapping without Figma. `npm run system -- library` prints the script that reads the library's index.

### Without Figma: SVG and PNG

```bash
npm run system -- svg <project> <view> --out picture.svg [--png picture.png --scale 2] [--body | --full]
npm run system -- text <project> <view>     # the frame's text, as Markdown, for the page a body-only image is shown on
```

`--body` draws the picture and its legend alone, with no margin: no eyebrow, plan, title, summary or source, which a page that shows the image carries as its own text instead (`text` prints them). A project that always ships its images that way says so once, in `config.yaml`, and `--full` overrides it for one image:

```yaml
defaults:
  direction: down     # every view's flow, unless its layout says otherwise
  frame: page         # the frame's text is the page's, not the image's: svg draws the body alone
```

The same scene and placement as one standalone SVG ([`svg.ts`](../src/core/system/svg.ts)), for a page or an image built from the same data, with no Figma and no LLM. The boxes are where the placement puts them, **at the sizes Figma measured**: the measure pass keeps them with the view, `measures/<view>.json` (the plugin's draw and `draw --measures` both write it), and the SVG refuses a view never measured, or one that gained a box since. Inside each box everything is the library component's own: its paddings, gaps, colours (the Light mode of the Color collection, mirrored in [`svgTheme.ts`](../src/core/system/svgTheme.ts)), text styles, icons and logos. The text is measured by HarfBuzz with Inter and JetBrains Mono (the `@fontsource` files, OFL) and set where Figma sets it.

**Nothing is loaded from outside the file**, so it shows the same in an `<img>`, a `blob:` URL or a viewer: the icons and logos are inline, from [`tools/figma/assets.json`](../tools/figma/assets.json), and the fonts are embedded as WOFF2 subsets of the glyphs drawn. The PNG is the same SVG rendered by resvg with the same subsets, at any scale. **The same input gives the same bytes**, SVG and PNG alike.

`tools/figma/assets.json` is cut from the library's frames of icons and logos, exported as SVG: `npm run system -- assets --sheet icons.svg --sheet logos.svg --at positions.json`, the positions being each component's place in its frame.

For code: `svgOf(project, viewId, data?)`, `pngOf(project, viewId, data?, scale = 2)` and `renderPng(picture, scale = 1)` in [`tools/lib/systemSvg.ts`](../tools/lib/systemSvg.ts); `data` is what the view is drawn from, `dataFor`'s by default, so a pinned report is drawn as it was. `pngOf` draws at 2×, as the teaser does: it is the post's full picture, read on screens of two pixels to the point, where an image at 1× blurs.

### A report's card, for the team's chat

```bash
npm run system -- teaser <project> <view> --png card.png [--svg card.svg] [--scale 2]
```

The report as a card read on a phone as on a laptop ([`card.ts`](../src/core/system/card.ts)), with no picture in it, so it suits any report as it is (the user's pick, 2026-12-11). 1200 px wide, its height from its content, no text under 35 px: on a phone the image is about a quarter of its size. From the top: the view's eyebrow and its status as a chip; its title; the plan as a stepper, a bar per group as long as the group's share (no bar under 49 px, 8 apart), the report's group filled as far as its phases are started, the report's phase under that part; the parts in rows; where it runs, each with its logo (a host's operating system, an engine's).

The rows are the view's own `card:` list, at most six, each grouping parts of the model; a row's chip is its **weakest part's state** (the lowest step, the first part's among equals), amber when not there yet; its note is the view's, or the weakest part's state's note:

```yaml
card:
  eyebrow: Shop · Installation
  title: "Phase 1: the installation kit, rehearsed"
  rows:
    - { title: The gateway and the router, of: [gateway, router] }
    - { title: Backups, of: [backups], note: a restore not proved yet }
    - { title: The payment provider, of: [payments], note: emulated for now }
  where:
    - { of: laptop, text: "On a developer's laptop" }
```

`teaserOf(project, viewId, data?, scale = 2)` in [`systemTeaser.ts`](../tools/lib/systemTeaser.ts) gives the PNG, 2400 px wide at the default scale, the same bytes every run.

### For a page: the scene as JSON

```bash
npm run system -- web <project> <view> [--out scene.json]
```

A page that draws the picture itself (with zoom, drag and a part's facts on a click) takes the laid-out scene as one JSON document, `sceneJsonOf(project, viewId, data?)` in [`tools/lib/systemWeb.ts`](../tools/lib/systemWeb.ts), built by [`web.ts`](../src/core/system/web.ts). Every object's keys are sorted, so the same data gives the same bytes; a pinned report is exported as it was. **Schema `shchn.scene/1`:**

| Key | What |
|---|---|
| `schema` | `"shchn.scene/1"`; a change that a page must know of is a new version |
| `view`, `goal`, `status`, `asOf` | The view's id, goal and status, and its `as_of` as written (a date, and the commits once pinned) |
| `sources` | `from`: `head`, `commits` or `lock`; `commits`: by source name (`self`, and each repository `local.yaml` names), the commit read, and `dirty` when the working tree differed |
| `frame` | `eyebrow`, `title`, `summary` (a list), `source`: the Report frame's text |
| `size` | The picture's `width` and `height`. Every position is from the picture's top-left corner; the frame's text is the page's to set |
| `boxes` | Containers before what they hold, each: `id`, `parent`, `container`, `component` (Host, Zone, Service, Store, External system), `variant`, `name`, `detail`, `icon` and `label` with `labelIcon` (the kind, state or badge the component shows), `logo`, `tags` (label, step), `state` (`is`, `note`, `step`: not-yet, proved, real), and `x`, `y`, `w`, `h` at the sizes Figma measured |
| `edges` | `id`, `from`, `to`, `kind` (Call, Stands in for), `planned`, `arrow`, `points` (the route), `label` and `labelAt` (its Tag's top-left corner), and `about`, the line's words for a reader as a box's (the hand fragment's `words` for it) |
| `legend` | `heading`, and `rows`: `mark`, `meaning`, and an edge sample (`edge`, `planned`) or a Tag (`tag`) |
| `plan` | For a report: `id`, `title`, `phase`, `count`, `note`, `marker`, `key` (the statuses shown), `steps` (`id`, `group`, `status`, `current`, `share`, `name`), `groups` (names), `read` (the plan's repository and commit), and `rule`: no bar under `minBar`, `gapInGroup` and `gapBetweenGroups`. A page lays the bars out at its own width with `barWidths` ([`plan.ts`](../src/core/system/plan.ts)) |
| `boxes[].about` | A part in words for a reader, where a person wrote them: `brief`, one line a technical reader is satisfied with; `explain`, the context in plain words; `details`, the whole technical account, in paragraphs (a line break between two). The element's `brief`, `explain` and `details` in the model, which are then not among its `facts` |
| `facts` | By box or line id, what a click shows: each fact (`fact`, `value`) with its `writer`, its `source` (where it was read) and its `repo`, whose commit is in `sources`; a part's kind and state, a line's relations and state included |
| `assets` | The library's icons and logos the scene names, each `w`, `h` and its SVG from its own top-left corner |

The fonts are the page's to load: Inter and JetBrains Mono at the weights the text styles use, whole files from `fontFiles()` in [`systemFonts.ts`](../tools/lib/systemFonts.ts).

### Traps of the plugin interface, met building it

- **A slot given one child is drawn at its empty size**, though the API reports the right one: a box with one Tag showed two letters of it. The runtime turns `Show badges` off and on, which lays the slot out again.
- **Setting a text property drops its list formatting**: the summary lost its bullets. The runtime sets the list again on the property's text node.
- **An emptied Content slot keeps its padding** (16 on three sides, none on top): a container's inside is measured from the slot's own padding.
- **ELK gives an edge's points relative to the container the edge names**, not to the root (the first draft only).
- **A box drawn at another size than it was laid out at** means something about it changed after it was measured; the draw pass warns, and the measure pass is run again. It first caught the Tag's Not yet and Real variants counting their stroke in their size, 2 px more than the plain one: fixed in the library, so a box no longer grows when its state changes step.
- **A YAML document written back reflows the whole file** unless told not to: the view is written with no line folding and no padding inside brackets.
- **The connector hides what is hidden**: with `skipInvisibleInstanceChildren` on, as the connector runs, a slot hidden by its flag (a box's Badges with Show badges off) is not among an instance's children, so a box "has no slot". The runtime turns it off.
- **A variant cloned inside its set loses every property binding**: its texts, its logo's swap and visibility, and its slots, which come back as plain frames. A new variant made that way is bound again by hand, its slots made with `createSlot()` and pointed at the set's existing slot property (and the property `createSlot()` added deleted).
- **An icon swapped in a badge keeps its own colours on every stroke but the ones recoloured**: a badge draws its icon in its text colour by overriding each vector's stroke, and a new icon of three strokes, put in place of one of one, kept the neutral ink on two (the Staging and Production badges, 2026-12-23). After a swap, every vector of the icon is bound to the variable the badge's text is. The library's icons themselves hold no colour but the neutral one, which a test keeps, so a picture drawn without Figma recolours them whole.
- **An instance cannot widen a slot its main component fixes**, but it may make it hug: the legend's Sample slot hugs a column frame of the widest sample's width when one is wider than 96.
- **The plan strip is an instance nested in the Report frame**, and a nested instance's properties are named by its own `componentProperties`, not the frame's definitions; its slots are reached through it, not the frame (whose slot search stops at instances).

## Not built yet

- Evidence from a rehearsal: states and calls read from a run, not given by hand ([the plan, phase 5](plans/pictures-from-data.md)). A captured command's answer is the first form of it.
- The web viewer drawing these scenes interactively; the SVG above is the static form.
- Sizes for a view never measured in Figma: today the SVG needs the measure pass once.
- Process, and the edge kinds beyond Call, Read and Stands in for, which the design system has not drawn yet.
- A placed layout that flows down: `layout.columns` are laid side by side whatever `direction` says; only ELK's draft follows it, so a picture that reads top to bottom is placed by hand for now.
- A check's rules drawn inside a Zone of kind Step from the check they are part of (`part_of`): such a picture is composed by hand.
