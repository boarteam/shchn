import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import { barWidths } from "./plan";
import type { SceneBox, SceneEdge, SystemScene } from "./scene";
import { TOP } from "./view";

// Where everything of a scene goes, from the sizes Figma measured (the runtime's
// "measure" pass): a box's size is never guessed from its text.
//
// Where each box goes is the view's placement (`layout.columns`), decided once by
// Claude or a person (placement.ts). From it the places follow without a choice:
//
//   - each container's columns side by side, 40 px apart, 80 px beside a column
//     that holds a container, less the sides of a container that only wraps another
//     (an engine around a network), so that the wrapper does not widen the row; never
//     under 40; the boxes of a column 28 px apart and lined up on its
//     leading edge (rule 7 of a picture); each column centred on its row, unless one of
//     its boxes sits level with another (`layout.level`): then the column moves, inside
//     its container, so that the two share a middle, the other placed first;
//   - a container as large as its padding (measured in Figma) and its columns;
//   - a box set below the flow (`layout.below`) 40 px under everything, starting at
//     the leading edge of the column of the box it hangs from, joined by a straight
//     line down from that box's middle.
//
// A top-down flow (`direction: down`) is the same placement turned a quarter: its lists are rows, top to
// bottom, laid out as columns on the boxes turned, and turned back.
//
// A channel between two columns is as wide as the widest label of a line that turns in it, and a label sits
// on the longest stretch of its line it fits along. A line that shares part of its way with another (lines into
// one box, joining in a channel) carries its label on the first stretch of its own it fits along, counted from
// the box it leaves, so that the label names one line.
//
// Edges are routed through the gaps between columns: from the side facing the box
// called to the side facing back, turning in the channel next to the column called;
// straight across when the two boxes share a row, straight down within a column.
// Lines into one box that turn in one channel, one of them labelled, turn LEAD px before
// that box's column, the channel widened to match, so that each keeps a run of its own across it.
// A line between two boxes of one column, or between what two boxes of one column hold,
// that cannot run straight down leaves from its trailing side and runs down a channel
// beside the column, as wide as its label needs, back into the other's trailing side:
// the way a narrow picture sends its lines to what sits under everything.
// A line that would run under a box is reported.
//
// A view with no placement yet is laid out by ELK, as a first draft only.
//
// The legend is not laid out: it has a band of its own (rule 6), which the Figma
// runtime builds. Every coordinate is in the picture's body, from its top-left corner.
//
// The Report frame is as wide as the picture and its margins, and never narrower than
// FRAME.minWidth, or FRAME.narrowWidth, its text column and margins, for a view whose frame
// is narrow (`frame.width: narrow`); a report's plan strip spans it, less the inset the measure pass
// found, and each bar's width is worked out here (plan.ts).

export interface Size {
  w: number;
  h: number;
}

/** A container's inside: where its content starts, and its smallest size (its header's). */
export interface Insets {
  top: number;
  left: number;
  right: number;
  bottom: number;
  minWidth: number;
  minHeight: number;
}

