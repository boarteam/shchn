import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { postOf } from "../src/core/system/post";
import { type SitePlanInput, addressProblem, latestReport, siteData, siteJson } from "../src/core/system/site";
import { type View } from "../src/core/system/view";
import { type PictureMakers, bundleOf, buildSite, siteSettings, writeBundle } from "../tools/lib/systemSite";
import { type Project, loadProject } from "../tools/lib/systemProject";

const SHOP = new URL("../examples/system/shop/", import.meta.url).pathname;
const NAMES: Record<string, string> = { "1": "The kit, rehearsed on a laptop", "2a": "Payments, read", "2b": "Payments, written", "3": "Watched from outside", "4": "On a host" };

/** The Shop's project, its installation plan given the names a reader sees, as the plan file will carry them. */
function namedShop(): Project {
  const project = loadProject(SHOP);
  const plan = project.plans.get("installation") as SitePlanInput;
  const named: SitePlanInput = { ...plan, title: "Installation", groups: { "2": "Payments" }, phases: plan.phases.map((p) => ({ ...p, name: NAMES[p.id] })) };
  project.plans.set("installation", named);
  return project;
}

const shopInput = (project: Project) => ({ title: "The shop: progress", plans: [...project.plans.values()] as SitePlanInput[], views: [...project.views.values()] });

const fakeMakers: PictureMakers = {
  svg: (_p, id) => ({ svg: `<svg xmlns="http://www.w3.org/2000/svg" data-view="${id}"/>` }),
  teaser: (_p, id) => Buffer.from(`teaser ${id}`),
  png: (_p, id) => Buffer.from(`png ${id}`),
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "shchn-site-"));
  dirs.push(d);
  return d;
};

describe("the site's data", () => {
  it("lists every phase by its name, and links a report to its phase", () => {
    const { data, errors } = siteData({ ...shopInput(namedShop()), pictures: { "installation-1": "pictures/installation-1.svg" } });
    expect(errors).toEqual([]);
    const plan = data.plans[0];
    expect(plan?.title).toBe("Installation");
    expect(plan?.groups).toEqual({ "2": "Payments" });
    expect(plan?.phases.map((p) => [p.id, p.name, p.report])).toEqual([
      ["1", "The kit, rehearsed on a laptop", "installation-1"],
      ["2a", "Payments, read", null],
      ["2b", "Payments, written", null],
      ["3", "Watched from outside", null],
      ["4", "On a host", null],
    ]);
    expect(plan?.phases.map((p) => p.status)).toEqual(["in review", "not started", "not started", "not started", "not started"]);
    expect(data.reports).toHaveLength(1);
    expect(data.reports[0]).toMatchObject({ id: "installation-1", plan: "installation", phase: "1", view: "installation-1", status: "in review", picture: "pictures/installation-1.svg" });
    expect(latestReport(data)?.id).toBe("installation-1");
  });

  it("refuses a plan whose phases have no names, naming each", () => {
    const { errors } = siteData(shopInput(loadProject(SHOP)));
    expect(errors).toContain("plans/installation: no title: the page names every plan");
    expect(errors.filter((e) => e.includes("has no name"))).toHaveLength(5);
  });

  it("refuses an address a page cannot be opened at", () => {
    expect(addressProblem("installation-1a")).toBeUndefined();
    expect(addressProblem("Installation-1a")).toMatch(/lowercase/);
    expect(addressProblem("main_app")).toMatch(/lowercase/);
    expect(addressProblem("settings")).toMatch(/keeps for itself/);
    expect(addressProblem("comment-12")).toMatch(/keeps for itself/);
    const project = namedShop();
    const plan = project.plans.get("installation") as SitePlanInput;
    const { errors } = siteData({ ...shopInput(project), plans: [{ ...plan, id: "Installation" }], views: [] });
    expect(errors.some((e) => e.includes("the plan's id"))).toBe(true);
  });

  it("refuses two reports on one phase", () => {
    const project = namedShop();
    const view = [...project.views.values()][0] as View;
    const { errors } = siteData({ ...shopInput(project), views: [view, { ...view, id: "installation-1-again" }] });
    expect(errors).toEqual(["views/installation-1-again: reports on installation-1, as views/installation-1 does: a phase has one report"]);
  });

  it("writes site.json with its keys in order, whatever order they were made in", () => {
    const { data } = siteData(shopInput(namedShop()));
    const text = siteJson(data);
    expect(Object.keys(JSON.parse(text))).toEqual(["plans", "reports", "title"]);
    expect(Object.keys(JSON.parse(text).reports[0])).toEqual(["asOf", "built", "goal", "id", "phase", "picture", "plan", "status", "title", "view"]);
    expect(siteJson(JSON.parse(text))).toBe(text);
  });
});

