// The half of the system picture builder that runs inside Figma. It is not run by
// Node: tools/lib/systemDraw.ts puts `const INPUT = {...};` in front of this file,
// and the result runs in a Figma file through the Figma connector's use_figma, or
// inside the shchn plugin (tools/figma/plugin), which passes INPUT the same way.
//
// It knows nothing about systems. It takes a scene (src/core/system/scene.ts) and
// builds what it names from the design system's published library, importing each
// component by the key in tools/figma/library.json, so it works in any file that
// uses the library. It runs in one of two modes:
//
//   measure  builds each box, each empty container, each edge label and the legend
//            once, off the page's visible area, and returns their sizes, then
//            removes them. The layout (src/core/system/layout.ts) is made from these.
//   draw     builds the picture at the places the layout gave: a Report frame whose
//            Content slot holds a Body: the Picture (containers resized to their
//            places, boxes on top, edges as lines along the layout's routes, labels),
//            then the legend in a band of its own, across the picture's width and set
//            apart by a rule at its top. A report with a plan shows the frame's Plan
//            strip: a group of bars per phase number, each bar as wide as the layout
//            says, and a key of the statuses drawn.
//
// INPUT: { mode, scene, library, placement?, page?, name?, replace?, beside? }
//   replace: the id of an earlier picture this one takes the place of (it is removed)
//   beside:  the id of a picture to put this one to the right of, at its top; it wins over
//            replace's place, so a redraw beside a reference picture stays beside it

const { mode, scene, library } = INPUT;
const BESIDE = 160;
// A hidden slot (a box's Badges, with Show badges off) is not among an instance's children unless this is off, and the
// connector runs with it on: every slot is looked for, hidden or not.
figma.skipInvisibleInstanceChildren = false;

// ---------- the library, by name ----------
const imported = new Map();
async function main(name) {
  if (imported.has(name)) return imported.get(name);
  const entry = library.components[name];
  if (!entry) throw new Error(`The library index has no "${name}": run \`npm run system -- library\``);
  const node = entry.set ? await figma.importComponentSetByKeyAsync(entry.key) : await figma.importComponentByKeyAsync(entry.key);
  imported.set(name, node);
  return node;
}
function variantOf(owner, wanted) {
  if (owner.type === 'COMPONENT') return owner;
  const full = {};
  for (const [name, def] of Object.entries(owner.componentPropertyDefinitions)) {
    if (def.type === 'VARIANT') full[name] = (wanted && wanted[name]) || def.defaultValue;
  }
  for (const name of Object.keys(wanted || {})) {
    if (!(name in full)) throw new Error(`${owner.name} has no variant property "${name}"`);
  }
  const found = owner.children.find((c) => {
    const own = Object.fromEntries(c.name.split(', ').map((part) => part.split('=')));
    return Object.entries(full).every(([k, v]) => own[k] === v);
  });
  if (!found) throw new Error(`${owner.name} has no variant ${JSON.stringify(wanted)}. It has: ${owner.children.map((c) => c.name).join(' | ')}`);
  return found;
}
function propertyKey(owner, name) {
  const key = Object.keys(owner.componentPropertyDefinitions).find((k) => k === name || k.startsWith(name + '#'));
  if (!key) throw new Error(`${owner.name} has no property "${name}"`);
  return key;
}
const fontsLoaded = new Set();
async function loadFonts(node) {
  const wanted = [];
  for (const t of node.findAllWithCriteria({ types: ['TEXT'] })) {
    const fonts = t.fontName === figma.mixed ? t.getRangeAllFontNames(0, t.characters.length) : [t.fontName];
    for (const f of fonts) {
      const id = f.family + '/' + f.style;
      if (!fontsLoaded.has(id)) { fontsLoaded.add(id); wanted.push(f); }
    }
  }
  await Promise.all(wanted.map((f) => figma.loadFontAsync(f)));
}
// The slots of an instance itself, not those of instances in its slots.
function slotsOf(node) {
  const found = new Map();
  (function walk(n) {
    for (const child of n.children || []) {
      if (child.type === 'SLOT') { if (!found.has(child.name)) found.set(child.name, child); } else if (child.type !== 'INSTANCE') walk(child);
    }
  })(node);
  return found;
}
function slot(node, name) {
  const s = slotsOf(node).get(name);
  if (!s) throw new Error(`${node.name} has no slot "${name}"`);
  return s;
}
function empty(s) { for (const child of [...s.children]) child.remove(); }
// A node put into a slot is reached through its parent afterwards, so always continue with what this returns.
function append(parent, node) {
  parent.appendChild(node);
  const last = parent.children[parent.children.length - 1];
  if (!last) throw new Error(`Could not add ${node.name} to ${parent.name}`);
  return last;
}