/** What the Figma runtime's measure pass returns. */
export interface Measures {
  boxes: Record<string, Size>;
  containers: Record<string, Insets>;
  /** The Tag at an edge's middle, by edge id. */
  labels: Record<string, Size>;
  /** The Report frame: how much narrower than it its plan strip's bars are. Only for a report with a plan. */
  frame?: { planInset: number };
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Placement {
  width: number;
  height: number;
  boxes: Record<string, Rect>;
  /** Each edge as a polyline from its start to its end; a label's top-left corner. */
  edges: Record<string, { points: Point[]; label?: Point }>;
  /** What the layout could not do as the rules ask: a line under a box, a first draft. */
  notes: string[];
  /** The Report frame's width; a plan strip's bars, in the scene's order of its steps. */
  frame?: { width: number; plan?: { width: number; bars: number[] } };
}

/** The Report frame's margin beside the picture, its least width, and its least width when narrow: its 960 px of text and margins. */
export const FRAME = { margin: 48, minWidth: 1440, narrowWidth: 1056 };

export const GAP = { column: 40, besideContainer: 80, box: 28, below: 40 };
/** The room a line's label keeps on each side, in the channel it sits in and along its stretch. */
export const LABEL_SPACE = 12;
/** How much of a row two boxes must share for a line to run straight across. */
const STRAIGHT = 20;
/**
 * How far before the box called the lines into it turn, when several of them, one labelled, share a channel: the
 * rest of the channel is each line's own run, long enough for its label.
 */
export const LEAD = 32;

/** Every size and inset the scene needs, or a message naming what is missing. */
export function missingMeasures(scene: SystemScene, m: Measures): string[] {
  const missing: string[] = [];
  for (const b of scene.boxes) {
    if (b.container && !m.containers[b.id]) missing.push(`container ${b.id}`);
    if (!b.container && !m.boxes[b.id]) missing.push(`box ${b.id}`);
  }
  for (const e of scene.edges) if (e.label && !m.labels[e.id]) missing.push(`label of ${e.id}`);
  if (scene.plan && !m.frame) missing.push("the plan strip's inset");
  return missing;
}

export async function layoutScene(scene: SystemScene, m: Measures): Promise<Placement> {
  const missing = missingMeasures(scene, m);
  if (missing.length > 0) throw new Error(`No measure for ${missing.join(", ")}: run the measure pass again`);
  // A top-down flow is the same placement turned: its lists are rows, top to bottom, each left to right. It is laid
  // out as columns on the boxes turned a quarter, and turned back.
  const down = scene.layout.direction === "DOWN";
  const placed = scene.layout.columns
    ? down
      ? { ...turned(placeByColumns(scene, turnedMeasures(m))), columns: new Map<string, Column>() }
      : placeByColumns(scene, m)
    : { ...(await draftWithElk(scene, m)), columns: new Map<string, Column>() };
  const { columns, ...placement } = placed;
  placeBelow(scene, m, placement, columns);
  placeLabels(scene, m, placement);
  reportLinesUnderBoxes(scene, placement);
  const width = Math.max(scene.frame.width === "narrow" ? FRAME.narrowWidth : FRAME.minWidth, placement.width + 2 * FRAME.margin);
  placement.frame = { width };
  if (scene.plan && m.frame) {
    const strip = width - m.frame.planInset;
    placement.frame.plan = { width: strip, bars: barWidths(scene.plan.steps, strip) };
  }
  return placement;
}

// ---------- a top-down flow: the columns turned a quarter ----------

const turnSize = (s: Size): Size => ({ w: s.h, h: s.w });
function turnedMeasures(m: Measures): Measures {
  const each = <T, U>(o: Record<string, T>, f: (v: T) => U): Record<string, U> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
  return {
    ...m,
    boxes: each(m.boxes, turnSize),
    labels: each(m.labels, turnSize),
    containers: each(m.containers, (c) => ({ top: c.left, left: c.top, right: c.bottom, bottom: c.right, minWidth: c.minHeight, minHeight: c.minWidth })),
  };
}
function turned(p: Placement): Placement {
  return {
    ...p,
    width: p.height,
    height: p.width,
    boxes: Object.fromEntries(Object.entries(p.boxes).map(([id, r]) => [id, { x: r.y, y: r.x, w: r.h, h: r.w }])),
    edges: Object.fromEntries(Object.entries(p.edges).map(([id, e]) => [id, { points: e.points.map((q) => ({ x: q.y, y: q.x })) }])),
  };
}

// ---------- from the placement's columns ----------

interface Column {
  container: string;
  index: number;
  /** Its leading and trailing edges. */
  x1: number;
  x2: number;
}

/** The width of the channel beside each column that a line runs down, by container and column. */
type Sides = Map<string, number[]>;

/**
 * Placed once to learn which lines run down beside a column, and again with those channels as wide as their
 * labels need. A channel only moves what is right of its column, so the second placing routes the same way.
 */
function placeByColumns(scene: SystemScene, m: Measures): Placement & { columns: Map<string, Column> } {
  const first = placeOnce(scene, m, new Map());
  if (first.sides.size === 0) return first.placement;
  return placeOnce(scene, m, first.sides).placement;
}

function placeOnce(scene: SystemScene, m: Measures, sides: Sides): { placement: Placement & { columns: Map<string, Column> }; sides: Sides } {
  const byId = new Map(scene.boxes.map((b) => [b.id, b]));
  const below = new Set(Object.keys(scene.layout.below));
  const given = scene.layout.columns ?? {};
  const children = (container: string): string[] =>
    scene.boxes.filter((b) => !below.has(b.id) && (container === TOP ? !b.parent : b.parent === container)).map((b) => b.id);
  const columnsFor = (container: string): string[][] => {
    const own = given[container];
    if (own) return own;
    const ids = children(container);
    if (ids.length === 1) return [ids];
    if (ids.length > 1) throw new Error(`${container === TOP ? "The top level" : container} holds ${ids.join(", ")}, and the placement has no columns for it`);
    return [];
  };

  interface Block {
    cols: Array<{ ids: string[]; w: number; h: number }>;
    gaps: number[];
    w: number;
    h: number;
  }
  const sizes = new Map<string, Size>();
  /** The lines into one box that share a channel with another, one of them labelled: they turn LEAD before it. */
  const converging = new Set<string>();
  const blocks = new Map<string, Block>();
  const block = (container: string): Block => {
    const known = blocks.get(container);
    if (known) return known;
    const cols = columnsFor(container).map((ids) => {
      const s = ids.map(size);
      return { ids, w: Math.max(...s.map((x) => x.w)), h: s.reduce((sum, x) => sum + x.h, 0) + GAP.box * (ids.length - 1) };
    });
    const holdsContainer = cols.map((c) => c.ids.some((id) => byId.get(id)?.container));
    const wraps = cols.map((c) => Math.max(0, ...c.ids.map(wrapperSides)));
    const gaps = cols.slice(1).map((_, i) =>
      holdsContainer[i] || holdsContainer[i + 1] ? Math.max(GAP.column, GAP.besideContainer - Math.max(wraps[i] ?? 0, wraps[i + 1] ?? 0)) : GAP.column,
    );
    // A channel is as wide as the widest label of a line that turns in it, the channel next to the column called,
    // so that the label sits in it clear of both columns.
    const columnOf = new Map<string, number>();
    cols.forEach((c, i) => c.ids.forEach((id) => columnOf.set(id, i)));
    const indexOf = (id: string): number | undefined => {
      for (let at: string | undefined = id; at; at = byId.get(at)?.parent) {
        const i = columnOf.get(at);
        if (i !== undefined) return i;
      }
      return undefined;
    };
    // Lines into one box that turn in one channel, one of them labelled, turn LEAD before its column: the channel
    // holds the widest label on each line's own run, and the lead.
    const into = new Map<string, { channel: number; lines: string[]; widest: number }>();
    for (const e of scene.edges) {
      const label = e.label ? m.labels[e.id] : undefined;
      const from = indexOf(e.from);
      const to = indexOf(e.to);
      if (from === undefined || to === undefined || from === to) continue;
      const channel = from < to ? to - 1 : to;
      if (label) gaps[channel] = Math.max(gaps[channel] ?? 0, label.w + 2 * LABEL_SPACE);
      const key = `${e.to}\n${channel}`;
      const group = into.get(key) ?? { channel, lines: [], widest: 0 };
      group.lines.push(e.id);
      group.widest = Math.max(group.widest, label?.w ?? 0);
      into.set(key, group);
    }
    for (const { channel, lines, widest } of into.values()) {
      if (lines.length < 2 || widest === 0) continue;
      gaps[channel] = Math.max(gaps[channel] ?? 0, widest + 2 * LABEL_SPACE + LEAD);
      for (const id of lines) converging.add(id);
    }
    // A channel beside a column that a line runs down: after the last column it widens the block; before another,
    // the gap holds it and the usual gap beyond it.
    (sides.get(container) ?? []).forEach((w, i) => {
      if (w) gaps[i] = Math.max(gaps[i] ?? 0, w + (i < cols.length - 1 ? GAP.column : 0));
    });
    const b = { cols, gaps, w: cols.reduce((sum, c) => sum + c.w, 0) + gaps.reduce((sum, g) => sum + g, 0), h: Math.max(0, ...cols.map((c) => c.h)) };
    blocks.set(container, b);
    return b;
  };
  /** How much wider a container makes the row by only wrapping another container: its sides, and its child's if that wraps too. */
  function wrapperSides(id: string): number {
    if (!byId.get(id)?.container) return 0;
    const inside = children(id);
    const only = inside.length === 1 ? inside[0] : undefined;
    if (!only || !byId.get(only)?.container) return 0;
    const inset = m.containers[id] as Insets;
    return inset.left + inset.right + wrapperSides(only);
  }
  function size(id: string): Size {
    const known = sizes.get(id);
    if (known) return known;
    const box = byId.get(id);
    if (!box) throw new Error(`The placement names "${id}", which the picture does not have`);
    let s: Size;
    if (!box.container) s = m.boxes[id] as Size;
    else {
      const inset = m.containers[id] as Insets;
      const inner = block(id);
      s = { w: Math.max(inset.minWidth, inset.left + inner.w + inset.right), h: Math.max(inset.minHeight, inset.top + inner.h + inset.bottom) };
    }
    sizes.set(id, s);
    return s;
  }

  const boxes: Placement["boxes"] = {};
  const columns = new Map<string, Column>();
  const level = scene.layout.level ?? {};
  const notes: string[] = [];
  /** Where a column starts: centred on its row, or moved so that a box of it sits level with the box it names. */
  const columnTop = (col: { ids: string[]; h: number }, y0: number, rowH: number): number => {
    const centred = y0 + Math.round((rowH - col.h) / 2);
    let offset = 0;
    for (const id of col.ids) {
      const with_ = level[id];
      const s = size(id);
      if (with_) {
        const other = boxes[with_];
        if (!other) {
          notes.push(`${id} is not level with ${with_}, which is placed after it: name a box in an earlier column or container`);
          return centred;
        }
        const wanted = Math.round(other.y + other.h / 2 - s.h / 2) - offset;
        return Math.min(Math.max(wanted, y0), y0 + rowH - col.h);
      }
      offset += s.h + GAP.box;
    }
    return centred;
  };
  const place = (container: string, x0: number, y0: number): void => {
    const b = block(container);
    let x = x0;
    b.cols.forEach((col, index) => {
      let y = columnTop(col, y0, b.h);
      for (const id of col.ids) {
        const s = size(id);
        boxes[id] = { x, y, w: s.w, h: s.h };
        columns.set(id, { container, index, x1: x, x2: x + col.w });
        if (byId.get(id)?.container) {
          const inset = m.containers[id] as Insets;
          place(id, x + inset.left, y + inset.top);
        }
        y += s.h + GAP.box;
      }
      x += col.w + (b.gaps[index] ?? 0);
    });
  };
  place(TOP, 0, 0);
  const top = block(TOP);
  const placement = { width: top.w, height: top.h, boxes, edges: {} as Placement["edges"], notes, columns };
  const wanted: Sides = new Map();
  const ways = { columns, scene, byId, converging, sides };
  for (const e of scene.edges) {
    if (below.has(e.from) || below.has(e.to) || !boxes[e.from] || !boxes[e.to]) continue;
    const { points, beside } = route(e, placement, ways);
    placement.edges[e.id] = { points };
    if (!beside) continue;
    // The channel beside a column holds the widest label of a line that runs down it, at both ends LABEL_SPACE.
    const label = e.label ? m.labels[e.id] : undefined;
    const widths = wanted.get(beside.container) ?? [];
    widths[beside.index] = Math.max(widths[beside.index] ?? 0, label ? label.w + 2 * LABEL_SPACE : GAP.column);
    wanted.set(beside.container, widths);
  }
  return { placement, sides: wanted };
}

const right = (r: Rect): number => r.x + r.w;
const bottomOf = (r: Rect): number => r.y + r.h;
const middleY = (r: Rect): number => Math.round(r.y + r.h / 2);

interface Ways {
  columns: Map<string, Column>;
  scene: SystemScene;
  byId: Map<string, SceneBox>;
  converging: Set<string>;
  sides: Sides;
}

/**
 * The column, of their nearest common container, that holds both ends of a line or what holds them; none when
 * the two are in different columns there, or one holds the other.
 */
function sharedColumn(e: SceneEdge, ways: Ways): Column | undefined {
  const chain = (id: string): string[] => {
    const out: string[] = [];
    for (let at: string | undefined = id; at; at = ways.byId.get(at)?.parent) out.push(at);
    return out;
  };
  const ua = chain(e.from);
  const ub = chain(e.to);
  let i = ua.length - 1;
  let j = ub.length - 1;
  while (i >= 0 && j >= 0 && ua[i] === ub[j]) {
    i--;
    j--;
  }
  if (i < 0 || j < 0) return undefined;
  const ca = ways.columns.get(ua[i] as string);
  const cb = ways.columns.get(ub[j] as string);
  return ca && cb && ca.container === cb.container && ca.index === cb.index ? ca : undefined;
}

/**
 * Through the gaps between columns: across a shared row, down a shared column, else turning in a channel; down a
 * channel beside a column when its two ends share one and cannot be joined straight.
 */
function route(e: SceneEdge, p: Placement, ways: Ways): { points: Point[]; beside?: Column } {
  const { columns, scene } = ways;
  const a = p.boxes[e.from] as Rect;
  const b = p.boxes[e.to] as Rect;
  const ca = columns.get(e.from);
  const cb = columns.get(e.to);
  const sameColumn = ca && cb && ca.container === cb.container && ca.index === cb.index;
  const shared = sharedColumn(e, ways);
  // Down the channel beside the shared column: out of the trailing side, back into the other's trailing side.
  const beside = (col: Column): { points: Point[]; beside: Column } => {
    const x = col.x2 + (ways.sides.get(col.container)?.[col.index] ?? GAP.column);
    const start = { x: right(a), y: middleY(a) };
    const end = { x: right(b), y: middleY(b) };
    return { points: [start, { x, y: start.y }, { x, y: end.y }, end], beside: col };
  };
  const xFrom = Math.max(a.x, b.x);
  const xTo = Math.min(right(a), right(b));
  if (sameColumn || (xFrom < xTo && (bottomOf(a) <= b.y || bottomOf(b) <= a.y))) {
    const x = Math.round((xFrom + xTo) / 2);
    const straight = bottomOf(a) <= b.y ? [{ x, y: bottomOf(a) }, { x, y: b.y }] : [{ x, y: a.y }, { x, y: bottomOf(b) }];
    if (!shared || underBoxes(straight, p, [e.from, e.to], scene).length === 0) return { points: straight };
    return beside(shared);
  }
  if (shared) return beside(shared);
  const forward = b.x >= right(a);
  const yFrom = Math.max(a.y, b.y);
  const yTo = Math.min(bottomOf(a), bottomOf(b));
  // Straight across only where the two share a real part of a row: a line grazing a box's corner reads as a mistake.
  if (yTo - yFrom >= STRAIGHT) {
    const y = Math.round((yFrom + yTo) / 2);
    const straight = forward ? [{ x: right(a), y }, { x: b.x, y }] : [{ x: a.x, y }, { x: right(b), y }];
    if (underBoxes(straight, p, [e.from, e.to], scene).length === 0) return { points: straight };
  }
  const sibling = (c: Column | undefined, step: number): Column | undefined =>
    c ? [...columns.values()].find((x) => x.container === c.container && x.index === c.index + step) : undefined;
  let lo: number;
  let hi: number;
  if (forward) {
    hi = cb ? cb.x1 : b.x;
    lo = Math.max(ca ? ca.x2 : right(a), sibling(cb, -1)?.x2 ?? -Infinity);
    if (lo >= hi) lo = right(a);
  } else {
    lo = cb ? cb.x2 : right(b);
    hi = Math.min(ca ? ca.x1 : a.x, sibling(cb, 1)?.x1 ?? Infinity);
    if (lo >= hi) hi = a.x;
  }
  // Lines that join on their way into one box turn just before it, each with a run of its own across the channel.
  const middle = (lo + hi) / 2;
  const turn = !ways.converging.has(e.id) ? middle : forward ? Math.max(middle, hi - LEAD) : Math.min(middle, lo + LEAD);
  const x = Math.round(turn);
  const start = { x: forward ? right(a) : a.x, y: middleY(a) };
  const end = { x: forward ? b.x : right(b), y: middleY(b) };
  return { points: start.y === end.y ? [start, end] : [start, { x, y: start.y }, { x, y: end.y }, end] };
}

// ---------- a first draft by ELK, for a view with no placement yet ----------

async function draftWithElk(scene: SystemScene, m: Measures): Promise<Placement> {
  const below = new Set(Object.keys(scene.layout.below));
  const boxes = new Map(scene.boxes.map((b) => [b.id, b]));
  const leading = scene.layout.direction === "DOWN" ? "TOP" : "LEFT";
  // Only a flow's own boxes line up: a box loose on a host beside the flow would be pulled across the host.
  const inFlow = (b: SceneBox): boolean => !b.parent || boxes.get(b.parent)?.component !== "Host";
  const node = (b: SceneBox): ElkNode => {
    const options: Record<string, string> = inFlow(b) ? { "elk.alignment": leading } : {};
    if (!b.container) {
      const size = m.boxes[b.id] as Size;
      return { id: b.id, width: size.w, height: size.h, layoutOptions: options };
    }
    const inset = m.containers[b.id] as Insets;
    return {
      id: b.id,
      layoutOptions: {
        ...options,
        "elk.padding": `[top=${inset.top},left=${inset.left},bottom=${inset.bottom},right=${inset.right}]`,
        "elk.nodeSize.constraints": "MINIMUM_SIZE",
        "elk.nodeSize.minimum": `(${inset.minWidth}, ${inset.minHeight})`,
      },
      children: scene.boxes.filter((c) => c.parent === b.id && !below.has(c.id)).map(node),
    };
  };
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": scene.layout.direction,
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.padding": "[top=0,left=0,bottom=0,right=0]",
      "elk.spacing.nodeNode": String(GAP.box),
      "elk.layered.spacing.nodeNodeBetweenLayers": String(GAP.column),
      "elk.spacing.edgeNode": "16",
      "elk.layered.spacing.edgeNodeBetweenLayers": "16",
      "elk.spacing.edgeEdge": "12",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    },
    children: scene.boxes.filter((b) => !b.parent && !below.has(b.id)).map(node),
    edges: scene.edges
      .filter((e) => !below.has(e.from) && !below.has(e.to) && boxes.has(e.from) && boxes.has(e.to))
      .map((e): ElkExtendedEdge => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  };
  const laid = await new ELK().layout(graph);

