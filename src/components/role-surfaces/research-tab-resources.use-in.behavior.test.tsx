// @ts-nocheck — react-test-renderer ships no types; this is a rendered surface behavior test.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, expect, test, vi } from "vitest";

import { LiveRegionProvider } from "@opencoven/research-host-test/components/ui/live-region";
import { StandardSelect } from "@opencoven/research-host-test/components/ui/select";
import { ResearchTabResources } from "./research-tab-resources.tsx";
import { ResearchUseInMenu } from "./research-use-in-menu.tsx";

vi.mock("@opencoven/research-host/components/message-bubble", () => ({
  MarkdownBlock: ({ text }: { text: string }) => <pre>{text}</pre>,
}));
// The host Popover portals to document.body; draw its body inline while open.
vi.mock("@opencoven/research-host/components/ui/popover", () => ({
  Popover: ({ open, children }) => open ? children : null,
}));
import { Popover } from "@opencoven/research-host/components/ui/popover";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// cave#7169: "Use in" is chosen per action and starts unselected. Saving
// never reaches into the Desk's selected run; it adds links to a run only when
// the person names one in the Add panel.

const ADDED_AT = "2026-12-01T00:00:00.000Z";
const existing = {
  id: "saved_existing",
  url: "https://example.com/other",
  category: "other",
  title: "Other source",
  addedAt: ADDED_AT,
  source: "desk",
};
const summary = (id: string, url: string, title: string) => ({
  id, url, title, category: "other", addedAt: ADDED_AT, source: "desk",
});
const mission = (id: string, title: string, sources = []) => ({
  id,
  title,
  familiarId: "familiar_a",
  status: "completed",
  sources,
  createdAt: "2026-12-09T15:00:00.000Z",
  updatedAt: "2026-12-09T15:00:00.000Z",
});
const context = {
  activeFamiliar: { id: "familiar_a", name: "Sage" },
  openUrl: () => {},
};

let renderer;
const originalFetch = globalThis.fetch;
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  renderer = undefined;
  globalThis.fetch = originalFetch;
});

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }
};
const textOf = (node) =>
  typeof node === "string"
    ? node
    : (node.children ?? []).map((child) => textOf(child)).join("");

/** Mount the tab against a links store that answers the save with `post`. */
async function mount({ missions, post, links = [existing], acts = () => ({ ok: true }) }) {
  const calls = [];
  const selections = [];
  let stored = links;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "/api/research/links" && init?.method === "POST") {
      const { stored: after, ...answer } = await post(JSON.parse(String(init.body)).text);
      stored = after ?? [...stored, ...answer.added];
      return Response.json({ ok: true, invalid: [], failed: [], ...answer });
    }
    if (url === "/api/research/links") return Response.json({ ok: true, links: stored });
    if (url === "/api/research/resources") return Response.json({ ok: true, resources: [] });
    throw new Error(`unexpected fetch ${url}`);
  };
  const research = {
    missions,
    selected: missions[0] ?? null,
    selectedId: missions[0]?.id ?? null,
    select: (id) => { selections.push(id); },
    act: async (missionId, body, options) => {
      calls.push({ missionId, body, options });
      return acts(missionId, body);
    },
    applyMission: () => {},
  };
  await act(async () => {
    renderer = create(
      <LiveRegionProvider>
        <ResearchTabResources research={research} context={context} onNavigate={() => {}} />
      </LiveRegionProvider>,
    );
  });
  await flush();
  return { calls, selections };
}

