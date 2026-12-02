import type { OfficeQueueName, OfficeRoomKey } from "./officeModel";
import type { PropSheetName } from "./officeSprites";

export type TileKind = "void" | "wall" | "floor";
export type SlotKind = "desk" | "machine" | "queue" | "bossDesk" | "managerDesk";
export type FurnitureKind = "desk" | "machine" | "bossDesk";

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

export type DecorLayer = "rug" | "wall" | "floor";

export interface OfficeDecor {
  readonly sprite: PropSheetName;
  readonly layer: DecorLayer;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
}

export type BreakFacing = "up" | "down";

export interface OfficeBreakSpot {
  readonly x: number;
  readonly y: number;
  readonly facing: BreakFacing;
  readonly seated: boolean;
}

export interface OfficeRoomLayout {
  readonly key: OfficeRoomKey;
  readonly rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly door: { readonly x: number; readonly y: number };
  readonly slots: ReadonlyArray<OfficeSlot>;
  readonly furniture: ReadonlyArray<OfficeFurniture>;
  readonly decor: ReadonlyArray<OfficeDecor>;
  readonly breakSpots: ReadonlyArray<OfficeBreakSpot>;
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

interface Point {
  readonly x: number;
  readonly y: number;
}

const WALL_TOP = 2;
const MIN_ROOM_WIDTH = 7;
const MIN_SEATS = 2;
const MIN_QUEUE = 3;
const DESK_STEP = 4;
const QUEUE_STEP = 3;
const BOSS_INTERIOR_WIDTH = 8;
const SIDE_MARGIN = 2;
const WALL_ART_SPACING = 3;
const PLAZA_EDGE = 1;
const PLAZA_HEIGHT = 9;
const CHILL_WIDTH = 16;
const LOUNGE_KEY: OfficeRoomKey = "lounge";

interface Interior {
  readonly width: number;
  readonly height: number;
  readonly slots: Array<OfficeSlot>;
  readonly furniture: Array<OfficeFurniture>;
  readonly decor?: ReadonlyArray<OfficeDecor>;
}

const floorDecor = (sprite: PropSheetName, x: number, y: number, depth = y): OfficeDecor => ({
  sprite,
  layer: "floor",
  x,
  y,
  depth,
});

const rug = (sprite: PropSheetName, x: number, y: number): OfficeDecor => ({
  sprite,
  layer: "rug",
  x,
  y,
  depth: y,
});

const breakSpot = (
  x: number,
  y: number,
  facing: BreakFacing,
  seated: boolean,
): OfficeBreakSpot => ({ x, y, facing, seated });

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

function cafeTable(x: number) {
  const seats = [x - 1, x, x + 1];
  return {
    decor: [
      floorDecor("table", x + 0.5, 5.1),
      ...seats.flatMap((seat) => [
        floorDecor("officeChairUp", seat + 0.5, 6.1),
        floorDecor("officeChairDown", seat + 0.5, 4, 3.5),
      ]),
    ],
    blocked: seats.map((seat) => ({ x: seat, y: 4 })),
    breakSpots: seats.flatMap((seat) => [
      breakSpot(seat, 3, "down", true),
      breakSpot(seat, 5, "up", true),
    ]),
  };
}

function chillArea() {
  const left = cafeTable(2);
  const right = cafeTable(13);
  return {
    decor: [
      floorDecor("fridge", 0.5, 1),
      floorDecor("counter", 3.25, 1),
      floorDecor("coffeeMaker", 2.5, 0.55, 1.05),
      floorDecor("waterCooler", 11.5, 1),
      floorDecor("vending", 13.5, 1),
      floorDecor("lamp", 15.5, 1),
      rug("rugRainbow", 7.05, 3.05),
      floorDecor("sofa", 8.5, 3, 2.2),
      floorDecor("sofaBack", 8.5, 6, 6),
      floorDecor("fern", 0.5, 6.9),
      floorDecor("fern", 15.5, 6.9),
      floorDecor("lamp", 6.5, 1),
      ...left.decor,
      ...right.decor,
    ],
    blocked: [
      ...range(0, 5).map((x) => ({ x, y: 0 })),
      ...range(11, 15).map((x) => ({ x, y: 0 })),
      { x: 6, y: 0 },
      { x: 0, y: 6 },
      { x: 15, y: 6 },
      ...left.blocked,
      ...right.blocked,
    ],
    breakSpots: [
      ...[2, 3, 4, 11, 13, 14].map((x) => breakSpot(x, 1, "up", false)),
      ...[7, 8, 9].map((x) => breakSpot(x, 2, "down", true)),
      ...[7, 8, 9].map((x) => breakSpot(x, 5, "up", true)),
      ...left.breakSpots,
      ...right.breakSpots,
    ],
  };
}

const hashOf = (text: string) => {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash);
};

type RoomTheme = "boss" | "open" | "scheduled" | "group";