  // ELK gives each node relative to its parent, and each edge relative to the container it names.
  const placed: Placement["boxes"] = {};
  const origin = new Map<string, Point>([["root", { x: 0, y: 0 }]]);
  (function walk(n: ElkNode, at: Point): void {
    for (const c of n.children ?? []) {
      const x = at.x + (c.x ?? 0);
      const y = at.y + (c.y ?? 0);
      placed[c.id] = { x: Math.round(x), y: Math.round(y), w: Math.round(c.width ?? 0), h: Math.round(c.height ?? 0) };
      origin.set(c.id, { x, y });
      walk(c, { x, y });
    }
  })(laid, { x: 0, y: 0 });
  const edges: Placement["edges"] = {};
  for (const e of (laid.edges ?? []) as Array<ElkExtendedEdge & { container?: string }>) {
    const at = origin.get(e.container ?? "root") ?? { x: 0, y: 0 };
    const points: Point[] = [];
    for (const s of e.sections ?? []) {
      for (const p of [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]) {
        const q = { x: Math.round(at.x + p.x), y: Math.round(at.y + p.y) };
        const prev = points[points.length - 1];
        if (!prev || prev.x !== q.x || prev.y !== q.y) points.push(q);
      }
    }
    edges[e.id] = { points };
  }
  return {
    width: Math.round(laid.width ?? 0),
    height: Math.round(laid.height ?? 0),
    boxes: placed,
    edges,
    notes: ["placed by ELK as a first draft: the view has no placement. Run `npm run system -- place` to decide where each box goes"],
  };
}

