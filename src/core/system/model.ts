import { parse } from "yaml";

// A system as data: where it runs and what runs there, the calls between its
// parts, and how far each part is proved. It is the data source of every picture
// of the system; a view (view.ts) picks what one picture draws.
//
// The model is merged from fragments, one YAML file each, in the project's
// .shchn/model/. A fragment has one writer: an extractor, which writes the whole
// file every time it runs, or a person ("hand"). Every fact keeps its writer and
// where it was read, so a picture can say what it rests on, and the facts that
// only a person gave are the list of extractors still to write.
//
//   writer: compose                       # an extractor's name, or "hand"
//   read: [deploy/compose.yml]            # what the writer read
//   elements:
//     - id: api                           # unique across the model
//       kind: service                     # host, zone, service, store, external or outcome
//       in: private                       # the element it sits in
//       runs: always                      # a service: always or one-shot
//       image: shop-api                   # anything else is a free property
//       source: deploy/compose.yml:12     # where it was read; for every fact of the element
//   relations:
//     - { from: api, to: db, kind: calls, source: ... }
//   states:
//     - { of: api, is: rehearsed, note: "partial: no TLS yet", proof: "check step 3" }
//     - { of: proxy -> api, is: works on the rehearsal, proof: ... }
//   overrides:                            # the hand fragment only
//     - { fact: api.title, why: "the extractor's name is the container's" }
//   words:                                # the hand fragment only: a relation in words for a reader
//     - { of: proxy -> api, brief: "...", explain: "...", details: "..." }
//
// An element's words for a reader are its own free properties, `brief`, `explain` and `details`; a
// relation's are under `words`, by "from -> to", as its state is. Words are not facts about the system.
//
// Kinds, and the property that picks each one's variant:
//   host      type: development | production | rehearsal | temporary; os: macos | linux | ubuntu | debian
//   zone      type: network | internet | owner | account | site | engine | edge | service | script | step (an account
//             is an owner zone that is an account on a cloud: "Our AWS account"); its tech's logo
//             in its top-right corner (an engine's is Docker's when it names none); an engine's platform:
//             linux/amd64; a step's `step`, its number in the order the steps run
//   service   runs: always | one-shot; off: true while it is switched off. With `role: check`, a protection a
//             request passes: `does` (what it does to a request it stops: blocks, refuses, redirects…), `stops`,
//             `lets_through`, and `action`, the chip's own words where `does` does not say it. With `adds` and no
//             role, something a request passes that changes it
//   store     type: database | volume | archive | folder | remote-copy | account | list
//   external  type: live | development | emulated. With `role: sender`, who sends requests: `actor: person | bot`,
//             `threat: true`, and `caption`, what it sends in a reader's words
//   outcome   type: refused | redirected: where a request ends; `caption`, what the sender gets
//
// Any element may say which environment it belongs to, `env`: development | production | rehearsal | temporary |
// preview | staging. A picture that shows parts of two or more environments marks each part with its environment's
// badge; a host's kind is its own badge already.

export const ELEMENT_KINDS = ["host", "zone", "service", "store", "external", "outcome"] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

export const TYPES: Record<Exclude<ElementKind, "service">, readonly string[]> = {
  host: ["development", "production", "rehearsal", "temporary"],
  zone: ["network", "internet", "owner", "account", "site", "engine", "edge", "service", "script", "step"],
  store: ["database", "volume", "archive", "folder", "remote-copy", "account", "list"],
  external: ["live", "development", "emulated"],
  outcome: ["refused", "redirected"],
};
export const RUNS = ["always", "one-shot"] as const;
/** The environments an element may belong to (`env`): each is a kind of the library's Environment badge. */
export const ENVIRONMENTS = ["development", "production", "rehearsal", "temporary", "preview", "staging"] as const;

/** What one thing does to another. Every kind but starts-after and stands-in-for is drawn as a call, the arrow at the one acted on. */
export const RELATION_KINDS = ["calls", "starts", "reads", "writes", "starts-after", "stands-in-for"] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