async function instance(name, { variant, text, flags, logo } = {}) {
  const owner = await main(name);
  const node = variantOf(owner, variant).createInstance();
  await loadFonts(node);
  const props = {};
  for (const [k, v] of Object.entries({ ...(text || {}), ...(flags || {}) })) props[propertyKey(owner, k)] = v;
  if (logo) props[propertyKey(owner, 'Logo')] = (await main(logo)).id;
  if (Object.keys(props).length > 0) node.setProperties(props);
  return node;
}
// Text properties of an instance nested in another, as the plan strip in the Report frame, by their names.
function setTexts(node, texts) {
  const props = {};
  for (const [name, value] of Object.entries(texts)) {
    const key = Object.keys(node.componentProperties).find((k) => k === name || k.startsWith(name + '#'));
    if (!key) throw new Error(`${node.name} has no property "${name}"`);
    props[key] = value;
  }
  if (Object.keys(props).length > 0) node.setProperties(props);
}
function planOf(report) {
  const plan = report.findOne((n) => n.type === 'INSTANCE' && n.name === 'Plan');
  if (!plan) throw new Error('The Report frame has no Plan: index the library again (`npm run system -- library`)');
  return plan;
}

// A Tag, in its step's variant: Not yet, Proved (the plain chip, and a note's) or Real.
async function tag(label, step) {
  return instance('Tag', { variant: { Step: step || 'Proved' }, text: { Label: label } });
}

// The parts of a request's path: no Badges and no logo; a Check, a Rule and a Transform carry an Action chip.
const PARTS = new Set(['Check', 'Rule', 'Transform', 'Actor', 'Outcome']);

// An Action chip's tone and word: on a Check, a Rule or a Transform it is an exposed instance named Action.
function setChip(node, chip) {
  const action = node.findOne((n) => n.type === 'INSTANCE' && n.name === 'Action');
  if (!action) throw new Error(`${node.name} has no Action chip: index the library again (\`npm run system -- library\`)`);
  const label = Object.keys(action.componentProperties).find((k) => k === 'Label' || k.startsWith('Label#'));
  action.setProperties({ Tone: chip.tone, [label]: chip.label });
}

// A box of the scene, with its tags in Badges; a container with its Content slot emptied.
async function box(spec, parent) {
  let node = await instance(spec.component, { variant: spec.variant, text: spec.text, flags: spec.flags, logo: spec.logo });
  node.name = `${spec.component} ${spec.text.Name || spec.id}`;
  node = append(parent, node);
  if (spec.container || spec.component === 'Host' || spec.component === 'Zone') {
    // A host or a zone that holds nothing on this picture is drawn empty, not with the library's example inside
    empty(slot(node, 'Content'));
  } else if (PARTS.has(spec.component)) {
    if (spec.chip) setChip(node, spec.chip);
  } else if (spec.component !== 'Host' && spec.component !== 'Zone') {
    const badges = slot(node, 'Badges');
    empty(badges);
    // Its environment's badge first, on a picture of two or more environments; then its state and the note on it
    if (spec.env) append(badges, await instance('Environment badge', { variant: { Kind: spec.env } }));
    for (const t of spec.tags) append(badges, await tag(t.label, t.step));
    // A slot given one child keeps its empty size when Figma draws it, though the API reports the right one;
    // turning the slot off and on lays it out again.
    if (spec.flags && spec.flags['Show badges']) {
      const key = propertyKey(await main(spec.component), 'Show badges');
      node.setProperties({ [key]: false });
      node.setProperties({ [key]: true });
    }
  }
  return node;
}

