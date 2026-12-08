import { Background, Controls, type Edge, MiniMap, type Node, Panel, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { type ChangeEvent, type DragEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import catsModel from "../../../examples/nestjs/cats.model.yaml?raw";
import shopModel from "../../../examples/nestjs/shop.model.yaml?raw";
import { type NestGraph, appGraph } from "../../core/nest/graph";
import { type NestApp, parseNestApp } from "../../core/nest/model";
import { RequestPanel } from "./RequestPanel";
import { Actions, Arrowheads, type MemberData, type ModuleData, type RoutedData, type ViewActions, edgeTypes, nodeTypes } from "./flow";
import { type Layout, type Placed, layout } from "./layout";
import { roundedPieces } from "./path";
import { sizer } from "./sizes";

// A NestJS application to explore. It opens as a map of folded modules; a module
// unfolds in place to show its controllers and providers, a controller unfolds to
// its routes, and a route opens its request view. Nothing is drawn that is not open.

interface Source {
  name: string;
  text: string;
}

const EXAMPLES: Source[] = [
  { name: "Shop (example)", text: shopModel },
  { name: "Cats (example)", text: catsModel },
];

/** How long the picture takes to move to a new layout. */
const MOVE_MS = 280;
const MOVE = { duration: MOVE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" } as const;

/**
 * Below FAR_ZOOM a card's 13-pixel names are under 3.5 pixels, so cards are drawn without
 * their contents (`.is-far`). They come back above NEAR_ZOOM, so a view resting near the
 * line doesn't flicker between the two.
 */
const FAR_ZOOM = 0.25;
const NEAR_ZOOM = 0.28;
/**
 * The picture is a layer of its own only while, at the current zoom, it is at most this
 * many screens big. Past that the browser draws a layer below the screen's resolution:
 * measured in Chrome, text was as sharp as without a layer at 3 screens and visibly soft
 * at 7.
 */
const LAYER_SCREENS = 3;

interface Picture {
  layout: Layout;
  open: ReadonlySet<string>;
  /** Where things were before, when the picture is moving from an earlier layout. Modules in the picture's coordinates, members in their module's. */
  from: { modules: Map<string, Placed>; members: Map<string, Placed & { module: string }> } | null;
}

interface Stats {
  layoutMs: number;
  insideMs: number;
  mapMs: number;
  /** React and React Flow drawing the new layout, once. */
  drawMs: number;
  /** From the click to the picture at rest; null for the first picture. */
  settledMs: number | null;
  /** Frames a second while the picture moved; null when the page was hidden and it didn't. */
  fps: number | null;
  nodes: number;
  edges: number;
}

function Explorer({ app, graph, onProblem }: { app: NestApp; graph: NestGraph; onProblem: (message: string) => void }) {
  // The instance is read through a ref, so that asking for it never restarts a layout.
  const instance = useReactFlow();
  const flowRef = useRef(instance);
  flowRef.current = instance;
  const sizes = useMemo(() => sizer(), []);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [allImports, setAllImports] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [route, setRoute] = useState<{ controllerId: string; index: number } | null>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  /** While the cards move, the edges wait: their routes belong to the layout at rest. */
  const [moving, setMoving] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  /** Frames a second the last time the view was panned, zoomed or flown somewhere. */
  const [viewFps, setViewFps] = useState<number | null>(null);
  const viewMove = useRef<{ started: number; frames: number; frame: number } | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  // While the picture is small enough on screen (LAYER_SCREENS), it is a layer of its own
  // (`.is-layered`), so a pan or zoom moves what is already drawn instead of drawing every
  // card and edge again each frame. A layer keeps the scale it was drawn at, so when the
  // view comes to rest it is dropped for two frames and drawn afresh at the new scale; the
  // next move starts from a layer that is already drawn. A layer that grows too big during
  // a move is dropped there and then. Classes are set on the element directly, so a move
  // costs no React render.
  /** The picture's width and height in its own coordinates. */
  const extent = useRef({ width: 0, height: 0 });
  const redraw = useRef(0);
  const layerFits = useCallback((zoom: number): boolean => {
    const root = canvas.current;
    if (!root) return false;
    const { width, height } = extent.current;
    return width * height * zoom * zoom <= LAYER_SCREENS * root.clientWidth * root.clientHeight;
  }, []);
  /** Draws the picture afresh at the current scale, as a layer again if it fits. */
  const settle = useCallback((): void => {
    const root = canvas.current;
    if (!root) return;
    cancelAnimationFrame(redraw.current);
    root.classList.remove("is-layered");
    redraw.current = requestAnimationFrame(() => {
      redraw.current = requestAnimationFrame(() => {
        redraw.current = 0;
        root.classList.toggle("is-layered", layerFits(flowRef.current.getViewport().zoom));
      });
    });
  }, [layerFits]);
  const viewMoved = useCallback(
    (_: unknown, view: { zoom: number }): void => {
      const root = canvas.current;
      if (!root) return;
      root.classList.toggle("is-far", view.zoom < (root.classList.contains("is-far") ? NEAR_ZOOM : FAR_ZOOM));
      if (root.classList.contains("is-layered") && !layerFits(view.zoom)) root.classList.remove("is-layered");
    },
    [layerFits],
  );
  const viewMoveStart = useCallback((): void => {
    // A pinch reports a start with each of its steps and one end after the last, so a move
    // already under way goes on as it is.
    if (viewMove.current) return;
    // A redraw still under way: the move starts from the layer straight away, if it fits.
    if (redraw.current) {
      cancelAnimationFrame(redraw.current);
      redraw.current = 0;
      canvas.current?.classList.toggle("is-layered", layerFits(flowRef.current.getViewport().zoom));
    }
    const move = { started: performance.now(), frames: 0, frame: 0 };
    const count = (): void => {
      move.frames++;
      move.frame = requestAnimationFrame(count);
    };
    move.frame = requestAnimationFrame(count);
    viewMove.current = move;
  }, [layerFits]);
  const viewMoveEnd = useCallback((): void => {
    settle();
    const move = viewMove.current;
    if (!move) return;
    viewMove.current = null;
    cancelAnimationFrame(move.frame);
    const ms = performance.now() - move.started;
    // Too short a move has too few frames to say anything.
    if (ms < 200 || document.hidden) return;
    const fps = Math.round((move.frames * 1000) / ms);
    setViewFps(fps);
    console.info("[nest] view moved", JSON.stringify({ ms: Math.round(ms), fps }));
  }, [settle]);

  /** The module that stays where it is on screen while the rest moves. */
  const anchor = useRef<string | null>(null);
  const shown = useRef<Picture | null>(null);
  const moduleOf = useMemo(() => new Map(graph.modules.flatMap((m) => m.members.map((member) => [member.id, m.id] as const))), [graph]);

  // Lay out whenever what is open changes, then move the picture there.
  useEffect(() => {
    let stale = false;
    let timer = 0;
    const asked = performance.now();
    const flow = flowRef.current;
    const placed = layout(graph, open, allImports, sizes);
    placed.catch((error: unknown) => {
      console.error("[nest] layout failed", error);
      if (!stale) onProblem(`The layout failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    void placed.then((next) => {
      if (stale) return;
      const laidOut = performance.now();
      const before = shown.current;
      const keep = anchor.current;
      anchor.current = null;
      let from: Picture["from"] = null;
      if (before) {
        // Keep the module that was clicked where it is on screen: shift the view by as much as the layout moved it.
        const was = keep ? before.layout.modules.get(keep) : undefined;
        const is = keep ? next.modules.get(keep) : undefined;
        const dx = was && is ? is.x - was.x : 0, dy = was && is ? is.y - was.y : 0;
        if (dx !== 0 || dy !== 0) {
          const view = flow.getViewport();
          void flow.setViewport({ x: view.x - dx * view.zoom, y: view.y - dy * view.zoom, zoom: view.zoom });
        }
        from = { modules: new Map([...before.layout.modules].map(([id, box]) => [id, { ...box, x: box.x + dx, y: box.y + dy }])), members: before.layout.members };
      }
      const nextPicture: Picture = { layout: next, open, from };
      shown.current = nextPicture;
      const seen = from !== null && !document.hidden;
      flushSync(() => {
        setPicture(nextPicture);
        setMoving(seen);
      });
      const drawn = performance.now();
      const base = { layoutMs: Math.round(laidOut - asked), insideMs: next.ms.inside, mapMs: next.ms.map, drawMs: Math.round(drawn - laidOut), nodes: next.modules.size + next.members.size, edges: next.edges.length };
      if (!from) {
        setStats({ ...base, settledMs: null, fps: null });
        requestAnimationFrame(() => void flow.fitView({ padding: 0.06 }));
        console.info("[nest] first picture", JSON.stringify(base));
        return;
      }
      let frames = 0;
      const count = (): void => {
        frames++;
        if (!stale && performance.now() - drawn < MOVE_MS) requestAnimationFrame(count);
      };
      if (seen) requestAnimationFrame(count);
      timer = window.setTimeout(
        () => {
          const done = { ...base, settledMs: Math.round(performance.now() - asked), fps: seen ? Math.round((frames * 1000) / MOVE_MS) : null };
          setMoving(false);
          setStats(done);
          console.info("[nest] moved", JSON.stringify(done));
          if (!keep) void flow.fitView({ padding: 0.06, duration: seen ? 300 : 0 });
        },
        seen ? MOVE_MS : 0,
      );
    });
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [graph, open, allImports, sizes, onProblem]);

  // The move itself: each card is already at its new place, and the browser slides it there from the old one.
  useLayoutEffect(() => {
    const from = picture?.from;
    const root = canvas.current;
    if (!picture || !from || !root || document.hidden) return;
    const corner = (modules: Map<string, Placed>, members: Map<string, Placed & { module: string }>, id: string): Placed | undefined => {
      const module = modules.get(id);
      if (module) return module;
      const member = members.get(id);
      const parent = member ? modules.get(member.module) : undefined;
      return member && parent ? { ...member, x: parent.x + member.x, y: parent.y + member.y } : undefined;
    };
    for (const element of root.querySelectorAll<HTMLElement>(".react-flow__node")) {
      const id = element.dataset.id ?? "";
      const now = corner(picture.layout.modules, picture.layout.members, id);
      const was = corner(from.modules, from.members, id);
      if (!now) continue;
      if (!was) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], MOVE);
        continue;
      }
      if (was.x !== now.x || was.y !== now.y) element.animate([{ translate: `${was.x - now.x}px ${was.y - now.y}px` }, { translate: "0px 0px" }], MOVE);
      if (was.width !== now.width || was.height !== now.height) {
        element.animate([{ width: `${was.width}px`, height: `${was.height}px` }, { width: `${now.width}px`, height: `${now.height}px` }], MOVE);
      }
    }
  }, [picture]);

  // A new picture: its size decides whether it may be a layer at this zoom.
  useEffect(() => {
    if (!picture) return;
    let left = Number.POSITIVE_INFINITY, top = Number.POSITIVE_INFINITY, right = Number.NEGATIVE_INFINITY, bottom = Number.NEGATIVE_INFINITY;
    for (const box of picture.layout.modules.values()) {
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    extent.current = right > left ? { width: right - left, height: bottom - top } : { width: 0, height: 0 };
    settle();
  }, [picture, settle]);

  const actions = useMemo<ViewActions>(
    () => ({
      toggle(id) {
        const module = moduleOf.get(id) ?? id;
        anchor.current = module;
        setSelected(module);
        setOpen((current) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      },
      openRoute(controllerId, index) {
        setRoute({ controllerId, index });
      },
      jump(moduleName) {
        const id = `module:${moduleName}`;
        setSelected(id);
        void flowRef.current.fitView({ nodes: [{ id }], duration: 400, maxZoom: 1, padding: 0.8 });
      },
    }),
    [moduleOf],
  );

  /** The modules that the selected one imports, or that import it. */
  const near = useMemo(() => {
    const ids = new Set<string>();
    if (!selected) return ids;
    ids.add(selected);
    for (const e of graph.imports) {
      if (e.from === selected) ids.add(e.to);
      if (e.to === selected) ids.add(e.from);
    }
    return ids;
  }, [graph, selected]);

  const nodes = useMemo((): Node[] => {
    if (!picture) return [];
    const result: Node[] = [];
    for (const m of graph.modules) {
      const box = picture.layout.modules.get(m.id);
      if (!box) continue;
      const isOpen = picture.open.has(m.id) && m.members.length > 0;
      result.push({
        id: m.id,
        type: "module",
        position: { x: box.x, y: box.y },
        width: box.width,
        height: box.height,
        data: { module: m, open: isOpen } satisfies ModuleData,
        className: selected ? (m.id === selected ? "is-selected" : near.has(m.id) ? "is-near" : "is-dim") : undefined,
        draggable: false,
        selectable: false,
      });
      if (!isOpen) continue;
      for (const member of m.members) {
        const at = picture.layout.members.get(member.id);
        if (!at) continue;
        result.push({
          id: member.id,
          type: member.kind,
          parentId: m.id,
          position: { x: at.x, y: at.y },
          width: at.width,
          height: at.height,
          data: { member, open: picture.open.has(member.id), activeRoute: route && route.controllerId === member.id ? route.index : null } satisfies MemberData,
          draggable: false,
          selectable: false,
        });
      }
    }
    return result;
  }, [picture, graph, selected, near, route]);

  const edges = useMemo((): Edge[] => {
    if (!picture || moving) return [];
    const result: Edge[] = picture.layout.edges.map((e) => {
      const isImport = e.kind === "Import";
      const touches = selected !== null && (e.from === selected || e.to === selected || (!isImport && moduleOf.get(e.from) === selected));
      return {
        id: e.id,
        source: e.from,
        target: e.to,
        type: "routed",
        data: { pieces: roundedPieces(e.points), arrow: isImport ? "nest-arrow-import" : "nest-arrow-injection" } satisfies RoutedData,
        className: `nest-edge-${isImport ? "import" : "injection"}${selected ? (touches ? " is-active" : " is-dim") : ""}`,
        zIndex: isImport ? 0 : 1,
        selectable: false,
        focusable: false,
      };
    });
    // A selected module also shows the imports the map leaves out because a longer path implies them.
    if (selected && !allImports) {
      for (const e of graph.imports) {
        if (!e.implied || (e.from !== selected && e.to !== selected)) continue;
        result.push({ id: `implied:${e.from}>${e.to}`, source: e.from, target: e.to, markerEnd: "nest-arrow-import", className: "nest-edge-import is-implied", selectable: false, focusable: false });
      }
    }
    return result;
  }, [picture, moving, selected, allImports, graph, moduleOf]);

  const kept = graph.imports.filter((e) => !e.implied).length;
  const names = useMemo(() => graph.modules.map((m) => m.name).sort((a, b) => a.localeCompare(b)), [graph]);
  const find = (event: ChangeEvent<HTMLInputElement>): void => {
    if (names.includes(event.target.value)) {
      actions.jump(event.target.value);
      event.target.value = "";
    }
  };

  return (
    <Actions.Provider value={actions}>
      <ReactFlow
        ref={canvas}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={0.05}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        // Moving around as in Figma: two fingers on a trackpad move the view, as far as the
        // fingers go; a pinch zooms, and so does the wheel with ⌘ held (Ctrl off a Mac).
        // A mouse wheel alone moves the view up and down, with Shift across. Dragging the
        // background moves it too.
        panOnScroll
        panOnScrollSpeed={1}
        // At rest every card is in the page, on or off screen: leaving the hidden ones out
        // added and removed cards on every frame of a pan, and each change made the
        // browser draw the whole picture again. While the cards slide to a new layout only
        // those on screen are drawn, so the slide doesn't wait for hundreds that nobody sees.
        onlyRenderVisibleElements={moving}
        onMoveStart={viewMoveStart}
        onMove={viewMoved}
        onMoveEnd={viewMoveEnd}
        onPaneClick={() => setSelected(null)}
        onNodeClick={(_, node) => setSelected(node.type === "module" ? node.id : (node.parentId ?? null))}
        proOptions={{ hideAttribution: false }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeClassName={(node) => `nest-minimap-${node.type}`} />
        <Panel position="top-left" className="nest-toolbar">
          <strong>{graph.name}</strong>
          <span className="nest-small">
            {graph.modules.length} modules · {allImports ? graph.imports.length : kept} of {graph.imports.length} imports shown
          </span>
          <input className="nest-find" list="nest-modules" placeholder="Find a module" onChange={find} aria-label="Find a module" />
          <datalist id="nest-modules">
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <label className="nest-check" title="Also show the imports that a longer path already implies">
            <input type="checkbox" checked={allImports} onChange={(e) => setAllImports(e.target.checked)} />
            All imports
          </label>
          <button
            type="button"
            className="nest-button"
            disabled={open.size === 0}
            onClick={() => {
              setOpen(new Set());
              setRoute(null);
            }}
          >
            Fold all
          </button>
          <button
            type="button"
            className="nest-button"
            onClick={() => {
              anchor.current = null;
              setOpen(new Set(graph.modules.flatMap((m) => [m.id, ...m.members.filter((member) => member.kind === "controller").map((member) => member.id)])));
            }}
          >
            Unfold all
          </button>
        </Panel>
        {stats && (
          <Panel position="bottom-center" className="nest-stats nest-small">
            {stats.nodes} cards · {stats.edges} edges · placed in {stats.layoutMs} ms
            {` · drawn in ${stats.drawMs} ms`}
            {stats.settledMs !== null && ` · at rest ${stats.settledMs} ms after the click`}
            {stats.fps !== null && ` · ${stats.fps} frames a second`}
            {viewFps !== null && ` · ${viewFps} while the view moved`}
          </Panel>
        )}
      </ReactFlow>
      {route && <RequestPanel app={app} controllerId={route.controllerId} index={route.index} onClose={() => setRoute(null)} />}
    </Actions.Provider>
  );
}

/** The models the development server offers from a folder outside the repository, if it was given one. */
async function servedModels(): Promise<string[]> {
  try {
    const response = await fetch("/nest-models/index.json");
    if (!response.ok) return [];
    const list: unknown = await response.json();
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function NestView() {
  const [served, setServed] = useState<string[]>([]);
  const [source, setSource] = useState<Source | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const openServed = useCallback(async (file: string): Promise<void> => {
    const response = await fetch(`/nest-models/${encodeURIComponent(file)}`);
    if (!response.ok) throw new Error(`Couldn't read ${file}`);
    setSource({ name: file.replace(/\.model\.ya?ml$/, ""), text: await response.text() });
  }, []);

  useEffect(() => {
    void servedModels().then((files) => {
      setServed(files);
      const wanted = new URLSearchParams(location.search).get("model");
      const file = files.find((f) => f === wanted || f.replace(/\.model\.ya?ml$/, "") === wanted) ?? files[0];
      if (file) openServed(file).catch((error: unknown) => setFailure(String(error)));
      else setSource(EXAMPLES[0] ?? null);
    });
  }, [openServed]);

  const parsed = useMemo((): { app: NestApp; graph: NestGraph } | { error: string } | null => {
    if (!source) return null;
    try {
      const app = parseNestApp(source.text);
      return { app, graph: appGraph(app) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [source]);

  const openFile = (file: File | undefined): void => {
    if (!file) return;
    setFailure(null);
    void file.text().then((text) => setSource({ name: file.name.replace(/\.model\.ya?ml$|\.ya?ml$|\.json$/, ""), text }));
  };
  const choose = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value;
    setFailure(null);
    const example = EXAMPLES.find((e) => e.name === value);
    if (example) setSource(example);
    else openServed(value).catch((error: unknown) => setFailure(String(error)));
  };
  const drop = (event: DragEvent): void => {
    event.preventDefault();
    openFile(event.dataTransfer.files[0]);
  };

  const problem = failure ?? (parsed && "error" in parsed ? parsed.error : null);
  return (
    <div className="nest-page" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <Arrowheads />
      <header className="nest-bar">
        <span className="nest-brand">shchn · NestJS</span>
        <select value={served.find((f) => f.replace(/\.model\.ya?ml$/, "") === source?.name) ?? source?.name ?? ""} onChange={choose} aria-label="Application">
          {source && !served.some((f) => f.replace(/\.model\.ya?ml$/, "") === source.name) && !EXAMPLES.some((e) => e.name === source.name) && <option value={source.name}>{source.name}</option>}
          {served.map((file) => (
            <option key={file} value={file}>
              {file.replace(/\.model\.ya?ml$/, "")}
            </option>
          ))}
          {EXAMPLES.map((example) => (
            <option key={example.name} value={example.name}>
              {example.name}
            </option>
          ))}
        </select>
        <label className="nest-button">
          Open a model file
          <input type="file" accept=".yaml,.yml,.json" hidden onChange={(e) => openFile(e.target.files?.[0])} />
        </label>
        <span className="nest-small">or drop one here. Click a module to unfold it, a controller for its routes, a route for its request view.</span>
      </header>
      {problem && <p className="nest-problem">{problem}</p>}
      <main className="nest-canvas">
        {parsed && "graph" in parsed && (
          <ReactFlowProvider key={source?.name}>
            <Explorer app={parsed.app} graph={parsed.graph} onProblem={setFailure} />
          </ReactFlowProvider>
        )}
      </main>
    </div>
  );
}
