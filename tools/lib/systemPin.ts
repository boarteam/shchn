import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Document, YAMLMap, parse, parseDocument } from "yaml";
import { type SystemModel, SystemModelError, loadModel } from "../../src/core/system/model";
import { type PlanData, planStatus } from "../../src/core/system/plan";
import { type View, pinOf } from "../../src/core/system/view";
import { fail } from "./cli";
import { fragmentYaml } from "./extract/fragment";
import { planFromMarkdown, planYaml } from "./extract/plan";
import { EVIDENCE, PLAN, evidenceExtraction, fromOf, inputsOf, parseEvidence, planSettings, refOf, runExtractor, sourceOf } from "./systemExtract";
import { type Project, type ProjectConfig, configFrom, loadProject, readPlans, viewOf } from "./systemProject";
import { SELF, commitExists, commitOfRef, dirtyPaths, headOf, listAt, showAt, sourceAt, withFilesAt } from "./systemSources";

// A report shows its phase as it was when the phase landed, however its sources move
// after: it is pinned. While the phase is open the report follows HEAD, drawn from the
// sources as they are; when it lands (its view's status is done) it pins itself, at
// the next `extract`, or by `npm run system -- pin <project> <view>`:
//
//   as_of:
//     date: 2026-12-14
//     commits: { self: 3f2a9c1…, plans: 9b1e0d4… }   # each source the picture reads, at the commit it was read at
//
// A pinned picture is drawn from its sources at those commits, by today's extractors:
// each extractor reads its files as the commit has them (git archive into a temporary
// folder), the hand fragment and the evidence are read as committed, and each plan as
// its own repository had it. So today's renderer, library and view (its layout, its
// selection, its text) draw the data as it was, and a newer extractor may find more in
// the old sources than the first drawing did. A pin also writes a lock,
// .shchn/locks/<view>.yaml: the fragments and plans as read at the pin, used when the
// sources at those commits can no longer be read (a repository not on this machine, a
// file an extractor of today no longer understands).

export interface PictureData {
  model: SystemModel;
  plans: Map<string, PlanData>;
  /** Where it was read: the sources as they are, the pinned commits, or the lock. */
  from: "head" | "commits" | "lock";
  notes: string[];
}

interface Texts {
  fragments: Array<{ file: string; text: string }>;
  plans: Array<{ file: string; text: string }>;
}

const yaml = (f: string): boolean => /\.ya?ml$/.test(f);

/** The fragments and plans as the sources had them at these commits, read by today's extractors. */
export function textsAt(project: Project, commits: Record<string, string>): Texts {
  const self = sourceAt(SELF, project.root);
  const sha = commits[SELF];
  if (!sha) throw new SystemModelError(`the pin names no commit of ${SELF}, the project's own repository`);
  if (!commitExists(self, sha)) throw new SystemModelError(`${SELF} has no commit ${sha.slice(0, 9)}`);
  const config = configFrom(project.root, showAt(self, sha, ".shchn/config.yaml"));

  const fragments: Texts["fragments"] = [];
  for (const name of Object.keys(config.extract).filter((n) => n !== PLAN)) {
    const settings = config.extract[name];
    // An extractor reads the project's own files, or another repository's, as the pin's commit of it has them
    const from = fromOf(name, settings);
    const commit = commits[from];
    if (!commit) throw new SystemModelError(`the pin names no commit of ${from}, which the ${name} extractor reads`);
    const source = from === SELF ? self : sourceOf(project.root, config, from);
    const extraction = withFilesAt(source, commit, inputsOf(name, settings), (root) => runExtractor(root, name, settings));
    fragments.push({ file: `model/${name}.yaml`, text: fragmentYaml(extraction.fragment) });
  }
  const evidence = listAt(self, sha, ".shchn/evidence").filter(yaml);
  if (evidence.length > 0) {
    const read = evidence.map((f) => parseEvidence(showAt(self, sha, `.shchn/evidence/${f}`) ?? "", `evidence/${f}`));
    fragments.push({ file: `model/${EVIDENCE}.yaml`, text: fragmentYaml(evidenceExtraction(read).fragment) });
  }
  // The rest as committed: the hand fragment, and any whose writer is not run here
  const produced = new Set(fragments.map((f) => f.file));
  for (const f of listAt(self, sha, ".shchn/model").filter(yaml)) {
    if (!produced.has(`model/${f}`)) fragments.push({ file: `model/${f}`, text: showAt(self, sha, `.shchn/model/${f}`) ?? "" });
  }

  const plans: Texts["plans"] = [];
  for (const id of Object.keys(config.extract[PLAN] ?? {})) {
    const { from, file, settings } = planSettings(config, id);
    const commit = commits[from];
    if (!commit) throw new SystemModelError(`the pin names no commit of ${from}, which plan ${id} is read from`);
    const source = sourceOf(project.root, config, from);
    const text = showAt(source, commit, file);
    if (text === undefined) throw new SystemModelError(`plan ${id}: ${from}'s commit ${commit.slice(0, 9)} has no ${from === SELF ? file : "file at the path local.yaml gives"}`);
    const { plan } = planFromMarkdown(text, id, settings);
    plan.read = [{ from, commit, ...(from === SELF ? { file } : {}) }];
    plans.push({ file: `plans/${id}.yaml`, text: planYaml(plan) });
  }
  const extracted = new Set(plans.map((p) => p.file));
  for (const f of listAt(self, sha, ".shchn/plans").filter(yaml)) {
    if (!extracted.has(`plans/${f}`)) plans.push({ file: `plans/${f}`, text: showAt(self, sha, `.shchn/plans/${f}`) ?? "" });
  }
  return { fragments, plans };
}

