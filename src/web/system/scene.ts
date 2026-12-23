import { barWidths, stripMinWidth } from "../../core/system/plan";
import { COLOR, type ColorToken, TEXT, type TextStyle, tintIcon } from "../../core/system/svgTheme";
import type { SceneJson } from "../../core/system/web";

// A system picture drawn in the browser from its scene (`shchn.scene/1`, docs/system-pictures.md),
// with the library's own geometry, colours and text styles, as src/core/system/svg.ts draws it
// for a file. What a page adds to the picture: zoom and drag, a part's facts and where each was
// read, and the plan strip's bars as links to their phases' reports. The progress site loads it
// as one script (docs/system-site.md); `drawScene` is all it calls.

type Box = SceneJson["boxes"][number];
type Edge = SceneJson["edges"][number];
type Point = { x: number; y: number };

export interface DrawOptions {
  /** Where a bar of the plan strip leads: the page's address of that phase, or nowhere (undefined) for a phase with nothing to open. */
  href?: (plan: string, phase: string) => string | undefined;
}

const SVG = "http://www.w3.org/2000/svg";
const color = (t: ColorToken): string => COLOR[t];
/** The fonts' ascender and descender, as parts of the size: where a line's baseline sits, as Figma sets it. */
const EXTENTS: Record<string, [number, number]> = { Inter: [0.96875, -0.2421875], "JetBrains Mono": [1.02, -0.3] };

const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
const font = (s: TextStyle): string => `${s.weight} ${s.size}px "${s.family}"`;
function width(text: string, s: TextStyle): number {
  const shown = s.upper ? text.toUpperCase() : text;
  ctx.font = font(s);
  return ctx.measureText(shown).width + s.letterSpacing * Math.max(0, shown.length - 1);
}

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent?.appendChild(node);
  return node;
}

function text(g: Element, value: string, x: number, top: number, s: TextStyle, fill: string, anchor = "start"): void {
  const [asc, desc] = EXTENTS[s.family] ?? [1, -0.25];
  const baseline = top + (s.lineHeight - (asc - desc) * s.size) / 2 + asc * s.size;
  const t = el("text", { x, y: baseline, "font-family": s.family, "font-weight": s.weight, "font-size": s.size, fill, "text-anchor": anchor }, g);
  if (s.letterSpacing) t.setAttribute("letter-spacing", String(s.letterSpacing));
  t.setAttribute("xml:space", "preserve");
  t.textContent = s.upper ? value.toUpperCase() : value;
}

function rect(g: Element, r: { x: number; y: number; w: number; h: number }, o: { fill?: string; stroke?: string; sw?: number; radius?: number; dash?: number[] }): SVGRectElement {
  const sw = o.stroke ? (o.sw ?? 1) : 0;
  const i = sw / 2;
  const node = el("rect", { x: r.x + i, y: r.y + i, width: Math.max(0, r.w - sw), height: Math.max(0, r.h - sw), fill: o.fill ?? "none" }, g);
  if (o.radius) node.setAttribute("rx", String(Math.max(0, o.radius - i)));
  if (o.stroke) {
    node.setAttribute("stroke", o.stroke);
    node.setAttribute("stroke-width", String(sw));
  }
  if (o.dash) node.setAttribute("stroke-dasharray", o.dash.join(" "));
  return node;
}

/** An icon or logo of the library, from the scene's assets: its markup parsed as SVG, with nothing in it that runs; `tint` recolours an icon, as a badge's is in its text colour. */
function asset(g: Element, scene: SceneJson, name: string | undefined, x: number, y: number, size: number, tint?: string): void {
  const a = name ? scene.assets[name] : undefined;
  if (!a) return;
  const markup = tint ? tintIcon(a.svg, tint) : a.svg;
  const doc = new DOMParser().parseFromString(`<svg xmlns="${SVG}">${markup}</svg>`, "image/svg+xml");
  const holder = el("g", { transform: `translate(${x} ${y}) scale(${size / a.w})`, fill: "none" }, g);
  for (const bad of doc.querySelectorAll("script, foreignObject")) bad.remove();
  for (const node of doc.querySelectorAll("*")) for (const attr of [...node.attributes]) if (/^on/i.test(attr.name)) node.removeAttribute(attr.name);
  for (const child of [...doc.documentElement.childNodes]) holder.appendChild(document.importNode(child, true));
}

