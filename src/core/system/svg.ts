import type { Placement, Point, Rect } from "./layout";
import type { PlanStrip } from "./plan";
import type { LegendRow, SceneBox, SceneEdge, SceneTag, SystemScene } from "./scene";
import { type ColorToken, TEXT, type TextMeasure, type TextStyle, color } from "./svgTheme";

// A scene and its placement as one standalone SVG: the same picture the Figma runtime
// builds from the library (tools/figma/systemRuntime.js), drawn by script with no Figma,
// for pages and images built from the same data. Every size and gap is the library
// component's own (read from it on 2026-12-11); the boxes are where the placement puts
// them, at the sizes Figma measured; text is measured with the same fonts.
//
// It draws, like the Report frame: the eyebrow, the plan strip, the title and the
// summary; the picture; the legend in its band; the source in the footer. Nothing is
// loaded from outside the file: the icons and logos are inline, and the fonts are
// embedded by whoever calls it (the placeholder FONTS is replaced by their @font-face
// rules). The same input gives the same text.

export interface SvgAsset {
  w: number;
  h: number;
  svg: string;
}

export interface SvgOptions {
  /** The library's icons and logos, by component name: "Icon/Service", "Logo/NGINX". */
  assets: Record<string, SvgAsset>;
  measure: TextMeasure;
}

export interface SvgResult {
  svg: string;
  width: number;
  height: number;
  /** Every character drawn, by font ("Inter 600"): what an embedded font must hold. */
  glyphs: Map<string, Set<string>>;
}

/** Where the embedded fonts' @font-face rules go. */
export const FONTS = "/*shchn:fonts*/";

const MARGIN = 48;
/** The spaces between the frame's blocks; a rule has `section` above it and under it. */
const GAP = { header: 8, section: 24 };
/** Between two items of the summary. */
const SUMMARY_ITEM_GAP = 8;
const TEXT_WIDTH = 960;
const BULLET_INDENT = 24;
/** The legend's samples, a line or a tag, in one column this wide, so that the meanings start on one edge. */
const LEGEND_SAMPLE = 96;

export const num = (v: number): string => String(Math.round(v * 100) / 100);
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** What a picture is drawn on: text set and measured as Figma sets it, rectangles with inside strokes, lines, the library's assets. */
export class Canvas {
  readonly parts: string[] = [];
  readonly glyphs = new Map<string, Set<string>>();
  constructor(private readonly o: SvgOptions) {}

  width(text: string, style: TextStyle): number {
    return this.o.measure.width(style.upper ? text.toUpperCase() : text, style);
  }

  /** Text whose line box starts at `top`; its baseline where Figma puts it, the font's extents centred in the line. */
  text(text: string, x: number, top: number, style: TextStyle, fill: string, anchor: "start" | "middle" | "end" = "start"): void {
    const shown = style.upper ? text.toUpperCase() : text;
    const { ascender, descender } = this.o.measure.extents(style);
    const baseline = top + (style.lineHeight - (ascender - descender)) / 2 + ascender;
    const key = `${style.family} ${style.weight}`;
    const set = this.glyphs.get(key) ?? new Set<string>();
    for (const ch of shown) set.add(ch);
    this.glyphs.set(key, set);
    const spacing = style.letterSpacing ? ` letter-spacing="${num(style.letterSpacing)}"` : "";
    const a = anchor === "start" ? "" : ` text-anchor="${anchor}"`;
    this.parts.push(
      `<text xml:space="preserve" x="${num(x)}" y="${num(baseline)}" font-family="${style.family}" font-weight="${style.weight}" font-size="${style.size}"${spacing}${a} fill="${fill}">${esc(shown)}</text>`,
    );
  }

  /** A rectangle whose stroke lies inside it, as Figma's inside strokes do. */
  rect(r: Rect, o: { fill?: string; stroke?: string; strokeWidth?: number; radius?: number; dash?: number[] }): void {
    const sw = o.stroke ? (o.strokeWidth ?? 1) : 0;
    const inset = sw / 2;
    const attrs = [
      `x="${num(r.x + inset)}" y="${num(r.y + inset)}" width="${num(r.w - sw)}" height="${num(r.h - sw)}"`,
      o.radius ? `rx="${num(Math.max(0, o.radius - inset))}"` : "",
      `fill="${o.fill ?? "none"}"`,
      o.stroke ? `stroke="${o.stroke}" stroke-width="${num(sw)}"` : "",
      o.dash?.length ? `stroke-dasharray="${o.dash.map(num).join(" ")}"` : "",
    ];
    this.parts.push(`<rect ${attrs.filter(Boolean).join(" ")}/>`);
  }

