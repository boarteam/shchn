// Pictures of a system, drawn from data (docs/system-pictures.md).
//
//   npm run system -- check <project> [<view>]...   what each picture rests on: errors, warnings, the backlog
//   npm run system -- extract <project> [<name>]... run the extractors .shchn/config.yaml lists; pin the reports that are done
//   npm run system -- capture <project> [<name>]... run the commands it lists under capture:, keeping each answer as evidence
//   npm run system -- fetch <project> [<name>]...   ask a service's API (cloudflare) for what its extractor reads, kept as a file
//   npm run system -- pin <project> <view>...       draw a report from its sources as they are now, from now on
//   npm run system -- place <project> <view>        the brief for placing its boxes; --write <file> writes the answer
//   npm run system -- scene <project> <view>        the scene as JSON: which component draws what
//   npm run system -- draw <project> <view> ...     the scripts that draw it in Figma (see `draw --help`)
//   npm run system -- svg <project> <view>          the same picture as one standalone SVG, or a PNG, with no Figma; --body: the picture alone
//   npm run system -- text <project> <view>         the frame's text (eyebrow, title, summary, source) for the page a body-only image is on
//   npm run system -- web <project> <view>          the laid-out scene as JSON (shchn.scene/1), for a page that draws it
//   npm run system -- teaser <project> <view>       the report as a card for the team's chat, as PNG
//   npm run system -- serve <project>               serve the views for the Figma plugin
//   npm run system -- plugin                        build the Figma plugin into out/figma-plugin
//   npm run system -- library                       the script that reads the library's index from the design file
//   npm run system -- site <project> [--out <dir>]  the progress site: a page over the plans and their reports (docs/system-site.md)
//
// <project> is the folder that holds .shchn/. Free: reads local files and git, and only
// `extract compose` runs a program (docker compose config), and `capture` the commands
// the project's config lists.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { backlogByKind, checkView, leftOut } from "../src/core/system/check";
import { SystemModelError } from "../src/core/system/model";
import { planStatus } from "../src/core/system/plan";
import { stripOf } from "../src/core/system/scene";
import { pinOf, selectView } from "../src/core/system/view";
import { fail } from "./lib/cli";
import { dataFor } from "./lib/systemPin";
import { loadProject, viewOf } from "./lib/systemProject";

const USAGE = "Usage: npm run system -- <check|extract|capture|fetch|pin|place|scene|draw|svg|text|web|teaser|serve|plugin|library|assets|site> [<project>] [...]";

const [command, ...rest] = process.argv.slice(2);

async function main(): Promise<void> {
  switch (command) {
    case "check":
      return check(rest);
    case "extract":
      return (await import("./lib/systemExtract")).extractCommand(rest);
    case "capture":
      return (await import("./lib/systemExtract")).captureCommand(rest);
    case "fetch":
      return (await import("./lib/systemExtract")).fetchCommand(rest);
    case "pin":
      return (await import("./lib/systemPin")).pinCommand(rest);
    case "place":
      return (await import("./lib/systemPlace")).placeCommand(rest);
    case "plugin":
      return (await import("./lib/systemPlugin")).pluginCommand(rest);
    case "teaser":
      return (await import("./lib/systemTeaser")).teaserCommand(rest);
    case "web":
      return (await import("./lib/systemWeb")).webCommand(rest);
    case "svg":
      return (await import("./lib/systemSvg")).svgCommand(rest);
    case "text":
      return (await import("./lib/systemSvg")).textCommand(rest);
    case "assets":
      return (await import("./lib/systemAssets")).assetsCommand(rest);
    case "library":
      process.stdout.write(readFileSync(new URL("./figma/libraryIndex.js", import.meta.url), "utf8"));
      return;
    case "site":
      return (await import("./lib/systemSite")).siteCommand(rest);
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
    const data = dataFor(project, view);
    const result = checkView(data.model, view);
    try {
      stripOf(view, data.plans);
    } catch (error) {
      result.errors.push(error instanceof Error ? error.message : String(error));
    }
    const pin = pinOf(view);
    if (pin) result.warnings.unshift(`pinned: drawn from ${data.from === "lock" ? "its lock" : "its sources"} at ${Object.entries(pin).map(([n, c]) => `${n} ${c.slice(0, 9)}`).join(", ")}`);
    else if (view.status && isDone(view.status)) result.warnings.unshift("its phase is done and it still follows HEAD: run `npm run system -- pin` (or `extract`, which pins it)");
    result.warnings.push(...data.notes);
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
      const left = leftOut(selectView(data.model, view));
      if (left.elements.length > 0) process.stdout.write(`  in the model, not on the picture: ${left.elements.join(", ")}\n`);
    }
    if (result.errors.length > 0) failed = true;
  }
  if (failed) process.exit(1);
}

function isDone(status: string): boolean {
  try {
    return planStatus(status, "status") === "done";
  } catch {
    return false;
  }
}

main().catch((error: unknown) => {
  if (error instanceof SystemModelError) fail(error.message);
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
});