// ---------- after either ----------

/** Below everything: each box starts at the leading edge of the column it hangs from, a straight line down to it. */
function placeBelow(scene: SystemScene, m: Measures, p: Placement, columns: Map<string, Column>): void {
  const entries = Object.entries(scene.layout.below);
  if (entries.length === 0) return;
  const y = p.height + GAP.below;
  for (const [id, from] of entries) {
    const size = m.boxes[id];
    const hangs = p.boxes[from];
    if (!size || !hangs) continue;
    const x = Math.max(0, columns.get(from)?.x1 ?? hangs.x);
    p.boxes[id] = { x, y, w: size.w, h: size.h };
    p.height = Math.max(p.height, y + size.h);
    p.width = Math.max(p.width, x + size.w);
    for (const e of scene.edges.filter((e) => (e.from === id || e.to === id) && p.boxes[e.from] && p.boxes[e.to])) {
      const other = p.boxes[e.from === id ? e.to : e.from] as Rect;
      const middle = other.x + other.w / 2;
      const shared = { from: Math.max(x, other.x), to: Math.min(x + size.w, right(other)) };
      const lineX = Math.round(middle >= shared.from && middle <= shared.to ? middle : (shared.from + shared.to) / 2);
      const down = [{ x: lineX, y: bottomOf(other) }, { x: lineX, y }];
      p.edges[e.id] = { points: e.from === id ? down.reverse() : down };
    }
  }
}

