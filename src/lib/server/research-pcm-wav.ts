/** Reading and writing plain PCM WAV files, shared by every spoken render. */
export type PcmWav = {
  bytes: Uint8Array;
  dataOffset: number;
  dataLength: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  byteRate: number;
  blockAlign: number;
};

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

export function parsePcmWav(bytes: Uint8Array): PcmWav {
  if (bytes.length < 44 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WAVE") {
    throw new Error("TTS returned a non-PCM WAV file");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format: { channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number } | null = null;
  let dataOffset = -1;
  let dataLength = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const chunkLength = view.getUint32(offset + 4, true);
    const chunkEnd = offset + 8 + chunkLength;
    if (chunkEnd > bytes.length) throw new Error("TTS returned a truncated WAV file");
    if (ascii(bytes, offset, 4) === "fmt " && chunkLength >= 16) {
      format = {
        channels: view.getUint16(offset + 10, true),
        sampleRate: view.getUint32(offset + 12, true),
        byteRate: view.getUint32(offset + 16, true),
        blockAlign: view.getUint16(offset + 20, true),
        bitsPerSample: view.getUint16(offset + 22, true),
      };
      if (view.getUint16(offset + 8, true) !== 1) throw new Error("TTS returned a non-PCM WAV file");
    }
    if (ascii(bytes, offset, 4) === "data") {
      dataOffset = offset + 8;
      dataLength = chunkLength;
    }
    offset = chunkEnd + (chunkLength % 2);
  }
  if (!format || dataOffset < 0) throw new Error("TTS returned an incomplete WAV file");
  return { bytes, dataOffset, dataLength, ...format };
}

/** Wraps PCM samples in a WAV header with the given format. */
export function pcmWav(
  data: Uint8Array,
  format: Pick<PcmWav, "channels" | "sampleRate" | "bitsPerSample">,
): Uint8Array {
  const { channels, sampleRate, bitsPerSample } = format;
  const blockAlign = (channels * bitsPerSample) / 8;
  const bytes = new Uint8Array(44 + data.length);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) =>
    [...value].forEach((char, index) => (bytes[offset + index] = char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  text(36, "data");
  view.setUint32(40, data.length, true);
  bytes.set(data, 44);
  return bytes;
}
