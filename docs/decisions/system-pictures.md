# Pictures of a system: decisions

Why pictures of where a system runs are built from data the way they are. Newest first; an entry is not edited after it is written, a later one replaces it. What exists and how to use it is in [system-pictures.md](../system-pictures.md).

## 2026-12-22: code that no extractor understands describes itself in marked comments, not through a command shchn runs

**Decided** by the user the same day, choosing between the two shapes for an application whose structure (a web server's sections, the file PHP runs before every page) no extractor could read. A command printing a fragment had been the plan.

| Decision | Why | Rejected |
|---|---|---|
| **A `shchn:` comment inside the code it describes**, read by the `marks` extractor from the files config.yaml lists | The comment moves with its code, goes when the code goes, and is reviewed with it; any language with comments can carry one; reading it needs nothing installed | A script in the application that prints a fragment, run by a `command` extractor: extract would run programs, and a pin could only run it again on an unpacked commit, with the application's runtime present (here PHP, inside a container) |
| **An extractor may read another repository**, the one `from` names in local.yaml, today from its working tree and, once pinned, at the commit `as_of` names for it | The code and the pictures live in different repositories; a pinned picture must read the marks as they were | Copying the marked files into the project |
| **A mark counts as extracted** in the check | Its facts are read from the code's own repository, and its existence follows the code | A third tier, "written in code"; worth it only if marks start to stand in for what an extractor could read |

## 2026-12-11: a report draws its plan from the plan, as shares; and shows the state it was in, pinned to its sources' commits

**Decided** by the user the same day, after the hand-drawn report gained a plan strip: the generated picture must draw it from data, not have it made up; and a report must stay redrawable with future layouts, and even gain new parts, while showing each phase's status as it was then.

| Decision | Why | Rejected |
|---|---|---|
| **The strip is read from the plan's own text** by an extractor: its status table for the order and the statuses, its size table for the sizes | The plan is where the order and the statuses are kept; a strip written by hand drifts from it the day a phase lands | Phases and statuses listed by hand in the view |
| **Only shares are written, never sizes** | A plan's sizes may be estimates nobody has agreed to; a picture for others shows proportions, and the files beside it hold no more than the picture | Writing the sizes and hiding them on the picture: they would still be in a committed file |
| **The report's own phase takes the report's status** | The report knows first: a phase in review is "in review" on its report while the plan still marks it in progress | The plan's mark alone |
| **Bars by share, none under 26 px, rounded on the running total** | A short phase keeps a readable label; rounding each bar alone loses pixels, and the strip must end at its edge | Equal bars; a bar per day |
| **A plan in another repository is named by a source whose path is this machine's (`local.yaml`, not committed)** | A project's committed files must not hold another repository's private path; a source's name and commit say enough to read it again | The path in `config.yaml` |
| **A report follows HEAD while its phase is open, and pins itself when it lands**: `as_of` gets each source's commit | An open report should show the work as it is; a finished one should not change when the sources move | Pinning by hand only, which is forgotten; pinning a copy of the picture, which cannot be redrawn |
| **A pinned report is drawn by today's extractors from its sources at those commits**, and today's view | So it can be redrawn with a newer layout and library, and gain what a newer extractor finds in the old sources, while its states and plan stay as they were | Keeping the model as it was drawn: a newer extractor then adds nothing to an old picture |
| **A lock of what it was drawn from, used only when the sources cannot be read** | An old source may not parse with a newer extractor, or a repository may be missing; the picture must still draw | The lock as the source of truth: it would freeze the extractors too |
| **Facts read from outside any repository are captured into committed evidence files**, then extracted from them | A pin names commits; an answer from a running system has none until it is kept | Reading the running system at every draw, which a pin cannot reproduce |

## 2026-12-11: where the boxes go is decided once per picture, by Claude or a person, and kept as data

**Changed** by the user the same day, after the first real report drawn by ELK was laid beside the hand-drawn one: "I have never seen examples of locating nodes automatically in good positions. [The] hand written variant now looks much nicer." The renderer had been given layout hints one at a time (`first`, `last`), each a rule meant to hold for every picture; the next difference needed another.

| Decision | Why | Rejected |
|---|---|---|
| **A picture's placement is data in its view**: per container, columns of box ids, and the boxes set below with the box each hangs from | A placement is a judgement about one picture's goal (where its flow enters, what each column is), not a property of the graph. Written once, it makes every redraw deterministic, and a changed state or name moves nothing | A layout engine deciding, steered by hints: each new picture needs new hints, and engines placed worse than the hand did |
| **Claude or a person decides it, by written rules**, run only when the picture gains or loses a box | It is the one step that takes judgement; kept to once per picture, the LLM's cost is small and its rules are the same for everyone | Claude placing on every redraw; rules encoded in code, which cannot name a column's role |
| **The rules live in one place, the docs' "Placing the boxes", and the command reads them from there** | Rules copied into code or a prompt drift from the ones people read | A prompt template in the code |
| **Positions and lines follow from the placement by fixed spacing and a small channel router** | The hand-drawn frame's own spacing (40 between columns, 80 beside a zone, 28 within one) and its lines through the gaps reproduce it; ELK's interactive modes keep positions but route without knowing the columns | ELK with the placement as constraints |
| **ELK stays as a first draft** for a view with no placement, and says so | A new picture can be looked at before anyone places it | Refusing to draw an unplaced picture |
| **`first`, `last` and a list form of `below` are gone from the view** | The placement says it all; `below` became a map, since a box set below hangs from one box | Keeping them beside the placement, two ways to say one thing |

## 2026-12-11: a model of fragments with one writer each, views per picture, sizes measured in Figma, ELK, and a plugin

**Decided** by the user the same day, after the first real report had been drawn by hand twice over: every box and arrow placed by Claude one call at a time, the arrows going stale whenever a box changed size. The aim is to make a new picture of the same kind fast and cheap, with as little LLM in it as possible.

| Decision | Why | Rejected |
|---|---|---|
| **One model per project, shared by all its pictures**, holding more than any picture draws | The same parts appear on several pictures, each with its own goal; a picture is a selection, not the source | A file per picture holding its own copy of the parts, as the first report did: two pictures of one system diverge |
| **The model is merged from fragments, each with one writer** | An extractor rewrites its whole file on every run without touching what a person wrote; a fact two writers give differently is caught, not silently resolved | One file edited by both people and extractors: a rerun either overwrites the people's facts or cannot remove its own stale ones |
| **Every fact keeps its writer and where it was read** | Facts are to be fetched, not made up. The facts only a person gave are counted by kind, and that count chooses the next extractor | Trusting the file as written: nothing then says which parts of a picture were checked against anything |
| **The hand fragment may override an extractor, saying why**, the kind of an element included | Some judgements are a picture's to make: an emulator is a container to Compose and an outside system on a picture | Letting the last writer win, which hides the disagreement |
| **A view per picture**: the frame's text, what to show and hide, layout hints, where it is drawn | The goal, the summary and the choice of what a picture leaves out are written for one picture; the model stays neutral | Putting the text and the choice in the model |
| **Box sizes are measured in Figma, then laid out** | Figma's auto layout decides a box's size from its text, font, tags and logo. Estimating it from text, as the web viewer does, drifts; the measured sizes matched the hand-drawn boxes to the pixel | Estimating sizes in Node; letting Figma lay out with nested auto-layout frames, which cannot route edges |
| **ELK lays the picture out**, every container a nested node, edges at right angles | Already chosen for the web viewer, with the same trade-offs; it routes edges between nested containers, which hand placement got wrong every time a box moved | dagre, which nests nothing; placing by hand |
| **`first` and `last` turn a box's edges around for ELK** rather than constraining its layer | A layer constraint put the operator's command at the picture's edge and routed its lines around the whole picture | ELK's `layerConstraint` |
| **A development plugin draws, with the layout on a local server** | The connector needs an LLM to carry each script (two passes, about 20,000 characters each) and takes at most 50,000; a plugin runs both passes in one click. The layout runs on the server, in Node, so the plugin's window needs no 1.6 MB of ELK | ELK in the plugin's window, which works but bundles ELK for one click's worth of work; the connector alone; Figma's REST API, which cannot create nodes |
| **Components are imported from the published library by key** | The pictures of a real system live in a private file that takes the design file as a library; a component is found by its key, not by a page of the same file, as the NestJS builder does | Copying the components into each private file |
