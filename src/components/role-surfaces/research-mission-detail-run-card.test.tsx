// @ts-nocheck — react-test-renderer ships no types; matches the convention in
// research-mission-detail-origin.test.tsx.
//
// The run detail's numbers and its single Retry (Cave #6918). The checkpoint
// card used to count every source ("3 sources gathered so far") above a list
// of the two it used, and a failed run showed its own Retry beside a louder
// history-loading Retry. These mount the real detail so the assertions read
// what a person sees, not the source text.
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./research-artifact-actions.tsx", () => ({
  ResearchArtifactActions: () => null,
  fetchResearchWorkspacePath: async () => null,
}));
vi.mock("./research-evidence-ledger.tsx", () => ({
  ResearchEvidenceLedger: () => null,
}));
vi.mock("@opencoven/research-host/components/flow-executions-dialog", () => ({
  FlowExecutionsDialog: () => null,
}));
// The diagnostics dialog portals to document.body, which react-test-renderer
// cannot follow; render its body in place so its rows can be read.
vi.mock("@opencoven/research-host/components/ui/modal", async () => {
  const { createElement: h } = await import("react");
  return {
    Modal: ({ open, children }: { open: boolean; children: unknown }) =>
      open ? h("div", { role: "dialog" }, children) : null,
  };
});

import { LiveRegionProvider } from "@opencoven/research-host-test/components/ui/live-region";
import { ResearchMissionDetail } from "./research-mission-detail.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function source(id: string, status: string) {
  return { id, title: `Source ${id}`, url: `https://example.com/${id}`, sourceType: "web", status };
}

function mission(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    id: "mission-1",
    familiarId: "familiar-a",
    title: "Vector store comparison",
    intent: "Compare managed vector stores for a small team",
    mode: "sweep",
    modeSource: "auto",
    deliverable: "Report",
    constraints: [],
    bounds: {
      wallClockMinutes: 30,
      maxIterations: 4,
      sourceTarget: 5,
      checkpointEvery: 1,
      stopWhenCostUnavailable: true,
    },
    status: "checkpoint",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    iterations: [{ number: 1, status: "checkpoint" }],
    artifacts: [],
    sources: [source("s1", "used"), source("s2", "used"), source("s3", "conflicting")],
    ...overrides,
  };
}

function textOf(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "children" in (node as Record<string, unknown>)) {
    return textOf((node as { children: unknown }).children);
  }
  return "";
}

/** Text of each element's children joined with spaces, the way the tiles
 *  read: the number and its label are separate spans. */
function spacedText(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(spacedText).filter(Boolean).join(" ");
  if (node && typeof node === "object" && "children" in (node as Record<string, unknown>)) {
    return spacedText((node as { children: unknown }).children);
  }
  return "";
}

async function mount(props: Record<string, unknown>) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(createElement(
      LiveRegionProvider,
      null,
      createElement(ResearchMissionDetail, {
        showEvidence: false,
        onOpenSession: () => {},
        onOpenUrl: () => {},
        onShowResources: () => {},
        onAction: async () => ({ ok: true }),
        onSchedule: async () => ({ ok: true }),
        onAutomationAction: async () => ({ ok: true }),
        ...props,
      }),
    ));
  });
  return renderer;
}

function tiles(renderer: ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => typeof node.props?.className === "string"
      && /(^| )research-desk-tile( |$)/.test(node.props.className)
      && typeof node.type === "string")
    .map((node) => spacedText(node.children));
}

function buttonsNamed(renderer: ReactTestRenderer, name: string) {
  return renderer.root
    .findAllByType("button")
    .filter((button) => textOf(button.props.children).trim() === name);
}

describe("checkpoint card numbers match what it lists (Cave #6918)", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("used and conflicting sources get their own tiles and the list carries its count", async () => {
    const renderer = await mount({ mission: mission() });
    expect(tiles(renderer)).toEqual(["2 sources used", "1 conflicting"]);
    const text = textOf(renderer.toJSON());
    expect(text).not.toContain("gathered so far");
    // The heading counts exactly the listed (used) sources.
    expect(text).toContain("Sources used (2)");
    const list = renderer.root.findByProps({ "aria-label": "Sources used (2)" });
    expect(list.findAllByType("li")).toHaveLength(2);
    await act(async () => renderer.unmount());
  });

  test("one used source reads singular and no conflicts omit the conflicting tile", async () => {
    const renderer = await mount({
      mission: mission({ sources: [source("s1", "used"), source("s2", "rejected")] }),
    });
    expect(tiles(renderer)).toEqual(["1 source used"]);
    expect(textOf(renderer.toJSON())).toContain("Sources used (1)");
    await act(async () => renderer.unmount());
  });
});