/** Each kind's states, weakest to strongest: the question a state answers is its kind's. */
export const STATES: Record<ElementKind | "connection", readonly string[]> = {
  service: ["planned", "built", "rehearsed", "deployed", "live"],
  store: ["planned", "written", "restorable", "restorable to a second"],
  external: ["stand-in", "no access yet", "can connect", "can read", "can write"],
  connection: ["planned", "works on the rehearsal", "works on a real host"],
  host: ["planned", "ordered", "handed over", "ready", "running the suite"],
  zone: ["planned", "built"],
  // Where a request ends has no state of its own: it is as real as the check that sends a request there
  outcome: [],
};

/**
 * How real a state is: each kind's scale falls on three steps, the same on every picture, and a
 * state's Tag takes its step's colour (docs/nestjs-visualizations.md, "A state's colour is its step").
 * Nothing on a rehearsal host is on the real step, whatever its state says. Connections take no step:
 * a dashed line already says planned.
 */
export const STEPS = ["not-yet", "proved", "real"] as const;
export type Step = (typeof STEPS)[number];

const STEP_OF: Record<ElementKind, Record<string, Step>> = {
  service: { planned: "not-yet", built: "not-yet", rehearsed: "proved", deployed: "real", live: "real" },
  store: { planned: "not-yet", written: "proved", restorable: "real", "restorable to a second": "real" },
  external: { "stand-in": "not-yet", "no access yet": "not-yet", "can connect": "proved", "can read": "real", "can write": "real" },
  host: { planned: "not-yet", ordered: "not-yet", "handed over": "not-yet", ready: "proved", "running the suite": "proved" },
  zone: { planned: "not-yet", built: "proved" },
  outcome: {},
};

export type Value = string | number | boolean | string[];

/** One fact and who gave it. */
export interface Fact<T = Value> {
  value: T;
  /** The fragment's writer: an extractor's name, or "hand". */
  writer: string;
  /** Where it was read: a file and line, a check's step, a plan's box. */
  source?: string;
}

export interface Element {
  id: string;
  kind: ElementKind;
  /** Who said that it exists: an extractor where one saw it. */
  declared: { writer: string; source?: string };
  /** Set when the hand fragment overrode the kind its declarer gave. */
  kindBy?: string;
  /** Every property, kind and id excepted: in, title, type, runs, off and the free ones. */
  facts: Record<string, Fact>;
}

export interface Relation {
  from: string;
  to: string;
  kind: RelationKind;
  writer: string;
  source?: string;
  label?: string;
}

export interface State {
  /** An element's id, or a relation as "from -> to". */
  of: string;
  is: string;
  note?: string;
  writer: string;
  proof?: string;
}

export interface Fragment {
  /** The file it came from, for messages. */
  file: string;
  writer: string;
  read: string[];
  elements: Array<{ id: string; kind?: ElementKind; facts: Record<string, Value>; source?: string; at: string }>;
  relations: Array<Omit<Relation, "writer"> & { at: string }>;
  states: Array<Omit<State, "writer"> & { at: string }>;
  overrides: Array<{ fact: string; why: string }>;
  words: Array<Words & { of: string; at: string }>;
}

/** A part in words for a reader, written by a person: one line for a technical reader, the context in plain words, the whole technical account. */
export interface Words {
  brief?: string;
  explain?: string;
  details?: string;
}

export interface SystemModel {
  elements: Map<string, Element>;
  relations: Relation[];
  states: State[];
  /** Each relation's words for a reader, by "from -> to": the hand fragment's `words`. */
  words?: Map<string, Words>;
  fragments: Array<{ file: string; writer: string; read: string[] }>;
}

export class SystemModelError extends Error {}

type Dict = Record<string, unknown>;

function dict(value: unknown, at: string, allowed?: readonly string[]): Dict {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SystemModelError(`${at}: expected a mapping`);
  if (allowed) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) throw new SystemModelError(`${at}: unknown key "${key}". Known keys: ${allowed.join(", ")}`);
    }
  }
  return value as Dict;
}

function text(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new SystemModelError(`${at}: expected text`);
  return value;
}

function optionalText(value: unknown, at: string): string | undefined {
  return value === undefined || value === null ? undefined : text(value, at);
}

