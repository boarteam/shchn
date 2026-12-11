import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { type SystemModel, SystemModelError, loadModel } from "../../src/core/system/model";
import { type PlanData, parsePlan, parsePlanNames, withNames } from "../../src/core/system/plan";
import { type View, parseView } from "../../src/core/system/view";

// A project's pictures as files: its .shchn/config.yaml, the model's fragments in
// .shchn/model/, the plans its reports draw in .shchn/plans/, and a view per picture
// in .shchn/views/. Node only: core reads the text, this finds the files.
//
// .shchn/local.yaml is this machine's own and is never committed (.shchn/.gitignore):
// where the repositories outside the project are (`sources:`), and any extractor
// setting that must not be committed, such as the path of a file in a private
// repository. Its `extract:` is laid over config.yaml's, key by key.
//
//   sources:
//     plans: /home/me/projects/handbook        # a repository on this machine, by the name config.yaml uses
//   extract:
//     plan: { installation: { file: plans/installation.md } }

export interface ProjectConfig {
  design?: { file?: string; library?: string };
  /** Each extractor's settings, by its name; an extractor writes model/<name>.yaml, the plan extractor plans/<id>.yaml. */
  extract: Record<string, Record<string, unknown>>;
  /** Facts read from outside any repository (a command's output), each kept as evidence when captured. */
  capture: Record<string, Record<string, unknown>>;
  /** The repositories outside the project, by name: local.yaml's. */
  sources: Record<string, string>;
}

export interface Project {
  /** The project's root: the folder that holds .shchn/. */
  root: string;
  dir: string;
  config: ProjectConfig;
  model: SystemModel;
  /** The plans the reports draw, by id. */
  plans: Map<string, PlanData>;
  views: Map<string, View>;
  /** Each view's file, by the view's id. */
  viewFiles: Map<string, string>;
}

export const yamlFiles = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort() : []);

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);

/** `over` laid on `base`, mapping by mapping. */
function overlay(base: Dict, over: Dict): Dict {
  const out: Dict = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isDict(v) && isDict(out[k]) ? overlay(out[k] as Dict, v) : v;
  return out;
}

function mapping(value: unknown, at: string): Dict {
  if (value === undefined || value === null) return {};
  if (!isDict(value)) throw new SystemModelError(`${at}: expected a mapping`);
  return value;
}

/** The project's settings from config.yaml's text (today's, or a commit's) and this machine's local.yaml. */
export function configFrom(root: string, text: string | undefined, file = join(root, ".shchn", "config.yaml")): ProjectConfig {
  const raw = mapping(text === undefined ? {} : parse(text), file);
  const localFile = join(root, ".shchn", "local.yaml");
  const local = existsSync(localFile) ? mapping(parse(readFileSync(localFile, "utf8")), localFile) : {};
  for (const key of Object.keys(local)) {
    if (key !== "sources" && key !== "extract") throw new SystemModelError(`${localFile}: unknown key "${key}". Known keys: sources, extract`);
  }
  const extract = overlay(mapping(raw.extract, `${file}: extract`), mapping(local.extract, `${localFile}: extract`));
  const sources = mapping(local.sources, `${localFile}: sources`);
  for (const [name, path] of Object.entries(sources)) {
    if (typeof path !== "string") throw new SystemModelError(`${localFile}: sources.${name}: expected a path`);
  }
  return {
    ...(raw.design ? { design: raw.design as ProjectConfig["design"] } : {}),
    extract: extract as ProjectConfig["extract"],
    capture: mapping(raw.capture, `${file}: capture`) as ProjectConfig["capture"],
    sources: sources as Record<string, string>,
  };
}

export function readConfig(root: string): ProjectConfig {
  const file = join(root, ".shchn", "config.yaml");
  return configFrom(root, existsSync(file) ? readFileSync(file, "utf8") : undefined, file);
}

/** The plans of these files, each with its names file (plans/<id>.names.yaml) laid over it. */
export function readPlans(files: Array<{ file: string; text: string }>): Map<string, PlanData> {
  const plans = new Map<string, PlanData>();
  const isNames = (file: string): boolean => /\.names\.ya?ml$/.test(file);
  for (const { file, text } of files.filter((f) => !isNames(f.file))) {
    const plan = parsePlan(text, file);
    plans.set(plan.id, plan);
  }
  for (const { file, text } of files.filter((f) => isNames(f.file))) {
    const id = file.replace(/^.*\//, "").replace(/\.names\.ya?ml$/, "");
    const plan = plans.get(id);
    if (!plan) throw new SystemModelError(`${file}: names for plan "${id}", and there is no plans/${id}.yaml`);
    plans.set(id, withNames(plan, parsePlanNames(text, file), file));
  }
  return plans;
}

const read = (dir: string, under: string): Array<{ file: string; text: string }> =>
  yamlFiles(dir).map((f) => ({ file: `${under}/${f}`, text: readFileSync(join(dir, f), "utf8") }));

export function loadProject(root: string): Project {
  const dir = join(root, ".shchn");
  if (!existsSync(dir)) throw new SystemModelError(`${root} has no .shchn folder`);
  const fragments = read(join(dir, "model"), "model");
  if (fragments.length === 0) throw new SystemModelError(`${join(dir, "model")} holds no fragments`);
  const model = loadModel(fragments);
  const viewDir = join(dir, "views");
  const views = new Map<string, View>();
  const viewFiles = new Map<string, string>();
  for (const f of yamlFiles(viewDir)) {
    const view = parseView(readFileSync(join(viewDir, f), "utf8"), `views/${f}`);
    views.set(view.id, view);
    viewFiles.set(view.id, join(viewDir, f));
  }
  return { root, dir, config: readConfig(root), model, plans: readPlans(read(join(dir, "plans"), "plans")), views, viewFiles };
}

export function viewOf(project: Project, id: string): View {
  const view = project.views.get(id);
  if (!view) throw new SystemModelError(`no view "${id}" in ${project.dir}/views. Views: ${[...project.views.keys()].join(", ") || "none"}`);
  return view;
}
