// The half of the NestJS picture builder that runs inside Figma. It is not run by
// Node: tools/nest-figma.ts puts `const INPUT = {...};` in front of this file, and
// the result is run in a Figma file through the Figma connector's use_figma tool.
//
// It knows nothing about NestJS. It takes a Scene (src/core/nest/scene.ts) and
// creates what the scene names: component instances, found by name on the page
// INPUT.library, their variants, text and slots, rows and columns to arrange
// them, and edges drawn on top between the places the nodes ended up.
//
// INPUT: { scene, page, library, dark, replace }

const { scene, page: pageName, library: libraryName, dark: withDark, replace } = INPUT;
const PADDING = 48, GAP = 48, RADIUS = 12, EDGE_INSET = 8, BESIDE = 160, BELOW = 80;

const page = figma.root.children.find((p) => p.name === pageName);
if (!page) return { error: `No page "${pageName}". Pages: ${figma.root.children.map((p) => p.name).join(', ')}` };
const library = figma.root.children.find((p) => p.name === libraryName);
if (!library) return { error: `No page "${libraryName}" to take components from` };
await figma.setCurrentPageAsync(page);
if (library !== page) await library.loadAsync();

// ---------- the design system, by name ----------
const components = new Map();
for (const n of library.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })) {
  if (n.type === 'COMPONENT' && n.parent && n.parent.type === 'COMPONENT_SET') continue;
  components.set(n.name, n);
}
const component = (name) => {
  const c = components.get(name);
  if (!c) throw new Error(`No component "${name}" on page ${libraryName}`);
  return c;
};
const variables = new Map((await figma.variables.getLocalVariablesAsync()).map((v) => [v.name, v]));
const variable = (name) => {
  const v = variables.get(name);
  if (!v) throw new Error(`No variable "${name}"`);
  return v;
};
const paint = (name) => figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }, 'color', variable(name));
const textStyles = new Map((await figma.getLocalTextStylesAsync()).map((s) => [s.name, s]));

const fonts = new Map();
const wantFont = (f) => fonts.set(f.family + '/' + f.style, { family: f.family, style: f.style });
for (const s of textStyles.values()) wantFont(s.fontName);
(function collect(nodes) {
  for (const n of nodes) {
    if (n.type === 'text' && n.font) wantFont(n.font);
    if (n.children) collect(n.children);
    for (const inSlot of Object.values(n.slots || {})) collect(inSlot);
  }
})(scene.children);
await Promise.all([...fonts.values()].map((f) => figma.loadFontAsync(f)));

// ---------- building ----------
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
// The slots of an instance itself, not those of instances sitting inside its slots.
function slotsOf(node) {
  const found = new Map();
  (function walk(n) {
    for (const child of n.children || []) {
      if (child.type === 'SLOT') { if (!found.has(child.name)) found.set(child.name, child); } else walk(child);
    }
  })(node);
  return found;
}
// A node put into a slot is reached through its parent afterwards, so always continue with what this returns.
const append = (parent, node) => {
  parent.appendChild(node);
  const last = parent.children[parent.children.length - 1];
  if (!last) throw new Error(`Could not add ${node.name} to ${parent.name}`);
  return last;
};
const setGap = (node, gap) => {
  const token = variables.get('space/' + gap);
  if (token) node.setBoundVariable('itemSpacing', token); else node.itemSpacing = gap;
};

const made = new Map();
const counts = { instances: 0, edges: 0 };

async function build(spec, parent) {
  let node;
  if (spec.type === 'instance') {
    const owner = component(spec.component);
    node = append(parent, variantOf(owner, spec.variant).createInstance());
    counts.instances++;
    const props = {};
    for (const [name, value] of Object.entries({ ...spec.text, ...spec.flags })) props[propertyKey(owner, name)] = value;
    if (Object.keys(props).length > 0) node.setProperties(props);
    for (const [partName, variant] of Object.entries(spec.parts || {})) {
      const part = node.findAllWithCriteria({ types: ['INSTANCE'] }).find((n) => n.name === partName);
      if (!part) throw new Error(`${spec.component} has no nested instance "${partName}"`);
      part.setProperties(variant);
    }
    const slots = slotsOf(node);
    for (const slot of slots.values()) for (const child of [...slot.children]) child.remove();
    for (const [slotName, children] of Object.entries(spec.slots || {})) {
      const slot = slots.get(slotName);
      if (!slot) throw new Error(`${spec.component} has no slot "${slotName}"`);
      for (const child of children) await build(child, slot);
    }
  } else if (spec.type === 'stack') {
    node = append(parent, figma.createAutoLayout(spec.direction === 'row' ? 'HORIZONTAL' : 'VERTICAL', { name: spec.name }));
    node.fills = [];
    node.counterAxisAlignItems = spec.align === 'center' ? 'CENTER' : 'MIN';
    setGap(node, spec.gap);
    for (const child of spec.children) await build(child, node);
  } else if (spec.type === 'text') {
    node = figma.createText();
    if (spec.textStyle) {
      const style = textStyles.get(spec.textStyle);
      if (!style) throw new Error(`No text style "${spec.textStyle}"`);
      await node.setTextStyleIdAsync(style.id);
    } else {
      node.fontName = { family: spec.font.family, style: spec.font.style };
      node.fontSize = spec.font.size;
    }
    node.characters = spec.text;
    node.fills = [paint(spec.color)];
    node = append(parent, node);
  } else {
    throw new Error(`Unknown scene node type "${spec.type}"`);
  }
  if (spec.id) made.set(spec.id, node);
  return node;
}

