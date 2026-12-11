import { readFileSync, writeFileSync } from "node:fs";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import { relative } from "node:path";
import { Scalar, parseDocument } from "yaml";
import { type Measures, layoutScene } from "../../src/core/system/layout";
import { systemScene } from "../../src/core/system/scene";
import { dataFor } from "./systemPin";
import { writeMeasures } from "./systemSvg";
import { loadProject, viewOf } from "./systemProject";

// The local server the Figma plugin (tools/figma/plugin) talks to. It holds
// everything but the drawing: it reads the project's files afresh on every request
// (a pinned view's sources at its commits: systemPin.ts),
// maps a view to its scene, lays the scene out with ELK once the plugin has
// measured it, and writes back where the picture was drawn. The plugin only
// builds in Figma what it is handed, so drawing a picture takes one click and no
// LLM.
//
//   GET  /views                     the views: id, title, goal, where each is drawn
//   GET  /views/<id>/measure        the measure pass's input
//   POST /views/<id>/draw           { measures, place: "replace" | "beside" | "new" } → the draw pass's input
//   POST /views/<id>/drawn          { frame } → written into the view's drawn.frame
//   POST /library                   the library index, from the plugin run in the design file
//
// It listens on this machine only, and answers any page (the plugin's window has
// no origin of its own).

const LIBRARY = new URL("../figma/library.json", import.meta.url);

function library(): Record<string, unknown> {
  return JSON.parse(readFileSync(LIBRARY, "utf8")) as Record<string, unknown>;
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of req) text += chunk;
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function send(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(data));
}

/** Writes `drawn.frame` into a view's file, keeping its comments and the rest of its text. */
export function writeDrawnFrame(file: string, frame: string): void {
  const doc = parseDocument(readFileSync(file, "utf8"));
  const value = new Scalar(frame);
  value.type = Scalar.QUOTE_DOUBLE;
  doc.setIn(["drawn", "frame"], value);
  writeFileSync(file, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
}

export async function handle(root: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === "OPTIONS") return send(res, 204, null);
  const url = new URL(req.url ?? "/", "http://localhost");
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  try {
    if (req.method === "GET" && parts.length === 1 && parts[0] === "views") {
      const project = loadProject(root);
      return send(res, 200, {
        project: root,
        views: [...project.views.values()].map((v) => ({ id: v.id, title: v.frame.title, goal: v.goal, drawn: v.drawn ?? null })),
      });
    }
    if (parts[0] === "views" && parts[1] && parts.length === 3) {
      const project = loadProject(root);
      const view = viewOf(project, parts[1]);
      const data = dataFor(project, view);
      const scene = systemScene(data.model, view, data.plans);
      scene.notes.push(...data.notes);
      if (req.method === "GET" && parts[2] === "measure") return send(res, 200, { mode: "measure", scene, library: library(), notes: scene.notes });
      if (req.method === "POST" && parts[2] === "draw") {
        const { measures, place, beside } = (await body(req)) as { measures: Measures; place?: string; beside?: string };
        writeMeasures(project, view.id, measures);
        const placement = await layoutScene(scene, measures);
        const where = place === "replace" && view.drawn?.frame ? { replace: view.drawn.frame } : place === "beside" && (beside ?? view.drawn?.frame) ? { beside: beside ?? view.drawn?.frame } : {};
        return send(res, 200, { mode: "draw", scene, library: library(), placement, ...(view.drawn?.page ? { page: view.drawn.page } : {}), ...where });
      }
      if (req.method === "POST" && parts[2] === "drawn") {
        const { frame } = (await body(req)) as { frame?: string };
        if (!frame) return send(res, 400, { error: "no frame" });
        writeDrawnFrame(project.viewFiles.get(view.id) as string, frame);
        return send(res, 200, { written: relative(project.root, project.viewFiles.get(view.id) as string), frame });
      }
    }
    if (req.method === "POST" && parts.length === 1 && parts[0] === "library") {
      const index = (await body(req)) as { file?: string; components?: Record<string, unknown>; missing?: string[] };
      if (!index.components || index.missing?.length) return send(res, 400, { error: `the index is missing ${index.missing?.join(", ") ?? "its components"}` });
      const old = library();
      writeFileSync(LIBRARY, `${JSON.stringify({ about: old.about, file: index.file, read: new Date().toISOString().slice(0, 10), components: index.components }, null, 2)}\n`);
      return send(res, 200, { written: "tools/figma/library.json", components: Object.keys(index.components).length });
    }
    return send(res, 404, { error: `no such route: ${req.method} ${url.pathname}` });
  } catch (error) {
    return send(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
}

export function serve(project: { root: string }, port: number): Promise<void> {
  const server = createServer((req, res) => {
    handle(project.root, req, res).catch((error: unknown) => send(res, 500, { error: String(error) }));
  });
  // "localhost" is ::1 or 127.0.0.1 depending on who asks: listen on both, and on nothing else.
  const v6 = createServer((req, res) => {
    handle(project.root, req, res).catch((error: unknown) => send(res, 500, { error: String(error) }));
  });
  v6.on("error", () => v6.close());
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      process.stderr.write(`Serving ${project.root}/.shchn on http://localhost:${port} for the shchn plugin. Ctrl+C stops it.\n`);
    });
    v6.listen(port, "::1");
    const stop = (): void => {
      v6.close();
      server.close(() => resolve());
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
