---
name: shchn
description: >-
  Draw a system as a picture with shchn: a model of where it runs and what calls what, one view per
  picture, drawn in Figma from shchn's design system, reviewed in fast rounds, shipped as SVG. Reads
  shchn's own rules and the project's (`.shchn/rules.md`), which may replace shchn's one by one, and
  writes down every rule a review states, where it holds. Use when the person asks for a diagram,
  picture, scheme or schema of a system in a project that has a `.shchn/` folder or should get one
  ("draw where it runs", "picture of the environments", "схема", "диаграмма", "нарисуй"), says
  "redraw", "next picture", "fix the picture", reviews a picture shchn drew, or types /shchn. Not
  for a Mermaid or hand-made flowchart, a dashboard, or a picture of one NestJS application's
  insides (that is shchn's viewer).
---

# shchn: pictures of a system, from data

A picture is one goal for one reader, drawn from a model every picture of the project shares. The
model and the views are the project's (`.shchn/`); the tool is this repository; the drawing board
is Figma, built from shchn's published library; the shipped picture is an SVG beside the page it
explains. A correction is made in the data and the picture drawn again, so it stays true when the
system changes.

| What | Where |
|---|---|
| The tool | This skill's repository: two folders up from this file. A project's rules may name another checkout |
| How it works | `docs/system-pictures.md`: the files, the model, a view, the placement, drawing, the SVG |
| The design system and its rules | `docs/nestjs-visualizations.md`: *The general layer* (components, colour), *How a report's picture is built* (picture rules), *Placing the boxes* (placing rules) |
| A project's pictures | `<project>/.shchn/`: `config.yaml` (the design file, the library, `defaults:`), `model/`, `views/`, `measures/`, `rules.md` |
| Commands | `npm run system -- check\|place\|draw\|svg\|text\|scene <project> [<view>]`, run from the tool's checkout |

## The rules, and how a project changes them

Three layers, all read at the start of every session that draws:

1. **shchn's rules.** The picture rules (numbered, in *How a report's picture is built*, with the
   states under them), the placing rules (numbered, in *Placing the boxes*), how the layout and the
   mapping work (*Drawing a view* in `system-pictures.md`), and the steps of this skill. They hold
   for every project.
2. **The person's own**, across projects (their notes or memory), where they have any.
3. **The project's**: `.shchn/rules.md`, and the `defaults:` of `.shchn/config.yaml` (applied by the
   tool itself: a flow's direction, a frame drawn for a page).

A project rule adds to shchn's unless it names the one it replaces: **"Instead of picture rule 13:
…"**, **"Instead of step 2: …"**. Then it wins, for that project only, and nowhere else. Two things
no project replaces: nothing of a project goes into shchn, which is public (step 8), and the
access rules of the files and systems a picture is drawn from or in.

A `rules.md` looks like this; a project with no rules of its own needs none:

```markdown
# <Project>: rules for its pictures
Who reads its pictures, where they are drawn, where they ship. One paragraph.

## Instead of shchn's
- **Instead of step 2**: …

## Added
- …

## Names that never go into shchn
grep -i -E 'name|other-name'
```

**A rule said in review is written down at once, where it holds** (step 7): into shchn's docs when
it would hold for any picture, in general words and with an invented example (Shop, Cats); into
the project's `rules.md` when it is the project's; into the person's own notes when it is how they
work. Say in the reply where it went. A project rule that turns out to hold everywhere is moved
into shchn; a shchn rule a project keeps replacing is a sign that it is wrong.

## 1. Orient

- Read the three layers of rules above. Use the checkout the project's rules name, else this one;
  if the project's rules say how to bring it up to date, do that first.
- `npm run system -- check <project>`: what each picture rests on, and what the model lacks.
- For Figma, check the connector's account (`whoami`) can edit the design file, and load the
  connector's `figma-use` skill before the first `use_figma`.

## 2. Goal, reader, home

At the top of the view, as comments and `goal:`: the one idea a reader takes away, who reads it,
and the page it ships beside (or none). Decide them from the request and draw; ask only when the
reader is unclear and decides where the picture may be drawn (a file others can open) or what it
may show. The review corrects the rest.

## 3. The facts

- What can be read is read: `fetch` asks a service's API, `extract` writes each extractor's
  fragment, and a fact that lives in code is a mark beside it (*Marked* in `system-pictures.md`).
  Only what nothing can read goes into `model/hand.yaml`.