const TAG: Record<string, { fill: ColorToken; stroke?: ColorToken; text: ColorToken }> = {
  Proved: { fill: "infra/chip/bg", text: "text/secondary" },
  "Not yet": { fill: "state/not-yet/bg", stroke: "state/not-yet/border", text: "text/primary" },
  Real: { fill: "state/real/bg", stroke: "state/real/border", text: "text/primary" },
};

function tag(g: Element, t: { label: string; step: string }, x: number, y: number): number {
  const s = TAG[t.step] ?? (TAG.Proved as (typeof TAG)[string]);
  const w = 12 + width(t.label, TEXT.tag);
  rect(g, { x, y, w, h: 18 }, { fill: color(s.fill), ...(s.stroke ? { stroke: color(s.stroke) } : {}), radius: 4 });
  text(g, t.label, x + 6, y + 2, TEXT.tag, color(s.text));
  return w;
}

const BADGE: Record<string, { fill?: ColorToken; text: ColorToken; dashed: boolean }> = {
  Rehearsal: { text: "env/outline", dashed: true },
  Temporary: { text: "env/outline", dashed: true },
  Production: { fill: "env/production/bg", text: "env/production/fg", dashed: false },
  Development: { fill: "env/development/bg", text: "env/development/fg", dashed: false },
  Preview: { fill: "env/preview/bg", text: "env/preview/fg", dashed: false },
  Staging: { fill: "env/staging/bg", text: "env/staging/fg", dashed: false },
};

const badgeWidth = (kind: string): number => 8 + 12 + 4 + width(kind, TEXT.label) + 8;

/** An Environment badge, 18 high: its icon and its kind. Returns its width. */
function badge(g: Element, scene: SceneJson, kind: string, icon: string | undefined, x: number, y: number): number {
  const b = BADGE[kind] ?? (BADGE.Development as (typeof BADGE)[string]);
  const w = badgeWidth(kind);
  rect(g, { x, y, w, h: 18 }, { ...(b.fill ? { fill: color(b.fill) } : {}), ...(b.dashed ? { stroke: color("env/outline"), dash: [3, 2] } : {}), radius: 9 });
  asset(g, scene, icon, x + 8, y + 3, 12, color(b.text));
  text(g, kind, x + 24, y + 3, TEXT.label, color(b.text));
  return w;
}

function host(g: Element, scene: SceneJson, b: Box): void {
  rect(g, b, { fill: color("infra/host/bg"), stroke: color("infra/host/border"), sw: 1.5, radius: 12 });
  asset(g, scene, b.icon, b.x + 18, b.y + 15, 16);
  text(g, b.name, b.x + 42, b.y + 15, TEXT.hostName, color("text/primary"));
  const kind = b.label ?? "Development";
  badge(g, scene, kind, b.labelIcon, b.x + 42 + width(b.name, TEXT.hostName) + 8, b.y + 14);
  if (b.detail) text(g, b.detail, b.x + 18, b.y + 34, TEXT.detail, color("text/secondary"));
  asset(g, scene, b.logo, b.x + b.w - 32, b.y + 12, 16);
}

function zone(g: Element, scene: SceneJson, b: Box): void {
  const kind = b.label ?? "Network";
  rect(g, b, { stroke: color("infra/zone/border"), sw: 1.5, radius: 12, ...(b.variant.Kind === "Engine" ? {} : { dash: [6, 4] }) });
  asset(g, scene, b.icon, b.x + 18, b.y + 10, 16);
  text(g, kind, b.x + 40, b.y + 12, TEXT.label, color("infra/zone/fg"));
  text(g, b.name, b.x + 40 + width(kind, TEXT.label) + 6, b.y + 11, TEXT.zoneName, color("text/secondary"));
}

