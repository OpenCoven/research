import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanRunName, runChoices } from "./research-run-names.ts";

test("a run name drops markdown marks so the picker reads as plain words", () => {
  assert.equal(
    cleanRunName("## Deep Research Prompt: Inferring Unrevealed User Preferences for `USER.md` …"),
    "Deep Research Prompt: Inferring Unrevealed User Preferences for USER.md …",
  );
  assert.equal(cleanRunName("  **Bold**  __title__ "), "Bold title");
  assert.equal(cleanRunName("# "), "Untitled run");
  assert.equal(cleanRunName(""), "Untitled run");
  assert.equal(cleanRunName("C# patterns"), "C# patterns");
});

test("runs that share a name are told apart by the day they started", () => {
  const choices = runChoices([
    { id: "a", title: "## Same", createdAt: "2026-12-09T15:00:00.000Z", updatedAt: "2026-12-09T15:00:00.000Z" },
    { id: "b", title: "Other", createdAt: "2026-12-10T15:00:00.000Z", updatedAt: "2026-12-10T15:00:00.000Z" },
    { id: "c", title: "Same", createdAt: "2026-12-12T15:00:00.000Z", updatedAt: "2026-12-12T15:00:00.000Z" },
  ]);
  assert.deepEqual(choices, [
    { id: "a", label: "Same · Dec 9" },
    { id: "b", label: "Other" },
    { id: "c", label: "Same · Dec 12" },
  ]);
});

test("runs that share a name and a day still get distinct labels", () => {
  const choices = runChoices([
    { id: "a", title: "Same", createdAt: "2026-12-09T10:00:00.000Z", updatedAt: "2026-12-09T10:00:00.000Z" },
    { id: "b", title: "Same", createdAt: "2026-12-09T16:00:00.000Z", updatedAt: "2026-12-09T16:00:00.000Z" },
  ]);
  assert.deepEqual(choices.map((choice) => choice.label), ["Same · Dec 9", "Same · Dec 9 (2)"]);
});

test("a run without a readable date still gets a distinct label", () => {
  const choices = runChoices([
    { id: "a", title: "Same", createdAt: "not a date", updatedAt: "" },
    { id: "b", title: "Same", createdAt: "", updatedAt: "" },
  ]);
  assert.deepEqual(choices.map((choice) => choice.label), ["Same", "Same (2)"]);
});
