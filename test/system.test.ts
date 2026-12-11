import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { backlogByKind, checkView } from "../src/core/system/check";
import { GAP, type Measures, type Placement, layoutScene } from "../src/core/system/layout";
import { type SystemModel, SystemModelError, loadModel, mergeFragments, parseFragment, stepOf } from "../src/core/system/model";
import { checkPlacement } from "../src/core/system/placement";
import { type SystemScene, systemScene } from "../src/core/system/scene";
import { type View, parseView, selectView } from "../src/core/system/view";
import { placementBrief, placingRules, writePlacement } from "../tools/lib/systemPlace";
import { loadProject } from "../tools/lib/systemProject";

const SHOP = new URL("../examples/system/shop/.shchn/", import.meta.url).pathname;

function shop(): { model: SystemModel; view: View } {
  const dir = join(SHOP, "model");
  const model = loadModel(readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort().map((f) => ({ file: `model/${f}`, text: readFileSync(join(dir, f), "utf8") })));
  const view = parseView(readFileSync(join(SHOP, "views/installation-1.yaml"), "utf8"), "views/installation-1.yaml");
  return { model, view };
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
