import { type Element, STEPS, type Step, type SystemModel, stateOf, stepOf, textFact } from "./model";
import { type PlanData, type PlanStatus, STATUS_VARIANT, barWidths, planStatus } from "./plan";
import { LOGOS, OS_LOGOS, capitalise } from "./scene";
import { Canvas, FONTS, type SvgOptions, type SvgResult, num, wrap } from "./svg";
import { type ColorToken, type TextStyle, color } from "./svgTheme";
import type { View } from "./view";

// A report as a card for the team's chat, read on a phone as well as a laptop (the
// user's pick, 2026-12-11: card B, "it will suit more cases without adaptation, since it
// does not include a simplified picture"). No picture: the plan as a stepper, then the
// report's parts grouped into a few rows by the view's own `card:` list, each row in its
// weakest member's state, then where it runs. 1200 px wide, its height from its content;
// no text under 35 px, since on a phone the image is about a quarter of its size.
//
//   card:
//     eyebrow: Shop · Installation
//     title: "Phase 1: the installation kit, rehearsed"
//     rows:
//       - { title: The gateway and the router, of: [gateway, router] }
//       - { title: Backups, of: [backups], note: a restore not proved yet }
//     where:
//       - { of: laptop, text: "On a developer's laptop" }

export interface Card {
  eyebrow: string;
  title: string;
  status?: PlanStatus;
  /** One bar per group of the plan, as long as the group's share of it; the report's group marked with the report's phase, its started part filled. */
  stepper: Array<{ label: string; current: boolean; share: number; fill: Array<{ status: PlanStatus; share: number }> }>;
  rows: Array<{ title: string; note?: string; chip?: { label: string; step: Step } }>;
  where: Array<{ logo?: string; text: string }>;
}

/** The weakest state of these parts: the lowest step, the first part's among equals. */
function weakest(model: SystemModel, ids: string[]): { label: string; step: Step; note?: string } | undefined {
  let found: { label: string; step: Step; note?: string; rank: number } | undefined;
  for (const id of ids) {
    const state = stateOf(model, id);
    const step = stepOf(model, id);
    if (!state || !step) continue;
    const rank = STEPS.indexOf(step.step);
    if (!found || rank < found.rank) found = { label: capitalise(state.is), step: step.step, ...(state.note ? { note: state.note } : {}), rank };
  }
  return found && { label: found.label, step: found.step, ...(found.note ? { note: found.note } : {}) };
}

function logoOf(e: Element | undefined): string | undefined {
  if (!e) return undefined;
  if (e.kind === "host") return OS_LOGOS[textFact(e, "os") ?? ""];
  if (e.kind === "zone" && textFact(e, "type") === "engine") return LOGOS[textFact(e, "tech") ?? ""] ?? "Logo/Docker";
  return LOGOS[textFact(e, "tech") ?? ""];
}

export function cardOf(model: SystemModel, view: View, plan: PlanData | undefined): Card {
  const c = view.card;
  if (!c) throw new Error(`view ${view.id} has no card: give it a card: block`);
  const status = view.status ? planStatus(view.status, `view ${view.id}: status`) : undefined;
  const stepper: Card["stepper"] = [];
  if (plan && view.plan) {
    const groups = [...new Set(plan.phases.map((p) => p.group))];
    for (const g of groups) {
      const phases = plan.phases.filter((p) => p.group === g);
      const total = phases.reduce((s, p) => s + p.share, 0) || 1;
      const current = phases.find((p) => p.id === view.plan?.phase);
      const statusOf = (p: (typeof phases)[number]): PlanStatus => (p.id === view.plan?.phase && status ? status : p.status);
      const started = (["done", "in review", "in progress"] as const).flatMap((s) =>
        phases.filter((p) => statusOf(p) === s).length ? [{ status: s, share: phases.filter((p) => statusOf(p) === s).reduce((a, p) => a + p.share, 0) / total }] : [],
      );
      stepper.push({ label: current ? current.id : g, current: current !== undefined, share: phases.reduce((a, p) => a + p.share, 0), fill: started });
    }
  }
  return {
    eyebrow: c.eyebrow,
    title: c.title ?? view.frame.title,
    ...(status ? { status } : {}),
    stepper,
    rows: c.rows.map((r) => {
      const w = weakest(model, r.of);
      const note = r.note ?? w?.note;
      return { title: r.title, ...(note ? { note } : {}), ...(w ? { chip: { label: w.label, step: w.step } } : {}) };
    }),
    where: c.where.map((w) => {
      const logo = logoOf(model.elements.get(w.of));
      return { ...(logo ? { logo } : {}), text: w.text };
    }),
  };
}

