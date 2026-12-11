import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

// `npm run system -- plugin [--port 4519] [--out out/figma-plugin]` builds the shchn plugin for
// Figma's desktop app from the same runtime the connector's scripts carry:
//
//   manifest.json  a development plugin, allowed to reach the local server and nothing else
//   code.js        the plugin's main code: tools/figma/systemRuntime.js and libraryIndex.js, each
//                  wrapped in a function, answering the window's requests to measure, draw or index
//   ui.html        the window (tools/figma/plugin/ui.html), which talks to `npm run system -- serve`
//
// Import it once in Figma's desktop app (Plugins → Development → Import plugin from manifest…,
// out/figma-plugin/manifest.json); after that a rebuild needs no import, Figma reads the files
// again on each run.

const here = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

export function pluginFiles(port: number): Record<string, string> {
  const manifest = {
    name: "shchn: draw a system",
    id: "shchn-system-pictures-development",
    api: "1.0.0",
    main: "code.js",
    ui: "ui.html",
    editorType: ["figma"],
    documentAccess: "dynamic-page",
    networkAccess: {
      allowedDomains: ["none"],
      devAllowedDomains: [`http://localhost:${port}`],
      reasoning: "It reads the pictures to draw from shchn's server on this machine.",
    },
  };
  const code = [
    "// Built by `npm run system -- plugin` in shchn. Do not edit: change tools/figma/systemRuntime.js.",
    "figma.showUI(__html__, { width: 380, height: 460, themeColors: true });",
    "async function runPass(INPUT) {",
    here("../figma/systemRuntime.js"),
    "}",
    "async function runIndex() {",
    here("../figma/libraryIndex.js"),
    "}",
    "figma.ui.onmessage = async (msg) => {",
    "  if (msg.type === 'close') return figma.closePlugin();",
    "  try {",
    "    const result = msg.type === 'index' ? await runIndex() : await runPass(msg.input);",
    "    if (result && result.error) throw new Error(result.error);",
    "    figma.ui.postMessage({ id: msg.id, result });",
    "  } catch (e) {",
    "    figma.ui.postMessage({ id: msg.id, error: e && e.message ? e.message : String(e) });",
    "  }",
    "};",
    "",
  ].join("\n");
  return {
    "manifest.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "code.js": code,
    "ui.html": here("../figma/plugin/ui.html").replaceAll("__PORT__", String(port)),
  };
}

export function pluginCommand(args: string[]): void {
  const { values } = parseArgs({ args, options: { port: { type: "string", default: "4519" }, out: { type: "string", default: "out/figma-plugin" } } });
  const dir = resolve(values.out);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(pluginFiles(Number(values.port)))) writeFileSync(join(dir, name), text);
  process.stderr.write(`Built the plugin in ${dir}. Import ${join(dir, "manifest.json")} once in Figma's desktop app: Plugins → Development → Import plugin from manifest…\n`);
}
