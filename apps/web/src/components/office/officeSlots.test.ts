import { describe, expect, it } from "vite-plus/test";

import { buildOfficeLayout } from "./officeLayout";
import type { OfficePlacement } from "./officeModel";
import { assignOfficeSlots } from "./officeSlots";

const layout = buildOfficeLayout([
  { key: "boss", occupants: 0, queues: { approvals: 3, requests: 1 } },
  { key: "group:paie", occupants: 6 },
  { key: "open", occupants: 2 },
]);

const placement = (key: string, overrides: Partial<OfficePlacement> = {}): OfficePlacement => ({
  key,
  role: "agent",
  room: "group:paie",
  pose: "work",
  queue: null,
  marker: null,
  besideKey: null,
  ...overrides,
});

const cell = (point: { x: number; y: number }) => `${point.x},${point.y}`;

describe("assignOfficeSlots", () => {
  it("gives each sibling subagent its own cell", () => {
    const assigned = assignOfficeSlots(
      layout,
      [
        placement("root"),
        placement("a", { besideKey: "root" }),
        placement("b", { besideKey: "root" }),
        placement("c", { besideKey: "root" }),
      ],
      new Map(),
    );
    const cells = ["root", "a", "b", "c"].map((key) => cell(assigned.get(key)!.slot));
    expect(new Set(cells).size).toBe(4);
  });

  it("places a grandchild listed before its parent", () => {
    const assigned = assignOfficeSlots(
      layout,
      [
        placement("grandchild", { besideKey: "child" }),
        placement("child", { besideKey: "root" }),
        placement("root"),
      ],
      new Map(),
    );
    expect([...assigned.keys()].toSorted()).toEqual(["child", "grandchild", "root"]);
    const cells = [...assigned.values()].map((entry) => cell(entry.slot));
    expect(new Set(cells).size).toBe(3);
  });

  it("only uses walkable cells", () => {
    const assigned = assignOfficeSlots(
      layout,
      [
        placement("root"),
        placement("a", { besideKey: "root" }),
        placement("b", { besideKey: "root" }),
      ],
      new Map(),
    );
    for (const entry of assigned.values()) {
      expect(layout.walkable[entry.slot.y * layout.cols + entry.slot.x]).toBe(true);
    }
  });

  it("keeps an agent on its previous desk", () => {
    const first = assignOfficeSlots(layout, [placement("a"), placement("b")], new Map());
    const previous = new Map([["b", first.get("b")!.slotId]]);
    const second = assignOfficeSlots(layout, [placement("new"), placement("b")], previous);
    expect(second.get("b")!.slotId).toBe(first.get("b")!.slotId);
  });

  it("puts a queued agent on its lane position", () => {
    const boss = layout.rooms.find((room) => room.key === "boss")!;
    const lane = boss.slots.filter((slot) => slot.kind === "queue" && slot.queue === "approvals");
    const assigned = assignOfficeSlots(
      layout,
      [placement("q", { room: "boss", pose: "queue", queue: { name: "approvals", position: 2 } })],
      new Map(),
    );
    expect(assigned.get("q")!.slot).toEqual({ x: lane[1]!.x, y: lane[1]!.y });
  });

  it("seats a manager at the manager desk", () => {
    const room = layout.rooms.find((candidate) => candidate.key === "group:paie")!;
    const desk = room.slots.find((slot) => slot.kind === "managerDesk")!;
    const assigned = assignOfficeSlots(
      layout,
      [placement("m", { role: "manager", pose: "idle" })],
      new Map(),
    );
    expect(assigned.get("m")).toMatchObject({ slot: { x: desk.x, y: desk.y }, seated: true });
  });
});
