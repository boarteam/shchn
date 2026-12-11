import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { postOf } from "../src/core/system/post";
import { type SitePlanInput, addressProblem, latestReport, siteData, siteJson } from "../src/core/system/site";
import { type View } from "../src/core/system/view";
import { aboutOf } from "../src/core/system/web";
import { loadModel } from "../src/core/system/model";
import { planFromMarkdown, stageOf } from "../tools/lib/extract/plan";
import { type PictureMakers, bundleOf, buildSite, siteSettings, writeBundle } from "../tools/lib/systemSite";
import { type Project, loadProject } from "../tools/lib/systemProject";

const SHOP = new URL("../examples/system/shop/", import.meta.url).pathname;

const shopInput = (project: Project) => ({ title: "The shop: progress", plans: [...project.plans.values()] as SitePlanInput[], views: [...project.views.values()] });

/** The Shop with its installation plan's names taken out, as a plan whose names nobody has given yet. */
function unnamedShop(): Project {
  const project = loadProject(SHOP);
  const { title: _title, groups: _groups, ...plan } = project.plans.get("installation") as SitePlanInput;
  const bare: SitePlanInput = { ...plan, phases: plan.phases.map(({ name: _name, ...p }) => p) };
  project.plans.set("installation", bare);
  return project;
}

const fakeMakers: PictureMakers = {
  scene: (_p, id) => `{"view":"${id}"}\n`,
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
    const { data, errors, notes } = siteData({ ...shopInput(loadProject(SHOP)), scenes: { "installation-1": "scenes/installation-1.json" } });
    expect(errors).toEqual([]);
    expect(notes).toEqual([]);
    const plan = data.plans[0];
    expect(plan?.title).toBe("The Shop's installation plan");
    expect(plan?.groups["2"]).toBe("Back it up, and watch it");
    expect(plan?.phases.map((p) => [p.id, p.name, p.report])).toEqual([
      ["1", "Build the kit, and rehearse it on a laptop", "installation-1"],
      ["2a", "Back it up, and bring it back", null],
      ["2b", "Watch it from outside", null],
      ["3", "Stand the server up", null],
      ["4", "Open the shop to customers", null],
    ]);
    // A reported phase shows its report's status, which says more than the plan does yet.
    expect(plan?.phases.map((p) => p.status)).toEqual(["in review", "not started", "not started", "not started", "not started"]);
    expect(data.reports).toHaveLength(1);
    expect(data.reports[0]).toMatchObject({ id: "installation-1", plan: "installation", phase: "1", view: "installation-1", status: "in review", scene: "scenes/installation-1.json" });
    expect(latestReport(data)?.id).toBe("installation-1");
  });

  it("gives each phase its stage, where its plan says, and the stages' names for the overview", () => {
    const project = loadProject(SHOP);
    const plan = project.plans.get("installation") as SitePlanInput;
    const staged: SitePlanInput = { ...plan, phases: plan.phases.map((p, i) => (i < 2 ? { ...p, stage: i + 1 } : p)) };
    const { data } = siteData({ ...shopInput(project), plans: [staged], stages: { "1": "The kit", "2": "Payments" } });
    expect(data.plans[0]?.phases.map((p) => p.stage)).toEqual([1, 2, null, null, null]);
    expect(data.stages).toEqual({ "1": "The kit", "2": "Payments" });
  });

  it("shows a plan and its phases by their ids where no names were given, and says so", () => {
    const { data, errors, notes } = siteData(shopInput(unnamedShop()));
    expect(errors).toEqual([]);
    expect(data.plans[0]?.title).toBe("installation");
    expect(data.plans[0]?.phases.map((p) => p.name)).toEqual(["1", "2a", "2b", "3", "4"]);
    expect(notes).toEqual(["plans/installation: no title, shown by its id", "plans/installation: 5 of 5 phases have no name and are shown by their ids (1, 2a, 2b, 3, 4)"]);
  });

  it("refuses an address a page cannot be opened at", () => {
    expect(addressProblem("installation-1a")).toBeUndefined();
    expect(addressProblem("Installation-1a")).toMatch(/lowercase/);
    expect(addressProblem("main_app")).toMatch(/lowercase/);
    expect(addressProblem("settings")).toMatch(/keeps for itself/);
    expect(addressProblem("comment-12")).toMatch(/keeps for itself/);
    const project = loadProject(SHOP);
    const plan = project.plans.get("installation") as SitePlanInput;
    const { errors } = siteData({ ...shopInput(project), plans: [{ ...plan, id: "Installation" }], views: [] });
    expect(errors.some((e) => e.includes("the plan's id"))).toBe(true);
  });

  it("refuses two reports on one phase", () => {
    const project = loadProject(SHOP);
    const view = [...project.views.values()][0] as View;
    const { errors } = siteData({ ...shopInput(project), views: [view, { ...view, id: "installation-1-again" }] });
    expect(errors).toEqual(["views/installation-1-again: reports on installation-1, as views/installation-1 does: a phase has one report"]);
  });

  it("writes site.json with its keys in order, whatever order they were made in", () => {
    const { data } = siteData(shopInput(loadProject(SHOP)));
    const text = siteJson(data);
    expect(Object.keys(JSON.parse(text))).toEqual(["plans", "reports", "stages", "title"]);
    expect(Object.keys(JSON.parse(text).reports[0])).toEqual(["asOf", "built", "goal", "id", "phase", "plan", "scene", "status", "title", "view"]);
    expect(siteJson(JSON.parse(text))).toBe(text);
  });
});

