/**
 * Speech quality for every spoken render.
 *
 * A voice engine can return a playable file whose speech is wrong: silent, cut
 * short, distorted, or stuck in dead air. Nothing downstream can hear that, so
 * each turn is measured here before it may join an episode, and the finished
 * track is measured again before it is published. A render that fails is an
 * error the person can read and retry, never a finished episode with words
 * missing.
 *
 * Limits come from measured speech: local voices read 15 to 20 characters a
 * second and end more than 300 ms after their last word. They sit well outside
 * that range so an ordinary reading never trips them.
 */
import { parsePcmWav, pcmWav, type PcmWav } from "./research-pcm-wav.ts";

/** 16-bit amplitude below which a sample counts as silence (about -44 dBFS). */
export const SILENCE_AMPLITUDE = 200;

export const SPEECH_LIMITS = {
  /** Faster than anyone speaks, so words must be missing. */
  maxCharactersPerSecond: 30,
  /** Slower than any reading, so the engine stalled or repeated itself. */
  minCharactersPerSecond: 3,
  /** Shorter turns ("Good.") have no meaningful reading speed. */
  minCharactersForRate: 40,
  /** Longest pause inside one turn, and between turns in a finished track. */
  maxGapMs: 2_500,
  /** Share of samples at full scale before speech sounds distorted. */
  maxClippedShare: 0.001,
  /** Speech this close to its own average level at the last sample was cut. */
  abruptEndingDb: 12,
  /** Local voices always settle for longer than this; a dropped file does not. */
  localTailMs: 60,
  /** This much faster than the voice's own usual pace means missing words. */
  maxPaceRatio: 1.6,
  /** Turns needed before a usual pace means anything. */
  minTurnsForPace: 4,
  /** Quiet after the last word of a finished track. */
  minClosingMs: 400,
} as const;

/** Loudness every turn is brought to, so speakers match. */
const TARGET_LEVEL_DB = -20;
/** Headroom that keeps encoders from distorting the loudest syllable. */
const PEAK_CEILING_DB = -1;
/** Quiet a turn always keeps after its last word, so nobody is talked over. */
export const TURN_PAUSE_MS = 450;
/** Quiet after the last word of an episode or video. */
export const CLOSING_PAUSE_MS = 900;

export type SpeechMeasurement = {
  durationMs: number;
  /** First audible sample to last, or 0 for a silent file. */
  speechMs: number;
  tailMs: number;
  longestGapMs: number;
  levelDb: number;
  peakDb: number;
  clippedShare: number;
  endsAbruptly: boolean;
};

const decibels = (amplitude: number) => 20 * Math.log10(Math.max(1, amplitude) / 32_768);

function samplesOf(wav: PcmWav): Int16Array {
  if (wav.bitsPerSample !== 16) throw new Error("TTS returned audio that is not 16-bit");
  const count = Math.floor(wav.dataLength / 2);
  const view = new DataView(wav.bytes.buffer, wav.bytes.byteOffset + wav.dataOffset, wav.dataLength);
  const samples = new Int16Array(count);
  for (let index = 0; index < count; index += 1) samples[index] = view.getInt16(index * 2, true);
  return samples;
}

function level(samples: Int16Array, start: number, end: number): number {
  let sum = 0;
  for (let index = start; index < end; index += 1) sum += samples[index] ** 2;
  return decibels(Math.sqrt(sum / Math.max(1, end - start)));
}

export function measureSpeech(bytes: Uint8Array): SpeechMeasurement {
  const wav = parsePcmWav(bytes);
  const samples = samplesOf(wav);
  const perMs = (wav.sampleRate * wav.channels) / 1_000;
  let first = -1;
  let last = -1;
  let longestGap = 0;
  let peak = 0;
  let clipped = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const amplitude = Math.abs(samples[index]);
    if (amplitude > peak) peak = amplitude;
    if (amplitude >= 32_760) clipped += 1;
    if (amplitude <= SILENCE_AMPLITUDE) continue;
    if (first < 0) first = index;
    else longestGap = Math.max(longestGap, index - last);
    last = index;
  }
  const audible = first >= 0;
  const levelDb = audible ? level(samples, first, last + 1) : decibels(0);
  const window = Math.min(samples.length, Math.round(10 * perMs));
  return {
    durationMs: Math.round(samples.length / perMs),
    speechMs: audible ? Math.round((last + 1 - first) / perMs) : 0,
    tailMs: Math.round((samples.length - 1 - last) / perMs),
    longestGapMs: Math.round(longestGap / perMs),
    levelDb,
    peakDb: decibels(peak),
    clippedShare: clipped / Math.max(1, samples.length),
    endsAbruptly:
      audible &&
      level(samples, samples.length - window, samples.length) > levelDb - SPEECH_LIMITS.abruptEndingDb,
  };
}