// ---------- drawing it ----------

const WIDTH = 1200;
const PAD = { x: 64, y: 56 };
const GAP = 24;
/** The stepper's bars: 8 apart, and none so short that its number at 35 px crowds it. */
const STEPPER = { min: 49, bar: 8, group: 8 };
// Each line 120 % of its size, as a whole pixel, as Figma rounds a text's height
const inter = (weight: TextStyle["weight"], size: number): TextStyle => ({ family: "Inter", weight, size, lineHeight: Math.round(size * 1.2), letterSpacing: 0, upper: false });
const T = { eyebrow: inter(500, 38), chip: inter(500, 35), title: inter(600, 65), step: inter(400, 35), stepCurrent: inter(600, 35), name: inter(500, 41), note: inter(400, 35), where: inter(400, 35) };

const CHIP: Record<Step, { fill: ColorToken; stroke?: ColorToken; text: ColorToken }> = {
  "not-yet": { fill: "state/not-yet/bg", stroke: "state/not-yet/border", text: "text/primary" },
  proved: { fill: "infra/chip/bg", text: "text/secondary" },
  real: { fill: "state/real/bg", stroke: "state/real/border", text: "text/primary" },
};
const STATUS_CHIP: Record<PlanStatus, { fill: ColorToken; stroke?: ColorToken; text: string }> = {
  done: { fill: "plan/done", text: "#ffffff" },
  "in review": { fill: "plan/in-review", text: "#ffffff" },
  "in progress": { fill: "plan/in-progress/bg", stroke: "plan/in-progress/border", text: color("text/primary") },
  "not started": { fill: "plan/not-started/bg", stroke: "plan/not-started/border", text: color("text/secondary") },
};
const FILL: Record<PlanStatus, ColorToken> = { done: "plan/done", "in review": "plan/in-review", "in progress": "plan/in-review", "not started": "plan/not-started/bg" };

/** A chip: 8 and 18 inside, its text at 35 px. Returns its width. */
function chip(c: Canvas, label: string, right: number, top: number, s: { fill: string; stroke?: string; text: string }): number {
  const w = 36 + c.width(label, T.chip);
  c.rect({ x: right - w, y: top, w, h: 58 }, { fill: s.fill, ...(s.stroke ? { stroke: s.stroke, strokeWidth: 1.5 } : {}), radius: 10 });
  c.text(label, right - w + 18, top + 8, T.chip, s.text);
  return w;
}

