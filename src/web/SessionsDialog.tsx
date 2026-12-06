import { useCallback, useEffect, useRef, useState } from "react";
import {
  SESSION_FILES,
  type SessionFile,
  type SessionMeta,
  deleteSession,
  exportSession,
  importSession,
  listSessions,
  readSessionFile,
  saveMeta,
  sessionFiles,
  sessionTitle,
  storageAvailable,
} from "./sessionStore";

// Sessions saved in this browser: open one to look at it or continue it, take
// its files (the command line's format), or bring in files the command line
// wrote.

const KIND_LABEL: Record<SessionMeta["kind"], string> = {
  microphone: "microphone",
  recording: "recording",
  transcript: "transcript",
  files: "files",
  imported: "imported",
};

const FILE_LABEL: Record<SessionFile, string> = {
  model: "model",
  transcript: "transcript",
  log: "edit log",
  audio: "audio",
};

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

async function download(id: string, file: SessionFile): Promise<void> {
  const content = await readSessionFile(id, file);
  if (!content) return;
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = SESSION_FILES[file];
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  open: boolean;
  onClose(): void;
  /** Sessions can't be opened or deleted while one runs. */
  running: boolean;
  current: SessionMeta | undefined;
  /** Changes when a session is saved, to refresh the list. */
  savedCount: number;
  onOpen(meta: SessionMeta): void;
  /** The current session was renamed (meta) or deleted (undefined). */
  onCurrentChanged(meta: SessionMeta | undefined): void;
}

function SessionRow({
  meta,
  isCurrent,
  running,
  onOpen,
  onChanged,
  onDeleted,
}: {
  meta: SessionMeta;
  isCurrent: boolean;
  running: boolean;
  onOpen(): void;
  onChanged(meta: SessionMeta): void;
  onDeleted(): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [files, setFiles] = useState<Array<{ file: SessionFile; size: number }>>([]);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(meta.name);
  const [message, setMessage] = useState("");
  const busy = running && isCurrent;

  useEffect(() => {
    if (expanded) void sessionFiles(meta.id).then(setFiles);
  }, [expanded, meta.id, meta.updatedAt]);

  async function rename() {
    const next = { ...meta, name: name.trim() };
    await saveMeta(next);
    setRenaming(false);
    onChanged(next);
  }

  async function saveToFolder() {
    setMessage("");
    try {
      const target = await window.showDirectoryPicker?.({ id: "shchn-sessions", mode: "readwrite" });
      if (!target) return;
      const folder = await exportSession(meta, target);
      setMessage(`Saved to ${target.name}/${folder}.`);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(`Couldn't save: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete “${sessionTitle(meta)}” and its files from this browser? This can't be undone.`)) return;
    await deleteSession(meta.id);
    onDeleted();
  }

  return (
    <li className={`session${isCurrent ? " current" : ""}`}>
      <div className="session-main">
        <button type="button" className="session-title" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span className="title">{sessionTitle(meta)}</span>
          <span className="session-meta">
            {when(meta.updatedAt)} · {KIND_LABEL[meta.kind]} · {meta.stats.entities} entities, {meta.stats.relations} relations
            {isCurrent ? " · open now" : ""}
          </span>
        </button>
        <button type="button" disabled={running || isCurrent} onClick={onOpen}>
          Open
        </button>
      </div>
      {expanded ? (
        <div className="session-details">
          {renaming ? (
            <form
              className="key-form"
              onSubmit={(event) => {
                event.preventDefault();
                void rename();
              }}
            >
              <input type="text" value={name} placeholder={sessionTitle(meta)} aria-label="Session name" autoFocus onChange={(event) => setName(event.target.value)} />
              <button type="submit">Save</button>
              <button type="button" className="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </button>
            </form>
          ) : null}
          <p className="session-files">
            {files.map(({ file, size: bytes }) => (
              <button key={file} type="button" className="link" onClick={() => void download(meta.id, file)}>
                {FILE_LABEL[file]} ({size(bytes)})
              </button>
            ))}
          </p>
          <p className="session-actions">
            <button type="button" className="ghost" onClick={() => setRenaming(true)}>
              Rename
            </button>
            {window.showDirectoryPicker ? (
              <button type="button" className="ghost" disabled={busy} onClick={() => void saveToFolder()}>
                Save to folder…
              </button>
            ) : null}
            <button type="button" className="ghost danger-text" disabled={busy} onClick={() => void remove()}>
              Delete
            </button>
          </p>
          {message ? <p className="hint">{message}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

export function SessionsDialog({ open, onClose, running, current, savedCount, onOpen, onCurrentChanged }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sessions, setSessions] = useState<SessionMeta[] | undefined>(undefined);
  const [usage, setUsage] = useState("");
  const [problem, setProblem] = useState("");
  const available = storageAvailable();

  const refresh = useCallback(async () => {
    if (!available) return;
    try {
      setSessions(await listSessions());
      const estimate = await navigator.storage.estimate();
      setUsage(estimate.usage !== undefined ? `${size(estimate.usage)} used in this browser` : "");
    } catch (error) {
      setProblem(`Couldn't read saved sessions: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [available]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setProblem("");
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, savedCount, refresh]);

  async function importFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setProblem("");
    try {
      await importSession([...list]);
      await refresh();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <dialog ref={dialog} className="settings sessions-dialog" onClose={onClose} aria-labelledby="sessions-title">
      <div className="settings-head">
        <h2 id="sessions-title">Sessions</h2>
        <button type="button" className="ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <section>
        <p className="hint">
          Every session is saved in this browser as it runs, in the command line's files: the model, the edit log, the transcript
          and, if you keep it (Settings), the audio. Open one to look at it or to continue it.
        </p>
        <div className="row">
          <label className="link-like">
            <input
              type="file"
              multiple
              accept=".yaml,.yml,.jsonl,.txt,.wav"
              onChange={(event) => {
                void importFiles(event.target.files);
                event.target.value = "";
              }}
            />
            Import files from the command line…
          </label>
          <span className="hint usage">{usage}</span>
        </div>
        {problem ? <p className="error">{problem}</p> : null}
        {!available ? <p className="error">This browser can't save sessions; use Download YAML to keep the model.</p> : null}
      </section>
      {available ? (
        <ul className="sessions">
          {sessions?.length === 0 ? <li className="hint empty">No saved sessions yet. Start one and it appears here.</li> : null}
          {sessions?.map((meta) => (
            <SessionRow
              key={meta.id}
              meta={meta}
              isCurrent={current?.id === meta.id}
              running={running}
              onOpen={() => onOpen(meta)}
              onChanged={(next) => {
                if (current?.id === next.id) onCurrentChanged(next);
                void refresh();
              }}
              onDeleted={() => {
                if (current?.id === meta.id) onCurrentChanged(undefined);
                void refresh();
              }}
            />
          ))}
        </ul>
      ) : null}
    </dialog>
  );
}
