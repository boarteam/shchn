// The shape of an edge: the points the layout engine gave it, as SVG path pieces.

export interface Point {
  x: number;
  y: number;
}

/** One straight run or one rounded corner of an edge. */
export interface Piece {
  /** The SVG path of this piece alone. */
  d: string;
  /** How far along the edge the piece starts, so a dash pattern can carry on across pieces. */
  offset: number;
}

/**
 * A line through the points with its corners rounded off, one piece per straight run
 * and per corner. An edge drawn as one path is as wide and tall as its whole route, so
 * a long one lay across nearly all of the picture, and the browser worked through all
 * of it for every part of the screen it drew. Pieces are each as big as they look, and
 * the browser skips those that are off screen.
 */
export function roundedPieces(points: Point[], radius = 6): Piece[] {
  const [first, ...rest] = points;
  if (!first || rest.length === 0) return [];
  const pieces: Piece[] = [];
  let at = first;
  let offset = 0;
  const straight = (to: Point): void => {
    const length = Math.hypot(to.x - at.x, to.y - at.y);
    if (length > 0) pieces.push({ d: `M${at.x},${at.y} L${to.x},${to.y}`, offset });
    offset += length;
    at = to;
  };
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1] as Point, corner = points[i] as Point, after = points[i + 1] as Point;
    const inLength = Math.hypot(corner.x - before.x, corner.y - before.y), outLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    if (r < 0.5) {
      straight(corner);
      continue;
    }
    const a = { x: corner.x + ((before.x - corner.x) * r) / inLength, y: corner.y + ((before.y - corner.y) * r) / inLength };
    const b = { x: corner.x + ((after.x - corner.x) * r) / outLength, y: corner.y + ((after.y - corner.y) * r) / outLength };
    straight(a);
    pieces.push({ d: `M${a.x},${a.y} Q${corner.x},${corner.y} ${b.x},${b.y}`, offset });
    // A quadratic corner's length lies between its chord and its two control legs.
    offset += (Math.hypot(b.x - a.x, b.y - a.y) + 2 * r) / 2;
    at = b;
  }
  straight(points[points.length - 1] as Point);
  return pieces;
}