const lockFile = (project: Project, viewId: string): string => join(project.dir, "locks", `${viewId}.yaml`);

function writeLock(project: Project, viewId: string, asOf: { date: string; commits: Record<string, string> }, texts: Texts): string {
  const doc = new Document({ view: viewId, as_of: asOf, fragments: texts.fragments, plans: texts.plans });
  doc.commentBefore = [
    " Written by `npm run system -- pin` in shchn: what the picture was drawn from when it was pinned, the",
    " fragments of the model and the plans, as read at the commits under as_of. Used only when the sources at",
    " those commits can no longer be read. Do not edit it by hand.",
  ].join("\n");
  const file = lockFile(project, viewId);
  mkdirSync(join(project.dir, "locks"), { recursive: true });
  writeFileSync(file, doc.toString({ lineWidth: 0 }));
  return file;
}

function readLock(project: Project, viewId: string): Texts | undefined {
  const file = lockFile(project, viewId);
  if (!existsSync(file)) return undefined;
  const raw = parse(readFileSync(file, "utf8")) as Partial<Texts> | null;
  if (!raw || !Array.isArray(raw.fragments)) throw new SystemModelError(`${file}: not a lock: it has no fragments`);
  return { fragments: raw.fragments, plans: raw.plans ?? [] };
}

const cache = new Map<string, PictureData>();

/** What a view is drawn from: the project as it is, or, once pinned, its sources at the pinned commits, or its lock. */
export function dataFor(project: Project, view: View): PictureData {
  const commits = pinOf(view);
  if (!commits) return { model: project.model, plans: project.plans, from: "head", notes: [] };
  const key = `${project.root}\n${view.id}\n${JSON.stringify(commits)}`;
  const known = cache.get(key);
  if (known) return known;
  let data: PictureData;
  try {
    const texts = textsAt(project, commits);
    data = { model: loadModel(texts.fragments), plans: readPlans(texts.plans), from: "commits", notes: [] };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const lock = readLock(project, view.id);
    if (!lock) throw new SystemModelError(`view ${view.id} is pinned, its sources at those commits cannot be read (${why}), and it has no lock`);
    data = {
      model: loadModel(lock.fragments),
      plans: readPlans(lock.plans),
      from: "lock",
      notes: [`drawn from its lock: the sources at the pinned commits could not be read: ${why}`],
    };
  }
  cache.set(key, data);
  return data;
}

