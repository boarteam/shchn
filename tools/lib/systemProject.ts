import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { type SystemModel, SystemModelError, loadModel } from "../../src/core/system/model";
import { type View, parseView } from "../../src/core/system/view";

// A project's pictures as files: its .shchn/config.yaml, the model's fragments in
// .shchn/model/ and a view per picture in .shchn/views/. Node only: core reads
// the text, this finds the files.

export interface ProjectConfig {
  design?: { file?: string; library?: string };
  /** Each extractor's settings, by its name; an extractor writes model/<name>.yaml. */
  extract: Record<string, Record<string, unknown>>;
}

export interface Project {
  /** The project's root: the folder that holds .shchn/. */
  root: string;
  dir: string;
  config: ProjectConfig;
  model: SystemModel;
  views: Map<string, View>;
  /** Each view's file, by the view's id. */
  viewFiles: Map<string, string>;
}

const yamlFiles = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort() : []);

export function readConfig(root: string): ProjectConfig {
  const file = join(root, ".shchn", "config.yaml");
  if (!existsSync(file)) return { extract: {} };
  const raw = (parse(readFileSync(file, "utf8")) ?? {}) as Record<string, unknown>;
  const extract = raw.extract;
  if (extract !== undefined && (typeof extract !== "object" || extract === null || Array.isArray(extract))) {
    throw new SystemModelError(`${file}: extract: expected a mapping of extractors`);
  }
  return { ...(raw.design ? { design: raw.design as ProjectConfig["design"] } : {}), extract: (extract ?? {}) as ProjectConfig["extract"] };
}

export function loadProject(root: string): Project {
  const dir = join(root, ".shchn");
  if (!existsSync(dir)) throw new SystemModelError(`${root} has no .shchn folder`);
  const modelDir = join(dir, "model");
  const fragments = yamlFiles(modelDir).map((f) => ({ file: `model/${f}`, text: readFileSync(join(modelDir, f), "utf8") }));
  if (fragments.length === 0) throw new SystemModelError(`${modelDir} holds no fragments`);
  const model = loadModel(fragments);
  const viewDir = join(dir, "views");
  const views = new Map<string, View>();
  const viewFiles = new Map<string, string>();
  for (const f of yamlFiles(viewDir)) {
    const view = parseView(readFileSync(join(viewDir, f), "utf8"), `views/${f}`);
    views.set(view.id, view);
    viewFiles.set(view.id, join(viewDir, f));
  }
  return { root, dir, config: readConfig(root), model, views, viewFiles };
}

export function viewOf(project: Project, id: string): View {
  const view = project.views.get(id);
  if (!view) throw new SystemModelError(`no view "${id}" in ${project.dir}/views. Views: ${[...project.views.keys()].join(", ") || "none"}`);
  return view;
}
