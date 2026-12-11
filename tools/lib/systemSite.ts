import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { SystemModelError } from "../../src/core/system/model";
import { postOf } from "../../src/core/system/post";
import { type SitePlanInput, reportAddress, siteData, siteJson } from "../../src/core/system/site";
import { type SceneJson, stableJson } from "../../src/core/system/web";
import { fail } from "./cli";
import { type Project, loadProject } from "./systemProject";

// `npm run system -- site <project> [--out <dir>] [--audience team|owner]`: the progress site, built from the
// project's .shchn/ alone, with no network and no LLM (docs/system-site.md). It writes
// a folder that a host serves as it is:
//
//   index.html                 the page: tools/site/index.html, the same bytes on every build
//   viewer.js                  what draws a scene in the page: src/web/system/, bundled
//   fonts.css                  Inter and JetBrains Mono, whole, as data: URLs
//   site.json                  the plans, their phases and the reports (src/core/system/site.ts)
//   scenes/<report>.json       each report's scene, exported by the pictures' sceneJsonOf: the page draws it
//   posts/<report>/post.md     the post for the team's chat (src/core/system/post.ts)
//   posts/<report>/teaser.png  its teaser card, and picture.png, the full picture: the pictures' to draw
//
// The page carries no picture file: it draws each report itself. Images are the post's only.
//
// The same sources give the same bytes. The project's config.yaml says what the page
// needs that no picture does:
//
//   site:
//     title: "The shop: progress"            # the page's title
//     page: https://example.com/progress     # where it is published: the posts' links start here; or one
//                                            # address per reader, { team: …, owner: … }, each build's own
//     plans: [installation, payments]        # the order of the plans' buttons; by id when left out
//     stages: { 1: The kit, 2: Payments }    # the delivery's stages by number: the overview's columns

export interface SiteSettings {
  title: string;
  /** Where the page is published, which the posts link to: one address, or one per audience. */
  page?: string | Partial<Record<Audience, string>>;
  plans?: string[];
  /** The delivery's stages by number, with their names: the overview's columns. */
  stages?: Record<string, string>;
  /**
   * Who the page is for. `team` (the default): a part's words, and no technical details: the scenes carry
   * no facts and no commits. `owner`: the facts too, each with where it was read.
   */
  audience?: Audience;
}

export const AUDIENCES = ["team", "owner"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** A scene as a page for the team gets it: the same picture and words, with no facts and no commits, the plan's included. */
export function forTeam(json: string): string {
  const scene = JSON.parse(json) as SceneJson;
  return stableJson({ ...scene, facts: {}, sources: { ...scene.sources, commits: {} }, ...(scene.plan ? { plan: { ...scene.plan, read: [] } } : {}) });
}

/** What the pictures side makes, where it can: each is looked up when the site is built. */
export interface PictureMakers {
  /** The laid-out scene as JSON, which the page draws. */
  scene?: (project: Project, viewId: string) => string | Promise<string>;
  teaser?: (project: Project, viewId: string) => Buffer | Promise<Buffer>;
  png?: (project: Project, viewId: string) => Buffer | Promise<Buffer>;
}

const TEMPLATE = new URL("../site/index.html", import.meta.url);
const VIEWER = new URL("../../src/web/system/viewer.ts", import.meta.url).pathname;

/** The page's renderer as one script, bundled by Vite: the same source gives the same bytes. */
export async function viewerJs(): Promise<string> {
  const { build } = await import("vite");
  const result = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, minify: true, lib: { entry: VIEWER, name: "ShchnScene", formats: ["iife"], fileName: () => "viewer.js" } },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Array<{ output?: Array<{ type: string; code?: string }> }>;
  const chunk = outputs.flatMap((o) => o.output ?? []).find((c) => c.type === "chunk");
  if (!chunk?.code) throw new SystemModelError("the viewer was not bundled: Vite gave no script");
  return chunk.code;
}

/** The fonts the scenes are set in, whole, as @font-face rules with data: URLs, which every host lets a page load. */
export async function fontsCss(): Promise<string> {
  const { fontFiles } = await import("./systemFonts");
  return Object.entries(fontFiles())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, file]) => {
      const [family, weight] = [key.replace(/ \d+$/, ""), key.split(" ").at(-1)];
      return `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;font-display:block;src:url(data:font/woff2;base64,${readFileSync(file).toString("base64")}) format("woff2")}\n`;
    })
    .join("");
}

