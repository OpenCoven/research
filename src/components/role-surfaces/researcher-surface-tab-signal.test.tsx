// @ts-nocheck — react-test-renderer has no declarations in this repository.
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ research: null, storedTab: "library" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn() }),
}));
// The other tabs load through next/dynamic; this test only reads the strip.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("./use-research-missions.ts", () => ({ useResearchMissions: () => state.research }));
vi.mock("@opencoven/research-host/lib/role-surface-state", () => ({ useRoleSurfaceState: () => [{}, vi.fn()] }));
vi.mock("@opencoven/research-host/lib/use-surface-history", () => ({ useTrackedSurfaceValue: ({ onRestore }) => onRestore }));
vi.mock("./research-tab-desk.tsx", () => ({ ResearchTabDesk: () => null }));
vi.mock("@opencoven/research-host/components/flow-executions-dialog", () => ({ FlowExecutionsDialog: () => null }));

import { ResearcherSurface } from "./researcher-surface.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const renderers = [];
function textOf(node) {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  return node?.children ? textOf(node.children) : "";
}
async function mount(storedTab, statuses) {
  state.storedTab = storedTab;
  state.research = {
    loading: false, error: null, selectedId: null, select: vi.fn(), load: vi.fn(),
    missions: statuses.map((status, index) => ({ id: `m${index}`, familiarId: "sage", status })),
  };
  let renderer;
  await act(async () => {
    renderer = create(createElement(ResearcherSurface, { context: {
      activeFamiliar: { id: "sage" }, runtimeState: { daemonRunning: true },
    } }));
  });
  renderers.push(renderer);
  return renderer;
}
function tabSignals(renderer) {
  return renderer.root.findAll((node) => node.props?.className === "research-desk__tab-signal");
}
beforeEach(() => {
  vi.stubGlobal("window", {
    localStorage: { getItem: () => state.storedTab, setItem: vi.fn() },
    location: { search: "", pathname: "/", hash: "" },
    history: { replaceState: vi.fn() },
  });
});
afterEach(async () => {
  await act(async () => renderers.splice(0).forEach((renderer) => renderer.unmount()));
  vi.unstubAllGlobals();
});

test("phones keep a Desk tab dot while a run waits on you outside the Desk (Cave #6917)", async () => {
  const renderer = await mount("library", ["checkpoint", "running"]);
  const signals = tabSignals(renderer);
  expect(signals).toHaveLength(1);
  expect(signals[0].findAll((node) => node.props?.className === "research-desk__tab-dot")).toHaveLength(1);
  // Spoken with the pill's words, so the tab reads "Desk — 1 waiting on you".
  expect(textOf(signals[0].children.map((child) => child.children ?? child))).toBe(" — 1 waiting on you");
});

test("the Desk tab carries no dot while the Desk is open or nothing waits", async () => {
  expect(tabSignals(await mount("desk", ["paused"]))).toHaveLength(0);
  expect(tabSignals(await mount("library", ["failed", "running"]))).toHaveLength(0);
});
