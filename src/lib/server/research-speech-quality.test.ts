import assert from "node:assert/strict";
import { test } from "node:test";

import { speechPcm, type SpeechFixture } from "../../../tests/speech-fixture.ts";
import { pcmWav } from "./research-pcm-wav.ts";
import {
  assertFinishedNarration,
  CLOSING_PAUSE_MS,
  masterSpeech,
  measureSpeech,
  speakChecked,
  speechProblem,
  turnsMissingWords,
  TURN_PAUSE_MS,
} from "./research-speech-quality.ts";

const LINE = "Latency fell from nine hundred milliseconds to three hundred when the model stayed warm.";
const speech = (options: SpeechFixture = {}, text = LINE) =>
  pcmWav(speechPcm(text, options), { channels: 1, sampleRate: options.sampleRate ?? 8_000, bitsPerSample: 16 });
const problem = (options: SpeechFixture, text = LINE, reading?: { speed?: number; local?: boolean }) =>
  speechProblem(measureSpeech(speech(options, text)), text, reading);

test("an ordinary reading passes, fast or slow", () => {
  assert.equal(problem({}), null);
  // The fastest and slowest readings measured from real voices.
  assert.equal(problem({ speechMs: (LINE.length / 20) * 1_000 }), null);
  assert.equal(problem({ speechMs: (LINE.length / 9) * 1_000 }), null);
  assert.equal(problem({ speechMs: 300 }, "Good."), null, "a one-word turn has no reading speed");
});

test("each way a voice can fail is named", () => {
  assert.match(problem({ amplitude: 0 })!, /silence/);
  assert.match(problem({ tailMs: 0 })!, /cut off/);
  assert.match(problem({ amplitude: 32_767 })!, /distorted/);
  assert.match(problem({ gapMs: 3_000 })!, /stopped partway/);
  assert.match(problem({ speechMs: 1_500 })!, /words are missing/);
  assert.match(problem({ speechMs: 60_000 })!, /stalled/);
});

test("a chosen speaking speed moves the reading-speed limits with it", () => {
  const fast = { speechMs: (LINE.length / 40) * 1_000 };
  assert.match(problem(fast)!, /words are missing/);
  assert.equal(problem(fast, LINE, { speed: 2 }), null);
});

test("a local voice must settle before its file ends", () => {
  // Quiet enough at the end to pass on level alone, as a word trailing off does.
  assert.equal(problem({ tailMs: 30 }), null);
  assert.match(problem({ tailMs: 30 }, LINE, { local: true })!, /cut off/);
});

test("speech dropped in a natural pause is caught by its pace", () => {
  const turn = (speechMs: number) => ({ text: LINE, bytes: speech({ speechMs }) });
  const usual = (LINE.length / 16) * 1_000;
  const steady = [usual, usual * 1.2, usual * 0.8, usual * 1.1].map(turn);
  assert.deepEqual(turnsMissingWords(steady), []);
  assert.deepEqual(turnsMissingWords([...steady, turn(usual / 2)]), [4]);
  assert.deepEqual(turnsMissingWords([turn(usual), turn(usual / 2)]), [], "two turns set no usual pace");
});

test("mastering evens out loudness, keeps headroom, and never drops speech", () => {
  const quiet = measureSpeech(masterSpeech(speech({ amplitude: 600 })));
  const loud = measureSpeech(masterSpeech(speech({ amplitude: 20_000 })));
  assert.ok(Math.abs(quiet.levelDb - loud.levelDb) < 0.5, `${quiet.levelDb} vs ${loud.levelDb}`);
  assert.ok(loud.peakDb <= -1 + 0.01);
  assert.equal(loud.speechMs, measureSpeech(speech({ amplitude: 20_000 })).speechMs);
});

test("mastering leaves every turn room to breathe", () => {
  assert.equal(measureSpeech(masterSpeech(speech({ tailMs: 20 }))).tailMs, TURN_PAUSE_MS);
  assert.equal(measureSpeech(masterSpeech(speech(), CLOSING_PAUSE_MS)).tailMs, CLOSING_PAUSE_MS);
  assert.equal(measureSpeech(masterSpeech(speech({ tailMs: 700 }))).tailMs, 700, "longer pauses stay");
});

test("a bad reading is tried once more, then stops the render", async () => {
  const attempts: number[] = [];
  const recovered = await speakChecked(LINE, async (attempt) => {
    attempts.push(attempt);
    return { bytes: speech(attempt === 0 ? { tailMs: 0 } : {}), voice: "amy" };
  });
  assert.deepEqual(attempts, [0, 1]);
  assert.equal(recovered.voice, "amy");

  let calls = 0;
  await assert.rejects(
    speakChecked(LINE, async () => { calls += 1; return { bytes: speech({ tailMs: 0 }) }; }),
    /quality check failed: the voice was cut off before it finished/,
  );
  assert.equal(calls, 2);
});

test("a finished track must end after its last word and hold no dead air", () => {
  assert.doesNotThrow(() => assertFinishedNarration(masterSpeech(speech(), CLOSING_PAUSE_MS)));
  assert.throws(() => assertFinishedNarration(speech({ tailMs: 100 })), /ends before the last word/);
  assert.throws(() => assertFinishedNarration(speech({ tailMs: 900, gapMs: 4_000 })), /long silence/);
  assert.throws(() => assertFinishedNarration(speech({ amplitude: 0 })), /silent/);
});