export function siteSettings(project: Project): SiteSettings {
  const file = join(project.dir, "config.yaml");
  const raw = existsSync(file) ? (parse(readFileSync(file, "utf8")) as Record<string, unknown> | null) : null;
  const site = raw?.site;
  if (site === undefined || site === null) throw new SystemModelError(`${file}: no site: section. It needs at least site.title`);
  if (typeof site !== "object" || Array.isArray(site)) throw new SystemModelError(`${file}: site: expected a mapping`);
  const s = site as Record<string, unknown>;
  for (const key of Object.keys(s)) {
    if (!["title", "page", "plans", "stages"].includes(key)) throw new SystemModelError(`${file}: site: unknown key "${key}". Known keys: title, page, plans, stages`);
  }
  if (typeof s.title !== "string" || s.title.trim() === "") throw new SystemModelError(`${file}: site.title: expected the page's title`);
  if (s.page !== undefined && typeof s.page !== "string") {
    const bad = `${file}: site.page: expected the address it is published at, or one per audience (${AUDIENCES.map((a) => `${a}: …`).join(", ")})`;
    if (typeof s.page !== "object" || s.page === null || Array.isArray(s.page)) throw new SystemModelError(bad);
    const entries = Object.entries(s.page);
    if (entries.length === 0 || entries.some(([k, v]) => !(AUDIENCES as readonly string[]).includes(k) || typeof v !== "string")) throw new SystemModelError(bad);
  }
  if (s.plans !== undefined && !(Array.isArray(s.plans) && s.plans.every((p) => typeof p === "string"))) throw new SystemModelError(`${file}: site.plans: expected a list of plan ids`);
  let stages: Record<string, string> | undefined;
  if (s.stages !== undefined) {
    if (typeof s.stages !== "object" || s.stages === null || Array.isArray(s.stages)) throw new SystemModelError(`${file}: site.stages: expected a stage's name by its number`);
    stages = {};
    for (const [n, name] of Object.entries(s.stages)) {
      if (!/^\d+$/.test(n) || typeof name !== "string") throw new SystemModelError(`${file}: site.stages.${n}: expected a stage's number and its name`);
      stages[n] = name;
    }
  }
  return { title: s.title, ...(s.page ? { page: s.page as SiteSettings["page"] } : {}), ...(s.plans ? { plans: s.plans as string[] } : {}), ...(stages ? { stages } : {}) };
}

