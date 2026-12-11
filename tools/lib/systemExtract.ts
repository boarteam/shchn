import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { SystemModelError, parseFragment } from "../../src/core/system/model";
import { fail } from "./cli";
import { composeFragment, parseEnvFile } from "./extract/compose";
import { type Extraction, fragmentYaml } from "./extract/fragment";
import { proxyFragment } from "./extract/proxy";
import { loadProject, readConfig } from "./systemProject";

// `npm run system -- extract <project> [<name>]...`: runs the extractors that the
// project's .shchn/config.yaml lists under `extract:` (or only those named), each
// writing its whole fragment, .shchn/model/<name>.yaml, again. Then it loads the
// whole model, so that a fact an extractor now gives differently from another
// fragment is reported at once, not when a picture is next drawn.
//
//   extract:
//     compose:
//       file: deploy/compose.yml        # relative to the project's root
//       env: [deploy/versions.env]      # optional: only to name the images
//     proxy:
//       file: deploy/proxy/default.conf.template
//       service: proxy                  # the service the configuration is the proxy of
//       env: { WEB_HOST: web }          # optional: the template's placeholders
//
// An extractor reads; the only program it runs is `docker compose config`, which
// prints the file Docker would run and starts nothing.

type Settings = Record<string, unknown>;

const EXTRACTORS: Record<string, (root: string, settings: Settings, at: string) => Extraction> = {
  compose: extractCompose,
  proxy: extractProxy,
};

const USAGE = "Usage: npm run system -- extract <project> [<name>]...";
const CONFIG = ".shchn/config.yaml";

export async function extractCommand(args: string[]): Promise<void> {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [root, ...named] = positionals;
  if (!root) fail(USAGE);
  const config = readConfig(root);
  const listed = Object.keys(config.extract);
  if (listed.length === 0) fail(`${join(root, CONFIG)} lists no extractors under extract:. ${USAGE}`);
  for (const name of named) if (!listed.includes(name)) fail(`${join(root, CONFIG)} has no extractor "${name}" under extract:. It has: ${listed.join(", ")}`);

  const written: Array<{ name: string; extraction: Extraction }> = [];
  for (const name of named.length > 0 ? named : listed) {
    const at = `${CONFIG}: extract.${name}`;
    const extractor = EXTRACTORS[name];
    if (!extractor) fail(`${at}: shchn has no extractor "${name}". It has: ${Object.keys(EXTRACTORS).join(", ")}`);
    const settings = config.extract[name];
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) fail(`${at}: expected the extractor's settings, a mapping`);
    const extraction = extractor(root, settings, at);
    const file = writeFragment(root, name, extraction);
    const { elements, relations } = extraction.fragment;
    process.stdout.write(`${name}: ${count(elements.length, "element")} and ${count(relations.length, "relation")} written to ${file}\n`);
    for (const note of extraction.notes) process.stderr.write(`  note: ${note}\n`);
    written.push({ name, extraction });
  }

  // A relation may end at an element another fragment gives; one that no fragment gives is noted here, and the merge below fails on it
  const ids = knownIds(root);
  for (const { name, extraction } of written) {
    for (const r of extraction.fragment.relations) {
      for (const end of [r.from, r.to]) if (!ids.has(end)) process.stderr.write(`  note: ${name}: ${r.from} -> ${r.to}: no fragment has an element "${end}"\n`);
    }
  }

  try {
    const { model } = loadProject(root);
    process.stdout.write(`the model loads: ${count(model.elements.size, "element")} and ${count(model.relations.length, "relation")} from ${count(model.fragments.length, "fragment")}\n`);
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Writes the fragment whole, checked by the reader first, so that a run that fails leaves the last good one. */
function writeFragment(root: string, name: string, extraction: Extraction): string {
  const dir = join(root, ".shchn", "model");
  const text = fragmentYaml(extraction.fragment);
  parseFragment(text, `model/${name}.yaml`);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.yaml`);
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
  return join(".shchn", "model", `${name}.yaml`);
}

/** The ids of the elements every fragment in the model's folder gives, as far as each can be read. */
function knownIds(root: string): Set<string> {
  const dir = join(root, ".shchn", "model");
  const ids = new Set<string>();
  for (const f of existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : []) {
    try {
      for (const e of parseFragment(readFileSync(join(dir, f), "utf8"), `model/${f}`).elements) ids.add(e.id);
    } catch {
      // the merge reports a fragment that cannot be read
    }
  }
  return ids;
}

// ---------- the extractors' settings ----------

function only(settings: Settings, at: string, keys: string[]): void {
  for (const key of Object.keys(settings)) if (!keys.includes(key)) throw new SystemModelError(`${at}: unknown key "${key}". Known keys: ${keys.join(", ")}`);
}

function path(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new SystemModelError(`${at}: expected a path relative to the project's root`);
  return value;
}

function readText(root: string, file: string, at: string): string {
  const full = join(root, file);
  if (!existsSync(full)) throw new SystemModelError(`${at}: ${full} does not exist`);
  return readFileSync(full, "utf8");
}

function extractCompose(root: string, settings: Settings, at: string): Extraction {
  only(settings, at, ["file", "env"]);
  const file = path(settings.file, `${at}.file`);
  if (settings.env !== undefined && !Array.isArray(settings.env)) throw new SystemModelError(`${at}.env: expected a list of env files`);
  const envFiles = ((settings.env as unknown[] | undefined) ?? []).map((f, i) => path(f, `${at}.env[${i}]`));
  const env: Record<string, string> = {};
  for (const [i, f] of envFiles.entries()) Object.assign(env, parseEnvFile(readText(root, f, `${at}.env[${i}]`)));
  if (!existsSync(join(root, file))) throw new SystemModelError(`${at}.file: ${join(root, file)} does not exist`);

  // --no-path-resolution keeps this machine's paths out of what is read; nothing here uses a path
  const result = spawnSync("docker", ["compose", "-f", file, "--profile", "*", "config", "--no-interpolate", "--no-path-resolution", "--format", "json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new SystemModelError(`${at}: could not run docker compose: ${result.error.message}`);
  if (result.status !== 0) throw new SystemModelError(`${at}: docker compose config refused ${file}:\n${result.stderr.trim()}`);
  let json: unknown;
  try {
    json = JSON.parse(result.stdout);
  } catch (error) {
    throw new SystemModelError(`${at}: docker compose config printed no JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return composeFragment(json, { file, env, envFiles });
}

function extractProxy(root: string, settings: Settings, at: string): Extraction {
  only(settings, at, ["file", "service", "env"]);
  const file = path(settings.file, `${at}.file`);
  if (typeof settings.service !== "string") throw new SystemModelError(`${at}.service: expected the id of the service the configuration belongs to`);
  const raw = settings.env ?? {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new SystemModelError(`${at}.env: expected a mapping from a placeholder's name to its value`);
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== "string" && typeof value !== "number") throw new SystemModelError(`${at}.env.${name}: expected text or a number`);
    env[name] = String(value);
  }
  return proxyFragment(readText(root, file, `${at}.file`), { file, service: settings.service, env });
}
