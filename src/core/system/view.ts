import { parse } from "yaml";
import { type Element, ENVIRONMENTS, type Relation, RELATION_KINDS, type RelationKind, type SystemModel, SystemModelError, subtree, textFact } from "./model";

// One picture of a system: what it draws from the model, and its own text. A view
// is a file in the project's .shchn/views/, by example:
//
//   goal: Which services phase 1 builds, and which of them calls which
//   frame:
//     eyebrow: SHOP · INSTALLATION · PHASE 1
//     title: What the installation kit is made of, and how its parts connect
//     summary:
//       - Everything here is rehearsed on a laptop.
//     source: "Reports on: the installation plan, phase 1"
//     width: narrow                 # as wide as its text, 1056 px, for a narrow screen; 1440 by default
//   show: [laptop, payments]       # each element with everything it holds
//   hide: [mailer]                 # left out, with everything it holds
//   relations: [calls, starts, writes, stands-in-for]
//   titles: { worker: Order worker }   # this picture's own name for an element
//   checks: rows                    # a check that says what it lets through as a wide Rule; cards by default
//   legend: { call: "...", read: "...", chips: { Refuses: "..." }, environments: { preview: "..." } }   # a mark's meaning where the default does not fit
//   layout:                         # where each box goes: decided once, by Claude or a person (`npm run system -- place`)
//     direction: right
//     columns:                      # per container: its columns, each a list of ids from top to bottom
//       private: [[proxy], [web, api], [db]]
//       laptop: [[private], [ops]]
//     below: { payments: payments-emulator }   # a box set apart from the flow, and the box it hangs from
//     level: { emulator: api }      # a box whose column moves so that it sits level with the box that calls it
//   drawn: { page: Installation, frame: "12:345" }
//   status: in review               # a report's: its phase's
//   as_of: 2026-12-11               # follows HEAD; pinned once its phase lands: { date, commits: { self: 3f2a9c1, plans: 9b1e0d4 } }
//   plan: { id: installation, phase: "1", title: THE INSTALLATION PLAN }   # a report: its plan's strip (plan.ts)
//
// The goal is the one idea the picture carries; everything it shows is there
// because the goal needs it, and what it leaves out the summary says in words.

export interface View {
  id: string;
  goal: string;
  frame: { eyebrow: string; title: string; summary: string[]; source?: string; width?: "narrow" };
  status?: string;
  /**
   * The moment the picture shows. A date alone: it follows HEAD, drawn from the sources as they are. With
   * `commits`, it is pinned: drawn from each source as it was at its commit (`self` is the project's own
   * repository), however the sources have moved since.
   */
  asOf?: AsOf;
  show: string[];
  hide: string[];
  relations: RelationKind[];
  titles: Record<string, string>;
  /** Draw the technology's logo on a box. */
  logos: boolean;
  /** Draw an image's name on a service. */
  images: boolean;
  /**
   * Each part's state and its note as Tags: `steps` (the default) colours a state's Tag by its step,
   * `plain` draws every Tag alike, `none` draws no state.
   */
  states: "steps" | "plain" | "none";
  /** The meaning of each mark in the legend, where the default does not fit this picture. */
  legend: Partial<Record<LegendMark, string>>;
  /** The meaning of each action chip in the legend, by the chip's word ("Refuses", "Blocks for a day"). */
  chips: Record<string, string>;
  /** The meaning of each environment's badge in the legend, by the environment (`preview`), where "A part of preview" does not fit. */
  environments: Record<string, string>;
  /**
   * How a check is drawn: `cards` (the default), each a Check; `rows`, each check that says what it lets through a
   * Rule, a wide row, for a picture of the rules a check is made of.
   */
  checks: "cards" | "rows";
  layout: Layout;
  drawn?: { page: string; frame?: string };
  /** A report's plan: drawn as a strip across its header, the report's phase marked, in the report's status. */
  plan?: ViewPlan;
  /** The report as a card for a chat (card.ts): its parts grouped into a few rows, each in its weakest state. */
  card?: ViewCard;
}