// A text property set through the API loses its list formatting: make the text a bulleted list again.
function bullets(node, owner, property) {
  const key = propertyKey(owner, property);
  const text = node.findOne((n) => n.type === 'TEXT' && n.componentPropertyReferences && n.componentPropertyReferences.characters === key);
  if (!text || text.characters.length === 0) return;
  try {
    text.setRangeListOptions(0, text.characters.length, { type: 'UNORDERED' });
  } catch (e) {
    warnings.push(`The summary stays without bullets: ${e.message}`);
  }
}

// The legend's samples stand in one column, so that every meaning starts on one edge: the Legend row's Sample slot
// is 96 wide, and an instance cannot widen it, so when a sample is wider every row's slot hugs a column frame that wide.
async function legend(parent) {
  let node = await instance('Legend', { text: { Heading: scene.legend.heading } });
  node = append(parent, node);
  const rows = slot(node, 'Rows');
  empty(rows);
  const samples = [];
  for (const row of scene.legend.rows) {
    const r = append(rows, await instance('Legend row', { text: { Meaning: row.meaning } }));
    const sample = slot(r, 'Sample');
    empty(sample);
    if (row.chip) {
      append(sample, await instance('Action chip', { variant: { Tone: row.chip.tone }, text: { Label: row.chip.label } }));
    } else if (row.tag) {
      append(sample, await tag(row.tag.label, row.tag.step));
    } else if (row.env) {
      append(sample, await instance('Environment badge', { variant: { Kind: row.env } }));
    } else {
      const edge = append(sample, await instance('Edge', { variant: { Kind: row.edge } }));
      if (row.planned) {
        const line = edge.findOne((n) => n.type === 'VECTOR');
        try { if (line) line.dashPattern = [4, 4]; } catch (e) { warnings.push(`The legend's planned sample stays solid: ${e.message}`); }
      }
    }
    samples.push(sample);
  }
  const widest = Math.max(0, ...samples.map((s) => Math.ceil(s.children[0] ? s.children[0].width : 0)));
  if (widest > 96) {
    for (const s of samples) {
      const item = s.children[0];
      if (!item) continue;
      s.layoutSizingHorizontal = 'HUG';
      let column = figma.createFrame();
      column.name = 'Sample column';
      column = append(s, column);
      column.layoutMode = 'HORIZONTAL';
      column.counterAxisAlignItems = 'CENTER';
      column.fills = [];
      column.resize(widest, item.height);
      column.layoutSizingHorizontal = 'FIXED';
      column.layoutSizingVertical = 'HUG';
      column.appendChild(item);
    }
  }
  return node;
}

// The plan strip: its text, a group of bars per phase number, each bar the width the layout gave, and the key.
async function strip(report, bars) {
  const spec = scene.plan;
  const plan = planOf(report);
  await loadFonts(plan);
  setTexts(plan, { Title: spec.title, Count: spec.count, Note: spec.note });
  const steps = slot(plan, 'Steps');
  if (Math.round(steps.width) !== bars.width) warnings.push(`The plan strip is ${Math.round(steps.width)} px wide, laid out at ${bars.width}: run the measure pass again`);
  empty(steps);
  let group = null, last = null, n = 0;
  for (const [i, step] of spec.steps.entries()) {
    if (step.group !== last) {
      last = step.group;
      group = figma.createFrame();
      group.name = `Group ${++n}`;
      group = append(steps, group);
      group.layoutMode = 'HORIZONTAL';
      group.itemSpacing = 2;
      group.primaryAxisSizingMode = 'AUTO';
      group.counterAxisSizingMode = 'AUTO';
      group.fills = [];
      group.clipsContent = false;
    }
    const text = { Label: step.label, ...(step.current && spec.marker ? { Marker: spec.marker } : {}) };
    const bar = append(group, await instance('Plan step', { variant: { Status: step.status, Current: step.current ? 'Yes' : 'No' }, text }));
    bar.resize(bars.bars[i], bar.height);
  }
  const key = slot(plan, 'Key');
  empty(key);
  for (const status of spec.key) append(key, await instance('Plan key item', { variant: { Status: status } }));
}

