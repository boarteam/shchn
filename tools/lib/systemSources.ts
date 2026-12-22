import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, resolve } from "node:path";
import { SystemModelError } from "../../src/core/system/model";

// Where a project's pictures read from, and how to read it as it was. A source is a git
// repository: `self`, the one that holds .shchn/, or one named in .shchn/local.yaml's
// `sources:` (a path on this machine, never committed). A file is read from the working
// tree while a picture follows HEAD, and from a commit once the picture is pinned
// (systemPin.ts). Only git's reading commands are run here: rev-parse, log, status,
// show, ls-tree and archive. Nothing is checked out, and no repository is changed.

export const SELF = "self";

export interface Source {
  name: string;
  /** The repository's top folder. */
  top: string;
  /** Where the project's paths start inside it: "" for the top, "examples/shop/" for a folder of it. */
  prefix: string;
  /** The folder paths are given from: the project's root for `self`, the source's path otherwise. */
  root: string;
}

function git(cwd: string, args: string[], input?: Buffer): { ok: boolean; out: string; buffer: Buffer; err: string } {
  const r = spawnSync("git", args, { cwd, maxBuffer: 256 * 1024 * 1024, ...(input ? { input } : {}) });
  if (r.error) throw new SystemModelError(`could not run git: ${r.error.message}`);
  return { ok: r.status === 0, out: r.stdout.toString("utf8").trim(), buffer: r.stdout, err: r.stderr.toString("utf8").trim() };
}

/** The repository a folder is in. */
export function sourceAt(name: string, root: string): Source {
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  if (!top.ok) throw new SystemModelError(`source ${name}: ${root} is not in a git repository`);
  // Both through their links: a temporary folder is /var on one side and /private/var on the other
  const prefix = relative(realpathSync(top.out), realpathSync(resolve(root))).split("\\").join("/");
  return { name, top: top.out, prefix: prefix === "" ? "" : `${prefix}/`, root: resolve(root) };
}

/** A path from the source's root, as git names it from the repository's top. */
const inRepo = (source: Source, path: string): string => posix.normalize(source.prefix + path);

export function headOf(source: Source): string {
  const r = git(source.top, ["rev-parse", "HEAD"]);
  if (!r.ok) throw new SystemModelError(`source ${source.name}: no commit yet`);
  return r.out;
}

/** The last commit that changed a file, and whether the working tree changes it again. */
export function lastChange(source: Source, path: string): { commit?: string; dirty: boolean } {
  const log = git(source.top, ["log", "-1", "--format=%H", "--", inRepo(source, path)]);
  return { ...(log.ok && log.out ? { commit: log.out } : {}), dirty: dirtyPaths(source, [path]).length > 0 };
}

/** Which of these paths (files or folders, from the source's root) the working tree changes. */
export function dirtyPaths(source: Source, paths: string[]): string[] {
  if (paths.length === 0) return [];
  const r = git(source.top, ["status", "--porcelain", "--untracked-files=all", "--", ...paths.map((p) => inRepo(source, p))]);
  if (!r.ok) throw new SystemModelError(`source ${source.name}: git status failed: ${r.err}`);
  // Each line is two columns of status, a space and the path: read untrimmed, or the first loses its column
  return r.buffer.toString("utf8").split("\n").filter((l) => l.length > 3).map((l) => l.slice(3));
}

/** The commit a ref names in the source (a branch, a tag, origin/main), as last fetched. */
export function commitOfRef(source: Source, ref: string): string {
  const r = git(source.top, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  if (!r.ok || !r.out) throw new SystemModelError(`source ${source.name}: no commit for ${ref}`);
  return r.out;
}

export function commitExists(source: Source, commit: string): boolean {
  return git(source.top, ["cat-file", "-e", `${commit}^{commit}`]).ok;
}

/** A file's text at a commit; undefined when the commit does not have it. */
export function showAt(source: Source, commit: string, path: string): string | undefined {
  const r = git(source.top, ["show", `${commit}:${inRepo(source, path)}`]);
  return r.ok ? r.buffer.toString("utf8") : undefined;
}

/** The files of a folder at a commit, by name. */
export function listAt(source: Source, commit: string, dir: string): string[] {
  const r = git(source.top, ["ls-tree", "--name-only", `${commit}:${inRepo(source, dir)}`]);
  return r.ok && r.out ? r.out.split("\n") : [];
}

/**
 * These paths as they were at a commit, written into a new folder under the system's temporary one, which is
 * removed after `use` returns: what an extractor reads when it reads a pinned picture's source.
 */
export function withFilesAt<T>(source: Source, commit: string, paths: string[], use: (root: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "shchn-at-"));
  try {
    const wanted = [...new Set(paths.map((p) => inRepo(source, p)))];
    const archive = git(source.top, ["archive", "--format=tar", commit, "--", ...wanted]);
    if (!archive.ok) throw new SystemModelError(`source ${source.name}: ${commit.slice(0, 9)} does not have ${wanted.join(", ")}: ${archive.err}`);
    const untar = spawnSync("tar", ["-x", "-C", dir], { input: archive.buffer });
    if (untar.status !== 0) throw new SystemModelError(`source ${source.name}: could not unpack ${commit.slice(0, 9)}: ${untar.stderr.toString()}`);
    const root = join(dir, source.prefix);
    mkdirSync(root, { recursive: true });
    return use(root);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