/**
 * A label goes at the middle of the longest stretch of its line it fits along, a stretch ending wherever the line
 * crosses a container's border: so it sits clear of a border, in the gap below a host rather than on its edge. A
 * line that shares part of its way with another carries it on the first stretch of its own it fits along, from
 * the box it leaves: a label on a shared part could be either line's.
 */
function placeLabels(scene: SystemScene, m: Measures, p: Placement): void {
  const containers = scene.boxes.filter((b) => b.container).map((b) => p.boxes[b.id]).filter((r): r is Rect => r !== undefined);
  for (const e of scene.edges) {
    const route = p.edges[e.id];
    const size = e.label ? m.labels[e.id] : undefined;
    if (!route || !size || route.points.length < 2) continue;
    const fits = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= (a.x === b.x ? size.h : size.w) + 2 * LABEL_SPACE;
    const all: Array<[Point, Point]> = [];
    for (let i = 1; i < route.points.length; i++) all.push(...stretches(route.points[i - 1] as Point, route.points[i] as Point, containers));
    const others = scene.edges.filter((o) => o.id !== e.id && p.edges[o.id]).map((o) => (p.edges[o.id] as { points: Point[] }).points);
    const own = all.flatMap(([a, b]) => ownParts(a, b, others));
    const sharesItsWay = own.reduce((sum, [a, b]) => sum + length(a, b), 0) < all.reduce((sum, [a, b]) => sum + length(a, b), 0);
    const first = sharesItsWay ? own.find(([a, b]) => fits(a, b)) : undefined;
    if (first) {
      route.label = { x: Math.round((first[0].x + first[1].x) / 2 - size.w / 2), y: Math.round((first[0].y + first[1].y) / 2 - size.h / 2) };
      continue;
    }
    // The longest stretch the label fits along, with room at both ends; the longest of all where none does.
    let best = { a: route.points[0] as Point, b: route.points[1] as Point, len: -1, fits: false };
    for (const [a, b] of all) {
      const len = length(a, b);
      const ok = fits(a, b);
      if ((ok && !best.fits) || (ok === best.fits && len > best.len)) best = { a, b, len, fits: ok };
    }
    const middle = { x: (best.a.x + best.b.x) / 2, y: (best.a.y + best.b.y) / 2 };
    // A label its stretch is too short for goes beside the line, not on it, so that it hides no arrowhead: right
    // of a line that runs down, above one that runs across.
    if (!best.fits && best.a.x === best.b.x) route.label = { x: Math.round(best.a.x + LABEL_SPACE / 2), y: Math.round(middle.y - size.h / 2) };
    else if (!best.fits) route.label = { x: Math.round(middle.x - size.w / 2), y: Math.round(best.a.y - size.h - LABEL_SPACE / 2) };
    else route.label = { x: Math.round(middle.x - size.w / 2), y: Math.round(middle.y - size.h / 2) };
  }
}

