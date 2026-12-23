import { MIN_BAR, PLAN_STATUSES, type PlanData, STATUS_VARIANT, STRIP_GAP } from "./plan";
import type { Placement, Point, Rect } from "./layout";
import { type SystemModel, relationKey, stateOf, stepOf } from "./model";
import type { LegendRow, SceneBox, SceneChip, SceneTag, SystemScene } from "./scene";
import { BADGE_ICON, type SvgAsset, iconsOf } from "./svg";
import type { View } from "./view";

/** The words a part of a request's path shows beside its name, and a step zone's number: none for the other boxes. */
function wordsOf(b: SceneBox): Record<string, string> | undefined {
  const keys = ["Stops", "Lets through", "Does", "Caption", "Step"].filter((k) => b.text[k] !== undefined);
  return keys.length > 0 ? Object.fromEntries(keys.map((k) => [k, b.text[k] as string])) : undefined;
}

// A laid-out scene as JSON, for a page that draws the picture itself in the browser
// (with zoom, drag, and a part's facts on click), from the same data and placement as
// the Figma picture and the SVG. Version 1 of the schema, `shchn.scene/1`, is described
// in docs/system-pictures.md ("For a page: the scene as JSON"). Everything a page needs is
// in the document: positions and sizes in the picture's own coordinates (the Figma
// measurements), the icons and logos it uses, and every fact of every part drawn with who
// gave it, where it was read and at which commit. Keys come out sorted, so the same input
// gives the same bytes.

export const SCENE_SCHEMA = "shchn.scene/1";

/** Where the data was read: each source repository at a commit, and whether it was read as pinned. */
export interface SceneSources {
  from: "head" | "commits" | "lock";
  /** By source name (`self`, and each other repository): the commit read, and whether the working tree differed. */
  commits: Record<string, { commit?: string; dirty?: boolean }>;
}

export interface SceneFact {
  fact: string;
  value: unknown;
  writer: string;
  source?: string;
  /** The source repository the writer read: `self` for every fact of the model. */
  repo: string;
}

export interface SceneJson {
  schema: typeof SCENE_SCHEMA;
  view: string;
  goal: string;
  status?: string;
  asOf?: { date?: string; commits?: Record<string, string> };
  sources: SceneSources;
  frame: { eyebrow: string; title: string; summary: string[]; source?: string };
  /** The picture's own size: every position below is from its top-left corner. */
  size: { width: number; height: number };
  boxes: Array<{
    id: string;
    parent?: string;
    container: boolean;
    component: string;
    variant: Record<string, string>;
    name: string;
    detail?: string;
    /** What it is in words, for a reader: `brief`, one line for a technical one; `explain`, the context in plain words; `details`, the whole technical account. */
    about?: About;
    icon: string;
    label?: string;
    labelIcon?: string;
    logo?: string;
    tags: SceneTag[];
    /** Its environment's badge, first in its badges, and the badge's icon: on a picture of two or more environments. */
    env?: string;
    envIcon?: string;
    /** A part of a request's path: its words (what a check stops and lets through, what a transform does, a sender's or an outcome's caption), a step zone's "Step 1", and its Action chip. */
    text?: Record<string, string>;
    chip?: SceneChip;
    /** Its state on its kind's scale, the note on it, and its step: not-yet, proved or real. */
    state?: { is: string; note?: string; step: string };
    x: number;
    y: number;
    w: number;
    h: number;
  }>;
  edges: Array<{ id: string; from: string; to: string; kind: string; planned: boolean; arrow: boolean; points: Point[]; label?: string; labelAt?: Point; about?: About }>;
  /** The legend; an environment's row names its badge's icon. */
  legend: { heading: string; rows: Array<LegendRow & { envIcon?: string }> };
  plan?: {
    id: string;
    title: string;
    phase: string;
    count: string;
    note: string;
    marker?: string;
    key: string[];
    /** Each bar: its share of the plan; a page lays them out with `barWidths` (src/core/system/plan.ts) or the rule below. */
    steps: Array<{ id: string; group: string; status: string; current: boolean; share: number; name?: string }>;
    rule: { minBar: number; gapInGroup: number; gapBetweenGroups: number };
    groups?: Record<string, string>;
    read: PlanData["read"];
  };
  /** What a click on a part shows, by box or edge id: every fact, with its provenance. */
  facts: Record<string, SceneFact[]>;
  /** The library's icons and logos the scene names, each from its own top-left corner. */
  assets: Record<string, SvgAsset>;
}

