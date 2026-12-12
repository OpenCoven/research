// @ts-nocheck — react-test-renderer has no declarations in this repository.
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("./research-mission-detail.tsx", () => ({ ResearchMissionDetail: ({ showEvidence, onOpenEvidence }) =>
  createElement("section", { "data-evidence": showEvidence },
    createElement("button", { "data-open-evidence": true, onClick: onOpenEvidence }, "Show evidence")),
}));
vi.mock("./research-mission-list.tsx", () => ({ ResearchMissionList: () => null }));
vi.mock("./research-topic-discovery.tsx", () => ({ ResearchTopicDiscovery: () => null }));
vi.mock("./use-research-pane.ts", () => ({
  useResearchPane: () => ({ width: 300, collapsed: false, setCollapsed: vi.fn(), separatorProps: {} }),
}));
vi.mock("./use-research-run-gateway.ts", () => ({
  useResearchRunGateway: () => ({ status: "idle", eventState: null }),
}));
vi.mock("@opencoven/research-host/lib/feature-flags", () => ({ caveResearchTopicDiscovery: () => false }));

import { LiveRegionProvider } from "@opencoven/research-host-test/components/ui/live-region";
import { ResearchTabDesk } from "./research-tab-desk.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const renderers = [];
const selected = {
  id: "mission-a", title: "Research question", status: "running",
  iterations: [{ number: 1, sessionId: "executor-a" }],
};
function textOf(node) {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  return node?.children ? textOf(node.children) : "";
}
function element(openSession, mission = selected) {
  return createElement(LiveRegionProvider, null, createElement(ResearchTabDesk, {
    context: { activeFamiliar: { id: "familiar-sidebar" }, openSession },
    research: { selected: mission, missions: [mission], selectedId: mission.id },
    onNavigate: vi.fn(),
  }));
}
async function mount(openSession) {
  let renderer;
  await act(async () => { renderer = create(element(openSession)); });
  renderers.push(renderer);
  return renderer;
}
async function runChatCommand(renderer) {
  await act(async () => {
    renderer.root.findByType("input").props.onChange({ target: { value: "/chat" } });
  });
  const command = renderer.root.findByProps({ role: "menuitem" });
  expect(textOf(command)).toContain("/chat");
  await act(async () => command.props.onClick());
}
beforeEach(() => {
  const window = new EventTarget();
  window.localStorage = { getItem: () => null, setItem: vi.fn() };
  vi.stubGlobal("window", window);
  vi.stubGlobal("requestAnimationFrame", (callback) => { callback(); return 0; });
});
afterEach(async () => {
  await act(async () => { for (const renderer of renderers.splice(0)) renderer.unmount(); });
  vi.unstubAllGlobals();
});

test("/chat creates a discussion for the exact executor and navigates to the returned owner", async () => {
  const openSession = vi.fn();
  const fetcher = vi.fn(async () => new Response(JSON.stringify({
    ok: true, sessionId: "discussion-a", familiarId: "familiar-owner",
  })));
  vi.stubGlobal("fetch", fetcher);
  const renderer = await mount(openSession);
  await runChatCommand(renderer);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/flows/discussion", expect.objectContaining({
    method: "POST", body: JSON.stringify({ sessionId: "executor-a" }),
  }));
  expect(openSession).toHaveBeenCalledExactlyOnceWith("discussion-a", "familiar-owner");
});

test("evidence starts closed and remains one action away", async () => {
  const renderer = await mount(vi.fn());
  expect(renderer.root.findByType("section").props["data-evidence"]).toBe(false);
  act(() => renderer.root.findByProps({ "data-open-evidence": true }).props.onClick());
  expect(renderer.root.findByType("section").props["data-evidence"]).toBe(true);
});

test("evidence starts open on a wide screen (Cave #6922)", async () => {
  const queries: string[] = [];
  // The component suite runs without a DOM; give the desk the media query its
  // initialiser reads and inert listeners.
  vi.stubGlobal("window", {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: (query: string) => {
      queries.push(query);
      return { matches: query === "(min-width: 1600px)", media: query, addEventListener() {}, removeEventListener() {} };
    },
  });
  // afterEach unmounts first, then unstubs, so the stub outlives the desk.
  const renderer = await mount(vi.fn());
  expect(queries).toContain("(min-width: 1600px)");
  expect(renderer.root.findByType("section").props["data-evidence"]).toBe(true);
});

test("/chat surfaces API failure and never falls back to opening the executor", async () => {
  const openSession = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    ok: false, error: "Execution owner unavailable",
  }), { status: 503 })));
  const renderer = await mount(openSession);
  await runChatCommand(renderer);
  expect(openSession).not.toHaveBeenCalled();
  expect(textOf(renderer.toJSON())).toContain("Execution owner unavailable");
  expect(textOf(renderer.toJSON())).toContain("Couldn’t open discussion");
});

test("a late discussion response does not navigate away from a newly selected mission", async () => {
  const openSession = vi.fn();
  let resolve;
  vi.stubGlobal("fetch", vi.fn(() => new Promise((done) => { resolve = done; })));
  const renderer = await mount(openSession);
  await runChatCommand(renderer);
  await act(async () => renderer.update(element(openSession, {
    ...selected, id: "mission-b", iterations: [{ number: 1, sessionId: "executor-b" }],
  })));
  await act(async () => resolve(new Response(JSON.stringify({
    ok: true, sessionId: "discussion-a", familiarId: "familiar-owner",
  }))));
  expect(openSession).not.toHaveBeenCalled();
});

test("scope chips give one count per attention group and sum to All (Cave #6917)", async () => {
  const missions = [
    { ...selected, id: "m-checkpoint", status: "checkpoint" },
    { ...selected, id: "m-running", status: "running" },
    { ...selected, id: "m-failed", status: "failed" },
    { ...selected, id: "m-completed", status: "completed" },
  ];
  let renderer;
  await act(async () => {
    renderer = create(createElement(LiveRegionProvider, null, createElement(ResearchTabDesk, {
      context: { activeFamiliar: { id: "familiar-sidebar" }, openSession: vi.fn() },
      research: { selected: missions[0], missions, selectedId: missions[0].id },
      onNavigate: vi.fn(),
    })));
  });
  renderers.push(renderer);
  const group = renderer.root.findByProps({ "aria-label": "Filter runs by status" });
  const chips = group.findAllByType("button").map((chip) => chip.props["aria-label"]);
  expect(chips).toEqual([
    "All, 4 runs",
    "Running, 1 run",
    "Waiting on you, 1 run",
    "Failed, 1 run",
    "Finished, 1 run",
  ]);
  // The toolbar no longer repeats the chips as "N active · N need review".
  expect(textOf(renderer.toJSON())).not.toMatch(/active ·|need review/);
});
