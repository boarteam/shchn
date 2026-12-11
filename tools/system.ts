// Pictures of a system, drawn from data (docs/system-pictures.md).
//
//   npm run system -- check <project> [<view>]...   what each picture rests on: errors, warnings, the backlog
//   npm run system -- extract <project> [<name>]... run the extractors .shchn/config.yaml lists
//   npm run system -- place <project> <view>        the brief for placing its boxes; --write <file> writes the answer
//   npm run system -- scene <project> <view>        the scene as JSON: which component draws what
//   npm run system -- draw <project> <view> ...     the scripts that draw it in Figma (see `draw --help`)
//   npm run system -- serve <project>               serve the views for the Figma plugin
//   npm run system -- plugin                        build the Figma plugin into out/figma-plugin
//   npm run system -- library                       the script that reads the library's index from the design file
//
// <project> is the folder that holds .shchn/. Free: reads local files, and only
// `extract compose` runs a program (docker compose config).

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { backlogByKind, checkView, leftOut } from "../src/core/system/check";
import { SystemModelError } from "../src/core/system/model";
import { selectView } from "../src/core/system/view";
import { fail } from "./lib/cli";
import { loadProject, viewOf } from "./lib/systemProject";

const USAGE = "Usage: npm run system -- <check|extract|place|scene|draw|serve|plugin|library> [<project>] [...]";

const [command, ...rest] = process.argv.slice(2);

async function main(): Promise<void> {
  switch (command) {
    case "check":
      return check(rest);
    case "extract":
      return (await import("./lib/systemExtract")).extractCommand(rest);
    case "place":
      return (await import("./lib/systemPlace")).placeCommand(rest);
    case "plugin":
      return (await import("./lib/systemPlugin")).pluginCommand(rest);
    case "library":
      process.stdout.write(readFileSync(new URL("./figma/libraryIndex.js", import.meta.url), "utf8"));
      return;
    case "scene":
    case "draw":
    case "serve":
      return (await import("./lib/systemDraw")).drawCommand(command, rest);
    default:
      fail(USAGE);
  }
}

function check(args: string[]): void {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { quiet: { type: "boolean", default: false } } });
  const [root, ...ids] = positionals;
  if (!root) fail("Usage: npm run system -- check <project> [<view>]...");
  const project = loadProject(root);
  const views = ids.length > 0 ? ids.map((id) => viewOf(project, id)) : [...project.views.values()];
  if (views.length === 0) fail(`${project.dir}/views holds no views`);
  let failed = false;
  for (const view of views) {
    const result = checkView(project.model, view);
    const { drawn, extracted } = result.counts;
    const share = drawn === 0 ? 0 : Math.round((extracted / drawn) * 100);
    process.stdout.write(`\n${view.id}: ${drawn} facts drawn, ${extracted} of them extracted (${share}%), ${drawn - extracted} by hand\n`);
    for (const e of result.errors) process.stdout.write(`  error: ${e}\n`);
    if (!values.quiet) for (const w of result.warnings) process.stdout.write(`  warning: ${w}\n`);
    if (result.backlog.length > 0) {
      process.stdout.write("  by hand, by kind (the backlog):\n");
      for (const row of backlogByKind(result.backlog)) process.stdout.write(`    ${String(row.count).padStart(3)}  ${row.kind}: ${row.of.join(", ")}\n`);
    }
    if (!values.quiet) {
      const left = leftOut(selectView(project.model, view));
      if (left.elements.length > 0) process.stdout.write(`  in the model, not on the picture: ${left.elements.join(", ")}\n`);
    }
    if (result.errors.length > 0) failed = true;
  }
  if (failed) process.exit(1);
}

main().catch((error: unknown) => {
  if (error instanceof SystemModelError) fail(error.message);
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
});
