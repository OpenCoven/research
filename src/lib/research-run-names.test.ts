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

// The day leads, so a long name cut off at the end of a picker, a button or a
// menu row still shows which run it is (cave#7169 review).
test("runs that share a name are told apart by the day they started, first", () => {
  const choices = runChoices([
    { id: "a", title: "## Same", createdAt: "2026-12-09T15:00:00.000Z", updatedAt: "2026-12-09T15:00:00.000Z" },
    { id: "b", title: "Other", createdAt: "2026-12-10T15:00:00.000Z", updatedAt: "2026-12-10T15:00:00.000Z" },
    { id: "c", title: "Same", createdAt: "2026-12-12T15:00:00.000Z", updatedAt: "2026-12-12T15:00:00.000Z" },
  ]);
  assert.deepEqual(choices, [
    { id: "a", label: "Dec 9 · Same" },
    { id: "b", label: "Other" },
    { id: "c", label: "Dec 12 · Same" },
  ]);
});

test("runs that share a name and a day still get distinct labels", () => {
  const choices = runChoices([
    { id: "a", title: "Same", createdAt: "2026-12-09T10:00:00.000Z", updatedAt: "2026-12-09T10:00:00.000Z" },
    { id: "b", title: "Same", createdAt: "2026-12-09T16:00:00.000Z", updatedAt: "2026-12-09T16:00:00.000Z" },
  ]);
  assert.deepEqual(choices.map((choice) => choice.label), ["Dec 9 · Same", "Dec 9 (2) · Same"]);
});

test("a run without a readable date still gets a distinct label", () => {
  const choices = runChoices([
    { id: "a", title: "Same", createdAt: "not a date", updatedAt: "" },
    { id: "b", title: "Same", createdAt: "", updatedAt: "" },
  ]);
  assert.deepEqual(choices.map((choice) => choice.label), ["Same", "(2) · Same"]);
});

// cave#7174: a run name is often a prompt's first line, so any inline mark can
// turn up in it. Words that only look like marks keep every character.
test("a run name loses emphasis, link and quote marks, and keeps the words", () => {
  for (const [title, name] of [
    ["*Deep* research on _agents_", "Deep research on agents"],
    ["***Really*** ~~old~~ new", "Really old new"],
    ["Compare [Qdrant](https://qdrant.tech/docs) and [Milvus](https://milvus.io \"site\")", "Compare Qdrant and Milvus"],
    ["Read [the page](https://en.wikipedia.org/wiki/Rust_(language)) first", "Read the page first"],
    ["![Chart](https://a.example/c.png) review", "Chart review"],
    ["> Quoted question", "Quoted question"],
    ["> ## **Quoted** heading", "Quoted heading"],
    ["**Survey of `USER.md` files**", "Survey of USER.md files"],
    // A first line cut short leaves a mark with no partner.
    ["**Deep research into vector…", "Deep research into vector…"],
    ["Compare [Qdrant](https://qdrant.te…", "Compare Qdrant"],
  ]) assert.equal(cleanRunName(title), name);
});

test("a run name never loses characters that belong to a word", () => {
  for (const title of [
    "snake_case_name and my__private__field",
    "What does __init__.py do",
    "2 * 3 * 4 and 2*3*4",
    "Latency > 200 ms",
    "Explain **kwargs",
    "Array[index](call) stays readable".replace("[index](call)", "[index]"),
    "C# and F# patterns",
  ]) assert.equal(cleanRunName(title), title);
  assert.equal(cleanRunName("Why `__init__` and `*args` matter"), "Why __init__ and *args matter");
});

test("numbers on same-named runs follow when they started, whatever order the list is in", () => {
  const run = (id: string, hour: string, updatedAt = `2026-12-20T${hour}:00:00.000Z`) => ({
    id, title: "Same", createdAt: `2026-12-09T${hour}:00:00.000Z`, updatedAt,
  });
  const a = run("a", "15");
  const b = run("b", "16");
  const c = run("c", "17");
  const labels = (missions: Parameters<typeof runChoices>[0]) =>
    Object.fromEntries(runChoices(missions).map((choice) => [choice.id, choice.label]));
  const expected = { a: "Dec 9 · Same", b: "Dec 9 (2) · Same", c: "Dec 9 (3) · Same" };
  assert.deepEqual(labels([a, b, c]), expected);
  assert.deepEqual(labels([c, a, b]), expected);
  // A newer run joins without renaming the ones already there, and working on
  // a run (a later updatedAt) changes no label.
  assert.deepEqual(labels([b, a]), { a: expected.a, b: expected.b });
  assert.deepEqual(labels([run("b", "16", "2026-12-21T09:00:00.000Z"), c, a]), expected);
  // The list itself keeps its own order.
  assert.deepEqual(runChoices([c, a, b]).map((choice) => choice.id), ["c", "a", "b"]);
});

test("same-named runs with no date, or the same start time, are numbered by id", () => {
  const same = (ids: string[], createdAt?: string) =>
    Object.fromEntries(runChoices(ids.map((id) => ({ id, title: "Same", createdAt }))).map((choice) => [choice.id, choice.label]));
  assert.deepEqual(same(["a", "b"]), same(["b", "a"]));
  assert.deepEqual(same(["a", "b"], "2026-12-09T15:00:00.000Z"), same(["b", "a"], "2026-12-09T15:00:00.000Z"));
});
