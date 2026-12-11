import { Document } from "yaml";
import { SystemModelError } from "../../../src/core/system/model";
import { type PlanData, type PlanPhase, type PlanStatus, PLAN_STATUSES } from "../../../src/core/system/plan";

// The plan extractor: a plan written in Markdown, read for what a report's strip
// draws (src/core/system/plan.ts). It needs two tables in the plan:
//
//   a status table, one row a phase, in the plan's order: a column of phase ids (`#`)
//   and a mark of its status in the row's first cell:
//
//     | | # | Phase | Status |
//     |---|---|---|---|
//     | ✅ | 1 | Draft the plan | Done |
//     | ⏳ | 2a | Build the kit | In review |
//
//   a size table, one row a phase: a column whose cell starts with the phase's id
//   (`Part`) and one with its size (`Size`): a number, or a range "3 to 5", whose
//   middle is taken; fractions may be written ¼ ½ ¾. Only the first number or range
//   of a cell counts ("**2 to 3**: 1 of it waiting" is 2 to 3).
//
// A phase is drawn when it has a size; one the size table does not list (the plan's
// own drafting, a row of sums) is noted and left out. Phases keep the status table's
// order and are grouped by the number their id starts with. The sizes themselves are
// never written: each phase's share of the sum is.

export interface PlanSettings {
  /** The status table's column of phase ids. */
  id?: string;
  /** The size table's column that names the phase. */
  part?: string;
  /** The size table's column of sizes. */
  size?: string;
  /** A status's mark in a status row's first cell. */
  marks?: Record<string, PlanStatus>;
}

export const DEFAULT_MARKS: Record<string, PlanStatus> = { "✅": "done", "🔍": "in review", "⏳": "in progress", "⬜": "not started" };

/** A table of the Markdown text: its header's cells and its rows' cells, as written. */
interface Table {
  header: string[];
  rows: string[][];
}

function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.trim());
}

export function markdownTables(markdown: string): Table[] {
  const lines = markdown.split(/\r?\n/);
  const tables: Table[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const head = lines[i] ?? "";
    const rule = lines[i + 1] ?? "";
    if (!head.trim().startsWith("|") || !/^\s*\|?\s*:?-{3,}/.test(rule)) continue;
    const table: Table = { header: cells(head), rows: [] };
    let j = i + 2;
    for (; j < lines.length && (lines[j] ?? "").trim().startsWith("|"); j++) table.rows.push(cells(lines[j] ?? ""));
    tables.push(table);
    i = j - 1;
  }
  return tables;
}

