import type { SidebarThreadStatus } from "../Sidebar.logic";

export type OfficeRoomKey =
  | "boss"
  | "open"
  | "scheduled"
  | "dorm"
  | "infirmary"
  | `group:${string}`;
export type OfficeQueueName = "approvals" | "requests";
export type OfficePose = "work" | "idle" | "queue" | "sleep" | "hurt";
export type OfficeMarker = "blocked" | "guest" | "done" | "offline" | null;

export interface OfficeAgentInput {
  readonly key: string;
  readonly parentKey: string | null;
  readonly status: SidebarThreadStatus;
  readonly ownsApproval: boolean;
  readonly ownsQuestion: boolean;
  readonly planToApprove: boolean;
  readonly unseenCompletion: boolean;
  readonly waitingSince: string | null;
  readonly tags: ReadonlyArray<string>;
  readonly isScheduled: boolean;
  readonly hidden: boolean;
}

export interface OfficePlacement {
  readonly key: string;
  readonly room: OfficeRoomKey;
  readonly pose: OfficePose;
  readonly queue: { readonly name: OfficeQueueName; readonly position: number } | null;
  readonly marker: OfficeMarker;
  readonly besideKey: string | null;
}

export interface OfficeModel {
  readonly rooms: ReadonlyArray<OfficeRoomKey>;
  readonly placements: ReadonlyArray<OfficePlacement>;
}

interface BasePlacement {
  readonly room: OfficeRoomKey;
  readonly pose: OfficePose;
  readonly queueName: OfficeQueueName | null;
  readonly marker: OfficeMarker;
}

function groupRoomKey(tag: string): OfficeRoomKey {
  return `group:${tag}`;
}

export function buildOfficeModel(input: {
  readonly agents: ReadonlyArray<OfficeAgentInput>;
  readonly officeTags: ReadonlyArray<string>;
  readonly deferredKeys: ReadonlyArray<string>;
}): OfficeModel {
  const agents = input.agents.filter((agent) => !agent.hidden);
  const byKey = new Map(agents.map((agent) => [agent.key, agent]));
  const offices = [...new Set(input.officeTags)].sort();
  const officeSet = new Set(offices);

  const rootOf = (agent: OfficeAgentInput): OfficeAgentInput => {
    const seen = new Set([agent.key]);
    let current = agent;
    while (current.parentKey !== null) {
      const parent = byKey.get(current.parentKey);
      if (parent === undefined || seen.has(parent.key)) break;
      seen.add(parent.key);
      current = parent;
    }
    return current;
  };

  const groupRoom = (agent: OfficeAgentInput): OfficeRoomKey => {
    const tag = rootOf(agent)
      .tags.filter((candidate) => officeSet.has(candidate))
      .toSorted()[0];
    return tag === undefined ? "open" : groupRoomKey(tag);
  };

  const queued = (queueName: OfficeQueueName): BasePlacement => ({
    room: "boss",
    pose: "queue",
    queueName,
    marker: null,
  });
  const atDesk = (agent: OfficeAgentInput, pose: OfficePose, marker: OfficeMarker) => ({
    room: groupRoom(agent),
    pose,
    queueName: null,
    marker,
  });

  const placeOne = (agent: OfficeAgentInput): BasePlacement => {
    switch (agent.status) {
      case "approval":
        return agent.ownsApproval ? queued("approvals") : atDesk(agent, "work", "blocked");
      case "input":
        return agent.ownsQuestion ? queued("requests") : atDesk(agent, "work", "blocked");
      case "request":
        return atDesk(agent, "idle", "guest");
      case "working":
      case "preparing":
      case "waiting":
        return agent.isScheduled
          ? { room: "scheduled", pose: "work", queueName: null, marker: null }
          : atDesk(agent, "work", null);
      case "failed":
      case "limited":
        return { room: "infirmary", pose: "hurt", queueName: null, marker: null };
      case "ready":
        return agent.planToApprove
          ? queued("approvals")
          : {
              room: "dorm",
              pose: "sleep",
              queueName: null,
              marker: agent.unseenCompletion ? "done" : null,
            };
      case "connecting":
      case "reconnecting":
      case "offline":
        return { room: "dorm", pose: "sleep", queueName: null, marker: "offline" };
    }
  };

  const base = new Map(agents.map((agent) => [agent.key, placeOne(agent)]));
  const deferredRank = new Map(input.deferredKeys.map((key, index) => [key, index]));
  const positions = new Map<string, number>();
  for (const queueName of ["approvals", "requests"] as const) {
    const line = agents
      .filter((agent) => base.get(agent.key)?.queueName === queueName)
      .toSorted((left, right) => {
        const leftDeferred = deferredRank.get(left.key);
        const rightDeferred = deferredRank.get(right.key);
        if (leftDeferred !== undefined || rightDeferred !== undefined) {
          if (leftDeferred === undefined) return -1;
          if (rightDeferred === undefined) return 1;
          return leftDeferred - rightDeferred;
        }
        if (left.waitingSince !== right.waitingSince) {
          if (left.waitingSince === null) return 1;
          if (right.waitingSince === null) return -1;
          return left.waitingSince < right.waitingSince ? -1 : 1;
        }
        return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
      });
    line.forEach((agent, index) => positions.set(agent.key, index + 1));
  }

  const placements = agents.map((agent): OfficePlacement => {
    const placement = base.get(agent.key)!;
    const parent = agent.parentKey === null ? undefined : base.get(agent.parentKey);
    const besideKey =
      placement.pose === "work" && parent !== undefined && parent.room === placement.room
        ? agent.parentKey
        : null;
    return {
      key: agent.key,
      room: placement.room,
      pose: placement.pose,
      queue:
        placement.queueName === null
          ? null
          : { name: placement.queueName, position: positions.get(agent.key)! },
      marker: placement.marker,
      besideKey,
    };
  });

  return {
    rooms: ["boss", ...offices.map(groupRoomKey), "open", "scheduled", "dorm", "infirmary"],
    placements,
  };
}
