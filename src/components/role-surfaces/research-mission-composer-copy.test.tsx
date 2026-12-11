// The mode picker's option details join a description and the plan meta into
// one line; the second sentence used to start lowercase ("…checkpoints you
// review. up to 6 passes", Cave #6919).
import { describe, expect, test } from "vitest";

import { modeOptionDetail } from "./research-mission-composer.tsx";

describe("mode option details read as sentences (Cave #6919)", () => {
  test("the deep loop's plan meta starts its own sentence", () => {
    expect(modeOptionDetail("autoresearch")).toBe(
      "Iterative research with checkpoints you review. Up to 6 passes · 240 min · 12 sources.",
    );
  });

  test("every mode's detail capitalises its second sentence", () => {
    for (const mode of ["brief", "sweep", "paper", "autoresearch"] as const) {
      expect(modeOptionDetail(mode)).toMatch(/\. [A-Z0-9]/);
    }
  });
});
