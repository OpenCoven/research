// @ts-nocheck — react-test-renderer ships no types; matches the convention in
// research-mission-detail-run-card.test.tsx.
//
// Library's deep loop notices in plain words (Cave #6910 decision 18). These
// mount the real tab and drive its live stream, so the assertions read what a
// person sees in each error state, not the source text.
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("./research-artifact-actions.tsx", () => ({
  ResearchArtifactActions: () => null,
}));

import { ResearchTabLibrary } from "./research-tab-library.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const INTERNAL_TERMS = /canonical|generation-specific|persisted mission data|autoresearch/i;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  close() {}
}

function textOf(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "children" in (node as Record<string, unknown>)) {
    return textOf((node as { children: unknown }).children);
  }
  return "";
}

function snapshot(rows: unknown[] = []) {
  return {
    type: "snapshot",
    available: true,
    updatedAt: "2026-08-01T00:00:00.000Z",
    rows,
  };
}

const ROW = {
  timestamp: "2026-08-01T00:00:00.000Z",
  kind: "loop",
  iter: 3,
  slug: "vector-store-survey",
  score: 24,
  verdict: "ACCEPT",
  branch: "main",
  summary: "Compared three stores",
  synthesisPath: null,
  stagedSkillPath: null,
};

async function mount() {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(createElement(ResearchTabLibrary, {
      research: { missions: [] },
      context: { runtimeState: { daemonRunning: false } },
      onNavigate: () => {},
    }));
  });
  return renderer;
}

function stream() {
  const source = FakeEventSource.instances.at(-1);
  if (!source) throw new Error("Library opened no live stream");
  return source;
}

function errorNotes(renderer: ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => node.props?.className === "research-library-autoloop__error"
      && typeof node.type === "string")
    .map((node) => textOf(node.children));
}

describe("Library names the deep loop in plain words (Cave #6910 decision 18)", () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
  });
  afterEach(() => vi.unstubAllGlobals());

  test("unreadable data says so without the internal mode name", async () => {
    const renderer = await mount();
    await act(async () => stream().onmessage?.({ data: JSON.stringify({ type: "nonsense" }) }));
    expect(errorNotes(renderer)).toEqual(["Couldn't read the deep loop data. Cave will retry."]);
    expect(textOf(renderer.toJSON())).not.toMatch(INTERNAL_TERMS);
    await act(async () => renderer.unmount());
  });

  test("a stream that is not JSON reads the same", async () => {
    const renderer = await mount();
    await act(async () => stream().onmessage?.({ data: "{not json" }));
    expect(errorNotes(renderer)).toEqual(["Couldn't read the deep loop data. Cave will retry."]);
    expect(textOf(renderer.toJSON())).not.toMatch(INTERNAL_TERMS);
    await act(async () => renderer.unmount());
  });

  test("a dropped stream says live deep loop updates paused, with and without rows", async () => {
    const empty = await mount();
    await act(async () => stream().onerror?.());
    expect(errorNotes(empty)).toEqual(["Live deep loop updates paused. Cave is retrying…"]);
    expect(textOf(empty.toJSON())).not.toMatch(INTERNAL_TERMS);
    await act(async () => empty.unmount());

    const withRows = await mount();
    await act(async () => stream().onmessage?.({ data: JSON.stringify(snapshot([ROW])) }));
    await act(async () => stream().onerror?.());
    expect(errorNotes(withRows)).toEqual(["Live deep loop updates paused. Cave is retrying…"]);
    const text = textOf(withRows.toJSON());
    expect(text).toContain("vector-store-survey");
    expect(text).not.toMatch(INTERNAL_TERMS);
    await act(async () => withRows.unmount());
  });
});