describe("a failed run has exactly one Retry (Cave #6918)", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("a history failure is a quiet note with its own Reload history action", async () => {
    const onRetryRunGateway = vi.fn();
    const renderer = await mount({
      mission: mission({
        status: "failed",
        lastError: "The familiar stopped responding.",
        iterations: [{ number: 1, status: "failed" }],
      }),
      runProjectionSource: "legacy",
      runGatewayStatus: "error",
      runGatewayError: "research run not found",
      onRetryRunGateway,
    });
    expect(buttonsNamed(renderer, "Retry")).toHaveLength(1);
    const reload = buttonsNamed(renderer, "Reload history");
    expect(reload).toHaveLength(1);
    const text = textOf(renderer.toJSON());
    expect(text).toContain("Couldn't load the full run history.");
    expect(text).not.toContain("Couldn't load canonical run history");
    expect(text).not.toContain("persisted mission data");
    await act(async () => reload[0].props.onClick());
    expect(onRetryRunGateway).toHaveBeenCalledTimes(1);
    await act(async () => renderer.unmount());
  });
});

describe("the run detail speaks plain language (Cave #6919)", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("the eyebrow names the mode and the attention group, not raw values", async () => {
    const renderer = await mount({
      mission: mission({
        iterations: [{
          number: 1,
          status: "checkpoint",
          decision: "checkpoint",
          decisionReason: "Checkpoint after every pass for review.",
        }],
      }),
    });
    const eyebrow = renderer.root.find((node) => node.props?.className === "research-mission-detail__eyebrow");
    expect(textOf(eyebrow.children)).toMatch(/^Sweep · Waiting on you · Iteration 1 of 4 · updated /);
    // The decision reason stays; the kicker that repeated the status is gone.
    const decision = renderer.root.find((node) => node.props?.className === "research-mission-decision");
    expect(textOf(decision.children)).toBe("Checkpoint after every pass for review.");
    expect(decision.findAllByType("span")).toHaveLength(0);
    await act(async () => renderer.unmount());
  });

  test("each status reads as its attention group and Deep loop keeps its plain name", async () => {
    const cases = [
      ["queued", "Running"],
      ["planning", "Running"],
      ["running", "Running"],
      ["checkpoint", "Waiting on you"],
      ["paused", "Waiting on you"],
      ["failed", "Failed"],
      ["completed", "Finished"],
      ["cancelled", "Finished"],
      ["archived", "Finished"],
    ];
    for (const [status, group] of cases) {
      const renderer = await mount({ mission: mission({ status, mode: "autoresearch", iterations: [] }) });
      const eyebrow = renderer.root.find((node) => node.props?.className === "research-mission-detail__eyebrow");
      expect(textOf(eyebrow.children)).toMatch(new RegExp(`^Deep loop · ${group} · Not started · updated `));
      await act(async () => renderer.unmount());
    }
  });

  test("the phase that waits on a person is called Decide", async () => {
    const renderer = await mount({ mission: mission() });
    const labels = renderer.root
      .findAll((node) => node.props?.className === "research-desk-step__label")
      .map((node) => textOf(node.children));
    expect(labels).toEqual(["Scope", "Gather", "Challenge", "Synthesize", "Decide", "Publish"]);
    await act(async () => renderer.unmount());
  });

  test("loading history explains the saved copy without internal terms", async () => {
    const renderer = await mount({
      mission: mission(),
      runProjectionSource: "legacy",
      runGatewayStatus: "loading",
    });
    const text = textOf(renderer.toJSON());
    expect(text).toContain("Loading the latest run history. Showing the saved copy until it arrives.");
    expect(text).not.toContain("persisted mission data");
    await act(async () => renderer.unmount());
  });
});

// Internal terms that must never reach visible run-detail or Library text
// (Cave #6910 decision 18).
const INTERNAL_TERMS = /canonical|generation-specific|persisted mission data|autoresearch/i;

