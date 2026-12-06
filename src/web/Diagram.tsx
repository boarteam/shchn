import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { parseModelYaml } from "../core/model/yaml";
import { type Direction, bestLayout, fitScale, refLabel } from "./diagramLayout";

// The model as a diagram, updated live like the YAML: cards move to their new
// places, and what's new is highlighted for a few seconds. Fits the panel by
// default; 100% shows it full size, scrolling.

const HIGHLIGHT_MS = 4000;

function parse(yaml: string) {
  try {
    return parseModelYaml(yaml);
  } catch {
    return { entities: [] };
  }
}

export function Diagram({ yaml }: { yaml: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [fit, setFit] = useState(true);
  const direction = useRef<Direction | undefined>(undefined);
  // Rounded, so the layout isn't redone for every pixel of a resize.
  const boxWidth = Math.round(box.width / 40) * 40;
  const boxHeight = Math.round(box.height / 40) * 40;
  const diagram = useMemo(() => {
    const best = bestLayout(parse(yaml), boxWidth - 8, boxHeight - 8, direction.current);
    direction.current = best.direction;
    return best.diagram;
  }, [yaml, boxWidth, boxHeight]);

  // When each entity, property and relation first appeared; what's already there at first isn't new.
  const firstSeen = useRef<Map<string, number> | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const seen = useMemo(() => {
    const at = Date.now();
    const known = firstSeen.current;
    const map = known ?? new Map<string, number>();
    for (const node of diagram.nodes) {
      if (!map.has(node.name)) map.set(node.name, known ? at : 0);
      for (const row of node.rows) {
        const key = `${node.name}.${row.name}`;
        if (!map.has(key)) map.set(key, known ? at : 0);
      }
    }
    firstSeen.current = map;
    return map;
  }, [diagram]);
  const fresh = (key: string) => now - (seen.get(key) ?? 0) < HIGHLIGHT_MS;

  useEffect(() => {
    setNow(Date.now());
    const timer = setTimeout(() => setNow(Date.now()), HIGHLIGHT_MS + 50);
    return () => clearTimeout(timer);
  }, [diagram]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale = fit ? fitScale(diagram, box.width - 8, box.height - 8) : 1;

  return (
    <div className="diagram-wrap">
      <div className="diagram" ref={container}>
        {diagram.nodes.length === 0 ? <p className="hint diagram-empty">Entities appear here as they're mentioned.</p> : null}
        <div className="diagram-space" style={{ width: diagram.width * scale, height: diagram.height * scale }}>
          <div
            className="diagram-canvas"
            style={{ width: diagram.width, height: diagram.height, transform: `scale(${scale})` }}
          >
            <svg className="diagram-edges" width={diagram.width} height={diagram.height} aria-hidden="true">
              <defs>
                <marker id="dg-one" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" className="dg-arrow" />
                </marker>
                <marker id="dg-many" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
                  <path d="M 1 6 L 11 1 M 1 6 L 11 6 M 1 6 L 11 11" className="dg-crow" />
                </marker>
              </defs>
              {diagram.edges.map((edge) => (
                <path
                  key={edge.key}
                  d={edge.path}
                  style={{ d: `path("${edge.path}")` } as CSSProperties}
                  className={`dg-edge${fresh(edge.key) ? " fresh" : ""}`}
                  markerEnd={`url(#${edge.many ? "dg-many" : "dg-one"})`}
                />
              ))}
            </svg>
            {diagram.nodes.map((node) => (
              <div
                key={node.name}
                className={`dg-card${fresh(node.name) ? " fresh" : ""}`}
                style={{ width: node.width, height: node.height, transform: `translate(${node.x}px, ${node.y}px)` }}
              >
                <div className="dg-name" title={node.name}>
                  {node.name}
                </div>
                <ul>
                  {node.rows.map((row) => (
                    <li key={row.name} className={fresh(`${node.name}.${row.name}`) ? "fresh" : undefined}>
                      <span className="dg-prop">{row.name}</span>
                      {row.ref ? <span className="dg-ref">{refLabel(row.ref, row.many)}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
      {diagram.nodes.length > 0 ? (
        <div className="diagram-tools">
          <button type="button" className="ghost" aria-pressed={fit} onClick={() => setFit(!fit)}>
            {fit ? "100%" : "Fit"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
