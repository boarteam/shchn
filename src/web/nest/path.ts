// The shape of an edge: the points the layout engine gave it, as an SVG path.

export interface Point {
  x: number;
  y: number;
}

/** A line through the points with its corners rounded off. */
export function roundedPath(points: Point[], radius = 6): string {
  const [first, ...rest] = points;
  if (!first || rest.length === 0) return "";
  let d = `M${first.x},${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1] as Point, corner = points[i] as Point, after = points[i + 1] as Point;
    const inLength = Math.hypot(corner.x - before.x, corner.y - before.y), outLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    if (r < 0.5) {
      d += ` L${corner.x},${corner.y}`;
      continue;
    }
    const a = { x: corner.x + ((before.x - corner.x) * r) / inLength, y: corner.y + ((before.y - corner.y) * r) / inLength };
    const b = { x: corner.x + ((after.x - corner.x) * r) / outLength, y: corner.y + ((after.y - corner.y) * r) / outLength };
    d += ` L${a.x},${a.y} Q${corner.x},${corner.y} ${b.x},${b.y}`;
  }
  const last = points[points.length - 1] as Point;
  return `${d} L${last.x},${last.y}`;
}