/** The pictures side's functions, where its modules have them: they are not this module's to write. */
export async function pictureMakers(): Promise<PictureMakers> {
  const load = async (name: string): Promise<Record<string, unknown>> => {
    try {
      return (await import(name)) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const web = await load("./systemWeb");
  const svg = await load("./systemSvg");
  const teaser = await load("./systemTeaser");
  return {
    ...(typeof web.sceneJsonOf === "function" ? { scene: web.sceneJsonOf as PictureMakers["scene"] } : {}),
    ...(typeof teaser.teaserOf === "function" ? { teaser: teaser.teaserOf as PictureMakers["teaser"] } : {}),
    ...(typeof svg.pngOf === "function" ? { png: svg.pngOf as PictureMakers["png"] } : {}),
  };
}

/** The plans in the page's order, each with the names a reader sees, where its file gives them. */
function plansOf(project: Project, settings: SiteSettings): SitePlanInput[] {
  const ids = settings.plans ?? [...project.plans.keys()].sort();
  return ids.map((id) => {
    const plan = project.plans.get(id);
    if (!plan) throw new SystemModelError(`${join(project.dir, "config.yaml")}: site.plans: no plan "${id}" in plans/. Plans: ${[...project.plans.keys()].join(", ") || "none"}`);
    return plan as SitePlanInput;
  });
}

/** The site's files, by their path in the folder, and what was left out and why. */
export async function bundleOf(project: Project, settings: SiteSettings, makers: PictureMakers): Promise<{ files: Map<string, string | Buffer>; notes: string[] }> {
  const plans = plansOf(project, settings);
  const views = [...project.views.values()].sort((a, b) => a.id.localeCompare(b.id));
  const notes: string[] = [];
  const files = new Map<string, string | Buffer>();

  const reporting = views.filter((v) => v.plan);
  const scenes: Record<string, string> = {};
  if (!makers.scene) notes.push("no scenes: the pictures' sceneJsonOf is not there yet, so the page draws no picture");
  for (const view of reporting) {
    if (!view.plan || !makers.scene) continue;
    const id = reportAddress(view.plan.id, view.plan.phase);
    const file = `scenes/${id}.json`;
    const json = await makers.scene(project, view.id);
    files.set(file, settings.audience === "owner" ? json : forTeam(json));
    scenes[id] = file;
  }

  if (makers.scene && settings.audience !== "owner") notes.push("built for the team: the scenes carry no technical details and no commits (--audience owner adds them)");
  const { data, errors, notes: shown } = siteData({ title: settings.title, plans, views, scenes, ...(settings.stages ? { stages: settings.stages } : {}) });
  if (errors.length > 0) throw new SystemModelError(`the site cannot be built:\n  ${errors.join("\n  ")}`);
  notes.push(...shown);
  files.set("index.html", readFileSync(TEMPLATE, "utf8"));
  files.set("viewer.js", await viewerJs());
  files.set("fonts.css", await fontsCss());
  files.set("site.json", siteJson(data));

  const audience = settings.audience ?? "team";
  const page = typeof settings.page === "object" ? settings.page[audience] : settings.page;
  if (!settings.page) notes.push("no posts: config.yaml's site.page, the address the posts link to, is not set");
  else if (!page) notes.push(`no posts: config.yaml's site.page gives no address for the ${audience}'s page, which the posts link to`);
  else {
    if (!makers.teaser) notes.push("posts without a teaser: the pictures' teaserOf is not there yet");
    if (!makers.png) notes.push("posts without the full picture as PNG: the pictures' pngOf is not there yet");
    for (const report of data.reports) {
      files.set(`posts/${report.id}/post.md`, postOf(data, report.id, page).markdown);
      const image = async (name: string, make: ((project: Project, viewId: string) => Buffer | Promise<Buffer>) | undefined): Promise<void> => {
        if (!make) return;
        try {
          files.set(`posts/${report.id}/${name}`, await make(project, report.view));
        } catch (error) {
          notes.push(`posts/${report.id}: no ${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      };
      await image("teaser.png", makers.teaser);
      await image("picture.png", makers.png);
    }
  }

  return { files, notes };
}

/** Writes the files into `out`, which it empties first; returns their paths, in order. */
export function writeBundle(out: string, files: Map<string, string | Buffer>): string[] {
  clearOut(out);
  const written = [...files.keys()].sort();
  for (const name of written) {
    const path = join(out, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, files.get(name) as string | Buffer);
  }
  return written;
}

/** Builds the project's site into `out`; returns what it wrote, and what it left out and why. */
export async function buildSite(root: string, out: string, makers: PictureMakers, audience: Audience = "team"): Promise<{ files: string[]; notes: string[] }> {
  const project = loadProject(root);
  const { files, notes } = await bundleOf(project, { ...siteSettings(project), audience }, makers);
  return { files: writeBundle(out, files), notes };
}

/** Empties a folder the site was built into before; refuses any other folder that holds files. */
function clearOut(out: string): void {
  if (!existsSync(out)) return;
  const entries = readdirSync(out);
  if (entries.length === 0) return;
  if (!entries.includes("site.json")) throw new SystemModelError(`${out} holds files and no site.json: not a site folder, so it is left as it is. Give --out an empty or new folder`);
  rmSync(out, { recursive: true, force: true });
}

export async function siteCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { out: { type: "string" }, audience: { type: "string", default: "team" } } });
  const [root] = positionals;
  if (!root) fail("Usage: npm run system -- site <project> [--out <dir>] [--audience team|owner]");
  if (!(AUDIENCES as readonly string[]).includes(values.audience)) fail(`--audience: one of ${AUDIENCES.join(", ")}`);
  const out = resolve(values.out ?? join("out", "site"));
  const { files, notes } = await buildSite(root, out, await pictureMakers(), values.audience as Audience);
  process.stdout.write(`${out}: ${files.length} files\n${files.map((f) => `  ${f}\n`).join("")}`);
  for (const note of notes) process.stdout.write(`note: ${note}\n`);
}