const round = (v: number): number => Math.round(v * 100) / 100;
const rect = (r: Rect): { x: number; y: number; w: number; h: number } => ({ x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) });

/**
 * What a part is, in words a reader gets on a click, written by a person: `brief`, one line a technical reader is
 * satisfied with; `explain`, the context in plain words; `details`, the technical account a CTO reads to the end, what
 * it is, how it is built and why so, in paragraphs (a line break between two).
 */
export interface About {
  brief?: string;
  explain?: string;
  details?: string;
}

/** The facts that are a reader's words rather than facts about the system: shown as text, not listed among the facts. */
export const ABOUT_FACTS = ["brief", "explain", "details"] as const;

/** An element's words for a reader, from its `brief`, `explain` and `details`, where it has them. */
export function aboutOf(facts: Record<string, { value: unknown }> | undefined): About | undefined {
  const text = (key: string): string | undefined => {
    const v = facts?.[key]?.value;
    return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  };
  const brief = text("brief");
  const explain = text("explain");
  const details = text("details");
  return brief || explain || details ? { ...(brief ? { brief } : {}), ...(explain ? { explain } : {}), ...(details ? { details } : {}) } : undefined;
}

export function sceneJson(
  scene: SystemScene,
  placement: Placement,
  model: SystemModel,
  view: View,
  plan: PlanData | undefined,
  sources: SceneSources,
  assets: Record<string, SvgAsset>,
): SceneJson {
  const used = new Set<string>();
  const legendIcon = (env: string): string | undefined => {
    const icon = BADGE_ICON[env];
    if (icon) used.add(icon);
    return icon;
  };
  const stateFor = (id: string): { state?: { is: string; note?: string; step: string } } => {
    const s = stateOf(model, id);
    const step = stepOf(model, id);
    return s && step ? { state: { is: s.is, ...(s.note ? { note: s.note } : {}), step: step.step } } : {};
  };
  const word = (variant: string): string => PLAN_STATUSES.find((s) => STATUS_VARIANT[s] === variant) ?? variant;
  const boxes = scene.boxes
    .filter((b) => placement.boxes[b.id])
    .map((b) => {
      const icons = iconsOf(b);
      const envIcon = b.env ? BADGE_ICON[b.env] : undefined;
      for (const name of [icons.icon, icons.labelIcon, envIcon, b.flags["Show logo"] ? b.logo : undefined]) if (name) used.add(name);
      const about = aboutOf(model.elements.get(b.id)?.facts);
      return {
        id: b.id,
        ...(b.parent ? { parent: b.parent } : {}),
        container: b.container,
        component: b.component,
        variant: b.variant,
        name: b.text.Name ?? b.id,
        ...(b.text.Detail && b.flags["Show detail"] ? { detail: b.text.Detail } : {}),
        ...(about ? { about } : {}),
        ...icons,
        ...(b.logo && b.flags["Show logo"] ? { logo: b.logo } : {}),
        tags: b.flags["Show badges"] ? b.tags : [],
        ...(b.env && envIcon ? { env: b.env, envIcon } : {}),
        ...(wordsOf(b) ? { text: wordsOf(b) } : {}),
        ...(b.chip ? { chip: b.chip } : {}),
        ...stateFor(b.id),
        ...rect(placement.boxes[b.id] as Rect),
      };
    });
  const edges = scene.edges
    .filter((e) => placement.edges[e.id])
    .map((e) => {
      const route = placement.edges[e.id] as Placement["edges"][string];
      const words = model.words?.get(relationKey(e.from, e.to));
      const about = words ? aboutOf({ brief: { value: words.brief }, explain: { value: words.explain }, details: { value: words.details } }) : undefined;
      return {
        id: e.id,
        from: e.from,
        to: e.to,
        kind: e.kind,
        planned: e.planned,
        arrow: e.arrow,
        points: route.points.map((p) => ({ x: round(p.x), y: round(p.y) })),
        ...(e.label ? { label: e.label } : {}),
        ...(e.label && route.label ? { labelAt: { x: round(route.label.x), y: round(route.label.y) } } : {}),
        ...(about ? { about } : {}),
      };
    });

  // Every fact of what is drawn: an element's facts, its kind and who declared it, its state and its proof; a line's relations and state
  const facts: Record<string, SceneFact[]> = {};
  for (const b of boxes) {
    const e = model.elements.get(b.id);
    if (!e) continue;
    const list: SceneFact[] = [{ fact: "kind", value: e.kind, writer: e.kindBy ?? e.declared.writer, ...(e.declared.source ? { source: e.declared.source } : {}), repo: "self" }];
    for (const key of Object.keys(e.facts).sort()) {
      if ((ABOUT_FACTS as readonly string[]).includes(key)) continue;
      const f = e.facts[key];
      if (f) list.push({ fact: key, value: f.value, writer: f.writer, ...(f.source ? { source: f.source } : {}), repo: "self" });
    }
    const state = stateOf(model, b.id);
    if (state) list.push({ fact: "state", value: state.note ? `${state.is} (${state.note})` : state.is, writer: state.writer, ...(state.proof ? { source: state.proof } : {}), repo: "self" });
    facts[b.id] = list;
  }
  for (const e of edges) {
    const list: SceneFact[] = model.relations
      .filter((r) => r.from === e.from && r.to === e.to)
      .map((r) => ({ fact: r.kind, value: r.label ?? true, writer: r.writer, ...(r.source ? { source: r.source } : {}), repo: "self" }));
    const state = stateOf(model, relationKey(e.from, e.to));
    if (state) list.push({ fact: "state", value: state.is, writer: state.writer, ...(state.proof ? { source: state.proof } : {}), repo: "self" });
    facts[e.id] = list;
  }

  return {
    schema: SCENE_SCHEMA,
    view: view.id,
    goal: view.goal,
    ...(view.status ? { status: view.status } : {}),
    ...(view.asOf ? { asOf: view.asOf } : {}),
    sources,
    frame: { eyebrow: view.frame.eyebrow, title: view.frame.title, summary: view.frame.summary, ...(view.frame.source ? { source: view.frame.source } : {}) },
    size: { width: round(placement.width), height: round(placement.height) },
    boxes,
    edges,
    legend: { ...scene.legend, rows: scene.legend.rows.map((r) => (r.env ? { ...r, envIcon: legendIcon(r.env) } : r)) },
    ...(scene.plan && view.plan
      ? {
          plan: {
            id: view.plan.id,
            title: scene.plan.title,
            phase: view.plan.phase,
            count: scene.plan.count,
            note: scene.plan.note,
            ...(scene.plan.marker ? { marker: scene.plan.marker } : {}),
            key: scene.plan.key.map(word),
            steps: scene.plan.steps.map((s, i) => {
              const name = plan?.phases[i]?.name;
              return { id: s.label, group: s.group, status: word(s.status), current: s.current, share: s.share, ...(name ? { name } : {}) };
            }),
            rule: { minBar: MIN_BAR, gapInGroup: STRIP_GAP.bar, gapBetweenGroups: STRIP_GAP.group },
            ...(plan?.groups ? { groups: plan.groups } : {}),
            read: plan?.read ?? [],
          },
        }
      : {}),
    facts,
    assets: Object.fromEntries([...used].filter((n) => assets[n]).sort().map((n) => [n, assets[n] as SvgAsset])),
  };
}

/** JSON with every object's keys sorted, so the same scene gives the same bytes. */
export function stableJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])]));
    return v;
  };
  return `${JSON.stringify(sort(value))}\n`;
}
