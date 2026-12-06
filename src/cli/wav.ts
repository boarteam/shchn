import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { wavHeader } from "../core/input/wav";

// Writes 16-bit mono PCM to a WAV file as it arrives (--save-audio), so a
// session's audio can be replayed later with `live --audio`.

function header(dataBytes: number, sampleRate: number): Buffer {
  return Buffer.from(wavHeader(dataBytes, sampleRate));
}

export class WavWriter {
  private readonly fd: number;
  private bytes = 0;
  private closed = false;

  constructor(
    readonly path: string,
    private readonly sampleRate: number,
  ) {
    mkdirSync(dirname(path), { recursive: true });
    this.fd = openSync(path, "w");
    writeSync(this.fd, header(0, sampleRate));
  }

  write(pcm: Buffer): void {
    if (this.closed) return; // ffmpeg can flush a last frame after the session closed the file
    writeSync(this.fd, pcm);
    this.bytes += pcm.length;
  }

  /** Fills in the sizes the header needs and closes the file. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    writeSync(this.fd, header(this.bytes, this.sampleRate), 0, 44, 0);
    closeSync(this.fd);
  }
}
