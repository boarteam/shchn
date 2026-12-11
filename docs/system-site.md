# The progress site — one page over a project's plans and the reports drawn on them

`npm run system -- site <project>` builds a small static site from a project's `.shchn/`, the same
source the [pictures](system-pictures.md) are drawn from: the plans as buttons, the chosen plan's
phases, and the picture that reports on the open phase, which the page draws itself from the
report's scene: the page holds no picture file. It also writes, for each report, the post that
brings it to a team's chat, whose images are the only images it makes. Nothing in it is written by hand or by a model: the same sources
give the same bytes, and a host serves the folder as it is.

| Document | Why it matters here |
|---|---|
| [system-pictures.md](system-pictures.md) | **The source**: the model, the views, the plan files, a report pinned to its commits |
| [`src/core/system/site.ts`](../src/core/system/site.ts), [`post.ts`](../src/core/system/post.ts) | The data and the post, pure |
| [`tools/lib/systemSite.ts`](../tools/lib/systemSite.ts), [`tools/site/index.html`](../tools/site/index.html) | The command and the page's template |
| [`src/web/system/scene.ts`](../src/web/system/scene.ts) | The renderer: a scene drawn in the browser, with the library's geometry, tokens and text styles as [`svg.ts`](../src/core/system/svg.ts) draws it for a file |

## The command

```sh
npm run system -- site examples/system/shop --out out/site                  # for the team
npm run system -- site examples/system/shop --out out/mine --audience owner # for its owner
```

**Two readers, two builds.** A page for the team (`--audience team`, the default) gives each part
its words and no technical details: the scenes it carries hold no facts and no commits, so nothing
of how the system was read leaves with it. A page for its owner (`--audience owner`) adds them.

It reads the project as `check` does, adds what the page needs that a picture does not, and writes:

| File | What |
|---|---|
| `index.html` | The page: [`tools/site/index.html`](../tools/site/index.html), the same bytes on every build. It reads `site.json` beside it |
| `viewer.js` | The renderer, bundled by Vite into one script that sets `ShchnScene.drawScene(element, scene, options)` |
| `fonts.css` | Inter and JetBrains Mono at the weights the scenes use, whole, as `@font-face` rules with `data:` URLs, which every host lets a page load |
| `site.json` | The plans in the page's order, each phase with its name, status, share and its report's address; the reports with their plan, phase, view, status, `as_of`, goal, title, the first line of their summary and their scene. Keys sorted at every level, no build time |
| `scenes/<report>.json` | Each report's laid-out scene, which the page draws |
| `posts/<report>/post.md` | The post: one or two sentences and a link |
| `posts/<report>/teaser.png`, `picture.png` | The post's two images: the teaser card and the full picture |

`--out` defaults to `out/site`. A folder that holds a `site.json` is emptied first; any other folder
that holds files is refused, so a mistyped `--out` never removes anything.

## What the project's config adds

```yaml
site:
  title: "The shop: progress"            # the page's title
  page: https://example.com/progress     # where the page is published: the posts' links start here
  plans: [installation, payments]        # the order of the plans' buttons; by id when left out
```

**A page per reader.** The team's page and its owner's are two builds, and when they are published at
two addresses, `page` gives one per audience, `{ team: https://example.com/progress, owner:
https://example.com/mine }`: each build's posts link to its own page, and a build whose audience has
no address writes no posts and says so.

Every plan in `.shchn/plans/` is on the page, the ones no picture draws included. **A plan and its
phases are shown by their names** where the plan file gives them (its optional `title`,
`groups: { "1": name }` and each phase's `name`, written by the plan extractor where the project
allows the plan's own titles to be shown, or by a hand file of names beside the plan), and by their
ids where it does not; the build says which.

## The page

**Light only**, whatever the reader's or the host's theme: the pictures are drawn light, and a
dark page around them would read as two designs. **One system with the pictures' viewer**: Inter
in seven steps (display 28/36, title 20/28, lead 16/24, body 14/20, caption 12/16, small 11/14,
label 10/12 upper case) and JetBrains Mono for ids; spaces of 4 to 48; radii of 4 (chips, bars,
blocks) and 8 (buttons, rows, cards); the pictures' own colour tokens. The column is 960 px at
most, the width the picture's PNG sets its title and summary in, and every block of words fills it:
none is narrower than its column. Every word starts on the column's left edge, and what is under the phases (a report, the overview, a line saying there is
none) is one band across the window. The template's head lists the steps and what uses each.

- **The plans** as a row of buttons, the chosen one dark.
- **The chosen plan's phases**, one row each: the id in a column of its own, then the name; the open
  phase highlighted with its status at the right, and a quiet status on any other phase that has
  started. Only the open phase and two on each side are shown; a row "Show more" at either end
  shows them all, and "Show less" under the whole list goes back. **Only a phase with a report opens**: its row is a link, and so is its
  bar in a report's strip; the other phases are listed, and are not links.
