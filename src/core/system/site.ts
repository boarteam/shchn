import { PLAN_STATUSES, type PlanData, type PlanPhase, type PlanStatus } from "./plan";
import { type View } from "./view";

// The progress site: one page over a project's plans and the reports drawn on them
// (docs/system-site.md). This module turns the plans and the report views into the
// site's data, site.json, and checks what a page needs that a picture does not:
// addresses a page can be opened at. A plan or a phase with no name is shown by its id,
// and said so. Pure: no files, no clock. The same plans and views give the same data,
// byte for byte (siteJson).
//
// A page's address is `#<plan>` or `#<plan>-<phase>`: a host that passes only a plain
// `#name` to the page (letters, digits and hyphens) can still open it on a phase. So a
// plan's id and a phase's id are lowercase letters and digits, words joined by hyphens.

/** A plan as the site reads it: the plan file, with the names a reader sees. */
export interface SitePlanInput extends PlanData {
  /** The plan's name, on its button. */
  title?: string;
  /** A group's name, by the group's number. */
  groups?: Record<string, string>;
  phases: Array<PlanPhase & { name?: string }>;
}

export interface SiteInput {
  /** The page's title. */
  title: string;
  /** The plans, in the order the page shows them. */
  plans: SitePlanInput[];
  /** The delivery's stages by number, with their names, where the project names them: the overview's columns. */
  stages?: Record<string, string>;
  /** Every view that reports on a phase (`plan:` set); the others are left out. */
  views: View[];
  /** The scene file of a report, by the report's address, where one was exported: the page draws it. */
  scenes?: Record<string, string>;
}

export interface SitePhase {
  id: string;
  group: string;
  name: string;
  /** Its report's status where it has one, which may say more than the plan does yet; else the plan's. */
  status: PlanStatus;
  share: number;
  /** The stage of the delivery it belongs to, where its plan says; none for a phase on no stage. */
  stage: number | null;
  /** The address of the report on this phase, if there is one. */
  report: string | null;
}

export interface SitePlan {
  id: string;
  title: string;
  groups: Record<string, string>;
  phases: SitePhase[];
}

export interface SiteReport {
  /** Its address: `<plan>-<phase>`. */
  id: string;
  plan: string;
  phase: string;
  /** The view it is drawn from. */
  view: string;
  /** The report's own status: its phase's, as the report knows it. */
  status: string | null;
  asOf: { date: string | null; commits: Record<string, string> | null };
  goal: string;
  title: string;
  /** What the phase built, in a sentence or two: the view's summary's first line. */
  built: string | null;
  /** The scene's file in the bundle, which the page draws, or none while no scene was exported. */
  scene: string | null;
}

export interface SiteData {
  title: string;
  /** The stages' names, by number: the overview's columns are every stage a phase is on, in order. */
  stages: Record<string, string>;
  plans: SitePlan[];
  reports: SiteReport[];
}

/** The ids a host keeps for itself: a page never takes one as its address. */
export const RESERVED_ADDRESSES = ["settings", "sidebar", "customize", "upgrade", "downloads"] as const;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Why an address cannot be a page's, or undefined when it can. */
export function addressProblem(address: string): string | undefined {
  if (!ID.test(address)) return `"${address}" is not lowercase letters and digits joined by hyphens`;
  if ((RESERVED_ADDRESSES as readonly string[]).includes(address) || address.startsWith("comment-")) return `"${address}" is an address the host keeps for itself`;
  return undefined;
}

export const reportAddress = (plan: string, phase: string): string => `${plan}-${phase}`;

/** The site's data; every problem that keeps a page from being built from it; and what it shows by id for want of a name. */
export function siteData(input: SiteInput): { data: SiteData; errors: string[]; notes: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  const scenes = input.scenes ?? {};
  const reports = new Map<string, SiteReport>();
  const planIds = new Set(input.plans.map((p) => p.id));
  for (const view of input.views) {
    if (!view.plan) continue;
    const id = reportAddress(view.plan.id, view.plan.phase);
    const plan = input.plans.find((p) => p.id === view.plan?.id);
    if (!plan) {
      errors.push(`views/${view.id}: reports on plan "${view.plan.id}", which the site has no plan file for. Plans: ${[...planIds].join(", ") || "none"}`);
      continue;
    }
    if (!plan.phases.some((p) => p.id === view.plan?.phase)) {
      errors.push(`views/${view.id}: reports on phase "${view.plan.phase}", which plan "${plan.id}" does not have`);
      continue;
    }
    const twin = reports.get(id);
    if (twin) {
      errors.push(`views/${view.id}: reports on ${id}, as views/${twin.view} does: a phase has one report`);
      continue;
    }
    reports.set(id, {
      id,
      plan: plan.id,
      phase: view.plan.phase,
      view: view.id,
      status: view.status ?? null,
      asOf: { date: view.asOf?.date ?? null, commits: view.asOf?.commits ?? null },
      goal: view.goal,
      title: view.frame.title,
      built: view.frame.summary[0] ?? null,
      scene: scenes[id] ?? null,
    });
  }
  const plans = input.plans.map((plan): SitePlan => {
    const at = `plans/${plan.id}`;
    const problem = addressProblem(plan.id);
    if (problem) errors.push(`${at}: the plan's id ${problem}`);
    if (!plan.title) notes.push(`${at}: no title, shown by its id`);
    const groups: Record<string, string> = {};
    for (const phase of plan.phases) {
      const name = plan.groups?.[phase.group];
      if (name) groups[phase.group] = name;
    }
    const phases = plan.phases.map((phase): SitePhase => {
      const address = reportAddress(plan.id, phase.id);
      const bad = addressProblem(address);
      if (bad) errors.push(`${at}: phase ${phase.id}: its address ${bad}`);
      const report = reports.get(address);
      const status = report?.status ? statusOf(report.status) : undefined;
      return {
        id: phase.id,
        group: phase.group,
        name: phase.name ?? phase.id,
        status: status ?? phase.status,
        share: phase.share,
        stage: phase.stage ?? null,
        report: report ? address : null,
      };
    });
    const unnamed = plan.phases.filter((p) => !p.name).map((p) => p.id);
    if (unnamed.length > 0) notes.push(`${at}: ${unnamed.length} of ${plan.phases.length} phases have no name and are shown by their ids (${unnamed.join(", ")})`);
    return { id: plan.id, title: plan.title ?? plan.id, groups, phases };
  });
  return { data: { title: input.title, stages: input.stages ?? {}, plans, reports: [...reports.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) }, errors, notes };
}

/** A report's status as a plan's, where it is one: "in-review" and "In review" are "in review". */
function statusOf(raw: string): PlanStatus | undefined {
  const s = raw.trim().toLowerCase().replace(/[-_]+/g, " ");
  return (PLAN_STATUSES as readonly string[]).includes(s) ? (s as PlanStatus) : undefined;
}

/** The report a page opens on when its address names none: the one read last, the last listed among equals. */
export function latestReport(data: SiteData): SiteReport | undefined {
  const order = data.plans.flatMap((p) => p.phases.filter((x) => x.report).map((x) => x.report as string));
  return [...data.reports].sort((a, b) => (a.asOf.date ?? "").localeCompare(b.asOf.date ?? "") || order.indexOf(a.id) - order.indexOf(b.id)).at(-1);
}

/** The data as site.json: keys sorted at every level, two spaces, a final newline. */
export function siteJson(data: SiteData): string {
  return `${JSON.stringify(sorted(data), null, 2)}\n`;
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}
