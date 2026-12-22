import { Document, Scalar, isMap, isScalar, isSeq } from "yaml";
import type { ElementKind, RelationKind, Value } from "../../../src/core/system/model";

// What an extractor hands back: one fragment of the system model, in the format
// src/core/system/model.ts reads, and notes on what it read and could not use.
// An extractor is a pure function of what was read (a command's output, a file's
// text), so the tests feed it fixtures; systemExtract.ts does the reading, runs
// the commands and writes the file.

/** An element as written: id and kind, then its facts, then where it was read. */
export type ExtractedElement = { id: string; kind: ElementKind } & Record<string, Value>;

export interface ExtractedRelation {
  from: string;
  to: string;
  kind: RelationKind;
  source: string;
  label?: string;
}

/** A state an extractor read, with what proves it: never stronger than its proof. */
export interface ExtractedState {
  of: string;
  is: string;
  proof: string;
}

export interface ExtractedFragment {
  /** The extractor's name, which is also its file's: model/<writer>.yaml. */
  writer: string;
  read: string[];
  elements: ExtractedElement[];
  relations: ExtractedRelation[];
  /** Only an extractor that reads a state from where it is kept writes these. */
  states?: ExtractedState[];
}

export interface Extraction {
  fragment: ExtractedFragment;
  /** What was read and left out, and why: printed, never written. */
  notes: string[];
}

/** What may name an element: the rule of id() in model.ts, which reads it back. */
export const ID = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * The fragment as the YAML file its extractor rewrites on every run. Elements are
 * blocks, one fact a line; relations are one line each, as in a hand fragment.
 */
export function fragmentYaml(fragment: ExtractedFragment): string {
  const { writer, read, elements, relations, states } = fragment;
  const doc = new Document({ writer, read, ...(elements.length > 0 ? { elements } : {}), relations, ...(states && states.length > 0 ? { states } : {}) });
  doc.commentBefore = [
    ` Written by \`npm run system -- extract\` in shchn (its ${writer} extractor) from the files under`,
    " `read`. Do not edit it by hand: the next run writes it again. A fact to correct goes in the",
    " hand fragment, under overrides, with the reason.",
  ].join("\n");
  for (const key of ["elements", "relations", "states"]) {
    const list = doc.get(key, true);
    if (!isSeq(list)) continue;
    for (const item of list.items) {
      if (!isMap(item)) continue;
      if (key !== "elements") item.flow = true;
      // A list of values (an element's ports) on one line, each quoted: to a YAML 1.1
      // reader an unquoted 8443:8443 is a number in base 60
      for (const pair of item.items) {
        if (!isSeq(pair.value)) continue;
        pair.value.flow = true;
        for (const v of pair.value.items) if (isScalar(v) && typeof v.value === "string") v.type = Scalar.QUOTE_DOUBLE;
      }
    }
  }
  return doc.toString({ lineWidth: 0 });
}
