// The 44-byte header of a WAV file holding 16-bit mono PCM. Written first with
// a size of 0 and again with the real size when the audio ends, so a session's
// audio can be replayed later with `live --audio`.

export const WAV_HEADER_BYTES = 44;

export function wavHeader(dataBytes: number, sampleRate: number): Uint8Array {
  const header = new Uint8Array(WAV_HEADER_BYTES);
  const view = new DataView(header.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) header[offset + i] = value.charCodeAt(i);
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample frame
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  return header;
}

/** True when `header` describes the format wavHeader writes, so more audio can be appended. */
export function isPcm16Mono(header: Uint8Array, sampleRate: number): boolean {
  if (header.length < WAV_HEADER_BYTES) return false;
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const text = (offset: number) => String.fromCharCode(...header.subarray(offset, offset + 4));
  return (
    text(0) === "RIFF" &&
    text(8) === "WAVE" &&
    text(36) === "data" &&
    view.getUint16(20, true) === 1 &&
    view.getUint16(22, true) === 1 &&
    view.getUint32(24, true) === sampleRate &&
    view.getUint16(34, true) === 16
  );
}