const length = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** What of a straight stretch no other line runs along, in the stretch's own direction. */
function ownParts(a: Point, b: Point, others: Point[][]): Array<[Point, Point]> {
  const vertical = a.x === b.x;
  const at = vertical ? a.x : a.y;
  const along = (q: Point): number => (vertical ? q.y : q.x);
  const point = (v: number): Point => (vertical ? { x: at, y: v } : { x: v, y: at });
  const lo = Math.min(along(a), along(b));
  const hi = Math.max(along(a), along(b));
  // The other lines' runs on the same line as this stretch, clipped to it.
  const taken: Array<[number, number]> = [];
  for (const line of others) {
    for (let i = 1; i < line.length; i++) {
      const u = line[i - 1] as Point;
      const v = line[i] as Point;
      const same = vertical ? u.x === v.x && u.x === at : u.y === v.y && u.y === at;
      if (!same) continue;
      const s = Math.max(lo, Math.min(along(u), along(v)));
      const t = Math.min(hi, Math.max(along(u), along(v)));
      if (t > s) taken.push([s, t]);
    }
  }
  taken.sort((x, y) => x[0] - y[0]);
  const free: Array<[number, number]> = [];
  let from = lo;
  for (const [s, t] of taken) {
    if (s > from) free.push([from, s]);
    from = Math.max(from, t);
  }
  if (hi > from) free.push([from, hi]);
  const parts = free.map(([s, t]): [Point, Point] => [point(s), point(t)]);
  return along(a) <= along(b) ? parts : parts.reverse().map(([s, t]): [Point, Point] => [t, s]);
}

