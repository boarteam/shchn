import { parse } from "yaml";
import { RELATION_KINDS, type RelationKind, SystemModelError, type Value } from "../../../src/core/system/model";
import { type ExtractedElement, type ExtractedRelation, type Extraction, ID } from "./fragment";

// The marks extractor: facts a person wrote beside the code they describe, in a comment
// that starts with `shchn:`, read back from the files config.yaml lists. The comment
// sits inside the code it describes (an Apache section, a PHP loader, a Compose service),
// so it moves with that code, goes when the code goes, and is reviewed with it. It is
// still a person's words, not a reading of what the code does; the extractor proves only
// that the code carrying them is in the repository, at the commit read.
//
// A mark is YAML, in either of two forms, after any comment leader (#, ;, //, /*, *, --):
//
//   # shchn:                               # a block: every following comment line
//   #   id: origin-guard                   # indented deeper than `shchn:` is part of it
//   #   kind: service
//   #   title: Only the edge
//   #   calls: [app]                       # a relation kind names the ids it points at
//
//   // shchn: { id: cart, calls: [{ to: db, label: orders }] }   # one line
//
// Every key but the relation kinds is a fact of the element; `source` is the file's own.
// The word that starts a mark is `shchn` unless the project names another (`marker`),
// such as `diagram`, so that the code reads as what it is for rather than which tool
// reads it.

export interface MarkedFile {
  /** The path the facts are written as read from: `file` in the project, `from:file` in another repository. */
  source: string;
  text: string;
}

export interface Mark {
  line: number;
  mapping: Record<string, unknown>;
}

export const MARKER = "shchn";
/** What may start a mark: a word, so that it reads as plain text in any comment. */
export const MARKER_WORD = /^[a-z][a-z0-9_-]*$/i;
const RELATION_KEYS = new Set<string>(RELATION_KINDS);

const leader = (marker: string): RegExp => new RegExp(`^(\\s*(?:#|;|\\/\\/|\\/\\*+|\\*|--)\\s*)${marker}:(.*)$`);

/** The marks in a file's text, each with the line it starts on (from 1). */
export function findMarks(text: string, file: string, marker = MARKER): Mark[] {
  if (!MARKER_WORD.test(marker)) throw new SystemModelError(`"${marker}" cannot start a mark: a word, such as diagram`);
  const LEADER = leader(marker);
  const lines = text.split(/\r?\n/);
  const marks: Mark[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = LEADER.exec(lines[i] ?? "");
    if (!match) continue;
    const before = match[1] ?? "";
    const rest = (match[2] ?? "").replace(/\s*(\*\/|-->)\s*$/, "").trim();
    const at = `${file}:${i + 1}`;
    if (rest !== "") {
      marks.push({ line: i + 1, mapping: mappingOf(rest, at, marker) });
      continue;
    }
    // The block: comment lines with the same leader, indented deeper than `shchn:` itself
    const lead = before.trimEnd();
    const depth = before.length - lead.length;
    const block: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const line = lines[j] ?? "";
      if (!line.startsWith(lead)) break;
      const body = line.slice(lead.length);
      const indent = body.length - body.trimStart().length;
      if (body.trim() === "" || indent <= depth) break;
      block.push(body);
    }
    if (block.length === 0) throw new SystemModelError(`${at}: a mark with nothing under it. Indent its lines under \`${marker}:\`, or write it on one line: ${marker}: { id: ... }`);
    const margin = Math.min(...block.map((b) => b.length - b.trimStart().length));
    marks.push({ line: i + 1, mapping: mappingOf(block.map((b) => b.slice(margin)).join("\n"), at, marker) });
    i = j - 1;
  }
  return marks;
}

function mappingOf(yaml: string, at: string, marker: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = parse(yaml);
  } catch (error) {
    throw new SystemModelError(`${at}: the mark is not YAML: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SystemModelError(`${at}: a mark is a mapping, such as ${marker}: { id: cart, kind: service }`);
  return value as Record<string, unknown>;
}

/** The fragment the marks in these files make: an element per mark, and the relations each names. */
export function marksFragment(files: MarkedFile[], marker = MARKER): Extraction {
  const elements: ExtractedElement[] = [];
  const relations: ExtractedRelation[] = [];
  const notes: string[] = [];
  const seen = new Map<string, string>();
  for (const { source, text } of files) {
    const marks = findMarks(text, source, marker);
    if (marks.length === 0) notes.push(`${source}: no mark in it`);
    for (const { line, mapping } of marks) {
      const at = `${source}:${line}`;
      const id = mapping.id;
      if (typeof id !== "string" || !ID.test(id)) throw new SystemModelError(`${at}: a mark needs an id: lowercase letters, digits, dots, dashes`);
      const twin = seen.get(id);
      if (twin) throw new SystemModelError(`${at}: ${id} is marked already, at ${twin}. One mark per element`);
      seen.set(id, at);
      if (mapping.source !== undefined) throw new SystemModelError(`${at}: a mark has no source: it is the file it is written in`);
      const element = { id } as ExtractedElement;
      for (const [key, raw] of Object.entries(mapping)) {
        if (key === "id") continue;
        if (RELATION_KEYS.has(key)) relations.push(...relationsOf(id, key as RelationKind, raw, source, `${at}: ${key}`));
        else element[key] = raw as Value;
      }
      element.source = source;
      elements.push(element);
    }
  }
  return { fragment: { writer: "marks", read: files.map((f) => f.source), elements, relations }, notes };
}

function relationsOf(from: string, kind: RelationKind, raw: unknown, source: string, at: string): ExtractedRelation[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((item, i) => {
    const where = `${at}[${i}]`;
    if (typeof item === "string") {
      if (!ID.test(item)) throw new SystemModelError(`${where}: "${item}" is not an id`);
      return { from, to: item, kind, source };
    }
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      const { to, label, ...rest } = item as Record<string, unknown>;
      if (Object.keys(rest).length > 0) throw new SystemModelError(`${where}: unknown key "${Object.keys(rest)[0]}". Known keys: to, label`);
      if (typeof to !== "string" || !ID.test(to)) throw new SystemModelError(`${where}: expected to: the id it ${kind}`);
      if (label !== undefined && (typeof label !== "string" || label.trim() === "")) throw new SystemModelError(`${where}: expected label: text`);
      return { from, to, kind, source, ...(label === undefined ? {} : { label }) };
    }
    throw new SystemModelError(`${where}: expected an id, or { to: id, label: text }`);
  });
}
