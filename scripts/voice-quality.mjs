/**
 * Reads whole episodes aloud with a real local voice and checks the result.
 *
 *   pnpm test:voice <folder holding piper/ and voice.onnx>
 *
 * Unit tests cover the checks with synthetic speech. This proves the limits
 * suit a real voice: finished episodes pass, and the same speech with its
 * ending removed does not.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const folder = process.argv[2];
if (!folder) throw new Error("Usage: pnpm test:voice <folder holding piper/ and voice.onnx>");
const voicePath = path.resolve(folder, "voice.onnx");
process.env.COVEN_PIPER_BIN ??= path.resolve(folder, "piper/piper");
for (const file of [voicePath, process.env.COVEN_PIPER_BIN]) {
  if (!existsSync(file)) throw new Error(`Missing ${file}. Run scripts/fetch-test-voice.sh first.`);
}
const media = await mkdtemp(path.join(tmpdir(), "research-voice-"));
process.env.COVEN_RESEARCH_MEDIA_DIR = media;

const { runPiper } = await import("@opencoven/research-host/lib/voice/local-tts-server");
const { draftPodcastContent } = await import("../src/lib/server/research-generations.ts");
const { createPodcastMediaJobDefinition } = await import("../src/lib/server/research-podcast-pipeline.ts");
const { readResearchGenerationMediaBytes } = await import("../src/lib/server/research-media-store.ts");
const { parsePcmWav, pcmWav } = await import("../src/lib/server/research-pcm-wav.ts");
const { measureSpeech, speechProblem, SPEECH_LIMITS, turnsMissingWords } = await import("../src/lib/server/research-speech-quality.ts");

const markdown = `# Local speech engines

## Executive summary

- Latency fell from about 900 milliseconds to 310 milliseconds when the model stayed warm.
- The improvement held across every machine we tested, including the oldest laptop.

## Pacing

- Listeners followed short turns with clear pauses better than long lists read in one breath.
- Dr. Alvarez's group measured 4–9× fewer replays at 150 words per minute.

## Open questions

- Whether a cloned voice keeps its clarity on technical terms like OAuth, WebSocket and p99 latency.
`;

/** Words a minute a listener can follow, counting pauses. */
const PACE = { slowest: 110, fastest: 210 };
const failures = [];
const spoken = [];

async function readEpisode(style) {
  const draft = draftPodcastContent({
    mission: { id: "voice-check", title: "## Local speech engines" },
    artifact: { key: "findings", title: "Findings" },
    markdown,
  }, "brief", style);
  const { content } = await createPodcastMediaJobDefinition({
    familiarId: "voice-check",
    generationId: style,
    script: draft.script,
    renderConfig: { provider: "local", voice: "test-voice", length: "brief" },
  }, {
    synthesize: async (text, _provider, voice, signal) => {
      const bytes = await runPiper(voicePath, text, signal);
      spoken.push({ text, bytes });
      return { bytes, voice };
    },
  }).run({
    reportStage: async () => {},
    signal: new AbortController().signal,
    isCancellationRequested: () => false,
  });
  const measured = measureSpeech(await readResearchGenerationMediaBytes("voice-check", style, "podcast.wav"));
  const words = draft.script.map(({ text }) => text).join(" ").split(/\s+/).length;
  const pace = Math.round(words / (measured.durationMs / 60_000));
  console.log(`${style.padEnd(10)} ${draft.script.length} turns, ${(content.audio.durationMs / 1_000).toFixed(1)} s, ` +
    `${pace} words/min, level ${measured.levelDb.toFixed(1)} dB, peak ${measured.peakDb.toFixed(1)} dB, ` +
    `longest pause ${measured.longestGapMs} ms, closing pause ${measured.tailMs} ms`);
  if (pace < PACE.slowest || pace > PACE.fastest) {
    failures.push(`${style}: ${pace} words a minute is outside ${PACE.slowest} to ${PACE.fastest}`);
  }
}

/** Speech stopped at `share` of its length, as a dropped connection leaves it. */
function cutAt(bytes, share) {
  const wav = parsePcmWav(bytes);
  const length = Math.floor((wav.dataLength * share) / wav.blockAlign) * wav.blockAlign;
  return pcmWav(wav.bytes.slice(wav.dataOffset, wav.dataOffset + length), wav);
}

try {
  await Promise.all(["breakdown", "debate", "interview", "recap"].map(readEpisode));
  // Dropped halfway, every long turn must be caught: mid-word by its ending,
  // or in a pause by how it outruns the rest of the script.
  const long = spoken.filter(({ text }) => text.length >= SPEECH_LIMITS.minCharactersForRate);
  const missed = long.filter(({ text, bytes }, index) => {
    const cut = cutAt(bytes, 0.5);
    if (speechProblem(measureSpeech(cut), text, { local: true })) return false;
    return !turnsMissingWords(long.with(index, { text, bytes: cut })).includes(index);
  });
  console.log(`cut-off speech caught in ${long.length - missed.length} of ${long.length} turns`);
  assert.deepEqual(missed.map(({ text }) => text), [], "turns cut in half passed the check");
  assert.deepEqual(failures, []);
} finally {
  await rm(media, { recursive: true, force: true });
}
