import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

// Cave #6920: Research text stays on the type scale and the reader's
// integrity warning is never cut short.
const stylesRoot = new URL("../../styles/", import.meta.url);
const readerCss = readFileSync(new URL("research-reader.css", stylesRoot), "utf8");

function sheets(dir: URL): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sheets(new URL(`${entry.name}/`, dir))
      : entry.name.endsWith(".css") ? [new URL(entry.name, dir).pathname] : []);
}

test("every Research font size is a type token, except 16px form controls", () => {
  const offenders: string[] = [];
  for (const file of sheets(stylesRoot)) {
    const css = readFileSync(file, "utf8");
    for (const rule of css.split("}")) {
      const [selector = "", body = ""] = rule.split("{");
      const controls = /\b(input|select|textarea)\b/.test(selector);
      for (const match of body.matchAll(/font-size:\s*([^;]+);/g)) {
        const value = match[1].replace(/\s*!important$/, "").trim();
        if (/\d(\.\d+)?px/.test(value) && !(controls && value === "16px")) {
          offenders.push(`${file.split("/styles/")[1]}: ${selector.trim().split("\n").pop()} → ${value}`);
        }
      }
    }
  }
  assert.deepEqual(offenders, []);
});

function lastRule(css: string, selector: string, from = 0): string {
  const start = css.indexOf(`${selector} {`, from);
  assert.notEqual(start, -1, `missing rule ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}

test("the reader's integrity warning wraps instead of truncating", () => {
  const wrap = lastRule(readerCss, ".rr-integrity,\n.rr-integrity__label");
  assert.match(wrap, /white-space: normal;/);
  assert.match(wrap, /text-overflow: clip;/);
  // The chrome title gives way first.
  assert.match(lastRule(readerCss, ".rr-meta", readerCss.indexOf(".rr-integrity,\n.rr-integrity__label")), /flex: 1 1 0;/);
  const narrow = readerCss.slice(readerCss.indexOf("@container research-reader (max-width: 42rem)"));
  assert.match(lastRule(narrow, ".rr-integrity"), /max-width: none;/);
  assert.match(lastRule(narrow, ".rr-status"), /max-width: none;/);
});
