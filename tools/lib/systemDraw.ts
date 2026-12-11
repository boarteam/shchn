import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { type Measures, layoutScene } from "../../src/core/system/layout";
import { type SystemScene, systemScene } from "../../src/core/system/scene";
import { fail } from "./cli";
import { dataFor } from "./systemPin";
import { writeMeasures } from "./systemSvg";
import { type Project, loadProject, viewOf } from "./systemProject";

// The Node half of drawing a view in Figma.
//
//   npm run system -- scene <project> <view>
//       the scene as JSON: which component draws what. The way to check the mapping without Figma
//   npm run system -- draw <project> <view> --measure [--out <file>]
//       the script for the measure pass: run it in the design file that uses the library, and keep
//       what it returns (the sizes of every box)
//   npm run system -- draw <project> <view> --measures <file> [--replace [<id>] | --beside <id>] [--name <n>] [--out <file>]
//       lays the scene out with those sizes and prints the script that draws it. --replace puts the
//       picture in place of a frame, the view's `drawn.frame` unless an id is given; --beside puts it
//       to the right of another frame; without either it goes to the right of the page's content
//   npm run system -- serve <project> [--port 4519]
//       serves every view's scene and layout to the Figma plugin (tools/figma/plugin)
//
// The scripts run through Claude's Figma connector (use_figma), which takes at most 50,000
// characters, or are not needed at all with the plugin, which does both passes itself.

const FIGMA_CODE_LIMIT = 50_000;

function library(): unknown {
  return JSON.parse(readFileSync(new URL("../figma/library.json", import.meta.url), "utf8"));
}

function runtime(): string {
  return readFileSync(new URL("../figma/systemRuntime.js", import.meta.url), "utf8");
}

export function script(input: Record<string, unknown>): string {
  const code = `const INPUT = ${JSON.stringify(input)};\n${runtime()}`;
  if (code.length > FIGMA_CODE_LIMIT) throw new Error(`The script is ${code.length} characters and Figma's connector takes ${FIGMA_CODE_LIMIT}. Draw it with the plugin instead`);
  return code;
}

/** The view's scene, from what it is drawn from: the project as it is, or its pinned sources. */
export function sceneOf(project: Project, viewId: string): SystemScene {
  const view = viewOf(project, viewId);
  const data = dataFor(project, view);
  const scene = systemScene(data.model, view, data.plans);
  scene.notes.push(...data.notes);
  return scene;
}

function readMeasures(file: string): Measures {
  const raw = JSON.parse(readFileSync(file, "utf8")) as { measures?: Measures } & Measures;
  return raw.measures ?? raw;
}

function output(text: string, out: string | undefined): void {
  if (out) {
    writeFileSync(out, text);
    process.stderr.write(`Wrote ${out} (${text.length} characters)\n`);
  } else {
    process.stdout.write(text);
  }
}

export async function drawCommand(command: string, args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      measure: { type: "boolean", default: false },
      measures: { type: "string" },
      replace: { type: "string" },
      beside: { type: "string" },
      name: { type: "string" },
      out: { type: "string" },
      port: { type: "string", default: "4519" },
    },
  });
  const [root, viewId] = positionals;
  if (!root) fail(`Usage: npm run system -- ${command} <project> <view>`);
  const project = loadProject(root);

  if (command === "serve") {
    const { serve } = await import("./systemServe");
    return serve(project, Number(values.port));
  }
  if (!viewId) fail(`Usage: npm run system -- ${command} <project> <view>`);
  const view = viewOf(project, viewId);
  const scene = sceneOf(project, viewId);
  for (const note of scene.notes) process.stderr.write(`note: ${note}\n`);

  if (command === "scene") return output(`${JSON.stringify(scene, null, 2)}\n`, values.out);

  if (values.measure) return output(script({ mode: "measure", scene, library: library() }), values.out);
  if (!values.measures) fail("draw needs --measure (the first pass) or --measures <file> (what the first pass returned)");
  const measures = readMeasures(values.measures);
  // Kept with the view: what its SVG is laid out from, without Figma
  process.stderr.write(`Kept the measures in ${writeMeasures(project, viewId, measures)}\n`);
  const placement = await layoutScene(scene, measures);
  // `--replace` alone takes the view's own frame; parseArgs gives an empty string for it only when written `--replace=`.
  const replace = values.replace === undefined ? undefined : values.replace || view.drawn?.frame;
  if (values.replace !== undefined && !replace) fail(`--replace: name a frame, or give the view ${view.id} a drawn.frame`);
  const input = {
    mode: "draw",
    scene,
    library: library(),
    placement,
    ...(view.drawn?.page ? { page: view.drawn.page } : {}),
    ...(values.name ? { name: values.name } : {}),
    ...(replace ? { replace } : {}),
    ...(values.beside ? { beside: values.beside } : {}),
  };
  output(script(input), values.out);
}
