import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Cave #6922: the Research Desk at wide and narrow widths.
const surface = readFileSync(new URL("./researcher-surface.tsx", import.meta.url), "utf8");
const deskTab = readFileSync(new URL("./research-tab-desk.tsx", import.meta.url), "utf8");
const deskCss = readFileSync(new URL("../../styles/globals/surface-research-desk.css", import.meta.url), "utf8");
const readerCss = readFileSync(new URL("../../styles/research-reader.css", import.meta.url), "utf8");

function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `missing rule ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}

test("reader tables keep to the prose column and scroll inside it", () => {
  const block = rule(readerCss, ".research-reader .rr-krblock");
  // Same edge as the code block beside it; the frame inside already scrolls.
  assert.match(block, /width: calc\(100% - var\(--research-evidence-edge-reserve\)\);/);
  assert.match(block, /max-width: calc\(100% - var\(--research-evidence-edge-reserve\)\);/);
  assert.doesNotMatch(block, /--rr-paper-pad-inline/);
  assert.match(rule(readerCss, ".rr-krframe"), /overflow: auto;/);
});

test("on the Desk tab the tab strip shares the toolbar's edges", () => {
  assert.match(surface, /<div className="research-desk" data-tab=\{activeTab\}>/);
  // Every other tab keeps the centred reading column.
  assert.match(deskCss, /\.research-desk \.research-desk__tabs,[\s\S]*?\{ padding-inline: var\(--research-page-inset\); \}/);
  const base = deskCss.indexOf('.research-desk[data-tab="desk"] .research-desk__tabs { padding-inline: var(--space-5); }');
  const compact = deskCss.indexOf('.research-desk[data-tab="desk"] .research-desk__tabs { padding-inline: var(--space-4); }');
  const phone = deskCss.indexOf('.research-desk[data-tab="desk"] .research-desk__tabs { padding-inline: var(--space-3); }');
  assert.ok(base > deskCss.indexOf("--research-page-inset:"), "Desk override follows the centred inset");
  assert.ok(compact > base && phone > compact, "the container-query steps follow the base rule, as the toolbar's do");
});

test("evidence opens by default on wide screens", () => {
  assert.match(deskTab, /const WIDE_EVIDENCE_QUERY = "\(min-width: 1600px\)";/);
  assert.match(deskTab, /useState\(wideEvidenceDefault\)/);
  // Switching familiar resets the desk to the same default, not to closed.
  assert.match(deskTab, /setEvidenceOpen\(wideEvidenceDefault\(\)\);\n  \}, \[familiarId\]\);/);
  assert.match(deskTab, /typeof window\.matchMedia === "function"\s*&& window\.matchMedia\(WIDE_EVIDENCE_QUERY\)\.matches/);
});