function button(label) {
  return renderer.root.find((node) => node.type === "button" && textOf(node).trim() === label);
}
async function openAdd() {
  await act(async () => { button("Add links").props.onClick(); });
}
async function paste(text) {
  const field = renderer.root.find((node) => node.type === "textarea" && node.props.id === "research-resource-intake");
  await act(async () => { field.props.onChange({ target: { value: text } }); });
}
function useIn() {
  return renderer.root.find((node) => node.type === StandardSelect && node.props.id === "research-resource-use-in");
}
async function submit() {
  const form = renderer.root.find((node) => node.type === "form" && node.props.id === "research-resource-import");
  await act(async () => { await form.props.onSubmit({ preventDefault() {} }); });
  await flush();
}
function status() {
  return textOf(renderer.root.find((node) => node.type === "p" && node.props.className === "research-res__save-status"));
}
function intakeValue() {
  return renderer.root.find((node) => node.type === "textarea" && node.props.id === "research-resource-intake").props.value;
}
function submitLabel() {
  const form = renderer.root.find((node) => node.type === "form" && node.props.id === "research-resource-import");
  return textOf(form.find((node) => node.type === "button" && node.props.type === "submit")).trim();
}

test("Use in starts unselected, and Save without a run only saves", async () => {
  const survey = mission("mission_a", "## Vector database survey");
  const { calls, selections } = await mount({
    missions: [survey],
    post: () => ({
      added: [summary("saved_1", "https://a.example/one", "One"), summary("saved_2", "https://b.example/two", "Two")],
      duplicates: [],
    }),
  });
  await openAdd();
  const picker = useIn();
  expect(picker.props.label).toBe("Use in");
  expect(picker.props.value).toBe("");
  expect(picker.props.options.map((option) => option.label)).toEqual([
    "Just save for now",
    "Vector database survey",
  ]);
  expect(submitLabel()).toBe("Save links");

  await paste("https://a.example/one\nhttps://b.example/two");
  expect(submitLabel()).toBe("Save 2 links");
  await submit();

  expect(calls).toEqual([]);
  expect(selections).toEqual([]);
  expect(status()).toBe("Saved 2 links.");
});