// ---------- where it goes on the page ----------
const lightName = scene.name + ' / Light', darkName = scene.name + ' / Dark';
let origin = null;
if (replace) {
  for (const old of page.children.filter((n) => n.name === lightName || n.name === darkName)) {
    if (old.name === lightName) origin = { x: old.x, y: old.y };
    old.remove();
  }
}
if (!origin) origin = { x: page.children.length ? Math.max(...page.children.map((n) => n.x + n.width)) + BESIDE : 0, y: 0 };

const root = figma.createAutoLayout('VERTICAL', { name: lightName });
page.appendChild(root);
root.x = origin.x; root.y = origin.y;
for (const side of ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom']) root.setBoundVariable(side, variable('space/' + PADDING));
for (const corner of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius']) root.setBoundVariable(corner, variable('radius/' + RADIUS));
setGap(root, GAP);
root.fills = [paint('surface/canvas')];
for (const child of scene.children) await build(child, root);

// ---------- edges, drawn across the gaps once everything has its place ----------
const edgeStyles = new Map();
function edgeStyle(kind) {
  if (!edgeStyles.has(kind)) {
    const line = variantOf(component('Edge'), { Kind: kind }).findOne((n) => n.type === 'VECTOR');
    if (!line) throw new Error(`Edge "${kind}" has no line to copy the style from`);
    const cap = line.vectorNetwork.vertices.map((v) => v.strokeCap).find((c) => c && c !== 'NONE') || 'ARROW_LINES';
    edgeStyles.set(kind, { strokes: line.strokes, weight: line.strokeWeight, dash: line.dashPattern, cap });
  }
  return edgeStyles.get(kind);
}
const warnings = [];
for (const edge of scene.edges) {
  const from = made.get(edge.from), to = made.get(edge.to);
  if (!from || !to) { warnings.push(`Edge ${edge.from} -> ${edge.to}: an end is not in the picture`); continue; }
  const a = from.absoluteBoundingBox, b = to.absoluteBoundingBox, frame = root.absoluteBoundingBox;
  const mid = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  let start, end, along;
  if (b.x >= a.x + a.width) { start = { x: a.x + a.width + EDGE_INSET, y: mid(a).y }; end = { x: b.x - EDGE_INSET, y: mid(b).y }; along = 'x'; }
  else if (b.x + b.width <= a.x) { start = { x: a.x - EDGE_INSET, y: mid(a).y }; end = { x: b.x + b.width + EDGE_INSET, y: mid(b).y }; along = 'x'; }
  else if (b.y >= a.y + a.height) { start = { x: mid(a).x, y: a.y + a.height + EDGE_INSET }; end = { x: mid(b).x, y: b.y - EDGE_INSET }; along = 'y'; }
  else if (b.y + b.height <= a.y) { start = { x: mid(a).x, y: a.y - EDGE_INSET }; end = { x: mid(b).x, y: b.y + b.height + EDGE_INSET }; along = 'y'; }
  else { warnings.push(`Edge ${edge.from} -> ${edge.to}: the two overlap, not drawn`); continue; }
  const pull = (end[along] - start[along]) / 2;
  const tangent = along === 'x' ? { x: pull, y: 0 } : { x: 0, y: pull };
  const straight = along === 'x' ? start.y === end.y : start.x === end.x;
  const left = Math.min(start.x, end.x), top = Math.min(start.y, end.y);
  const style = edgeStyle(edge.kind);
  const line = figma.createVector();
  root.appendChild(line);
  line.layoutPositioning = 'ABSOLUTE';
  await line.setVectorNetworkAsync({
    vertices: [{ x: start.x - left, y: start.y - top }, { x: end.x - left, y: end.y - top, strokeCap: style.cap }],
    segments: [straight ? { start: 0, end: 1 } : { start: 0, end: 1, tangentStart: tangent, tangentEnd: { x: -tangent.x, y: -tangent.y } }],
    regions: [],
  });
  line.x = left - frame.x; line.y = top - frame.y;
  line.strokes = style.strokes;
  line.strokeWeight = style.weight;
  line.dashPattern = style.dash;
  line.name = `Edge / ${edge.kind} / ${edge.from} -> ${edge.to}`;
  counts.edges++;
}

// ---------- the dark copy ----------
const result = { light: { id: root.id, x: root.x, y: root.y, width: Math.round(root.width), height: Math.round(root.height) }, counts, warnings };
if (withDark) {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const colors = collections.find((c) => c.modes.some((m) => m.name === 'Dark'));
  if (!colors) {
    warnings.push('No variable collection has a Dark mode: no dark copy');
  } else {
    const copy = root.clone();
    page.appendChild(copy);
    copy.name = darkName;
    copy.x = root.x; copy.y = root.y + root.height + BELOW;
    copy.setExplicitVariableModeForCollection(colors, colors.modes.find((m) => m.name === 'Dark').modeId);
    result.dark = { id: copy.id, x: copy.x, y: copy.y };
  }
}
return result;
