import { describe, it, expect } from "vitest";
import { withHidden } from "../../src/domain/hidden";

const LETTER = { id: "as_1", label: "Letter (v1)" };

describe("withHidden", () => {
  it("adds a choice for what is chosen and kept from a viewer, so that the field can say so", () => {
    expect(withHidden([], ["ct_1", "ct_2"], false)).toEqual([{ id: "ct_1", label: "Hidden from you" }, { id: "ct_2", label: "Hidden from you" }]);
  });

  it("adds none for nothing, nor for a record that is there", () => {
    expect(withHidden([LETTER], [undefined, "", "as_1"], false)).toEqual([LETTER]);
  });

  it("adds none for an editor, to whom a missing record is missing", () => {
    expect(withHidden([LETTER], ["as_2"], true)).toEqual([LETTER]);
  });
});