export interface ViewCard {
  eyebrow: string;
  /** The card's title; the frame's by default. */
  title?: string;
  /** At most six, each a group of the picture's parts: its own name, the parts, and a note under the name. */
  rows: Array<{ title: string; of: string[]; note?: string }>;
  /** Where it runs: each a part (a host, an engine) whose logo goes before the words. */
  where: Array<{ of: string; text: string }>;
}

/** A card shows this many rows at most: it is read on a phone. */
export const CARD_ROWS = 6;

export interface AsOf {
  date?: string;
  commits?: Record<string, string>;
}

/** A pinned view's commits: none while it follows HEAD. */
export function pinOf(view: View): Record<string, string> | undefined {
  const commits = view.asOf?.commits;
  return commits && Object.keys(commits).length > 0 ? commits : undefined;
}

function asOfOf(value: unknown, at: string): AsOf {
  if (typeof value === "string" || value instanceof Date) return { date: value instanceof Date ? value.toISOString().slice(0, 10) : value };
  const d = dict(value, at, ["date", "commits"]);
  const commits = d.commits === undefined ? undefined : dict(d.commits, `${at}.commits`, Object.keys(d.commits as object));
  for (const [name, sha] of Object.entries(commits ?? {})) {
    if (typeof sha !== "string" || !/^[0-9a-f]{7,40}$/.test(sha)) throw new SystemModelError(`${at}.commits.${name}: expected a commit's id`);
  }
  return { ...(d.date === undefined ? {} : { date: String(d.date) }), ...(commits ? { commits: commits as Record<string, string> } : {}) };
}

export interface ViewPlan {
  /** The plan's id: .shchn/plans/<id>.yaml. */
  id: string;
  /** The phase the report is on. */
  phase: string;
  /** The strip's name: not drawn (the eyebrow above names the plan), it names the strip for a screen reader. */
  title: string;
  /** Under the bars, beside the key; none by default. */
  note?: string;
  /** Not drawn any more (the report's own bar is outlined, which says it); still read, so a view that names one stays valid. */
  marker?: string;
}

/**
 * Where each box goes. `columns` maps each container (a host or a zone, or `picture` for the top level) to its
 * columns, each a list of the ids it holds, top to bottom; a zone is a box of its host. Without `columns` a
 * layout engine places the boxes as a first draft. `below` maps a box set apart from the flow to the box it
 * hangs from. `level` maps a box to the box it sits level with (rule 5, a box level with what calls it): its
 * column moves up or down, inside its container, so that the two share a middle, which a column centred on its
 * row cannot always give.
 */
export interface Layout {
  direction: "right" | "down";
  columns?: Record<string, string[][]>;
  below: Record<string, string>;
  level?: Record<string, string>;
}

/** The key of `layout.columns` for what sits at the picture's top level. */
export const TOP = "picture";

export const LEGEND_MARKS = ["call", "planned", "read", "stands-in-for", "proved", "not-yet", "real"] as const;
export type LegendMark = (typeof LEGEND_MARKS)[number];

/** Relations drawn unless a view lists its own: all but start order. */
const DRAWN_BY_DEFAULT: RelationKind[] = ["calls", "starts", "reads", "writes", "stands-in-for"];

type Dict = Record<string, unknown>;

function dict(value: unknown, at: string, allowed: readonly string[]): Dict {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SystemModelError(`${at}: expected a mapping`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new SystemModelError(`${at}: unknown key "${key}". Known keys: ${allowed.join(", ")}`);
  }
  return value as Dict;
}
function text(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new SystemModelError(`${at}: expected text`);
  return value;
}
function texts(value: unknown, at: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new SystemModelError(`${at}: expected a list`);
  return value.map((v, i) => text(v, `${at}[${i}]`));
}
function flag(value: unknown, at: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") throw new SystemModelError(`${at}: expected true or false`);
  return value;
}

