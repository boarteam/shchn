import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fail } from "./cli";

// The design system's icons and logos as SVG, for pictures drawn without Figma
// (src/core/system/svg.ts). Figma exports a frame of components as one SVG, every
// component a group whose id is its name, in the frame's coordinates. This cuts each
// group out, moves it to its own origin and keeps only the definitions it uses
// (a clip path, a gradient), their ids made its own:
//
//   npm run system -- assets --sheet icons.svg --sheet logos.svg --at positions.json
//
// positions.json gives each component's place on its sheet, { "Icon/Service": [x, y, w, h] },
// as the library's frames have them. The result is tools/figma/assets.json.

export interface Asset {
  w: number;
  h: number;
  /** The component's drawing, from its own top-left corner, with its definitions first. */
  svg: string;
}

/** The element starting at `start` (an opening tag of `tag`), to its balanced closing tag. */
function element(text: string, start: number, tag: string): string {
  const open = new RegExp(`<${tag}[\\s>/]|</${tag}>`, "g");
  open.lastIndex = start;
  let depth = 0;
  for (let m = open.exec(text); m; m = open.exec(text)) {
    if (m[0].startsWith("</")) depth--;
    else {
      const end = text.indexOf(">", m.index);
      if (text[end - 1] !== "/") depth++;
      else if (depth === 0) return text.slice(start, end + 1);
    }
    if (depth === 0) return text.slice(start, open.lastIndex);
  }
  throw new Error(`no end to the <${tag}> at ${start}`);
}

/** Every definition of a sheet, by id. */
function definitions(sheet: string): Map<string, string> {
  const defs = new Map<string, string>();
  const at = sheet.indexOf("<defs>");
  if (at < 0) return defs;
  const block = element(sheet, at, "defs");
  for (const m of block.matchAll(/<([a-zA-Z]+)\s+id="([^"]+)"/g)) {
    const index = m.index ?? 0;
    defs.set(m[2] as string, element(block, index, m[1] as string));
  }
  return defs;
}

/** Each named group of the sheets, cut out to its own origin. */
export function assetsFromSheets(sheets: string[], positions: Record<string, [number, number, number, number]>): Record<string, Asset> {
  const out: Record<string, Asset> = {};
  for (const sheet of sheets) {
    const defs = definitions(sheet);
    for (const [name, [x, y, w, h]] of Object.entries(positions)) {
      const at = sheet.indexOf(`<g id="${name}"`);
      if (at < 0) continue;
      let body = element(sheet, at, "g").replace(/\s+id="[^"]*"/g, "");
      // The definitions it uses, and the ones they use, under ids of its own
      const used: string[] = [];
      const visit = (text: string): void => {
        for (const m of text.matchAll(/url\(#([^)]+)\)/g)) {
          const id = m[1] as string;
          if (used.includes(id) || !defs.has(id)) continue;
          used.push(id);
          visit(defs.get(id) as string);
        }
      };
      visit(body);
      const prefix = `${name.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}-`;
      let ownDefs = used.map((id) => defs.get(id) as string).join("");
      for (const id of used) {
        const own = prefix + id;
        body = body.split(`url(#${id})`).join(`url(#${own})`);
        ownDefs = ownDefs.split(`url(#${id})`).join(`url(#${own})`).split(`id="${id}"`).join(`id="${own}"`);
      }
      out[name] = { w, h, svg: `${ownDefs ? `<defs>${ownDefs}</defs>` : ""}<g transform="translate(${-x} ${-y})">${body}</g>`.replace(/>\s+</g, "><") };
    }
  }
  return out;
}

export function assetsCommand(args: string[]): void {
  const { values } = parseArgs({ args, options: { sheet: { type: "string", multiple: true }, at: { type: "string" }, out: { type: "string" } } });
  if (!values.sheet?.length || !values.at) fail("Usage: npm run system -- assets --sheet <frame.svg>... --at <positions.json> [--out tools/figma/assets.json]");
  const positions = JSON.parse(readFileSync(values.at, "utf8")) as Record<string, [number, number, number, number]>;
  const assets = assetsFromSheets(values.sheet.map((f) => readFileSync(f, "utf8")), positions);
  const missing = Object.keys(positions).filter((n) => !assets[n]);
  if (missing.length > 0) fail(`not on any sheet: ${missing.join(", ")}`);
  const out = values.out ?? new URL("../figma/assets.json", import.meta.url).pathname;
  const sorted = Object.fromEntries(Object.entries(assets).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(
    out,
    `${JSON.stringify({ about: "The design system's icons and logos as SVG, each from its own top-left corner, for pictures drawn without Figma. Written by `npm run system -- assets` from the library's exported frames.", read: new Date().toISOString().slice(0, 10), assets: sorted }, null, 2)}\n`,
  );
  process.stderr.write(`Wrote ${Object.keys(assets).length} assets to ${out}\n`);
}
