import { parse } from "yaml";
import { SystemModelError } from "./model";

// A plan as a report's picture draws it: its phases in order, each with its status
// and its share of the work, in groups by the phase's number. A plan is not part of
// the system: it is a file of its own, .shchn/plans/<id>.yaml, written by the plan
// extractor from the plan's own text (tools/lib/extract/plan.ts):
//
//   writer: plan
//   read: [{ from: plans, commit: 3f2a9c1 }]   # the repository it was read from, and the commit that last changed the plan
//   plan: installation
//   phases:
//     - { id: 2a, group: "2", status: in progress, share: 0.2051 }
//     - { id: 2b, group: "2", status: not started, share: 0.0513 }
//
// A share is a phase's part of the whole drawn plan, and the only measure a picture
// gets: a plan's own sizes (days, points) are never written here. The shares add up
// to 1.
//
// Names are optional, for a page that lists the plan: the plan's `title`, a name per
// group (`groups: { "1": Build the kit }`) and per phase (`name`). The extractor writes
// them only where the project allows the plan's own words to be shown; a hand file
// beside it, plans/<id>.names.yaml, gives them otherwise, and wins:
//
//   title: The Shop's installation
//   groups: { "2": Back it up, and watch it }
//   phases: { 2a: Backups and restores }
//
// On a report's picture the plan is a strip across the header (the Plan strip): a
// bar per phase, as long as its share, coloured by its status; the report's own phase
// is marked, in the report's own status, which may say more than the plan does yet.

export const PLAN_STATUSES = ["done", "in review", "in progress", "not started"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** The Plan step's and the Plan key item's Status variant, by status. */
export const STATUS_VARIANT: Record<PlanStatus, string> = {
  done: "Done",
  "in review": "In review",
  "in progress": "In progress",
  "not started": "Not started",
};

export interface PlanPhase {
  id: string;
  group: string;
  status: PlanStatus;
  share: number;
  name?: string;
  /** The stage of the delivery the phase belongs to, where the plan says: a page lays the plans out by it. */
  stage?: number;
}

export interface PlanData {
  id: string;
  writer: string;
  read: Array<{ from?: string; commit?: string; file?: string }>;
  title?: string;
  /** A group's name, by the group's id. */
  groups?: Record<string, string>;
  phases: PlanPhase[];
}

/** A plan's names given by hand, laid over the plan's own. */
export interface PlanNames {
  title?: string;
  groups: Record<string, string>;
  phases: Record<string, string>;
}

type Dict = Record<string, unknown>;

function dict(value: unknown, at: string, allowed: readonly string[]): Dict {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SystemModelError(`${at}: expected a mapping`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new SystemModelError(`${at}: unknown key "${key}". Known keys: ${allowed.join(", ")}`);
  }
  return value as Dict;
}

/** "in-review", "In review" and "in review" are one status. */
export function planStatus(raw: unknown, at: string): PlanStatus {
  const s = typeof raw === "string" ? raw.trim().toLowerCase().replace(/[-_]+/g, " ") : "";
  if (!PLAN_STATUSES.includes(s as PlanStatus)) throw new SystemModelError(`${at}: expected one of ${PLAN_STATUSES.join(", ")}, got ${JSON.stringify(raw)}`);
  return s as PlanStatus;
}

export function parsePlan(source: string, file: string): PlanData {
  let raw: unknown;
  try {
    raw = parse(source);
  } catch (error) {
    throw new SystemModelError(`${file}: not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const d = dict(raw, file, ["writer", "read", "plan", "title", "groups", "phases"]);
  if (typeof d.plan !== "string" || d.plan.trim() === "") throw new SystemModelError(`${file}: plan: expected the plan's id`);
  if (!Array.isArray(d.phases) || d.phases.length === 0) throw new SystemModelError(`${file}: phases: expected a list of phases`);
  const read = Array.isArray(d.read) ? d.read.map((r, i) => (typeof r === "string" ? { file: r } : (dict(r, `${file}: read[${i}]`, ["from", "commit", "file"]) as PlanData["read"][number]))) : [];
  const ids = new Set<string>();
  const phases = d.phases.map((p, i): PlanPhase => {
    const at = `${file}: phases[${i}]`;
    const pd = dict(p, at, ["id", "group", "status", "share", "name", "stage"]);
    if (pd.stage !== undefined && !(Number.isInteger(pd.stage) && (pd.stage as number) >= 0)) throw new SystemModelError(`${at}.stage: expected the number of a stage`);
    const id = String(pd.id ?? "");
    if (id === "") throw new SystemModelError(`${at}.id: expected the phase's id`);
    if (ids.has(id)) throw new SystemModelError(`${at}.id: "${id}" is listed twice`);
    ids.add(id);
    if (typeof pd.share !== "number" || !(pd.share > 0)) throw new SystemModelError(`${at}.share: expected the phase's share of the plan, a number above 0`);
    return {
      id,
      group: String(pd.group ?? id),
      status: planStatus(pd.status, `${at}.status`),
      share: pd.share,
      ...(pd.name === undefined ? {} : { name: textOf(pd.name, `${at}.name`) }),
      ...(pd.stage === undefined ? {} : { stage: pd.stage as number }),
    };
  });
  return {
    id: d.plan,
    writer: typeof d.writer === "string" ? d.writer : "hand",
    read,
    ...(d.title === undefined ? {} : { title: textOf(d.title, `${file}: title`) }),
    ...(d.groups === undefined ? {} : { groups: namesOf(d.groups, `${file}: groups`) }),
    phases,
  };
}

function textOf(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new SystemModelError(`${at}: expected text`);
  return value;
}

function namesOf(value: unknown, at: string): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SystemModelError(`${at}: expected a mapping from an id to a name`);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, textOf(v, `${at}.${k}`)]));
}