const themeOf = (key: OfficeRoomKey): RoomTheme => {
  switch (key) {
    case "boss":
    case "open":
    case "scheduled":
      return key;
    default:
      return "group";
  }
};

const WALL_ART: Record<RoomTheme, ReadonlyArray<PropSheetName>> = {
  boss: ["paintingPanorama", "tv"],
  scheduled: ["posterD", "posterC"],
  open: ["posterA", "posterB", "posterC", "posterD"],
  group: ["paintingWave", "paintingForest", "posterA", "posterB", "posterC", "posterD"],
};

const CORNERS: Record<
  RoomTheme,
  readonly [PropSheetName, PropSheetName, PropSheetName, PropSheetName]
> = {
  boss: ["fern", "bookcase", "clock", "smallPlant"],
  scheduled: ["bin", "lamp", "smallPlant", "bin"],
  open: ["fern", "lamp", "bin", "smallPlant"],
  group: ["fern", "bookcase", "bin", "smallPlant"],
};

function roomDecor(
  key: OfficeRoomKey,
  rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  topDoorX: number | null,
): { readonly decor: Array<OfficeDecor>; readonly blocked: Array<Point> } {
  const theme = themeOf(key);
  const art = WALL_ART[theme];
  const decor: Array<OfficeDecor> = [];
  const wallY = rect.y + 1.85;
  const left = rect.x + 1;
  const right = rect.x + rect.w - 2;
  const top = rect.y + WALL_TOP;
  const bottom = rect.y + rect.h - 2;
  const clearOfDoor = (x: number) => topDoorX === null || x < topDoorX - 1 || x > topDoorX + 2;
  const wall = (sprite: PropSheetName, x: number, y: number) => {
    if (clearOfDoor(Math.floor(x))) decor.push({ sprite, layer: "wall", x, y, depth: 0 });
  };
  wall("wallLight", left + 1.5, wallY - 0.3);
  wall("wallLight", right - 0.5, wallY - 0.3);
  const seed = hashOf(key);
  let index = 0;
  for (let x = left + 3; x <= right - 2; x += WALL_ART_SPACING) {
    const sprite = art[(seed + index) % art.length];
    if (sprite !== undefined) wall(sprite, x + 0.5, wallY);
    index += 1;
  }
  const [topLeft, topRight, bottomLeft, bottomRight] = CORNERS[theme];
  decor.push(floorDecor(topLeft, left + 0.5, top + 1));
  decor.push(floorDecor(topRight, right + (topRight === "bookcase" ? 0 : 0.5), top + 1));
  decor.push(floorDecor(bottomLeft, left + 0.5, bottom + 0.9));
  decor.push(floorDecor(bottomRight, right + 0.5, bottom + 0.9));
  const blocked: Array<Point> = [
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ];
  if (topRight === "bookcase") blocked.push({ x: right - 1, y: top });
  return { decor, blocked };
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
  const decor: Array<OfficeDecor> = [];
  if (withManager) {
    const x = 1 + Math.floor((columns * 3 - 2) / 2);
    furniture.push({ kind: "bossDesk", x, y: 0, w: 2, h: 1 });
    slots.push({ x, y: 1, kind: "managerDesk" });
    decor.push(rug("rugPink", x - 1.5, -0.2));
  }
  for (let index = 0; index < seats; index++) {
    const x = 1 + (index % columns) * 3;
    const y = top + Math.floor(index / columns) * 3;
    furniture.push({ kind, x, y, w: 2, h: 1 });
    slots.push({ x, y: y + 1, kind });
  }
  return { width: 1 + columns * 3, height: top + rows * 3, slots, furniture, decor };
}

function bossInterior(queues: Readonly<Record<OfficeQueueName, number>>): Interior {
  const approvals = Math.max(queues.approvals, MIN_QUEUE);
  const requests = Math.max(queues.requests, MIN_QUEUE);
  const slots: Array<OfficeSlot> = [{ x: 3, y: 1, kind: "bossDesk" }];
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
    furniture: [{ kind: "bossDesk", x: 3, y: 0, w: 2, h: 1 }],
    decor: [rug("rugTeal", 1.5, -0.2)],
  };
}

function interiorFor(request: OfficeRoomRequest): Interior {
  switch (request.key) {
    case "boss":
      return bossInterior(request.queues ?? { approvals: 0, requests: 0 });
    case "scheduled":
      return deskInterior(request.occupants, "machine");
    case "open":
      return deskInterior(request.occupants, "desk");
    default:
      return deskInterior(request.occupants, "desk", true);
  }
}

interface SizedRoom {
  readonly request: OfficeRoomRequest;
  readonly interior: Interior;
  readonly w: number;
  readonly h: number;
}

const rowWidth = (row: ReadonlyArray<SizedRoom>) => row.reduce((sum, room) => sum + room.w, 0);

