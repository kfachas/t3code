import {
  createOfficeRoomResolver,
  type OfficeAgentInput,
  type OfficePlacement,
} from "./officeModel";

export type GraphStatus =
  | "working"
  | "scheduled"
  | "approval"
  | "question"
  | "reminder"
  | "blocked"
  | "guest"
  | "failed"
  | "idle"
  | "offline";

export interface OfficeGraphNode {
  readonly key: string;
  readonly label: string;
  readonly office: string | null;
  readonly status: GraphStatus;
  readonly manager: boolean;
  readonly parentKey: string | null;
  readonly done: boolean;
  readonly workingSince: string | null;
  readonly queuePosition: number | null;
}

export interface OfficeGraphLink {
  readonly from: string;
  readonly to: string;
  readonly kind: "lineage" | "office";
}

export interface OfficeGraph {
  readonly nodes: ReadonlyArray<OfficeGraphNode>;
  readonly links: ReadonlyArray<OfficeGraphLink>;
  readonly offices: ReadonlyArray<string>;
}

const GROUP_PREFIX = "group:";

function graphStatusOf(placement: OfficePlacement): GraphStatus {
  if (placement.marker === "reminder") return "reminder";
  if (placement.queue !== null)
    return placement.queue.name === "approvals" ? "approval" : "question";
  if (placement.marker === "blocked") return "blocked";
  if (placement.marker === "guest") return "guest";
  if (placement.marker === "offline") return "offline";
  switch (placement.pose) {
    case "work":
      return placement.room === "scheduled" ? "scheduled" : "working";
    case "hurt":
      return "failed";
    default:
      return "idle";
  }
}

export function buildOfficeGraph(input: {
  readonly agents: ReadonlyArray<OfficeAgentInput>;
  readonly placements: ReadonlyArray<OfficePlacement>;
  readonly officeTags: ReadonlyArray<string>;
  readonly details: (key: string) => {
    readonly label: string;
    readonly workingSince: string | null;
  };
}): OfficeGraph {
  const agents = new Map(input.agents.map((agent) => [agent.key, agent]));
  const roomOf = createOfficeRoomResolver(input.agents, input.officeTags);
  const visible = new Set(input.placements.map((placement) => placement.key));

  const nodes = input.placements.flatMap((placement): Array<OfficeGraphNode> => {
    const agent = agents.get(placement.key);
    if (agent === undefined) return [];
    const room = roomOf(agent);
    const details = input.details(placement.key);
    return [
      {
        key: placement.key,
        label: details.label,
        office: room.startsWith(GROUP_PREFIX) ? room.slice(GROUP_PREFIX.length) : null,
        status: graphStatusOf(placement),
        manager: placement.role === "manager",
        parentKey:
          agent.parentKey !== null && visible.has(agent.parentKey) ? agent.parentKey : null,
        done: placement.marker === "done",
        workingSince: details.workingSince,
        queuePosition: placement.queue?.position ?? null,
      },
    ];
  });

  const managerOf = new Map(
    nodes.flatMap((node) =>
      node.manager && node.office !== null ? [[node.office, node.key]] : [],
    ),
  );
  const links = nodes.flatMap((node): Array<OfficeGraphLink> => {
    if (node.parentKey !== null) return [{ from: node.parentKey, to: node.key, kind: "lineage" }];
    const manager = node.office === null ? undefined : managerOf.get(node.office);
    if (manager === undefined || node.manager) return [];
    return [{ from: manager, to: node.key, kind: "office" }];
  });

  return { nodes, links, offices: [...new Set(input.officeTags)].toSorted() };
}