const warnings = [];
const box_ = (n) => n.absoluteBoundingBox;

// ---------- measure ----------
if (mode === 'measure') {
  const tray = figma.createFrame();
  tray.name = 'shchn measure (temporary)';
  tray.x = -100000; tray.y = -100000;
  tray.fills = [];
  tray.layoutMode = 'VERTICAL';
  tray.itemSpacing = 8;
  tray.primaryAxisSizingMode = 'AUTO';
  tray.counterAxisSizingMode = 'AUTO';
  const measures = { boxes: {}, containers: {}, labels: {} };
  try {
    for (const spec of scene.boxes) {
      const node = await box(spec, tray);
      const b = box_(node);
      if (!spec.container) {
        measures.boxes[spec.id] = { w: Math.ceil(b.width), h: Math.ceil(b.height) };
        continue;
      }
      // Content starts inside the slot's own padding; the slot sits inside the frame's border, as far from its
      // right and bottom edges as from its left one.
      const content = slot(node, 'Content'), s = box_(content);
      const border = Math.round(s.x - b.x);
      const top = Math.round(s.y - b.y) + content.paddingTop;
      const inset = { top, left: border + content.paddingLeft, right: border + content.paddingRight, bottom: border + content.paddingBottom };
      measures.containers[spec.id] = { ...inset, minWidth: Math.ceil(b.width), minHeight: inset.top + inset.bottom };
    }
    for (const edge of scene.edges) {
      if (!edge.label) continue;
      const b = box_(append(tray, await tag(edge.label)));
      measures.labels[edge.id] = { w: Math.ceil(b.width), h: Math.ceil(b.height) };
    }
    // How much narrower than the Report frame its plan strip's bars are
    if (scene.plan) {
      const report = append(tray, await instance('Report frame', { text: scene.frame.text, flags: scene.frame.flags }));
      measures.frame = { planInset: Math.round(report.width - slot(planOf(report), 'Steps').width) };
    }
  } finally {
    tray.remove();
  }
  return { measures, warnings };
}

// ---------- draw ----------
const { placement } = INPUT;
if (!placement) throw new Error('Draw needs a placement: run the measure pass and lay the scene out first');
const page = INPUT.page ? figma.root.children.find((p) => p.name === INPUT.page) : figma.currentPage;
if (!page) return { error: `No page "${INPUT.page}". Pages: ${figma.root.children.map((p) => p.name).join(', ')}` };
await figma.setCurrentPageAsync(page);

if (INPUT.replace && INPUT.replace === INPUT.beside) throw new Error('A picture cannot replace the one it is drawn beside');
let origin = null;
const old = INPUT.replace ? await figma.getNodeByIdAsync(INPUT.replace) : null;
if (INPUT.replace && !old) warnings.push(`No picture ${INPUT.replace} to replace`);
const beside = INPUT.beside ? await figma.getNodeByIdAsync(INPUT.beside) : null;
if (INPUT.beside && !beside) warnings.push(`No picture ${INPUT.beside} to draw beside`);
if (beside) origin = { x: beside.x + beside.width + BESIDE, y: beside.y };
else if (old) origin = { x: old.x, y: old.y };
if (!origin) origin = { x: page.children.length ? Math.max(...page.children.filter((n) => n !== old).map((n) => n.x + n.width)) + BESIDE : 0, y: 0 };

