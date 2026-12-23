// Run inside the design file (the Figma connector's use_figma, or the plugin's
// "Index the library" command): returns the index tools/figma/library.json holds,
// each component the system pictures use, by name, with its key. Read-only.

const NAMES = ['Report frame', 'Host', 'Zone', 'Service', 'Store', 'External system', 'Tag', 'Edge', 'Legend', 'Legend row', 'Plan strip', 'Plan step', 'Plan key item', 'Check', 'Rule', 'Transform', 'Actor', 'Outcome', 'Action chip', 'Environment badge'];
const page = figma.root.children.find((p) => p.name === 'Components');
if (!page) return { error: 'No page "Components": run this in the design file' };
await page.loadAsync();
const components = {};
for (const n of page.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })) {
  if (n.type === 'COMPONENT' && n.parent && n.parent.type === 'COMPONENT_SET') continue;
  if (!NAMES.includes(n.name) && !n.name.startsWith('Logo/')) continue;
  components[n.name] = { key: n.key, set: n.type === 'COMPONENT_SET' };
}
const missing = NAMES.filter((n) => !components[n]);
return { file: figma.fileKey, components, ...(missing.length ? { missing } : {}) };
