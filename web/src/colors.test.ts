import { describe, it, expect } from "vitest";
import { LABELS } from "../../server/classify.ts";
import { LABEL_COLOR, RESULT_COLOR, colorTokenCss, colorTokens, textOn } from "./colors.ts";
import { contrastRatio } from "./contrast.ts";

describe("colour tokens from colors.ts", () => {
  it("gives every label, and the engine, a CSS custom property with its colour", () => {
    const tokens = colorTokens();
    for (const label of LABELS) expect(tokens[`--label-${label.toLowerCase()}`]).toBe(LABEL_COLOR[label]);
    expect(tokens["--engine"]).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("gives every label badge a readable text colour (at least 4.5:1)", () => {
    const tokens = colorTokens();
    for (const label of LABELS) {
      const key = label.toLowerCase();
      expect(contrastRatio(tokens[`--on-label-${key}`]!, LABEL_COLOR[label])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("gives each game result a colour with readable letters (at least 4.5:1)", () => {
    const tokens = colorTokens();
    for (const result of ["win", "loss", "draw"] as const) {
      expect(tokens[`--result-${result}`]).toBe(RESULT_COLOR[result]);
      expect(contrastRatio(tokens[`--on-result-${result}`]!, RESULT_COLOR[result])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("writes the tokens as one :root rule for the page", () => {
    expect(colorTokenCss()).toMatch(/^:root \{\n/);
    expect(colorTokenCss()).toContain(`  --label-mistake: ${LABEL_COLOR.Mistake};`);
  });

  it("picks dark text on light colours and white text on dark ones", () => {
    expect(textOn("#f2c200")).not.toBe("#ffffff");
    expect(textOn("#a8101c")).toBe("#ffffff");
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
  });
});
