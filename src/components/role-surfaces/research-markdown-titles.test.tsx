import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("@opencoven/research-host/components/message-bubble", () => ({
  MarkdownBlock: ({ text }: { text: string }) => createElement("article", null, text),
}));

const { ClampedMarkdown } = await import("./research-clamped-markdown.tsx");
const { ResearchTopicCard } = await import("./research-topic-card.tsx");

let renderer: ReactTestRenderer | null = null;
afterEach(() => { act(() => renderer?.unmount()); renderer = null; });

test("a topic card names the topic without its markdown marks", () => {
  const proposal = {
    title: "## Deep research: **local** `Kokoro` voices",
    question: "Which voice reads best?",
    whyNow: "New voices shipped.",
    scores: { visibleTotal: 1 },
    evidence: [],
    counterevidence: [],
    relatedMissionIds: [],
    suggested: { mode: "brief" },
  } as unknown as Parameters<typeof ResearchTopicCard>[0]["proposal"];
  const html = renderToStaticMarkup(createElement(ResearchTopicCard, {
    proposal, onUse: () => {}, onDismiss: () => {}, onEditQuestion: () => {},
  } as Parameters<typeof ResearchTopicCard>[0]));
  expect(html).toContain("<h3>Deep research: local Kokoro voices</h3>");
});

test("a long brief is formatted, opens in place, and a new one starts closed", () => {
  const box = { scrollHeight: 400, clientHeight: 80, firstElementChild: null };
  act(() => {
    renderer = create(createElement(ClampedMarkdown, { text: "# Brief", lines: 4 }), { createNodeMock: () => box });
  });
  const button = () => renderer!.root.findByType("button");
  expect(renderer!.root.findByType("article").children).toEqual(["# Brief"]);
  expect(button().props["aria-expanded"]).toBe(false);
  act(() => button().props.onClick());
  expect(button().children).toEqual(["View less"]);
  act(() => renderer!.update(createElement(ClampedMarkdown, { text: "# Another", lines: 4 })));
  expect(button().props["aria-expanded"]).toBe(false);
});
