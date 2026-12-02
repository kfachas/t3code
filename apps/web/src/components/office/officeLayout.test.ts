import { describe, expect, it } from "vite-plus/test";

import { buildOfficeLayout } from "./officeLayout";
import { findPath, nearestWalkable } from "./officePath";

const sampleRooms = [
  { key: "boss", occupants: 0, queues: { approvals: 2, requests: 1 } },
  { key: "group:paie", occupants: 5 },
  { key: "group:infra", occupants: 1 },
  { key: "open", occupants: 9 },
  { key: "scheduled", occupants: 2 },
  { key: "lounge", occupants: 0 },
] as const;

describe("buildOfficeLayout", () => {
  it("gives every room enough slots for its occupants", () => {
    const layout = buildOfficeLayout([{ key: "open", occupants: 60 }]);
    const open = layout.rooms.find((room) => room.key === "open");
    expect(open?.slots.filter((slot) => slot.kind === "desk").length).toBeGreaterThanOrEqual(60);
  });

  it("gives the boss room one queue lane per queue long enough for its size", () => {
    const layout = buildOfficeLayout([
      { key: "boss", occupants: 0, queues: { approvals: 15, requests: 4 } },
    ]);
    const boss = layout.rooms.find((room) => room.key === "boss")!;
    const lane = (name: string) =>
      boss.slots.filter((slot) => slot.kind === "queue" && slot.queue === name);
    expect(lane("approvals")).toHaveLength(15);
    expect(lane("requests")).toHaveLength(4);
    expect(boss.slots.filter((slot) => slot.kind === "bossDesk")).toHaveLength(1);
  });

  it("gives every group office one manager desk", () => {
    const layout = buildOfficeLayout([
      { key: "group:paie", occupants: 3 },
      { key: "open", occupants: 3 },
    ]);
    const desks = (key: string) =>
      layout.rooms
        .find((room) => room.key === key)!
        .slots.filter((slot) => slot.kind === "managerDesk");
    expect(desks("group:paie")).toHaveLength(1);
    expect(desks("open")).toHaveLength(0);
  });

  it("keeps every room's geometry while its occupants change within a step", () => {
    const rectOf = (rooms: Parameters<typeof buildOfficeLayout>[0], key: string) =>
      buildOfficeLayout(rooms).rooms.find((room) => room.key === key)!.rect;
    expect(rectOf([{ key: "open", occupants: 13 }], "open")).toEqual(
      rectOf([{ key: "open", occupants: 15 }], "open"),
    );
    expect(rectOf([{ key: "group:paie", occupants: 3 }], "group:paie")).toEqual(
      rectOf([{ key: "group:paie", occupants: 4 }], "group:paie"),
    );
    const boss = (approvals: number) => [
      { key: "boss" as const, occupants: 0, queues: { approvals, requests: 1 } },
    ];
    expect(rectOf(boss(4), "boss")).toEqual(rectOf(boss(5), "boss"));
  });

  it("never overlaps two rooms and keeps every room inside the map", () => {
    const layout = buildOfficeLayout(sampleRooms);
    for (const room of layout.rooms) {
      expect(room.rect.x).toBeGreaterThanOrEqual(0);
      expect(room.rect.y).toBeGreaterThanOrEqual(0);
      expect(room.rect.x + room.rect.w).toBeLessThanOrEqual(layout.cols);
      expect(room.rect.y + room.rect.h).toBeLessThanOrEqual(layout.rows);
    }
    layout.rooms.forEach((left, index) => {
      for (const right of layout.rooms.slice(index + 1)) {
        const apart =
          left.rect.x + left.rect.w <= right.rect.x ||
          right.rect.x + right.rect.w <= left.rect.x ||
          left.rect.y + left.rect.h <= right.rect.y ||
          right.rect.y + right.rect.h <= left.rect.y;
        expect(apart).toBe(true);
      }
    });
  });

  it("connects every room door to every other one", () => {
    const layout = buildOfficeLayout(sampleRooms);
    for (const from of layout.rooms) {
      for (const to of layout.rooms) {
        expect(findPath(layout, from.door, to.door)).not.toBeNull();
      }
    }
  });

  it("can walk from the door to every break spot of the lounge", () => {
    const layout = buildOfficeLayout(sampleRooms);
    const lounge = layout.rooms.find((room) => room.key === "lounge")!;
    expect(lounge.breakSpots.length).toBeGreaterThan(0);
    for (const spot of lounge.breakSpots) {
      expect(findPath(layout, lounge.door, spot)).not.toBeNull();
    }
  });

  it("can walk from every room door to the lounge", () => {
    const layout = buildOfficeLayout(sampleRooms);
    const lounge = layout.rooms.find((room) => room.key === "lounge")!;
    for (const room of layout.rooms) {
      expect(findPath(layout, room.door, lounge.breakSpots[0]!)).not.toBeNull();
    }
  });

  it("seats every agent right in front of its desk", () => {
    const layout = buildOfficeLayout(sampleRooms);
    for (const room of layout.rooms) {
      for (const slot of room.slots.filter((candidate) => candidate.kind !== "queue")) {
        const desk = room.furniture.find((item) => item.x === slot.x && item.y === slot.y - 1);
        expect(desk).toBeDefined();
      }
    }
  });

  it("opens every room door onto the central plaza", () => {
    const layout = buildOfficeLayout(sampleRooms);
    const plaza = layout.rooms.find((room) => room.key === "lounge")!.rect;
    for (const room of layout.rooms.filter((candidate) => candidate.key !== "lounge")) {
      const outside = room.door.y === room.rect.y ? room.door.y - 1 : room.door.y + 1;
      expect(outside).toBeGreaterThanOrEqual(plaza.y);
      expect(outside).toBeLessThan(plaza.y + plaza.h);
    }
  });

  it("can walk from the door to every slot of a room", () => {
    const layout = buildOfficeLayout(sampleRooms);
    for (const room of layout.rooms) {
      for (const slot of room.slots) {
        expect(findPath(layout, room.door, slot)).not.toBeNull();
      }
    }
  });
});

