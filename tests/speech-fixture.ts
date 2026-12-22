/**
 * Synthetic speech for render tests: a tone that starts after a short lead,
 * runs for a believable time for its text, and settles into quiet. Each fault a
 * voice engine can produce is one option away.
 */
export type SpeechFixture = {
  sampleRate?: number;
  /** Defaults to the time a voice takes to read `text`. */
  speechMs?: number;
  leadMs?: number;
  tailMs?: number;
  amplitude?: number;
  /** Silence inserted halfway through the speech. */
  gapMs?: number;
};

export function speechPcm(text: string, options: SpeechFixture = {}): Uint8Array {
  const { sampleRate = 8_000, leadMs = 50, tailMs = 100, amplitude = 3_000, gapMs = 0 } = options;
  const speechMs = options.speechMs ?? Math.max(600, (text.length / 16) * 1_000);
  const frames = (ms: number) => Math.round((ms * sampleRate) / 1_000);
  const tone = (ms: number) => Array.from({ length: frames(ms) }, (_, index) =>
    // A square wave: every sample is audible, so measured lengths are exact.
    Math.floor((index * 440) / sampleRate) % 2 === 0 ? amplitude : -amplitude);
  const quiet = (ms: number) => new Array<number>(frames(ms)).fill(0);
  const samples = [
    ...quiet(leadMs), ...tone(speechMs / 2), ...quiet(gapMs), ...tone(speechMs / 2), ...quiet(tailMs),
  ];
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => view.setInt16(index * 2, sample, true));
  return bytes;
}