const plain = (cell: string): string => cell.replace(/\*\*|__|`/g, "").trim();
const FRACTION: Record<string, number> = { "¼": 0.25, "½": 0.5, "¾": 0.75 };
const NUMBER = String.raw`(?:\d+(?:\.\d+)?[¼½¾]?|[¼½¾])`;
const SIZE = new RegExp(`(${NUMBER})(?:\\s*(?:to|–|—|-)\\s*(${NUMBER}))?`);

function number(text: string): number {
  const last = text.slice(-1);
  const fraction = FRACTION[last];
  if (fraction === undefined) return Number(text);
  const whole = text.slice(0, -1);
  return (whole === "" ? 0 : Number(whole)) + fraction;
}

/** The size a cell gives: the middle of its first range, or its first number; undefined when it has none. */
export function sizeOf(cell: string): number | undefined {
  const m = SIZE.exec(plain(cell));
  if (!m || !m[1]) return undefined;
  const a = number(m[1]);
  const b = m[2] ? number(m[2]) : a;
  return (a + b) / 2;
}

function column(table: Table, name: string): number {
  return table.header.findIndex((h) => plain(h).toLowerCase() === name.toLowerCase());
}

function findTable(tables: Table[], names: string[], what: string): Table {
  const found = tables.find((t) => names.every((n) => column(t, n) >= 0));
  if (!found) throw new SystemModelError(`the plan has no ${what}: no table with the columns ${names.map((n) => `"${n}"`).join(" and ")}`);
  return found;
}

/** The plan's phases and their shares, and notes on what was left out. */
export function planFromMarkdown(markdown: string, id: string, settings: PlanSettings = {}): { plan: PlanData; notes: string[] } {
  const idColumn = settings.id ?? "#";
  const partColumn = settings.part ?? "Part";
  const sizeColumn = settings.size ?? "Size";
  const marks = settings.marks ?? DEFAULT_MARKS;
  for (const [mark, status] of Object.entries(marks)) {
    if (!PLAN_STATUSES.includes(status)) throw new SystemModelError(`marks.${mark}: expected one of ${PLAN_STATUSES.join(", ")}`);
  }
  const tables = markdownTables(markdown);
  const statusTable = findTable(tables, [idColumn], "status table");
  const sizeTable = findTable(tables, [partColumn, sizeColumn], "size table");
  const notes: string[] = [];

  const order: Array<{ id: string; status: PlanStatus }> = [];
  const idAt = column(statusTable, idColumn);
  for (const row of statusTable.rows) {
    const phase = plain(row[idAt] ?? "");
    if (phase === "") continue;
    const first = row[0] ?? "";
    const mark = Object.keys(marks).find((m) => first.includes(m));
    if (!mark) throw new SystemModelError(`the status table's row "${phase}" has no mark of its status in its first cell. Marks: ${Object.keys(marks).join(" ")}`);
    order.push({ id: phase, status: marks[mark] as PlanStatus });
  }

  const sizes = new Map<string, number>();
  const partAt = column(sizeTable, partColumn);
  const sizeAt = column(sizeTable, sizeColumn);
  const known = new Set(order.map((p) => p.id));
  for (const row of sizeTable.rows) {
    const part = plain(row[partAt] ?? "");
    const phase = part.split(/\s+/)[0] ?? "";
    if (!known.has(phase)) {
      notes.push(`the size table's row "${part}" names no phase of the status table: left out`);
      continue;
    }
    const size = sizeOf(row[sizeAt] ?? "");
    if (size === undefined || size <= 0) throw new SystemModelError(`the size table's row "${phase}" gives no size: "${row[sizeAt] ?? ""}"`);
    sizes.set(phase, size);
  }

  const drawn = order.filter((p) => {
    if (sizes.has(p.id)) return true;
    notes.push(`phase ${p.id} has no size: left off the strip`);
    return false;
  });
  if (drawn.length === 0) throw new SystemModelError("no phase of the status table has a size");
  const sum = drawn.reduce((s, p) => s + (sizes.get(p.id) as number), 0);
  const phases = drawn.map((p): PlanPhase => ({
    id: p.id,
    group: /^\d+/.exec(p.id)?.[0] ?? p.id,
    status: p.status,
    share: Math.round(((sizes.get(p.id) as number) / sum) * 1e4) / 1e4,
  }));
  return { plan: { id, writer: "plan", read: [], phases }, notes };
}

/** The plan's file as the extractor writes it, every run whole. */
export function planYaml(plan: PlanData): string {
  const doc = new Document({ writer: plan.writer, read: plan.read, plan: plan.id, phases: plan.phases });
  doc.commentBefore = [
    " Written by `npm run system -- extract` in shchn (its plan extractor) from the plan under `read`, at",
    " that commit. Do not edit it by hand: the next run writes it again. A share is a phase's part of the",
    " whole drawn plan; the plan's own sizes are not written here.",
  ].join("\n");
  const phases = doc.get("phases", true) as { items: Array<{ flow: boolean }> };
  for (const item of phases.items) item.flow = true;
  const read = doc.get("read", true) as { items: Array<{ flow: boolean }> } | undefined;
  for (const item of read?.items ?? []) item.flow = true;
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}