export function cardSvg(card: Card, o: SvgOptions): SvgResult {
  const c = new Canvas(o);
  const inner = WIDTH - 2 * PAD.x;
  const x = PAD.x;
  let y = PAD.y;

  // The eyebrow and the status
  c.text(card.eyebrow, x, y + (58 - T.eyebrow.lineHeight) / 2, T.eyebrow, color("text/secondary"));
  if (card.status) {
    const s = STATUS_CHIP[card.status];
    chip(c, STATUS_VARIANT[card.status], x + inner, y, { fill: color(s.fill), ...(s.stroke ? { stroke: color(s.stroke) } : {}), text: s.text });
  }
  y += 58 + GAP;

  for (const line of wrap(c, card.title, T.title, inner)) {
    c.text(line, x, y, T.title, color("text/primary"));
    y += T.title.lineHeight;
  }
  y += GAP;

  // The stepper: a bar per group, as long as its share of the plan, the started part of the report's filled
  if (card.stepper.length > 0) {
    const widths = barWidths(card.stepper.map((s, i) => ({ group: String(i), share: s.share })), inner, STEPPER);
    let bx = x - STEPPER.bar;
    card.stepper.forEach((s, i) => {
      bx += STEPPER.bar + (i > 0 ? (widths[i - 1] as number) : 0);
      const w = widths[i] as number;
      c.rect({ x: bx, y, w, h: 16 }, { fill: color("border/default"), radius: 6 });
      // The started part keeps the bar's rounded ends: clipped to the bar
      if (s.fill.length > 0) c.parts.push(`<clipPath id="bar-${i}"><rect x="${num(bx)}" y="${num(y)}" width="${num(w)}" height="16" rx="6"/></clipPath>`);
      let fx = bx;
      for (const f of s.fill) {
        const fw = w * f.share;
        c.parts.push(`<rect x="${num(fx)}" y="${num(y)}" width="${num(fw)}" height="16" fill="${color(FILL[f.status])}" clip-path="url(#bar-${i})"/>`);
        fx += fw;
      }
      // The report's phase under the part of its group that is started
      const started = s.fill.reduce((a, f) => a + f.share, 0) * w;
      if (s.current) c.text(s.label, bx + (started > 0 ? started / 2 : w / 2), y + 26, T.stepCurrent, color("text/primary"), "middle");
      else c.text(s.label, bx + w / 2, y + 26, T.step, color("text/secondary"), "middle");
    });
    y += 16 + 10 + T.step.lineHeight + GAP;
  }

  // The parts: a row each, its name and note on the left, its state's chip on the right
  const top = y;
  // A row after the first starts with its 1 px rule, inside its height
  const heights = card.rows.map((r, i) => (i > 0 ? 1 : 0) + 40 + Math.max(58, T.name.lineHeight + (r.note ? 4 + T.note.lineHeight : 0)));
  const total = heights.reduce((s, h) => s + h, 0) + 3;
  c.rect({ x, y: top, w: inner, h: total }, { fill: color("infra/card/bg"), stroke: color("infra/card/border"), strokeWidth: 1.5, radius: 16 });
  let ry = top + 1.5;
  card.rows.forEach((r, i) => {
    const h = heights[i] as number;
    if (i > 0) c.parts.push(`<rect x="${num(x + 1.5)}" y="${num(ry)}" width="${num(inner - 3)}" height="1" fill="${color("border/default")}"/>`);
    const textH = T.name.lineHeight + (r.note ? 4 + T.note.lineHeight : 0);
    const inside = i > 0 ? 1 : 0;
    let ty = ry + inside + (h - inside - textH) / 2;
    c.text(r.title, x + 28, ty, T.name, color("text/primary"));
    ty += T.name.lineHeight + 4;
    if (r.note) c.text(r.note, x + 28, ty, T.note, color("text/secondary"));
    if (r.chip) {
      const s = CHIP[r.chip.step];
      chip(c, r.chip.label, x + inner - 28, ry + inside + (h - inside - 58) / 2, { fill: color(s.fill), ...(s.stroke ? { stroke: color(s.stroke) } : {}), text: color(s.text) });
    }
    ry += h;
  });
  y = top + total + GAP;

  // Where it runs
  let wx = x;
  for (const w of card.where) {
    if (w.logo) {
      c.asset(w.logo, wx, y + 2, 38);
      wx += 38 + 12;
    }
    c.text(w.text, wx, y, T.where, color("text/secondary"));
    wx += c.width(w.text, T.where) + 12;
  }
  if (card.where.length > 0) y += T.where.lineHeight;
  const height = Math.ceil(y + PAD.y);

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">`,
    `<title>${card.title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title>`,
    `<style>${FONTS}</style>`,
    `<rect width="${WIDTH}" height="${height}" fill="${color("surface/canvas")}"/>`,
    ...c.parts,
    "</svg>",
  ].join("\n");
  return { svg: `${svg}\n`, width: WIDTH, height, glyphs: c.glyphs };
}
