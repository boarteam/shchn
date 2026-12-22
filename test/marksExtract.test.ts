import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SystemModelError, loadModel, parseFragment } from "../src/core/system/model";
import { fragmentYaml } from "../tools/lib/extract/fragment";
import { findMarks, marksFragment } from "../tools/lib/extract/marks";
import { extractNow } from "../tools/lib/systemExtract";
import { pinView, textsAt } from "../tools/lib/systemPin";
import { loadProject, readConfig } from "../tools/lib/systemProject";

// The marks extractor on the invented Shop: facts its developers wrote in comments beside
// the code they describe, in a proxy's configuration, a PHP front file, an ini file and a
// script. No network.

const GATEWAY = [
  "server {",
  "  # --- Only the shop's own edge reaches the web shop ---",
  "  # shchn:",
  "  #   id: gateway",
  "  #   kind: service",
  "  #   role: check",
  "  #   does: [refuses]",
  "  #   title: Only the edge",
  "  #   calls: [web, { to: api, label: /api/ }]",
  "  # A request without the edge's header is refused before it reaches the shop.",
  "  if ($http_x_edge = '') { return 403; }",
  "}",
].join("\n");

const FRONT = [
  "<?php",
  "/**",
  " * Runs before every page.",
  " *",
  " * shchn:",
  " *   id: cart-guard",
  " *   kind: service",
  " *   in: laptop",
  " *   title: Cart guard",
  " *   reads: [db]",
  " */",
  "require __DIR__ . '/cart.php';",
].join("\n");

const INI = ["; shchn: { id: monitor, note: reads this file at start }", "interval = 60"].join("\n");
const SCRIPT = ["// shchn: { id: ops, writes: [backups] }  ", "run();"].join("\n");

describe("a mark", () => {
  it("is a block of comment lines under `shchn:`, whatever the comment leader", () => {
    expect(findMarks(GATEWAY, "gateway.conf")).toEqual([
      { line: 3, mapping: { id: "gateway", kind: "service", role: "check", does: ["refuses"], title: "Only the edge", calls: ["web", { to: "api", label: "/api/" }] } },
    ]);
    expect(findMarks(FRONT, "front.php")).toEqual([{ line: 5, mapping: { id: "cart-guard", kind: "service", in: "laptop", title: "Cart guard", reads: ["db"] } }]);
  });

  it("is a mapping on one line, after ; or //", () => {
    expect(findMarks(INI, "monitor.ini")[0]?.mapping).toEqual({ id: "monitor", note: "reads this file at start" });
    expect(findMarks(SCRIPT, "ops.js")[0]?.mapping).toEqual({ id: "ops", writes: ["backups"] });
  });

  it("starts with the word the project chooses, and then only with it", () => {
    const text = ["# diagram:", "#   id: gateway", "#   title: Only the edge", "# shchn: { id: web }"].join("\n");
    expect(findMarks(text, "f", "diagram")).toEqual([{ line: 1, mapping: { id: "gateway", title: "Only the edge" } }]);
    expect(findMarks(text, "f")).toEqual([{ line: 4, mapping: { id: "web" } }]);
    expect(() => findMarks(text, "f", "dia gram")).toThrow(/"dia gram" cannot start a mark/);
  });

  it("ends at the first comment line not indented under it, and ignores `shchn:` in the middle of a sentence", () => {
    const text = ["# shchn:", "#   id: web", "# and this line is prose", "# see shchn: the docs"].join("\n");
    expect(findMarks(text, "f")).toEqual([{ line: 1, mapping: { id: "web" } }]);
  });

  it("says where a mark is wrong", () => {
    const error = (text: string): string => {
      try {
        findMarks(text, "web/app.conf");
      } catch (e) {
        expect(e).toBeInstanceOf(SystemModelError);
        return (e as Error).message;
      }
      return "no error";
    };
    expect(error("x\n# shchn:\nserver {}")).toMatch(/^web\/app\.conf:2: a mark with nothing under it/);
    expect(error("# shchn: just words")).toMatch(/^web\/app\.conf:1: a mark is a mapping/);
    expect(error("# shchn: { id: web")).toMatch(/^web\/app\.conf:1: the mark is not YAML/);
  });
});