/** What is wrong with one spoken turn, in words a person can act on. */
export function speechProblem(
  measured: SpeechMeasurement,
  text: string,
  { speed = 1, local = false }: { speed?: number; local?: boolean } = {},
): string | null {
  if (measured.speechMs === 0) return "the voice returned silence";
  if (measured.endsAbruptly || (local && measured.tailMs < SPEECH_LIMITS.localTailMs)) return "the voice was cut off before it finished";
  if (measured.clippedShare > SPEECH_LIMITS.maxClippedShare) return "the voice is distorted";
  if (measured.longestGapMs > SPEECH_LIMITS.maxGapMs) return "the voice stopped partway through";
  if (text.length >= SPEECH_LIMITS.minCharactersForRate) {
    const rate = text.length / (measured.speechMs / 1_000) / speed;
    if (rate > SPEECH_LIMITS.maxCharactersPerSecond) return "words are missing from the reading";
    if (rate < SPEECH_LIMITS.minCharactersPerSecond) return "the voice stalled or repeated itself";
  }
  return null;
}

/**
 * Turns read far faster than the rest of the same script. Speech that stops in
 * a natural pause ends cleanly, so only its pace shows that words are missing.
 */
export function turnsMissingWords(turns: readonly { text: string; bytes: Uint8Array }[]): number[] {
  const paced = turns.flatMap(({ text, bytes }, index) => {
    const { speechMs } = measureSpeech(bytes);
    return text.length >= SPEECH_LIMITS.minCharactersForRate && speechMs > 0
      ? [{ index, rate: text.length / speechMs }]
      : [];
  });
  if (paced.length < SPEECH_LIMITS.minTurnsForPace) return [];
  const usual = paced.map(({ rate }) => rate).sort((a, b) => a - b)[Math.floor((paced.length - 1) / 2)];
  return paced.filter(({ rate }) => rate > usual * SPEECH_LIMITS.maxPaceRatio).map(({ index }) => index);
}

/**
 * Brings a turn to the shared loudness and gives it at least `pauseMs` of
 * quiet after its last word. Speech is never shortened.
 */
export function masterSpeech(bytes: Uint8Array, pauseMs = TURN_PAUSE_MS): Uint8Array {
  const wav = parsePcmWav(bytes);
  const measured = measureSpeech(bytes);
  if (measured.speechMs === 0) return bytes;
  const gain = 10 ** (Math.min(
    TARGET_LEVEL_DB - measured.levelDb,
    PEAK_CEILING_DB - measured.peakDb,
  ) / 20);
  const samples = samplesOf(wav);
  const missingFrames = Math.max(
    0,
    Math.round(((pauseMs - measured.tailMs) * wav.sampleRate) / 1_000),
  );
  const data = new Uint8Array(samples.length * 2 + missingFrames * wav.blockAlign);
  const view = new DataView(data.buffer);
  samples.forEach((sample, index) => view.setInt16(index * 2, Math.round(sample * gain), true));
  return pcmWav(data, wav);
}

/** The last gate before publishing: the finished track, start to end. */
export function assertFinishedNarration(bytes: Uint8Array): void {
  const measured = measureSpeech(bytes);
  const problem =
    measured.speechMs === 0 ? "the finished audio is silent"
    : measured.tailMs < SPEECH_LIMITS.minClosingMs ? "the finished audio ends before the last word settles"
    : measured.longestGapMs > SPEECH_LIMITS.maxGapMs ? "the finished audio has a long silence"
    : measured.clippedShare > SPEECH_LIMITS.maxClippedShare ? "the finished audio is distorted"
    : null;
  if (problem) throw new Error(`Quality check failed: ${problem}. Render it again.`);
}

/** Tries for one turn before the render stops. A second reading usually lands. */
const SPEECH_ATTEMPTS = 2;

/**
 * Synthesizes one turn, checks it, and masters it. `attempt` lets a pinned seed
 * move on, since repeating the same seed would repeat the same fault.
 */
export async function speakChecked<T extends { bytes: Uint8Array }>(
  text: string,
  synthesize: (attempt: number) => Promise<T>,
  options: { speed?: number; local?: boolean; trim?: (bytes: Uint8Array) => Uint8Array; pauseMs?: number } = {},
): Promise<T> {
  let problem: string | null = null;
  for (let attempt = 0; attempt < SPEECH_ATTEMPTS; attempt += 1) {
    const spoken = await synthesize(attempt);
    problem = speechProblem(measureSpeech(spoken.bytes), text, options);
    if (!problem) {
      const trimmed = options.trim ? options.trim(spoken.bytes) : spoken.bytes;
      return { ...spoken, bytes: masterSpeech(trimmed, options.pauseMs) };
    }
  }
  throw new Error(`quality check failed: ${problem}. Render it again or choose another voice.`);
}