/** Reads a plan's names file, plans/<id>.names.yaml. */
export function parsePlanNames(source: string, file: string): PlanNames {
  let raw: unknown;
  try {
    raw = parse(source);
  } catch (error) {
    throw new SystemModelError(`${file}: not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const d = dict(raw ?? {}, file, ["title", "groups", "phases"]);
  return {
    ...(d.title === undefined ? {} : { title: textOf(d.title, `${file}: title`) }),
    groups: d.groups === undefined ? {} : namesOf(d.groups, `${file}: groups`),
    phases: d.phases === undefined ? {} : namesOf(d.phases, `${file}: phases`),
  };
}

/** The plan with the names given by hand laid over its own; a name for a phase or group it has not is an error. */
export function withNames(plan: PlanData, names: PlanNames, file: string): PlanData {
  const groups = new Set(plan.phases.map((p) => p.group));
  for (const g of Object.keys(names.groups)) if (!groups.has(g)) throw new SystemModelError(`${file}: groups.${g}: plan ${plan.id} has no group "${g}"`);
  for (const id of Object.keys(names.phases)) if (!plan.phases.some((p) => p.id === id)) throw new SystemModelError(`${file}: phases.${id}: plan ${plan.id} has no phase "${id}"`);
  const merged = { ...(plan.groups ?? {}), ...names.groups };
  return {
    ...plan,
    ...(names.title ? { title: names.title } : {}),
    ...(Object.keys(merged).length > 0 ? { groups: merged } : {}),
    phases: plan.phases.map((p) => (names.phases[p.id] ? { ...p, name: names.phases[p.id] as string } : p)),
  };
}

// ---------- the strip ----------

export interface PlanStripStep {
  label: string;
  group: string;
  /** The Plan step's Status variant. */
  status: string;
  current: boolean;
  share: number;
}

export interface PlanStrip {
  title: string;
  count: string;
  note: string;
  /** The current step's marker, where the view names one: carried, not drawn (the current bar is outlined). */
  marker?: string;
  /** In the plan's order; each group's steps one after another. */
  steps: PlanStripStep[];
  /** The Plan key item's Status variants of the statuses drawn, in the library's order. */
  key: string[];
}

export interface StripOptions {
  title: string;
  note?: string;
  marker?: string;
  /** The report's phase, drawn as the current one. */
  phase: string;
  /** The report's own status: its phase's on the strip. */
  status: PlanStatus;
}

/** No note under the bars unless the view gives one: the key says what the colours are, and a bar's length needs no caption. */
export const DEFAULT_NOTE = "";

/**
 * The strip a report draws for its plan: the plan's statuses, but the report's own for its phase, which it
 * knows first ("in review" while the plan still says in progress). The count names the report's phase and its
 * status, then how many of the rest are in each status.
 */
export function planStrip(plan: PlanData, options: StripOptions): PlanStrip {
  if (!plan.phases.some((p) => p.id === options.phase)) {
    throw new SystemModelError(`plan ${plan.id} has no phase "${options.phase}". Its phases: ${plan.phases.map((p) => p.id).join(", ")}`);
  }
  const steps = plan.phases.map((p): PlanStripStep => {
    const current = p.id === options.phase;
    return { label: p.id, group: p.group, status: STATUS_VARIANT[current ? options.status : p.status], current, share: p.share };
  });
  const others = new Map<PlanStatus, number>();
  for (const p of plan.phases) if (p.id !== options.phase) others.set(p.status, (others.get(p.status) ?? 0) + 1);
  const count = [`${options.phase} ${options.status}`, ...PLAN_STATUSES.filter((s) => others.has(s)).map((s) => `${others.get(s)} ${s}`)].join("  ·  ");
  const shown = new Set(steps.map((s) => s.status));
  return {
    title: options.title,
    count,
    note: options.note ?? DEFAULT_NOTE,
    ...(options.marker ? { marker: options.marker } : {}),
    steps,
    key: PLAN_STATUSES.map((s) => STATUS_VARIANT[s]).filter((v) => shown.has(v)),
  };
}

/** Bars this short still show their label. */
export const MIN_BAR = 26;
/** Between two bars of a group, and between two groups. */
export const STRIP_GAP = { bar: 2, group: 12 };

/**
 * Each bar's width in whole pixels, for a strip `width` wide: the room left after the gaps shared in proportion
 * to the shares, no bar under the rule's least (those are fixed at it and the rest shared again, until none falls
 * under), rounded so that the widths add up to the room exactly. The strip's rule by default; a card's stepper
 * has its own.
 */
/** The least width a strip's bars fit in: every bar at its minimum, and the gaps. barWidths is given at least this. */
export function stripMinWidth(
  steps: Array<{ group: string }>,
  rule: { min: number; bar: number; group: number } = { min: MIN_BAR, bar: STRIP_GAP.bar, group: STRIP_GAP.group },
): number {
  if (steps.length === 0) return 0;
  const groups = steps.filter((s, i) => i === 0 || steps[i - 1]?.group !== s.group).length;
  return rule.min * steps.length + rule.group * (groups - 1) + rule.bar * (steps.length - groups);
}

export function barWidths(
  steps: Array<{ group: string; share: number }>,
  width: number,
  rule: { min: number; bar: number; group: number } = { min: MIN_BAR, bar: STRIP_GAP.bar, group: STRIP_GAP.group },
): number[] {
  if (steps.length === 0) return [];
  const MIN_BAR = rule.min;
  const groups = steps.filter((s, i) => i === 0 || steps[i - 1]?.group !== s.group).length;
  const room = width - rule.group * (groups - 1) - rule.bar * (steps.length - groups);
  if (room < MIN_BAR * steps.length) throw new SystemModelError(`a strip ${width} px wide has no room for ${steps.length} bars of at least ${MIN_BAR} px`);
  const fixed = new Set<number>();
  let exact: number[] = [];
  for (;;) {
    const free = room - MIN_BAR * fixed.size;
    const shares = steps.reduce((sum, s, i) => (fixed.has(i) ? sum : sum + s.share), 0);
    exact = steps.map((s, i) => (fixed.has(i) ? MIN_BAR : (s.share / shares) * free));
    const under = exact.map((w, i) => (!fixed.has(i) && w < MIN_BAR ? i : -1)).filter((i) => i >= 0);
    if (under.length === 0) break;
    for (const i of under) fixed.add(i);
  }
  // Rounded on the running total, so that no rounding is lost and the last bar ends at the room's edge.
  let before = 0;
  let total = 0;
  return exact.map((w) => {
    total += w;
    const end = Math.round(total);
    const bar = end - before;
    before = end;
    return bar;
  });
}