function card(g: Element, scene: SceneJson, b: Box): void {
  const kind = b.variant.Kind ?? "";
  const off = b.component === "Service" && b.variant.State === "Off";
  const external = b.component === "External system";
  const fill = off ? undefined : external && kind !== "Emulated" ? color("infra/external/bg") : color("infra/card/bg");
  const dashed = off || (external && kind === "Emulated");
  rect(g, b, { ...(fill ? { fill } : {}), stroke: color(external ? "infra/external/border" : "infra/card/border"), sw: 1.5, radius: 8, ...(dashed ? { dash: [4, 3] } : {}) });
  asset(g, scene, b.icon, b.x + 14, b.y + 10, 16);
  text(g, b.name, b.x + 36, b.y + 10, TEXT.boxName, color(off ? "text/secondary" : "text/primary"));
  let x = b.x + 36 + width(b.name, TEXT.boxName) + 6;
  if (b.label) {
    if (b.labelIcon) {
      asset(g, scene, b.labelIcon, x, b.y + 12, 12);
      x += 16;
    }
    text(g, b.label, x, b.y + 12, TEXT.label, color("infra/fg"));
  }
  let tx = b.x + 14;
  if (b.env) tx += badge(g, scene, b.env, b.envIcon, tx, b.y + 32) + 4;
  for (const t of b.tags) tx += tag(g, t, tx, b.y + 32) + 4;
  asset(g, scene, b.logo, b.x + b.w - 28, b.y + 8, 16);
}

function line(g: Element, e: { kind: string; planned: boolean; arrow: boolean }, points: Point[]): void {
  const stroke = color(e.kind === "Call" ? "edge/strong" : "edge/default");
  const dash = e.kind === "Stands in for" ? [2, 3] : e.planned ? [4, 4] : undefined;
  const pts = points.map((p) => ({ ...p }));
  const tip = pts.at(-1) as Point;
  const from = pts.at(-2) as Point;
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / len;
  const uy = (tip.y - from.y) / len;
  if (e.arrow) pts[pts.length - 1] = { x: tip.x - ux * 6.75, y: tip.y - uy * 6.75 };
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");
  const path = el("path", { d, fill: "none", stroke, "stroke-width": 1.5, "stroke-linejoin": "round", class: "shchn-line" }, g);
  if (dash) path.setAttribute("stroke-dasharray", dash.join(" "));
  if (!e.arrow) return;
  const bx = tip.x - ux * 7.5;
  const by = tip.y - uy * 7.5;
  el("path", { d: `M${tip.x} ${tip.y}L${bx - uy * 4.33} ${by + ux * 4.33}L${bx + uy * 4.33} ${by - ux * 4.33}Z`, fill: stroke, class: "shchn-head" }, g);
}

/** The picture itself, in its own coordinates: containers, lines, boxes, the lines' labels; each part a target for a click. */
function picture(scene: SceneJson, select: (id: string) => void): SVGSVGElement {
  const { width: w, height: h } = scene.size;
  const svg = el("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: "shchn-picture" });
  const part = (id: string, container = false): SVGGElement => {
    const g = el("g", { class: container ? "shchn-part shchn-container" : "shchn-part", "data-part": id, tabindex: 0 }, svg);
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      select(id);
    });
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") select(id);
    });
    return g;
  };
  // On the box's own border, never outside it: a box at the picture's edge (a host) would have it cut off there.
  const outline = (g: Element, b: { x: number; y: number; w: number; h: number }, r: number): void => {
    rect(g, b, { stroke: "#3b82f6", sw: 2, radius: r }).setAttribute("class", "shchn-outline");
  };
  for (const b of scene.boxes.filter((x) => x.container)) {
    const g = part(b.id, true);
    if (b.component === "Host") host(g, scene, b);
    else if (b.component === "Zone") zone(g, scene, b);
    else card(g, scene, b);
    outline(g, b, 12);
  }
  for (const e of scene.edges as Edge[]) {
    if (e.points.length < 2) continue;
    const g = part(e.id);
    line(g, e, e.points);
    el("path", { d: e.points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(""), fill: "none", stroke: "transparent", "stroke-width": 12, class: "shchn-hit" }, g);
  }
  for (const b of scene.boxes.filter((x) => !x.container)) {
    const g = part(b.id);
    // A host that holds nothing here is drawn by its header alone
    if (b.component === "Host") host(g, scene, b);
    else card(g, scene, b);
    outline(g, b, b.component === "Host" ? 12 : 8);
  }
  for (const e of scene.edges) if (e.label && e.labelAt) tag(svg, { label: e.label, step: "Proved" }, e.labelAt.x, e.labelAt.y);
  return svg;
}

