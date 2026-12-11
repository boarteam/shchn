import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { Document, parse } from "yaml";
import { SystemModelError, parseFragment } from "../../src/core/system/model";
import { type PlanData, parsePlan } from "../../src/core/system/plan";
import { fail } from "./cli";
import { composeFragment, parseEnvFile } from "./extract/compose";
import { type ExtractedElement, type Extraction, fragmentYaml } from "./extract/fragment";
import { type PlanSettings, planFromMarkdown, planYaml } from "./extract/plan";
import { proxyFragment } from "./extract/proxy";
import { pinDoneViews } from "./systemPin";
import { type ProjectConfig, loadProject, readConfig } from "./systemProject";
import { SELF, type Source, lastChange, sourceAt } from "./systemSources";

// `npm run system -- extract <project> [<name>]...`: runs the extractors that the
// project's .shchn/config.yaml lists under `extract:` (or only those named), each
// writing its whole fragment, .shchn/model/<name>.yaml, again; the plan extractor
// writes .shchn/plans/<id>.yaml for each plan it lists; and the evidence in
// .shchn/evidence/ becomes model/evidence.yaml. Then it loads the whole model, so
// that a fact an extractor now gives differently from another fragment is reported at
// once, not when a picture is next drawn, and pins every report whose phase is done.
//
//   extract:
//     compose:
//       file: deploy/compose.yml        # relative to the project's root
//       env: [deploy/versions.env]      # optional: only to name the images
//     proxy:
//       file: deploy/proxy/default.conf.template
//       service: proxy                  # the service the configuration is the proxy of
//       env: { WEB_HOST: web }          # optional: the template's placeholders
//     plan:
//       installation:                   # the plan's id, which a report's view names
//         file: docs/installation-plan.md
//         from: plans                   # optional: a repository local.yaml names; the project's own by default
//         size: Days                    # optional: the size table's column (id: "#", part: Part, size: Size)
//         names: plan                   # optional: name the plan, its groups and phases in its own words
//
// `npm run system -- capture <project> [<name>]...` reads what no file holds, by
// running the commands config.yaml lists under `capture:`, and keeps each answer as
// evidence, .shchn/evidence/<name>.yaml, committed like any source:
//
//   capture:
//     laptop-os:
//       run: uname -s                   # run by the shell, in the project's root
//       element: laptop                 # the fact the answer is
//       fact: os
//       values: { Darwin: macos, Linux: linux }   # optional: the answer's value in the model
//
// An extractor reads; the only program it runs is `docker compose config`, which
// prints the file Docker would run and starts nothing. A capture runs what config.yaml
// says, and only when asked to.

type Settings = Record<string, unknown>;

/** An extractor of the model: the files it reads (for a pin and a read at a commit), and how it reads them. */
export interface ModelExtractor {
  inputs(settings: Settings, at: string): string[];
  run(root: string, settings: Settings, at: string): Extraction;
}

export const EXTRACTORS: Record<string, ModelExtractor> = {
  compose: { inputs: composeInputs, run: extractCompose },
  proxy: { inputs: (s, at) => [path(s.file, `${at}.file`)], run: extractProxy },
};
/** Not a fragment's writer: the plan extractor writes plans, and the evidence one reads the captures. */
export const PLAN = "plan";
export const EVIDENCE = "evidence";

const USAGE = "Usage: npm run system -- extract <project> [<name>]...";
const CONFIG = ".shchn/config.yaml";

