import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { layoutScene, missingMeasures } from "../../src/core/system/layout";
import { SystemModelError } from "../../src/core/system/model";
import { systemScene } from "../../src/core/system/scene";
import type { SvgAsset } from "../../src/core/system/svg";
import { type SceneSources, sceneJson, stableJson } from "../../src/core/system/web";
import { pinOf } from "../../src/core/system/view";
import { fail } from "./cli";
import { type PictureData, dataFor } from "./systemPin";
import { type Project, loadProject, viewOf } from "./systemProject";
import { SELF, dirtyPaths, headOf, sourceAt } from "./systemSources";
import { readMeasures } from "./systemSvg";

// A view's laid-out scene as JSON, for a page that draws it in the browser:
//
//   npm run system -- web <project> <view> [--out scene.json]
//
// The schema is `shchn.scene/1` (docs/system-pictures.md). The positions are the
// placement's, from the sizes Figma measured (.shchn/measures/<view>.json); a pinned view
// is exported from its sources at its commits, as everywhere else.

let assetCache: Record<string, SvgAsset> | undefined;
function assets(): Record<string, SvgAsset> {
  assetCache ??= (JSON.parse(readFileSync(new URL("../figma/assets.json", import.meta.url), "utf8")) as { assets: Record<string, SvgAsset> }).assets;
  return assetCache;
}

/** Which commit of each source the data was read at: the pin's, or each repository's HEAD and whether its tree differed. */
function sourcesOf(project: Project, viewId: string, data: PictureData): SceneSources {
  const view = viewOf(project, viewId);
  const pin = pinOf(view);
  if (pin) return { from: data.from, commits: Object.fromEntries(Object.entries(pin).map(([name, commit]) => [name, { commit }])) };
  const commits: SceneSources["commits"] = {};
  try {
    const self = sourceAt(SELF, project.root);
    commits[SELF] = { commit: headOf(self), dirty: dirtyPaths(self, [".shchn"]).length > 0 };
  } catch {
    commits[SELF] = {};
  }
  const plan = view.plan ? data.plans.get(view.plan.id) : undefined;
  for (const r of plan?.read ?? []) if (r.from && r.commit) commits[r.from] = { commit: r.commit };
  return { from: data.from, commits };
}

/** The view's scene as `shchn.scene/1` JSON. `data` is what it is drawn from: `dataFor`'s by default. */
export async function sceneJsonOf(project: Project, viewId: string, data?: PictureData): Promise<string> {
  const view = viewOf(project, viewId);
  const from = data ?? dataFor(project, view);
  const scene = systemScene(from.model, view, from.plans);
  const measures = readMeasures(project, viewId);
  const missing = missingMeasures(scene, measures);
  if (missing.length > 0) throw new SystemModelError(`${viewId}: no measure for ${missing.join(", ")}: the picture changed since it was measured; run the measure pass again`);
  const placement = await layoutScene(scene, measures);
  const plan = view.plan ? from.plans.get(view.plan.id) : undefined;
  return stableJson(sceneJson(scene, placement, from.model, view, plan, sourcesOf(project, viewId, from), assets()));
}

export async function webCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { out: { type: "string" } } });
  const [root, viewId] = positionals;
  if (!root || !viewId) fail("Usage: npm run system -- web <project> <view> [--out scene.json]");
  const json = await sceneJsonOf(loadProject(root), viewId);
  if (values.out) {
    writeFileSync(values.out, json);
    process.stderr.write(`Wrote ${values.out} (${json.length} characters)\n`);
  } else process.stdout.write(json);
}