describe("the marks extractor", () => {
  const files = [
    { source: "code:deploy/gateway.conf", text: GATEWAY },
    { source: "code:web/front.php", text: FRONT },
    { source: "code:README.md", text: "# The shop\n" },
  ];

  it("writes an element per mark, its facts as written and its source the file, and a relation per id it names", () => {
    const { fragment, notes } = marksFragment(files);
    expect(fragment.writer).toBe("marks");
    expect(fragment.read).toEqual(["code:deploy/gateway.conf", "code:web/front.php", "code:README.md"]);
    expect(fragment.elements).toEqual([
      { id: "gateway", kind: "service", role: "check", does: ["refuses"], title: "Only the edge", source: "code:deploy/gateway.conf" },
      { id: "cart-guard", kind: "service", in: "laptop", title: "Cart guard", source: "code:web/front.php" },
    ]);
    expect(fragment.relations).toEqual([
      { from: "gateway", to: "web", kind: "calls", source: "code:deploy/gateway.conf" },
      { from: "gateway", to: "api", kind: "calls", source: "code:deploy/gateway.conf", label: "/api/" },
      { from: "cart-guard", to: "db", kind: "reads", source: "code:web/front.php" },
    ]);
    expect(notes).toEqual(["code:README.md: no mark in it"]);
  });

  it("refuses two marks of one element, a mark without an id, and a source of its own", () => {
    const refused = (text: string): string => {
      try {
        marksFragment([{ source: "a.conf", text }]);
      } catch (e) {
        return (e as Error).message;
      }
      return "no error";
    };
    expect(refused("# shchn: { id: web }\n# shchn: { id: web }")).toMatch(/^a\.conf:2: web is marked already, at a\.conf:1/);
    expect(refused("# shchn: { title: Web }")).toMatch(/^a\.conf:1: a mark needs an id/);
    expect(refused("# shchn: { id: web, source: elsewhere }")).toMatch(/a mark has no source/);
    expect(refused("# shchn: { id: web, calls: [{ id: api }] }")).toMatch(/unknown key "id". Known keys: to, label/);
  });

  it("writes a fragment the model reads, beside a hand fragment that adds a reader's words", () => {
    const text = fragmentYaml(marksFragment(files).fragment);
    const hand = [
      "writer: hand",
      "read: []",
      "elements:",
      "  - { id: laptop, kind: host, type: rehearsal, title: A laptop }",
      "  - { id: web, kind: service, in: laptop, title: Web shop }",
      "  - { id: api, kind: service, in: laptop, title: API }",
      "  - { id: db, kind: store, type: database, in: laptop, title: Database }",
      "  - { id: gateway, in: laptop, stops: a request that did not come through the edge }",
      "relations: []",
    ].join("\n");
    const model = loadModel([
      { file: "model/marks.yaml", text },
      { file: "model/hand.yaml", text: hand },
    ]);
    expect(model.elements.get("gateway")?.facts.title?.writer).toBe("marks");
    expect(model.elements.get("gateway")?.facts.stops?.writer).toBe("hand");
    expect(model.relations.find((r) => r.from === "gateway" && r.to === "api")?.label).toBe("/api/");
  });
});

