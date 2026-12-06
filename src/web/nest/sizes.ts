import type { GraphMember, GraphModule } from "../../core/nest/graph";
import type { InstanceNode, SceneNode } from "../../core/nest/scene";

// How big each card is, worked out from its text before anything is drawn. The
// layout engine needs sizes first, and measuring the DOM would cost a render
// before every layout. The numbers here and the paddings in nest.css describe
// the same boxes: change them together.

const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** The design system's text styles, as canvas fonts. */
export const FONT = {
  /** Label/Name */
  name: `600 13px ${SANS}`,
  /** Label/Kind: upper case, letter-spacing 6% */
  kind: `600 10px ${SANS}`,
  /** Label/Small */
  small: `500 11px ${SANS}`,
  /** Code/Name */
  code: `500 12px ${MONO}`,
  /** Code/Small */
  codeSmall: `400 11px ${MONO}`,
} as const;

/** Heights and paddings, in pixels. */
export const DIM = {
  /** A provider or a reference. */
  card: 36,
  moduleHeader: 42,
  modulePad: 16,
  moduleMinWidth: 180,
  controllerHeader: 34,
  routeRow: 26,
  routesPad: 4,
  /** The outline of a card, both sides. */
  border: 3,
} as const;

export interface Box {
  width: number;
  height: number;
}

export type Measure = (text: string, font: string) => number;

let context: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

/** The width of a text in a font, measured on a canvas and remembered. */
export const canvasMeasure: Measure = (text, font) => {
  const key = `${font}\n${text}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) return text.length * 7;
  context.font = font;
  const width = context.measureText(text).width;
  cache.set(key, width);
  return width;
};

type SceneList = SceneNode[] | undefined;

/** The component instances in a slot. */
export const instancesIn = (list: SceneList): InstanceNode[] => (list ?? []).filter((n): n is InstanceNode => n.type === "instance");

export function sizer(measure: Measure = canvasMeasure) {
  // One pixel of slack per text, so rounding never cuts a letter.
  const text = (value: string | undefined, font: string): number => Math.ceil(measure(value ?? "", font)) + 1;
  const kind = (value: string): number => text(value.toUpperCase(), FONT.kind) + Math.ceil(value.length * 0.6);
  const tag = (value: string, bordered = false): number => 6 + kind(value) + 6 + (bordered ? 2 : 0);
  const badge = (node: InstanceNode): number => 6 + 12 + 4 + text(node.text?.Label, FONT.codeSmall) + 6 + 2;
  const badges = (list: SceneList): number => {
    const all = instancesIn(list);
    return all.length === 0 ? 0 : 8 + all.reduce((width, b) => width + badge(b), 0) + 4 * (all.length - 1);
  };
  const count = (n: number): number => (n > 0 ? 8 + 12 + 3 + text(String(n), FONT.small) : 0);

  const routeRow = (route: InstanceNode): number =>
    DIM.routesPad + 8 + 52 + 8 + text(route.text?.Path, FONT.code) + 8 + text(route.text?.Handler, FONT.codeSmall) + badges(route.slots?.Enhancers) + 8 + DIM.routesPad + DIM.border;

  const controller = (node: InstanceNode, open: boolean): Box => {
    const routes = instancesIn(node.slots?.Routes);
    const header =
      12 + 16 + 8 + text(node.text?.Name, FONT.name) + 8 + text(node.text?.Path, FONT.codeSmall) + badges(node.slots?.Enhancers) + 8 + text(`${routes.length}`, FONT.small) + 4 + 12 + 12 + DIM.border;
    if (!open || routes.length === 0) return { width: header, height: DIM.controllerHeader + DIM.border };
    return {
      width: Math.max(header, ...routes.map(routeRow)),
      height: DIM.controllerHeader + DIM.routesPad * 2 + DIM.routeRow * routes.length + DIM.border,
    };
  };

  return {
    /** A member of a module: a controller (folded or with its routes), a provider or a reference. */
    member(member: GraphMember, open: boolean): Box {
      const node = member.node;
      if (member.kind === "controller") return controller(node, open);
      if (member.kind === "reference") {
        return { width: 12 + 16 + 8 + text(node.text?.Name, FONT.name) + 8 + (6 + 12 + 4 + text(node.text?.Module, FONT.small) + 6 + 2) + 12 + 2, height: DIM.card };
      }
      return { width: 12 + 16 + 8 + text(node.text?.Name, FONT.name) + 8 + tag(node.variant?.Kind ?? "Class") + 12 + DIM.border, height: DIM.card };
    },
    /** A module's header, which is all of a folded module. */
    moduleHeader(m: GraphModule): Box {
      const type = m.node.variant?.Type ?? "Standard";
      const width =
        16 + 16 + 8 + text(m.name, FONT.name) + (type === "Standard" ? 0 : 8 + tag(type, true)) + count(m.counts.controllers) + count(m.counts.providers) + 8 + 12 + 16 + DIM.border;
      return { width: Math.max(DIM.moduleMinWidth, width), height: DIM.moduleHeader + DIM.border };
    },
  };
}

export type Sizer = ReturnType<typeof sizer>;
