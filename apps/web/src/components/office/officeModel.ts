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
export type OfficeMarker = "blocked" | "guest" | "done" | "offline" | "reminder" | null;
export type OfficeRole = "agent" | "manager";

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
  readonly role: OfficeRole;
  readonly room: OfficeRoomKey;
  readonly pose: OfficePose;
  readonly queue: { readonly name: OfficeQueueName; readonly position: number } | null;
  readonly marker: OfficeMarker;
  readonly besideKey: string | null;
}

export interface OfficeReminder {
  readonly managerKey: string;
  readonly overdueKeys: ReadonlyArray<string>;
  readonly since: string;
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

export function createOfficeRoomResolver(
  allAgents: ReadonlyArray<OfficeAgentInput>,
  officeTags: ReadonlyArray<string>,
): (agent: OfficeAgentInput) => OfficeRoomKey {
  const byKey = new Map(
    allAgents.filter((agent) => !agent.hidden).map((agent) => [agent.key, agent]),
  );
  const officeSet = new Set(officeTags);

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
  return groupRoom;
}

export function buildOfficeModel(input: {
  readonly agents: ReadonlyArray<OfficeAgentInput>;
  readonly officeTags: ReadonlyArray<string>;
  readonly deferredKeys: ReadonlyArray<string>;
  readonly managers?: Readonly<Record<string, string>>;
  readonly reminders?: ReadonlyArray<OfficeReminder>;
}): OfficeModel {
  const agents = input.agents.filter((agent) => !agent.hidden);
  const offices = [...new Set(input.officeTags)].sort();
  const officeSet = new Set(offices);
  const groupRoom = createOfficeRoomResolver(agents, offices);
  const managerOffice = new Map(
    Object.entries(input.managers ?? {})
      .filter(([tag]) => officeSet.has(tag))
      .map(([tag, key]) => [key, tag]),
  );
  const reminderSince = new Map(
    (input.reminders ?? []).map((reminder) => [reminder.managerKey, reminder.since]),
  );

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

  const placeManager = (agent: OfficeAgentInput, office: string): BasePlacement => {
    const own = placeOne(agent);
    if (own.queueName !== null) return own;
    if (reminderSince.has(agent.key)) {
      return { room: "boss", pose: "queue", queueName: "requests", marker: "reminder" };
    }
    return {
      room: groupRoomKey(office),
      pose: own.pose === "work" ? "work" : "idle",
      queueName: null,
      marker: own.marker === "blocked" || own.marker === "guest" ? own.marker : null,
    };
  };

  const base = new Map(
    agents.map((agent) => {
      const office = managerOffice.get(agent.key);
      return [agent.key, office === undefined ? placeOne(agent) : placeManager(agent, office)];
    }),
  );
  const waitingOf = (agent: OfficeAgentInput) =>
    base.get(agent.key)?.marker === "reminder"
      ? (reminderSince.get(agent.key) ?? null)
      : agent.waitingSince;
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
        const leftSince = waitingOf(left);
        const rightSince = waitingOf(right);
        if (leftSince !== rightSince) {
          if (leftSince === null) return 1;
          if (rightSince === null) return -1;
          return leftSince < rightSince ? -1 : 1;
        }
        return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
      });
    line.forEach((agent, index) => positions.set(agent.key, index + 1));
  }

  const placements = agents.map((agent): OfficePlacement => {
    const placement = base.get(agent.key)!;
    const parent = agent.parentKey === null ? undefined : base.get(agent.parentKey);
    const besideKey =
      placement.pose === "work" &&
      parent !== undefined &&
      parent.room === placement.room &&
      agent.parentKey !== null &&
      !managerOffice.has(agent.parentKey)
        ? agent.parentKey
        : null;
    return {
      key: agent.key,
      role: managerOffice.has(agent.key) ? "manager" : "agent",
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