export async function extractCommand(args: string[]): Promise<void> {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [root, ...named] = positionals;
  if (!root) fail(USAGE);
  const config = readConfig(root);
  const listed = Object.keys(config.extract);
  const hasEvidence = evidenceFiles(root).length > 0;
  if (listed.length === 0 && !hasEvidence) fail(`${join(root, CONFIG)} lists no extractors under extract:. ${USAGE}`);
  for (const name of named) if (!listed.includes(name) && name !== EVIDENCE) fail(`${join(root, CONFIG)} has no extractor "${name}" under extract:. It has: ${listed.join(", ")}`);

  const written: Array<{ name: string; extraction: Extraction }> = [];
  const runs = named.length > 0 ? named : [...listed, ...(hasEvidence ? [EVIDENCE] : [])];
  for (const name of runs) {
    const at = `${CONFIG}: extract.${name}`;
    if (name === PLAN) {
      for (const [id, plan] of Object.entries(extractPlans(root, config))) {
        const file = writePlan(root, plan.plan);
        process.stdout.write(`plan ${id}: ${plan.plan.phases.length} phases written to ${file}\n`);
        for (const note of plan.notes) process.stderr.write(`  note: ${note}\n`);
      }
      continue;
    }
    const extraction = name === EVIDENCE ? evidenceExtraction(readEvidence(root)) : runExtractor(root, name, config.extract[name], at);
    const file = writeFragment(root, name, extraction);
    const { elements, relations } = extraction.fragment;
    process.stdout.write(`${name}: ${count(elements.length, "element")} and ${count(relations.length, "relation")} written to ${file}\n`);
    for (const note of extraction.notes) process.stderr.write(`  note: ${note}\n`);
    written.push({ name, extraction });
  }

  // A relation may end at an element another fragment gives; one that no fragment gives is noted here, and the merge below fails on it
  const ids = knownIds(root);
  for (const { name, extraction } of written) {
    for (const r of extraction.fragment.relations) {
      for (const end of [r.from, r.to]) if (!ids.has(end)) process.stderr.write(`  note: ${name}: ${r.from} -> ${r.to}: no fragment has an element "${end}"\n`);
    }
  }

  try {
    const project = loadProject(root);
    const { model } = project;
    process.stdout.write(`the model loads: ${count(model.elements.size, "element")} and ${count(model.relations.length, "relation")} from ${count(model.fragments.length, "fragment")}\n`);
    // A report pins itself when its phase lands: from then on it shows the sources as they were
    for (const line of pinDoneViews(project)) process.stdout.write(`${line}\n`);
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Runs one model extractor of the config on the files under `root`: the working tree, or a commit's. */
export function runExtractor(root: string, name: string, settings: unknown, at = `${CONFIG}: extract.${name}`): Extraction {
  const extractor = EXTRACTORS[name];
  if (!extractor) throw new SystemModelError(`${at}: shchn has no extractor "${name}". It has: ${[...Object.keys(EXTRACTORS), PLAN].join(", ")}`);
  return extractor.run(root, settingsOf(settings, at), at);
}

export function inputsOf(name: string, settings: unknown, at = `${CONFIG}: extract.${name}`): string[] {
  const extractor = EXTRACTORS[name];
  if (!extractor) throw new SystemModelError(`${at}: shchn has no extractor "${name}"`);
  return extractor.inputs(settingsOf(settings, at), at);
}

function settingsOf(settings: unknown, at: string): Settings {
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) throw new SystemModelError(`${at}: expected the extractor's settings, a mapping`);
  return settings as Settings;
}

/** Writes the fragment whole, checked by the reader first, so that a run that fails leaves the last good one. */
function writeFragment(root: string, name: string, extraction: Extraction): string {
  const text = fragmentYaml(extraction.fragment);
  parseFragment(text, `model/${name}.yaml`);
  return writeWhole(root, join("model", `${name}.yaml`), text);
}

function writeWhole(root: string, under: string, text: string): string {
  const path = join(root, ".shchn", under);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
  return join(".shchn", under);
}

/** The ids of the elements every fragment in the model's folder gives, as far as each can be read. */
function knownIds(root: string): Set<string> {
  const dir = join(root, ".shchn", "model");
  const ids = new Set<string>();
  for (const f of existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : []) {
    try {
      for (const e of parseFragment(readFileSync(join(dir, f), "utf8"), `model/${f}`).elements) ids.add(e.id);
    } catch {
      // the merge reports a fragment that cannot be read
    }
  }
  return ids;
}

// ---------- plans ----------

/** A plan's settings, with the source it is read from. */
export function planSettings(config: ProjectConfig, id: string): { from: string; file: string; settings: PlanSettings } {
  const at = `${CONFIG}: extract.${PLAN}.${id}`;
  const s = settingsOf(config.extract[PLAN]?.[id], at);
  only(s, at, ["file", "from", "id", "part", "size", "marks", "names", "phase", "stage", "sizes", "skip"]);
  if (s.skip !== undefined && !(Array.isArray(s.skip) && s.skip.every((x) => typeof x === "string" || typeof x === "number"))) throw new SystemModelError(`${at}.skip: expected a list of phase ids`);
  if (s.names !== undefined && s.names !== "plan") throw new SystemModelError(`${at}.names: expected plan, to name the plan in its own words; leave it out to write no names`);
  if (s.sizes !== undefined && s.sizes !== "equal") throw new SystemModelError(`${at}.sizes: expected equal, for a plan with no size per phase; leave it out to read the size table`);
  const from = s.from === undefined ? SELF : String(s.from);
  if (from !== SELF && !config.sources[from]) throw new SystemModelError(`${at}.from: "${from}" is not a source of .shchn/local.yaml (sources: ${Object.keys(config.sources).join(", ") || "none"})`);
  const file = path(s.file, `${at}.file (in config.yaml, or in local.yaml when its path must not be committed)`);
  const { file: _file, from: _from, ...settings } = s;
  if (Array.isArray(settings.skip)) settings.skip = settings.skip.map(String);
  return { from, file, settings: settings as PlanSettings };
}

export function sourceOf(root: string, config: ProjectConfig, name: string): Source {
  return sourceAt(name, name === SELF ? root : (config.sources[name] as string));
}

/** Each plan of the config, read from its source's working tree, with the commit that last changed it. */
function extractPlans(root: string, config: ProjectConfig): Record<string, { plan: PlanData; notes: string[] }> {
  const out: Record<string, { plan: PlanData; notes: string[] }> = {};
  for (const id of Object.keys(config.extract[PLAN] ?? {})) {
    const { from, file, settings } = planSettings(config, id);
    const source = sourceOf(root, config, from);
    const full = join(source.root, file);
    if (!existsSync(full)) throw new SystemModelError(`${CONFIG}: extract.${PLAN}.${id}: ${from === SELF ? full : `${file} of source ${from}`} does not exist`);
    const result = planFromMarkdown(readFileSync(full, "utf8"), id, settings);
    const change = lastChange(source, file);
    // The plan's path is not written when it is another repository's: local.yaml keeps it
    result.plan.read = [{ from, ...(change.commit ? { commit: change.commit } : {}), ...(from === SELF ? { file } : {}) }];
    if (change.dirty) result.notes.push(`plan ${id}: read with changes not yet committed; a pin needs them committed`);
    out[id] = result;
  }
  return out;
}

function writePlan(root: string, plan: PlanData): string {
  const text = planYaml(plan);
  parsePlan(text, `plans/${plan.id}.yaml`);
  return writeWhole(root, join("plans", `${plan.id}.yaml`), text);
}

// ---------- evidence: what a command answered, kept ----------

export interface Evidence {
  name: string;
  run: string;
  read: string;
  output: string;
  element: string;
  fact: string;
  value: string;
}

const evidenceFiles = (root: string): string[] => {
  const dir = join(root, ".shchn", "evidence");
  return existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort() : [];
};

export function parseEvidence(text: string, file: string): Evidence {
  const d = parse(text) as Record<string, unknown> | null;
  const field = (k: string): string => {
    const v = d?.[k];
    if (typeof v !== "string" && typeof v !== "number") throw new SystemModelError(`${file}: ${k}: expected text`);
    return String(v);
  };
  return { name: file.replace(/^.*\//, "").replace(/\.ya?ml$/, ""), run: field("run"), read: field("read"), output: field("output"), element: field("element"), fact: field("fact"), value: field("value") };
}

function readEvidence(root: string): Evidence[] {
  return evidenceFiles(root).map((f) => parseEvidence(readFileSync(join(root, ".shchn", "evidence", f), "utf8"), `evidence/${f}`));
}

/** The evidence as a fragment: each answer the fact it was captured for. */
export function evidenceExtraction(evidence: Evidence[]): Extraction {
  const byElement = new Map<string, ExtractedElement>();
  for (const e of evidence) {
    const element = byElement.get(e.element) ?? ({ id: e.element } as ExtractedElement);
    element[e.fact] = e.value;
    element.source = [element.source, `evidence/${e.name}.yaml`].filter(Boolean).join(", ");
    byElement.set(e.element, element);
  }
  return {
    fragment: { writer: EVIDENCE, read: evidence.map((e) => `evidence/${e.name}.yaml`), elements: [...byElement.values()], relations: [] },
    notes: [],
  };
}

export function evidenceYaml(e: Evidence): string {
  const doc = new Document({ run: e.run, read: e.read, output: e.output, element: e.element, fact: e.fact, value: e.value });
  doc.commentBefore = [
    " Captured by `npm run system -- capture` in shchn: what the command answered, on this day. It is a source",
    " like a committed file: a pinned picture reads it as its commit has it. Capture again to read it afresh.",
  ].join("\n");
  return doc.toString({ lineWidth: 0 });
}

export async function captureCommand(args: string[]): Promise<void> {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [root, ...named] = positionals;
  if (!root) fail("Usage: npm run system -- capture <project> [<name>]...");
  const config = readConfig(root);
  const listed = Object.keys(config.capture);
  if (listed.length === 0) fail(`${join(root, CONFIG)} lists nothing under capture:`);
  for (const name of named.length > 0 ? named : listed) {
    const at = `${CONFIG}: capture.${name}`;
    const s = config.capture[name];
    if (!s) fail(`${at}: not listed. It has: ${listed.join(", ")}`);
    only(s, at, ["run", "element", "fact", "values"]);
    const run = path(s.run, `${at}.run`);
    process.stderr.write(`${name}: ${run}\n`);
    const r = spawnSync(run, { cwd: root, shell: true, encoding: "utf8", timeout: 30_000 });
    if (r.error || r.status !== 0) fail(`${at}: the command failed: ${r.error?.message ?? r.stderr.trim()}`);
    const output = r.stdout.trim();
    const values = (s.values ?? {}) as Record<string, unknown>;
    const value = values[output] === undefined ? output : String(values[output]);
    const evidence: Evidence = { name, run, read: new Date().toISOString().slice(0, 10), output, element: path(s.element, `${at}.element`), fact: path(s.fact, `${at}.fact`), value };
    const file = writeWhole(root, join("evidence", `${name}.yaml`), evidenceYaml(evidence));
    process.stdout.write(`${name}: ${evidence.element}.${evidence.fact} = ${value}, kept in ${file}\n`);
  }
}

// ---------- the extractors' settings ----------

function only(settings: Settings, at: string, keys: string[]): void {
  for (const key of Object.keys(settings)) if (!keys.includes(key)) throw new SystemModelError(`${at}: unknown key "${key}". Known keys: ${keys.join(", ")}`);
}

function path(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new SystemModelError(`${at}: expected a path relative to the project's root`);
  return value;
}

function readText(root: string, file: string, at: string): string {
  const full = join(root, file);
  if (!existsSync(full)) throw new SystemModelError(`${at}: ${full} does not exist`);
  return readFileSync(full, "utf8");
}

function composeInputs(settings: Settings, at: string): string[] {
  const file = path(settings.file, `${at}.file`);
  const env = Array.isArray(settings.env) ? settings.env.map((f, i) => path(f, `${at}.env[${i}]`)) : [];
  // The whole folder: a Compose file may name files beside it (an env file, an include)
  return [dirname(file) === "." ? file : dirname(file), ...env];
}

function extractCompose(root: string, settings: Settings, at: string): Extraction {
  only(settings, at, ["file", "env"]);
  const file = path(settings.file, `${at}.file`);
  if (settings.env !== undefined && !Array.isArray(settings.env)) throw new SystemModelError(`${at}.env: expected a list of env files`);
  const envFiles = ((settings.env as unknown[] | undefined) ?? []).map((f, i) => path(f, `${at}.env[${i}]`));
  const env: Record<string, string> = {};
  for (const [i, f] of envFiles.entries()) Object.assign(env, parseEnvFile(readText(root, f, `${at}.env[${i}]`)));
  if (!existsSync(join(root, file))) throw new SystemModelError(`${at}.file: ${join(root, file)} does not exist`);

  // --no-path-resolution keeps this machine's paths out of what is read; nothing here uses a path
  const result = spawnSync("docker", ["compose", "-f", file, "--profile", "*", "config", "--no-interpolate", "--no-path-resolution", "--format", "json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new SystemModelError(`${at}: could not run docker compose: ${result.error.message}`);
  if (result.status !== 0) throw new SystemModelError(`${at}: docker compose config refused ${file}:\n${result.stderr.trim()}`);
  let json: unknown;
  try {
    json = JSON.parse(result.stdout);
  } catch (error) {
    throw new SystemModelError(`${at}: docker compose config printed no JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return composeFragment(json, { file, env, envFiles });
}

function extractProxy(root: string, settings: Settings, at: string): Extraction {
  only(settings, at, ["file", "service", "env"]);
  const file = path(settings.file, `${at}.file`);
  if (typeof settings.service !== "string") throw new SystemModelError(`${at}.service: expected the id of the service the configuration belongs to`);
  const raw = settings.env ?? {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new SystemModelError(`${at}.env: expected a mapping from a placeholder's name to its value`);
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== "string" && typeof value !== "number") throw new SystemModelError(`${at}.env.${name}: expected text or a number`);
    env[name] = String(value);
  }
  return proxyFragment(readText(root, file, `${at}.file`), { file, service: settings.service, env });
}