- **The open phase's report**, drawn by the page from its scene: the eyebrow, the plan's strip (its
  bars laid out at the page's width with `barWidths`, each a link to its phase), the title and
  summary, the picture, the legend and the source with the commits it was read at. Or a line
  saying there is no report yet.

**The picture.** It opens at its own size (100 %), even where it is wider than the page, in a
frame as wide as the window, less the page's margin, and no taller than 70 % of the window: the
report is a band across the window whose words keep the page's column, and only the frame leaves
it. A picture narrower than its frame is centred in it; a wider one starts at its left, and what
does not fit is dragged into view, or moved by a sideways swipe. **The plan strip** is laid out
across the column; where its bars do not fit there (every bar at least 26 px), it takes the same
rule: its frame spans the window, the bars at their least width, centred, or starting at the left
and moved sideways (on a phone). The wheel moves it only along a direction in which it overflows its frame, so the
page still scrolls past it. A pinch, or the wheel with Ctrl or ⌘, zooms at the pointer; −, 100%,
Fit (the whole picture in its frame) and + are above it.
**Full screen** puts the picture, its buttons and its facts over the whole screen, fitted to it:
the browser's own full screen where the host allows it, else over the page's whole window; Escape
or the button leaves it. A box is outlined on its own border as the pointer passes over it (a
host, a zone or an engine, which hold the rest, only once chosen). A click or Enter on a box or a
line chooses it and says what it is under the picture, for a technical reader and for one who is
not: first one line a technical reader is satisfied with (the element's `brief`, small and in the
monospaced face, as a caption), then the context in plain words (its `explain`), set apart in a
tinted box headed **In plain words** and in the panel's largest type, so that a reader the
technical line loses still reads it, then **Technical details** (its `details`): the account a CTO reads
to the end, what it is, how it is built and why so, answering the questions before they are asked.
Last, in the owner's page only, **the facts and where each was read**: each fact, its value, its
writer, its source and commit. A second click, Close, or a click on the background clears it.
`brief`, `explain` and `details` are free properties of an element in the model's hand fragment,
written by a person and published with the page (`details` in paragraphs, a folded YAML block
reads best): words for a reader, not facts about the system, so they are not listed among the facts.
A line's words are the hand fragment's `words`, by its ends, as its state is:

```yaml
words:
  - of: proxy -> api
    brief: /api/ goes to the main app, and each worker's socket to its own port.
    explain: Every request for data is passed to the system's heart.
    details: >-
      Two routes. ...
```

A line is chosen as a box is: it turns blue and thicker as the pointer passes over it and while it
is chosen. A line above the picture says so: any box or arrow can be clicked.

**The overview**, behind the button at the head of the plans' row (`#overview`), is the whole
build at a glance, a simplified Gantt: a count of every plan's phases by where their work stands,
one bar for all of them, and a grid whose columns are the delivery's stages in order (a phase's
`stage` in its plan file, and the stages' names under `site.stages`; a column "No stage" for the
phases on none), whose rows are the plans, and in whose cells each phase is a block coloured by its
status, a link where it has a report. It has no dates and no days: a block is a phase, not a length
of time.

A reported phase shows its report's status, which may say more than the plan does yet ("in review"
while the plan still says "in progress").

**Addresses.** A plan opens at `#<plan>`, a phase at `#<plan>-<phase>`: a host that passes only a
plain `#name` to the page (letters, digits and hyphens) still opens it on the phase. So plan and
phase ids are lowercase letters and digits joined by hyphens, and none is one of the names a host
may keep for itself (`settings`, `sidebar`, `customize`, `upgrade`, `downloads`, `comment-…`); the
build refuses any other. With no address, or one it does not know, the page opens on the latest
report.

**No picture files.** The page draws each picture from its scene, so it can do what an image
cannot: zoom and drag, a part's facts and where each was read, the strip's bars opening their own
phases' reports. It also keeps the page clear of a limit some hosts set, of showing images only from
`data:` and `blob:` URLs.

## The post

```
Installation, phase 1 is in review. Everything here is rehearsed on a laptop, with an emulator for
the payment provider: nothing runs on a server yet.

[Open phase 1](https://example.com/progress#installation-1)
```

The phase, its status and what it built, the first line of the report's summary, and nothing of
what comes next. The link carries a text of its own, since a raw link wraps badly on a phone. A
person posts it, with its two images.

## What it asks of the pictures

The pictures' own modules draw, and the site calls them by name when they are there:

| Function | Module | Gives |
|---|---|---|
| `sceneJsonOf(project, viewId)` | `tools/lib/systemWeb.ts` | The laid-out scene as versioned JSON, which the page draws |
| `teaserOf(project, viewId)` | `tools/lib/systemTeaser.ts`, once written | The teaser card as PNG, for the post |
| `pngOf(project, viewId)` | `tools/lib/systemSvg.ts` | The full picture as PNG, for the post |

While one is missing, or cannot make a report's file (a view never measured), the build still runs,
leaves those files out and says so.
