# The progress site — one page over a project's plans and the reports drawn on them

`npm run system -- site <project>` builds a small static site from a project's `.shchn/`, the same
source the [pictures](system-pictures.md) are drawn from: the plans as buttons, the chosen plan's
phases, and the picture that reports on the open phase. It also writes, for each report, the post
that brings it to a team's chat. Nothing in it is written by hand or by a model: the same sources
give the same bytes, and a host serves the folder as it is.

| Document | Why it matters here |
|---|---|
| [system-pictures.md](system-pictures.md) | **The source**: the model, the views, the plan files, a report pinned to its commits |
| [`src/core/system/site.ts`](../src/core/system/site.ts), [`post.ts`](../src/core/system/post.ts) | The data and the post, pure |
| [`tools/lib/systemSite.ts`](../tools/lib/systemSite.ts), [`tools/site/index.html`](../tools/site/index.html) | The command and the page's template |

## The command

```sh
npm run system -- site examples/system/shop --out out/site
```

It reads the project as `check` does, adds what the page needs that a picture does not, and writes:

| File | What |
|---|---|
| `index.html` | The page: [`tools/site/index.html`](../tools/site/index.html), the same bytes on every build. It reads `site.json` beside it |
| `site.json` | The plans in the page's order, each phase with its name, status, share and its report's address; the reports with their plan, phase, view, status, `as_of`, goal, title, the first line of their summary and their picture. Keys sorted at every level, no build time |
| `pictures/<report>.svg` | Each report's picture |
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

Every plan in `.shchn/plans/` is on the page, the ones no picture draws included. **Every plan and
every phase needs a name**, which a picture does not: the plan file's optional `title`,
`groups: { "1": name }` and each phase's `name`, written by the plan extractor where the project
allows the plan's own titles to be shown, or by a hand file of names beside the plan. A missing
name stops the build and is listed.

## The page

- **The plans** as a row of buttons, the chosen one dark.
- **The chosen plan's phases**, one row each: the id in a column of its own, then the name; the open
  phase highlighted with its status at the right, and a quiet status on any other phase that has
  started. Only the open phase and two on each side are shown; a row at either end stands for the
  rest and shows them all.
- **The open phase's picture** at the width of the page, with its plan's strip inside it, or a line
  saying there is no report yet.

A reported phase shows its report's status, which may say more than the plan does yet ("in review"
while the plan still says "in progress").

**Addresses.** A plan opens at `#<plan>`, a phase at `#<plan>-<phase>`: a host that passes only a
plain `#name` to the page (letters, digits and hyphens) still opens it on the phase. So plan and
phase ids are lowercase letters and digits joined by hyphens, and none is one of the names a host
may keep for itself (`settings`, `sidebar`, `customize`, `upgrade`, `downloads`, `comment-…`); the
build refuses any other. With no address, or one it does not know, the page opens on the latest
report.

**Pictures as blobs.** The page fetches each picture and shows it from a `blob:` URL, since some
hosts let a page show images only from `data:` and `blob:` URLs. An SVG shown as an image loads
nothing from outside itself, so a picture carries its own fonts.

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
| `svgOf(project, viewId)` | `tools/lib/systemSvg.ts` | The picture as one standalone SVG, its fonts embedded |
| `teaserOf(project, viewId)` | `tools/lib/systemTeaser.ts` | The teaser card as PNG |
| `pngOf(project, viewId)` | `tools/lib/systemSvg.ts` | The full picture as PNG, for the chat |

While one is missing the build still runs, leaves its files out and says so.