let report = await instance('Report frame', { text: scene.frame.text, flags: scene.frame.flags });
page.appendChild(report);
report.name = INPUT.name || scene.name;
if (scene.frame.text.Summary) bullets(report, await main('Report frame'), 'Summary');
report.x = origin.x; report.y = origin.y;
report.counterAxisSizingMode = 'FIXED';
report.primaryAxisSizingMode = 'AUTO';
if (!placement.frame) throw new Error('The placement has no frame width: lay the scene out again');
report.resize(placement.frame.width, report.height);
if (scene.plan) {
  if (!placement.frame.plan) throw new Error('The placement has no plan bars: run the measure pass again');
  await strip(report, placement.frame.plan);
}

// The Body goes into the slot first and is filled after: a node moved into a slot loses its id.
const content = slot(report, 'Content');
empty(content);
let outer = figma.createFrame();
outer.name = 'Body';
outer = append(content, outer);
outer.layoutMode = 'VERTICAL';
outer.itemSpacing = 48;
outer.primaryAxisSizingMode = 'AUTO';
outer.counterAxisSizingMode = 'AUTO';
outer.fills = [];
outer.clipsContent = false;
let body = figma.createFrame();
body.name = 'Picture';
body = append(outer, body);
body.fills = [];
body.clipsContent = false;
body.resize(Math.max(1, placement.width), Math.max(1, placement.height));

const at = (id) => {
  const p = placement.boxes[id];
  if (!p) throw new Error(`The placement has no place for "${id}": lay the scene out again`);
  return p;
};
const counts = { boxes: 0, edges: 0 };

const containerNodes = [];
for (const spec of scene.boxes.filter((b) => b.container)) {
  const node = await box(spec, body);
  containerNodes.push(node);
  const p = at(spec.id);
  node.primaryAxisSizingMode = 'FIXED';
  node.counterAxisSizingMode = 'FIXED';
  node.x = p.x; node.y = p.y;
  node.resize(p.w, p.h);
  counts.boxes++;
}

