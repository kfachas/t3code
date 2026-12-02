import { describe, expect, it } from "vite-plus/test";

import { buildOfficeGraph } from "./officeGraph";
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

const graphOf = (
  agents: ReadonlyArray<OfficeAgentInput>,
  officeTags: ReadonlyArray<string> = [],
  managers: Readonly<Record<string, string>> = {},
) => {
  const model = buildOfficeModel({ agents, officeTags, deferredKeys: [], managers });
  return buildOfficeGraph({
    agents,
    placements: model.placements,
    officeTags,
    details: (key) => ({ label: key.toUpperCase(), workingSince: null }),
  });
};

const nodeOf = (graph: ReturnType<typeof graphOf>, key: string) =>
  graph.nodes.find((node) => node.key === key);

describe("buildOfficeGraph", () => {
  it("keeps a waiting agent in its office with its queue position", () => {
    const graph = graphOf(
      [agent("a", { status: "approval", ownsApproval: true, tags: ["paie"] })],
      ["paie"],
    );
    expect(nodeOf(graph, "a")).toMatchObject({
      office: "paie",
      status: "approval",
      queuePosition: 1,
      label: "A",
    });
  });

  it("maps each placement to a graph status", () => {
    const graph = graphOf([
      agent("work"),
      agent("plan", { status: "input", ownsQuestion: true }),
      agent("cron", { isScheduled: true }),
      agent("down", { status: "failed" }),
      agent("rest", { status: "ready", unseenCompletion: true }),
      agent("gone", { status: "offline" }),
      agent("mail", { status: "request" }),
    ]);
    expect(Object.fromEntries(graph.nodes.map((node) => [node.key, node.status]))).toEqual({
      work: "working",
      plan: "question",
      cron: "scheduled",
      down: "failed",
      rest: "idle",
      gone: "offline",
      mail: "guest",
    });
    expect(nodeOf(graph, "rest")?.done).toBe(true);
  });

  it("puts a subagent in the office of its root and links it to its parent", () => {
    const graph = graphOf(
      [agent("root", { tags: ["infra"] }), agent("child", { parentKey: "root" })],
      ["infra"],
    );
    expect(nodeOf(graph, "child")).toMatchObject({ office: "infra", parentKey: "root" });
    expect(graph.links).toContainEqual({ from: "root", to: "child", kind: "lineage" });
  });

  it("links a manager to the root agents of its office only", () => {
    const graph = graphOf(
      [
        agent("boss", { tags: ["paie"] }),
        agent("root", { tags: ["paie"] }),
        agent("child", { parentKey: "root" }),
        agent("elsewhere", { tags: ["infra"] }),
      ],
      ["paie", "infra"],
      { paie: "boss" },
    );
    expect(nodeOf(graph, "boss")?.manager).toBe(true);
    expect(graph.links.filter((link) => link.kind === "office")).toEqual([
      { from: "boss", to: "root", kind: "office" },
    ]);
  });

  it("drops the parent link when the parent is hidden", () => {
    const graph = graphOf([agent("root", { hidden: true }), agent("child", { parentKey: "root" })]);
    expect(nodeOf(graph, "child")?.parentKey).toBeNull();
    expect(graph.links).toEqual([]);
  });

  it("leaves untagged agents without an office", () => {
    expect(nodeOf(graphOf([agent("a")]), "a")?.office).toBeNull();
  });
});
