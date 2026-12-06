import Anthropic from "@anthropic-ai/sdk";
import { createSttProvider } from "../core/input/stt";
import { ModelStore } from "../core/model/store";
import { parseModelYaml, toYaml } from "../core/model/yaml";
import { describeBatch, snippet, summarize } from "../core/report";
import { type AudioSource, type LiveInput, type Reporter, type SessionInput, describeError, runSession } from "../core/session";
import { MicrophoneAudio, RecordingAudio } from "./audioSources";
import type { FromWorker, LiveRequest, StartRequest, ToWorker } from "./protocol";
import { SessionWriter } from "./sessionWriter";

// Runs one session off the page's main thread. Chrome slows timers in a hidden
// tab to once a second or less; a dedicated worker's timers keep their pace, so
// batching and the review pass keep working while you look at another window.
// Microphone frames come straight from the audio worklet through a port, so they
// don't wait for the page either. The worker also saves the session in the
// browser's storage as it runs. The page starts a new worker for each session.

interface WorkerScope {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
}

const scope = self as unknown as WorkerScope;
const post = (message: FromWorker) => scope.postMessage(message);
const KEY_HINT = "Check the Anthropic API key in Settings.";

let stop: AbortController | undefined;
let microphone: MicrophoneAudio | undefined;

scope.onmessage = ({ data }) => {
  switch (data.type) {
    case "start":
      if (!stop) void run(data);
      return;
    case "stop":
      stop?.abort();
      return;
    case "resume":
      microphone?.supply(data.frames);
      return;
    case "microphone-lost":
      if (!microphone) return;
      post({ type: "warn", message: "the microphone was disconnected; finishing what was said" });
      microphone.lost();
      return;
  }
};

function liveInput(request: LiveRequest): LiveInput {
  const name = request.stt === "deepgram" ? "Deepgram" : "Soniox";
  const stt = createSttProvider(request.stt, request.sttKey, `Check the ${name} key and the languages in Settings, and the network.`);
  const common = { type: "live" as const, stt, languages: request.languages, terms: request.terms };
  const { audio } = request;
  if (audio.kind === "recording") {
    return { ...common, audio: new RecordingAudio(`the recording ${audio.name}`, new Uint8Array(audio.pcm)), pauseAfterSeconds: 0 };
  }
  const source = new MicrophoneAudio(audio.label, audio.frames, () => post({ type: "microphone-off" }));
  microphone = source;
  return {
    ...common,
    audio: source,
    pauseAfterSeconds: request.pauseAfterSeconds,
    // Start was the go-ahead; after a pause for silence, wait for Resume.
    waitForSpeaker(reason, signal) {
      if (reason === "start") return Promise.resolve(!signal.aborted);
      post({ type: "paused", seconds: request.pauseAfterSeconds });
      return source.waitForPort(signal);
    },
  };
}

/** Every frame also goes to `save`. */
function recorded(audio: AudioSource, save: (frame: Uint8Array) => void): AudioSource {
  return {
    description: audio.description,
    microphone: audio.microphone,
    advice: (problem, speed) => audio.advice(problem, speed),
    start: (sampleRate, onFrame) =>
      audio.start(sampleRate, (frame) => {
        onFrame(frame);
        save(frame);
      }),
  };
}

async function openWriter(request: StartRequest): Promise<SessionWriter | undefined> {
  if (!request.save) return undefined;
  let reported = false;
  const problem = (message: string) => {
    if (reported) return;
    reported = true;
    post({ type: "warn", message: `saving: ${message}` });
  };
  try {
    const writer = await SessionWriter.open(request.save.meta, request.save.keepAudio, problem);
    post({ type: "saved", meta: writer.sessionMeta });
    return writer;
  } catch (error) {
    problem(`couldn't save this session in the browser (${error instanceof Error ? error.message : String(error)}); download the results when it ends`);
    return undefined;
  }
}

async function run(request: StartRequest): Promise<void> {
  stop = new AbortController();
  const store = request.resumeYaml ? ModelStore.fromView(parseModelYaml(request.resumeYaml)) : new ModelStore();
  const writer = await openWriter(request);
  let input: SessionInput = request.input.type === "live" ? liveInput(request.input) : request.input;
  if (input.type === "live" && writer && request.save?.keepAudio) {
    input = { ...input, audio: recorded(input.audio, (frame) => writer.appendAudio(frame)) };
  }

  // Edits stream in one by one; send (and save) the model once per burst.
  let scheduled = false;
  const publish = () => {
    scheduled = false;
    const yaml = toYaml(store.view());
    post({ type: "model", yaml, stats: store.stats() });
    writer?.saveModel(yaml);
  };
  publish();
  const finish = async (transcript: string | undefined) => {
    if (!writer) return;
    try {
      post({ type: "saved", meta: await writer.close(transcript, toYaml(store.view())) });
    } catch (error) {
      post({ type: "warn", message: `saving: couldn't finish the files (${error instanceof Error ? error.message : String(error)})` });
    }
  };

  const reporter: Reporter = {
    changes: (lines, fromReview) => post({ type: "changes", lines, fromReview }),
    batchStart: (batch) =>
      post({
        type: "status",
        text: batch.kind === "review" ? "reviewing the whole transcript…" : `extracting: ${snippet(batch.text)}`,
      }),
    batchEnd: (batch) => post({ type: "batch", text: describeBatch(batch) }),
    heard: (text) => post({ type: "heard", text }),
    info: (message) => post({ type: "info", message }),
    warn: (message) => post({ type: "warn", message }),
  };

  try {
    const result = await runSession({
      input,
      store,
      // A worker isn't detected as a browser, but the flag also sends the header that allows direct calls.
      client: new Anthropic({ apiKey: request.apiKey, dangerouslyAllowBrowser: true }),
      claude: request.claude,
      review: request.review,
      reporter,
      onModelChange() {
        if (scheduled) return;
        scheduled = true;
        setTimeout(publish, 0);
      },
      onLogRecord: (record) => writer?.appendLog(record),
      signal: stop.signal,
      hints: { auth: KEY_HINT },
    });
    publish();
    const spoken = input.type === "live" || input.type === "replay";
    await finish(spoken ? result.transcript : undefined);
    post({
      type: "done",
      summary: summarize(result.batches, store, request.claude),
      transcript: input.type === "live" ? result.transcript : undefined,
    });
  } catch (error) {
    publish();
    await finish(undefined);
    post({ type: "failed", message: describeError(error, KEY_HINT) });
  }
}
