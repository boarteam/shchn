import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { backlogByKind, checkView } from "../src/core/system/check";
import { FRAME, GAP, LABEL_SPACE, LEAD, type Measures, type Placement, layoutScene } from "../src/core/system/layout";
import { type SystemModel, SystemModelError, loadModel, mergeFragments, parseFragment, stepOf } from "../src/core/system/model";
import { checkPlacement } from "../src/core/system/placement";
import { type SceneBox, type SystemScene, systemScene } from "../src/core/system/scene";
import { type PlanData, barWidths, parsePlan, planStrip, stripMinWidth } from "../src/core/system/plan";
import { cardOf, cardSvg } from "../src/core/system/card";
import { BADGE_ICON, FONTS, frameText, iconsOf, sceneSvg } from "../src/core/system/svg";
import { type TextMeasure, tintIcon } from "../src/core/system/svgTheme";
import { type View, parseView, selectView } from "../src/core/system/view";
import type { SceneJson } from "../src/core/system/web";
import { planFromMarkdown, planYaml, sizeOf } from "../tools/lib/extract/plan";
import { evidenceExtraction, evidenceYaml, parseEvidence } from "../tools/lib/systemExtract";
import { dataFor, pinDoneViews, pinView } from "../tools/lib/systemPin";
import { pngOf, readMeasures, renderPng, svgOf, textOf, writeMeasures } from "../tools/lib/systemSvg";
import { teaserOf } from "../tools/lib/systemTeaser";
import { sceneJsonOf } from "../tools/lib/systemWeb";
import { placementBrief, placingRules, writePlacement } from "../tools/lib/systemPlace";
import { configFrom, loadProject, readPlans } from "../tools/lib/systemProject";

const SHOP = new URL("../examples/system/shop/.shchn/", import.meta.url).pathname;

/** The Shop's model and view; the view without its plan unless asked, and the plans its reports draw. */
function shop(): { model: SystemModel; view: View; report: View; plans: Map<string, PlanData> } {
  const dir = join(SHOP, "model");
  const model = loadModel(readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort().map((f) => ({ file: `model/${f}`, text: readFileSync(join(dir, f), "utf8") })));
  const report = parseView(readFileSync(join(SHOP, "views/installation-1.yaml"), "utf8"), "views/installation-1.yaml");
  const { plan: _plan, ...view } = report;
  const plans = new Map([["installation", parsePlan(readFileSync(join(SHOP, "plans/installation.yaml"), "utf8"), "plans/installation.yaml")]]);
  return { model, view, report, plans };
}

const error = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof SystemModelError) return e.message;
    throw e;
  }
  throw new Error("expected a SystemModelError");
};

const fragment = (yaml: string, file = "model/x.yaml") => parseFragment(yaml, file);