const SANS = "Inter,system-ui,sans-serif";
const MONO = '"JetBrains Mono",ui-monospace,monospace';
// What the page around the picture looks like, on the progress site's system (its template, tools/site/index.html):
// Inter's steps title 20/28, lead 16/24 (the summary, and all the facts panel's prose, which fills the panel as wide
// as it is), body 14/20, caption 12/16, small 11/14, label 10/12 upper;
// JetBrains Mono 11/14 for ids. The strip, the title, the summary and the legend are spaced as src/core/system/svg.ts
// draws them, so the page and the picture's PNG agree.
const CSS = `
.shchn-scene{font-family:${SANS};color:${color("text/primary")}}
.shchn-eyebrow{font:600 10px/12px ${SANS};letter-spacing:.6px;text-transform:uppercase;color:${color("infra/fg")};margin:0 0 8px}
.shchn-strip{margin:0 0 24px}
.shchn-bars-frame{margin-top:8px}
.shchn-strip.wide .shchn-bars-frame{overflow-x:auto;overflow-y:hidden}
.shchn-bars{position:relative;height:36px;margin:0 auto}
.shchn-bar{position:absolute;top:0;height:14px;border-radius:4px;box-sizing:border-box;display:block}
a.shchn-bar:hover{filter:brightness(.92)}
.shchn-bar:focus-visible{outline:2px solid #3b82f6;outline-offset:2px}
.shchn-bar span{position:absolute;top:20px;left:0;right:0;text-align:center;font:400 11px/14px ${MONO};color:${color("text/secondary")}}
.shchn-bar.current span{color:${color("text/primary")}}
.shchn-key{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:12px;font:500 11px/14px ${SANS};color:${color("text/secondary")}}
.shchn-key i{display:inline-block;width:16px;height:8px;border-radius:4px;margin-right:6px;vertical-align:1px;box-sizing:border-box}
.shchn-title{font:600 20px/28px ${SANS};margin:0}
.shchn-summary{font:400 16px/24px ${SANS};margin:8px 0 0;padding-left:24px;list-style:none}
.shchn-summary li{position:relative}
.shchn-summary li+li{margin-top:8px}
.shchn-summary li::before{content:"•";position:absolute;left:-16px}
.shchn-stage{margin-top:24px}
.shchn-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.shchn-hint{margin-right:auto;font:400 12px/16px ${SANS};color:${color("text/secondary")};padding-right:12px}
.shchn-view{position:relative;overflow:hidden;margin-top:8px;cursor:grab;touch-action:none}
.shchn-stage.full{position:fixed;inset:0;z-index:2147483000;margin:0;padding:16px;background:${color("surface/canvas")};display:flex;flex-direction:column;box-sizing:border-box}
.shchn-stage.full .shchn-view{flex:1 1 auto;min-height:0}
.shchn-stage.full .shchn-facts{flex:none;max-height:30vh;overflow:auto;align-self:flex-start;width:100%;max-width:960px}
.shchn-view.dragging{cursor:grabbing}
.shchn-picture{position:absolute;left:0;top:0;transform-origin:0 0;overflow:visible}
.shchn-part{cursor:pointer;outline:none}
.shchn-outline{opacity:0}
.shchn-part:not(.shchn-container):hover>.shchn-outline,.shchn-part:focus-visible>.shchn-outline,.shchn-part.selected>.shchn-outline{opacity:1}
.shchn-part:hover>.shchn-line,.shchn-part:focus-visible>.shchn-line,.shchn-part.selected>.shchn-line{stroke:#3b82f6;stroke-width:2.5}
.shchn-part:hover>.shchn-head,.shchn-part:focus-visible>.shchn-head,.shchn-part.selected>.shchn-head{fill:#3b82f6}
.shchn-tools button,.shchn-facts h3 button{font:500 14px/20px ${SANS};min-width:32px;height:32px;padding:0 10px;border:1px solid ${color("border/default")};border-radius:8px;background:#fff;color:${color("text/primary")};cursor:pointer}
.shchn-tools button:hover,.shchn-facts h3 button:hover{background:${color("infra/chip/bg")}}
.shchn-tools button[aria-pressed=true]{background:${color("text/primary")};border-color:${color("text/primary")};color:#fff}
.shchn-facts{margin-top:16px;border:1px solid ${color("border/default")};border-radius:8px;padding:12px 16px;background:#fff}
.shchn-facts h3{font:600 16px/24px ${SANS};margin:0 0 8px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.shchn-brief{font:400 16px/24px ${SANS};margin:0 0 12px;color:${color("text/secondary")}}
.shchn-plain{background:#eff6ff;border-radius:8px;padding:12px 16px;margin:0 0 8px}
.shchn-plain span{display:block;font:600 10px/12px ${SANS};letter-spacing:.6px;text-transform:uppercase;color:#1d4ed8;margin-bottom:4px}
.shchn-explain{font:400 16px/24px ${SANS};margin:0;color:${color("text/primary")}}
.shchn-details p{font:400 16px/24px ${SANS};margin:0 0 12px}
.shchn-facts h4{font:600 10px/12px ${SANS};letter-spacing:.6px;text-transform:uppercase;color:${color("infra/fg")};margin:16px 0 8px}
.shchn-none{font:400 14px/20px ${SANS};color:${color("text/secondary")};margin:0}
.shchn-facts table{border-collapse:collapse;width:100%;font:400 12px/16px ${SANS}}
.shchn-facts td{padding:4px 12px 4px 0;vertical-align:top;border-top:1px solid ${color("border/default")}}
.shchn-facts td:first-child,.shchn-facts td:nth-child(2){font-family:${MONO};white-space:nowrap}
.shchn-facts td:nth-child(n+3){color:${color("text/secondary")}}
.shchn-legend{margin-top:24px;padding-top:24px;border-top:1px solid ${color("border/default")}}
.shchn-legend-box{border:1px solid ${color("border/default")};border-radius:8px;padding:12px 16px;background:#fff}
.shchn-legend-box h4{font:600 10px/12px ${SANS};letter-spacing:.6px;text-transform:uppercase;color:${color("infra/fg")};margin:0 0 8px}
.shchn-legend-row{display:grid;grid-template-columns:96px auto;column-gap:8px;align-items:center;font:500 11px/14px ${SANS};color:${color("text/secondary")};margin-top:8px}
.shchn-source{margin-top:24px;padding-top:24px;border-top:1px solid ${color("border/default")};font:500 11px/14px ${SANS};color:${color("text/secondary")}}
`;

