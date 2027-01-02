import { describe, expect, it } from "vitest";
import { mergeById } from "./list";

const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);

describe("mergeById", () => {
  it("shows a newly created account once, not twice, after Show more", () => {
    const shown = [{ id: "new" }, { id: "ann" }, { id: "bea" }];
    expect(ids(mergeById(shown, [{ id: "cat" }, { id: "new" }]))).toEqual([
      "new",
      "ann",
      "bea",
      "cat",
    ]);
  });

  it("keeps the order and adds nothing when the page repeats itself", () => {
    const shown = [{ id: "ann" }, { id: "bea" }];
    expect(ids(mergeById(shown, shown))).toEqual(["ann", "bea"]);
    expect(ids(mergeById([], [{ id: "ann" }]))).toEqual(["ann"]);
    expect(ids(mergeById(shown, []))).toEqual(["ann", "bea"]);
  });
});
