import { SAMPLE_RATE } from "../core/input/stt/types";
import { WAV_HEADER_BYTES, isPcm16Mono, wavHeader } from "../core/input/wav";
import { SESSION_FILES, type SessionMeta, describeModel, saveMeta, sessionDirectory, writeFile } from "./sessionStore";

// Saves a running session from the worker, as the command line does on disk:
// model.yaml after every change (replaced in one step), the edit log and the
// audio appended as they come, the transcript at the end. Continuing a saved
// session adds to its files. Works in a hidden tab, because the worker does it.

const AUDIO_HEADER_EVERY_MS = 2000;

/** Appends to a file through a synchronous handle (workers only), the fast way to add many small pieces. */
class AppendFile {
  private size: number;

  constructor(private readonly handle: FileSystemSyncAccessHandle) {
    this.size = handle.getSize();
  }

  static async open(dir: FileSystemDirectoryHandle, name: string): Promise<AppendFile> {
    const file = await dir.getFileHandle(name, { create: true });
    return new AppendFile(await file.createSyncAccessHandle());
  }

  get bytes(): number {
    return this.size;
  }

  append(data: Uint8Array): void {
    this.size += this.handle.write(data, { at: this.size });
  }

  writeAt(data: Uint8Array, at: number): void {
    this.handle.write(data, { at });
  }

  read(bytes: number): Uint8Array {
    const buffer = new Uint8Array(bytes);
    this.handle.read(buffer, { at: 0 });
    return buffer;
  }

  truncate(): void {
    this.handle.truncate(0);
    this.size = 0;
  }

  flush(): void {
    this.handle.flush();
  }

  close(): void {
    this.handle.flush();
    this.handle.close();
  }
}

/** model.audio.wav: 16-bit mono PCM, its header updated every few seconds so an interrupted session leaves a playable file. */
class AudioFile {
  private lastHeaderAt = Date.now();

  private constructor(private readonly file: AppendFile) {}

  /** Undefined when the file holds audio in another format, which can't be added to. */
  static async open(dir: FileSystemDirectoryHandle): Promise<AudioFile | undefined> {
    const file = await AppendFile.open(dir, SESSION_FILES.audio);
    if (file.bytes === 0) {
      file.append(wavHeader(0, SAMPLE_RATE));
    } else if (file.bytes < WAV_HEADER_BYTES || !isPcm16Mono(file.read(WAV_HEADER_BYTES), SAMPLE_RATE)) {
      file.close();
      return undefined;
    }
    return new AudioFile(file);
  }

  append(frame: Uint8Array): void {
    this.file.append(frame);
    if (Date.now() - this.lastHeaderAt >= AUDIO_HEADER_EVERY_MS) this.writeHeader();
  }

  close(): void {
    this.writeHeader();
    this.file.close();
  }

  private writeHeader(): void {
    this.lastHeaderAt = Date.now();
    this.file.writeAt(wavHeader(this.file.bytes - WAV_HEADER_BYTES, SAMPLE_RATE), 0);
    this.file.flush();
  }
}

export class SessionWriter {
  private readonly encoder = new TextEncoder();
  /** The model waiting to be written, if a write is already under way. */
  private pendingYaml: string | undefined;
  private writing: Promise<void> = Promise.resolve();
  private writingModel = false;
  private closed = false;

  private constructor(
    private readonly dir: FileSystemDirectoryHandle,
    private meta: SessionMeta,
    private readonly log: AppendFile,
    private readonly audio: AudioFile | undefined,
    private readonly earlierTranscript: string,
    /** Something went wrong saving; reported once. */
    private readonly onProblem: (message: string) => void,
  ) {}

  /** Opens the session's folder (creating it), ready to save. `keepAudio` saves the audio as well. */
  static async open(meta: SessionMeta, keepAudio: boolean, onProblem: (message: string) => void): Promise<SessionWriter> {
    const dir = await sessionDirectory(meta.id, true);
    const log = await AppendFile.open(dir, SESSION_FILES.log);
    let audio: AudioFile | undefined;
    if (keepAudio) {
      audio = await AudioFile.open(dir);
      if (!audio) onProblem("this session's audio file has another format, so the new audio isn't saved");
    }
    let earlierTranscript = "";
    try {
      earlierTranscript = await (await (await dir.getFileHandle(SESSION_FILES.transcript)).getFile()).text();
    } catch {
      // a new session, or one without a transcript
    }
    const writer = new SessionWriter(dir, { ...meta, updatedAt: new Date().toISOString() }, log, audio, earlierTranscript, onProblem);
    await saveMeta(writer.meta);
    return writer;
  }

  get sessionMeta(): SessionMeta {
    return this.meta;
  }

  /** The model changed. Writes run one at a time; bursts collapse into the latest model. */
  saveModel(yaml: string): void {
    if (this.closed) return;
    this.pendingYaml = yaml;
    if (this.writingModel) return;
    this.writingModel = true;
    this.writing = this.writing.then(async () => {
      while (this.pendingYaml !== undefined) {
        const next = this.pendingYaml;
        this.pendingYaml = undefined;
        try {
          await writeFile(this.dir, SESSION_FILES.model, next);
          this.meta = { ...this.meta, ...describeModel(next), updatedAt: new Date().toISOString() };
          await saveMeta(this.meta);
        } catch (error) {
          this.onProblem(`couldn't save the model: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      this.writingModel = false;
    });
  }

  /** One record of the edit log (the `.ops.jsonl` format). */
  appendLog(record: Record<string, unknown>): void {
    if (this.closed) return;
    this.log.append(this.encoder.encode(`${JSON.stringify(record)}\n`));
  }

  appendAudio(frame: Uint8Array): void {
    if (!this.closed) this.audio?.append(frame);
  }

  /** Finishes the files. `transcript` is what this run heard; it's added to what earlier runs heard. */
  async close(transcript: string | undefined, finalYaml: string): Promise<SessionMeta> {
    this.saveModel(finalYaml);
    this.closed = true;
    await this.writing;
    this.log.close();
    this.audio?.close();
    if (transcript?.trim()) {
      const earlier = this.earlierTranscript.trimEnd();
      await writeFile(this.dir, SESSION_FILES.transcript, earlier ? `${earlier}\n\n${transcript.trim()}\n` : `${transcript.trim()}\n`);
    }
    this.meta = { ...this.meta, updatedAt: new Date().toISOString() };
    await saveMeta(this.meta);
    return this.meta;
  }
}
