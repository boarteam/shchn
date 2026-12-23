"""Replace Figma's zigzag export of a dashed INSIDE stroke with a clean dashed rounded rect.

Figma exports a dashed stroke aligned INSIDE (a dashed zone's border) as a zigzag path stepping
across the line's width, with the dash pattern laid over it; it renders as uneven dashes, worst at
the corners and on a 1x screen. Each such path becomes the rounded rectangle on the stroke's
centreline, its dashes scaled so the perimeter holds a whole number of periods (no odd dash at the
seam). Paths are matched to zones by bounding box; it stops if a zone is not found.

Usage: fix-svg-dashes.py in.svg out.svg 'x,y,w,h,r,sw,d1,d2' ...
  one argument per dashed zone, in the picture's own coordinates, as Figma reports it:
  x, y, width, height, corner radius, stroke weight, dash, gap.
Read them with use_figma: every node in the picture with a dashPattern and a visible stroke."""
import math, re, sys
src, dst, *zones = sys.argv[1:]
s = open(src).read()
import xml.etree.ElementTree as ET
_root = ET.fromstring(s); _parent = {c: p for p in _root.iter() for c in p}
for _el in _root.iter():
    if _el.get('stroke-dasharray'):
        _p = _parent.get(_el)
        while _p is not None:
            assert not _p.get('transform'), 'a dashed path sits under a transform: bbox matching would be wrong'
            _p = _parent.get(_p)
zones = [tuple(float(v) for v in z.split(',')) for z in zones]
num = re.compile(r'-?\d*\.?\d+(?:e-?\d+)?')
def bbox(d):
    xs, ys = [], []
    for cmd, args in re.findall(r'([MLHVCZ])([^MLHVCZ]*)', d):
        vals = [float(v) for v in num.findall(args)]
        if cmd == 'H': xs += vals
        elif cmd == 'V': ys += vals
        elif cmd in 'MLC':
            xs += vals[0::2]; ys += vals[1::2]
    return min(xs), min(ys), max(xs), max(ys)
used = set(); out = s
for m in re.finditer(r'<path d="([^"]+)" stroke="([^"]+)"(?: stroke-width="([^"]+)")? stroke-dasharray="([^"]+)"/>', s):
    x0, y0, x1, y1 = bbox(m.group(1))
    hit = [z for z in zones if abs(z[0]-x0) < 2 and abs(z[1]-y0) < 2 and abs(z[0]+z[2]-x1) < 2 and abs(z[1]+z[3]-y1) < 2]
    assert len(hit) == 1, ('no single zone for path', (x0, y0, x1, y1))
    x, y, w, h, r, sw, d1, d2 = hit[0]; used.add(hit[0])
    cx, cy, cw, ch, cr = x + sw/2, y + sw/2, w - sw, h - sw, r - sw/2
    per = 2*(cw + ch) - 8*cr + 2*math.pi*cr
    n = round(per / (d1 + d2)); k = per / (n * (d1 + d2))
    rect = (f'<rect x="{cx:g}" y="{cy:g}" width="{cw:g}" height="{ch:g}" rx="{cr:g}" fill="none" '
            f'stroke="{m.group(2)}" stroke-width="{sw:g}" stroke-dasharray="{d1*k:.4f} {d2*k:.4f}"/>')
    out = out.replace(m.group(0), rect)
    print(f'  zone {x:g},{y:g} {w:g}x{h:g}: perimeter {per:.1f}, {n} periods, dashes {d1*k:.3f} {d2*k:.3f}')
assert len(used) == len(zones), 'a zone was not found in the SVG'
open(dst, 'w').write(out)
