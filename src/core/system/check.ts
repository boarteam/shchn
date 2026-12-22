import { type Element, type Relation, type SystemModel, relationKey, stateOf, stepOf, textFact } from "./model";
import { checkPlacement } from "./placement";
import { type Selection, type View, selectView, titleOf } from "./view";

// What a picture rests on. A check of one view against the model says what is
// wrong (errors), what is weak (warnings), and which of the facts it draws only a
// person gave: the backlog, counted by kind, from which the next extractor is
// chosen.

export interface HandFact {
  /** What kind of fact: "element", "kind", "title", "containment", "variant", "technology", "state", "relation: calls". */
  kind: string;
  /** The element's id, or the relation as "from -> to". */
  of: string;
  /** Where the hand fragment says it came from, if it says. */
  source?: string;
}

export interface CheckResult {
  errors: string[];
  warnings: string[];
  backlog: HandFact[];
  /** Facts drawn, and how many of them an extractor gave. */
  counts: { drawn: number; extracted: number };
}

const HAND = "hand";

/** The properties that decide how an element is drawn, and the backlog kind each is counted under. */
const DRAWN_FACTS: Record<string, string> = {
  in: "containment",
  title: "title",
  type: "variant",
  runs: "variant",
  off: "variant",
  role: "variant",
  actor: "variant",
  threat: "variant",
  tech: "technology",
  os: "technology",
  platform: "platform",
  // What a check, a transform, a sender or an outcome says in a reader's words
  does: "words",
  action: "words",
  stops: "words",
  lets_through: "words",
  adds: "words",
  caption: "words",
  step: "words",
};

export function checkView(model: SystemModel, view: View): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const backlog: HandFact[] = [];
  let drawn = 0;
  let extracted = 0;
  const count = (writer: string, fact: HandFact): void => {
    drawn++;
    if (writer === HAND) backlog.push(fact);
    else extracted++;
  };

  let selection: Selection;
  try {
    selection = selectView(model, view);
  } catch (error) {
    return { errors: [error instanceof Error ? error.message : String(error)], warnings, backlog, counts: { drawn: 0, extracted: 0 } };
  }
  const shown = new Set(selection.elements.map((e) => e.id));

  for (const e of selection.elements) {
    count(e.declared.writer, { kind: "element", of: e.id, ...(e.declared.source ? { source: e.declared.source } : {}) });
    if (e.declared.writer !== HAND && !e.declared.source) warnings.push(`${e.id}: ${e.declared.writer} gave no source for it`);
    if (e.kindBy === HAND) count(HAND, { kind: "kind", of: e.id });
    for (const [key, kind] of Object.entries(DRAWN_FACTS)) {
      const f = e.facts[key];
      if (!f) continue;
      if ((key === "tech" || key === "os") && !view.logos) continue;
      // Only a zone shows its platform, and only a picture of a check's rules what each lets through
      if (key === "platform" && e.kind !== "zone") continue;
      if (key === "lets_through" && view.checks !== "rows") continue;
      if (key === "title" && view.titles[e.id]) continue;
      count(f.writer, { kind, of: e.id, ...(f.source ? { source: f.source } : {}) });
    }
    if (view.titles[e.id]) count(HAND, { kind: "title", of: e.id, source: `view ${view.id}` });

    const title = titleOf(view, e);
    if (!title) errors.push(`${e.id}: no title. Names on a picture are titles: give it one in the hand fragment`);
    else if (!/^[\p{Lu}\p{N}]/u.test(title)) errors.push(`${e.id}: "${title}" is not a title: start it with a capital letter`);

    const inside = textFact(e, "in");
    if (inside && !shown.has(inside)) warnings.push(`${e.id}: drawn without "${inside}", which holds it and is not on the picture`);

    // A zone, an outcome and a sender of requests have no state of their own to miss
    const stateless = e.kind === "zone" || e.kind === "outcome" || textFact(e, "role") === "sender";
    if (view.states !== "none") checkState(model, e.id, stateless ? undefined : e, errors, warnings, count);
  }

  for (const r of selection.relations) {
    count(r.writer, { kind: `relation: ${r.kind}`, of: relationKey(r.from, r.to), ...(r.source ? { source: r.source } : {}) });
    if (r.writer !== HAND && !r.source) warnings.push(`${relationKey(r.from, r.to)}: ${r.writer} gave no source for it`);
    if (r.writer === HAND && !r.source) warnings.push(`${relationKey(r.from, r.to)}: the hand fragment says nowhere where this ${r.kind} comes from`);
    if (view.states !== "none") {
      const s = stateOf(model, relationKey(r.from, r.to));
      if (s) checkState(model, s.of, undefined, errors, warnings, count);
    }
  }

  errors.push(...checkPlacement(model, view));
  if (!view.layout.columns) warnings.push("no placement yet: a layout engine drafts one. Run `npm run system -- place` to decide it");
  return { errors, warnings, backlog, counts: { drawn, extracted } };
}

function checkState(
  model: SystemModel,
  of: string,
  element: Element | undefined,
  errors: string[],
  warnings: string[],
  count: (writer: string, fact: HandFact) => void,
): void {
  const s = stateOf(model, of);
  if (!s) {
    if (element) warnings.push(`${of}: no state. A part on a picture has its kind's state, unless the summary says them all at once`);
    return;
  }
  if (!s.proof) errors.push(`${of}: its state "${s.is}" names no proof. A state is never stronger than its proof`);
  if (stepOf(model, of)?.capped) errors.push(`${of}: "${s.is}" on a rehearsal host. Nothing on a rehearsal is real, whatever its state says`);
  count(s.writer, { kind: "state", of, ...(s.proof ? { source: s.proof } : {}) });
}

/** The backlog as counts by kind, most first. */
export function backlogByKind(backlog: HandFact[]): Array<{ kind: string; count: number; of: string[] }> {
  const byKind = new Map<string, string[]>();
  for (const f of backlog) byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f.of]);
  return [...byKind.entries()].map(([kind, of]) => ({ kind, count: of.length, of })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

/** Relations of a kind the view draws whose ends are not both on it: worth a line of the summary. */
export function leftOut(selection: Selection): { elements: string[]; relations: string[] } {
  return {
    elements: selection.left.elements.map((e) => e.id),
    relations: selection.left.relations.filter((r: Relation) => r.kind !== "starts-after").map((r) => `${r.kind} ${relationKey(r.from, r.to)}`),
  };
}
