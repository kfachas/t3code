import type { OfficeLayout, OfficeSlot } from "./officeLayout";
import type { OfficePlacement, OfficeQueueName, OfficeRoomKey } from "./officeModel";
import type { GridPoint } from "./officePath";

export interface SlotAssignment {
  readonly slotId: string;
  readonly slot: GridPoint;
  readonly seated: boolean;
}

const BESIDE_OFFSET = 2;

const slotKindFor = (placement: OfficePlacement): OfficeSlot["kind"] => {
  if (placement.role === "manager" && placement.queue === null) return "managerDesk";
  switch (placement.pose) {
    case "queue":
      return "queue";
    case "sleep":
      return "bed";
    case "hurt":
      return "cot";
    default:
      return placement.room === "scheduled" ? "machine" : "desk";
  }
};

const isSeated = (kind: OfficeSlot["kind"]) =>
  kind === "desk" || kind === "machine" || kind === "managerDesk";

const cellKey = (point: GridPoint) => `${point.x},${point.y}`;

export function assignOfficeSlots(
  layout: OfficeLayout,
  placements: ReadonlyArray<OfficePlacement>,
  previous: ReadonlyMap<string, string | null>,
): Map<string, SlotAssignment> {
  const result = new Map<string, SlotAssignment>();
  const takenSlots = new Set<string>();
  const takenCells = new Set<string>();
  const present = new Set(placements.map((placement) => placement.key));

  const slotsOf = (room: OfficeRoomKey, kind: OfficeSlot["kind"], queue?: OfficeQueueName) =>
    (layout.rooms.find((candidate) => candidate.key === room)?.slots ?? [])
      .map((slot, index) => ({ slot, id: `${room}:${index}` }))
      .filter(({ slot }) => slot.kind === kind && (queue === undefined || slot.queue === queue));

  const take = (key: string, slotId: string, slot: GridPoint, seated: boolean) => {
    takenSlots.add(slotId);
    takenCells.add(cellKey(slot));
    result.set(key, { slotId, slot: { x: slot.x, y: slot.y }, seated });
  };

  const placeRegular = (placement: OfficePlacement) => {
    if (placement.queue !== null) {
      const lane = slotsOf("boss", "queue", placement.queue.name);
      const chosen = lane[Math.min(placement.queue.position, lane.length) - 1];
      if (chosen !== undefined && !takenSlots.has(chosen.id)) {
        take(placement.key, chosen.id, chosen.slot, false);
      }
      return;
    }
    const kind = slotKindFor(placement);
    const free = slotsOf(placement.room, kind).filter(
      (candidate) => !takenSlots.has(candidate.id) && !takenCells.has(cellKey(candidate.slot)),
    );
    const earlier = previous.get(placement.key);
    const chosen = free.find((candidate) => candidate.id === earlier) ?? free[0];
    if (chosen !== undefined) take(placement.key, chosen.id, chosen.slot, isSeated(kind));
  };

  const keepsRoom = (placement: OfficePlacement) =>
    placement.queue === null &&
    previous.get(placement.key)?.startsWith(`${placement.room}:`) === true;
  const primary = placements.filter((placement) => placement.besideKey === null);
  for (const placement of primary.filter(keepsRoom)) placeRegular(placement);
  for (const placement of primary.filter((candidate) => !keepsRoom(candidate))) {
    placeRegular(placement);
  }

  const besideUsed = new Set<string>();
  let pending = placements.filter((placement) => placement.besideKey !== null);
  let progressed = true;
  while (pending.length > 0 && progressed) {
    progressed = false;
    const waiting: Array<OfficePlacement> = [];
    for (const placement of pending) {
      const parentKey = placement.besideKey!;
      const parent = result.get(parentKey);
      if (parent === undefined) {
        if (present.has(parentKey)) {
          waiting.push(placement);
        } else {
          placeRegular(placement);
          progressed = true;
        }
        continue;
      }
      progressed = true;
      const cell = { x: parent.slot.x + BESIDE_OFFSET, y: parent.slot.y };
      const free =
        !besideUsed.has(parentKey) &&
        layout.walkable[cell.y * layout.cols + cell.x] === true &&
        !takenCells.has(cellKey(cell));
      if (free) {
        besideUsed.add(parentKey);
        take(placement.key, `${parent.slotId}:beside`, cell, false);
      } else {
        placeRegular(placement);
      }
    }
    pending = waiting;
  }
  for (const placement of pending) placeRegular(placement);
  return result;
}