  line(points: Point[], o: { stroke: string; width: number; dash?: number[] }): void {
    const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${num(p.x)} ${num(p.y)}`).join("");
    this.parts.push(`<path d="${d}" fill="none" stroke="${o.stroke}" stroke-width="${num(o.width)}" stroke-linejoin="round"${o.dash?.length ? ` stroke-dasharray="${o.dash.map(num).join(" ")}"` : ""}/>`);
  }

  asset(name: string, x: number, y: number, size: number): void {
    const a = this.o.assets[name];
    if (!a) return;
    const scale = size / a.w;
    // As Figma exports them: nothing is filled unless it says so
    this.parts.push(`<g transform="translate(${num(x)} ${num(y)})${scale === 1 ? "" : ` scale(${num(scale)})`}" fill="none">${a.svg}</g>`);
  }
}

// ---------- the parts ----------

const TAG: Record<SceneTag["step"], { fill: ColorToken; stroke?: ColorToken; text: ColorToken }> = {
  Proved: { fill: "infra/chip/bg", text: "text/secondary" },
  "Not yet": { fill: "state/not-yet/bg", stroke: "state/not-yet/border", text: "text/primary" },
  Real: { fill: "state/real/bg", stroke: "state/real/border", text: "text/primary" },
};

function tagWidth(c: Canvas, label: string): number {
  return 12 + c.width(label, TEXT.tag);
}

/** A Tag: 18 high, 6 either side of its text. Returns its width. */
function tag(c: Canvas, t: SceneTag, x: number, y: number): number {
  const style = TAG[t.step];
  const w = tagWidth(c, t.label);
  c.rect({ x, y, w, h: 18 }, { fill: color(style.fill), ...(style.stroke ? { stroke: color(style.stroke), strokeWidth: 1 } : {}), radius: 4 });
  c.text(t.label, x + 6, y + 2, TEXT.tag, color(style.text));
  return w;
}

const STORE_ICON: Record<string, string> = { Database: "Icon/Database", Volume: "Icon/Volume", Archive: "Icon/Archive", Folder: "Icon/Folder", "Remote copy": "Icon/Remote" };
const EXTERNAL_ICON: Record<string, string> = { Live: "Icon/External", Emulated: "Icon/Emulated", Development: "Icon/External" };
const EXTERNAL_KIND: Record<string, string> = { Live: "External", Emulated: "Emulated", Development: "Development" };
const STATE_ICON: Record<string, string> = { "One-shot": "Icon/Once", Off: "Icon/Off" };
// An engine's icon is its logo (its `tech`: Docker, Kubernetes), Docker's when it names none, as the library's Zone does
const ZONE_ICON: Record<string, string> = { Network: "Icon/Network", Internet: "Icon/Internet", Owner: "Icon/Owner", Site: "Icon/Site", Engine: "Logo/Docker" };
const HOST_BADGE_ICON: Record<string, string> = { Rehearsal: "Icon/Rehearsal", Temporary: "Icon/Temporary", Production: "Icon/Production", Development: "Icon/Development" };

/** The icons a box's component shows, as the library draws it: its own, and its state's or its badge's. */
export function iconsOf(b: SceneBox): { icon: string; label?: string; labelIcon?: string } {
  const kind = b.variant.Kind ?? "";
  switch (b.component) {
    case "Host":
      return { icon: "Icon/Host", label: kind || "Development", labelIcon: HOST_BADGE_ICON[kind] ?? "Icon/Development" };
    case "Zone":
      return { icon: b.logo ?? ZONE_ICON[kind] ?? "Icon/Network", label: kind || "Network" };
    case "Service": {
      const state = b.variant.State ?? "";
      const stateIcon = STATE_ICON[state];
      return { icon: "Icon/Service", ...(stateIcon ? { label: state, labelIcon: stateIcon } : {}) };
    }
    case "Store":
      return { icon: STORE_ICON[kind] ?? "Icon/Database", label: kind };
    case "External system":
      return { icon: EXTERNAL_ICON[kind] ?? "Icon/External", label: EXTERNAL_KIND[kind] ?? kind };
  }
}

/** A Service, Store or External system: the header (icon, name, its kind or state), its Tags, its logo. */
function card(c: Canvas, b: SceneBox, r: Rect): void {
  const kind = b.variant.Kind ?? "";
  const state = b.variant.State ?? "";
  const off = b.component === "Service" && state === "Off";
  const external = b.component === "External system";
  const fill = off ? undefined : external && kind !== "Emulated" ? color("infra/external/bg") : color("infra/card/bg");
  const stroke = external ? color("infra/external/border") : color("infra/card/border");
  const dashed = off || (external && kind === "Emulated");
  c.rect(r, { ...(fill ? { fill } : {}), stroke, strokeWidth: 1.5, radius: 8, ...(dashed ? { dash: [4, 3] } : {}) });

  const icon = b.component === "Service" ? "Icon/Service" : b.component === "Store" ? (STORE_ICON[kind] ?? "Icon/Database") : (EXTERNAL_ICON[kind] ?? "Icon/External");
  c.asset(icon, r.x + 14, r.y + 10, 16);
  const name = b.text.Name ?? b.id;
  c.text(name, r.x + 36, r.y + 10, TEXT.boxName, color(off ? "text/secondary" : "text/primary"));
  let x = r.x + 36 + c.width(name, TEXT.boxName) + 6;
  if (b.component === "Service") {
    const stateIcon = STATE_ICON[state];
    if (stateIcon) {
      c.asset(stateIcon, x, r.y + 12, 12);
      c.text(state, x + 16, r.y + 12, TEXT.label, color("infra/fg"));
    }
  } else {
    c.text(external ? (EXTERNAL_KIND[kind] ?? kind) : kind, x, r.y + 12, TEXT.label, color("infra/fg"));
  }
  if (b.flags["Show badges"]) {
    x = r.x + 14;
    for (const t of b.tags) x += tag(c, t, x, r.y + 32) + 4;
  }
  if (b.logo && b.flags["Show logo"]) c.asset(b.logo, r.x + r.w - 28, r.y + 8, 16);
}

const BADGE: Record<string, { icon: string; fill?: ColorToken; text: ColorToken; dashed: boolean }> = {
  Rehearsal: { icon: "Icon/Rehearsal", text: "env/outline", dashed: true },
  Temporary: { icon: "Icon/Temporary", text: "env/outline", dashed: true },
  Production: { icon: "Icon/Production", fill: "env/production/bg", text: "env/production/fg", dashed: false },
  Development: { icon: "Icon/Development", fill: "env/development/bg", text: "env/development/fg", dashed: false },
};

// A container is drawn in two passes: its frame under the lines, and its name over them, on a plate
// the colour of what is behind the name, so that a line crossing the name passes under it rather than
// through it, wherever the layout routes the line (PLATE_* is the plate's margin around the name).
const PLATE_X = 6;
const PLATE_Y = 4;

function host(c: Canvas, r: Rect): void {
  c.rect(r, { fill: color("infra/host/bg"), stroke: color("infra/host/border"), strokeWidth: 1.5, radius: 12 });
}

function hostName(c: Canvas, b: SceneBox, r: Rect): void {
  const name = b.text.Name ?? b.id;
  const kind = b.variant.Kind ?? "Development";
  const badge = BADGE[kind] ?? (BADGE.Development as (typeof BADGE)[string]);
  const bx = r.x + 42 + c.width(name, TEXT.hostName) + 8;
  const bw = 8 + 12 + 4 + c.width(kind, TEXT.label) + 8;
  const detail = b.flags["Show detail"] && b.text.Detail ? b.text.Detail : "";
  const right = Math.max(bx + bw, detail ? r.x + 18 + c.width(detail, TEXT.detail) : 0);
  const bottom = detail ? r.y + 34 + TEXT.detail.lineHeight : r.y + 32;
  c.rect({ x: r.x + 18 - PLATE_X, y: r.y + 14 - PLATE_Y, w: right + PLATE_X - (r.x + 18 - PLATE_X), h: bottom + PLATE_Y - (r.y + 14 - PLATE_Y) }, { fill: color("infra/host/bg"), radius: 6 });
  c.asset("Icon/Host", r.x + 18, r.y + 15, 16);
  c.text(name, r.x + 42, r.y + 15, TEXT.hostName, color("text/primary"));
  c.rect({ x: bx, y: r.y + 14, w: bw, h: 18 }, { ...(badge.fill ? { fill: color(badge.fill) } : {}), ...(badge.dashed ? { stroke: color("env/outline"), strokeWidth: 1, dash: [3, 2] } : {}), radius: 9 });
  c.asset(badge.icon, bx + 8, r.y + 17, 12);
  c.text(kind, bx + 24, r.y + 17, TEXT.label, color(badge.text));
  if (detail) c.text(detail, r.x + 18, r.y + 34, TEXT.detail, color("text/secondary"));
  if (b.logo && b.flags["Show logo"]) c.asset(b.logo, r.x + r.w - 32, r.y + 12, 16);
}

function zone(c: Canvas, b: SceneBox, r: Rect): void {
  const kind = b.variant.Kind ?? "Network";
  c.rect(r, { stroke: color("infra/zone/border"), strokeWidth: 1.5, radius: 12, ...(kind === "Engine" ? {} : { dash: [6, 4] }) });
}

/** A zone has no fill: its plate takes the colour of what is around it. */
function zoneName(c: Canvas, b: SceneBox, r: Rect, plate: string): void {
  const kind = b.variant.Kind ?? "Network";
  const name = b.text.Name ?? b.id;
  const nx = r.x + 40 + c.width(kind, TEXT.label) + 6;
  c.rect({ x: r.x + 18 - PLATE_X, y: r.y + 10 - PLATE_Y, w: nx + c.width(name, TEXT.zoneName) + PLATE_X - (r.x + 18 - PLATE_X), h: 16 + 2 * PLATE_Y }, { fill: plate, radius: 6 });
  c.asset(b.logo ?? ZONE_ICON[kind] ?? "Icon/Network", r.x + 18, r.y + 10, 16);
  c.text(kind, r.x + 40, r.y + 12, TEXT.label, color("infra/zone/fg"));
  c.text(name, nx, r.y + 11, TEXT.zoneName, color("text/secondary"));
}

/** The colour behind a point: the smallest filled container around it, or the page's. */
function behind(containers: Array<{ b: SceneBox; r: Rect }>, self: SceneBox, x: number, y: number): string {
  const around = containers
    .filter(({ b, r }) => b !== self && b.component !== "Zone" && x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h)
    .sort((p, q) => p.r.w * p.r.h - q.r.w * q.r.h)[0];
  if (!around) return color("surface/canvas");
  return around.b.component === "Host" ? color("infra/host/bg") : color("infra/card/bg");
}

/** A line along its route, an equilateral arrowhead at its end when it has one, as Figma's cap draws it at 1.5 px. */
function edge(c: Canvas, e: { kind: SceneEdge["kind"]; planned: boolean; arrow: boolean }, points: Point[]): void {
  const stroke = e.kind === "Call" ? color("edge/strong") : color("edge/default");
  const dash = e.kind === "Stands in for" ? [2, 3] : e.planned ? [4, 4] : undefined;
  const pts = points.map((p) => ({ ...p }));
  if (e.arrow && pts.length >= 2) {
    const tip = pts[pts.length - 1] as Point;
    const from = pts[pts.length - 2] as Point;
    const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
    const ux = (tip.x - from.x) / len;
    const uy = (tip.y - from.y) / len;
    pts[pts.length - 1] = { x: tip.x - ux * 6.75, y: tip.y - uy * 6.75 };
    c.line(pts, { stroke, width: 1.5, ...(dash ? { dash } : {}) });
    const base = { x: tip.x - ux * 7.5, y: tip.y - uy * 7.5 };
    const half = 4.33;
    const corner = (s: number): string => `${num(base.x - uy * half * s)} ${num(base.y + ux * half * s)}`;
    c.parts.push(`<path d="M${num(tip.x)} ${num(tip.y)}L${corner(1)}L${corner(-1)}Z" fill="${stroke}"/>`);
    return;
  }
  c.line(pts, { stroke, width: 1.5, ...(dash ? { dash } : {}) });
}

// ---------- the frame ----------

/** Words broken into lines no wider than `width`, as Figma breaks a fixed-width text. */
export function wrap(c: Canvas, text: string, style: TextStyle, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && c.width(next, style) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

const BAR: Record<string, { fill: ColorToken; stroke?: ColorToken }> = {
  Done: { fill: "plan/done" },
  "In review": { fill: "plan/in-review" },
  "In progress": { fill: "plan/in-progress/bg", stroke: "plan/in-progress/border" },
  "Not started": { fill: "plan/not-started/bg", stroke: "plan/not-started/border" },
};

/** The Plan strip at `y`: 86 high, its bars, their ids and the key. No title, no count and no marker over the current
 * bar: the eyebrow names the plan, the bars show where its phases stand, and the current bar is outlined. */
function strip(c: Canvas, p: PlanStrip, bars: number[], x: number, y: number): number {
  const steps = y + 8;
  let bx = x;
  p.steps.forEach((s, i) => {
    if (i > 0) bx += p.steps[i - 1]?.group === s.group ? 2 : 12;
    const w = bars[i] ?? 0;
    const style = BAR[s.status] ?? (BAR["Not started"] as (typeof BAR)[string]);
    const r = { x: bx, y: steps, w, h: 14 };
    if (s.current) c.rect(r, { fill: color(style.fill), stroke: color("plan/current/border"), strokeWidth: 2, radius: 4 });
    else c.rect(r, { fill: color(style.fill), ...(style.stroke ? { stroke: color(style.stroke), strokeWidth: 1 } : {}), radius: 4 });
    c.text(s.label, bx + w / 2, steps + 20, TEXT.tag, color(s.current ? "text/primary" : "text/secondary"), "middle");
    bx += w;
  });
  let kx = x;
  const ky = y + 56;
  for (const status of p.key) {
    const style = BAR[status] ?? (BAR["Not started"] as (typeof BAR)[string]);
    c.rect({ x: kx, y: ky + 3, w: 16, h: 8 }, { fill: color(style.fill), ...(style.stroke ? { stroke: color(style.stroke), strokeWidth: 1 } : {}), radius: 4 });
    c.text(status, kx + 22, ky, TEXT.small, color("text/secondary"));
    kx += 22 + c.width(status, TEXT.small) + 12;
  }
  if (p.note) c.text(p.note, kx - 12 + 16, ky, TEXT.small, color("text/secondary"));
  return 86;
}

function legendSize(c: Canvas, rows: LegendRow[], heading: string): { w: number; h: number } {
  const widths = rows.map((r) => LEGEND_SAMPLE + 8 + c.width(r.meaning, TEXT.small));
  const heights = rows.map((r) => (r.tag ? 18 : 16));
  return {
    w: 34 + Math.max(c.width(heading, TEXT.label), ...widths),
    h: 13 + 12 + 8 + heights.reduce((s, h) => s + h, 0) + 8 * (rows.length - 1) + 13,
  };
}

/** The legend's card, as wide as the rule above it (`width`), or its rows if they are wider. */
function legend(c: Canvas, scene: SystemScene, x: number, y: number, width: number): number {
  const { rows, heading } = scene.legend;
  const size = legendSize(c, rows, heading);
  c.rect({ x, y, w: Math.max(width, size.w), h: size.h }, { fill: color("infra/card/bg"), stroke: color("border/default"), strokeWidth: 1, radius: 8 });
  c.text(heading, x + 17, y + 13, TEXT.label, color("infra/fg"));
  let ry = y + 13 + 12 + 8;
  for (const row of rows) {
    const h = row.tag ? 18 : 16;
    if (row.tag) tag(c, row.tag, x + 17, ry);
    else if (row.edge) edge(c, { kind: row.edge, planned: row.planned ?? false, arrow: row.edge === "Call" }, [{ x: x + 17, y: ry + 8 }, { x: x + 17 + LEGEND_SAMPLE, y: ry + 8 }]);
    c.text(row.meaning, x + 17 + LEGEND_SAMPLE + 8, ry + (h - 14) / 2, TEXT.small, color("text/secondary"));
    ry += h + 8;
  }
  return size.h;
}

export function sceneSvg(scene: SystemScene, placement: Placement, o: SvgOptions): SvgResult {
  const c = new Canvas(o);
  const width = placement.frame?.width ?? Math.max(1440, placement.width + 2 * MARGIN);
  const inner = width - 2 * MARGIN;
  const x = MARGIN;
  let y = MARGIN;

  // The heading: eyebrow, plan, title, summary
  c.text(scene.frame.text.Eyebrow ?? "", x, y, TEXT.label, color("infra/fg"));
  y += 12 + GAP.header;
  if (scene.plan && placement.frame?.plan) y += strip(c, scene.plan, placement.frame.plan.bars, x, y) + GAP.header;
  for (const line of wrap(c, scene.frame.text.Title ?? "", TEXT.title, TEXT_WIDTH)) {
    c.text(line, x, y, TEXT.title, color("text/primary"));
    y += TEXT.title.lineHeight;
  }
  const summary = scene.frame.flags["Show summary"] ? (scene.frame.text.Summary ?? "") : "";
  if (summary) {
    y += GAP.header;
    for (const [i, item] of summary.split("\n").entries()) {
      if (i > 0) y += SUMMARY_ITEM_GAP;
      c.text("•", x + 8, y, TEXT.summary, color("text/primary"));
      for (const line of wrap(c, item, TEXT.summary, TEXT_WIDTH - BULLET_INDENT)) {
        c.text(line, x + BULLET_INDENT, y, TEXT.summary, color("text/primary"));
        y += TEXT.summary.lineHeight;
      }
    }
  }
  y += GAP.section;

  // The picture: containers, then lines, then the containers' names and the boxes on top, then the lines' labels
  const top = y;
  const at = (r: Rect): Rect => ({ x: r.x + x, y: r.y + top, w: r.w, h: r.h });
  const placed = (id: string): Rect | undefined => (placement.boxes[id] ? at(placement.boxes[id] as Rect) : undefined);
  const containers = scene.boxes.filter((b) => b.container).flatMap((b) => {
    const r = placed(b.id);
    return r ? [{ b, r }] : [];
  });
  for (const { b, r } of containers) {
    if (b.component === "Host") host(c, r);
    else if (b.component === "Zone") zone(c, b, r);
    else card(c, b, r);
  }
  for (const e of scene.edges) {
    const route = placement.edges[e.id];
    if (route && route.points.length >= 2) edge(c, e, route.points.map((p) => ({ x: p.x + x, y: p.y + top })));
  }
  for (const { b, r } of containers) {
    if (b.component === "Host") hostName(c, b, r);
    else if (b.component === "Zone") zoneName(c, b, r, behind(containers, b, r.x + 18, r.y + 10));
  }
  for (const b of scene.boxes.filter((b) => !b.container)) {
    const r = placed(b.id);
    if (r) card(c, b, r);
  }
  for (const e of scene.edges) {
    const label = placement.edges[e.id]?.label;
    if (e.label && label) tag(c, { label: e.label, step: "Proved" }, label.x + x, label.y + top);
  }
  y = top + placement.height;

  // The legend, in its band under a rule
  if (scene.legend.rows.length > 0) {
    y += GAP.section;
    c.parts.push(`<rect x="${x}" y="${num(y)}" width="${num(inner)}" height="1" fill="${color("border/default")}"/>`);
    y += 1 + 24 + legend(c, scene, x, y + 25, inner);
  }

  // The footer: the source, under a rule
  y += GAP.section;
  c.parts.push(`<rect x="${x}" y="${num(y)}" width="${num(inner)}" height="1" fill="${color("border/default")}"/>`);
  if (scene.frame.text.Source) c.text(scene.frame.text.Source, x, y + 1 + GAP.section, TEXT.small, color("text/secondary"));
  const height = Math.ceil(y + 1 + GAP.section + TEXT.small.lineHeight + MARGIN);

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${height}" viewBox="0 0 ${num(width)} ${height}">`,
    `<title>${esc(scene.frame.text.Title ?? scene.name)}</title>`,
    `<style>${FONTS}</style>`,
    `<rect width="${num(width)}" height="${height}" fill="${color("surface/canvas")}"/>`,
    ...c.parts,
    "</svg>",
  ].join("\n");
  return { svg: `${svg}\n`, width, height, glyphs: c.glyphs };
}