export function buildOfficeLayout(rooms: ReadonlyArray<OfficeRoomRequest>): OfficeLayout {
  const walled = rooms.filter((request) => request.key !== LOUNGE_KEY);
  const sized = walled.map((request): SizedRoom => {
    const interior = interiorFor(request);
    return {
      request,
      interior,
      w: Math.max(MIN_ROOM_WIDTH, interior.width + 2 + SIDE_MARGIN),
      h: interior.height + WALL_TOP + 2,
    };
  });

  const above: Array<SizedRoom> = [];
  const below: Array<SizedRoom> = [];
  for (const room of sized) {
    (above.length === 0 || rowWidth(above) <= rowWidth(below) ? above : below).push(room);
  }
  const aboveHeight = Math.max(0, ...above.map((room) => room.h));
  const belowHeight = Math.max(0, ...below.map((room) => room.h));
  const cols = Math.max(rowWidth(above), rowWidth(below), CHILL_WIDTH + 2) + 2 * PLAZA_EDGE;
  const plazaTop = aboveHeight;
  const rows = aboveHeight + PLAZA_HEIGHT + belowHeight;

  const tiles: Array<TileKind> = Array.from({ length: cols * rows }, () => "void");
  const set = (x: number, y: number, kind: TileKind) => {
    tiles[y * cols + x] = kind;
  };
  for (let y = plazaTop; y < plazaTop + PLAZA_HEIGHT; y++) {
    for (let x = 0; x < cols; x++) set(x, y, "floor");
  }

  const blocked = new Set<number>();
  const block = (point: Point) => blocked.add(point.y * cols + point.x);

  const placeRoom = (room: SizedRoom, x: number, y: number, doorOnTop: boolean) => {
    const { w, h, interior } = room;
    const doorX = x + Math.floor(w / 2) - 1;
    const isDoor = (tx: number) => tx === doorX || tx === doorX + 1;
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        const topWall = ty < y + WALL_TOP;
        const bottomWall = ty === y + h - 1;
        const isWall =
          tx === x ||
          tx === x + w - 1 ||
          (topWall && !(doorOnTop && isDoor(tx))) ||
          (bottomWall && (doorOnTop || !isDoor(tx)));
        set(tx, ty, isWall ? "wall" : "floor");
      }
    }
    const originX = x + 1 + Math.floor((w - 2 - interior.width) / 2);
    const originY = y + WALL_TOP + (doorOnTop ? 1 : 0);
    const shift = <T extends Point>(point: T): T => ({
      ...point,
      x: originX + point.x,
      y: originY + point.y,
    });
    const furniture = interior.furniture.map(shift);
    for (const item of furniture) {
      for (let ty = item.y; ty < item.y + item.h; ty++) {
        for (let tx = item.x; tx < item.x + item.w; tx++) block({ x: tx, y: ty });
      }
    }
    const around = roomDecor(room.request.key, { x, y, w, h }, doorOnTop ? doorX : null);
    around.blocked.forEach(block);
    const interiorDecor = (interior.decor ?? []).map((item) => ({
      ...shift(item),
      depth: originY + item.depth,
    }));
    return {
      key: room.request.key,
      rect: { x, y, w, h },
      door: { x: doorX, y: doorOnTop ? y : y + h - 1 },
      slots: interior.slots.map(shift),
      furniture,
      decor: [...interiorDecor, ...around.decor],
      breakSpots: [],
    } satisfies OfficeRoomLayout;
  };

  const layoutRooms: Array<OfficeRoomLayout> = [];
  let x = Math.floor((cols - rowWidth(above)) / 2);
  for (const room of above) {
    layoutRooms.push(placeRoom(room, x, aboveHeight - room.h, false));
    x += room.w;
  }
  x = Math.floor((cols - rowWidth(below)) / 2);
  for (const room of below) {
    layoutRooms.push(placeRoom(room, x, plazaTop + PLAZA_HEIGHT, true));
    x += room.w;
  }

  if (rooms.some((request) => request.key === LOUNGE_KEY)) {
    const chill = chillArea();
    const originX = Math.floor((cols - CHILL_WIDTH) / 2);
    const originY = plazaTop + 1;
    const shift = <T extends Point>(point: T): T => ({
      ...point,
      x: originX + point.x,
      y: originY + point.y,
    });
    chill.blocked.map(shift).forEach(block);
    layoutRooms.push({
      key: LOUNGE_KEY,
      rect: { x: 0, y: plazaTop, w: cols, h: PLAZA_HEIGHT },
      door: { x: originX - 1, y: plazaTop },
      slots: [],
      furniture: [],
      decor: chill.decor.map((item) => ({ ...shift(item), depth: originY + item.depth })),
      breakSpots: chill.breakSpots.map(shift),
    });
  }

  const walkable = tiles.map((kind, index) => kind === "floor" && !blocked.has(index));
  return { cols, rows, tiles, walkable, rooms: layoutRooms };
}
