import { describe, expect, it } from "vite-plus/test";

import {
  deriveOffices,
  isValidOfficeName,
  officeMoveChanges,
  officeNameOf,
  officeTagOf,
} from "./officeTags";

const thread = (
  key: string,
  tags: ReadonlyArray<string>,
  createdAt = "2026-12-01T08:00:00.000Z",
  hidden = false,
  archived = false,
) => ({ key, tags, createdAt, hidden, archived });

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

describe("office validation and moves", () => {
  it("rejects an empty or too long office name", () => {
    expect(isValidOfficeName("")).toBe(false);
    expect(isValidOfficeName("   ")).toBe(false);
    expect(isValidOfficeName("a".repeat(57))).toBe(true);
    expect(isValidOfficeName("a".repeat(58))).toBe(false);
    expect(isValidOfficeName("paie")).toBe(true);
  });

  it("moves an agent by swapping its office tag only", () => {
    expect(officeMoveChanges(["bureau/paie", "random"], "infra")).toEqual([
      { tag: "bureau/paie", tagged: false },
      { tag: "bureau/infra", tagged: true },
    ]);
  });

  it("drops the manager tag when a manager moves or leaves", () => {
    expect(officeMoveChanges(["bureau/paie", "manager"], "infra")).toEqual([
      { tag: "bureau/paie", tagged: false },
      { tag: "manager", tagged: false },
      { tag: "bureau/infra", tagged: true },
    ]);
    expect(officeMoveChanges(["bureau/paie", "manager"], null)).toEqual([
      { tag: "bureau/paie", tagged: false },
      { tag: "manager", tagged: false },
    ]);
  });

  it("changes nothing when an agent is moved to its own office", () => {
    expect(officeMoveChanges(["bureau/paie", "manager"], "paie")).toEqual([]);
  });
});

describe("managers while hidden", () => {
  it("keeps a snoozed manager as the manager of its office", () => {
    const { managers, officeNames } = deriveOffices([
      thread("a", ["bureau/paie"]),
      thread("m", ["bureau/paie", "manager"], "2026-11-01T08:00:00.000Z", true),
      thread("n", ["bureau/paie", "manager"], "2026-12-02T08:00:00.000Z"),
    ]);
    expect(managers).toEqual({ paie: "m" });
    expect(officeNames).toEqual(["paie"]);
  });

  it("ignores an archived manager", () => {
    const { managers } = deriveOffices([
      thread("m", ["bureau/paie", "manager"], "2026-11-01T08:00:00.000Z", true, true),
      thread("n", ["bureau/paie", "manager"], "2026-12-02T08:00:00.000Z"),
    ]);
    expect(managers).toEqual({ paie: "n" });
  });
});
