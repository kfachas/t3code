import { describe, expect, it } from "vite-plus/test";

import { buildOfficeModel, type OfficeAgentInput } from "./officeModel";

const agent = (key: string, overrides: Partial<OfficeAgentInput> = {}): OfficeAgentInput => ({
  key,
  parentKey: null,
  status: "working",
  ownsApproval: false,
  ownsQuestion: false,
  planToApprove: false,
  unseenCompletion: false,
  waitingSince: null,
  tags: [],
  isScheduled: false,
  hidden: false,
  ...overrides,
});

const place = (
  agents: ReadonlyArray<OfficeAgentInput>,
  officeTags: ReadonlyArray<string> = [],
  deferredKeys: ReadonlyArray<string> = [],
) => buildOfficeModel({ agents, officeTags, deferredKeys });

const placementOf = (model: ReturnType<typeof place>, key: string) =>
  model.placements.find((placement) => placement.key === key);

describe("buildOfficeModel", () => {
  it("places an owned approval in the approvals queue", () => {
    const model = place([agent("a", { status: "approval", ownsApproval: true })]);
    expect(placementOf(model, "a")).toMatchObject({
      room: "boss",
      pose: "queue",
      queue: { name: "approvals", position: 1 },
      marker: null,
    });
  });

  it("places a plan waiting for validation in the approvals queue", () => {
    const model = place([agent("a", { status: "ready", planToApprove: true })]);
    expect(placementOf(model, "a")).toMatchObject({
      room: "boss",
      pose: "queue",
      queue: { name: "approvals", position: 1 },
    });
  });

  it("places an owned question in the requests queue", () => {
    const model = place([agent("a", { status: "input", ownsQuestion: true })]);
    expect(placementOf(model, "a")).toMatchObject({
      room: "boss",
      pose: "queue",
      queue: { name: "requests", position: 1 },
    });
  });

  it("keeps an ancestor blocked by a subagent approval at its desk", () => {
    const model = place([agent("a", { status: "approval", tags: ["paie"] })], ["paie"]);
    expect(placementOf(model, "a")).toEqual({
      key: "a",
      role: "agent",
      room: "group:paie",
      pose: "work",
      queue: null,
      marker: "blocked",
      besideKey: null,
    });
  });

  it("orders each queue by waitingSince then pushes deferred keys last", () => {
    const model = place(
      [
        agent("a", {
          status: "approval",
          ownsApproval: true,
          waitingSince: "2026-12-01T08:00:00.000Z",
        }),
        agent("b", {
          status: "approval",
          ownsApproval: true,
          waitingSince: "2026-12-01T07:00:00.000Z",
        }),
        agent("c", { status: "approval", ownsApproval: true, waitingSince: null }),
      ],
      [],
      ["b"],
    );
    expect(placementOf(model, "a")?.queue).toEqual({ name: "approvals", position: 1 });
    expect(placementOf(model, "c")?.queue).toEqual({ name: "approvals", position: 2 });
    expect(placementOf(model, "b")?.queue).toEqual({ name: "approvals", position: 3 });
  });

  it("sends a scheduled working agent to the scheduled room", () => {
    const model = place(
      [agent("a", { status: "working", isScheduled: true, tags: ["paie"] })],
      ["paie"],
    );
    expect(placementOf(model, "a")).toMatchObject({ room: "scheduled", pose: "work" });
  });

  it("keeps idle agents dozing at their desk with a done star when unseen", () => {
    const model = place(
      [
        agent("a", { status: "ready", unseenCompletion: true, tags: ["paie"] }),
        agent("b", { status: "ready" }),
      ],
      ["paie"],
    );
    expect(placementOf(model, "a")).toMatchObject({
      room: "group:paie",
      pose: "sleep",
      marker: "done",
    });
    expect(placementOf(model, "b")).toMatchObject({ room: "open", pose: "sleep", marker: null });
  });

  it("sends failed and limited agents to the infirmary", () => {
    const model = place([agent("a", { status: "failed" }), agent("b", { status: "limited" })]);
    expect(placementOf(model, "a")).toMatchObject({ room: "infirmary", pose: "hurt" });
    expect(placementOf(model, "b")).toMatchObject({ room: "infirmary", pose: "hurt" });
  });

  it("keeps guest messages at the desk with an envelope", () => {
    const model = place([agent("a", { status: "request" })]);
    expect(placementOf(model, "a")).toMatchObject({ room: "open", pose: "idle", marker: "guest" });
  });

  it("marks disconnected agents offline at their desk", () => {
    const model = place([agent("a", { status: "offline" })]);
    expect(placementOf(model, "a")).toMatchObject({
      room: "open",
      pose: "sleep",
      marker: "offline",
    });
  });

  it("uses the first office tag alphabetically and ignores non-office tags", () => {
    const model = place([agent("a", { tags: ["zeta", "ops", "random"] })], ["ops", "zeta"]);
    expect(placementOf(model, "a")?.room).toBe("group:ops");
  });

  it("falls back to the open space when an office tag is no longer promoted", () => {
    const model = place([agent("a", { tags: ["paie"] })], []);
    expect(placementOf(model, "a")?.room).toBe("open");
  });

  it("puts a subagent in its root's office beside its parent", () => {
    const model = place(
      [
        agent("root", { tags: ["paie"] }),
        agent("child", { parentKey: "root" }),
        agent("grandchild", { parentKey: "child" }),
      ],
      ["paie"],
    );
    expect(placementOf(model, "child")).toMatchObject({ room: "group:paie", besideKey: "root" });
    expect(placementOf(model, "grandchild")).toMatchObject({
      room: "group:paie",
      besideKey: "child",
    });
  });

  it("places an orphan subagent with its own tags when its parent is absent", () => {
    const model = place([agent("child", { parentKey: "gone", tags: ["infra"] })], ["infra"]);
    expect(placementOf(model, "child")).toMatchObject({ room: "group:infra", besideKey: null });
  });

  it("lists every promoted office even when empty, in order", () => {
    expect(place([], ["zeta", "alpha"]).rooms).toEqual([
      "boss",
      "group:alpha",
      "group:zeta",
      "open",
      "scheduled",
      "infirmary",
    ]);
  });

  it("omits hidden agents", () => {
    const model = place([agent("a", { hidden: true })]);
    expect(model.placements).toEqual([]);
  });
});