function list(value: unknown, at: string): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new SystemModelError(`${at}: expected a list`);
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], at: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new SystemModelError(`${at}: expected one of ${allowed.join(", ")}, got ${JSON.stringify(value)}`);
  }
  return value as T;
}

function value(raw: unknown, at: string): Value {
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") return raw;
  if (Array.isArray(raw) && raw.every((item) => typeof item === "string")) return raw as string[];
  throw new SystemModelError(`${at}: expected text, a number, true or false, or a list of text`);
}

const ID = /^[a-z0-9][a-z0-9._-]*$/;
function id(raw: unknown, at: string): string {
  const s = text(raw, at);
  if (!ID.test(s)) throw new SystemModelError(`${at}: "${s}" is not an id: lower-case letters, digits, dots, dashes and underscores`);
  return s;
}

/** "proxy -> api" for a relation's state; an id otherwise. */
export function relationKey(from: string, to: string): string {
  return `${from} -> ${to}`;
}

/** Reads one fragment from YAML, checking its shape. Throws `SystemModelError` saying where it is wrong. */
export function parseFragment(source: string, file: string): Fragment {
  let raw: unknown;
  try {
    raw = parse(source);
  } catch (error) {
    throw new SystemModelError(`${file}: not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const d = dict(raw, file, ["writer", "read", "elements", "relations", "states", "overrides", "words"]);
  const writer = text(d.writer, `${file}: writer`);
  const read = list(d.read, `${file}: read`).map((r, i) => text(r, `${file}: read[${i}]`));

  const elements = list(d.elements, `${file}: elements`).map((e, i) => {
    const at = `${file}: elements[${i}]`;
    const ed = dict(e, at);
    const facts: Record<string, Value> = {};
    for (const [key, raw] of Object.entries(ed)) {
      if (key === "id" || key === "kind" || key === "source") continue;
      facts[key] = value(raw, `${at}.${key}`);
    }
    return {
      id: id(ed.id, `${at}.id`),
      ...(ed.kind === undefined ? {} : { kind: oneOf(ed.kind, ELEMENT_KINDS, `${at}.kind`) }),
      facts,
      ...(ed.source === undefined ? {} : { source: text(ed.source, `${at}.source`) }),
      at,
    };
  });

  const relations = list(d.relations, `${file}: relations`).map((r, i) => {
    const at = `${file}: relations[${i}]`;
    const rd = dict(r, at, ["from", "to", "kind", "source", "label"]);
    return {
      from: id(rd.from, `${at}.from`),
      to: id(rd.to, `${at}.to`),
      kind: oneOf(rd.kind, RELATION_KINDS, `${at}.kind`),
      ...(rd.source === undefined ? {} : { source: text(rd.source, `${at}.source`) }),
      ...(rd.label === undefined ? {} : { label: text(rd.label, `${at}.label`) }),
      at,
    };
  });

  const states = list(d.states, `${file}: states`).map((s, i) => {
    const at = `${file}: states[${i}]`;
    const sd = dict(s, at, ["of", "is", "note", "proof"]);
    const note = optionalText(sd.note, `${at}.note`);
    const proof = optionalText(sd.proof, `${at}.proof`);
    return { of: text(sd.of, `${at}.of`).trim().replace(/\s+/g, " "), is: text(sd.is, `${at}.is`), ...(note ? { note } : {}), ...(proof ? { proof } : {}), at };
  });

  const overrides = list(d.overrides, `${file}: overrides`).map((o, i) => {
    const at = `${file}: overrides[${i}]`;
    const od = dict(o, at, ["fact", "why"]);
    return { fact: text(od.fact, `${at}.fact`), why: text(od.why, `${at}.why`) };
  });
  if (overrides.length > 0 && writer !== "hand") throw new SystemModelError(`${file}: only the hand fragment may override another writer's facts`);

  const words = list(d.words, `${file}: words`).map((w, i) => {
    const at = `${file}: words[${i}]`;
    const wd = dict(w, at, ["of", "brief", "explain", "details"]);
    const brief = optionalText(wd.brief, `${at}.brief`);
    const explain = optionalText(wd.explain, `${at}.explain`);
    const details = optionalText(wd.details, `${at}.details`);
    return { of: text(wd.of, `${at}.of`).trim().replace(/\s+/g, " "), ...(brief ? { brief } : {}), ...(explain ? { explain } : {}), ...(details ? { details } : {}), at };
  });
  if (words.length > 0 && writer !== "hand") throw new SystemModelError(`${file}: only the hand fragment gives words for a reader`);

  return { file, writer, read, elements, relations, states, overrides, words };
}

const HAND = "hand";
const same = (a: Value, b: Value): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Merges fragments into one model. Elements join by id. A fact two writers give
 * differently is an error, unless the hand fragment overrides it, saying why; a
 * relation or a state given twice the same way is kept once.
 */
export function mergeFragments(fragments: Fragment[]): SystemModel {
  const writers = new Map<string, string>();
  for (const f of fragments) {
    const other = writers.get(f.writer);
    if (other) throw new SystemModelError(`${f.file}: writer "${f.writer}" also wrote ${other}; each writer has one fragment`);
    writers.set(f.writer, f.file);
  }
  const overridden = new Map<string, string>();
  for (const f of fragments) for (const o of f.overrides) overridden.set(o.fact, o.why);

  const elements = new Map<string, Element>();
  // What kind of thing each element is. Where writers disagree, the hand fragment may override it
  // (`<id>.kind`): an emulator is a service to Compose and an outside system on a picture.
  // The element is declared by an extractor where one saw it: it exists because something read it.
  type Claim = { kind: ElementKind; at: string; writer: string; source?: string };
  const claims = new Map<string, Claim[]>();
  for (const f of fragments) {
    for (const e of f.elements) {
      if (e.kind) claims.set(e.id, [...(claims.get(e.id) ?? []), { kind: e.kind, at: e.at, writer: f.writer, ...(e.source ? { source: e.source } : {}) }]);
    }
  }
  const kinds = new Map<string, { kind: ElementKind; declared: Claim; kindBy: string }>();
  for (const [elementId, all] of claims) {
    const declared = all.find((c) => c.writer !== HAND) ?? (all[0] as Claim);
    const differ = all.find((c) => c.kind !== declared.kind);
    if (!differ) {
      kinds.set(elementId, { kind: declared.kind, declared, kindBy: declared.writer });
      continue;
    }
    const hand = all.find((c) => c.writer === HAND);
    if (!overridden.has(`${elementId}.kind`) || !hand) {
      throw new SystemModelError(`${differ.at}: "${elementId}" is a ${differ.kind} here and a ${declared.kind} in ${declared.at}. Correct one, or override ${elementId}.kind in the hand fragment, saying why`);
    }
    kinds.set(elementId, { kind: hand.kind, declared, kindBy: HAND });
  }
  for (const f of fragments) {
    for (const e of f.elements) {
      const known = kinds.get(e.id);
      if (!known) throw new SystemModelError(`${e.at}: no fragment says what kind of thing "${e.id}" is`);
      const declared = { writer: known.declared.writer, ...(known.declared.source ? { source: known.declared.source } : {}) };
      const element = elements.get(e.id) ?? { id: e.id, kind: known.kind, declared, ...(known.kindBy !== declared.writer ? { kindBy: known.kindBy } : {}), facts: {} };
      for (const [key, v] of Object.entries(e.facts)) {
        const fact: Fact = { value: v, writer: f.writer, ...(e.source ? { source: e.source } : {}) };
        const earlier = element.facts[key];
        if (!earlier || same(earlier.value, v)) {
          // The same fact from a person and an extractor is the extractor's: it is read, not given.
          if (!earlier || (earlier.writer === HAND && f.writer !== HAND)) element.facts[key] = fact;
          continue;
        }
        const name = `${e.id}.${key}`;
        if (!overridden.has(name)) {
          throw new SystemModelError(`${e.at}: ${name} is ${JSON.stringify(v)} here and ${JSON.stringify(earlier.value)} from ${earlier.writer}. Correct one, or override it in the hand fragment, saying why`);
        }
        if (f.writer === "hand") element.facts[key] = fact;
      }
      elements.set(e.id, element);
    }
  }
  for (const element of elements.values()) checkElement(element);

  const relations: Relation[] = [];
  for (const f of fragments) {
    for (const r of f.relations) {
      for (const end of [r.from, r.to]) if (!elements.has(end)) throw new SystemModelError(`${r.at}: no element "${end}"`);
      const twin = relations.find((x) => x.from === r.from && x.to === r.to && x.kind === r.kind);
      if (twin) {
        if (r.label && twin.label && r.label !== twin.label) throw new SystemModelError(`${r.at}: ${relationKey(r.from, r.to)} is labelled "${r.label}" here and "${twin.label}" by ${twin.writer}`);
        if (twin.writer === HAND && f.writer !== HAND) {
          twin.writer = f.writer;
          if (r.source) twin.source = r.source;
          else delete twin.source;
        }
        if (!twin.label && r.label) twin.label = r.label;
        continue;
      }
      const { at: _at, ...rest } = r;
      relations.push({ ...rest, writer: f.writer });
    }
  }

  const states: State[] = [];
  for (const f of fragments) {
    for (const s of f.states) {
      const scale = stateScale(s.of, elements, relations);
      if (!scale) throw new SystemModelError(`${s.at}: "${s.of}" is neither an element nor a relation of the model`);
      if (!scale.states.includes(s.is)) throw new SystemModelError(`${s.at}: a ${scale.kind}'s state is one of ${scale.states.join(", ")}; got "${s.is}"`);
      const twin = states.find((x) => x.of === s.of);
      if (twin) {
        if (twin.is === s.is && twin.note === s.note) {
          if (twin.writer === HAND && f.writer !== HAND) {
            twin.writer = f.writer;
            if (s.proof) twin.proof = s.proof;
          }
          continue;
        }
        if (!overridden.has(`${s.of}.state`)) throw new SystemModelError(`${s.at}: ${s.of} is "${s.is}" here and "${twin.is}" from ${twin.writer}`);
        if (f.writer !== "hand") continue;
        states.splice(states.indexOf(twin), 1);
      }
      const { at: _at, ...rest } = s;
      states.push({ ...rest, writer: f.writer });
    }
  }

  // A relation's words for a reader, by "from -> to"; an element's are its own properties.
  const words = new Map<string, Words>();
  for (const f of fragments) {
    for (const w of f.words) {
      const m = /^(\S+) -> (\S+)$/.exec(w.of);
      if (!m || !relations.some((r) => r.from === m[1] && r.to === m[2])) {
        throw new SystemModelError(`${w.at}: "${w.of}" is not a relation of the model${elements.has(w.of) ? `: an element's words are its own brief, explain and details` : ""}`);
      }
      if (words.has(w.of)) throw new SystemModelError(`${w.at}: ${w.of} has words twice`);
      const { of, at: _at, ...text } = w;
      words.set(of, text);
    }
  }

  // The model's order is a picture's order, and layout follows it: it must not depend on which writer gave a fact.
  // Elements go in the hand fragment's order, where a person put them, then in the order extractors found the rest;
  // relations follow their ends' order.
  const handOrder = fragments.filter((f) => f.writer === HAND).flatMap((f) => f.elements.map((e) => e.id));
  const rank = new Map<string, number>();
  for (const elementId of [...handOrder, ...elements.keys()]) if (!rank.has(elementId)) rank.set(elementId, rank.size);
  const ordered = new Map([...elements.entries()].sort(([a], [b]) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0)));
  const at = (elementId: string): number => rank.get(elementId) ?? 0;
  relations.sort((a, b) => at(a.from) - at(b.from) || at(a.to) - at(b.to) || RELATION_KINDS.indexOf(a.kind) - RELATION_KINDS.indexOf(b.kind));
  return { elements: ordered, relations, states, words, fragments: fragments.map(({ file, writer, read }) => ({ file, writer, read })) };
}

function checkElement(e: Element): void {
  const at = `element "${e.id}"`;
  const type = e.facts.type?.value;
  if (e.kind !== "service" && type !== undefined) oneOf(type, TYPES[e.kind], `${at}.type`);
  if (e.kind === "service") {
    if (type !== undefined) throw new SystemModelError(`${at}: a service has no type; "runs" says how it runs`);
    const runs = e.facts.runs?.value;
    if (runs !== undefined) oneOf(runs, RUNS, `${at}.runs`);
  }
  const off = e.facts.off?.value;
  if (off !== undefined && typeof off !== "boolean") throw new SystemModelError(`${at}.off: expected true or false`);
  const env = e.facts.env?.value;
  if (env !== undefined) oneOf(env, ENVIRONMENTS, `${at}.env`);
}

function stateScale(of: string, elements: Map<string, Element>, relations: Relation[]): { kind: string; states: readonly string[] } | undefined {
  const element = elements.get(of);
  if (element) return { kind: element.kind, states: STATES[element.kind] };
  const m = /^(\S+) -> (\S+)$/.exec(of);
  if (m && relations.some((r) => r.from === m[1] && r.to === m[2])) return { kind: "connection", states: STATES.connection };
  return undefined;
}

// ---------- reading the merged model ----------

export function fact(e: Element, key: string): Value | undefined {
  return e.facts[key]?.value;
}

export function textFact(e: Element, key: string): string | undefined {
  const v = fact(e, key);
  return typeof v === "string" ? v : undefined;
}

/** The element an element sits in, if any. */
export function parentOf(model: SystemModel, e: Element): Element | undefined {
  const inside = textFact(e, "in");
  return inside === undefined ? undefined : model.elements.get(inside);
}

/** The elements that sit directly in `e`, in model order. */
export function childrenOf(model: SystemModel, e: Element): Element[] {
  return [...model.elements.values()].filter((c) => textFact(c, "in") === e.id);
}

/** `e` and everything inside it, at any depth. */
export function subtree(model: SystemModel, e: Element): Element[] {
  return [e, ...childrenOf(model, e).flatMap((c) => subtree(model, c))];
}

export function stateOf(model: SystemModel, of: string): State | undefined {
  return model.states.find((s) => s.of === of);
}

/** Checks that every `in` points at an element and that nothing sits inside itself. */
export function checkContainment(model: SystemModel): void {
  for (const e of model.elements.values()) {
    const inside = textFact(e, "in");
    if (inside === undefined) continue;
    if (!model.elements.has(inside)) throw new SystemModelError(`element "${e.id}".in: no element "${inside}"`);
    const seen = new Set([e.id]);
    for (let p = parentOf(model, e); p; p = parentOf(model, p)) {
      if (seen.has(p.id)) throw new SystemModelError(`element "${e.id}" sits inside itself, through "${p.id}"`);
      seen.add(p.id);
    }
  }
}

/** Reads and merges a project's fragments, given as file name and text. */
export function loadModel(files: Array<{ file: string; text: string }>): SystemModel {
  const model = mergeFragments(files.map(({ file, text: t }) => parseFragment(t, file)));
  checkContainment(model);
  return model;
}

/** The host an element runs on: itself if it is one, else the nearest host that holds it. */
export function hostOf(model: SystemModel, e: Element): Element | undefined {
  for (let at: Element | undefined = e; at; at = parentOf(model, at)) if (at.kind === "host") return at;
  return undefined;
}

/**
 * An element's state's step, and whether a rehearsal host held it back from the real step. A host
 * running the suite is real when it is a production or development host, proved when it is a
 * rehearsal or a temporary one. Undefined for an element with no state, and for a connection.
 */
export function stepOf(model: SystemModel, id: string): { step: Step; capped: boolean } | undefined {
  const e = model.elements.get(id);
  const s = e ? stateOf(model, id) : undefined;
  if (!e || !s) return undefined;
  let step = STEP_OF[e.kind][s.is] ?? "proved";
  if (e.kind === "host" && s.is === "running the suite") {
    const type = textFact(e, "type");
    step = type === "production" || type === "development" ? "real" : "proved";
  }
  const onRehearsal = textFact(hostOf(model, e) ?? e, "type") === "rehearsal" && hostOf(model, e) !== undefined;
  if (step === "real" && onRehearsal) return { step: "proved", capped: true };
  return { step, capped: false };
}
