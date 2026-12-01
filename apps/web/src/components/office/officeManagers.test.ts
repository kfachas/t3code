import { describe, expect, it } from "vite-plus/test";

import { computeReminders, managerTasks } from "./officeManagers";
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

const waiting = (key: string, since: string, tags: ReadonlyArray<string> = ["paie"]) =>
  agent(key, { status: "input", ownsQuestion: true, waitingSince: since, tags });

const remind = (
  agents: ReadonlyArray<OfficeAgentInput>,
  acknowledged: Readonly<Record<string, string>> = {},
) => {
  const officeTags = ["paie", "infra"];
  const managers = { paie: "manager" };
  const model = buildOfficeModel({ agents, officeTags, deferredKeys: [] });
  return computeReminders({
    model,
    agents,
    officeTags,
    managers,
    now: "2026-12-01T10:00:00.000Z",
    thresholdMinutes: 30,
    acknowledged,
  });
};

const manager = agent("manager", { tags: ["paie"] });

describe("computeReminders", () => {
  it("reminds when a request of the office waits longer than the threshold", () => {
    expect(remind([manager, waiting("a", "2026-12-01T09:20:00.000Z")])).toEqual([
      { managerKey: "manager", overdueKeys: ["a"], since: "2026-12-01T09:20:00.000Z" },
    ]);
  });

  it("does not remind under the threshold", () => {
    expect(remind([manager, waiting("a", "2026-12-01T09:40:00.000Z")])).toEqual([]);
  });

  it("only counts agents whose lineage root is in the manager office", () => {
    const agents = [
      manager,
      waiting("infra-agent", "2026-12-01T08:00:00.000Z", ["infra"]),
      agent("root", { tags: ["infra"] }),
      waiting("child", "2026-12-01T08:00:00.000Z", []),
    ];
    agents[3] = { ...agents[3]!, parentKey: "root" };
    expect(remind(agents)).toEqual([]);
  });

  it("hides a reminder acknowledged after the latest overdue request", () => {
    const agents = [manager, waiting("a", "2026-12-01T09:00:00.000Z")];
    expect(remind(agents, { manager: "2026-12-01T09:50:00.000Z" })).toEqual([]);
  });

  it("shows it again when a newer request becomes overdue", () => {
    const agents = [
      manager,
      waiting("a", "2026-12-01T09:00:00.000Z"),
      waiting("b", "2026-12-01T09:25:00.000Z"),
    ];
    expect(remind(agents, { manager: "2026-12-01T09:10:00.000Z" })).toEqual([
      { managerKey: "manager", overdueKeys: ["a", "b"], since: "2026-12-01T09:00:00.000Z" },
    ]);
  });
});

describe("buildOfficeModel with managers", () => {
  it("seats a manager at the manager desk of its office", () => {
    const model = buildOfficeModel({
      agents: [agent("manager", { status: "ready", tags: ["paie"] })],
      officeTags: ["paie"],
      deferredKeys: [],
      managers: { paie: "manager" },
    });
    expect(model.placements[0]).toMatchObject({
      key: "manager",
      room: "group:paie",
      role: "manager",
      pose: "idle",
      queue: null,
    });
  });

  it("queues a reminding manager in the requests line with a reminder marker", () => {
    const model = buildOfficeModel({
      agents: [agent("manager", { tags: ["paie"] }), waiting("a", "2026-12-01T09:20:00.000Z")],
      officeTags: ["paie"],
      deferredKeys: [],
      managers: { paie: "manager" },
      reminders: [{ managerKey: "manager", overdueKeys: ["a"], since: "2026-12-01T09:00:00.000Z" }],
    });
    expect(model.placements.find((placement) => placement.key === "manager")).toMatchObject({
      room: "boss",
      role: "manager",
      marker: "reminder",
      queue: { name: "requests", position: 1 },
    });
  });
});

describe("managerTasks", () => {
  it("finds the enabled tasks bound to a manager thread", () => {
    const tasks = [
      { environmentId: "env", id: "t1", threadKey: "env:manager", enabled: true },
      { environmentId: "env", id: "t2", threadKey: "env:manager", enabled: false },
      { environmentId: "env", id: "t3", threadKey: "env:other", enabled: true },
      { environmentId: "env", id: "t4", threadKey: null, enabled: true },
    ];
    expect(managerTasks(tasks, "env:manager").map((task) => task.id)).toEqual(["t1"]);
  });
});