test("Save with a run chosen adds every saved and already-saved link to that run", async () => {
  const survey = mission("mission_a", "Vector database survey");
  const other = mission("mission_b", "Embedded analytics benchmark");
  const { calls, selections } = await mount({
    missions: [survey, other],
    post: () => ({
      added: [summary("saved_1", "https://a.example/one", "One")],
      duplicates: ["https://example.com/other"],
    }),
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_b"); });
  await paste("https://a.example/one, https://example.com/other");
  expect(submitLabel()).toBe("Save and use in “Embedded analytics benchmark”");
  await submit();

  expect(calls.map((call) => [call.missionId, call.body.action, call.body.source?.url, call.body.source?.title]))
    .toEqual([
      ["mission_b", "attach-source", "https://a.example/one", "One"],
      ["mission_b", "attach-source", "https://example.com/other", "Other source"],
    ]);
  expect(calls.every((call) => call.body.source.status === "candidate")).toBe(true);
  // The Desk's selected run is never moved by a Resources choice.
  expect(selections).toEqual([]);
  expect(status()).toBe("Saved 1 link · 1 already saved. Added 2 links to “Embedded analytics benchmark”.");
});

test("a batch of already-saved links can still be added to a run", async () => {
  const survey = mission("mission_a", "Vector database survey");
  const { calls } = await mount({
    missions: [survey],
    post: () => ({ added: [], duplicates: ["https://example.com/other"] }),
  });
  await openAdd();
  await paste("https://example.com/other");
  const saveButton = () => renderer.root.find((node) => node.type === "button" && node.props.type === "submit");
  expect(saveButton().props.disabled).toBe(true);
  await act(async () => { useIn().props.onChange("mission_a"); });
  expect(saveButton().props.disabled).toBe(false);
  await submit();

  expect(calls.map((call) => call.body.source?.url)).toEqual(["https://example.com/other"]);
  expect(status()).toBe("That link was already saved. Added 1 link to “Vector database survey”.");
});

test("a link already in the chosen run is never added twice", async () => {
  const survey = mission("mission_a", "Vector database survey", [
    { id: "source_1", title: "Other source", url: "https://example.com/other", sourceType: "web", status: "accepted" },
  ]);
  const { calls } = await mount({
    missions: [survey],
    post: () => ({
      added: [summary("saved_1", "https://a.example/one", "One")],
      duplicates: ["https://example.com/other"],
    }),
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste("https://a.example/one https://example.com/other");
  await submit();

  expect(calls.map((call) => call.body.source?.url)).toEqual(["https://a.example/one"]);
  expect(status()).toBe(
    "Saved 1 link · 1 already saved. Added 1 link to “Vector database survey”; 1 was already there.",
  );
});

test("a link that can’t be added is counted, and the rest are still added", async () => {
  const survey = mission("mission_a", "Vector database survey");
  const { calls } = await mount({
    missions: [survey],
    post: () => ({
      added: [summary("saved_1", "https://a.example/one", "One"), summary("saved_2", "https://b.example/two", "Two")],
      duplicates: [],
    }),
    acts: (_id, body) => body.source?.url === "https://a.example/one"
      ? { ok: false, error: "Research still has an active private session owner. Cancel it before changing mission state." }
      : { ok: true },
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste("https://a.example/one https://b.example/two");
  await submit();

  expect(calls).toHaveLength(2);
  // The one that didn't go in is named, said in plain words, and left in the
  // box to try again; the one that did go in is cleared.
  expect(status()).toBe(
    "Saved 2 links. Added 1 link to “Vector database survey”. Couldn’t add https://a.example/one: "
    + "“Vector database survey” is still running. Try again when it finishes.",
  );
  expect(status()).not.toMatch(/private session owner/);
  expect(intakeValue()).toBe("https://a.example/one");
});

test("with no runs there is no Use in choice", async () => {
  await mount({ missions: [], post: () => ({ added: [], duplicates: [] }) });
  await openAdd();
  expect(renderer.root.findAll((node) => node.type === StandardSelect && node.props.id === "research-resource-use-in"))
    .toHaveLength(0);
  expect(JSON.stringify(renderer.toJSON())).not.toMatch(/Use in/);
});

// ── Per-card "Use in…" (cave#7169): the run is named at the moment of use.

function useInTriggers() {
  return renderer.root.findAll((node) => node.type === "button" && textOf(node).trim() === "Use in…");
}
function runButtons() {
  return renderer.root.findAll((node) => node.type === "button" && node.props.className === "research-res-use-in__run focus-ring");
}

test("a card’s Use in… lists every run by its clean name and adds the link to the one chosen", async () => {
  const survey = mission("mission_a", "## Vector database survey");
  const other = mission("mission_b", "Embedded analytics benchmark");
  const { calls, selections } = await mount({ missions: [survey, other], post: () => ({ added: [], duplicates: [] }) });

  const [trigger] = useInTriggers();
  expect(useInTriggers()).toHaveLength(1);
  expect(trigger.props["aria-haspopup"]).toBe("dialog");
  expect(trigger.props["aria-expanded"]).toBe(false);
  expect(runButtons()).toHaveLength(0);

  await act(async () => { trigger.props.onClick(); });
  expect(useInTriggers()[0].props["aria-expanded"]).toBe(true);
  expect(runButtons().map((node) => textOf(node).trim())).toEqual([
    "Vector database survey",
    "Embedded analytics benchmark",
  ]);

  await act(async () => { await runButtons()[1].props.onClick(); });
  await flush();
  expect(calls.map((call) => [call.missionId, call.body.action, call.body.source?.url])).toEqual([
    ["mission_b", "attach-source", "https://example.com/other"],
  ]);
  expect(selections).toEqual([]);
  // Choosing closes the list.
  expect(runButtons()).toHaveLength(0);
  expect(useInTriggers()[0].props["aria-expanded"]).toBe(false);
});

test("a run that already uses the link is checked and can’t be chosen again", async () => {
  const survey = mission("mission_a", "Vector database survey", [
    { id: "source_1", title: "Other source", url: "https://example.com/other", sourceType: "web", status: "accepted" },
  ]);
  const other = mission("mission_b", "Embedded analytics benchmark");
  const { calls } = await mount({ missions: [survey, other], post: () => ({ added: [], duplicates: [] }) });
  await act(async () => { useInTriggers()[0].props.onClick(); });
  const [used, free] = runButtons();
  // Still focusable, so a keyboard or screen-reader user hears why it's done.
  expect(used.props.disabled).toBeFalsy();
  expect(used.props["aria-disabled"]).toBe(true);
  expect(textOf(used)).toMatch(/Already in this run/);
  expect(free.props["aria-disabled"]).toBeFalsy();
  expect(textOf(free)).not.toMatch(/Already in this run/);
  await act(async () => { await used.props.onClick(); });
  expect(calls).toHaveLength(0);
});

test("with no runs a card offers no Use in… and no dead-end hint", async () => {
  await mount({ missions: [], post: () => ({ added: [], duplicates: [] }) });
  expect(useInTriggers()).toHaveLength(0);
  const text = JSON.stringify(renderer.toJSON());
  expect(text).not.toMatch(/Select a run/);
  expect(text).not.toMatch(/Add to run/);
});

// ── Plain words (cave#7169): what the page is, what each group means.

function countText() {
  return textOf(renderer.root.find((node) => node.props.className === "research-res__count"));
}

test("the count says Loading… until the links arrive, never 0 saved", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "/api/research/links") {
      await gate;
      return Response.json({ ok: true, links: [existing] });
    }
    if (url === "/api/research/resources") return Response.json({ ok: true, resources: [] });
    throw new Error(`unexpected fetch ${url}`);
  };
  const research = { missions: [], selected: null, select: () => {}, act: async () => ({ ok: true }), applyMission: () => {} };
  await act(async () => {
    renderer = create(
      <LiveRegionProvider>
        <ResearchTabResources research={research} context={context} onNavigate={() => {}} />
      </LiveRegionProvider>,
    );
  });
  await flush();
  expect(countText()).toBe("Loading…");
  expect(JSON.stringify(renderer.toJSON())).not.toMatch(/0 saved/);
  release();
  await flush();
  expect(countText()).toBe("1 saved");
});

test("the header says what Resources is for, in one line", async () => {
  await mount({ missions: [], post: () => ({ added: [], duplicates: [] }) });
  const lede = renderer.root.find((node) => node.props.className === "research-res__lede");
  expect(textOf(lede)).toBe("Links you’ve saved. Use any of them as a source in a research run.");
  expect(JSON.stringify(renderer.toJSON())).not.toMatch(/from pastes|run citations/);
});

test("groups read Used in runs and Not used yet, and only a used card counts its runs", async () => {
  const fresh = summary("saved_fresh", "https://fresh.example/new", "Fresh source");
  const survey = mission("mission_a", "Vector database survey", [
    { id: "source_1", title: "Other source", url: "https://example.com/other", sourceType: "web", status: "accepted" },
  ]);
  await mount({ missions: [survey], links: [existing, fresh], post: () => ({ added: [], duplicates: [] }) });

  const regions = renderer.root.findAll((node) => node.type === "section" && node.props.className === "research-res__group");
  expect(regions.map((node) => node.props["aria-label"]).sort()).toEqual([
    "Not used yet resources",
    "Used in runs resources",
  ]);
  const text = JSON.stringify(renderer.toJSON());
  expect(text).not.toMatch(/Uncited|Not cited yet|Cited by/);

  const card = (title) => renderer.root.find((node) => node.type === "article" && textOf(node).includes(title));
  expect(textOf(card("Other source"))).toMatch(/Used in 1 run/);
  expect(textOf(card("Fresh source"))).not.toMatch(/Used in/);
});

test("the paste preview counts links in the same words as the Save button", async () => {
  await mount({ missions: [], post: () => ({ added: [], duplicates: [] }) });
  await openAdd();
  const preview = () => textOf(renderer.root.find((node) => node.props.id === "research-resource-intake-preview"));
  await paste("https://a.example/one https://b.example/two https://example.com/other");
  expect(preview()).toMatch(/^2 links ready · 1 already saved\./);
  expect(submitLabel()).toBe("Save 2 links");
  await paste("https://example.com/other");
  expect(preview()).toMatch(/^That link is already saved\./);
});

test("the nudge speaks of one unused link as “it”, and of several as “them”", async () => {
  const nudge = () => textOf(renderer.root.find((node) => node.props.className === "research-res__nudge-text"));
  await mount({ missions: [], post: () => ({ added: [], duplicates: [] }) });
  expect(nudge()).toBe("1 saved link isn’t used in any run yet. Start a brief with it?");
  const fresh = summary("saved_fresh", "https://fresh.example/new", "Fresh source");
  await mount({ missions: [], links: [existing, fresh], post: () => ({ added: [], duplicates: [] }) });
  expect(nudge()).toBe("2 saved links aren’t used in any run yet. Start a brief with them?");
});

test("Save is the same height as the Use in picker beside it", async () => {
  await mount({ missions: [mission("mission_a", "Vector database survey")], post: () => ({ added: [], duplicates: [] }) });
  await openAdd();
  const save = renderer.root.find((node) => typeof node.type !== "string" && node.props.type === "submit");
  // The picker is a default-height control (var(--space-8)); a small button
  // beside it sits 6px short.
  expect(save.props.size ?? "md").toBe("md");
});

// ── Final review fixes (cave#7169).

test("every Use in leaves the Desk's selected run where it is", async () => {
  const survey = mission("mission_a", "Vector database survey");
  const { calls } = await mount({
    missions: [survey],
    post: () => ({ added: [summary("saved_1", "https://a.example/one", "One")], duplicates: [] }),
  });
  await act(async () => { useInTriggers()[0].props.onClick(); });
  await act(async () => { await runButtons()[0].props.onClick(); });
  await flush();
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste("https://a.example/one");
  await submit();
  expect(calls).toHaveLength(2);
  expect(calls.map((call) => call.options)).toEqual([{ select: false }, { select: false }]);
});

test("Save stays busy until every link is added, so a second press can’t add them twice", async () => {
  const survey = mission("mission_a", "Vector database survey");
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { calls } = await mount({
    missions: [survey],
    post: () => ({ added: [summary("saved_1", "https://a.example/one", "One")], duplicates: [] }),
    acts: async () => { await gate; return { ok: true }; },
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste("https://a.example/one");
  const form = renderer.root.find((node) => node.type === "form" && node.props.id === "research-resource-import");
  let first;
  await act(async () => { first = form.props.onSubmit({ preventDefault() {} }); });
  await flush();
  const save = renderer.root.find((node) => typeof node.type !== "string" && node.props.type === "submit");
  expect(save.props.loading).toBe(true);
  expect(status()).toBe("Adding 1 link to “Vector database survey”…");
  await act(async () => { await Promise.race([form.props.onSubmit({ preventDefault() {} }), Promise.resolve()]); });
  await flush();
  expect(calls).toHaveLength(1);
  await act(async () => { release(); await first; });
  await flush();
  expect(calls).toHaveLength(1);
  expect(status()).toBe("Saved 1 link. Added 1 link to “Vector database survey”.");
});

test("a long run name sits in its own span inside Save, so it can be cut short without losing the words", async () => {
  const long = "Deep Research Prompt: Inferring Unrevealed User Preferences for USER.md across many sessions";
  await mount({ missions: [mission("mission_a", long)], post: () => ({ added: [], duplicates: [] }) });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  const save = renderer.root.find((node) => node.type === "button" && node.props.type === "submit");
  const name = save.find((node) => node.type === "span" && node.props.className === "research-res__save-run");
  expect(textOf(name)).toBe(long);
  expect(textOf(save).trim()).toBe(`Save and use in “${long}”`);
});

test("an already-saved link goes into the run under its saved title even before the list has loaded", async () => {
  const survey = mission("mission_a", "Vector database survey");
  const late = summary("saved_late", "https://late.example/page", "Late page");
  const { calls } = await mount({
    missions: [survey],
    links: [],
    post: () => ({ added: [], duplicates: ["https://late.example/page"], stored: [late] }),
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste("https://late.example/page");
  await submit();
  expect(calls.map((call) => [call.body.source?.url, call.body.source?.title])).toEqual([
    ["https://late.example/page", "Late page"],
  ]);
});

function cardNote() {
  const notes = renderer.root.findAll((node) => node.type === "p" && node.props.className?.startsWith("research-res-card__note"));
  return notes.length ? { text: textOf(notes[0]), tone: notes[0].props["data-tone"] } : null;
}

test("a card says what happened right on the card", async () => {
  const survey = mission("mission_a", "## Vector database survey");
  const busy = mission("mission_b", "Embedded analytics benchmark");
  await mount({
    missions: [survey, busy],
    post: () => ({ added: [], duplicates: [] }),
    acts: (id) => id === "mission_b"
      ? { ok: false, error: "Research still has an active private session owner. Cancel it before changing mission state." }
      : { ok: true },
  });
  expect(cardNote()).toBeNull();
  await act(async () => { useInTriggers()[0].props.onClick(); });
  await act(async () => { await runButtons()[0].props.onClick(); });
  await flush();
  expect(cardNote()).toEqual({ text: "Added to “Vector database survey”.", tone: "status" });

  await act(async () => { useInTriggers()[0].props.onClick(); });
  await act(async () => { await runButtons()[1].props.onClick(); });
  await flush();
  expect(cardNote()).toEqual({
    text: "“Embedded analytics benchmark” is still running. Try again when it finishes.",
    tone: "alert",
  });

  const menu = renderer.root.find((node) => node.type === ResearchUseInMenu);
  await act(async () => { await menu.props.onUse("mission_gone"); });
  await flush();
  expect(cardNote()).toEqual({ text: "That run is no longer here. Choose another.", tone: "alert" });
});

test("the open link lists the runs using it by their clean names", async () => {
  const survey = mission("mission_a", "## Vector database survey", [
    { id: "source_1", title: "Other source", url: "https://example.com/other", sourceType: "web", status: "accepted" },
  ]);
  await mount({ missions: [survey], post: () => ({ added: [], duplicates: [] }) });
  const opener = renderer.root.find((node) => node.type === "button" && node.props.className?.startsWith("research-res-card__title"));
  await act(async () => { opener.props.onClick(); });
  const chips = renderer.root.find((node) => node.props.className === "research-res-overlay__runs-chips");
  expect(textOf(chips)).toMatch(/^Vector database survey/);
  expect(textOf(chips)).not.toMatch(/##/);
});


// cave#7174: the four follow-ups to Use in.
const announced = () => renderer.root
  .findAll((node) => typeof node.type === "string" && (node.props["aria-live"] || node.props.role === "status" || node.props.role === "alert"))
  .map((node) => textOf(node)).join(" | ");
const cardTriggers = () => renderer.root
  .findAll((node) => node.type === "button" && node.props["data-use-in-for"]);

test("each card's Use in… button names its link for a screen reader", async () => {
  await mount({
    missions: [mission("mission_a", "Vector database survey")],
    links: [existing, summary("saved_1", "https://a.example/one", "Qdrant guide")],
    post: () => ({ added: [], duplicates: [] }),
  });
  const names = cardTriggers().map((node) => node.props["aria-label"]);
  expect(new Set(names)).toEqual(new Set(["Use in… “Other source”", "Use in… “Qdrant guide”"]));
  // The spoken name starts with the words on the button, so voice control finds it.
  for (const node of cardTriggers()) expect(node.props["aria-label"].startsWith(textOf(node).trim())).toBe(true);
  await act(async () => { cardTriggers()[0].props.onClick(); });
  expect(renderer.root.findByType(Popover).props.ariaLabel).toBe(`Use “${names[0].slice(9, -1)}” in a run`);
});

const failedArticle = { url: "https://x.com/writer/status/1900000000000000001", code: "timeout", message: "The article took too long to load.", retryable: true };

test("a failed X Article beside an already-saved link is a partial success, and is announced", async () => {
  const { calls } = await mount({
    missions: [mission("mission_a", "Vector database survey")],
    post: () => ({ added: [], duplicates: ["https://example.com/other"], failed: [failedArticle] }),
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste(`https://example.com/other ${failedArticle.url}`);
  await submit();

  expect(calls.map((call) => call.body.source?.url)).toEqual(["https://example.com/other"]);
  expect(status()).toBe(
    "1 link was already saved · 1 X Article couldn’t be saved. Added 1 link to “Vector database survey”.",
  );
  const line = renderer.root.find((node) => node.type === "p" && node.props.className === "research-res__save-status");
  expect(line.props.role).toBe("status");
  const failures = renderer.root.find((node) => node.type === "ul" && node.props.className === "research-res__save-failures");
  expect(textOf(failures)).toBe(`${failedArticle.url}: ${failedArticle.message} Try again.`);
  expect(textOf(failures)).not.toMatch(/example\.com/);
  // Only the failed link stays in the box, and both halves are announced.
  expect(intakeValue()).toBe(failedArticle.url);
  expect(announced()).toMatch(/Added 1 link to “Vector database survey”/);
  expect(announced()).toMatch(/took too long to load/);
});

test("the result is still announced when a link fails to save and another can't join the run", async () => {
  await mount({
    missions: [mission("mission_a", "Vector database survey")],
    post: () => ({ added: [], duplicates: ["https://example.com/other"], failed: [failedArticle] }),
    acts: () => ({ ok: false, error: "No room." }),
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste(`https://example.com/other ${failedArticle.url}`);
  await submit();
  const line = renderer.root.find((node) => node.type === "p" && node.props.className === "research-res__save-status");
  expect(line.props.role).toBe("alert");
  expect(status()).toMatch(/Couldn’t add https:\/\/example\.com\/other: No room\./);
});

test("an X Article that fails on its own is still a failure", async () => {
  await mount({
    missions: [mission("mission_a", "Vector database survey")],
    post: () => ({ added: [], duplicates: [], failed: [failedArticle] }),
  });
  await openAdd();
  await act(async () => { useIn().props.onChange("mission_a"); });
  await paste(failedArticle.url);
  await submit();
  expect(status()).toBe("Couldn’t save 1 X Article.");
  // The detailed list does the announcing here, so nothing is read twice.
  expect(announced()).toMatch(/took too long to load/);
  expect(intakeValue()).toBe(failedArticle.url);
});

test("no Use in… list is mounted until its card opens one, on a desk of 800 links", async () => {
  await mount({
    missions: [mission("mission_a", "Vector database survey")],
    links: Array.from({ length: 800 }, (_, i) => summary(`saved_${i}`, `https://a.example/${i}`, `Link ${i}`)),
    post: () => ({ added: [], duplicates: [] }),
  });
  const lists = () => renderer.root.findAllByType(Popover).length;
  expect(cardTriggers()).toHaveLength(800);
  console.info(`Use in lists mounted for 800 cards, all closed: ${lists()}`);
  expect(lists()).toBe(0);
  await act(async () => { cardTriggers()[3].props.onClick(); });
  expect(lists()).toBe(1);
  await act(async () => { cardTriggers()[3].props.onClick(); });
  expect(lists()).toBe(0);
});

test("the Add panel's Use in picker says what is chosen", async () => {
  await mount({ missions: [mission("mission_a", "Vector database survey")], post: () => ({ added: [], duplicates: [] }) });
  await openAdd();
  const spoken = () => {
    const id = useIn().props["aria-describedby"];
    return id ? textOf(renderer.root.find((node) => typeof node.type === "string" && node.props.id === id)) : "";
  };
  expect(spoken()).toBe("Just save for now");
  await act(async () => { useIn().props.onChange("mission_a"); });
  expect(spoken()).toBe("Vector database survey");
});
