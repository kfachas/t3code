import type { CharacterAppearance } from "./officeAppearance";
import { observeResize } from "../../lib/observeResize";
import { appearanceKey, composeCharacter, loadImage } from "./officeCharacters";
import type { OfficeFurniture, OfficeLayout, OfficeRoomLayout, OfficeSlot } from "./officeLayout";
import type { OfficePlacement, OfficeQueueName, OfficeRoomKey } from "./officeModel";
import { findPath, type GridPoint } from "./officePath";
import { PROP_SHEETS, type PropSprite } from "./officeSprites";

export type OfficeMode = "avatar" | "free";

export interface OfficeSceneAgent {
  readonly key: string;
  readonly label: string;
  readonly appearance: CharacterAppearance;
  readonly placement: OfficePlacement;
  readonly isSubagent: boolean;
}

export interface OfficeRenderer {
  update(scene: {
    readonly layout: OfficeLayout;
    readonly agents: ReadonlyArray<OfficeSceneAgent>;
  }): void;
  setMode(mode: OfficeMode): void;
  setAvatar(appearance: CharacterAppearance): void;
  focusAgent(key: string): void;
  dispose(): void;
}

export interface OfficeRendererOptions {
  readonly onSelect: (key: string | null) => void;
  readonly onNearChange: (key: string | null) => void;
  readonly onInteractBoss: () => void;
  readonly labels: {
    readonly room: (key: OfficeRoomKey) => string;
    readonly queue: (name: OfficeQueueName) => string;
    readonly me: () => string;
  };
}

const TILE = 32;
const FRAME = 64;
const WALK_FRAMES = 8;
const WALK_FPS = 10;
const SPEED = 4;
const AVATAR_SPEED = 4.5;
const NEAR = 1.6;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2;
const SUBAGENT_SCALE = 0.75;
const CLICK_SLOP = 4;
const FEET_OFFSET = 0.8;
const BACKGROUND = "#101218";

const FACING_UP = 0;
const FACING_LEFT = 1;
const FACING_DOWN = 2;
const FACING_RIGHT = 3;

interface Actor {
  agent: OfficeSceneAgent;
  x: number;
  y: number;
  path: Array<GridPoint>;
  facing: number;
  slotId: string | null;
  target: GridPoint | null;
  seated: boolean;
}

const ROOM_FLOORS: Record<string, PropSprite> = {
  boss: PROP_SHEETS.floorBoss,
  open: PROP_SHEETS.floorTile,
  scheduled: PROP_SHEETS.floorCream,
  dorm: PROP_SHEETS.floorDark,
  infirmary: PROP_SHEETS.floorCream,
};

const floorFor = (key: OfficeRoomKey) => ROOM_FLOORS[key] ?? PROP_SHEETS.floorWood;

