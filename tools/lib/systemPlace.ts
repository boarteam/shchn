import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { type Document, isMap, parse, parseDocument } from "yaml";
import { relationKey, stateOf, textFact } from "../../src/core/system/model";
import { checkPlacement, containerOf } from "../../src/core/system/placement";
import { TOP, parseView, selectView, titleOf } from "../../src/core/system/view";
import { fail } from "./cli";
import { dataFor } from "./systemPin";
import { type Project, loadProject, viewOf } from "./systemProject";

// Where each box of a picture goes is decided once, by Claude or a person, and kept
// in the view (`layout.columns`). This is the one step of drawing a picture that
// takes judgement, and it is taken only when the picture gains or loses a box.
//
//   npm run system -- place <project> <view>
//       the brief: the rules, read from docs/nestjs-visualizations.md ("Placing the
//       boxes") and never copied, the boxes the picture shows, the lines it draws, the
//       placement it has now, and the shape of the answer
//   npm run system -- place <project> <view> --write <file>
//       checks the answer (a `layout:` block) against the picture and writes it into
//       the view, keeping the rest of the file and its comments

/** Writes a document back as it was written: no folded lines, no padding inside brackets. */
export const KEEP = { lineWidth: 0, flowCollectionPadding: false } as const;

const RULES = new URL("../../docs/nestjs-visualizations.md", import.meta.url);
const HEADING = "#### Placing the boxes";

/** The rules section: its heading, what it says, and its numbered list, which ends it. */
export function placingRules(text: string = readFileSync(RULES, "utf8")): string {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === HEADING);
  if (start < 0) throw new Error(`docs/nestjs-visualizations.md has no "${HEADING}" section`);
  const out: string[] = [];
  let inList = false;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,4} /.test(line)) break;
    if (/^\d+\. /.test(line)) inList = true;
    else if (inList && line.trim() !== "" && !/^\s/.test(line)) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

const cell = (s: string): string => s.replace(/\|/g, "\\|");

/** The `layout:` block of a view's file, as it is written there, comments and all. */
export function layoutBlock(text: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^layout:/.test(l));
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && /^\S/.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join("\n").trimEnd();
}

export function placementBrief(project: Project, viewId: string, command = "npm run system -- place"): string {
  const view = viewOf(project, viewId);
  const model = dataFor(project, view).model;
  const selection = selectView(model, view);
  const shown = new Map(selection.elements.map((e) => [e.id, e]));
  const rows = selection.elements.map((e) => {
    const s = stateOf(model, e.id);
    const kind = [e.kind, textFact(e, "type") ?? textFact(e, "runs"), model.elements.get(e.id)?.facts.off?.value === true ? "off" : undefined].filter(Boolean).join(", ");
    const container = containerOf(e, shown);
    return `| ${e.id} | ${cell(titleOf(view, e) ?? "")} | ${kind} | ${container === TOP ? "(the top level)" : container} | ${cell(s ? s.is + (s.note ? `; ${s.note}` : "") : "")} |`;
  });
  const lines = selection.relations.map((r) => {
    const s = stateOf(model, relationKey(r.from, r.to));
    return `- ${r.from} ${r.kind} ${r.to}${s ? ` (${s.is})` : ""}`;
  });
  const current = view.layout.columns ? layoutBlock(readFileSync(project.viewFiles.get(view.id) as string, "utf8")) : undefined;
  return [
    `# Place the boxes of the picture "${view.id}"`,
    "",
    `Goal: ${view.goal}`,
    "",
    `Title: ${view.frame.title}`,
    "",
    ...view.frame.summary.map((s) => `- ${s}`),
    "",
    "## The rules",
    "",
    "From shchn's docs/nestjs-visualizations.md, \"Placing the boxes\":",
    "",
    placingRules(),
    "",
    "## The boxes on the picture",
    "",
    "| id | title | kind | sits in | state |",
    "|---|---|---|---|---|",
    ...rows,
    "",
    "## The lines it draws",
    "",
    ...lines,
    "",
    "## Where they go now",
    "",
    current ? "```yaml\n" + current.trim() + "\n```" : "Nowhere yet: a layout engine draws a first draft until a placement is written.",
    "",
    "## The answer",
    "",
    "A `layout:` block, in YAML, and nothing else:",
    "",
    "```yaml",
    "layout:",
    `  direction: ${view.layout.direction}`,
    "  columns:",
    "    <container>: [[<id>, ...], [<id>, ...]]   # its columns, left to right, each top to bottom",
    "  below: { <id>: <the id it hangs from> }      # a box set apart from the flow, if any",
    "  level: { <id>: <the id it sits level with> }  # a box whose column moves so that it is level with what calls it, if any",
    "```",
    "",
    `Every box on the picture goes exactly once into a column of the container it sits in ("sits in" above); a zone is a box of its host; a container that holds one box needs no entry; the top level is \`${TOP}\` when it holds more than one box. A box under \`below\` is in no column. Then: \`${command} <project> ${view.id} --write <file>\`.`,
    "",
  ].join("\n");
}

/** Checks a placement and writes it into the view's file. Returns the errors; nothing is written when there are any. */
export function writePlacement(project: Project, viewId: string, answer: string): string[] {
  const view = viewOf(project, viewId);
  const file = project.viewFiles.get(view.id) as string;
  let raw: unknown;
  try {
    raw = parse(answer);
  } catch (error) {
    return [`the answer is not YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const block = typeof raw === "object" && raw !== null && "layout" in raw ? (raw as { layout: unknown }).layout : raw;
  if (typeof block !== "object" || block === null || Array.isArray(block)) return ["the answer is not a `layout:` block"];

  const doc: Document = parseDocument(readFileSync(file, "utf8"));
  const answerDoc = parseDocument(answer);
  const node = isMap(answerDoc.contents) && answerDoc.contents.has("layout") ? answerDoc.contents.get("layout", true) : answerDoc.contents;
  doc.set("layout", node);
  const text = doc.toString(KEEP);
  let next;
  try {
    next = parseView(text, file, project.config.defaults);
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  const errors = checkPlacement(dataFor(project, next).model, next);
  if (!next.layout.columns) errors.push("the answer has no `columns`");
  if (errors.length > 0) return errors;
  writeFileSync(file, text);
  return [];
}

export function placeCommand(args: string[]): void {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { write: { type: "string" } } });
  const [root, viewId] = positionals;
  if (!root || !viewId) fail("Usage: npm run system -- place <project> <view> [--write <file>]");
  const project = loadProject(root);
  if (!values.write) {
    process.stdout.write(placementBrief(project, viewId));
    return;
  }
  const errors = writePlacement(project, viewId, readFileSync(values.write, "utf8"));
  if (errors.length > 0) fail(`Not written:\n${errors.map((e) => `  ${e}`).join("\n")}`);
  process.stderr.write(`Wrote the placement into ${project.viewFiles.get(viewId)}\n`);
}
