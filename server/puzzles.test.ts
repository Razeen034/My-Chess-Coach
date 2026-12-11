import { describe, it, expect } from "vitest";
import { weaknessOf } from "./puzzles.ts";
import type { Fact } from "./reasons.ts";

// Only `kind` matters for the Weakness; the other fields are filled in just enough to type-check.
const fact = (kind: Fact["kind"]) => ({ kind, text: "" }) as Fact;
const tag = (...kinds: Fact["kind"][]) => weaknessOf({ facts: kinds.map(fact) });

describe("the Weakness an error shows", () => {
  it.each([
    ["allowedMate", "allowingMates"],
    ["missedMate", "missingMates"],
    ["missedFork", "missingForks"],
    ["hangingPiece", "undefendedPieces"],
    ["ignoredThreat", "ignoringThreats"],
    ["missedCapture", "missingFreeMaterial"],
    ["missedPunishment", "notPunishing"],
    ["positionWorse", "general"],
    ["materialLost", "general"],
  ] as const)("%s alone is %s", (kind, weakness) => {
    expect(tag(kind)).toBe(weakness);
  });

  it("prefers a specific fact to a missed punishment, whichever comes first", () => {
    expect(tag("missedPunishment", "missedCapture")).toBe("missingFreeMaterial");
    expect(tag("missedPunishment", "ignoredThreat")).toBe("ignoringThreats");
  });

  it("prefers a missed punishment to a worse position or lost material", () => {
    expect(tag("missedPunishment", "materialLost")).toBe("notPunishing");
  });

  it("prefers a specific fact to lost material", () => {
    expect(tag("materialLost", "missedCapture")).toBe("missingFreeMaterial");
  });

  it("puts mates first: allowing one outweighs an ignored threat", () => {
    expect(tag("allowedMate", "ignoredThreat")).toBe("allowingMates");
  });
});