/** A straight segment cut where it crosses a container's border, in the segment's own direction. */
function stretches(a: Point, b: Point, containers: Rect[]): Array<[Point, Point]> {
  const vertical = a.x === b.x;
  const lo = vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x);
  const hi = vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x);
  const cuts = new Set<number>([lo, hi]);
  for (const r of containers) {
    const across = vertical ? a.x > r.x && a.x < right(r) : a.y > r.y && a.y < bottomOf(r);
    if (!across) continue;
    for (const edge of vertical ? [r.y, bottomOf(r)] : [r.x, right(r)]) if (edge > lo && edge < hi) cuts.add(edge);
  }
  const at = [...cuts].sort((x, y) => x - y);
  const pieces = at.slice(1).map((v, i): [Point, Point] => {
    const u = at[i] as number;
    return vertical ? [{ x: a.x, y: u }, { x: a.x, y: v }] : [{ x: u, y: a.y }, { x: v, y: a.y }];
  });
  const backwards = vertical ? a.y > b.y : a.x > b.x;
  return backwards ? pieces.reverse().map(([u, v]): [Point, Point] => [v, u]) : pieces;
}

/** The boxes, containers aside, that a polyline runs under: through their inside, not along their edge. */
export function underBoxes(points: Point[], p: Placement, except: string[], scene?: SystemScene): string[] {
  const containers = new Set(scene?.boxes.filter((b) => b.container).map((b) => b.id) ?? []);
  const hit = new Set<string>();
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const seg = { x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x), y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) };
    for (const [id, r] of Object.entries(p.boxes)) {
      if (except.includes(id) || containers.has(id)) continue;
      if (seg.x2 > r.x && seg.x1 < right(r) && seg.y2 > r.y && seg.y1 < bottomOf(r)) hit.add(id);
    }
  }
  return [...hit];
}

function reportLinesUnderBoxes(scene: SystemScene, p: Placement): void {
  for (const e of scene.edges) {
    const route = p.edges[e.id];
    if (!route) continue;
    const under = underBoxes(route.points, p, [e.from, e.to], scene);
    if (under.length > 0) p.notes.push(`${e.from} -> ${e.to} runs under ${under.join(", ")}: place the boxes again`);
  }
}