function html(tag: string, cls: string, parent: Element, textContent?: string): HTMLElement {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (textContent !== undefined) node.textContent = textContent;
  parent.appendChild(node);
  return node;
}

const BAR: Record<string, { fill: ColorToken; stroke?: ColorToken }> = {
  done: { fill: "plan/done" },
  "in review": { fill: "plan/in-review" },
  "in progress": { fill: "plan/in-progress/bg", stroke: "plan/in-progress/border" },
  "not started": { fill: "plan/not-started/bg", stroke: "plan/not-started/border" },
};
const barStyle = (status: string): string => {
  const s = BAR[status] ?? (BAR["not started"] as (typeof BAR)[string]);
  return `background:${color(s.fill)};${s.stroke ? `border:1px solid ${color(s.stroke)};` : ""}`;
};

function strip(root: Element, plan: NonNullable<SceneJson["plan"]>, o: DrawOptions): () => void {
  const box = html("div", "shchn-strip", root);
  // The strip's title and count are not drawn (the eyebrow above names the plan, the bars show where its phases stand):
  // they only name the strip for a screen reader
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", `${plan.title}: ${plan.count}`);
  // The bars are laid out across the column; a strip whose bars do not fit in it takes the diagram's rule: its frame
  // spans the window, less the page's margin (the page's rule for .shchn-strip.wide), the bars at their least width,
  // centred where the frame holds them, else starting at its left and moved sideways
  const frame = html("div", "shchn-bars-frame", box);
  const bars = html("div", "shchn-bars", frame);
  const key = html("div", "shchn-key", box);
  for (const status of plan.key) {
    const item = html("span", "", key);
    html("i", "", item).setAttribute("style", barStyle(status));
    item.append(status);
  }
  if (plan.note) html("span", "", key, plan.note);
  const rule = { min: plan.rule.minBar, bar: plan.rule.gapInGroup, group: plan.rule.gapBetweenGroups };
  const least = stripMinWidth(plan.steps, rule);
  const layout = (): void => {
    const column = box.clientWidth;
    const wide = least > column;
    box.classList.toggle("wide", wide);
    const width = wide ? least : column;
    bars.style.width = `${width}px`;
    bars.replaceChildren();
    let ws: number[];
    try {
      ws = barWidths(plan.steps, width, rule);
    } catch {
      ws = plan.steps.map(() => plan.rule.minBar);
    }
    let x = 0;
    plan.steps.forEach((s, i) => {
      if (i > 0) x += plan.steps[i - 1]?.group === s.group ? plan.rule.gapInGroup : plan.rule.gapBetweenGroups;
      const w = ws[i] ?? plan.rule.minBar;
      const to = o.href ? o.href(plan.id, s.id) : `#${plan.id}-${s.id}`;
      const a = html(to ? "a" : "span", `shchn-bar${s.current ? " current" : ""}`, bars);
      if (to) (a as HTMLAnchorElement).href = to;
      a.title = `${s.id}${s.name ? ` · ${s.name}` : ""} · ${s.status}`;
      a.setAttribute("style", `left:${x}px;width:${w}px;${barStyle(s.status)}${s.current ? `border:2px solid ${color("plan/current/border")};` : ""}`);
      html("span", "", a, s.id);
      x += w;
    });
  };
  layout();
  const ro = new ResizeObserver(layout);
  ro.observe(box);
  return () => ro.disconnect();
}