describe("the system model", () => {
  it("reads the Shop, merging the Compose fragment with the hand one", () => {
    const { model } = shop();
    const api = model.elements.get("api");
    expect(api?.kind).toBe("service");
    expect(api?.declared.writer).toBe("compose");
    expect(api?.facts.image).toMatchObject({ value: "shop-api", writer: "compose", source: "deploy/compose.yml: services.api" });
    expect(api?.facts.title).toMatchObject({ value: "API", writer: "hand" });
    expect(model.elements.get("laptop")?.declared.writer).toBe("hand");
  });

  it("says where a fragment is wrong", () => {
    expect(error(() => fragment("writer: hand\nelements:\n  - { id: Api, kind: service }"))).toBe(
      'model/x.yaml: elements[0].id: "Api" is not an id: lower-case letters, digits, dots, dashes and underscores',
    );
    expect(error(() => fragment("writer: hand\nelements:\n  - { id: api, kind: daemon }"))).toMatch(/elements\[0\]\.kind: expected one of host, zone/);
    expect(error(() => fragment("writer: hand\nrelations:\n  - { from: a, to: b, kind: pings }"))).toMatch(/relations\[0\]\.kind: expected one of calls/);
    expect(error(() => fragment("writer: compose\noverrides:\n  - { fact: a.title, why: no }"))).toMatch(/only the hand fragment may override/);
  });

  it("refuses two writers who disagree, unless the hand fragment overrides and says why", () => {
    const compose = fragment("writer: compose\nelements:\n  - { id: api, kind: service, image: shop-api }", "model/compose.yaml");
    const wrong = fragment("writer: hand\nelements:\n  - { id: api, image: shop-api-2 }", "model/hand.yaml");
    expect(error(() => mergeFragments([compose, wrong]))).toMatch(/api\.image is "shop-api-2" here and "shop-api" from compose/);
    const overridden = fragment("writer: hand\nelements:\n  - { id: api, image: shop-api-2 }\noverrides:\n  - { fact: api.image, why: renamed }", "model/hand.yaml");
    expect(mergeFragments([compose, overridden]).elements.get("api")?.facts.image?.value).toBe("shop-api-2");
    // The hand wins whichever file is read first.
    expect(mergeFragments([overridden, compose]).elements.get("api")?.facts.image?.value).toBe("shop-api-2");
  });

  it("lets the hand fragment change what kind of thing an element is, and only with a reason", () => {
    const compose = fragment("writer: compose\nelements:\n  - { id: emu, kind: service }", "model/compose.yaml");
    const plain = fragment("writer: hand\nelements:\n  - { id: emu, kind: external, type: emulated }", "model/hand.yaml");
    expect(error(() => mergeFragments([compose, plain]))).toMatch(/"emu" is a external here and a service .*override emu\.kind/);
    const why = fragment("writer: hand\nelements:\n  - { id: emu, kind: external, type: emulated }\noverrides:\n  - { fact: emu.kind, why: it stands in for one }", "model/hand.yaml");
    const emu = mergeFragments([compose, why]).elements.get("emu");
    expect(emu).toMatchObject({ kind: "external", declared: { writer: "compose" }, kindBy: "hand" });
  });

  it("credits an extractor with a fact a person also gave", () => {
    const hand = fragment("writer: hand\nelements:\n  - { id: db, kind: store, type: database }\nrelations: []", "model/hand.yaml");
    const compose = fragment("writer: compose\nelements:\n  - { id: db, kind: store, type: database }", "model/compose.yaml");
    const db = mergeFragments([hand, compose]).elements.get("db");
    expect(db?.declared.writer).toBe("compose");
    expect(db?.facts.type?.writer).toBe("compose");
  });

  it("keeps the order a person gave, whoever gave each fact", () => {
    const compose = fragment("writer: compose\nelements:\n  - { id: b, kind: service }\n  - { id: a, kind: service }\nrelations:\n  - { from: b, to: a, kind: calls }", "model/compose.yaml");
    const hand = fragment("writer: hand\nelements:\n  - { id: a, title: A }\n  - { id: b, title: B }\nrelations:\n  - { from: a, to: b, kind: calls }", "model/hand.yaml");
    const model = mergeFragments([compose, hand]);
    expect([...model.elements.keys()]).toEqual(["a", "b"]);
    expect(model.relations.map((r) => `${r.from}>${r.to}`)).toEqual(["a>b", "b>a"]);
  });

  it("holds each kind's state to its own scale", () => {
    const base = "writer: hand\nelements:\n  - { id: db, kind: store }\n  - { id: api, kind: service }\nrelations:\n  - { from: api, to: db, kind: calls }\nstates:\n";
    expect(error(() => mergeFragments([fragment(`${base}  - { of: db, is: rehearsed }`)]))).toMatch(/a store's state is one of planned, written, restorable/);
    expect(error(() => mergeFragments([fragment(`${base}  - { of: api -> db, is: rehearsed }`)]))).toMatch(/a connection's state is one of planned, works on the rehearsal/);
    expect(error(() => mergeFragments([fragment(`${base}  - { of: web, is: built }`)]))).toMatch(/"web" is neither an element nor a relation/);
    expect(mergeFragments([fragment(`${base}  - { of: api -> db, is: planned }`)]).states[0]).toMatchObject({ of: "api -> db", is: "planned" });
  });

  it("finds a box inside itself and a container that is not there", () => {
    expect(error(() => loadModel([{ file: "model/h.yaml", text: "writer: hand\nelements:\n  - { id: a, kind: zone, in: b }\n  - { id: b, kind: zone, in: a }" }]))).toMatch(/sits inside itself/);
    expect(error(() => loadModel([{ file: "model/h.yaml", text: "writer: hand\nelements:\n  - { id: a, kind: zone, in: nowhere }" }]))).toMatch(/no element "nowhere"/);
  });
});

describe("a view", () => {
  it("shows an element with all it holds, and leaves out what it hides", () => {
    const { model, view } = shop();
    const selection = selectView(model, view);
    expect(selection.elements.map((e) => e.id).sort()).toEqual(
      ["admin", "api", "backups", "db", "gateway", "laptop", "migrations", "monitor", "ops", "payments", "payments-emulator", "private", "router", "web"].sort(),
    );
    expect(selection.left.elements.map((e) => e.id)).toEqual(["db-data"]);
    expect(selection.relations.some((r) => r.kind === "starts-after")).toBe(false);
    const hidden = selectView(model, { ...view, hide: ["private"], layout: { direction: "right", below: {} } });
    expect(hidden.elements.map((e) => e.id).sort()).toEqual(["backups", "laptop", "ops", "payments"]);
  });

  it("reads a placement, and refuses the old shape of below", () => {
    const { view } = shop();
    expect(view.layout.columns?.laptop).toEqual([["private"], ["ops", "backups"]]);
    expect(view.layout.below).toEqual({ payments: "payments-emulator" });
    expect(error(() => parseView("goal: g\nframe: { eyebrow: E, title: T }\nshow: [a]\nlayout: { below: [a] }", "views/v.yaml"))).toMatch(/expected a mapping from each box to the box it hangs from/);
  });

  it("refuses an id the model does not have", () => {
    const { model, view } = shop();
    expect(error(() => selectView(model, { ...view, layout: { ...view.layout, below: { nowhere: "db" } } }))).toMatch(/layout\.below names "nowhere"/);
  });
});

describe("the placement", () => {
  const place = (columns: Record<string, string[][]>, below: Record<string, string> = { payments: "payments-emulator" }) => {
    const { model, view } = shop();
    return checkPlacement(model, { ...view, layout: { direction: "right", columns, below } });
  };
  const good = { private: [["gateway", "monitor"], ["router"], ["web", "admin", "api"], ["migrations", "db", "payments-emulator"]], laptop: [["private"], ["ops", "backups"]] };

  it("accepts the Shop's, and needs none for a container of one box", () => {
    expect(place(good)).toEqual([]);
    // The top level holds the laptop alone, once the payments hang below.
    expect(place({ ...good, picture: [["laptop"]] })).toEqual([]);
  });

  it("says which box is not placed, placed twice, or placed outside its container", () => {
    expect(place({ ...good, private: [["gateway", "monitor"], ["router"], ["web", "admin"], ["migrations", "db", "payments-emulator"]] })).toEqual([
      '"api" is not placed: no column of private holds it. Run `npm run system -- place`',
    ]);
    expect(place({ ...good, laptop: [["private"], ["ops", "backups", "ops"]] })).toContain('layout.columns.laptop: "ops" is placed twice (also in laptop)');
    expect(place({ ...good, private: [...good.private, ["ops"]] })).toContain('layout.columns.private: "ops" is not in private: it sits in laptop');
    expect(place({ ...good, laptop: [["private"], ["ops", "backups", "payments"]] })).toContain('layout.columns.laptop: "payments" is not in laptop: it is set below the flow');
  });

  it("needs the top level placed when it holds more than one box", () => {
    expect(place(good, {})).toEqual([
      '"laptop" is not placed: no column of the top level holds it. Run `npm run system -- place`',
      '"payments" is not placed: no column of the top level holds it. Run `npm run system -- place`',
    ]);
    expect(place({ ...good, picture: [["laptop"], ["payments"]] }, {})).toEqual([]);
  });

  it("is an error in the check, and its absence a warning", () => {
    const { model, view } = shop();
    expect(checkView(model, { ...view, layout: { ...view.layout, columns: { laptop: [["private"]] } } }).errors).toContain(
      '"ops" is not placed: no column of laptop holds it. Run `npm run system -- place`',
    );
    expect(checkView(model, { ...view, layout: { direction: "right", below: view.layout.below } }).warnings).toContain(
      "no placement yet: a layout engine drafts one. Run `npm run system -- place` to decide it",
    );
  });
});

describe("the check", () => {
  it("counts the facts a picture rests on, and the ones only a person gave", () => {
    const { model, view } = shop();
    const result = checkView(model, view);
    expect(result.errors).toEqual([]);
    expect(result.counts).toEqual({ drawn: 97, extracted: 32 });
    const kinds = Object.fromEntries(backlogByKind(result.backlog).map((r) => [r.kind, r.count]));
    expect(kinds).toMatchObject({ state: 16, title: 14, "relation: calls": 10, technology: 8, element: 4, kind: 1 });
  });

  it("refuses a title that is not one, and a state with no proof", () => {
    const model = loadModel([{ file: "model/h.yaml", text: "writer: hand\nelements:\n  - { id: api, kind: service, title: api }\nstates:\n  - { of: api, is: built }" }]);
    const view = parseView("goal: g\nframe: { eyebrow: E, title: T }\nshow: [api]", "views/v.yaml");
    expect(checkView(model, view).errors).toEqual([
      'api: "api" is not a title: start it with a capital letter',
      'api: its state "built" names no proof. A state is never stronger than its proof',
    ]);
  });
});

describe("the mapping to components", () => {
  it("draws each kind with its component and variant, states as tags", () => {
    const { model, view } = shop();
    const scene = systemScene(model, view);
    const box = (id: string) => scene.boxes.find((b) => b.id === id);
    expect(box("laptop")).toMatchObject({ component: "Host", container: true, variant: { Kind: "Rehearsal" }, text: { Detail: "Running the suite" }, logo: "Logo/macOS", flags: { "Show logo": true } });
    expect(box("private")).toMatchObject({ component: "Zone", parent: "laptop", variant: { Kind: "Network" } });
    const labels = (id: string) => box(id)?.tags.map((t) => t.label);
    expect(box("migrations")).toMatchObject({ component: "Service", variant: { State: "One-shot" }, logo: "Logo/NestJS" });
    expect(labels("migrations")).toEqual(["Rehearsed"]);
    expect(box("admin")).toMatchObject({ variant: { State: "Off" } });
    expect(labels("admin")).toEqual(["Planned", "Phase 2"]);
    expect(box("ops")).toMatchObject({ flags: { "Show badges": true, "Show image": false } });
    expect(labels("ops")).toEqual(["Rehearsed", "Partial: no restore yet"]);
    expect(box("db")).toMatchObject({ component: "Store", variant: { Kind: "Database" }, logo: "Logo/PostgreSQL" });
    expect(box("payments-emulator")).toMatchObject({ component: "External system", variant: { Kind: "Emulated" } });
    // A container comes before what it holds.
    expect(scene.boxes.findIndex((b) => b.id === "laptop")).toBeLessThan(scene.boxes.findIndex((b) => b.id === "private"));
    expect(scene.boxes.findIndex((b) => b.id === "private")).toBeLessThan(scene.boxes.findIndex((b) => b.id === "api"));
  });

  it("draws an account kept on another system as a Store of kind Account", () => {
    const model = loadModel([{ file: "model/h.yaml", text: "writer: hand\nelements:\n  - { id: wallet, kind: store, type: account, title: Wallet }" }]);
    const view = parseView("goal: g\nframe: { eyebrow: E, title: T }\nshow: [wallet]", "views/v.yaml");
    expect(checkView(model, view).errors).toEqual([]);
    expect(systemScene(model, view).boxes.find((b) => b.id === "wallet")).toMatchObject({ component: "Store", variant: { Kind: "Account" } });
  });

  it("draws a stand-in line without an arrowhead and with its label, and a planned call dashed", () => {
    const { model, view } = shop();
    const scene = systemScene(model, view);
    expect(scene.edges.find((e) => e.to === "payments")).toMatchObject({ kind: "Stands in for", arrow: false, label: "Stands in for" });
    expect(scene.edges.find((e) => e.from === "router" && e.to === "admin")?.planned).toBe(true);
    expect(scene.edges.find((e) => e.from === "router" && e.to === "web")?.planned).toBe(false);
    expect(scene.legend.rows.map((r) => r.mark)).toEqual(["call", "planned", "stands-in-for", "proved", "not-yet"]);
  });
});

describe("a state's step", () => {
  const model = (hostType: string, state: string, kind = "service") =>
    loadModel([
      {
        file: "model/h.yaml",
        text: `writer: hand\nelements:\n  - { id: box, kind: host, type: ${hostType} }\n  - { id: part, kind: ${kind}, in: box }\nstates:\n  - { of: part, is: ${state}, proof: p }\n  - { of: box, is: running the suite, proof: p }`,
      },
    ]);

  it("falls on its kind's scale: not there yet, proved, real", () => {
    expect(stepOf(model("production", "planned"), "part")).toEqual({ step: "not-yet", capped: false });
    expect(stepOf(model("production", "rehearsed"), "part")).toEqual({ step: "proved", capped: false });
    expect(stepOf(model("production", "live"), "part")).toEqual({ step: "real", capped: false });
    expect(stepOf(model("production", "stand-in", "external"), "part")?.step).toBe("not-yet");
    expect(stepOf(model("production", "restorable", "store"), "part")?.step).toBe("real");
  });

  it("is never real on a rehearsal host, and a host running the suite is real only for real", () => {
    expect(stepOf(model("rehearsal", "deployed"), "part")).toEqual({ step: "proved", capped: true });
    expect(stepOf(model("production", "planned"), "box")?.step).toBe("real");
    expect(stepOf(model("rehearsal", "planned"), "box")?.step).toBe("proved");
    expect(stepOf(model("temporary", "planned"), "box")?.step).toBe("proved");
  });

  it("is an error in the check when a rehearsal's state says real", () => {
    const view = parseView("goal: g\nframe: { eyebrow: E, title: T }\nshow: [box]\ntitles: { box: Box, part: Part }", "views/v.yaml");
    expect(checkView(model("rehearsal", "deployed"), view).errors).toContain('part: "deployed" on a rehearsal host. Nothing on a rehearsal is real, whatever its state says');
    expect(checkView(model("production", "deployed"), view).errors).toEqual([]);
  });

  it("colours a state's Tag by default, its note plain, and adds the legend's rows for the steps on the picture", () => {
    const { model: shopModel, view } = shop();
    const scene = systemScene(shopModel, view);
    const tags = (id: string) => scene.boxes.find((b) => b.id === id)?.tags;
    expect(tags("admin")).toEqual([{ label: "Planned", step: "Not yet" }, { label: "Phase 2", step: "Proved" }]);
    expect(tags("payments-emulator")).toEqual([{ label: "Stand-in", step: "Not yet" }]);
    expect(tags("api")).toEqual([{ label: "Rehearsed", step: "Proved" }]);
    expect(scene.legend.rows.slice(-2)).toEqual([
      { mark: "proved", meaning: "Proved on the rehearsal: a part rehearsed, a store written", tag: { label: "Rehearsed", step: "Proved" } },
      { mark: "not-yet", meaning: "Not there yet: planned, a stand-in, no access yet", tag: { label: "Planned", step: "Not yet" } },
    ]);
  });

  it("draws every Tag alike with states: plain", () => {
    const { model: shopModel, view } = shop();
    const scene = systemScene(shopModel, { ...view, states: "plain" });
    expect(scene.boxes.flatMap((b) => b.tags).every((t) => t.step === "Proved")).toBe(true);
    expect(scene.legend.rows.map((r) => r.mark)).toEqual(["call", "planned", "stands-in-for"]);
    expect(parseView("goal: g\nframe: { eyebrow: E, title: T }\nshow: [a]\nstates: plain", "views/v.yaml").states).toBe("plain");
    expect(parseView("goal: g\nframe: { eyebrow: E, title: T }\nshow: [a]", "views/v.yaml").states).toBe("steps");
  });
});

describe("the layout", () => {
  // Sizes as the measure pass returns them, with widths that differ so that alignment shows.
  const WIDTH: Record<string, number> = { gateway: 100, monitor: 300, router: 110, web: 130, admin: 180, api: 100, migrations: 230, db: 190, "payments-emulator": 220, ops: 280, backups: 230, payments: 290 };
  function measures(scene: SystemScene): Measures {
    const m: Measures = { boxes: {}, containers: {}, labels: {} };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 58, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 76 };
      else m.boxes[b.id] = { w: WIDTH[b.id] ?? 160, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    return m;
  }
  async function laidOut(change?: (view: View) => View): Promise<{ scene: SystemScene; placed: Placement }> {
    const { model, view } = shop();
    const scene = systemScene(model, change ? change(view) : view);
    return { scene, placed: await layoutScene(scene, measures(scene)) };
  }
  const lineOf = (placed: Placement, from: string, to: string) => {
    const found = Object.entries(placed.edges).find(([id]) => id.endsWith(`:${from} -> ${to}`));
    if (!found) throw new Error(`no line ${from} -> ${to}`);
    return found[1].points;
  };

  it("places each column side by side, its boxes on one leading edge, each column centred on its row", async () => {
    const { placed } = await laidOut();
    const at = (id: string) => placed.boxes[id]!;
    const columns = [["gateway", "monitor"], ["router"], ["web", "admin", "api"], ["migrations", "db", "payments-emulator"]];
    const lefts = columns.map((c) => at(c[0]!).x);
    for (const [i, column] of columns.entries()) for (const id of column) expect(at(id).x, id).toBe(lefts[i]);
    // 40 px between columns, after the widest box of the one before.
    expect(lefts[1]! - lefts[0]!).toBe(300 + GAP.column);
    expect(lefts[2]! - lefts[1]!).toBe(110 + GAP.column);
    // 28 px between the boxes of a column; the router level with the middle of the next column.
    expect(at("admin").y - (at("web").y + 59)).toBe(GAP.box);
    expect(at("router").y).toBe(at("admin").y);
    // The network and the column beside it 80 px apart; the backups under Ops.
    expect(at("ops").x - (at("private").x + at("private").w)).toBe(GAP.besideContainer);
    expect(at("backups").x).toBe(at("ops").x);
    expect(placed.notes).toEqual([]);
  });

  it("routes lines through the gaps: down a column, across a shared row, backwards from the left side", async () => {
    const { placed } = await laidOut();
    const at = (id: string) => placed.boxes[id]!;
    // Within a column: straight up from the monitor into the gateway.
    const up = lineOf(placed, "monitor", "gateway");
    expect(up).toHaveLength(2);
    expect(up[0]).toEqual({ x: up[1]!.x, y: at("monitor").y });
    expect(up[1]!.y).toBe(at("gateway").y + 59);
    // A shared row: straight across.
    expect(lineOf(placed, "api", "payments-emulator")).toHaveLength(2);
    // Forward, turning in the channel before the column called.
    const toWeb = lineOf(placed, "router", "web");
    expect(toWeb[0]!.x).toBe(at("router").x + at("router").w);
    expect(toWeb[1]!.x).toBe(Math.round((at("router").x + at("router").w + at("web").x) / 2));
    expect(toWeb[toWeb.length - 1]!.x).toBe(at("web").x);
    // Backwards: from Ops' left side to the database's right side, turning outside the network.
    const toDb = lineOf(placed, "ops", "db");
    expect(toDb[0]!.x).toBe(at("ops").x);
    expect(toDb[toDb.length - 1]!.x).toBe(at("db").x + at("db").w);
    expect(toDb[1]!.x).toBeGreaterThan(at("private").x + at("private").w);
  });

  it("puts a box set below at the leading edge of its column, joined by a straight line down", async () => {
    const { placed } = await laidOut();
    const payments = placed.boxes.payments!;
    const emulator = placed.boxes["payments-emulator"]!;
    const laptop = placed.boxes.laptop!;
    expect(payments.y).toBe(laptop.y + laptop.h + GAP.below);
    expect(payments.x).toBe(placed.boxes.migrations!.x);
    const down = placed.edges["stands-in-for:payments-emulator -> payments"]!;
    const x = Math.round(emulator.x + emulator.w / 2);
    expect(down.points).toEqual([{ x, y: emulator.y + emulator.h }, { x, y: payments.y }]);
    expect(down.label).toBeDefined();
  });

  it("moves a column so that a box sits level with the box it names, and says when it cannot", async () => {
    const { placed } = await laidOut((v) => ({ ...v, layout: { ...v.layout, level: { router: "gateway" } } }));
    const middle = (id: string) => placed.boxes[id]!.y + placed.boxes[id]!.h / 2;
    expect(Math.abs(middle("router") - middle("gateway"))).toBeLessThanOrEqual(1);
    expect(placed.notes).toEqual([]);
    // The database is in a later column: the router stays centred, and the note says why.
    const later = await laidOut((v) => ({ ...v, layout: { ...v.layout, level: { router: "db" } } }));
    expect(later.placed.boxes.router!.y).not.toBe(placed.boxes.router!.y);
    expect(later.placed.notes.some((n) => /^router is not level with db/.test(n))).toBe(true);
  });

  it("widens a channel to hold the label of a line that turns in it, and puts the label there", async () => {
    const { model, view } = shop();
    const scene = systemScene(model, view);
    const m = measures(scene);
    const edge = scene.edges.find((e) => e.from === "router" && e.to === "web")!;
    edge.label = "A long label";
    m.labels[edge.id] = { w: 200, h: 18 };
    const placed = await layoutScene(scene, m);
    const router = placed.boxes.router!;
    const web = placed.boxes.web!;
    expect(web.x - (router.x + router.w)).toBeGreaterThanOrEqual(200 + 2 * LABEL_SPACE);
    const label = placed.edges[edge.id]!.label!;
    expect(label.x).toBeGreaterThanOrEqual(router.x + router.w);
    expect(label.x + 200).toBeLessThanOrEqual(web.x);
  });

  it("lays a top-down flow out as the same placement turned: its lists are rows, top to bottom", async () => {
    // The payments set below the flow join it as the last row: below names a right-hand flow's place.
    const { placed } = await laidOut((v) => ({ ...v, layout: { direction: "down", columns: { ...v.layout.columns, picture: [["laptop"], ["payments"]] }, below: {} } }));
    const at = (id: string) => placed.boxes[id]!;
    expect(at("payments").y).toBeGreaterThanOrEqual(at("laptop").y + at("laptop").h);
    // The gateway's list is the first row, the router's the next one down.
    expect(at("router").y).toBeGreaterThanOrEqual(at("gateway").y + at("gateway").h);
    // The monitor sits beside the gateway in its row, both lined up on the row's top.
    expect(at("monitor").y).toBe(at("gateway").y);
    expect(at("monitor").x).toBe(at("gateway").x + at("gateway").w + GAP.box);
    // A placement made for a right-hand flow, turned, can send a line under a box: the layout says so.
    expect(placed.notes.every((n) => /runs under/.test(n))).toBe(true);
  });

  it("draws a planned line solid when the view leaves the states off", () => {
    const { model, view } = shop();
    const dashed = systemScene(model, view).edges.find((e) => e.from === "router" && e.to === "admin")!;
    expect(dashed.planned).toBe(true);
    const solid = systemScene(model, { ...view, states: "none" }).edges.find((e) => e.from === "router" && e.to === "admin")!;
    expect(solid.planned).toBe(false);
  });

  it("puts a label its stretch is too short for beside the line, clear of the arrowhead", async () => {
    const { model, view } = shop();
    const scene = systemScene(model, view);
    const m = measures(scene);
    const edge = scene.edges.find((e) => e.from === "monitor" && e.to === "gateway")!;
    edge.label = "Checks";
    m.labels[edge.id] = { w: 60, h: 18 };
    const placed = await layoutScene(scene, m);
    const line = placed.edges[edge.id]!;
    expect(line.points[0]!.x).toBe(line.points[1]!.x);
    expect(line.label!.x).toBeGreaterThan(line.points[0]!.x);
  });

  // A zone of two columns, the right one three boxes high, and one box outside it: the lines into that box tell
  // how the layout routes lines that join, and lines that leave a column for what sits under it.
  async function zoneAnd(columns: Record<string, string[][]>, lines: Array<[string, string, string?]>): Promise<{ scene: SystemScene; placed: Placement }> {
    const box = (id: string, parent?: string, container = false): SceneBox => ({ id, parent, container, component: container ? "Zone" : "Service", variant: {}, text: {}, flags: {}, tags: [] });
    const scene: SystemScene = {
      name: "zone",
      frame: { text: {}, flags: {} },
      boxes: [box("zone", undefined, true), box("p", "zone"), box("q", "zone"), box("r", "zone"), box("s", "zone"), box("t")],
      edges: lines.map(([from, to, label]) => ({ id: `calls:${from} -> ${to}`, from, to, kind: "Call", planned: false, arrow: true, label })),
      legend: { heading: "Legend", rows: [] },
      layout: { direction: "RIGHT", columns: { zone: [["p"], ["q", "r", "s"]], ...columns }, below: {} },
      notes: [],
    };
    const m: Measures = { boxes: {}, containers: { zone: { top: 58, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 76 } }, labels: {} };
    for (const id of ["p", "q", "r", "s", "t"]) m.boxes[id] = { w: 160, h: 59 };
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: e.label.length * 10, h: 18 };
    return { scene, placed: await layoutScene(scene, m) };
  }
  const middleOf = (r: { y: number; h: number }) => Math.round(r.y + r.h / 2);

  it("turns lines that join on their way into one box just before it, each label on its own line's run", async () => {
    // q above the box called and s below it: their lines join on the last stretch into it.
    const { placed } = await zoneAnd({ picture: [["zone"], ["t"]] }, [["q", "t", "Reads"], ["s", "t", "Writes it all"]]);
    const zone = placed.boxes.zone!;
    const t = placed.boxes.t!;
    // The channel holds the widest label, its room on both sides and the lead before the box called.
    expect(t.x - (zone.x + zone.w)).toBeGreaterThanOrEqual(130 + 2 * LABEL_SPACE + LEAD);
    for (const from of ["q", "s"]) {
      const line = placed.edges[`calls:${from} -> t`]!;
      expect(line.points[1]!.x, from).toBe(t.x - LEAD);
      // Each label on the run its line alone takes, across the channel, not on the trunk the two share.
      const label = line.label!;
      expect(label.y + 9, from).toBe(middleOf(placed.boxes[from]!));
      expect(label.x, from).toBeGreaterThanOrEqual(zone.x + zone.w);
    }
    expect(placed.notes).toEqual([]);
  });

  it("runs a line down a channel beside its column to a box under what holds it, where it cannot go straight", async () => {
    const { placed } = await zoneAnd({ picture: [["zone", "t"]] }, [["q", "t", "Reads"], ["r", "t", "Writes it all"], ["p", "t"]]);
    const zone = placed.boxes.zone!;
    const t = placed.boxes.t!;
    const channel = zone.x + zone.w + 130 + 2 * LABEL_SPACE;
    // Out of the right side, down the channel beside the zone's column, back into the box's right side.
    for (const from of ["q", "r"]) {
      const a = placed.boxes[from]!;
      const line = placed.edges[`calls:${from} -> t`]!;
      expect(line.points, from).toEqual([
        { x: a.x + a.w, y: middleOf(a) },
        { x: channel, y: middleOf(a) },
        { x: channel, y: middleOf(t) },
        { x: t.x + t.w, y: middleOf(t) },
      ]);
      // The two share the channel below r: each label on its own run out of the zone.
      expect(line.label!.y + 9, from).toBe(middleOf(a));
      expect(line.label!.x, from).toBeGreaterThanOrEqual(zone.x + zone.w);
    }
    expect(placed.width).toBe(channel);
    // What sits over the box goes straight down to it.
    expect(placed.edges["calls:p -> t"]!.points).toHaveLength(2);
    expect(placed.notes).toEqual([]);
  });

  it("keeps a narrow frame as wide as its text, wider only for a picture that needs it", async () => {
    const parsed = parseView("goal: g\nframe: { eyebrow: E, title: T, width: narrow }\nshow: [a]", "views/v.yaml");
    expect(parsed.frame.width).toBe("narrow");
    expect(error(() => parseView("goal: g\nframe: { eyebrow: E, title: T, width: wide }\nshow: [a]", "views/v.yaml"))).toMatch(/frame.width: expected narrow/);
    const { scene, placed } = await zoneAnd({ picture: [["zone", "t"]] }, [["q", "t", "Reads"]]);
    expect(placed.frame!.width).toBe(FRAME.minWidth);
    const narrow = { ...scene, frame: { ...scene.frame, width: "narrow" as const } };
    const m = await layoutScene(narrow, { boxes: Object.fromEntries(["p", "q", "r", "s", "t"].map((id) => [id, { w: 160, h: 59 }])), containers: { zone: { top: 58, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 76 } }, labels: { "calls:q -> t": { w: 50, h: 18 } } });
    expect(m.frame!.width).toBe(FRAME.narrowWidth);
    // The Shop's picture is wider than the text: its frame holds it.
    const { model, view } = shop();
    const shopScene = systemScene(model, { ...view, frame: { ...view.frame, width: "narrow" } });
    expect(shopScene.frame.width).toBe("narrow");
    const wide = await layoutScene(shopScene, measures(shopScene));
    expect(wide.frame!.width).toBe(Math.max(FRAME.narrowWidth, wide.width + 2 * FRAME.margin));
  });

  it("reports a line that runs under a box", async () => {
    // The migrations moved into a column of their own between the API's column and the database's, in the API's row.
    const { placed } = await laidOut((v) => ({
      ...v,
      layout: { ...v.layout, columns: { private: [["gateway", "monitor"], ["router"], ["web", "api", "admin"], ["migrations"], ["payments-emulator", "db"]], laptop: [["private"], ["ops", "backups"]] } },
    }));
    expect(placed.notes.some((n) => /^api -> db runs under migrations/.test(n))).toBe(true);
  });

  it("drafts with ELK when the view has no placement, and says so", async () => {
    const { placed, scene } = await laidOut((v) => ({ ...v, layout: { direction: "right", below: v.layout.below } }));
    expect(placed.notes[0]).toMatch(/placed by ELK as a first draft/);
    expect(scene.notes.some((n) => n.startsWith("no placement yet"))).toBe(true);
    for (const b of scene.boxes) expect(placed.boxes[b.id], b.id).toBeDefined();
  });

  it("says which sizes the measure pass did not give", async () => {
    const { model, view } = shop();
    const scene = systemScene(model, view);
    const m = measures(scene);
    delete m.boxes.api;
    await expect(layoutScene(scene, m)).rejects.toThrow(/No measure for box api/);
  });
});

describe("placing a picture's boxes", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const copy = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "shchn-place-"));
    dirs.push(dir);
    cpSync(join(SHOP, ".."), dir, { recursive: true });
    return dir;
  };

  it("reads the rules from the docs, up to the end of their list", () => {
    const rules = placingRules();
    expect(rules).toMatch(/^Agreed with the user/);
    expect(rules).toMatch(/9\. \*\*The legend is not placed\*\*/);
    expect(rules).not.toMatch(/A real system's report/);
  });

  it("briefs Claude with the rules, the boxes, the lines and the placement there is", () => {
    const brief = placementBrief(loadProject(join(SHOP, "..")), "installation-1");
    expect(brief).toMatch(/## The rules/);
    expect(brief).toMatch(/\| monitor \| Monitor \| service, always \| private \| rehearsed \|/);
    expect(brief).toMatch(/- router calls admin \(planned\)/);
    expect(brief).toMatch(/```yaml\nlayout:\n  direction: right\n  columns:\n    private: \[\[gateway, monitor\], \[router\]/);
  });

  it("writes a placement into the view, keeping its comments, and refuses a wrong one", () => {
    const root = copy();
    const file = join(root, ".shchn/views/installation-1.yaml");
    const answer = "layout:\n  direction: right\n  columns:\n    private: [[gateway, monitor], [router], [web, admin, api], [migrations, db, payments-emulator]]\n    laptop: [[private], [backups, ops]]\n  below: {payments: payments-emulator}\n";
    expect(writePlacement(loadProject(root), "installation-1", answer.replace("[backups, ops]", "[backups]"))).toEqual([
      '"ops" is not placed: no column of laptop holds it. Run `npm run system -- place`',
    ]);
    expect(readFileSync(file, "utf8")).toMatch(/\[ops, backups\]/);
    expect(writePlacement(loadProject(root), "installation-1", answer)).toEqual([]);
    const written = readFileSync(file, "utf8");
    expect(written).toMatch(/laptop: \[\[private\], \[backups, ops\]\]/);
    expect(written).toMatch(/^# The report on phase 1 of the Shop's installation plan/);
    expect(written).toMatch(/show: \[laptop, payments\]/);
  });
});

describe("a report's plan", () => {
  const SHOP_PLAN = new URL("../examples/system/shop/docs/installation-plan.md", import.meta.url).pathname;

  it("is read from the plan's status and size tables: in its order, grouped by number, as shares and never as sizes", () => {
    const { plan, notes } = planFromMarkdown(readFileSync(SHOP_PLAN, "utf8"), "installation");
    expect(plan.phases.map((p) => `${p.id}/${p.group}/${p.status}`)).toEqual(["1/1/in progress", "2a/2/not started", "2b/2/not started", "3/3/not started", "4/4/not started"]);
    // 1: 3 to 5 → 4; 2a: 1½ to 2½ → 2; 2b: ½; 3: the first range only, 2 to 3 → 2½; 4: ¾. Of 9¾ in all.
    expect(plan.phases.map((p) => p.share)).toEqual([0.4103, 0.2051, 0.0513, 0.2564, 0.0769]);
    expect(notes).toEqual(['the size table\'s row "All" names no phase of the status table: left out', "phase 0 has no size: left off the strip"]);
    const written = planYaml(plan);
    expect(written).not.toMatch(/\bsize\b|\b4\.0?\b|½/);
    expect(parsePlan(written, "plans/installation.yaml").phases).toEqual(plan.phases);
  });

  it("reads a size as the middle of its first range, or its first number", () => {
    expect(sizeOf("1¼ to 2¾")).toBe(2);
    expect(sizeOf("**6½ to 7½**: 1 to 2 of it waiting")).toBe(7);
    expect(sizeOf("½, and waiting")).toBe(0.5);
    expect(sizeOf("2–3")).toBe(2.5);
    expect(sizeOf("—")).toBeUndefined();
  });

  it("says when a plan has no table to read, or a row no mark", () => {
    expect(error(() => planFromMarkdown("# A plan\n\nNo tables.", "x"))).toMatch(/no status table/);
    expect(error(() => planFromMarkdown("| | # |\n|---|---|\n| ? | 1 |\n\n| Part | Size |\n|---|---|\n| 1 | 2 |\n", "x"))).toMatch(/row "1" has no mark/);
  });

  it("marks the report's phase in the report's own status, and counts the rest", () => {
    const { report, plans } = shop();
    const strip = planStrip(plans.get("installation") as PlanData, { title: "THE INSTALLATION PLAN", phase: "1", status: "in review" });
    expect(strip.count).toBe("1 in review  ·  4 not started");
    expect(strip.key).toEqual(["In review", "Not started"]);
    expect(strip.steps[0]).toMatchObject({ label: "1", status: "In review", current: true });
    expect(strip.steps.filter((s) => s.current)).toHaveLength(1);
    expect(error(() => planStrip(plans.get("installation") as PlanData, { title: "T", phase: "9", status: "done" }))).toMatch(/has no phase "9"/);
    const scene = systemScene(shop().model, report, plans);
    expect(scene.plan?.title).toBe("THE INSTALLATION PLAN");
    expect(scene.frame.flags["Show plan"]).toBe(true);
    expect(error(() => systemScene(shop().model, report, new Map()))).toMatch(/no installation\.yaml/);
  });

  it("sizes the bars by share, none under the least, the gaps kept, the total exact", () => {
    const steps = [
      { group: "1", share: 0.6 },
      { group: "1", share: 0.01 },
      { group: "2", share: 0.29 },
      { group: "3", share: 0.1 },
    ];
    const bars = barWidths(steps, 400);
    // 400 less two gaps between groups (12 each) and one inside the first (2): 374 to share
    expect(bars.reduce((a, b) => a + b, 0)).toBe(374);
    expect(bars[1]).toBe(26);
    expect(Math.min(...bars)).toBeGreaterThanOrEqual(26);
    // The rest shared in proportion once the short one is fixed: 0.6 : 0.29 : 0.1 of 348
    expect(bars).toEqual([211, 26, 102, 35]);
    expect(error(() => barWidths(steps, 100))).toMatch(/no room for 4 bars/);
    // The least width the bars fit in: 4 bars of 26, two gaps between groups, one inside the first
    expect(stripMinWidth(steps)).toBe(4 * 26 + 2 * 12 + 2);
    expect(barWidths(steps, stripMinWidth(steps))).toEqual([26, 26, 26, 26]);
    expect(error(() => barWidths(steps, stripMinWidth(steps) - 1))).toMatch(/no room for 4 bars/);
  });

  it("is laid out across the Report frame, less the inset the measure pass found", async () => {
    const { model, report, plans } = shop();
    const scene = systemScene(model, report, plans);
    const m: Measures = { boxes: {}, containers: {}, labels: {} };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 58, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 76 };
      else m.boxes[b.id] = { w: 160, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    await expect(layoutScene(scene, m)).rejects.toThrow(/the plan strip's inset/);
    const placed = await layoutScene(scene, { ...m, frame: { planInset: 96 } });
    expect(placed.frame?.width).toBe(Math.max(1440, placed.width + 96));
    expect(placed.frame?.plan?.width).toBe((placed.frame?.width ?? 0) - 96);
    expect(placed.frame?.plan?.bars).toHaveLength(5);
  });
});

describe("pinning a report", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
  const temp = (): string => {
    const d = mkdtempSync(join(tmpdir(), "shchn-pin-"));
    dirs.push(d);
    return d;
  };

  /** The Shop as a repository of its own, its plan in another, named only in local.yaml. */
  function repos(): { project: string; plans: string } {
    const plans = temp();
    writeFileSync(join(plans, "plan.md"), readFileSync(new URL("../examples/system/shop/docs/installation-plan.md", import.meta.url), "utf8"));
    git(plans, "init", "-q");
    git(plans, "add", ".");
    git(plans, "commit", "-qm", "plan");
    const project = temp();
    cpSync(SHOP, join(project, ".shchn"), { recursive: true });
    writeFileSync(join(project, ".shchn/config.yaml"), "extract:\n  plan:\n    installation: {from: plans}\n");
    writeFileSync(join(project, ".shchn/local.yaml"), `sources: {plans: ${plans}}\nextract:\n  plan: {installation: {file: plan.md}}\n`);
    writeFileSync(join(project, ".shchn/.gitignore"), "local.yaml\n");
    mkdirSync(join(project, ".shchn/evidence"));
    writeFileSync(join(project, ".shchn/evidence/laptop-arch.yaml"), evidenceYaml({ name: "laptop-arch", run: "uname -m", read: "2026-12-11", output: "arm64", element: "laptop", fact: "arch", value: "arm64" }));
    git(project, "init", "-q");
    git(project, "add", ".");
    git(project, "commit", "-qm", "shop");
    return { project, plans };
  }

  it("follows HEAD while open; once pinned, shows its sources at their commits whatever they become", () => {
    const { project, plans } = repos();
    const open = loadProject(project);
    expect(dataFor(open, open.views.get("installation-1") as View).from).toBe("head");

    expect(pinView(open, "installation-1", new Date("2026-12-14"))).toMatch(/^pinned installation-1 at self [0-9a-f]{9}, plans [0-9a-f]{9}/);
    const view = readFileSync(join(project, ".shchn/views/installation-1.yaml"), "utf8");
    expect(view).toMatch(/as_of:\n {2}date: 2026-12-14\n {2}commits: \{self: [0-9a-f]{40}, plans: [0-9a-f]{40}\}/);
    expect(view).toMatch(/^# The report on phase 1/);
    expect(readFileSync(join(project, ".shchn/locks/installation-1.yaml"), "utf8")).not.toContain(plans);
    git(project, "add", ".");
    git(project, "commit", "-qm", "pin");

    // The sources move on: the plan's next phase lands, a title changes, the evidence is read again
    writeFileSync(join(plans, "plan.md"), readFileSync(join(plans, "plan.md"), "utf8").replace("| ⬜ | 2a |", "| ✅ | 2a |"));
    git(plans, "commit", "-qam", "2a done");
    const hand = join(project, ".shchn/model/hand.yaml");
    writeFileSync(hand, readFileSync(hand, "utf8").replace("title: Gateway", "title: Front door"));
    writeFileSync(join(project, ".shchn/evidence/laptop-arch.yaml"), evidenceYaml({ name: "laptop-arch", run: "uname -m", read: "2026-12-20", output: "x86_64", element: "laptop", fact: "arch", value: "x86_64" }));
    git(project, "commit", "-qam", "moved on");

    const later = loadProject(project);
    const pinned = dataFor(later, later.views.get("installation-1") as View);
    expect(pinned.from).toBe("commits");
    expect(pinned.plans.get("installation")?.phases.find((p) => p.id === "2a")?.status).toBe("not started");
    expect(pinned.model.elements.get("gateway")?.facts.title?.value).toBe("Gateway");
    expect(pinned.model.elements.get("laptop")?.facts.arch?.value).toBe("arm64");
    expect(later.model.elements.get("gateway")?.facts.title?.value).toBe("Front door");
  });

  it("exports a pinned report with the commits it was read at", async () => {
    const { project } = repos();
    pinView(loadProject(project), "installation-1");
    const p = loadProject(project);
    const scene = systemScene(p.model, p.views.get("installation-1") as View, p.plans);
    const m: Measures = { boxes: {}, containers: {}, labels: {}, frame: { planInset: 96 } };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 60, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 78 };
      else m.boxes[b.id] = { w: 180, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    writeMeasures(p, "installation-1", m);
    const json = JSON.parse(await sceneJsonOf(loadProject(project), "installation-1")) as SceneJson;
    expect(json.sources.from).toBe("commits");
    expect(Object.keys(json.sources.commits).sort()).toEqual(["plans", "self"]);
    expect(json.asOf?.commits?.self).toMatch(/^[0-9a-f]{40}$/);
  });

  it("falls back to its lock when its sources cannot be read at those commits", () => {
    const { project, plans } = repos();
    pinView(loadProject(project), "installation-1");
    writeFileSync(join(project, ".shchn/local.yaml"), `sources: {plans: ${temp()}}\nextract:\n  plan: {installation: {file: plan.md}}\n`);
    rmSync(plans, { recursive: true, force: true });
    const p = loadProject(project);
    const data = dataFor(p, p.views.get("installation-1") as View);
    expect(data.from).toBe("lock");
    expect(data.notes[0]).toMatch(/^drawn from its lock/);
    expect(data.plans.get("installation")?.phases).toHaveLength(5);
  });

  it("refuses to pin what is not committed, and pins a done report by itself", () => {
    const { project, plans } = repos();
    writeFileSync(join(plans, "plan.md"), `${readFileSync(join(plans, "plan.md"), "utf8")}\nA line not committed.\n`);
    expect(error(() => pinView(loadProject(project), "installation-1"))).toMatch(/cannot pin installation-1: plans has changes not committed in plan\.md/);
    git(plans, "commit", "-qam", "line");
    const file = join(project, ".shchn/views/installation-1.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^status: .*$/m, "status: done"));
    const lines = pinDoneViews(loadProject(project));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^pinned installation-1/);
    expect(pinDoneViews(loadProject(project))).toEqual([]);
  });

  it("keeps a command's answer as evidence, and reads it as a fact", () => {
    const e = { name: "laptop-os", run: "uname -s", read: "2026-12-11", output: "Darwin", element: "laptop", fact: "os", value: "macos" };
    expect(parseEvidence(evidenceYaml(e), "evidence/laptop-os.yaml")).toEqual(e);
    const { fragment } = evidenceExtraction([e]);
    expect(fragment.elements).toEqual([{ id: "laptop", os: "macos", source: "evidence/laptop-os.yaml" }]);
  });
});

describe("an engine around a network", () => {
  const model = loadModel([
    {
      file: "model/hand.yaml",
      text: `writer: hand
elements:
  - { id: box, kind: host, type: rehearsal, title: A machine }
  - { id: engine, kind: zone, type: engine, in: box, title: Docker Engine, tech: docker }
  - { id: net, kind: zone, in: engine, title: The network }
  - { id: a, kind: service, in: net, title: A }
  - { id: b, kind: service, in: net, title: B }
  - { id: ops, kind: service, in: box, title: Ops }
  - { id: x, kind: external, type: live, title: X }
relations:
  - { from: a, to: b, kind: calls }
  - { from: ops, to: b, kind: calls }
  - { from: b, to: x, kind: stands-in-for, label: Stands in for }
`,
    },
    { file: "model/evidence.yaml", text: "writer: evidence\nelements:\n  - { id: engine, platform: linux/amd64, source: evidence/engine-platform.yaml }\n" },
  ]);
  const view = parseView(
    "goal: G\nframe: { eyebrow: E, title: T }\nshow: [box, x]\nlayout:\n  columns:\n    box: [[engine], [ops]]\n    net: [[a], [b]]\n  below: {x: b}\n",
    "views/v.yaml",
  );
  const measures = (scene: SystemScene): Measures => {
    const m: Measures = { boxes: {}, containers: {}, labels: {} };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 34, left: 18, right: 18, bottom: 18, minWidth: 200, minHeight: 52 };
      else m.boxes[b.id] = { w: 100, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    return m;
  };

  it("is a Zone of kind Engine, named with its platform, with an icon of its own and its technology's logo top-right", () => {
    const engine = systemScene(model, view).boxes.find((b) => b.id === "engine");
    expect(engine).toMatchObject({ component: "Zone", variant: { Kind: "Engine" }, text: { Name: "Docker Engine · linux/amd64" }, logo: "Logo/Docker", flags: { "Show logo": true, "Show name": true } });
    expect(iconsOf(engine as SceneBox).icon).toBe("Icon/Engine");
    const facts = checkView(model, view).backlog.map((f) => `${f.kind}:${f.of}`);
    expect(facts).toContain("technology:engine");
    expect(facts).not.toContain("technology:net");
  });

  it("draws a cluster inside it with the cluster's own logo, and an engine that names none as Docker", () => {
    const cats = loadModel([
      {
        file: "model/hand.yaml",
        text: `writer: hand
elements:
  - { id: laptop, kind: host, type: rehearsal, os: macos, title: A laptop }
  - { id: docker, kind: zone, type: engine, in: laptop, title: Docker Engine }
  - { id: cluster, kind: zone, type: engine, in: docker, title: Kubernetes, tech: kubernetes }
  - { id: cats, kind: service, in: cluster, title: Cats }
`,
      },
    ]);
    const catsView = parseView(
      "goal: G\nframe: { eyebrow: E, title: T }\nshow: [laptop]\ncard:\n  eyebrow: E\n  rows: [{ title: Cats, of: [cats] }]\n  where: [{ of: laptop, text: 'On a laptop, in' }, { of: cluster, text: Kubernetes }, { of: docker, text: Docker }]\n",
      "views/v.yaml",
    );
    const boxes = systemScene(cats, catsView).boxes;
    const zone = (id: string): SceneBox => boxes.find((b) => b.id === id) as SceneBox;
    expect(zone("cluster")).toMatchObject({ component: "Zone", variant: { Kind: "Engine" }, logo: "Logo/Kubernetes", flags: { "Show logo": true } });
    expect(iconsOf(zone("cluster")).icon).toBe("Icon/Engine");
    // An engine that names no technology shows Docker's logo, in its top-right corner as every zone's
    expect(zone("docker")).toMatchObject({ logo: "Logo/Docker", flags: { "Show logo": true } });
    expect(iconsOf(zone("docker")).icon).toBe("Icon/Engine");
    expect(cardOf(cats, catsView, undefined).where.map((w) => w.logo)).toEqual(["Logo/macOS", "Logo/Kubernetes", "Logo/Docker"]);
  });

  it("takes its own sides out of the gap beside it, so the machine is no wider for it", async () => {
    const scene = systemScene(model, view);
    const placed = await layoutScene(scene, measures(scene));
    const engine = placed.boxes.engine as { x: number; w: number };
    const net = placed.boxes.net as { w: number };
    expect(engine.w).toBe(net.w + 36);
    expect((placed.boxes.ops as { x: number }).x - (engine.x + engine.w)).toBe(GAP.besideContainer - 36);
  });

  it("puts a line's label clear of the borders it crosses", async () => {
    const scene = systemScene(model, view);
    const placed = await layoutScene(scene, measures(scene));
    const label = Object.entries(placed.edges).find(([id]) => id.startsWith("stands-in-for"))?.[1].label;
    const machine = placed.boxes.box as { y: number; h: number };
    const x = placed.boxes.x as { y: number };
    expect(label?.y).toBeGreaterThanOrEqual(machine.y + machine.h);
    expect((label?.y ?? 0) + 18).toBeLessThanOrEqual(x.y);
  });
});

describe("a picture drawn without Figma", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  /** A copy of the Shop with measures of its own, as a measure pass would keep them. */
  async function measuredShop(): Promise<string> {
    const root = mkdtempSync(join(tmpdir(), "shchn-svg-"));
    dirs.push(root);
    cpSync(join(SHOP, ".."), root, { recursive: true });
    const project = loadProject(root);
    const scene = systemScene(project.model, project.views.get("installation-1") as View, project.plans);
    const m: Measures = { boxes: {}, containers: {}, labels: {}, frame: { planInset: 96 } };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 60, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 78 };
      else m.boxes[b.id] = { w: 180, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    writeMeasures(project, "installation-1", m);
    return root;
  }
  const fake: TextMeasure = { width: (t, s) => [...t].length * s.size * 0.6, extents: (s) => ({ ascender: s.size, descender: -s.size * 0.25 }) };

  it("draws the frame, the strip, every box and its text, with nothing loaded from outside", async () => {
    const { model, report, plans } = shop();
    const scene = systemScene(model, report, plans);
    const m: Measures = { boxes: {}, containers: {}, labels: {}, frame: { planInset: 96 } };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 60, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 78 };
      else m.boxes[b.id] = { w: 180, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    const placement = await layoutScene(scene, m);
    const { svg, width, glyphs } = sceneSvg(scene, placement, { assets: {}, measure: fake });
    expect(width).toBe(placement.frame?.width);
    expect(svg).toContain(FONTS);
    for (const text of ["SHOP · INSTALLATION · PHASE 1", "Gateway", "Stands in for", "LEGEND"]) expect(svg).toContain(text);
    // The strip draws no title, no count and no marker: the eyebrow names the plan, the bars show where its phases
    // stand, the report's bar is outlined
    for (const text of ["THE INSTALLATION PLAN", "1 in review  ·  4 not started", "This report"]) expect(svg).not.toContain(text);
    // and no note beside its key unless the view gives one
    expect(svg).not.toContain("share of the work");
    // The summary's items 8 px apart: each bullet is a whole number of 24 px lines and 8 px below the one before
    const bullets = [...svg.matchAll(/y="([\d.]+)"[^>]*>•<\/text>/g)].map((m) => Number(m[1]));
    expect(bullets.length).toBeGreaterThan(1);
    for (let i = 1; i < bullets.length; i++) expect(((bullets[i] as number) - (bullets[i - 1] as number) - 8) % 24).toBe(0);
    // The legend's card is as wide as the rule above it: the frame's width less its margins
    expect(svg).toContain(`width="${width - 2 * 48 - 1}" height=`);
    // Nothing but its namespace names an address
    expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(/https?:|href=/);
    expect(glyphs.get("JetBrains Mono 500")?.has("G")).toBe(true);
    expect(sceneSvg(scene, placement, { assets: {}, measure: fake }).svg).toBe(svg);
    // The legend's meanings start on one edge, whatever sample (a line, or a tag of any width) stands before each
    const meaningX = scene.legend.rows.map((r) => svg.match(new RegExp(`<text xml:space="preserve" x="([\\d.]+)"[^>]*>${r.meaning.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</text>`))?.[1]);
    expect(meaningX.every((x) => x !== undefined)).toBe(true);
    expect(new Set(meaningX).size).toBe(1);
  });

  it("draws a container's name over the lines, on a plate the colour of what is behind it", async () => {
    const { model, report, plans } = shop();
    const scene = systemScene(model, report, plans);
    const m: Measures = { boxes: {}, containers: {}, labels: {}, frame: { planInset: 96 } };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 60, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 78 };
      else m.boxes[b.id] = { w: 180, h: 59 };
    }
    for (const e of scene.edges) if (e.label) m.labels[e.id] = { w: 98, h: 18 };
    const { svg } = sceneSvg(scene, await layoutScene(scene, m), { assets: {}, measure: fake });
    // the picture ends where the legend starts, which draws sample lines of its own
    const legend = svg.indexOf(">LEGEND</text>");
    // a line is a path (a box's border is a rect), its arrowhead a closed path after it
    const lastLine = svg.lastIndexOf('<path d="M', legend);
    const host = scene.boxes.find((b) => b.component === "Host");
    const zone = scene.boxes.find((b) => b.component === "Zone");
    for (const b of [host, zone]) {
      const name = b?.text.Name ?? "";
      expect(name).not.toBe("");
      const at = svg.lastIndexOf(`>${name}</text>`, legend);
      expect(at).toBeGreaterThan(lastLine);
      // the plate is the rect drawn just before the name's icon and text, filled, with no border
      const plate = svg.slice(0, at).lastIndexOf("<rect ");
      expect(svg.slice(plate, svg.indexOf("/>", plate))).toMatch(/fill="#[0-9a-f]{6}" rx="6"|rx="6"[^>]*fill="#[0-9a-f]{6}"/);
    }
  });

  it("embeds its fonts as subsets, and gives the same bytes every time, as SVG and as PNG", async () => {
    const root = await measuredShop();
    const a = await svgOf(loadProject(root), "installation-1");
    const b = await svgOf(loadProject(root), "installation-1");
    expect(a.svg).toBe(b.svg);
    expect(a.svg).not.toContain(FONTS);
    expect(a.svg).toMatch(/@font-face\{font-family:"Inter";font-weight:600;src:url\(data:font\/woff2;base64,/);
    const png = await pngOf(loadProject(root), "installation-1");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect((await renderPng(b, 2)).equals(png)).toBe(true);
    // At 2× by default, as the teaser: the post's full picture, at 1×, blurs on a screen of two pixels to the point
    const once = await renderPng(b);
    expect(png.readUInt32BE(16)).toBe(2 * once.readUInt32BE(16));
  }, 30_000);

  it("exports the laid-out scene as JSON for a page: placed boxes, routed lines, the strip's shares, every fact's provenance, the same bytes twice", async () => {
    const root = await measuredShop();
    const json = await sceneJsonOf(loadProject(root), "installation-1");
    expect(await sceneJsonOf(loadProject(root), "installation-1")).toBe(json);
    const scene = JSON.parse(json) as SceneJson;
    expect(scene.schema).toBe("shchn.scene/1");
    expect(scene.sources.from).toBe("head");
    const gateway = scene.boxes.find((b) => b.id === "gateway");
    expect(gateway).toMatchObject({ component: "Service", name: "Gateway", icon: "Icon/Service", w: 180, h: 59, state: { is: "rehearsed", step: "proved" } });
    expect(scene.facts.gateway?.find((f) => f.fact === "title")).toMatchObject({ value: "Gateway", writer: "hand", repo: "self" });
    expect(scene.edges.find((e) => e.kind === "Stands in for")?.labelAt).toBeDefined();
    expect(scene.plan?.steps[0]).toMatchObject({ id: "1", status: "in review", current: true, name: "Build the kit, and rehearse it on a laptop" });
    expect(scene.plan?.rule).toEqual({ minBar: 26, gapInGroup: 2, gapBetweenGroups: 12 });
    expect(Object.keys(scene.assets)).toContain("Icon/Service");
    // Keys sorted at every level: the same data gives the same bytes
    expect(Object.keys(scene)).toEqual([...Object.keys(scene)].sort());
  });

  it("needs the view measured, and says how", () => {
    const root = mkdtempSync(join(tmpdir(), "shchn-svg-"));
    dirs.push(root);
    cpSync(join(SHOP, ".."), root, { recursive: true });
    expect(error(() => readMeasures(loadProject(root), "installation-1"))).toMatch(/has not been measured: run the measure pass in Figma/);
  });
});

describe("a plan's names", () => {
  const SHOP_PLAN = new URL("../examples/system/shop/docs/installation-plan.md", import.meta.url).pathname;

  it("are the plan's own words only when the project allows it", () => {
    const md = readFileSync(SHOP_PLAN, "utf8");
    const own = planFromMarkdown(md, "installation", { names: "plan" }).plan;
    expect(own.title).toBe("The Shop's installation plan");
    expect(own.groups).toEqual({ "1": "Build the kit", "2": "Back it up, and watch it", "3": "Stand the server up", "4": "Open the shop" });
    expect(own.phases.find((p) => p.id === "2b")?.name).toBe("Watch it from outside");
    const none = planFromMarkdown(md, "installation").plan;
    expect(none.title).toBeUndefined();
    expect(none.phases.some((p) => p.name)).toBe(false);
  });

  it("given by hand win over the plan's, and must name what the plan has", () => {
    const plan = planFromMarkdown(readFileSync(SHOP_PLAN, "utf8"), "installation", { names: "plan" }).plan;
    const plans = readPlans([
      { file: "plans/installation.yaml", text: planYaml(plan) },
      { file: "plans/installation.names.yaml", text: "title: Installation\ngroups: {\"2\": Backups}\nphases: {2a: Backups and restores}\n" },
    ]);
    const named = plans.get("installation");
    expect(named?.title).toBe("Installation");
    expect(named?.groups?.["2"]).toBe("Backups");
    expect(named?.groups?.["1"]).toBe("Build the kit");
    expect(named?.phases.find((p) => p.id === "2a")?.name).toBe("Backups and restores");
    expect(error(() => readPlans([{ file: "plans/installation.yaml", text: planYaml(plan) }, { file: "plans/installation.names.yaml", text: "phases: {9z: Nothing}\n" }]))).toMatch(/has no phase "9z"/);
  });
});

describe("a report's card", () => {
  it("groups the parts into rows, each in its weakest part's state, under a stepper of the plan's groups by share", () => {
    const { model, report, plans } = shop();
    const card = cardOf(model, report, plans.get("installation"));
    expect(card.status).toBe("in review");
    expect(card.rows.map((r) => r.chip?.label)).toEqual(["Rehearsed", "Rehearsed", "Rehearsed", "Rehearsed", "Written", "No access yet"]);
    expect(card.rows[5]).toMatchObject({ note: "emulated for now", chip: { step: "not-yet" } });
    expect(card.stepper.map((s) => s.label)).toEqual(["1", "2", "3", "4"]);
    expect(card.stepper[0]).toMatchObject({ current: true, fill: [{ status: "in review", share: 1 }] });
    expect(card.where[0]).toEqual({ logo: "Logo/macOS", text: "On a developer's laptop" });
  });

  it("holds six rows at most, of parts the model has", () => {
    const text = readFileSync(join(SHOP, "views/installation-1.yaml"), "utf8");
    const seven = text.replace("    - { title: The web shop, of: [web] }", "    - { title: The web shop, of: [web] }\n    - { title: One more, of: [web] }\n    - { title: And another, of: [web] }");
    expect(error(() => parseView(seven, "views/v.yaml"))).toMatch(/8 rows, and a card holds 6 at most/);
    const { model } = shop();
    expect(error(() => selectView(model, parseView(text.replace("of: [web] }", "of: [nowhere] }"), "views/v.yaml")))).toMatch(/card\.rows\[1\]\.of names "nowhere"/);
  });

  it("is drawn 1200 px wide, its text never under 35 px, the same bytes every time", async () => {
    const { model, report, plans } = shop();
    const card = cardOf(model, report, plans.get("installation"));
    const fake: TextMeasure = { width: (t, s) => [...t].length * s.size * 0.6, extents: (s) => ({ ascender: s.size, descender: -s.size * 0.25 }) };
    const { svg, width } = cardSvg(card, { assets: {}, measure: fake });
    expect(width).toBe(1200);
    const sizes = [...svg.matchAll(/font-size="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(35);
    expect(svg).toContain("The payment provider");
    const root = mkdtempSync(join(tmpdir(), "shchn-card-"));
    try {
      cpSync(join(SHOP, ".."), root, { recursive: true });
      const a = await teaserOf(loadProject(root), "installation-1");
      expect(a.subarray(1, 4).toString()).toBe("PNG");
      expect((await teaserOf(loadProject(root), "installation-1")).equals(a)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("the checks on a request's path", () => {
  // The Shop behind an edge service that filters requests: who sends them, the checks each passes, what each does to a
  // request it stops, and where a request ends. Invented, as every example here.
  const EDGE_SHOP = `writer: hand
elements:
  - { id: internet, kind: zone, type: internet, title: The internet }
  - { id: shopper, kind: external, type: live, in: internet, role: sender, actor: person, title: A shopper, caption: browses and buys }
  - { id: bot, kind: external, type: live, in: internet, role: sender, actor: bot, threat: true, title: A bot, caption: tries every coupon code }
  - { id: edge, kind: zone, type: edge, tech: cloudflare, title: Front door }
  - { id: first, kind: zone, type: step, step: 1, in: edge, title: Rules }
  - { id: edge-rules, kind: service, in: first, role: check, does: [blocks, challenges], title: Bot rules, stops: networks that sent bots before, lets_through: any other network }
  - { id: edge-header, kind: service, in: edge, title: Edge header, adds: a header that proves the request came through the edge }
  - { id: server, kind: host, type: production, title: The shop's server }
  - { id: guard, kind: zone, type: script, in: server, title: Cart guard }
  - { id: cart-guard, kind: service, in: guard, role: check, does: [refuses], title: Price check, stops: an order whose price was changed in the browser }
  - { id: other-shops, kind: service, in: guard, role: check, does: [redirects], title: Old address, stops: a request for the shop's old address }
  - { id: deny-list, kind: store, type: list, in: guard, title: Deny list }
  - { id: refused, kind: outcome, type: refused, in: server, title: Refused, caption: an error page; nothing runs }
  - { id: shop, kind: service, in: server, title: The shop }
relations:
  - { from: shopper, to: edge-rules, kind: calls }
  - { from: bot, to: edge-rules, kind: calls }
  - { from: edge-rules, to: edge-header, kind: calls }
  - { from: edge-header, to: cart-guard, kind: calls }
  - { from: cart-guard, to: refused, kind: calls }
  - { from: cart-guard, to: shop, kind: calls }
  - { from: cart-guard, to: deny-list, kind: reads }
  - { from: other-shops, to: deny-list, kind: reads }
  - { from: other-shops, to: deny-list, kind: writes }
`;
  const model = loadModel([{ file: "model/hand.yaml", text: EDGE_SHOP }]);
  const viewOf = (extra = "") => parseView(`goal: G\nframe: { eyebrow: SHOP · EDGE, title: What a request to the shop passes, summary: [Every request passes the edge first.], source: "the shop's rules" }\nshow: [internet, edge, server]\nstates: none\n${extra}`, "views/edge.yaml");
  const box = (scene: SystemScene, id: string): SceneBox => scene.boxes.find((b) => b.id === id) as SceneBox;

  it("draws a sender as an Actor, a check as a Check with its chip, a transform, an outcome and the new zones", () => {
    const scene = systemScene(model, viewOf());
    expect(box(scene, "shopper")).toMatchObject({ component: "Actor", variant: { Kind: "Person", Threat: "No" }, text: { Name: "A shopper", Caption: "Browses and buys" } });
    expect(box(scene, "bot")).toMatchObject({ component: "Actor", variant: { Kind: "Bot", Threat: "Yes" } });
    expect(box(scene, "edge-rules")).toMatchObject({ component: "Check", text: { Name: "Bot rules", Stops: "Networks that sent bots before" }, chip: { label: "Blocks or challenges", tone: "Stop" } });
    expect(box(scene, "other-shops").chip).toEqual({ label: "Redirects", tone: "Redirect" });
    expect(box(scene, "edge-header")).toMatchObject({ component: "Transform", text: { Does: "A header that proves the request came through the edge" }, chip: { label: "Adds", tone: "Change" } });
    expect(box(scene, "refused")).toMatchObject({ component: "Outcome", variant: { Kind: "Refused" }, text: { Caption: "An error page; nothing runs" } });
    expect(box(scene, "deny-list")).toMatchObject({ component: "Store", variant: { Kind: "List" } });
    // A zone shows its technology's logo top-right, a step its number, and one named for its kind the kind alone
    expect(box(scene, "edge")).toMatchObject({ component: "Zone", variant: { Kind: "Edge" }, logo: "Logo/Cloudflare", flags: { "Show logo": true, "Show name": true } });
    expect(iconsOf(box(scene, "edge")).icon).toBe("Icon/Edge");
    expect(box(scene, "first")).toMatchObject({ variant: { Kind: "Step" }, text: { Step: "Step 1", Name: "Rules" } });
    expect(iconsOf(box(scene, "first")).label).toBe("Step 1");
    expect(box(scene, "internet")).toMatchObject({ variant: { Kind: "Internet" }, flags: { "Show name": false } });
    expect(box(scene, "guard")).toMatchObject({ variant: { Kind: "Script" } });
    // None of them carries Badges or a logo
    for (const id of ["shopper", "edge-rules", "edge-header", "refused"]) expect(box(scene, id)).toMatchObject({ tags: [], flags: {} });
    expect(box(scene, "edge-rules").logo).toBeUndefined();
  });

  it("draws a check that says what it lets through as a Rule on a picture of a check's rules", () => {
    expect(box(systemScene(model, viewOf("checks: rows\n")), "edge-rules")).toMatchObject({ component: "Rule", text: { Stops: "Networks that sent bots before", "Lets through": "Any other network" } });
    // and a check that does not say it stays a Check
    expect(box(systemScene(model, viewOf("checks: rows\n")), "cart-guard").component).toBe("Check");
    expect(error(() => viewOf("checks: tiles\n"))).toMatch(/checks: expected cards or rows/);
  });

  it("draws a read from what is read to the one that reads it, dashed, unless a call or a write joins the two already", () => {
    const scene = systemScene(model, viewOf());
    const reads = scene.edges.filter((e) => e.kind === "Read");
    expect(reads).toEqual([{ id: "reads:cart-guard -> deny-list", from: "deny-list", to: "cart-guard", kind: "Read", planned: false, arrow: true }]);
    expect(scene.edges.some((e) => e.from === "other-shops" && e.to === "deny-list" && e.kind === "Call")).toBe(true);
  });

  it("gives the legend a row per chip word first, then the lines, each in the view's words where it gives them", () => {
    const scene = systemScene(model, viewOf('legend: { read: "A list read for every request", chips: { Refuses: "The shop answers with an error" } }\n'));
    expect(scene.legend.rows.map((r) => r.chip?.label ?? r.mark)).toEqual(["Blocks", "Challenges", "Adds", "Refuses", "Redirects", "call", "read"]);
    expect(scene.legend.rows.find((r) => r.chip?.label === "Refuses")?.meaning).toBe("The shop answers with an error");
    expect(scene.legend.rows.find((r) => r.chip?.label === "Adds")?.chip?.tone).toBe("Change");
    expect(scene.legend.rows.find((r) => r.chip?.label === "Redirects")?.chip?.tone).toBe("Redirect");
    expect(scene.legend.rows.find((r) => r.mark === "read")).toMatchObject({ edge: "Read", meaning: "A list read for every request" });
  });

  it("asks no state of a sender or an outcome, and counts a check's words as facts a person gave", () => {
    const result = checkView(model, parseView("goal: G\nframe: { eyebrow: E, title: T }\nshow: [internet, edge, server]\n", "views/v.yaml"));
    expect(result.warnings.filter((w) => /^(shopper|bot|refused|internet|edge):.*no state/.test(w))).toEqual([]);
    const words = result.backlog.filter((f) => f.kind === "words").map((f) => f.of);
    expect(words).toContain("edge-rules");
    expect(words).toContain("refused");
  });

  const fake: TextMeasure = { width: (t, st) => [...t].length * st.size * 0.6, extents: (st) => ({ ascender: st.size, descender: -st.size * 0.25 }) };
  const measured = (scene: SystemScene): Measures => {
    const m: Measures = { boxes: {}, containers: {}, labels: {} };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 34, left: 18, right: 18, bottom: 18, minWidth: 200, minHeight: 52 };
      else m.boxes[b.id] = { w: 220, h: 86 };
    }
    return m;
  };

  it("is drawn without Figma: every part's text and chip, a read dashed, a zone's logo top-right", async () => {
    const scene = systemScene(model, viewOf());
    const placement = await layoutScene(scene, measured(scene));
    const assets = Object.fromEntries(["Icon/Edge", "Icon/Filter", "Icon/Key", "Icon/Person", "Icon/Bot", "Icon/Refused", "Logo/Cloudflare"].map((n) => [n, { w: 16, h: 16, svg: `<path data-asset="${n}"/>` }]));
    const { svg } = sceneSvg(scene, placement, { assets, measure: fake });
    for (const text of ["A shopper", "A bot", "Bot rules", "Blocks or challenges", "Adds", "Redirects", "Refused", "EDGE", "STEP 1", "SCRIPT", "LIST"]) expect(svg).toContain(text);
    // The internet zone is named by its kind alone
    expect(svg).not.toContain(">The internet</text>");
    for (const asset of ["Icon/Edge", "Icon/Key", "Icon/Bot", "Icon/Refused", "Logo/Cloudflare"]) expect(svg).toContain(`data-asset="${asset}"`);
    expect(svg).toContain('stroke-dasharray="5 4"');
    // A threat's outline, a refusal's and a redirect's colours
    for (const hex of ["#f87171", "#fee2e2", "#eff6ff"]) expect(svg).toContain(hex);
  });

  it("draws the picture alone with --body, and prints the frame's text for the page", async () => {
    const scene = systemScene(model, viewOf());
    const placement = await layoutScene(scene, measured(scene));
    const full = sceneSvg(scene, placement, { assets: {}, measure: fake });
    const body = sceneSvg(scene, placement, { assets: {}, measure: fake, body: true });
    expect(full.svg).toContain("What a request to the shop passes");
    // Its <title> still names it for a screen reader; nothing of the frame is drawn
    for (const text of ["What a request to the shop passes", "SHOP · EDGE", "the shop's rules", "Every request passes the edge first."]) expect(body.svg).not.toContain(`>${text}</text>`);
    expect(body.svg).toContain("LEGEND");
    expect(body.width).toBeLessThan(full.width);
    expect(frameText(scene)).toBe("**SHOP · EDGE**\n\n# What a request to the shop passes\n\nEvery request passes the edge first.\n\n_the shop's rules_\n");
  });

  it("takes the project's defaults: the flow's direction, and the frame's text on the page", () => {
    const root = mkdtempSync(join(tmpdir(), "shchn-defaults-"));
    try {
      expect(configFrom(root, "defaults: { direction: down, frame: page }\n").defaults).toEqual({ direction: "down", frame: "page" });
      expect(configFrom(root, undefined).defaults).toEqual({ frame: "image" });
      expect(error(() => configFrom(root, "defaults: { frame: poster }\n"))).toMatch(/defaults.frame: expected image or page/);
      expect(parseView("goal: G\nframe: { eyebrow: E, title: T }\nshow: [a]\n", "views/v.yaml", { direction: "down" }).layout.direction).toBe("down");
      expect(parseView("goal: G\nframe: { eyebrow: E, title: T }\nshow: [a]\nlayout: { direction: right }\n", "views/v.yaml", { direction: "down" }).layout.direction).toBe("right");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("draws a measured project's picture alone when its config says the frame's text is the page's", async () => {
    const root = mkdtempSync(join(tmpdir(), "shchn-edge-"));
    try {
      mkdirSync(join(root, ".shchn", "model"), { recursive: true });
      mkdirSync(join(root, ".shchn", "views"), { recursive: true });
      writeFileSync(join(root, ".shchn", "config.yaml"), "defaults: { direction: down, frame: page }\n");
      writeFileSync(join(root, ".shchn", "model", "hand.yaml"), EDGE_SHOP);
      writeFileSync(join(root, ".shchn", "views", "edge.yaml"), "goal: G\nframe: { eyebrow: SHOP · EDGE, title: What a request to the shop passes }\nshow: [internet, edge, server]\nstates: none\n");
      const project = loadProject(root);
      expect(project.views.get("edge")?.layout.direction).toBe("down");
      writeMeasures(project, "edge", measured(systemScene(project.model, project.views.get("edge") as View)));
      const picture = await svgOf(loadProject(root), "edge");
      expect(picture.svg).not.toContain(">What a request to the shop passes</text>");
      expect((await svgOf(loadProject(root), "edge", undefined, false)).svg).toContain(">What a request to the shop passes</text>");
      expect(textOf(loadProject(root), "edge")).toContain("# What a request to the shop passes");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("environments on a picture", () => {
  const ENVS = `writer: hand
elements:
  - { id: cloud, kind: zone, type: account, title: Our cloud account }
  - { id: shared, kind: host, type: development, in: cloud, title: A shared machine }
  - { id: preview, kind: service, env: preview, in: shared, title: Preview }
  - { id: staging, kind: service, env: staging, in: shared, title: Staging }
  - { id: db, kind: store, type: database, env: staging, in: shared, title: Database }
  - { id: production, kind: host, type: production, env: production, in: cloud, title: Production }
  - { id: payments, kind: external, type: live, title: Payments }
relations:
  - { from: staging, to: payments, kind: calls }
  - { from: production, to: payments, kind: calls }
`;
  const model = (): SystemModel => loadModel([{ file: "model/hand.yaml", text: ENVS }]);
  const view = (show = "[cloud, payments]", extra = ""): View => parseView(`goal: g\nframe: { eyebrow: E, title: T }\nshow: ${show}\nstates: none\n${extra}`, "views/v.yaml");
  const fake: TextMeasure = { width: (t, s) => [...t].length * s.size * 0.6, extents: (s) => ({ ascender: s.size, descender: -s.size * 0.25 }) };

  it("marks each part with its environment's badge where a picture shows two or more, the legend saying each once", () => {
    const scene = systemScene(model(), view());
    const at = (id: string) => scene.boxes.find((b) => b.id === id)!;
    expect([at("preview").env, at("staging").env, at("db").env]).toEqual(["Preview", "Staging", "Staging"]);
    expect(at("db").flags["Show badges"]).toBe(true);
    // A host's kind is its own badge; a part with no environment has none
    expect(at("production").env).toBeUndefined();
    expect(at("payments").env).toBeUndefined();
    expect(scene.legend.rows.filter((r) => r.mark === "env")).toEqual([
      { mark: "env", meaning: "A part of preview", env: "Preview" },
      { mark: "env", meaning: "A part of staging", env: "Staging" },
    ]);
    const said = systemScene(model(), view(undefined, 'legend: { environments: { preview: "A part of preview, which gets every change" } }'));
    expect(said.legend.rows.find((r) => r.env === "Preview")?.meaning).toBe("A part of preview, which gets every change");
    // One environment on the picture: no colour needed to tell them apart
    const alone = systemScene(model(), view("[preview]"));
    expect(alone.boxes.every((b) => b.env === undefined)).toBe(true);
    expect(alone.legend.rows.some((r) => r.mark === "env")).toBe(false);
  });

  it("draws a host that holds nothing by its header alone, and an account zone as the Zone's Account", () => {
    const scene = systemScene(model(), view());
    const at = (id: string) => scene.boxes.find((b) => b.id === id)!;
    expect(at("production").flags["Show content"]).toBe(false);
    expect(at("shared").flags["Show content"]).toBeUndefined();
    expect(at("cloud").variant.Kind).toBe("Account");
  });

  it("refuses an environment the library has no badge for", () => {
    expect(error(() => loadModel([{ file: "model/h.yaml", text: "writer: hand\nelements:\n  - { id: a, kind: service, env: qa }" }]))).toMatch(/env: expected one of development, production, rehearsal, temporary, preview, staging/);
  });

  it("draws the badges without Figma, in each environment's colours, their icons in the badge's text colour", async () => {
    const scene = systemScene(model(), view());
    const m: Measures = { boxes: {}, containers: {}, labels: {} };
    for (const b of scene.boxes) {
      if (b.container) m.containers[b.id] = { top: 42, left: 18, right: 18, bottom: 18, minWidth: 300, minHeight: 60 };
      else m.boxes[b.id] = { w: 220, h: b.component === "Host" ? 44 : 57 };
    }
    const assets = Object.fromEntries(["Icon/Pencil", "Icon/Proof", "Icon/Person", "Icon/Account"].map((n) => [n, { w: 16, h: 16, svg: `<path data-asset="${n}" stroke="#334155"/>` }]));
    const { svg } = sceneSvg(scene, await layoutScene(scene, m), { assets, measure: fake });
    for (const hex of ["#7c3aed", "#0d9488", "#f97316"]) expect(svg).toContain(hex);
    for (const icon of ["Icon/Pencil", "Icon/Proof", "Icon/Person"]) expect(svg).toContain(`data-asset="${icon}" stroke="#ffffff"`);
    // The zone's own icon keeps the neutral colour
    expect(svg).toContain('data-asset="Icon/Account" stroke="#334155"');
    // The production host is drawn as a host, by its header: its name and its badge, not as a card
    expect(svg).toContain(">Production</text>");
  });

  it("draws every stroke of a badge's icon in the badge's colour: the library's icons hold no colour but the neutral one", () => {
    const library = JSON.parse(readFileSync(new URL("../tools/figma/assets.json", import.meta.url), "utf8")) as { assets: Record<string, { svg: string }> };
    for (const [kind, name] of Object.entries(BADGE_ICON)) {
      const icon = library.assets[name];
      expect(icon, `${kind}'s icon ${name}`).toBeDefined();
      const colours = new Set(tintIcon((icon as { svg: string }).svg, "#ffffff").match(/#[0-9a-f]{3,8}\b|currentColor|rgb\(/gi));
      expect([...colours], `${kind}'s icon ${name}`).toEqual(["#ffffff"]);
    }
  });
});