describe("findPath", () => {
  const layout = buildOfficeLayout(sampleRooms);
  const open = layout.rooms.find((room) => room.key === "open")!;

  it("finds a path from a non-integer position to a slot", () => {
    const start = { x: open.door.x + 0.4, y: open.door.y - 0.4 };
    const target = open.slots[0]!;
    const path = findPath(layout, start, target);
    expect(path).not.toBeNull();
    expect(path?.at(-1)).toEqual({ x: target.x, y: target.y });
  });

  it("returns an empty path when already there", () => {
    expect(findPath(layout, open.door, open.door)).toEqual([]);
  });

  it("returns null for an unreachable cell", () => {
    expect(findPath(layout, open.door, { x: open.rect.x, y: open.rect.y })).toBeNull();
  });

  it("moves one cell at a time", () => {
    const path = findPath(layout, open.door, open.slots.at(-1)!)!;
    let previous = open.door;
    for (const step of path) {
      expect(Math.abs(step.x - previous.x) + Math.abs(step.y - previous.y)).toBe(1);
      previous = step;
    }
  });
});

describe("nearestWalkable", () => {
  const layout = buildOfficeLayout(sampleRooms);
  const open = layout.rooms.find((room) => room.key === "open")!;
  const isWalkable = (point: { x: number; y: number }) =>
    layout.walkable[point.y * layout.cols + point.x] === true;

  it("keeps a position that is already walkable", () => {
    expect(nearestWalkable(layout, open.door)).toEqual(open.door);
  });

  it("moves a position stranded in a wall to a walkable cell next to it", () => {
    const corner = { x: open.rect.x, y: open.rect.y };
    const snapped = nearestWalkable(layout, corner)!;
    expect(isWalkable(snapped)).toBe(true);
    expect(Math.abs(snapped.x - corner.x) + Math.abs(snapped.y - corner.y)).toBeLessThanOrEqual(3);
  });

  it("brings back a position left outside a reflowed map", () => {
    const snapped = nearestWalkable(layout, { x: layout.cols + 5, y: layout.rows + 5 });
    expect(snapped === null ? false : isWalkable(snapped)).toBe(true);
  });
});
