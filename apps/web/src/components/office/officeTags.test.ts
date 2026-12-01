import { describe, expect, it } from "vite-plus/test";

import { deriveOffices, officeNameOf, officeTagOf } from "./officeTags";

const thread = (
  key: string,
  tags: ReadonlyArray<string>,
  createdAt = "2026-12-01T08:00:00.000Z",
  hidden = false,
) => ({ key, tags, createdAt, hidden });

describe("office tags", () => {
  it("reads an office name only from a prefixed tag", () => {
    expect(officeNameOf("bureau/paie")).toBe("paie");
    expect(officeNameOf("paie")).toBeNull();
    expect(officeNameOf("bureau/")).toBeNull();
    expect(officeTagOf("infra")).toBe("bureau/infra");
  });

  it("lists every office carried by a visible thread, sorted", () => {
    const { officeNames } = deriveOffices([
      thread("a", ["bureau/paie", "random"]),
      thread("b", ["bureau/infra"]),
      thread("c", ["bureau/archive-only"], undefined, true),
    ]);
    expect(officeNames).toEqual(["infra", "paie"]);
  });

  it("names the manager of an office from the manager tag", () => {
    const { managers } = deriveOffices([
      thread("a", ["bureau/paie"]),
      thread("m", ["bureau/paie", "manager"]),
    ]);
    expect(managers).toEqual({ paie: "m" });
  });

  it("ignores a manager tag without an office", () => {
    expect(deriveOffices([thread("m", ["manager"])]).managers).toEqual({});
  });

  it("keeps the oldest manager when an office has two", () => {
    const { managers } = deriveOffices([
      thread("late", ["bureau/paie", "manager"], "2026-12-02T08:00:00.000Z"),
      thread("early", ["bureau/paie", "manager"], "2026-11-30T08:00:00.000Z"),
    ]);
    expect(managers).toEqual({ paie: "early" });
  });

  it("makes a manager in several offices the manager of its first office only", () => {
    const { managers } = deriveOffices([thread("m", ["bureau/zeta", "bureau/alpha", "manager"])]);
    expect(managers).toEqual({ alpha: "m" });
  });
});