function statesOf(value: unknown, at: string): View["states"] {
  if (value === undefined || value === null || value === true || value === "steps") return "steps";
  if (value === "plain") return "plain";
  if (value === false || value === "none") return "none";
  throw new SystemModelError(`${at}: expected steps, plain or none`);
}

function columnsOf(value: unknown, at: string): Record<string, string[][]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SystemModelError(`${at}: expected a mapping from each container to its columns`);
  return Object.fromEntries(
    Object.entries(value).map(([container, columns]) => {
      if (!Array.isArray(columns)) throw new SystemModelError(`${at}.${container}: expected a list of columns, each a list of ids`);
      return [container, columns.map((column, i) => {
        const ids = Array.isArray(column) ? column : [column];
        if (ids.length === 0) throw new SystemModelError(`${at}.${container}[${i}]: an empty column`);
        return ids.map((id, j) => text(id, `${at}.${container}[${i}][${j}]`));
      })];
    }),
  );
}

function belowOf(value: unknown, at: string, example = "the box it hangs from, as { payments: payments-emulator }"): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (Array.isArray(value)) throw new SystemModelError(`${at}: expected a mapping from each box to ${example}`);
  if (typeof value !== "object") throw new SystemModelError(`${at}: expected a mapping`);
  return Object.fromEntries(Object.entries(value).map(([id, from]) => [id, text(from, `${at}.${id}`)]));
}

/** What a project sets once for all its views (config.yaml's `defaults:`), and a view may still say otherwise. */
export interface ViewDefaults {
  direction?: "right" | "down";
}

