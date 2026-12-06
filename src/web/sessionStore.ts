import { ModelStore } from "../core/model/store";
import { parseModelYaml } from "../core/model/yaml";
import type { ModelStats } from "./protocol";

// Sessions kept in this browser, in its private file storage (the Origin
// Private File System): one folder per session, holding the same files the
// command line writes, plus a small session.json with what the list shows.
// Used by the page (list, open, import, export) and by the worker (saving as
// the session runs, see sessionWriter.ts).

export type SessionKind = "microphone" | "recording" | "transcript" | "files" | "imported";

export interface SessionMeta {
  id: string;
  /** Given by the user; empty until then. */
  name: string;
  createdAt: string;
  updatedAt: string;
  kind: SessionKind;
  stats: ModelStats;
  /** The first few entity names, to recognize the session by. */
  entities: string[];
}

/** The command line's file names, so a session can move between the two. */
export const SESSION_FILES = {
  model: "model.yaml",
  log: "model.ops.jsonl",
  transcript: "model.transcript.txt",
  audio: "model.audio.wav",
} as const;

export type SessionFile = keyof typeof SESSION_FILES;

const META = "session.json";
const ENTITY_NAMES = 6;

export function storageAvailable(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function";
}

async function root(): Promise<FileSystemDirectoryHandle> {
  const private_ = await navigator.storage.getDirectory();
  return private_.getDirectoryHandle("sessions", { create: true });
}

export async function sessionDirectory(id: string, create = false): Promise<FileSystemDirectoryHandle> {
  return (await root()).getDirectoryHandle(id, { create });
}

/** Sortable and readable: 2026-11-13-204107-k3f9. */
export function newSessionId(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${date}-${time}-${Math.random().toString(36).slice(2, 6)}`;
}

export function newSession(kind: SessionKind, now = new Date()): SessionMeta {
  const at = now.toISOString();
  return { id: newSessionId(now), name: "", createdAt: at, updatedAt: at, kind, stats: { entities: 0, properties: 0, relations: 0 }, entities: [] };
}

/** What the model holds, for the session's details. */
export function describeModel(yaml: string): Pick<SessionMeta, "stats" | "entities"> {
  const view = parseModelYaml(yaml);
  return { stats: ModelStore.fromView(view).stats(), entities: view.entities.slice(0, ENTITY_NAMES).map((e) => e.name) };
}

/** The name to show: the user's, or the entities in it, or when it started. */
export function sessionTitle(meta: SessionMeta): string {
  if (meta.name.trim()) return meta.name.trim();
  if (meta.entities.length > 0) {
    const more = meta.stats.entities > meta.entities.length ? ", …" : "";
    return meta.entities.join(", ") + more;
  }
  return `Session of ${new Date(meta.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
}

/** Replaces a file in one step: readers see the old content or the new, never half of it. */
export async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: string | Blob | BufferSource): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(data);
  } finally {
    await writable.close();
  }
}

async function readFile(dir: FileSystemDirectoryHandle, name: string): Promise<File | undefined> {
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch {
    return undefined;
  }
}

function parseMeta(text: string, id: string): SessionMeta | undefined {
  try {
    const raw = JSON.parse(text) as Partial<SessionMeta>;
    if (!raw.createdAt) return undefined;
    return {
      id,
      name: raw.name ?? "",
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt ?? raw.createdAt,
      kind: raw.kind ?? "imported",
      stats: raw.stats ?? { entities: 0, properties: 0, relations: 0 },
      entities: raw.entities ?? [],
    };
  } catch {
    return undefined;
  }
}

export async function saveMeta(meta: SessionMeta): Promise<void> {
  await writeFile(await sessionDirectory(meta.id, true), META, JSON.stringify(meta, null, 2));
}

export async function readMeta(id: string): Promise<SessionMeta | undefined> {
  try {
    const file = await readFile(await sessionDirectory(id), META);
    return file ? parseMeta(await file.text(), id) : undefined;
  } catch {
    return undefined;
  }
}

/** All saved sessions, the most recently changed first. */
export async function listSessions(): Promise<SessionMeta[]> {
  const sessions: SessionMeta[] = [];
  for await (const handle of (await root()).values()) {
    if (handle.kind !== "directory") continue;
    const file = await readFile(handle as FileSystemDirectoryHandle, META);
    const meta = file ? parseMeta(await file.text(), handle.name) : undefined;
    if (meta) sessions.push(meta);
  }
  return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** One of the session's files, if it has it. */
export async function readSessionFile(id: string, file: SessionFile): Promise<File | undefined> {
  try {
    return await readFile(await sessionDirectory(id), SESSION_FILES[file]);
  } catch {
    return undefined;
  }
}

/** Which of the session's files exist, with their sizes. */
export async function sessionFiles(id: string): Promise<Array<{ file: SessionFile; size: number }>> {
  const found: Array<{ file: SessionFile; size: number }> = [];
  for (const file of Object.keys(SESSION_FILES) as SessionFile[]) {
    const content = await readSessionFile(id, file);
    if (content) found.push({ file, size: content.size });
  }
  return found;
}

export async function deleteSession(id: string): Promise<void> {
  await (await root()).removeEntry(id, { recursive: true });
}

/** A folder name for the session: its title, without characters file systems refuse. */
export function folderName(meta: SessionMeta): string {
  const title = meta.name.trim() || meta.id;
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || meta.id;
}

/** Copies the session's files into a new folder inside `target`, where the command line can use them. Returns the folder's name. */
export async function exportSession(meta: SessionMeta, target: FileSystemDirectoryHandle): Promise<string> {
  const name = folderName(meta);
  const folder = await target.getDirectoryHandle(name, { create: true });
  for (const file of Object.keys(SESSION_FILES) as SessionFile[]) {
    const content = await readSessionFile(meta.id, file);
    if (content) await writeFile(folder, SESSION_FILES[file], content);
  }
  return name;
}

/** Which session file a file from the command line is: shop.yaml, shop.ops.jsonl, shop.transcript.txt, shop.audio.wav. */
export function importedRole(name: string): SessionFile | undefined {
  const lower = name.toLowerCase();
  if (lower.endsWith(".ops.jsonl")) return "log";
  if (lower.endsWith(".transcript.txt")) return "transcript";
  if (lower.endsWith(".wav")) return "audio";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "model";
  return undefined;
}

/** Makes a session from files the command line wrote. A model is required; the rest is optional. */
export async function importSession(files: File[]): Promise<SessionMeta> {
  const byRole = new Map<SessionFile, File>();
  for (const file of files) {
    const role = importedRole(file.name);
    if (role && !byRole.has(role)) byRole.set(role, file);
  }
  const model = byRole.get("model");
  if (!model) throw new Error("Choose a model .yaml file, and optionally its .ops.jsonl, .transcript.txt and .audio.wav.");
  const yaml = await model.text();
  let details: Pick<SessionMeta, "stats" | "entities">;
  try {
    details = describeModel(yaml);
  } catch (error) {
    throw new Error(`${model.name} isn't a model: ${error instanceof Error ? error.message : String(error)}`);
  }
  const meta: SessionMeta = { ...newSession("imported"), ...details, name: model.name.replace(/\.ya?ml$/i, "") };
  const dir = await sessionDirectory(meta.id, true);
  for (const [role, file] of byRole) await writeFile(dir, SESSION_FILES[role], file);
  await saveMeta(meta);
  return meta;
}