/** What a pin must find committed: the hand's fragments, the evidence, the config and what each extractor reads. */
function mustBeCommitted(project: Project, config: ProjectConfig): Array<{ source: string; paths: string[]; ref?: string }> {
  const extracted = new Set(Object.keys(config.extract).filter((n) => n !== PLAN).map((n) => `${n}.yaml`));
  const own = [
    ".shchn/config.yaml",
    ".shchn/evidence",
    ...readdirOr(join(project.dir, "model")).filter((f) => yaml(f) && !extracted.has(f) && f !== `${EVIDENCE}.yaml`).map((f) => `.shchn/model/${f}`),
  ];
  const out: Array<{ source: string; paths: string[]; ref?: string }> = [{ source: SELF, paths: own }];
  const add = (from: string, paths: string[], ref?: string): void => {
    const known = out.find((o) => o.source === from);
    if (known && known.ref !== ref) throw new SystemModelError(`${from} is read both ${known.ref ? `at ${known.ref}` : "from its working tree"} and ${ref ? `at ${ref}` : "from its working tree"}: a pin names one commit per repository`);
    if (known) known.paths.push(...paths);
    else out.push({ source: from, paths: [...paths], ...(ref === undefined ? {} : { ref }) });
  };
  for (const n of Object.keys(config.extract).filter((n) => n !== PLAN)) add(fromOf(n, config.extract[n]), inputsOf(n, config.extract[n]), refOf(n, config.extract[n]));
  for (const id of Object.keys(config.extract[PLAN] ?? {})) {
    const { from, file } = planSettings(config, id);
    add(from, [file]);
  }
  return out;
}

const readdirOr = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir) : []);

/** Pins a view at each source's HEAD, writing its lock and its `as_of`. What it read must be committed. */
export function pinView(project: Project, viewId: string, today = new Date()): string {
  const view = viewOf(project, viewId);
  const config = project.config;
  const commits: Record<string, string> = {};
  for (const { source: name, paths, ref } of mustBeCommitted(project, config)) {
    const source = sourceOf(project.root, config, name);
    // A repository read at a ref is pinned at the ref's commit; its working tree does not matter
    if (ref !== undefined) {
      commits[name] = commitOfRef(source, ref);
      continue;
    }
    const dirty = dirtyPaths(source, paths);
    if (dirty.length > 0) throw new SystemModelError(`cannot pin ${view.id}: ${name} has changes not committed in ${dirty.join(", ")}. A pin names commits; commit them first`);
    commits[name] = headOf(source);
  }
  const texts = textsAt(project, commits);
  loadModel(texts.fragments);
  readPlans(texts.plans);
  const asOf = { date: today.toISOString().slice(0, 10), commits };
  const lock = writeLock(project, view.id, asOf, texts);
  writeAsOf(project.viewFiles.get(view.id) as string, asOf);
  return `pinned ${view.id} at ${Object.entries(commits).map(([n, c]) => `${n} ${c.slice(0, 9)}`).join(", ")}; its lock is ${lock}`;
}

/** Writes `as_of` into a view's file, keeping its comments and the rest of its text. */
export function writeAsOf(file: string, asOf: { date: string; commits: Record<string, string> }): void {
  const doc = parseDocument(readFileSync(file, "utf8"));
  const node = doc.createNode(asOf) as YAMLMap;
  const commits = node.get("commits", true) as unknown as YAMLMap;
  commits.flow = true;
  const old = doc.get("as_of", true) as { comment?: string } | undefined;
  if (old?.comment) node.comment = old.comment;
  doc.set("as_of", node);
  writeFileSync(file, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
}

/** Pins each view whose phase is done and that still follows HEAD; says what it did, and what it could not. */
export function pinDoneViews(project: Project): string[] {
  const out: string[] = [];
  for (const view of project.views.values()) {
    if (pinOf(view) || !view.status) continue;
    let done = false;
    try {
      done = planStatus(view.status, view.id) === "done";
    } catch {
      continue;
    }
    if (!done) continue;
    try {
      out.push(pinView(project, view.id));
    } catch (error) {
      out.push(`${view.id} is done and still follows HEAD: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return out;
}

export function pinCommand(args: string[]): void {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [root, ...ids] = positionals;
  if (!root || ids.length === 0) fail("Usage: npm run system -- pin <project> <view>...");
  const project = loadProject(root);
  for (const id of ids) process.stdout.write(`${pinView(project, id)}\n`);
}
