import { type ComponentType, Suspense, lazy, useEffect, useState } from "react";
import { DEFAULT_MODEL } from "../core/extract/models";
import { parseModelYaml } from "../core/model/yaml";
import { Activity } from "./Activity";
import { CodeLoadError } from "./codeLoad";
import { InputPanel, type PanelInput } from "./InputPanel";
import { type Expected, ScoreBar } from "./ScoreBar";
import { type SessionKind, type SessionMeta, describeModel, newSession, readMeta, readSessionFile, sessionTitle, storageAvailable } from "./sessionStore";
import { SessionsDialog } from "./SessionsDialog";
import { type Keys, SettingsDialog } from "./SettingsDialog";
import {
  type KeyName,
  STT_PROVIDERS,
  type Settings,
  list,
  loadKey,
  loadLastSessionId,
  loadSettings,
  saveKey,
  saveLastSessionId,
  saveSettings,
} from "./settings";
import { type SessionSpec, useSession } from "./useSession";
import { YamlView } from "./YamlView";

/** Downloads text as a file. The transcript and the other files are in Sessions. */
function downloadText(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const PHASE_LABEL = { idle: "ready", running: "running", stopping: "stopping" } as const;

function loadKeys(): Keys {
  return { anthropic: loadKey("anthropic"), soniox: loadKey("soniox"), deepgram: loadKey("deepgram") };
}

// The diagram and its layout library load when first shown. If they can't be,
// say so in the panel instead of failing the whole page.
const Diagram = lazy(() =>
  import("./Diagram").then(
    (module): { default: ComponentType<{ yaml: string }> } => ({ default: module.Diagram }),
    () => ({ default: DiagramUnavailable }),
  ),
);

function DiagramUnavailable() {
  return <p className="error diagram-empty">{new CodeLoadError("the diagram").message}</p>;
}

const KIND: Record<PanelInput["type"], SessionKind> = {
  microphone: "microphone",
  recording: "recording",
  replay: "transcript",
  documents: "files",
};

/** A saved session's model and transcript, ready to show. */
async function loadSaved(meta: SessionMeta) {
  const yaml = (await (await readSessionFile(meta.id, "model"))?.text()) ?? "entities: {}\n";
  const transcript = (await (await readSessionFile(meta.id, "transcript"))?.text()) ?? "";
  return { meta, yaml, stats: describeModel(yaml).stats, transcript };
}

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [keys, setKeys] = useState(loadKeys);
  const [settingsOpen, setSettingsOpen] = useState(() => !loadKey("anthropic"));
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [expected, setExpected] = useState<Expected | undefined>(undefined);
  const [compareProblem, setCompareProblem] = useState("");
  /** Changes when a saved session is opened, so the input panel offers to continue it. */
  const [openedCount, setOpenedCount] = useState(0);
  const { state, start, stop, resume, clear, openSaved, sessionChanged } = useSession();
  const { stats } = state;
  const hasModel = stats.entities > 0;
  const service = STT_PROVIDERS[settings.stt];

  // Reopen the last session, so a reload doesn't lose the model.
  useEffect(() => {
    const id = loadLastSessionId();
    if (!id || !storageAvailable()) return;
    let cancelled = false;
    void readMeta(id)
      .then((meta) => (meta ? loadSaved(meta) : undefined))
      .then((opened) => {
        if (!opened || cancelled) return;
        openSaved(opened);
        setOpenedCount((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [openSaved]);

  useEffect(() => {
    if (state.session) saveLastSessionId(state.session.id);
  }, [state.session]);

  async function openSession(meta: SessionMeta) {
    try {
      openSaved(await loadSaved(meta));
      setOpenedCount((n) => n + 1);
      setSessionsOpen(false);
    } catch {
      // the list shows sessions it could read; one that fails to open stays listed
    }
  }

  async function compareWith(file: File | undefined) {
    if (!file) return;
    setCompareProblem("");
    try {
      setExpected({ name: file.name, view: parseModelYaml(await file.text()) });
    } catch (error) {
      setCompareProblem(`${file.name} isn't a model: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function newModel() {
    clear();
    saveLastSessionId("");
  }

  function updateSettings(next: Settings) {
    setSettings(next);
    saveSettings(next);
  }

  function updateKey(name: KeyName, key: string) {
    setKeys((current) => ({ ...current, [name]: key }));
    saveKey(name, key);
  }

  function begin(input: PanelInput, continueModel: boolean) {
    const speech = {
      type: "live" as const,
      stt: settings.stt,
      sttKey: keys[settings.stt],
      languages: list(settings.languages),
      terms: list(settings.terms),
      pauseAfterSeconds: settings.pauseAfterSeconds,
    };
    const sessionInput: SessionSpec["input"] =
      input.type === "microphone"
        ? { ...speech, audio: { kind: "microphone", deviceId: settings.microphoneId } }
        : input.type === "recording"
          ? { ...speech, audio: { kind: "recording", file: input.file } }
          : input;
    // Save into the open session when continuing it, otherwise as a new one.
    const continuing = continueModel && hasModel;
    const save = storageAvailable()
      ? { meta: continuing && state.session ? state.session : newSession(KIND[input.type]), keepAudio: settings.keepAudio }
      : undefined;
    // Ask the browser not to clear saved sessions when it runs short of space.
    void navigator.storage?.persist?.().catch(() => false);
    void start({
      save,
      input: sessionInput,
      apiKey: keys.anthropic,
      claude: { model: settings.model.trim() || DEFAULT_MODEL, effort: settings.effort, thinking: "auto", fast: false },
      review: { enabled: settings.review, everySeconds: 45, effort: "medium" },
      resumeYaml: continuing ? state.yaml : undefined,
    });
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>shchn</h1>
        <span className="stats">
          {count(stats.entities, "entity", "entities")} · {count(stats.properties, "property", "properties")} ·{" "}
          {count(stats.relations, "relation", "relations")}
        </span>
        <span className={`phase phase-${state.paused !== undefined ? "paused" : state.phase}`} aria-live="polite">
          <span className="dot" aria-hidden="true" />
          {state.paused !== undefined ? "paused" : PHASE_LABEL[state.phase]}
          {state.status ? <span className="status"> · {state.status}</span> : null}
        </span>
        <span className="topbar-buttons">
          <button type="button" className="ghost" onClick={() => setSessionsOpen(true)}>
            Sessions
          </button>
          <button type="button" className="ghost" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
        </span>
      </header>

      <main className="layout">
        <InputPanel
          phase={state.phase}
          source={settings.source}
          onSource={(source) => updateSettings({ ...settings, source })}
          hasKey={keys.anthropic !== ""}
          hasModel={hasModel}
          wordsPerMinute={settings.wordsPerMinute}
          onWordsPerMinute={(wordsPerMinute) => updateSettings({ ...settings, wordsPerMinute })}
          speech={{
            serviceLabel: service.label,
            hasServiceKey: keys[settings.stt] !== "",
            microphoneId: settings.microphoneId,
            onMicrophoneId: (microphoneId) => updateSettings({ ...settings, microphoneId }),
            terms: settings.terms,
            onTerms: (terms) => updateSettings({ ...settings, terms }),
            paused: state.paused,
            onResume: () => void resume(),
          }}
          sessionTitle={state.session && hasModel ? sessionTitle(state.session) : undefined}
          openedCount={openedCount}
          onExample={(example) => setExpected({ name: example.expectedName, view: parseModelYaml(example.expected) })}
          onStart={begin}
          onStop={stop}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <section className="panel model-panel" aria-label="Model">
          <div className="panel-head">
            <div className="segmented" role="tablist" aria-label="Show the model as">
              {(["yaml", "diagram"] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  role="tab"
                  aria-selected={settings.modelView === view}
                  onClick={() => updateSettings({ ...settings, modelView: view })}
                >
                  {view === "yaml" ? "YAML" : "Diagram"}
                </button>
              ))}
            </div>
            <div className="actions">
              {!expected ? (
                <label className="ghost-button" title="Score the model against an expected one, like --expect">
                  <input
                    type="file"
                    accept=".yaml,.yml"
                    onChange={(event) => {
                      void compareWith(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  Compare…
                </label>
              ) : null}
              <button type="button" className="ghost" disabled={!hasModel} onClick={() => downloadText(state.yaml, "model.yaml", "application/yaml")}>
                Download YAML
              </button>
              <button
                type="button"
                className="ghost"
                disabled={!hasModel || state.phase !== "idle"}
                title="Start over with an empty model; this one stays in Sessions"
                onClick={newModel}
              >
                New
              </button>
            </div>
          </div>
          {expected ? <ScoreBar yaml={state.yaml} expected={expected} onRemove={() => setExpected(undefined)} /> : null}
          {compareProblem ? <p className="error compare-problem">{compareProblem}</p> : null}
          {settings.modelView === "diagram" ? (
            <Suspense fallback={<p className="hint diagram-empty">Loading the diagram…</p>}>
              <Diagram key={state.modelLoads} yaml={state.yaml} />
            </Suspense>
          ) : (
            <YamlView key={state.modelLoads} yaml={state.yaml} />
          )}
        </section>

        <Activity state={state} />
      </main>

      <SessionsDialog
        open={sessionsOpen}
        onClose={() => setSessionsOpen(false)}
        running={state.phase !== "idle"}
        current={state.session}
        savedCount={state.savedCount}
        onOpen={(meta) => void openSession(meta)}
        onCurrentChanged={(meta) => {
          sessionChanged(meta);
          if (!meta) saveLastSessionId("");
        }}
      />

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        keys={keys}
        onKey={updateKey}
        settings={settings}
        onSettings={updateSettings}
      />
    </div>
  );
}