- Every element, relation and state has its `source`. A state is never stronger than its proof;
  what is planned is `planned`, not left out. A part of an environment says so (`env`).
- The facts come from files, the project's documents and the person, never from a live look at a
  system: a fact that needs a fresh reading is a question, or an extractor to write.
- A secret never goes into the model. Mask a credential before printing anything that may hold one.

## 4. The view

- `frame`: an eyebrow naming the product, a title in plain words naming what the picture shows
  (a phrase built on nouns, never a clause that opens with What, Where or How), a summary of
  short points a reader outside the team follows, a source line that only says where
  the picture stands ("Proposed on <date>"). Picture rules 9 and 12: each thing said once, nothing
  the legend says, nothing obvious.
- `show`/`hide`, `relations`, `states`, `titles`, the legend's meanings where the defaults do not
  fit this picture.
- `npm run system -- place <project> <view>`: read the brief, decide the columns by the placing
  rules, `--write` them. For a narrow screen the picture keeps one column (placing rule 10) and its
  frame says `width: narrow`; for a wide one it flows left to right. Two versions of one picture
  are two views.

## 5. Draw

- **The connector**: `draw <project> <view> --measure --out <file>`, run it with `use_figma`, keep
  what it returns as the measures; then `draw <project> <view> --measures <file> --replace <frame>
  --out <file>` and run that. A script must stay under the connector's 50,000 characters: comment
  lines and unused library entries may be stripped from the copy that is run, nothing else.
- **The plugin**, when the person is at Figma's desktop app: `serve <project>`, and they run
  *shchn: draw a system*.
- A draw that warns a box is drawn at another size than it was laid out at: measure again.
- Write the new frame's id into the view's `drawn.frame`.

## 6. Look before showing

Take a screenshot of the frame and read it against the rules: no label on a line it does not
name, no arrowhead hidden, no empty space, every word and icon meaning something to this reader
(picture rule 10), the picture no wider than its screen needs. Fix what fails, then show it, with
its link.

## 7. Review, in fast rounds

The person reviews in Figma, and the rounds go on until they stop. Each correction goes into the
model, the view or shchn, and the picture is drawn again with `--replace`. Never edit the drawing
by hand: the next draw undoes it, and the data no longer says what the picture shows.

- A correction that states a rule ("this is obvious, don't say it", "colour means the
  environment") is written down in the same turn, where it holds (*The rules*, above).
- When shchn cannot draw what is asked (a route, a placement, a component), improve shchn rather
  than placing by hand, unless the person chooses the hand.
- A proposal stays a proposal on the picture until the person said yes to it.

## 8. When shchn or its library lacks something

- **A component or variant** is drawn first in the picture's own file, beside it, and moved into
  the library when the picture is finished, with an invented example. A variant cloned inside its
  set loses its bindings: bind its texts, swaps and visibility again, and make its slots with
  `createSlot()` pointed at the set's existing slot property. Teach the scene to use it, so the
  next draw needs no hand.
- **The library is published** to its team and the update accepted in every file that uses it, by
  the person's route (their access notes), on their one yes for the task. Sharing a file and
  publishing anywhere else stay theirs.
- **Code**: a test that fails without the change, then `npm test` and `npm run typecheck`. Change
  the docs the change touches in the same commit. It lands the way the person lands shchn's work.
- 🔴 **Nothing of a project goes into shchn**: not a name, a host, a structure or a finding, in
  code, docs, examples, tests or commit messages. Before each commit, run the project's names grep
  (its `rules.md`) on the staged diff and on the message; it must print nothing.

## 9. Ship

- `npm run system -- svg <project> <view> --out <file>`: the same bytes every run. With
  `defaults: { frame: page }` it is the picture and its legend alone, and `text` prints the
  eyebrow, title, summary and source for the page's own text.
- A picture composed in Figma rather than drawn by `draw` ships as Figma's SVG export, from a white
  frame, its grey canvas rectangle removed, and every dashed zone border through
  `scripts/fix-svg-dashes.py` (Figma exports a dashed inside stroke as a zigzag).
- Where and how it ships is the project's rule.

## 10. Keep the record

Commit the model, the views and the measures where the project keeps its `.shchn/`, by its rules.
A plan's boxes are ticked as each lands. What is specific to using shchn on a project (a trap, a
missing feature) goes to the person's notes on shchn, not into shchn.
