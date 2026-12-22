import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { type Measures, layoutScene, missingMeasures } from "../../src/core/system/layout";
import { SystemModelError } from "../../src/core/system/model";
import { systemScene } from "../../src/core/system/scene";
import { FONTS, type SvgAsset, frameText, sceneSvg } from "../../src/core/system/svg";
import { fail } from "./cli";
import { loadFonts } from "./systemFonts";
import { type PictureData, dataFor } from "./systemPin";
import { type Project, loadProject, viewOf } from "./systemProject";

// A view as one standalone SVG, and as a PNG, from the same data as its Figma picture,
// with no Figma and no LLM:
//
//   npm run system -- svg <project> <view> [--out picture.svg] [--png picture.png] [--body | --full]
//   npm run system -- text <project> <view>          # the frame's text, for the page a body-only image is shown on
//
// With `--body`, or `defaults: { frame: page }` in config.yaml, the image is the picture and its
// legend alone, and its eyebrow, title, summary and source are the page's, printed by `text`.
//
// The boxes are at the sizes Figma measured, kept with the view in
// .shchn/measures/<view>.json (the measure pass writes it, through the plugin or the
// connector's `draw --measures`), so the SVG has the Figma picture's geometry. A pinned
// view is drawn from its sources at its commits (systemPin.ts), as everywhere else.

export const measuresFile = (project: Project, viewId: string): string => join(project.dir, "measures", `${viewId}.json`);

/** Keeps what the measure pass returned with the view, sorted, so that the same sizes give the same file. */
export function writeMeasures(project: Project, viewId: string, measures: Measures): string {
  const file = measuresFile(project, viewId);
  mkdirSync(dirname(file), { recursive: true });
  const sort = (o: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  const kept = { boxes: sort(measures.boxes), containers: sort(measures.containers), labels: sort(measures.labels), ...(measures.frame ? { frame: measures.frame } : {}) };
  writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
  return file;
}

export function readMeasures(project: Project, viewId: string): Measures {
  const file = measuresFile(project, viewId);
  if (!existsSync(file)) throw new SystemModelError(`${viewId} has not been measured: run the measure pass in Figma (the plugin, or \`draw --measures\`), which keeps ${file}`);
  const raw = JSON.parse(readFileSync(file, "utf8")) as { measures?: Measures } & Measures;
  return raw.measures ?? raw;
}

let assetCache: Record<string, SvgAsset> | undefined;
/** The library's icons and logos, from tools/figma/assets.json. */
export function assetsOf(): Record<string, SvgAsset> {
  assetCache ??= (JSON.parse(readFileSync(new URL("../figma/assets.json", import.meta.url), "utf8")) as { assets: Record<string, SvgAsset> }).assets;
  return assetCache;
}

export interface Picture {
  svg: string;
  width: number;
  height: number;
  glyphs: Map<string, Set<string>>;
}

/** The view as one standalone SVG, its fonts embedded. `data` is what it is drawn from: `dataFor`'s by default; `body`, the picture alone, the project's `defaults.frame` by default. */
export async function svgOf(project: Project, viewId: string, data?: PictureData, body = project.config.defaults.frame === "page"): Promise<Picture> {
  const view = viewOf(project, viewId);
  const from = data ?? dataFor(project, view);
  const scene = systemScene(from.model, view, from.plans);
  const measures = readMeasures(project, viewId);
  const missing = missingMeasures(scene, measures);
  if (missing.length > 0) throw new SystemModelError(`${viewId}: no measure for ${missing.join(", ")}: the picture changed since it was measured; run the measure pass again`);
  const placement = await layoutScene(scene, measures);
  const fonts = await loadFonts();
  const result = sceneSvg(scene, placement, { assets: assetsOf(), measure: fonts.measure, body });
  return { ...result, svg: result.svg.replace(FONTS, await fonts.fontFaces(result.glyphs)) };
}

/** The view's full picture as PNG: its SVG rendered by resvg, at `scale` (2 by default, as the teaser: a post's image is read on screens of two pixels to the point, where one at 1× blurs). `data` as for `svgOf`; the same bytes every run. */
export async function pngOf(project: Project, viewId: string, data?: PictureData, scale = 2, body?: boolean): Promise<Buffer> {
  return renderPng(await svgOf(project, viewId, data, body), scale);
}

/** The view's frame text, as the page that shows its body-only image prints it. */
export function textOf(project: Project, viewId: string, data?: PictureData): string {
  const view = viewOf(project, viewId);
  const from = data ?? dataFor(project, view);
  return frameText(systemScene(from.model, view, from.plans));
}

export function textCommand(args: string[]): void {
  const { positionals } = parseArgs({ args, allowPositionals: true });
  const [root, viewId] = positionals;
  if (!root || !viewId) fail("Usage: npm run system -- text <project> <view>");
  process.stdout.write(textOf(loadProject(root), viewId));
}

/** A picture as PNG, by resvg, at `scale`, set in the same font subsets: the same bytes every run. */
export async function renderPng(picture: Picture, scale = 1): Promise<Buffer> {
  const { Resvg } = await import("@resvg/resvg-js");
  const fonts = await loadFonts();
  const dir = mkdtempSync(join(tmpdir(), "shchn-fonts-"));
  try {
    const files = (await fonts.sfntSubsets(picture.glyphs)).map(({ key, data }) => {
      const file = join(dir, `${key.replace(/\s+/g, "-")}.ttf`);
      writeFileSync(file, data);
      return file;
    });
    // resvg finds a font file by the family it calls itself, one per weight ("Inter SemiBold"), not by CSS's family and weight
    const svg = picture.svg.replace(/font-family="([^"]+)" font-weight="(\d+)"/g, (whole, family: string, weight: string) => {
      const own = fonts.ownFamily(`${family} ${weight}`);
      return own ? `font-family="${own}" font-weight="${weight}"` : whole;
    });
    const resvg = new Resvg(svg, { fitTo: { mode: "zoom", value: scale }, font: { loadSystemFonts: false, fontFiles: files, defaultFontFamily: "Inter" } });
    return resvg.render().asPng();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function svgCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" }, png: { type: "string" }, scale: { type: "string", default: "1" }, body: { type: "boolean" }, full: { type: "boolean" } },
  });
  const [root, viewId] = positionals;
  if (!root || !viewId) fail("Usage: npm run system -- svg <project> <view> [--out picture.svg] [--png picture.png [--scale 2]] [--body | --full]");
  if (values.body && values.full) fail("--body and --full: one or the other");
  const project = loadProject(root);
  const picture = await svgOf(project, viewId, undefined, values.body ? true : values.full ? false : undefined);
  if (values.out) {
    writeFileSync(values.out, picture.svg);
    process.stderr.write(`Wrote ${values.out} (${picture.width}×${picture.height}, ${picture.svg.length} characters)\n`);
  } else if (!values.png) process.stdout.write(picture.svg);
  if (values.png) {
    writeFileSync(values.png, await renderPng(picture, Number(values.scale)));
    process.stderr.write(`Wrote ${values.png}\n`);
  }
}
