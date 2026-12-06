// Turns a NestJS application model into the script that draws it in Figma.
//
//   npm run nest:figma -- <model.yaml> [--route "POST /cats"]... [--name <picture>]
//                         [--page Examples] [--library Components] [--no-dark]
//                         [--replace] [--scene] [--out <file>]
//
// The model (src/core/nest/model.ts) is mapped to a scene: which design-system
// components to use, with which variants and text, and in which slots
// (src/core/nest/scene.ts). --scene prints that scene as JSON and stops, which
// is the way to check the mapping without touching Figma.
//
// Without --scene it prints a script: the scene, then tools/lib/nestFigmaRuntime.js.
// Claude runs that script in the design file through the Figma connector
// (use_figma). The file must hold the components, on the page --library names.
// The picture is put on --page, beside what is already there; --replace instead
// removes the earlier picture of the same name and takes its place. A dark copy
// goes below it unless --no-dark.
//
// --route adds a request view for one route, named as "POST /cats" or
// "CatsController.create"; repeat it for several. Free: it only reads a local file.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { NestModelError, parseNestApp } from "../src/core/nest/model";
import { appScene } from "../src/core/nest/scene";
import { fail } from "./lib/cli";

/** use_figma takes at most this many characters of code. */
const FIGMA_CODE_LIMIT = 50_000;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    route: { type: "string", multiple: true },
    name: { type: "string" },
    page: { type: "string", default: "Examples" },
    library: { type: "string", default: "Components" },
    "no-dark": { type: "boolean", default: false },
    replace: { type: "boolean", default: false },
    scene: { type: "boolean", default: false },
    out: { type: "string" },
  },
});

const [modelPath] = positionals;
if (!modelPath || positionals.length > 1) fail("Usage: npm run nest:figma -- <model.yaml> [--route \"POST /cats\"]... [--scene] [--out <file>]");

let output: string;
try {
  const app = parseNestApp(readFileSync(modelPath, "utf8"));
  const scene = appScene(app, { ...(values.name ? { name: values.name } : {}), routes: values.route ?? [] });
  for (const note of scene.notes) process.stderr.write(`note: ${note}\n`);
  if (values.scene) {
    output = `${JSON.stringify(scene, null, 2)}\n`;
  } else {
    const input = { scene: { name: scene.name, children: scene.children, edges: scene.edges }, page: values.page, library: values.library, dark: !values["no-dark"], replace: values.replace };
    const runtime = readFileSync(new URL("./lib/nestFigmaRuntime.js", import.meta.url), "utf8");
    output = `const INPUT = ${JSON.stringify(input)};\n${runtime}`;
    if (output.length > FIGMA_CODE_LIMIT) {
      fail(`The script is ${output.length} characters and Figma's connector takes ${FIGMA_CODE_LIMIT}. Draw fewer request views at a time, or split the model by module.`);
    }
  }
} catch (error) {
  if (error instanceof NestModelError) fail(`${modelPath}: ${error.message}`);
  fail(error instanceof Error ? error.message : String(error));
}

if (values.out) {
  writeFileSync(values.out, output);
  process.stderr.write(`Wrote ${values.out} (${output.length} characters)\n`);
} else {
  process.stdout.write(output);
}
