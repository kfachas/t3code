import type { OfficeQueueName, OfficeRoomKey } from "./officeModel";

export type TileKind = "void" | "wall" | "hall" | "floor";
export type SlotKind = "desk" | "machine" | "bed" | "cot" | "queue" | "bossDesk" | "managerDesk";
export type FurnitureKind = "desk" | "machine" | "bed" | "cot" | "bossDesk";

export interface OfficeSlot {
  readonly x: number;
  readonly y: number;
  readonly kind: SlotKind;
  readonly queue?: OfficeQueueName;
}

export interface OfficeFurniture {
  readonly kind: FurnitureKind;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface OfficeRoomLayout {
  readonly key: OfficeRoomKey;
  readonly rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly door: { readonly x: number; readonly y: number };
  readonly slots: ReadonlyArray<OfficeSlot>;
  readonly furniture: ReadonlyArray<OfficeFurniture>;
}

export interface OfficeLayout {
  readonly cols: number;
  readonly rows: number;
  readonly tiles: ReadonlyArray<TileKind>;
  readonly walkable: ReadonlyArray<boolean>;
  readonly rooms: ReadonlyArray<OfficeRoomLayout>;
}

export interface OfficeRoomRequest {
  readonly key: OfficeRoomKey;
  readonly occupants: number;
  readonly queues?: Readonly<Record<OfficeQueueName, number>>;
}

const HALL = 2;
const WALL_TOP = 2;
const MAX_ROW_COLS = 64;
const MIN_ROOM_WIDTH = 7;
const MIN_SEATS = 2;
const MIN_QUEUE = 3;
const DESK_STEP = 4;
const BED_STEP = 6;
const QUEUE_STEP = 3;
const BOSS_INTERIOR_WIDTH = 8;

interface Interior {
  readonly width: number;
  readonly height: number;
  readonly slots: Array<OfficeSlot>;
  readonly furniture: Array<OfficeFurniture>;
}

const stepUp = (count: number, minimum: number, step: number) =>
  Math.ceil(Math.max(count, minimum) / step) * step;

const gridColumns = (count: number, spread: number, max: number) =>
  Math.min(max, Math.max(1, Math.ceil(Math.sqrt(count * spread))));

function deskInterior(count: number, kind: "desk" | "machine", withManager = false): Interior {
  const seats = stepUp(count, MIN_SEATS, DESK_STEP);
  const columns = gridColumns(seats, 1.5, 6);
  const rows = Math.ceil(seats / columns);
  const top = withManager ? 3 : 0;
  const slots: Array<OfficeSlot> = [];
  const furniture: Array<OfficeFurniture> = [];
  if (withManager) {
    const x = 1 + Math.floor((columns * 3 - 2) / 2);
    slots.push({ x, y: 0, kind: "managerDesk" });
    furniture.push({ kind: "bossDesk", x, y: 1, w: 2, h: 1 });
  }
  for (let index = 0; index < seats; index++) {
    const x = 1 + (index % columns) * 3;
    const y = top + Math.floor(index / columns) * 3;
    slots.push({ x, y, kind });
    furniture.push({ kind, x, y: y + 1, w: 2, h: 1 });
  }
  return { width: 1 + columns * 3, height: top + rows * 3, slots, furniture };
}

function bedInterior(count: number, kind: "bed" | "cot"): Interior {
  const beds = stepUp(count, MIN_SEATS, BED_STEP);
  const columns = gridColumns(beds, 2, 10);
  const rows = Math.ceil(beds / columns);
  const slots: Array<OfficeSlot> = [];
  const furniture: Array<OfficeFurniture> = [];
  for (let index = 0; index < beds; index++) {
    const x = 1 + (index % columns) * 2;
    const y = Math.floor(index / columns) * 3;
    slots.push({ x, y, kind });
    furniture.push({ kind, x, y: y + 1, w: 1, h: 1 });
  }
  return { width: 1 + columns * 2, height: rows * 3, slots, furniture };
}

function bossInterior(queues: Readonly<Record<OfficeQueueName, number>>): Interior {
  const approvals = Math.max(queues.approvals, MIN_QUEUE);
  const requests = Math.max(queues.requests, MIN_QUEUE);
  const slots: Array<OfficeSlot> = [{ x: 3, y: 0, kind: "bossDesk" }];
  for (let index = 0; index < approvals; index++) {
    slots.push({ x: 1, y: 2 + index, kind: "queue", queue: "approvals" });
  }
  for (let index = 0; index < requests; index++) {
    slots.push({ x: 6, y: 2 + index, kind: "queue", queue: "requests" });
  }
  return {
    width: BOSS_INTERIOR_WIDTH,
    height: 3 + stepUp(Math.max(approvals, requests), MIN_QUEUE, QUEUE_STEP),
    slots,
    furniture: [{ kind: "bossDesk", x: 3, y: 1, w: 2, h: 1 }],
  };
}

function interiorFor(request: OfficeRoomRequest): Interior {
  switch (request.key) {
    case "boss":
      return bossInterior(request.queues ?? { approvals: 0, requests: 0 });
    case "dorm":
      return bedInterior(request.occupants, "bed");
    case "infirmary":
      return bedInterior(request.occupants, "cot");
    case "scheduled":
      return deskInterior(request.occupants, "machine");
    case "open":
      return deskInterior(request.occupants, "desk");
    default:
      return deskInterior(request.occupants, "desk", true);
  }
}

export function buildOfficeLayout(rooms: ReadonlyArray<OfficeRoomRequest>): OfficeLayout {
  const sized = rooms.map((request) => {
    const interior = interiorFor(request);
    return {
      request,
      interior,
      w: Math.max(MIN_ROOM_WIDTH, interior.width + 2),
      h: interior.height + WALL_TOP + 1,
    };
  });

  const rowsOfRooms: Array<Array<(typeof sized)[number]>> = [];
  let currentWidth = HALL;
  for (const room of sized) {
    const row = rowsOfRooms.at(-1);
    if (row === undefined || currentWidth + room.w > MAX_ROW_COLS) {
      rowsOfRooms.push([room]);
      currentWidth = HALL + room.w;
    } else {
      row.push(room);
      currentWidth += room.w;
    }
  }

  const placed: Array<{ room: (typeof sized)[number]; x: number; y: number }> = [];
  const hallRows: Array<number> = [];
  let cols = HALL;
  let top = 0;
  for (const row of rowsOfRooms) {
    const height = Math.max(...row.map((room) => room.h));
    let x = HALL;
    for (const room of row) {
      placed.push({ room, x, y: top + height - room.h });
      x += room.w;
    }
    cols = Math.max(cols, x);
    hallRows.push(top + height);
    top += height + HALL;
  }
  const rows = Math.max(top, HALL);

  const tiles: Array<TileKind> = Array.from({ length: cols * rows }, () => "void");
  const set = (x: number, y: number, kind: TileKind) => {
    tiles[y * cols + x] = kind;
  };
  for (let y = 0; y < rows; y++) for (let x = 0; x < HALL; x++) set(x, y, "hall");
  for (const hallTop of hallRows) {
    for (let y = hallTop; y < hallTop + HALL; y++) for (let x = 0; x < cols; x++) set(x, y, "hall");
  }

  const blocked = new Set<number>();
  const layoutRooms = placed.map(({ room, x, y }): OfficeRoomLayout => {
    const { w, h, interior } = room;
    const doorX = x + Math.floor(w / 2) - 1;
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        const isWall =
          ty < y + WALL_TOP ||
          tx === x ||
          tx === x + w - 1 ||
          (ty === y + h - 1 && tx !== doorX && tx !== doorX + 1);
        set(tx, ty, isWall ? "wall" : "floor");
      }
    }
    const originX = x + 1 + Math.floor((w - 2 - interior.width) / 2);
    const originY = y + WALL_TOP;
    const furniture = interior.furniture.map((item) => ({
      ...item,
      x: originX + item.x,
      y: originY + item.y,
    }));
    for (const item of furniture) {
      for (let ty = item.y; ty < item.y + item.h; ty++) {
        for (let tx = item.x; tx < item.x + item.w; tx++) blocked.add(ty * cols + tx);
      }
    }
    return {
      key: room.request.key,
      rect: { x, y, w, h },
      door: { x: doorX, y: y + h - 1 },
      slots: interior.slots.map((slot) => ({ ...slot, x: originX + slot.x, y: originY + slot.y })),
      furniture,
    };
  });

  const walkable = tiles.map(
    (kind, index) => (kind === "floor" || kind === "hall") && !blocked.has(index),
  );
  return { cols, rows, tiles, walkable, rooms: layoutRooms };
}
