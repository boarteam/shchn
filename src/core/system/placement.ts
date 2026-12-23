import { type Element, type SystemModel, textFact } from "./model";
import { type Selection, TOP, type View, selectView } from "./view";

// Where each box of a picture goes is decided once, by Claude or a person, by the
// rules in docs/nestjs-visualizations.md ("Placing the boxes"), and kept in the view
// as `layout.columns`: for each container on the picture (a host, a zone, or
// `picture` for the top level), its columns, each a list of the boxes it holds from
// top to bottom. This checks that a placement places every box shown exactly once,
// in a column of the container it sits in. `npm run system -- place` writes one.

/** The containers of a picture and the boxes each holds directly, in model order. */
export function containersOf(model: SystemModel, view: View, selection: Selection = selectView(model, view)): Map<string, string[]> {
  const shown = new Map(selection.elements.map((e) => [e.id, e]));
  const below = new Set(Object.keys(view.layout.below));
  const holds = new Map<string, string[]>();
  for (const e of selection.elements) {
    if (below.has(e.id)) continue;
    const key = containerOf(e, shown);
    holds.set(key, [...(holds.get(key) ?? []), e.id]);
  }
  return holds;
}

/** The container a box is drawn in: the host or zone that holds it, if it is on the picture; else the top level. */
export function containerOf(e: Element, shown: Map<string, Element>): string {
  const inside = textFact(e, "in");
  const parent = inside === undefined ? undefined : shown.get(inside);
  return parent && (parent.kind === "host" || parent.kind === "zone") ? parent.id : TOP;
}

/** What is wrong with a view's placement; nothing when it has none (a layout engine then drafts one). */
export function checkPlacement(model: SystemModel, view: View, command = "npm run system -- place"): string[] {
  const columns = view.layout.columns;
  const errors: string[] = [];
  let selection: Selection;
  try {
    selection = selectView(model, view);
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  const shown = new Map(selection.elements.map((e) => [e.id, e]));
  for (const [id, from] of Object.entries(view.layout.below)) {
    if (!shown.has(id)) errors.push(`layout.below: "${id}" is not on the picture`);
    if (!shown.has(from)) errors.push(`layout.below.${id}: it hangs from "${from}", which is not on the picture`);
  }
  for (const [id, with_] of Object.entries(view.layout.level ?? {})) {
    if (!shown.has(id)) errors.push(`layout.level: "${id}" is not on the picture`);
    if (!shown.has(with_)) errors.push(`layout.level.${id}: it sits level with "${with_}", which is not on the picture`);
    if (Object.keys(view.layout.below).includes(id)) errors.push(`layout.level: "${id}" is set below the flow, and is in no column to move`);
  }
  if (!columns) return errors;

  const holds = containersOf(model, view, selection);
  const placed = new Map<string, string>();
  for (const [container, list] of Object.entries(columns)) {
    if (!holds.has(container)) {
      errors.push(`layout.columns.${container}: ${container === TOP ? "the top level holds" : `"${container}" holds`} no box of this picture`);
      continue;
    }
    const own = new Set(holds.get(container));
    for (const id of list.flat()) {
      if (placed.has(id)) errors.push(`layout.columns.${container}: "${id}" is placed twice (also in ${placed.get(id)})`);
      placed.set(id, container);
      if (!shown.has(id)) errors.push(`layout.columns.${container}: "${id}" is not on the picture`);
      else if (!own.has(id)) {
        const where = Object.keys(view.layout.below).includes(id) ? "it is set below the flow" : `it sits in ${containerOf(shown.get(id) as Element, shown)}`;
        errors.push(`layout.columns.${container}: "${id}" is not in ${container === TOP ? "the top level" : container}: ${where}`);
      }
    }
  }
  // A container holding one box needs no columns: the box is its only column.
  for (const [container, ids] of holds) {
    if (ids.length === 1 && !(container in columns)) continue;
    for (const id of ids) {
      if (!placed.has(id)) errors.push(`"${id}" is not placed: no column of ${container === TOP ? "the top level" : container} holds it. Run \`${command}\``);
    }
  }
  return errors;
}