describe("history notices and earlier runs use plain words (Cave #6910 decision 18)", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("each history notice on the current run reads as plain language", async () => {
    const cases = [
      ["canonical", "loading", "Loading the latest run history. Showing the last full copy until it arrives."],
      ["canonical", "reconnecting", "Reconnecting to live updates. Showing the last full copy until they return."],
      ["legacy", "loading", "Loading the latest run history. Showing the saved copy until it arrives."],
      ["legacy", "reconnecting", "Reconnecting to the run history. Showing the saved copy until it arrives."],
    ];
    for (const [runProjectionSource, runGatewayStatus, notice] of cases) {
      const renderer = await mount({ mission: mission(), runProjectionSource, runGatewayStatus });
      const text = textOf(renderer.toJSON());
      expect(text).toContain(notice);
      expect(text).not.toMatch(INTERNAL_TERMS);
      await act(async () => renderer.unmount());
    }
  });

  test("a history failure announces its reload in plain words", async () => {
    const renderer = await mount({
      mission: mission(),
      runProjectionSource: "canonical",
      runGatewayStatus: "error",
      runGatewayError: "research run not found",
      onRetryRunGateway: () => {},
    });
    expect(textOf(renderer.toJSON())).not.toMatch(INTERNAL_TERMS);
    await act(async () => buttonsNamed(renderer, "Reload history")[0].props.onClick());
    const live = renderer.root.find((node) => node.props?.["aria-live"] === "polite");
    expect(textOf(live.children)).toBe("Reloading run history.");
    await act(async () => renderer.unmount());
  });

  test("an earlier run explains what was saved for it in every state", async () => {
    const cases = [
      ["canonical", "error", "Showing what was saved for this earlier run. Today's run details are hidden."],
      ["legacy", "error", "Nothing was saved for this earlier run. Today's run details are hidden because they belong to a later run."],
      ["canonical", "loading", "Loading this earlier run's history. Showing what was saved for it until it arrives."],
      ["legacy", "loading", "Loading this earlier run's history. Today's run details stay hidden so the two runs don't mix."],
      ["canonical", "reconnecting", "Reconnecting to this earlier run's history. Showing what was saved for it."],
      ["legacy", "reconnecting", "Reconnecting to this earlier run's history. Showing what was saved for it."],
      ["canonical", "connected", "No plan, evidence or report was saved for this run."],
    ];
    for (const [runProjectionSource, runGatewayStatus, line] of cases) {
      const onRetryRunGateway = vi.fn();
      const renderer = await mount({
        mission: null,
        missionDetailAvailable: false,
        runProjectionSource,
        runGatewayStatus,
        runGatewayError: runGatewayStatus === "error" ? "research run not found" : null,
        onRetryRunGateway,
      });
      const text = textOf(renderer.toJSON());
      expect(text).toContain(line);
      expect(text).not.toMatch(INTERNAL_TERMS);
      if (runGatewayStatus === "error") {
        await act(async () => buttonsNamed(renderer, "Retry")[0].props.onClick());
        const live = renderer.root.find((node) => node.props?.["aria-live"] === "polite");
        expect(textOf(live.children)).toBe("Reloading run history.");
        expect(onRetryRunGateway).toHaveBeenCalledTimes(1);
      }
      await act(async () => renderer.unmount());
    }
  });

  test("the diagnostics row for the person's decision is called Decide", async () => {
    const renderer = await mount({
      mission: mission({
        status: "failed",
        lastError: "The familiar stopped responding.",
        iterations: [{ number: 1, status: "failed" }],
      }),
    });
    await act(async () => buttonsNamed(renderer, "View diagnostics")[0].props.onClick());
    const rows = renderer.root.findAllByType("dt").map((dt) => [
      textOf(dt.children),
      textOf(dt.parent!.findByType("dd").children),
    ]);
    expect(rows).toContainEqual(["Decide", "No decision recorded"]);
    expect(rows.map(([label]) => label)).not.toContain("Control");
    expect(textOf(renderer.toJSON())).not.toContain("No control decision recorded");
    await act(async () => renderer.unmount());
  });
});

describe("earlier runs and the empty state use plain words (Cave #6910 decision 18b)", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("the empty state offers a deep loop, not autoresearch", async () => {
    const renderer = await mount({ mission: null });
    const text = textOf(renderer.toJSON());
    expect(text).toContain("Start with a bounded brief, landscape sweep, paper, or deep loop.");
    expect(text).not.toMatch(INTERNAL_TERMS);
  });
});