/** Reads a view from YAML. `file` names it in messages and, without an `id`, gives its id. */
export function parseView(source: string, file: string, defaults: ViewDefaults = {}): View {
  let raw: unknown;
  try {
    raw = parse(source);
  } catch (error) {
    throw new SystemModelError(`${file}: not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const d = dict(raw, file, ["id", "goal", "frame", "status", "as_of", "show", "hide", "relations", "titles", "logos", "images", "states", "checks", "legend", "layout", "drawn", "plan", "card"]);
  const frame = dict(d.frame, `${file}: frame`, ["eyebrow", "title", "summary", "source", "width"]);
  if (frame.width !== undefined && frame.width !== "narrow") throw new SystemModelError(`${file}: frame.width: expected narrow, or nothing for the usual 1440 px`);
  const layout = d.layout === undefined ? {} : dict(d.layout, `${file}: layout`, ["direction", "columns", "below", "level"]);
  const { chips: chipsRaw, environments: envsRaw, ...legend } = d.legend === undefined ? {} : dict(d.legend, `${file}: legend`, [...LEGEND_MARKS, "chips", "environments"]);
  const chips = chipsRaw === undefined ? {} : dict(chipsRaw, `${file}: legend.chips`, Object.keys(chipsRaw as object));
  const environments = envsRaw === undefined ? {} : dict(envsRaw, `${file}: legend.environments`, [...ENVIRONMENTS]);
  const checks = d.checks ?? "cards";
  if (checks !== "cards" && checks !== "rows") throw new SystemModelError(`${file}: checks: expected cards or rows`);
  const titles = d.titles === undefined ? {} : dict(d.titles, `${file}: titles`, Object.keys(d.titles as object));
  const drawn = d.drawn === undefined ? undefined : dict(d.drawn, `${file}: drawn`, ["page", "frame"]);
  const plan = d.plan === undefined ? undefined : dict(d.plan, `${file}: plan`, ["id", "phase", "title", "note", "marker"]);
  const card = d.card === undefined ? undefined : cardOf(d.card, `${file}: card`);
  const relations = d.relations === undefined ? DRAWN_BY_DEFAULT : texts(d.relations, `${file}: relations`).map((r, i) => {
    if (!RELATION_KINDS.includes(r as RelationKind)) throw new SystemModelError(`${file}: relations[${i}]: expected one of ${RELATION_KINDS.join(", ")}, got "${r}"`);
    return r as RelationKind;
  });
  const direction = layout.direction ?? defaults.direction ?? "right";
  if (direction !== "right" && direction !== "down") throw new SystemModelError(`${file}: layout.direction: expected right or down`);
  const show = texts(d.show, `${file}: show`);
  if (show.length === 0) throw new SystemModelError(`${file}: show: name at least one element`);
  const summary = frame.summary === undefined ? [] : typeof frame.summary === "string" ? [frame.summary] : texts(frame.summary, `${file}: frame.summary`);
  return {
    id: d.id === undefined ? file.replace(/^.*\//, "").replace(/\.ya?ml$/, "") : text(d.id, `${file}: id`),
    goal: text(d.goal, `${file}: goal`),
    frame: {
      eyebrow: text(frame.eyebrow, `${file}: frame.eyebrow`),
      title: text(frame.title, `${file}: frame.title`),
      summary,
      ...(frame.source === undefined ? {} : { source: text(frame.source, `${file}: frame.source`) }),
      ...(frame.width === undefined ? {} : { width: "narrow" as const }),
    },
    ...(d.status === undefined ? {} : { status: text(d.status, `${file}: status`) }),
    ...(d.as_of === undefined ? {} : { asOf: asOfOf(d.as_of, `${file}: as_of`) }),
    show,
    hide: texts(d.hide, `${file}: hide`),
    relations,
    titles: Object.fromEntries(Object.entries(titles).map(([k, v]) => [k, text(v, `${file}: titles.${k}`)])),
    logos: flag(d.logos, `${file}: logos`, true),
    images: flag(d.images, `${file}: images`, false),
    states: statesOf(d.states, `${file}: states`),
    legend: Object.fromEntries(Object.entries(legend).map(([k, v]) => [k, text(v, `${file}: legend.${k}`)])),
    chips: Object.fromEntries(Object.entries(chips).map(([k, v]) => [k, text(v, `${file}: legend.chips.${k}`)])),
    environments: Object.fromEntries(Object.entries(environments).map(([k, v]) => [k, text(v, `${file}: legend.environments.${k}`)])),
    checks,
    layout: {
      direction,
      ...(layout.columns === undefined ? {} : { columns: columnsOf(layout.columns, `${file}: layout.columns`) }),
      below: belowOf(layout.below, `${file}: layout.below`),
      level: belowOf(layout.level, `${file}: layout.level`, "the box it sits level with, as { emulator: api }"),
    },
    ...(drawn ? { drawn: { page: text(drawn.page, `${file}: drawn.page`), ...(drawn.frame === undefined ? {} : { frame: text(String(drawn.frame), `${file}: drawn.frame`) }) } } : {}),
    ...(plan
      ? {
          plan: {
            id: text(plan.id, `${file}: plan.id`),
            phase: text(String(plan.phase ?? ""), `${file}: plan.phase`),
            title: text(plan.title, `${file}: plan.title`),
            ...(plan.note === undefined ? {} : { note: text(plan.note, `${file}: plan.note`) }),
            ...(plan.marker === undefined ? {} : { marker: text(plan.marker, `${file}: plan.marker`) }),
          },
        }
      : {}),
    ...(card ? { card } : {}),
  };
}

function cardOf(value: unknown, at: string): ViewCard {
  const d = dict(value, at, ["eyebrow", "title", "rows", "where"]);
  if (!Array.isArray(d.rows) || d.rows.length === 0) throw new SystemModelError(`${at}.rows: expected a list of rows`);
  if (d.rows.length > CARD_ROWS) throw new SystemModelError(`${at}.rows: ${d.rows.length} rows, and a card holds ${CARD_ROWS} at most: group the parts further`);
  const rows = d.rows.map((r, i) => {
    const rd = dict(r, `${at}.rows[${i}]`, ["title", "of", "note"]);
    const of = Array.isArray(rd.of) ? rd.of : [rd.of];
    if (of.length === 0) throw new SystemModelError(`${at}.rows[${i}].of: name the parts it groups`);
    return {
      title: text(rd.title, `${at}.rows[${i}].title`),
      of: of.map((id, j) => text(id, `${at}.rows[${i}].of[${j}]`)),
      ...(rd.note === undefined ? {} : { note: text(rd.note, `${at}.rows[${i}].note`) }),
    };
  });
  const where = (Array.isArray(d.where) ? d.where : []).map((w, i) => {
    const wd = dict(w, `${at}.where[${i}]`, ["of", "text"]);
    return { of: text(wd.of, `${at}.where[${i}].of`), text: text(wd.text, `${at}.where[${i}].text`) };
  });
  return { eyebrow: text(d.eyebrow, `${at}.eyebrow`), ...(d.title === undefined ? {} : { title: text(d.title, `${at}.title`) }), rows, where };
}

/** What one view draws from the model. */
export interface Selection {
  /** In model order, a container before what it holds. */
  elements: Element[];
  relations: Relation[];
  /** What the model has and the picture leaves out: for the text beside it. */
  left: { elements: Element[]; relations: Relation[] };
}

/** Every id a view names, and where: an unknown one is an error. */
export function viewIds(view: View): Array<{ id: string; at: string }> {
  return [
    ...view.show.map((id) => ({ id, at: "show" })),
    ...view.hide.map((id) => ({ id, at: "hide" })),
    ...Object.keys(view.titles).map((id) => ({ id, at: "titles" })),
    ...Object.entries(view.layout.below).flatMap(([id, from]) => [
      { id, at: "layout.below" },
      { id: from, at: `layout.below.${id}` },
    ]),
    ...Object.entries(view.layout.level ?? {}).flatMap(([id, with_]) => [
      { id, at: "layout.level" },
      { id: with_, at: `layout.level.${id}` },
    ]),
    ...(view.card?.rows ?? []).flatMap((r, i) => r.of.map((id) => ({ id, at: `card.rows[${i}].of` }))),
    ...(view.card?.where ?? []).map((w, i) => ({ id: w.of, at: `card.where[${i}].of` })),
    ...Object.entries(view.layout.columns ?? {}).flatMap(([container, columns]) => [
      ...(container === TOP ? [] : [{ id: container, at: "layout.columns" }]),
      ...columns.flat().map((id) => ({ id, at: `layout.columns.${container}` })),
    ]),
  ];
}

export function selectView(model: SystemModel, view: View): Selection {
  for (const { id, at } of viewIds(view)) {
    if (!model.elements.has(id)) throw new SystemModelError(`view ${view.id}: ${at} names "${id}", which the model does not have`);
  }
  const hidden = new Set(view.hide.flatMap((id) => subtree(model, model.elements.get(id) as Element).map((e) => e.id)));
  const shown = new Set(view.show.flatMap((id) => subtree(model, model.elements.get(id) as Element).map((e) => e.id)).filter((id) => !hidden.has(id)));
  const elements = [...model.elements.values()].filter((e) => shown.has(e.id));
  // An element whose container is not shown is drawn at the top level: say so, rather than move it silently.
  const relations = model.relations.filter((r) => view.relations.includes(r.kind) && shown.has(r.from) && shown.has(r.to));
  return {
    elements,
    relations,
    left: {
      elements: [...model.elements.values()].filter((e) => !shown.has(e.id)),
      relations: model.relations.filter((r) => !relations.includes(r)),
    },
  };
}

/** The name an element goes by on this picture. */
export function titleOf(view: View, e: Element): string | undefined {
  return view.titles[e.id] ?? textFact(e, "title");
}