describe("marks read from another repository", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
  const temp = (): string => {
    const d = mkdtempSync(join(tmpdir(), "shchn-marks-"));
    dirs.push(d);
    return d;
  };
  const SHOP = new URL("../examples/system/shop/.shchn/", import.meta.url).pathname;

  /** The Shop's pictures in one repository, its gateway's configuration in another, named only in local.yaml. */
  function repos(): { project: string; code: string } {
    const code = temp();
    mkdirSync(join(code, "deploy"));
    writeFileSync(join(code, "deploy/gateway.conf"), "# shchn:\n#   id: gateway\n#   role: check\n#   calls: [web]\nserver {}\n");
    git(code, "init", "-q");
    git(code, "add", ".");
    git(code, "commit", "-qm", "gateway");
    const project = temp();
    cpSync(SHOP, join(project, ".shchn"), { recursive: true });
    writeFileSync(join(project, ".shchn/config.yaml"), "extract:\n  marks: { from: code, files: [deploy/gateway.conf] }\n");
    writeFileSync(join(project, ".shchn/local.yaml"), `sources: {code: ${code}}\n`);
    writeFileSync(join(project, ".shchn/.gitignore"), "local.yaml\n");
    git(project, "init", "-q");
    git(project, "add", ".");
    git(project, "commit", "-qm", "shop");
    return { project, code };
  }

  it("reads the working tree of the repository local.yaml names, and says what is not committed there", () => {
    const { project, code } = repos();
    const config = readConfig(project);
    expect(extractNow(project, config, "marks").fragment.elements).toEqual([{ id: "gateway", role: "check", source: "code:deploy/gateway.conf" }]);
    writeFileSync(join(code, "deploy/gateway.conf"), "# shchn: { id: gateway, role: router }\n");
    const today = extractNow(project, config, "marks");
    expect(today.fragment.elements[0]).toMatchObject({ role: "router" });
    expect(today.notes).toEqual(["read with changes not yet committed in code: deploy/gateway.conf; a pin needs them committed"]);
  });

  it("reads them at a ref when config.yaml names one, whatever the working tree holds, and pins at the ref's commit", () => {
    const { project, code } = repos();
    writeFileSync(join(project, ".shchn/config.yaml"), "extract:\n  marks: { from: code, ref: main, files: [deploy/gateway.conf] }\n");
    git(project, "commit", "-qam", "at main");
    const main = git(code, "rev-parse", "HEAD");
    git(code, "branch", "-q", "-M", "main");
    git(code, "checkout", "-q", "-b", "elsewhere");
    writeFileSync(join(code, "deploy/gateway.conf"), "# shchn: { id: gateway, role: router }\n");
    git(code, "commit", "-qam", "a router on another branch");
    writeFileSync(join(code, "deploy/gateway.conf"), "# shchn: { id: gateway, role: dirty }\n");
    const read = extractNow(project, readConfig(project), "marks");
    expect(read.fragment.elements[0]).toMatchObject({ role: "check" });
    expect(read.notes).toEqual([`read at main, ${main.slice(0, 9)}`]);
    expect(pinView(loadProject(project), "installation-1", new Date("2026-12-22"))).toContain(`code ${main.slice(0, 9)}`);
  });

  it("names a source local.yaml does not have", () => {
    const { project } = repos();
    writeFileSync(join(project, ".shchn/local.yaml"), "sources: {}\n");
    expect(() => extractNow(project, readConfig(project), "marks")).toThrow(/extract\.marks\.from: "code" is not a source of \.shchn\/local\.yaml/);
  });

  it("once pinned, reads the marks as the pinned commit of their repository has them", () => {
    const { project, code } = repos();
    const first = git(code, "rev-parse", "HEAD");
    writeFileSync(join(code, "deploy/gateway.conf"), "# shchn: { id: gateway, role: router }\n");
    git(code, "commit", "-qam", "a router now");
    const marks = (commit: string): string => textsAt(loadProject(project), { self: git(project, "rev-parse", "HEAD"), code: commit }).fragments.find((f) => f.file === "model/marks.yaml")?.text ?? "";
    expect(marks(first)).toContain("role: check");
    expect(marks(git(code, "rev-parse", "HEAD"))).toContain("role: router");
    expect(() => textsAt(loadProject(project), { self: git(project, "rev-parse", "HEAD") })).toThrow(/the pin names no commit of code, which the marks extractor reads/);
  });

  it("will not pin while the marked file has changes not committed", () => {
    const { project, code } = repos();
    writeFileSync(join(code, "deploy/gateway.conf"), "# shchn: { id: gateway, role: router }\n");
    expect(() => pinView(loadProject(project), "installation-1")).toThrow(/code has changes not committed in deploy\/gateway\.conf/);
  });
});