function legend(root: Element, scene: SceneJson): void {
  if (scene.legend.rows.length === 0) return;
  const band = html("div", "shchn-legend", root);
  const box = html("div", "shchn-legend-box", band);
  html("h4", "", box, scene.legend.heading);
  for (const row of scene.legend.rows) {
    const r = html("div", "shchn-legend-row", box);
    const sample = el("svg", { width: row.tag ? 12 + width(row.tag.label, TEXT.tag) : row.env ? badgeWidth(row.env) : 96, height: row.tag || row.env ? 18 : 16 }, r);
    if (row.tag) tag(sample, row.tag, 0, 0);
    else if (row.env) badge(sample, scene, row.env, row.envIcon, 0, 0);
    else if (row.edge) line(sample, { kind: row.edge, planned: row.planned ?? false, arrow: row.edge === "Call" }, [{ x: 0, y: 8 }, { x: 96, y: 8 }]);
    r.append(row.meaning);
  }
}

/**
 * What a click on a part shows, for a technical reader and for one who is not: first one line a technical
 * reader is satisfied with (`about.brief`), then the context in plain words (`about.explain`), then the
 * technical details, the account a CTO reads to the end (`about.details`). Last, where the build carries them
 * (the owner's page; the team's does not), the facts the picture rests on, each with where it was read.
 */
function factsPanel(panel: HTMLElement, scene: SceneJson, id: string | null): void {
  panel.replaceChildren();
  panel.hidden = !id;
  if (!id) return;
  const box = scene.boxes.find((b) => b.id === id);
  const edge = scene.edges.find((e) => e.id === id);
  const nameOf = (part: string): string => scene.boxes.find((b) => b.id === part)?.name ?? part;
  const h = html("h3", "", panel, box ? box.name : edge ? `${nameOf(edge.from)} → ${nameOf(edge.to)}` : id);
  const close = html("button", "", h, "Close");
  close.setAttribute("type", "button");
  close.addEventListener("click", () => panel.dispatchEvent(new CustomEvent("shchn-close")));
  const about = box?.about ?? edge?.about;
  if (about?.brief) html("p", "shchn-brief", panel, about.brief);
  // The plain words stand out, so a reader the technical line above loses still reads them.
  if (about?.explain) {
    const plain = html("div", "shchn-plain", panel);
    html("span", "", plain, "In plain words");
    html("p", "shchn-explain", plain, about.explain);
  }
  if (about?.details) {
    html("h4", "", panel, "Technical details");
    const box = html("div", "shchn-details", panel);
    for (const paragraph of about.details.split(/\n+/)) if (paragraph.trim()) html("p", "", box, paragraph.trim());
  }
  const facts = scene.facts[id] ?? [];
  if (facts.length > 0) {
    html("h4", "", panel, "Facts, and where each was read");
    const table = html("table", "", panel);
    for (const f of facts) {
      const tr = html("tr", "", table);
      html("td", "", tr, f.fact);
      html("td", "", tr, typeof f.value === "string" ? f.value : JSON.stringify(f.value));
      html("td", "", tr, f.writer);
      const commit = scene.sources.commits[f.repo]?.commit;
      html("td", "", tr, [f.source, `${f.repo}${commit ? ` @ ${commit.slice(0, 7)}` : ""}`].filter(Boolean).join(" · "));
    }
  }
  if (!about && facts.length === 0) html("p", "shchn-none", panel, "Nothing is written about this part yet.");
}