describe("the post", () => {
  it("says the phase, its status and what it built, and links to the phase, with no next step", () => {
    const { data } = siteData(shopInput(namedShop()));
    const post = postOf(data, "installation-1", "https://example.com/progress#somewhere");
    expect(post.text).toBe("Installation, phase 1 is in review. Everything here is rehearsed on a laptop, with an emulator for the payment provider: nothing runs on a server yet.");
    expect(post.url).toBe("https://example.com/progress#installation-1");
    expect(post.label).toBe("Open phase 1");
    expect(post.markdown).toBe(`${post.text}\n\n[Open phase 1](https://example.com/progress#installation-1)\n`);
  });
});

describe("the bundle", () => {
  it("is the same bytes from the same sources", async () => {
    const project = namedShop();
    const settings = { title: "The shop: progress", page: "https://example.com/progress" };
    const one = temp();
    const two = temp();
    const first = writeBundle(join(one, "site"), (await bundleOf(project, settings, fakeMakers)).files);
    const second = writeBundle(join(two, "site"), (await bundleOf(namedShop(), settings, fakeMakers)).files);
    expect(first).toEqual(["index.html", "pictures/installation-1.svg", "posts/installation-1/picture.png", "posts/installation-1/post.md", "posts/installation-1/teaser.png", "site.json"]);
    expect(second).toEqual(first);
    for (const f of first) expect(readFileSync(join(two, "site", f))).toEqual(readFileSync(join(one, "site", f)));
  });

  it("says what it left out while the pictures' functions are not there", async () => {
    const { files, notes } = await bundleOf(namedShop(), { title: "The shop: progress" }, {});
    expect([...files.keys()].sort()).toEqual(["index.html", "site.json"]);
    expect(notes).toEqual(["no pictures: the pictures' svgOf is not there yet", "no posts: config.yaml's site.page, the address the posts link to, is not set"]);
  });

  it("empties a site folder it built before, and leaves any other folder that holds files alone", async () => {
    const out = join(temp(), "site");
    const { files } = await bundleOf(namedShop(), { title: "T" }, fakeMakers);
    writeBundle(out, files);
    writeFileSync(join(out, "stale.txt"), "left from an older build");
    writeBundle(out, files);
    expect(readdirSync(out)).not.toContain("stale.txt");
    const other = temp();
    writeFileSync(join(other, "notes.md"), "mine");
    expect(() => writeBundle(other, files)).toThrow(/not a site folder/);
    expect(readFileSync(join(other, "notes.md"), "utf8")).toBe("mine");
  });

  it("reads the site's settings from config.yaml, and stops on a project whose plans have no names", async () => {
    const root = temp();
    cpSync(SHOP, root, { recursive: true });
    const config = join(root, ".shchn", "config.yaml");
    expect(() => siteSettings(loadProject(root))).toThrow(/no site: section/);
    writeFileSync(config, `${readFileSync(config, "utf8")}\nsite:\n  title: "The shop: progress"\n  page: https://example.com/progress\n`);
    expect(siteSettings(loadProject(root))).toEqual({ title: "The shop: progress", page: "https://example.com/progress" });
    await expect(buildSite(root, join(root, "out"), {})).rejects.toThrow(/phase 1 has no name/);
  });
});