const slotKindFor = (room: OfficeRoomKey, placement: OfficePlacement): OfficeSlot["kind"] => {
  if (placement.role === "manager" && placement.queue === null) return "managerDesk";
  switch (placement.pose) {
    case "queue":
      return "queue";
    case "sleep":
      return "bed";
    case "hurt":
      return "cot";
    default:
      return room === "scheduled" ? "machine" : "desk";
  }
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

export function createOfficeRenderer(
  canvas: HTMLCanvasElement,
  options: OfficeRendererOptions,
): OfficeRenderer {
  const context = canvas.getContext("2d");
  const images = new Map<string, HTMLImageElement>();
  const sheets = new Map<string, HTMLCanvasElement>();
  const actors = new Map<string, Actor>();
  const keys = new Set<string>();
  let layout: OfficeLayout | null = null;
  let roomAt: Array<OfficeRoomLayout | null> = [];
  let mode: OfficeMode = "avatar";
  let avatar: CharacterAppearance | null = null;
  const me = { x: 0, y: 0, facing: FACING_DOWN, moving: false, placed: false };
  const camera = { x: 0, y: 0 };
  let zoom = 1;
  let width = 0;
  let height = 0;
  let nearKey: string | null = null;
  let selectedKey: string | null = null;
  let frameHandle: number | null = null;
  let lastTime = 0;
  let drag: { x: number; y: number; moved: number } | null = null;

  for (const sprite of Object.values(PROP_SHEETS)) {
    void loadImage(sprite.url).then((image) => images.set(sprite.url, image));
  }

  const ensureSheet = (appearance: CharacterAppearance) => {
    const key = appearanceKey(appearance);
    if (sheets.has(key)) return;
    void composeCharacter(appearance).then((sheet) => sheets.set(key, sheet));
  };

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (context !== null) context.imageSmoothingEnabled = false;
  };
  const stopObservingResize = observeResize(canvas, resize);
  resize();

  const sx = (x: number) => (x * TILE - camera.x) * zoom;
  const sy = (y: number) => (y * TILE - camera.y) * zoom;

  const blit = (sprite: PropSprite, x: number, y: number, w = sprite.crop.w, h = sprite.crop.h) => {
    const image = images.get(sprite.url);
    if (image === undefined || context === null) return;
    context.drawImage(
      image,
      sprite.crop.x,
      sprite.crop.y,
      sprite.crop.w,
      sprite.crop.h,
      Math.round(x),
      Math.round(y),
      Math.ceil(w * zoom),
      Math.ceil(h * zoom),
    );
  };

  const walkable = (x: number, y: number) => {
    if (layout === null) return false;
    const cx = Math.round(x);
    const cy = Math.round(y);
    if (cx < 0 || cy < 0 || cx >= layout.cols || cy >= layout.rows) return false;
    return layout.walkable[cy * layout.cols + cx] === true;
  };

  const bossDesk = () =>
    layout?.rooms
      .find((room) => room.key === "boss")
      ?.slots.find((slot) => slot.kind === "bossDesk") ?? null;

  const assignSlots = (agents: ReadonlyArray<OfficeSceneAgent>) => {
    if (layout === null)
      return new Map<string, { slotId: string; slot: GridPoint; seated: boolean }>();
    const taken = new Set<string>();
    const result = new Map<string, { slotId: string; slot: GridPoint; seated: boolean }>();
    const slotsOf = (room: OfficeRoomKey, kind: OfficeSlot["kind"], queue?: OfficeQueueName) =>
      (layout?.rooms.find((candidate) => candidate.key === room)?.slots ?? [])
        .map((slot, index) => ({ slot, id: `${room}:${index}` }))
        .filter(({ slot }) => slot.kind === kind && (queue === undefined || slot.queue === queue));

    const primary = agents.filter((agent) => agent.placement.besideKey === null);
    const ordered = [
      ...primary.filter((agent) => {
        const actor = actors.get(agent.key);
        return (
          actor?.slotId?.startsWith(`${agent.placement.room}:`) === true &&
          agent.placement.queue === null
        );
      }),
      ...primary.filter((agent) => {
        const actor = actors.get(agent.key);
        return !(
          actor?.slotId?.startsWith(`${agent.placement.room}:`) === true &&
          agent.placement.queue === null
        );
      }),
    ];
    for (const agent of ordered) {
      const { placement } = agent;
      const kind = slotKindFor(placement.room, placement);
      if (placement.queue !== null) {
        const lane = slotsOf("boss", "queue", placement.queue.name);
        const chosen = lane[Math.min(placement.queue.position, lane.length) - 1];
        if (chosen !== undefined) {
          taken.add(chosen.id);
          result.set(agent.key, { slotId: chosen.id, slot: chosen.slot, seated: false });
        }
        continue;
      }
      const candidates = slotsOf(placement.room, kind);
      const previous = actors.get(agent.key)?.slotId;
      const kept = candidates.find(
        (candidate) => candidate.id === previous && !taken.has(candidate.id),
      );
      const chosen = kept ?? candidates.find((candidate) => !taken.has(candidate.id));
      if (chosen === undefined) continue;
      taken.add(chosen.id);
      result.set(agent.key, {
        slotId: chosen.id,
        slot: chosen.slot,
        seated: kind === "desk" || kind === "machine" || kind === "managerDesk",
      });
    }
    for (const agent of agents) {
      if (agent.placement.besideKey === null) continue;
      const parent = result.get(agent.placement.besideKey);
      if (parent === undefined) continue;
      result.set(agent.key, {
        slotId: `${parent.slotId}:beside:${agent.key}`,
        slot: { x: parent.slot.x + 2, y: parent.slot.y },
        seated: false,
      });
    }
    return result;
  };

  const placeCamera = (x: number, y: number) => {
    camera.x = (x + 0.5) * TILE - width / 2 / zoom;
    camera.y = (y + 0.5) * TILE - height / 2 / zoom;
  };

  const clampCamera = () => {
    if (layout === null) return;
    camera.x = Math.max(0, Math.min(layout.cols * TILE - width / zoom, camera.x));
    camera.y = Math.max(0, Math.min(layout.rows * TILE - height / zoom, camera.y));
  };

  const update: OfficeRenderer["update"] = (scene) => {
    layout = scene.layout;
    roomAt = Array.from({ length: layout.cols * layout.rows }, () => null);
    for (const room of layout.rooms) {
      for (let y = room.rect.y; y < room.rect.y + room.rect.h; y++) {
        for (let x = room.rect.x; x < room.rect.x + room.rect.w; x++)
          roomAt[y * layout.cols + x] = room;
      }
    }
    if (!me.placed) {
      const desk = bossDesk();
      if (desk !== null) {
        me.x = desk.x;
        me.y = desk.y;
        me.placed = true;
        placeCamera(me.x, me.y);
      }
    }
    const assigned = assignSlots(scene.agents);
    const present = new Set(scene.agents.map((agent) => agent.key));
    for (const key of actors.keys()) if (!present.has(key)) actors.delete(key);
    for (const agent of scene.agents) {
      ensureSheet(agent.appearance);
      const target = assigned.get(agent.key);
      const actor = actors.get(agent.key);
      if (actor === undefined) {
        if (target === undefined) continue;
        actors.set(agent.key, {
          agent,
          x: target.slot.x,
          y: target.slot.y,
          path: [],
          facing: FACING_DOWN,
          slotId: target.slotId,
          target: target.slot,
          seated: target.seated,
        });
        continue;
      }
      actor.agent = agent;
      if (target === undefined || agent.placement.marker === "offline") continue;
      actor.slotId = target.slotId;
      actor.seated = target.seated;
      const sameTarget =
        actor.target !== null &&
        actor.target.x === target.slot.x &&
        actor.target.y === target.slot.y;
      if (sameTarget) continue;
      actor.target = target.slot;
      const path = layout === null ? null : findPath(layout, actor, target.slot);
      if (path === null) {
        actor.x = target.slot.x;
        actor.y = target.slot.y;
        actor.path = [];
      } else {
        actor.path = [...path];
      }
    }
  };

  const step = (dt: number) => {
    for (const actor of actors.values()) {
      const next = actor.path[0];
      if (next === undefined) continue;
      const dx = next.x - actor.x;
      const dy = next.y - actor.y;
      const distance = Math.hypot(dx, dy);
      const travel = SPEED * dt;
      actor.facing =
        Math.abs(dx) > Math.abs(dy)
          ? dx < 0
            ? FACING_LEFT
            : FACING_RIGHT
          : dy < 0
            ? FACING_UP
            : FACING_DOWN;
      if (distance <= travel) {
        actor.x = next.x;
        actor.y = next.y;
        actor.path.shift();
        if (actor.path.length === 0) actor.facing = FACING_DOWN;
      } else {
        actor.x += (dx / distance) * travel;
        actor.y += (dy / distance) * travel;
      }
    }
    if (mode === "avatar") {
      let vx = 0;
      let vy = 0;
      if (keys.has("arrowleft") || keys.has("q") || keys.has("a")) vx--;
      if (keys.has("arrowright") || keys.has("d")) vx++;
      if (keys.has("arrowup") || keys.has("z") || keys.has("w")) vy--;
      if (keys.has("arrowdown") || keys.has("s")) vy++;
      me.moving = vx !== 0 || vy !== 0;
      if (me.moving) {
        const length = Math.hypot(vx, vy);
        const travel = AVATAR_SPEED * dt;
        const nx = me.x + (vx / length) * travel;
        const ny = me.y + (vy / length) * travel;
        if (walkable(nx + Math.sign(vx) * 0.3, me.y)) me.x = nx;
        if (walkable(me.x, ny + Math.sign(vy) * 0.3)) me.y = ny;
        me.facing =
          Math.abs(vx) > Math.abs(vy)
            ? vx < 0
              ? FACING_LEFT
              : FACING_RIGHT
            : vy < 0
              ? FACING_UP
              : FACING_DOWN;
      }
      placeCamera(me.x, me.y);
      let best = NEAR;
      let closest: string | null = null;
      for (const actor of actors.values()) {
        const distance = Math.hypot(actor.x - me.x, actor.y - me.y);
        if (distance < best) {
          best = distance;
          closest = actor.agent.key;
        }
      }
      if (closest !== nearKey) {
        nearKey = closest;
        options.onNearChange(nearKey);
      }
    }
    clampCamera();
  };

  const drawCharacter = (
    appearance: CharacterAppearance,
    x: number,
    y: number,
    facing: number,
    moving: boolean,
    time: number,
    scale: number,
    ring: string | null,
  ) => {
    if (context === null) return;
    const centerX = sx(x + 0.5);
    const feetY = sy(y + FEET_OFFSET);
    const size = FRAME * zoom * scale;
    context.fillStyle = "rgba(0,0,0,.25)";
    context.beginPath();
    context.ellipse(centerX, feetY, 11 * zoom * scale, 4 * zoom * scale, 0, 0, Math.PI * 2);
    context.fill();
    if (ring !== null) {
      context.strokeStyle = ring;
      context.lineWidth = 2;
      context.beginPath();
      context.ellipse(centerX, feetY, 15 * zoom * scale, 6 * zoom * scale, 0, 0, Math.PI * 2);
      context.stroke();
    }
    const sheet = sheets.get(appearanceKey(appearance));
    if (sheet === undefined) return;
    const frame = moving ? 1 + (Math.floor(time * WALK_FPS) % (WALK_FRAMES - 1)) : 0;
    context.drawImage(
      sheet,
      frame * FRAME,
      facing * FRAME,
      FRAME,
      FRAME,
      Math.round(centerX - size / 2),
      Math.round(feetY - size * 0.94),
      size,
      size,
    );
  };

  const drawTag = (centerX: number, top: number, text: string, background: string) => {
    if (context === null) return;
    context.font = "600 10px system-ui, sans-serif";
    const textWidth = context.measureText(text).width + 10;
    context.fillStyle = background;
    context.fillRect(Math.round(centerX - textWidth / 2), Math.round(top), textWidth, 15);
    context.fillStyle = "#f4f4f5";
    context.textAlign = "center";
    context.fillText(text, centerX, top + 11);
  };

  const drawBubble = (
    centerX: number,
    bottom: number,
    text: string,
    background: string,
    color: string,
  ) => {
    if (context === null) return;
    context.font = "800 12px system-ui, sans-serif";
    const bubbleWidth = Math.max(20, context.measureText(text).width + 12);
    context.fillStyle = background;
    context.fillRect(
      Math.round(centerX - bubbleWidth / 2),
      Math.round(bottom - 20),
      bubbleWidth,
      19,
    );
    context.fillRect(Math.round(centerX - 3), Math.round(bottom - 1), 6, 4);
    context.fillStyle = color;
    context.textAlign = "center";
    context.fillText(text, centerX, bottom - 6);
  };

  const drawTiles = () => {
    if (context === null || layout === null) return;
    const x0 = Math.max(0, Math.floor(camera.x / TILE));
    const y0 = Math.max(0, Math.floor(camera.y / TILE));
    const x1 = Math.min(layout.cols, Math.ceil((camera.x + width / zoom) / TILE) + 1);
    const y1 = Math.min(layout.rows, Math.ceil((camera.y + height / zoom) / TILE) + 1);
    const size = TILE * zoom + 1;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const kind = layout.tiles[y * layout.cols + x];
        const room = roomAt[y * layout.cols + x] ?? null;
        const left = sx(x);
        const top = sy(y);
        if (kind === "hall")
          blit(PROP_SHEETS.floorHall, left, top, TILE + 1 / zoom, TILE + 1 / zoom);
        else if (kind === "floor" && room !== null)
          blit(floorFor(room.key), left, top, TILE + 1 / zoom, TILE + 1 / zoom);
        else if (
          kind === "wall" &&
          room !== null &&
          y < room.rect.y + 2 &&
          x > room.rect.x &&
          x < room.rect.x + room.rect.w - 1
        ) {
          blit(
            y === room.rect.y ? PROP_SHEETS.wallTop : PROP_SHEETS.wallFace,
            left,
            top,
            TILE + 1 / zoom,
            TILE + 1 / zoom,
          );
          if (y === room.rect.y) {
            context.fillStyle = "#2a2f3d";
            context.fillRect(left, top, size, 6 * zoom);
          }
        } else if (kind === "wall") {
          context.fillStyle = "#1c2029";
          context.fillRect(left, top, size, size);
          context.fillStyle = "#39404f";
          if (room !== null && (x === room.rect.x || x === room.rect.x + room.rect.w - 1)) {
            context.fillRect(left + (x === room.rect.x ? size - 6 * zoom : 0), top, 6 * zoom, size);
          } else {
            context.fillRect(left, top, size, 6 * zoom);
          }
        }
      }
    }
  };

  const drawRoomLabels = () => {
    if (context === null || layout === null) return;
    context.font = `700 ${Math.round(10 * zoom)}px system-ui, sans-serif`;
    context.textAlign = "left";
    for (const room of layout.rooms) {
      const label = options.labels.room(room.key).toUpperCase();
      const left = sx(room.rect.x + 1) + 4;
      const top = sy(room.rect.y) + 8 * zoom;
      context.fillStyle = "rgba(20,22,30,.75)";
      context.fillRect(left, top, context.measureText(label).width + 10, 15 * zoom);
      context.fillStyle = "#e2e8f0";
      context.fillText(label, left + 5, top + 11 * zoom);
      if (room.key !== "boss") continue;
      for (const [queue, tint] of [
        ["approvals", "#fca5a5"],
        ["requests", "#fde68a"],
      ] as const) {
        const lane = room.slots.filter((slot) => slot.kind === "queue" && slot.queue === queue);
        const last = lane.at(-1);
        if (last === undefined) continue;
        context.textAlign = "center";
        context.fillStyle = tint;
        context.font = `700 ${Math.round(9 * zoom)}px system-ui, sans-serif`;
        context.fillText(
          options.labels.queue(queue).toUpperCase(),
          sx(last.x + 0.5),
          sy(last.y + 1.2),
        );
        context.font = `700 ${Math.round(10 * zoom)}px system-ui, sans-serif`;
        context.textAlign = "left";
      }
    }
  };

  const furnitureDrawables = () => {
    const drawables: Array<{ bottom: number; draw: () => void }> = [];
    if (layout === null) return drawables;
    for (const room of layout.rooms) {
      room.furniture.forEach((item: OfficeFurniture, index) => {
        const centerX = sx(item.x + item.w / 2);
        if (item.kind === "desk" || item.kind === "bossDesk") {
          drawables.push({
            bottom: item.y - 0.25,
            draw: () => blit(PROP_SHEETS.chair, centerX - 16 * zoom, sy(item.y - 1) - 6 * zoom),
          });
          drawables.push({
            bottom: item.y + 1,
            draw: () => {
              blit(
                item.kind === "bossDesk" ? PROP_SHEETS.deskWood : PROP_SHEETS.desk,
                centerX - 32 * zoom,
                sy(item.y) - 6 * zoom,
              );
              blit(PROP_SHEETS.laptop, centerX - 16 * zoom, sy(item.y) - 20 * zoom);
            },
          });
        } else if (item.kind === "machine") {
          const sprite = index % 2 === 0 ? PROP_SHEETS.copier : PROP_SHEETS.vending;
          drawables.push({
            bottom: item.y + 1,
            draw: () => blit(sprite, centerX - 32 * zoom, sy(item.y + 1) - 64 * zoom),
          });
        } else {
          const head = item.kind === "bed" ? PROP_SHEETS.bedHead : PROP_SHEETS.cotHead;
          const blanket = item.kind === "bed" ? PROP_SHEETS.bedBlanket : PROP_SHEETS.cotBlanket;
          drawables.push({
            bottom: item.y - 0.6,
            draw: () => blit(head, centerX - 22 * zoom, sy(item.y - 1)),
          });
          drawables.push({
            bottom: item.y + 1.3,
            draw: () => blit(blanket, centerX - 23.5 * zoom, sy(item.y - 1) + 20 * zoom),
          });
        }
      });
    }
    return drawables;
  };

  const render = (time: number) => {
    if (context === null) return;
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, width, height);
    if (layout === null) return;
    drawTiles();
    drawRoomLabels();
    const drawables = furnitureDrawables();
    for (const actor of actors.values()) {
      const { agent } = actor;
      const pose = agent.placement.pose;
      const resting = actor.path.length === 0;
      if (resting && (pose === "sleep" || pose === "hurt")) {
        drawables.push({
          bottom: actor.y + 0.5,
          draw: () => {
            const sheet = sheets.get(appearanceKey(agent.appearance));
            if (sheet === undefined || context === null) return;
            context.drawImage(
              sheet,
              14,
              FACING_DOWN * FRAME + 8,
              36,
              30,
              Math.round(sx(actor.x + 0.5) - 18 * zoom),
              Math.round(sy(actor.y) - 9 * zoom),
              36 * zoom,
              30 * zoom,
            );
          },
        });
        continue;
      }
      const offset = resting && actor.seated ? 0.5 : 0;
      const ring =
        selectedKey === agent.key
          ? "#a5b4fc"
          : nearKey === agent.key && mode === "avatar"
            ? "#fde68a"
            : null;
      const typing = resting && pose === "work" && Math.sin(time * 10 + actor.x) > 0.7 ? -0.03 : 0;
      drawables.push({
        bottom: actor.y + FEET_OFFSET,
        draw: () =>
          drawCharacter(
            agent.appearance,
            actor.x + offset,
            actor.y + typing,
            resting ? (pose === "queue" ? FACING_UP : FACING_DOWN) : actor.facing,
            !resting,
            time,
            agent.isSubagent ? SUBAGENT_SCALE : 1,
            ring,
          ),
      });
    }
    if (mode === "avatar" && avatar !== null) {
      const appearance = avatar;
      drawables.push({
        bottom: me.y + FEET_OFFSET,
        draw: () => drawCharacter(appearance, me.x, me.y, me.facing, me.moving, time, 1, "#60a5fa"),
      });
    }
    drawables
      .toSorted((left, right) => left.bottom - right.bottom)
      .forEach((drawable) => drawable.draw());

    for (const actor of actors.values()) {
      const { agent } = actor;
      const { placement } = agent;
      const resting = actor.path.length === 0;
      const offset = resting && actor.seated ? 0.5 : 0;
      const centerX = sx(actor.x + 0.5 + offset);
      const feetY = sy(actor.y + FEET_OFFSET);
      const headTop = feetY - (agent.isSubagent ? 44 : 56) * zoom;
      const float = Math.sin(time * 3 + actor.x) * 2;
      if (resting && (placement.pose === "sleep" || placement.pose === "hurt")) {
        drawTag(centerX, sy(actor.y + 2.1), agent.label, "rgba(15,16,20,.82)");
        if (placement.pose === "sleep" && placement.marker !== "offline") {
          context.font = "700 12px system-ui, sans-serif";
          context.fillStyle = "#a5b4fc";
          context.textAlign = "left";
          const rise = (time * 8) % 10;
          context.fillText("z", centerX + 14, sy(actor.y) - rise);
          context.fillText("Z", centerX + 20, sy(actor.y) - 10 - rise);
        }
        if (placement.marker === "done")
          drawBubble(centerX - 20, sy(actor.y) + 2, "★", "#bbf7d0", "#14532d");
        if (placement.pose === "hurt")
          drawBubble(centerX + 20, sy(actor.y) + 2, "✚", "#fecaca", "#7f1d1d");
        continue;
      }
      const manager = placement.role === "manager";
      drawTag(
        centerX,
        feetY + 4,
        manager ? `★ ${agent.label}` : agent.label,
        manager ? "#a16207" : agent.isSubagent ? "rgba(76,29,149,.88)" : "rgba(15,16,20,.82)",
      );
      if (placement.queue !== null) {
        const approval = placement.queue.name === "approvals";
        drawBubble(
          centerX - 26 * zoom,
          feetY - 22 * zoom,
          `${placement.queue.position} ${placement.marker === "reminder" ? "⏰" : approval ? "!" : "?"}`,
          approval ? "#fca5a5" : "#fde68a",
          approval ? "#450a0a" : "#422006",
        );
      } else if (placement.marker === "blocked")
        drawBubble(centerX, headTop + float, "⏸", "#fecaca", "#7f1d1d");
      else if (placement.marker === "guest")
        drawBubble(centerX, headTop + float, "✉", "#e0e7ff", "#312e81");
      else if (placement.pose === "work" && !agent.isSubagent) {
        drawBubble(
          centerX,
          headTop + float,
          placement.room === "scheduled" ? "⏱" : "…",
          "rgba(255,255,255,.9)",
          "#111",
        );
      }
    }
    if (mode === "avatar" && avatar !== null)
      drawTag(sx(me.x + 0.5), sy(me.y + FEET_OFFSET) + 4, options.labels.me(), "#2563eb");
  };

  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    step(dt);
    render(now / 1000);
    frameHandle = window.requestAnimationFrame(frame);
  };

  const start = () => {
    if (frameHandle !== null || document.visibilityState === "hidden") return;
    lastTime = performance.now();
    frameHandle = window.requestAnimationFrame(frame);
  };
  const stop = () => {
    if (frameHandle !== null) window.cancelAnimationFrame(frameHandle);
    frameHandle = null;
  };
  const onVisibility = () => (document.visibilityState === "hidden" ? stop() : start());

  const hitTest = (clientX: number, clientY: number) => {
    const bounds = canvas.getBoundingClientRect();
    const worldX = ((clientX - bounds.left) / zoom + camera.x) / TILE;
    const worldY = ((clientY - bounds.top) / zoom + camera.y) / TILE;
    for (const actor of actors.values()) {
      const offset = actor.path.length === 0 && actor.seated ? 0.5 : 0;
      const centerX = actor.x + 0.5 + offset;
      const feet = actor.y + FEET_OFFSET;
      if (Math.abs(worldX - centerX) < 0.5 && worldY < feet + 0.2 && worldY > feet - 1.6)
        return actor.agent.key;
    }
    return null;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow")) event.preventDefault();
    if (key === "escape") {
      selectedKey = null;
      options.onSelect(null);
      return;
    }
    if ((key === "x" || key === "e") && mode === "avatar") {
      if (nearKey !== null) {
        selectedKey = nearKey;
        options.onSelect(nearKey);
        return;
      }
      const desk = bossDesk();
      if (desk !== null && Math.hypot(desk.x - me.x, desk.y - me.y) < NEAR)
        options.onInteractBoss();
      return;
    }
    keys.add(key);
  };
  const onKeyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase());
  const onBlur = () => keys.clear();
  const onPointerDown = (event: PointerEvent) => {
    canvas.focus();
    drag = { x: event.clientX, y: event.clientY, moved: 0 };
    canvas.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (drag === null) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag = { x: event.clientX, y: event.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
    if (mode === "free") {
      camera.x -= dx / zoom;
      camera.y -= dy / zoom;
      clampCamera();
    }
  };
  const onPointerUp = (event: PointerEvent) => {
    if (drag !== null && drag.moved < CLICK_SLOP) {
      const key = hitTest(event.clientX, event.clientY);
      const actor = key === null ? undefined : actors.get(key);
      const reachable =
        mode === "free" ||
        (actor !== undefined && Math.hypot(actor.x - me.x, actor.y - me.y) < NEAR + 0.6);
      if (key !== null && reachable) {
        selectedKey = key;
        options.onSelect(key);
      }
    }
    drag = null;
  };
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * (event.deltaY > 0 ? 0.9 : 1.1)));
    clampCamera();
  };

  canvas.tabIndex = 0;
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("keyup", onKeyUp);
  canvas.addEventListener("blur", onBlur);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  document.addEventListener("visibilitychange", onVisibility);
  start();

  return {
    update,
    setMode(next) {
      if (next === mode) return;
      mode = next;
      nearKey = null;
      options.onNearChange(null);
    },
    setAvatar(appearance) {
      if (avatar !== null && appearanceKey(avatar) === appearanceKey(appearance)) return;
      avatar = appearance;
      ensureSheet(appearance);
    },
    focusAgent(key) {
      const actor = actors.get(key);
      if (actor === undefined) return;
      selectedKey = key;
      if (mode === "free") placeCamera(actor.x, actor.y);
      clampCamera();
    },
    dispose() {
      stop();
      stopObservingResize();
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("blur", onBlur);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