/** Draws the scene into `root`, replacing what it held; returns what undoes its listeners. */
export async function drawScene(root: HTMLElement, scene: SceneJson, o: DrawOptions = {}): Promise<() => void> {
  if (scene.schema !== "shchn.scene/1") throw new Error(`a scene of schema ${String(scene.schema)}: this page draws shchn.scene/1`);
  if (!document.getElementById("shchn-scene-css")) {
    const style = document.createElement("style");
    style.id = "shchn-scene-css";
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  await Promise.all(Object.values(TEXT).map((s) => document.fonts.load(font(s)).catch(() => [])));
  root.replaceChildren();
  const wrap = html("div", "shchn-scene", root);
  const undo: Array<() => void> = [];
  if (scene.frame.eyebrow) html("div", "shchn-eyebrow", wrap, scene.frame.eyebrow);
  if (scene.plan) undo.push(strip(wrap, scene.plan, o));
  html("h2", "shchn-title", wrap, scene.frame.title);
  if (scene.frame.summary.length > 0) {
    const ul = html("ul", "shchn-summary", wrap);
    for (const item of scene.frame.summary) html("li", "", ul, item);
  }

  // The diagram, its buttons and its facts: the part that goes full screen.
  const stage = html("div", "shchn-stage", wrap);
  const tools = html("div", "shchn-tools", stage);
  const view = html("div", "shchn-view", stage);
  const panel = html("div", "shchn-facts", stage);
  panel.hidden = true;
  let selected: string | null = null;
  const select = (id: string | null): void => {
    selected = selected === id ? null : id;
    for (const g of svg.querySelectorAll(".shchn-part")) g.classList.toggle("selected", g.getAttribute("data-part") === selected);
    factsPanel(panel, scene, selected);
    // Below the frame it can open out of sight, on a phone above all: bring it into view, unless full screen holds it
    if (selected && !stage.classList.contains("full")) panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  panel.addEventListener("shchn-close", () => select(null));
  const svg = picture(scene, select);
  view.appendChild(svg);

  // Zoom and drag. The picture opens at its own size (100 %), even where it is wider than the page, and is then
  // dragged, or moved sideways, to see the rest; its frame is never taller than 70 % of the window (full screen: the
  // whole screen). Fit shrinks it into the frame. A pinch, or the wheel with Ctrl or ⌘, zooms; the wheel moves it only
  // along a direction in which it overflows the frame, so the page still scrolls past it.
  const W = scene.size.width;
  const H = scene.size.height;
  let s = 1;
  let tx = 0;
  let ty = 0;
  const apply = (): void => {
    svg.style.transform = `translate(${tx}px,${ty}px) scale(${s})`;
  };
  const clamp = (): void => {
    const vw = view.clientWidth;
    const vh = view.clientHeight;
    tx = Math.min(0, Math.max(vw - W * s, tx));
    ty = Math.min(0, Math.max(vh - H * s, ty));
    if (W * s < vw) tx = (vw - W * s) / 2;
    if (H * s < vh) ty = (vh - H * s) / 2;
  };
  const full = (): boolean => stage.classList.contains("full");
  /** The frame: as tall as the picture at its own size, and no taller than 70 % of the window; full screen, the screen. */
  const frame = (): void => {
    view.style.height = full() ? "" : `${Math.ceil(Math.min(H, window.innerHeight * 0.7))}px`;
  };
  const fitScale = (): number => Math.min(view.clientWidth / W, view.clientHeight / H);
  const actual = (): void => {
    frame();
    s = 1;
    tx = 0;
    ty = 0;
    clamp();
    apply();
  };
  const toFit = (): void => {
    frame();
    s = Math.min(1.5, fitScale());
    tx = 0;
    ty = 0;
    clamp();
    apply();
  };
  const zoomAt = (factor: number, cx: number, cy: number): void => {
    const next = Math.min(4, Math.max(Math.min(0.2, fitScale()), s * factor));
    tx = cx - ((cx - tx) * next) / s;
    ty = cy - ((cy - ty) * next) / s;
    s = next;
    clamp();
    apply();
  };
  actual();
  // A change of the page's width or the window's height keeps the zoom, and moves the picture back into the frame.
  const refit = (): void => {
    frame();
    clamp();
    apply();
  };
  const ro = new ResizeObserver(refit);
  ro.observe(view);
  window.addEventListener("resize", refit);
  undo.push(() => {
    ro.disconnect();
    window.removeEventListener("resize", refit);
  });
  view.addEventListener(
    "wheel",
    (ev) => {
      const box = view.getBoundingClientRect();
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        zoomAt(Math.exp(-ev.deltaY * 0.01), ev.clientX - box.left, ev.clientY - box.top);
        return;
      }
      const overX = W * s > view.clientWidth + 1;
      const overY = H * s > view.clientHeight + 1;
      const sideways = Math.abs(ev.deltaX) > Math.abs(ev.deltaY);
      if (sideways ? overX : overY) {
        ev.preventDefault();
        if (overX) tx -= ev.deltaX;
        if (overY) ty -= ev.deltaY;
        clamp();
        apply();
      }
    },
    { passive: false },
  );
  let drag: { x: number; y: number; tx: number; ty: number; moved: boolean } | null = null;
  view.addEventListener("pointerdown", (ev) => {
    drag = { x: ev.clientX, y: ev.clientY, tx, ty, moved: false };
  });
  view.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      view.setPointerCapture(ev.pointerId);
      view.classList.add("dragging");
    }
    tx = drag.tx + dx;
    ty = drag.ty + dy;
    clamp();
    apply();
  });
  const end = (ev: PointerEvent): void => {
    if (drag?.moved) {
      ev.preventDefault();
      view.addEventListener("click", (c) => c.stopPropagation(), { capture: true, once: true });
    }
    drag = null;
    view.classList.remove("dragging");
  };
  view.addEventListener("pointerup", end);
  view.addEventListener("pointercancel", end);
  view.addEventListener("click", () => select(null));
  html("span", "shchn-hint", tools, "Click any box or arrow to read what it is, and why it is built so. Drag to move the picture.");
  // Full screen: the browser's own where the host allows it, else the stage over the whole window. Escape leaves either.
  let fullButton: HTMLElement | null = null;
  const setFull = (on: boolean): void => {
    stage.classList.toggle("full", on);
    if (fullButton) {
      fullButton.textContent = on ? "Exit full screen" : "Full screen";
      fullButton.setAttribute("aria-pressed", String(on));
    }
    requestAnimationFrame(actual);
  };
  const enter = (): void => {
    setFull(true);
    stage.requestFullscreen?.().catch(() => undefined);
  };
  const leave = (): void => {
    if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => undefined);
    setFull(false);
  };
  const onFullscreen = (): void => {
    if (document.fullscreenElement !== stage && full()) setFull(false);
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape" && full()) leave();
  };
  document.addEventListener("fullscreenchange", onFullscreen);
  document.addEventListener("keydown", onKey);
  undo.push(() => {
    document.removeEventListener("fullscreenchange", onFullscreen);
    document.removeEventListener("keydown", onKey);
    if (full()) leave();
  });
  for (const [label, name, act] of [
    ["−", "Zoom out", () => zoomAt(1 / 1.25, view.clientWidth / 2, view.clientHeight / 2)],
    ["100%", "Its own size", actual],
    ["Fit", "Fit the picture into its frame", toFit],
    ["+", "Zoom in", () => zoomAt(1.25, view.clientWidth / 2, view.clientHeight / 2)],
    ["Full screen", "Full screen", () => (full() ? leave() : enter())],
  ] as const) {
    const b = html("button", "", tools, label);
    b.setAttribute("type", "button");
    if (label !== name) b.setAttribute("aria-label", name);
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      act();
    });
    if (label === "Full screen") {
      fullButton = b;
      b.setAttribute("aria-pressed", "false");
    }
  }

  legend(wrap, scene);
  const read = Object.entries(scene.sources.commits)
    .map(([name, c]) => `${name} ${c.commit ? c.commit.slice(0, 7) : "?"}${c.dirty ? " (with changes not committed)" : ""}`)
    .join(", ");
  html("div", "shchn-source", wrap, [scene.frame.source, read ? `Read at: ${read}` : ""].filter(Boolean).join(" · "));
  return () => {
    for (const u of undo) u();
  };
}