describe("a part's words", () => {
  it("are its brief, its explain and its details, written by a person, and nothing when it has none", () => {
    const fact = (value: unknown) => ({ value });
    expect(aboutOf({ brief: fact("nginx: /api to the API"), explain: fact("A switchboard."), details: fact("Its routes.\nWhy so."), tech: fact("nginx") })).toEqual({
      brief: "nginx: /api to the API",
      explain: "A switchboard.",
      details: "Its routes.\nWhy so.",
    });
    expect(aboutOf({ explain: fact("  A switchboard.  ") })).toEqual({ explain: "A switchboard." });
    expect(aboutOf({ brief: fact(""), explain: fact(3) })).toBeUndefined();
    expect(aboutOf(undefined)).toBeUndefined();
  });
});

describe("a line's words", () => {
  const hand = (words: string): { file: string; text: string } => ({
    file: "model/hand.yaml",
    text: `writer: hand
elements:
  - { id: api, kind: service, title: API }
  - { id: db, kind: store, type: database, title: Database }
relations:
  - { from: api, to: db, kind: calls }
${words}`,
  });

  it("are the hand fragment's, by the line's ends, as its state is", () => {
    const model = loadModel([hand(`words:\n  - { of: api -> db, brief: Rows as app, explain: The heart keeps its data., details: "Why so.\\nAnd how." }`)]);
    expect(model.words?.get("api -> db")).toEqual({ brief: "Rows as app", explain: "The heart keeps its data.", details: "Why so.\nAnd how." });
  });

  it("are refused for what is not a line, and from any writer but a person", () => {
    expect(() => loadModel([hand(`words:\n  - { of: db -> api, brief: Backwards }`)])).toThrow(/"db -> api" is not a relation/);
    expect(() => loadModel([hand(`words:\n  - { of: api, brief: An element }`)])).toThrow(/an element's words are its own brief, explain and details/);
    expect(() =>
      loadModel([hand(""), { file: "model/compose.yaml", text: "writer: compose\nwords:\n  - { of: api -> db, brief: From an extractor }\n" }]),
    ).toThrow(/only the hand fragment gives words/);
  });
});

describe("a plan's stages, read by the plan extractor", () => {
  it("takes the first number standing alone, never a phase's, and none on no stage", () => {
    expect(stageOf("Before 3; needs nobody")).toBe("3");
    expect(stageOf("**4**, its first step")).toBe("4");
    expect(stageOf("5, or any day before")).toBe("5");
    expect(stageOf("Before 4c; needs nobody")).toBeUndefined();
    expect(stageOf("No stage's chain: the frame's stage 3's shadow")).toBeUndefined();
    expect(stageOf("—")).toBeUndefined();
  });

  it("gives every phase the same share when the plan has no size per phase", () => {
    const md = ["# A plan", "", "| | # | Phase | Stage | Status |", "|---|---|---|---|---|", "| ✅ | 1 | First | 1 | Done |", "| ⬜ | 2a | Second | Before 3 | |", "| ⬜ | 2b | Third | — | |", ""].join("\n");
    const { plan } = planFromMarkdown(md, "a", { sizes: "equal", stage: "Stage", names: "plan" });
    expect(plan.phases.map((p) => [p.id, p.share, p.stage, p.name])).toEqual([
      ["1", 0.3333, 1, "First"],
      ["2a", 0.3333, 3, "Second"],
      ["2b", 0.3333, undefined, "Third"],
    ]);
    expect(planFromMarkdown(md, "a", { sizes: "equal", skip: ["1"] }).plan.phases.map((p) => [p.id, p.share])).toEqual([
      ["2a", 0.5],
      ["2b", 0.5],
    ]);
  });
});

describe("the post", () => {
  it("says the phase, its status and what it built, and links to the phase, with no next step", () => {
    const { data } = siteData(shopInput(loadProject(SHOP)));
    const post = postOf(data, "installation-1", "https://example.com/progress#somewhere");
    expect(post.text).toBe("The Shop's installation plan, phase 1 is in review. Everything here is rehearsed on a laptop, with an emulator for the payment provider: nothing runs on a server yet.");
    expect(post.text).not.toMatch(/next|2a/i);
    expect(post.url).toBe("https://example.com/progress#installation-1");
    expect(post.label).toBe("Open phase 1");
    expect(post.markdown).toBe(`${post.text}\n\n[Open phase 1](https://example.com/progress#installation-1)\n`);
  });
});

describe("the bundle", () => {
  it("is the same bytes from the same sources, with no picture file for the page", async () => {
    const settings = { title: "The shop: progress", page: "https://example.com/progress" };
    const one = temp();
    const two = temp();
    const first = writeBundle(join(one, "site"), (await bundleOf(loadProject(SHOP), settings, fakeMakers)).files);
    const second = writeBundle(join(two, "site"), (await bundleOf(loadProject(SHOP), settings, fakeMakers)).files);
    expect(first).toEqual(["fonts.css", "index.html", "posts/installation-1/picture.png", "posts/installation-1/post.md", "posts/installation-1/teaser.png", "scenes/installation-1.json", "site.json", "viewer.js"]);
    expect(second).toEqual(first);
    for (const f of first) expect(readFileSync(join(two, "site", f))).toEqual(readFileSync(join(one, "site", f)));
    // The page loads its renderer and its fonts from the folder, and nothing else from outside
    const script = readFileSync(join(one, "site", "viewer.js"), "utf8");
    expect(script).toMatch(/ShchnScene/);
    expect(script).toMatch(/shchn\.scene\/1/);
    expect(readFileSync(join(one, "site", "fonts.css"), "utf8").match(/@font-face/g)).toHaveLength(5);
    const page = readFileSync(join(one, "site", "index.html"), "utf8");
    expect(page).toMatch(/<script src="viewer\.js">/);
    expect(page).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    // What is under the phases is one band as wide as the window, its words on the column (no padding beyond it), for a
    // report, the overview and a line saying there is none alike; the picture's frame alone spans the window, less the
    // page's margin; full screen, the stage is the screen
    expect(page).toMatch(/\.band\{[^}]*margin-inline:calc\(50% - var\(--vw,100vw\)\/2\);padding:var\(--rp\) calc\(var\(--vw,100vw\)\/2 - 50%\) 24px\}/);
    for (const view of ["report band", "figure band", "ov band"]) expect(page).toContain(`class="${view}"`);
    expect(page).toMatch(/\.report \.shchn-view,\.report \.shchn-strip\.wide \.shchn-bars-frame\{margin-inline:calc\(50% - var\(--vw,100vw\)\/2 \+ var\(--gutter\)\)\}/);
    expect(page).toMatch(/\.report \.shchn-stage\.full \.shchn-view\{margin-inline:0\}/);
    // One column of 960 px, the PNG's text width, which every block of words fills; no padding under the band, which
    // runs to the bottom of the window
    expect(page).toContain(".page{max-width:calc(960px + 2 * var(--gutter));width:100%;margin:0 auto;padding:40px var(--gutter) 0;flex:1;");
    expect(page).toContain("#view>.band{flex:1}");
    // The open phase keeps its highlight whether or not it opens: its rule comes after a still row's
    expect(page.indexOf(".ph[aria-current=page],.ph[aria-current=page]:hover{")).toBeGreaterThan(page.indexOf(".ph.still:hover{"));
    // The rows that show the rest of the phases and hide them again say only that
    expect(page).toContain("rows+=more('data-more','Show more')");
    expect(page).toContain("more('data-less','Show less')");
    // A status chip is coloured by its status, not by being open
    expect(page).toContain('class="st ${KIND[x.status]||\'not\'}"');
    // Light only, as the pictures are: no dark scheme, whatever the reader's or the host's theme
    expect(page).toMatch(/color-scheme:light;/);
    expect(page).not.toMatch(/light-dark\(|prefers-color-scheme|data-theme=["']?dark|color-scheme:\s*(light\s+)?dark/);
  }, 60_000);

  it("gives the team a part's words and no technical details, and its owner both", async () => {
    const scene = JSON.stringify({
      schema: "shchn.scene/1",
      boxes: [{ id: "api", name: "API", about: { brief: "The API", explain: "The brain" } }],
      facts: { api: [{ fact: "image", value: "shop-api", writer: "compose", source: "deploy/compose.yml", repo: "self" }] },
      sources: { from: "head", commits: { self: { commit: "3f2a9c1", dirty: false } } },
      plan: { id: "installation", title: "Installation", read: [{ from: "handbook", commit: "8b0e4d2" }], steps: [] },
    });
    const makers: PictureMakers = { scene: () => scene };
    const team = JSON.parse((await bundleOf(loadProject(SHOP), { title: "T" }, makers)).files.get("scenes/installation-1.json") as string);
    expect(team.facts).toEqual({});
    expect(team.sources).toEqual({ from: "head", commits: {} });
    expect(team.plan).toEqual({ id: "installation", title: "Installation", read: [], steps: [] });
    expect(team.boxes[0].about).toEqual({ brief: "The API", explain: "The brain" });
    const owner = (await bundleOf(loadProject(SHOP), { title: "T", audience: "owner" }, makers)).files.get("scenes/installation-1.json");
    expect(owner).toBe(scene);
  }, 60_000);

  it("links each audience's posts to its own page, and writes none for an audience whose page is not given", async () => {
    const page = { team: "https://example.com/team", owner: "https://example.com/mine" };
    const post = async (settings: Parameters<typeof bundleOf>[1]) => (await bundleOf(loadProject(SHOP), settings, {})).files.get("posts/installation-1/post.md");
    expect(await post({ title: "T", page })).toMatch(/\(https:\/\/example\.com\/team#installation-1\)/);
    expect(await post({ title: "T", page, audience: "owner" })).toMatch(/\(https:\/\/example\.com\/mine#installation-1\)/);
    const { files, notes } = await bundleOf(loadProject(SHOP), { title: "T", page: { owner: page.owner } }, {});
    expect(files.has("posts/installation-1/post.md")).toBe(false);
    expect(notes).toContain("no posts: config.yaml's site.page gives no address for the team's page, which the posts link to");
  }, 60_000);

  it("says what it left out while the pictures' functions are not there", async () => {
    const { files, notes } = await bundleOf(loadProject(SHOP), { title: "The shop: progress" }, {});
    expect([...files.keys()].sort()).toEqual(["fonts.css", "index.html", "site.json", "viewer.js"]);
    expect(notes).toEqual([
      "no scenes: the pictures' sceneJsonOf is not there yet, so the page draws no picture",
      "no posts: config.yaml's site.page, the address the posts link to, is not set",
    ]);
  });

  it("empties a site folder it built before, and leaves any other folder that holds files alone", async () => {
    const out = join(temp(), "site");
    const { files } = await bundleOf(loadProject(SHOP), { title: "T" }, fakeMakers);
    writeBundle(out, files);
    writeFileSync(join(out, "stale.txt"), "left from an older build");
    writeBundle(out, files);
    expect(readdirSync(out)).not.toContain("stale.txt");
    const other = temp();
    writeFileSync(join(other, "notes.md"), "mine");
    expect(() => writeBundle(other, files)).toThrow(/not a site folder/);
    expect(readFileSync(join(other, "notes.md"), "utf8")).toBe("mine");
  });

  it("reads the site's settings from config.yaml, and builds the Shop from its own files", async () => {
    const root = temp();
    cpSync(SHOP, root, { recursive: true });
    const config = join(root, ".shchn", "config.yaml");
    expect(() => siteSettings(loadProject(root))).toThrow(/no site: section/);
    writeFileSync(config, `${readFileSync(config, "utf8")}\nsite:\n  title: "The shop: progress"\n  page: https://example.com/progress\n`);
    expect(siteSettings(loadProject(root))).toEqual({ title: "The shop: progress", page: "https://example.com/progress" });
    const withPage = (page: string) => writeFileSync(config, readFileSync(config, "utf8").replace(/\n {2}page:[^]*$/, `\n  page: ${page}\n`));
    withPage("{ team: https://example.com/team, owner: https://example.com/mine }");
    expect(siteSettings(loadProject(root)).page).toEqual({ team: "https://example.com/team", owner: "https://example.com/mine" });
    withPage("{ everyone: https://example.com/all }");
    expect(() => siteSettings(loadProject(root))).toThrow(/site\.page: expected the address it is published at, or one per audience \(team: …, owner: …\)/);
    withPage("https://example.com/progress");
    const { files } = await buildSite(root, join(root, "out"), {});
    expect(files).toEqual(["fonts.css", "index.html", "posts/installation-1/post.md", "site.json", "viewer.js"]);
  });
});
