// @ts-nocheck — react-test-renderer has no declarations in this repository.
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ResearchMissionList } from "./research-mission-list.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const renderers = [];
const mission = (id, status) => ({
  id, status, title: `Run ${id}`, intent: "", mode: "deep",
  iterations: [], bounds: { maxIterations: 3 }, updatedAt: "2026-12-11T10:00:00.000Z",
});
function textOf(node) {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  return node?.children ? textOf(node.children) : "";
}
async function mount(missions, scope = "all") {
  let renderer;
  await act(async () => {
    renderer = create(createElement(ResearchMissionList, {
      missions, selectedId: null, loading: false, onSelect: vi.fn(),
      scope, onClearFilters: vi.fn(),
    }));
  });
  renderers.push(renderer);
  return renderer;
}
function sectionTitles(renderer) {
  return renderer.root
    .findAll((node) => node.props?.className === "research-mission-nav__section-title")
    .map((node) => textOf(node.children.map((child) => child.children ?? child)));
}
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback) => { callback(); return 0; });
});
afterEach(() => {
  for (const renderer of renderers.splice(0)) act(() => renderer.unmount());
  vi.unstubAllGlobals();
});

test("run list headings use the attention groups' words (Cave #6917)", async () => {
  const renderer = await mount([
    mission("checkpoint", "checkpoint"),
    mission("running", "running"),
    mission("failed", "failed"),
    mission("queued", "queued"),
    mission("completed", "completed"),
    mission("archived", "archived"),
  ]);
  expect(sectionTitles(renderer)).toEqual([
    "Running2",
    "Waiting on you1",
    "Failed1",
    "Finished1",
  ]);
  // Archived runs stay behind their own disclosure, as before.
  const toggle = renderer.root.findByProps({ className: "research-mission-nav__group-toggle focus-ring" });
  expect(textOf(renderer.toJSON())).not.toMatch(/Needs review|In progress|Recent/);
  expect(toggle.props["aria-expanded"]).toBe(false);
});

test("a group with no runs renders no heading", async () => {
  const renderer = await mount([
    mission("paused", "paused"),
    mission("cancelled", "cancelled"),
  ]);
  expect(sectionTitles(renderer)).toEqual(["Waiting on you1", "Finished1"]);
});