// Edges: lines along the layout's routes, in the library Edge's own style.
const styles = new Map();
async function edgeStyle(kind) {
  if (!styles.has(kind)) {
    const line = variantOf(await main('Edge'), { Kind: kind }).findOne((n) => n.type === 'VECTOR');
    if (!line) throw new Error(`Edge "${kind}" has no line to copy the style from`);
    const cap = line.vectorNetwork.vertices.map((v) => v.strokeCap).find((c) => c && c !== 'NONE') || 'NONE';
    styles.set(kind, { strokes: line.strokes, weight: line.strokeWeight, dash: line.dashPattern, cap });
  }
  return styles.get(kind);
}
for (const edge of scene.edges) {
  const route = placement.edges[edge.id];
  if (!route || route.points.length < 2) { warnings.push(`${edge.id}: no route, not drawn`); continue; }
  const style = await edgeStyle(edge.kind);
  const xs = route.points.map((p) => p.x), ys = route.points.map((p) => p.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const last = route.points.length - 1;
  const line = figma.createVector();
  body.appendChild(line);
  await line.setVectorNetworkAsync({
    vertices: route.points.map((p, i) => ({ x: p.x - left, y: p.y - top, ...(i === last ? { strokeCap: edge.arrow ? style.cap : 'NONE' } : {}) })),
    segments: route.points.slice(1).map((_, i) => ({ start: i, end: i + 1 })),
    regions: [],
  });
  line.x = left; line.y = top;
  line.strokes = style.strokes;
  line.strokeWeight = style.weight;
  line.dashPattern = edge.planned ? (style.dash && style.dash.length ? style.dash : [4, 4]) : style.dash;
  line.strokeJoin = 'ROUND';
  line.name = `Edge / ${edge.planned ? 'Planned ' + edge.kind.toLowerCase() : edge.kind} / ${edge.from} → ${edge.to}`;
  counts.edges++;
}

// A container's name over the lines, on a plate the colour of what is behind it, so that a line that
// crosses the name passes under it, wherever the layout routes it (svg.ts draws the same). The container
// stays under the lines with its header hidden; a copy of it, cleared of all but the header, goes above them.
const PLATE_V = 4, PLATE_H = 6;
const solidOf = (fills) => (Array.isArray(fills) ? fills.find((f) => f.type === 'SOLID' && f.visible !== false && (f.opacity === undefined || f.opacity > 0.99)) : undefined);
for (const node of containerNodes) {
  const header = node.children.find((c) => c.name === 'Header');
  if (!header || !('paddingLeft' in header) || node.layoutMode === 'NONE') continue;
  const around = containerNodes
    .filter((o) => o !== node && solidOf(o.fills) && node.x >= o.x && node.y >= o.y && node.x + 40 <= o.x + o.width && node.y + 24 <= o.y + o.height)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  const plate = solidOf(node.fills) || (around && solidOf(around.fills)) || solidOf(report.fills) || { type: 'SOLID', color: { r: 1, g: 1, b: 1 } };
  const top = header.paddingTop, left = header.paddingLeft;
  const label = node.clone();
  body.appendChild(label);
  label.x = node.x; label.y = node.y;
  label.name = `Zone label / ${node.name}`;
  label.fills = []; label.strokes = []; label.effects = [];
  for (const child of label.children) if (child.name !== 'Header') child.visible = false;
  label.paddingTop = Math.max(0, top - PLATE_V);
  label.paddingLeft = Math.max(0, left - PLATE_H);
  const h = label.children.find((c) => c.name === 'Header');
  h.paddingTop = PLATE_V; h.paddingBottom = PLATE_V; h.paddingLeft = PLATE_H; h.paddingRight = PLATE_H;
  if (h.layoutSizingHorizontal !== 'HUG') h.layoutSizingHorizontal = 'HUG';
  const row = h.children.find((c) => c.name === 'Title row');
  if (row && 'paddingRight' in row) row.paddingRight = 0;
  h.fills = [plate];
  h.cornerRadius = 6;
  header.visible = false;
}

for (const spec of scene.boxes.filter((b) => !b.container)) {
  const node = await box(spec, body);
  const p = at(spec.id);
  node.x = p.x; node.y = p.y;
  // A box drawn at another size than it was laid out at was measured before something about it changed.
  if (Math.round(node.width) !== p.w || Math.round(node.height) !== p.h) {
    warnings.push(`${spec.id} is ${Math.round(node.width)}x${Math.round(node.height)}, laid out at ${p.w}x${p.h}: run the measure pass again`);
  }
  counts.boxes++;
}

for (const edge of scene.edges) {
  const route = placement.edges[edge.id];
  if (!edge.label || !route || !route.label) continue;
  const node = append(body, await tag(edge.label));
  node.name = `Label / ${edge.label}`;
  node.x = route.label.x; node.y = route.label.y;
}

// The legend has a band of its own under the picture, across its width, set apart by a rule at its top drawn in
// the legend's own border colour: nothing of the picture shares its row.
if (scene.legend.rows.length > 0) {
  let band = figma.createFrame();
  band.name = 'Legend band';
  band = append(outer, band);
  band.layoutMode = 'VERTICAL';
  band.paddingTop = 24;
  band.fills = [];
  band.layoutSizingHorizontal = 'FILL';
  band.layoutSizingVertical = 'HUG';
  const node = await legend(band);
  band.strokes = node.strokes;
  band.strokeAlign = 'INSIDE';
  band.strokeTopWeight = 1; band.strokeRightWeight = 0; band.strokeBottomWeight = 0; band.strokeLeftWeight = 0;
}

if (old) old.remove();
return { frame: report.id, name: report.name, x: report.x, y: report.y, width: Math.round(report.width), height: Math.round(report.height), counts, warnings };
