import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { cardOf, cardSvg } from "../../src/core/system/card";
import { FONTS } from "../../src/core/system/svg";
import { fail } from "./cli";
import { loadFonts } from "./systemFonts";
import { type PictureData, dataFor } from "./systemPin";
import { type Project, loadProject, viewOf } from "./systemProject";
import { type Picture, assetsOf, renderPng } from "./systemSvg";

// A report as the card for the team's chat (src/core/system/card.ts), from the view's
// `card:` block, its model and its plan, with no Figma and no LLM:
//
//   npm run system -- teaser <project> <view> --png card.png [--svg card.svg] [--scale 2]
//
// The PNG is 1200 px wide at scale 1, 2400 at the default 2, and the same bytes every run.

/** The view's card as SVG, its fonts embedded. `data` as for `svgOf`. */
export async function teaserSvgOf(project: Project, viewId: string, data?: PictureData): Promise<Picture> {
  const view = viewOf(project, viewId);
  const from = data ?? dataFor(project, view);
  const card = cardOf(from.model, view, view.plan ? from.plans.get(view.plan.id) : undefined);
  const fonts = await loadFonts();
  const result = cardSvg(card, { assets: assetsOf(), measure: fonts.measure });
  return { ...result, svg: result.svg.replace(FONTS, await fonts.fontFaces(result.glyphs)) };
}

/** The view's card as PNG, at `scale` (2 by default): what the chat post shows first. */
export async function teaserOf(project: Project, viewId: string, data?: PictureData, scale = 2): Promise<Buffer> {
  return renderPng(await teaserSvgOf(project, viewId, data), scale);
}

export async function teaserCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { png: { type: "string" }, svg: { type: "string" }, scale: { type: "string", default: "2" } } });
  const [root, viewId] = positionals;
  if (!root || !viewId || (!values.png && !values.svg)) fail("Usage: npm run system -- teaser <project> <view> --png card.png [--svg card.svg] [--scale 2]");
  const project = loadProject(root);
  const picture = await teaserSvgOf(project, viewId);
  if (values.svg) writeFileSync(values.svg, picture.svg);
  if (values.png) writeFileSync(values.png, await renderPng(picture, Number(values.scale)));
  process.stderr.write(`Wrote ${[values.svg, values.png].filter(Boolean).join(" and ")} (${picture.width}×${picture.height})\n`);
}
