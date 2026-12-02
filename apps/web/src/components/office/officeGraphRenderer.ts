import { observeResize } from "../../lib/observeResize";
import type { GraphStatus, OfficeGraph, OfficeGraphLink, OfficeGraphNode } from "./officeGraph";

export interface OfficeGraphRenderer {
  update(graph: OfficeGraph): void;
  focus(key: string | null): void;
  dispose(): void;
}

export interface OfficeGraphRendererOptions {
  readonly onSelect: (key: string | null) => void;
  readonly onSelectMe: () => void;
  readonly onMove: (key: string, office: string) => void;
  readonly labels: {
    readonly me: () => string;
    readonly waiting: (count: number) => string;
    readonly minutes: (count: number) => string;
  };
}

interface SimNode {
  node: OfficeGraphNode;
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  fade: number;
  dying: boolean;
}

interface Halo {
  readonly office: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

const ME_KEY = "\u0000me";
const ME_RADIUS = 18;
const MANAGER_RADIUS = 13;
const AGENT_RADIUS = 10;
const SUBAGENT_RADIUS = 7;
const SETTLE_STEPS = 300;
const DAMPING = 0.86;
const ANCHOR_PULL = 0.004;
const REPULSION = 1700;
const REPULSION_RANGE = 160_000;
const LINEAGE_LENGTH = 74;
const OFFICE_LENGTH = 80;
const LINK_STRENGTH = 0.03;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.4;
const START_ZOOM = 0.85;
const LABEL_ZOOM = 0.9;
const CLICK_SLOP = 4;
const POP_MS = 450;
const FADE_STEP = 0.03;
const MINUTE_MS = 60_000;
const COLOR_REFRESH_MS = 2000;
const WAITING: ReadonlySet<GraphStatus> = new Set(["approval", "question", "reminder"]);
const RESTING: ReadonlySet<GraphStatus> = new Set(["idle", "offline"]);
const PULSING: ReadonlySet<GraphStatus> = new Set(["working", "scheduled"]);

const OFFICE_HUES = [212, 152, 330, 38, 268, 188, 8, 92];

const GLYPHS: Partial<Record<GraphStatus, string>> = {
  failed: "✚",
  scheduled: "⏱",
  blocked: "⏸",
  guest: "✉",
};

const BADGES: Partial<Record<GraphStatus, string>> = {
  approval: "!",
  question: "?",
  reminder: "⏰",
};

export function createOfficeGraphRenderer(
  canvas: HTMLCanvasElement,
  options: OfficeGraphRendererOptions,
): OfficeGraphRenderer {
  const context = canvas.getContext("2d");
  const sims = new Map<string, SimNode>();
  let links: ReadonlyArray<OfficeGraphLink> = [];
  let offices: ReadonlyArray<string> = [];
  const view = { x: 0, y: 0, k: START_ZOOM };
  let width = 0;
  let height = 0;
  let ratio = 1;
  let frameHandle: number | null = null;
  let settled = false;
  let hovered: SimNode | null = null;
  let selected: string | null = null;
  let dragged: SimNode | null = null;
  let panning: { x: number; y: number; vx: number; vy: number } | null = null;
  let downAt: { x: number; y: number } | null = null;
  let colorsReadAt = 0;
  const colors = {
    working: "",
    waiting: "",
    failed: "",
    info: "",
    resting: "",
    me: "",
    text: "",
    card: "",
  };

  const readColors = () => {
    const style = getComputedStyle(canvas);
    const read = (name: string) => style.getPropertyValue(name).trim();
    colors.working = read("--success");
    colors.waiting = read("--warning");
    colors.failed = read("--destructive");
    colors.info = read("--info");
    colors.resting = read("--muted-foreground");
    colors.me = read("--primary");
    colors.text = read("--foreground");
    colors.card = read("--card");
    colorsReadAt = performance.now();
  };

  const me: SimNode = {
    node: {
      key: ME_KEY,
      label: "",
      office: null,
      status: "working",
      manager: false,
      parentKey: null,
      done: false,
      workingSince: null,
      queuePosition: null,
    },
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    born: 0,
    fade: 1,
    dying: false,
  };

  const resize = () => {
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  };
  const stopObservingResize = observeResize(canvas, resize);
  resize();
  readColors();

  const anchors = () => {
    const ring = Math.max(160, Math.min(width, height) * 0.38);
    const map = new Map<string | null, { x: number; y: number }>();
    offices.forEach((office, index) => {
      const angle = -Math.PI / 2 + (index / Math.max(1, offices.length)) * Math.PI * 2 + 0.35;
      map.set(office, { x: Math.cos(angle) * ring * 1.3, y: Math.sin(angle) * ring * 0.95 });
    });
    map.set(null, { x: ring * 0.55, y: ring * 0.15 });
    return map;
  };

  const radiusOf = (sim: SimNode) => {
    if (sim === me) return ME_RADIUS;
    if (sim.node.manager) return MANAGER_RADIUS;
    const parent = sim.node.parentKey === null ? undefined : sims.get(sim.node.parentKey);
    return parent !== undefined && !parent.node.manager ? SUBAGENT_RADIUS : AGENT_RADIUS;
  };

  const colorOf = (sim: SimNode) => {
    if (sim === me) return colors.me;
    const { status } = sim.node;
    if (WAITING.has(status) || status === "blocked") return colors.waiting;
    if (status === "working") return colors.working;
    if (status === "scheduled" || status === "guest") return colors.info;
    if (status === "failed") return colors.failed;
    return colors.resting;
  };

  const alive = () => [...sims.values()].filter((sim) => !sim.dying);

  const step = () => {
    const anchorOf = anchors();
    const all = [me, ...sims.values()];
    for (const sim of sims.values()) {
      if (sim === dragged) continue;
      const anchor = anchorOf.get(sim.node.office) ?? anchorOf.get(null);
      if (anchor === undefined) continue;
      sim.vx += (anchor.x - sim.x) * ANCHOR_PULL;
      sim.vy += (anchor.y - sim.y) * ANCHOR_PULL;
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distanceSquared = dx * dx + dy * dy || 0.01;
        if (distanceSquared > REPULSION_RANGE) continue;
        const force = REPULSION / distanceSquared;
        const distance = Math.sqrt(distanceSquared);
        dx /= distance;
        dy /= distance;
        a.vx -= dx * force;
        a.vy -= dy * force;
        b.vx += dx * force;
        b.vy += dy * force;
      }
    }
    for (const link of links) {
      const a = sims.get(link.from);
      const b = sims.get(link.to);
      if (a === undefined || b === undefined) continue;
      const rest = link.kind === "lineage" ? LINEAGE_LENGTH : OFFICE_LENGTH;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy) || 0.01;
      const force = (distance - rest) * LINK_STRENGTH;
      a.vx += (dx / distance) * force;
      a.vy += (dy / distance) * force;
      b.vx -= (dx / distance) * force;
      b.vy -= (dy / distance) * force;
    }
    for (const sim of all) {
      if (sim === me || sim === dragged) {
        sim.vx = 0;
        sim.vy = 0;
        continue;
      }
      sim.vx *= DAMPING;
      sim.vy *= DAMPING;
      sim.x += sim.vx;
      sim.y += sim.vy;
    }
  };

  const update: OfficeGraphRenderer["update"] = (graph) => {
    offices = graph.offices;
    links = graph.links;
    const now = performance.now();
    const anchorOf = anchors();
    const present = new Set(graph.nodes.map((node) => node.key));
    for (const sim of sims.values()) if (!present.has(sim.node.key)) sim.dying = true;
    graph.nodes.forEach((node, index) => {
      const existing = sims.get(node.key);
      if (existing !== undefined) {
        existing.node = node;
        existing.dying = false;
        return;
      }
      const parent = node.parentKey === null ? undefined : sims.get(node.parentKey);
      const origin = parent ?? anchorOf.get(node.office) ?? anchorOf.get(null) ?? { x: 0, y: 0 };
      sims.set(node.key, {
        node,
        x: origin.x + Math.cos(index * 2.4) * 30,
        y: origin.y + Math.sin(index * 2.4) * 30,
        vx: 0,
        vy: 0,
        born: settled ? now : 0,
        fade: settled ? 0.01 : 1,
        dying: false,
      });
    });
    if (!settled) {
      for (let index = 0; index < SETTLE_STEPS; index++) step();
      settled = true;
    }
  };

  const toScreen = (point: { x: number; y: number }) => ({
    x: width / 2 + (point.x + view.x) * view.k,
    y: height / 2 + (point.y + view.y) * view.k,
  });
  const toWorld = (x: number, y: number) => ({
    x: (x - width / 2) / view.k - view.x,
    y: (y - height / 2) / view.k - view.y,
  });

  const halos = (): Array<Halo> =>
    offices.flatMap((office) => {
      const members = alive().filter((sim) => sim.node.office === office);
      if (members.length === 0) return [];
      const x = members.reduce((sum, sim) => sum + sim.x, 0) / members.length;
      const y = members.reduce((sum, sim) => sum + sim.y, 0) / members.length;
      const r = Math.max(
        48,
        ...members.map((sim) => Math.hypot(sim.x - x, sim.y - y) + radiusOf(sim) + 22),
      );
      return [{ office, x, y, r }];
    });

  const neighborsOf = (sim: SimNode) => {
    const keys = new Set([sim.node.key]);
    for (const link of links) {
      if (link.from === sim.node.key) keys.add(link.to);
      if (link.to === sim.node.key) keys.add(link.from);
    }
    return keys;
  };

  const circle = (x: number, y: number, r: number) => {
    context?.beginPath();
    context?.arc(x, y, r, 0, Math.PI * 2);
  };

  const drawHalos = () => {
    if (context === null) return;
    for (const halo of halos()) {
      const point = toScreen(halo);
      const r = halo.r * view.k;
      const color = `hsl(${OFFICE_HUES[offices.indexOf(halo.office) % OFFICE_HUES.length] ?? 0} 70% 62%)`;
      context.fillStyle = color;
      context.globalAlpha = 0.07;
      circle(point.x, point.y, r);
      context.fill();
      context.globalAlpha = 0.4;
      context.setLineDash([3, 5]);
      context.strokeStyle = color;
      context.lineWidth = 1;
      context.stroke();
      context.setLineDash([]);
      context.globalAlpha = 0.95;
      context.font = "600 12px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(halo.office.toUpperCase(), point.x, point.y - r - 6);
      context.globalAlpha = 1;
    }
  };

  const drawLinks = (time: number, dim: (sim: SimNode) => number) => {
    if (context === null) return;
    for (const link of links) {
      const a = sims.get(link.from);
      const b = sims.get(link.to);
      if (a === undefined || b === undefined) continue;
      const start = toScreen(a);
      const end = toScreen(b);
      const alpha = Math.min(dim(a), dim(b)) * Math.min(a.fade, b.fade);
      context.strokeStyle = colors.resting;
      context.globalAlpha = (link.kind === "lineage" ? 0.5 : 0.25) * alpha;
      context.lineWidth = link.kind === "lineage" ? 1.6 : 1;
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
      if (link.kind === "lineage" && b.node.status === "working") {
        context.fillStyle = colors.working;
        for (let index = 0; index < 3; index++) {
          const progress = (time / 1400 + index / 3) % 1;
          context.globalAlpha = 0.9 * alpha * Math.sin(progress * Math.PI);
          circle(
            start.x + (end.x - start.x) * progress,
            start.y + (end.y - start.y) * progress,
            2.2,
          );
          context.fill();
        }
      }
      context.globalAlpha = 1;
    }
  };

  const minutesSince = (since: string | null) => {
    if (since === null) return null;
    const minutes = Math.floor((Date.now() - Date.parse(since)) / MINUTE_MS);
    return Number.isFinite(minutes) && minutes >= 1 ? minutes : null;
  };

  const drawNode = (
    sim: SimNode,
    time: number,
    alpha: number,
    focused: boolean,
    labelled: boolean,
  ) => {
    if (context === null) return;
    const point = toScreen(sim);
    const age = sim.born === 0 ? 1 : (time - sim.born) / POP_MS;
    const pop = age < 1 ? 1 + Math.sin(age * Math.PI) * 0.6 : 1;
    const r = radiusOf(sim) * view.k * pop * (0.6 + 0.4 * sim.fade);
    const color = colorOf(sim);
    const { status } = sim.node;
    const resting = sim !== me && RESTING.has(status);
    const base = alpha * sim.fade * (resting ? (status === "offline" ? 0.35 : 0.55) : 1);

    if (sim === me || PULSING.has(status)) {
      const phase = (time / 1600 + sim.x * 0.001) % 1;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.globalAlpha = base * 0.5 * (1 - phase);
      circle(point.x, point.y, r + phase * 16 * view.k);
      context.stroke();
    }
    if (sim !== me && WAITING.has(status)) {
      context.fillStyle = color;
      context.globalAlpha = base * (0.18 + 0.22 * (0.5 + 0.5 * Math.sin(time / 260)));
      circle(point.x, point.y, r + 7 * view.k);
      context.fill();
    }
    context.globalAlpha = base;
    context.fillStyle = color;
    circle(point.x, point.y, r);
    context.fill();
    if (focused) {
      context.strokeStyle = colors.text;
      context.lineWidth = 2;
      circle(point.x, point.y, r + 3);
      context.stroke();
    }

    context.textAlign = "center";
    const glyph =
      sim === me ? options.labels.me().slice(0, 1) : sim.node.manager ? "★" : GLYPHS[status];
    if (glyph !== undefined) {
      context.fillStyle = colors.card;
      context.font = `700 ${Math.max(9, r * 0.9)}px system-ui, sans-serif`;
      context.fillText(glyph, point.x, point.y + r * 0.33);
    }
    const badge = sim === me ? undefined : BADGES[status];
    if (badge !== undefined) {
      const text = `${sim.node.queuePosition ?? ""}${badge}`;
      context.font = "800 10px system-ui, sans-serif";
      const badgeWidth = Math.max(14, context.measureText(text).width + 8);
      context.fillStyle = colors.waiting;
      context.beginPath();
      context.roundRect(point.x + r * 0.5, point.y - r - 9, badgeWidth, 14, 7);
      context.fill();
      context.fillStyle = colors.card;
      context.fillText(text, point.x + r * 0.5 + badgeWidth / 2, point.y - r + 2);
    }
    if (sim.node.done && resting) {
      context.fillStyle = colors.working;
      context.font = "800 11px system-ui, sans-serif";
      context.fillText("✓", point.x + r * 0.95, point.y - r * 0.8);
    }

    if (labelled) {
      context.globalAlpha = alpha * sim.fade * (focused ? 1 : resting ? 0.6 : 0.9);
      context.fillStyle = colors.text;
      context.font = `${focused || sim === me ? 600 : 500} 11px system-ui, sans-serif`;
      context.fillText(
        sim === me ? options.labels.me() : sim.node.label,
        point.x,
        point.y + r + 14,
      );
      const minutes = status === "working" ? minutesSince(sim.node.workingSince) : null;
      if (minutes !== null && sim !== me) {
        context.fillStyle = colors.resting;
        context.font = "500 10px system-ui, sans-serif";
        context.fillText(options.labels.minutes(minutes), point.x, point.y + r + 26);
      }
    }
    context.globalAlpha = 1;
  };

  const render = (time: number) => {
    if (context === null) return;
    if (time - colorsReadAt > COLOR_REFRESH_MS) readColors();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const selectedSim = selected === null ? undefined : sims.get(selected);
    const focus = hovered ?? selectedSim ?? null;
    const near = focus === null ? null : neighborsOf(focus);
    const dim = (sim: SimNode) => (near !== null && !near.has(sim.node.key) ? 0.18 : 1);

    drawHalos();
    drawLinks(time, dim);
    const ordered = [...sims.values()].toSorted(
      (left, right) => Number(left === focus) - Number(right === focus),
    );
    for (const sim of ordered) {
      const labelled =
        view.k > LABEL_ZOOM ||
        sim === focus ||
        (near?.has(sim.node.key) ?? false) ||
        !RESTING.has(sim.node.status);
      drawNode(sim, time, dim(sim), sim === focus || sim.node.key === selected, labelled);
    }
    drawNode(me, time, near === null ? 1 : 0.6, false, true);
    const waiting = alive().filter((sim) => WAITING.has(sim.node.status)).length;
    if (waiting > 0) {
      const point = toScreen(me);
      context.fillStyle = colors.waiting;
      context.font = "700 10px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(options.labels.waiting(waiting), point.x, point.y - ME_RADIUS * view.k - 10);
    }
  };

  const frame = (time: number) => {
    step();
    for (const [key, sim] of sims) {
      if (sim.dying) {
        sim.fade = Math.max(0, sim.fade - FADE_STEP);
        if (sim.fade === 0) sims.delete(key);
      } else if (sim.fade < 1) sim.fade = Math.min(1, sim.fade + FADE_STEP * 2);
    }
    render(time);
    frameHandle = window.requestAnimationFrame(frame);
  };
  const start = () => {
    if (frameHandle !== null || document.visibilityState === "hidden") return;
    frameHandle = window.requestAnimationFrame(frame);
  };
  const stop = () => {
    if (frameHandle !== null) window.cancelAnimationFrame(frameHandle);
    frameHandle = null;
  };
  const onVisibility = () => (document.visibilityState === "hidden" ? stop() : start());

  const local = (event: PointerEvent | WheelEvent) => {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const hit = (x: number, y: number) => {
    const world = toWorld(x, y);
    if (Math.hypot(me.x - world.x, me.y - world.y) < ME_RADIUS + 6) return me;
    let best: SimNode | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const sim of alive()) {
      const distance = Math.hypot(sim.x - world.x, sim.y - world.y);
      if (distance < radiusOf(sim) + 6 && distance < bestDistance) {
        best = sim;
        bestDistance = distance;
      }
    }
    return best;
  };

  const onPointerDown = (event: PointerEvent) => {
    const point = local(event);
    downAt = point;
    const target = hit(point.x, point.y);
    if (target !== null && target !== me) dragged = target;
    else panning = { x: point.x, y: point.y, vx: view.x, vy: view.y };
    canvas.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    const point = local(event);
    if (dragged !== null) {
      const world = toWorld(point.x, point.y);
      dragged.x = world.x;
      dragged.y = world.y;
      return;
    }
    if (panning !== null) {
      view.x = panning.vx + (point.x - panning.x) / view.k;
      view.y = panning.vy + (point.y - panning.y) / view.k;
      return;
    }
    const target = hit(point.x, point.y);
    hovered = target === me ? null : target;
    canvas.style.cursor = target === null ? "grab" : "pointer";
  };
  const onPointerUp = (event: PointerEvent) => {
    const point = local(event);
    const moved = downAt === null ? 0 : Math.hypot(point.x - downAt.x, point.y - downAt.y);
    if (moved < CLICK_SLOP) {
      const target = hit(point.x, point.y);
      if (target === me) options.onSelectMe();
      else {
        selected = target?.node.key ?? null;
        options.onSelect(selected);
      }
    } else if (dragged !== null && !dragged.node.manager) {
      const moving = dragged;
      const target = halos().find(
        (halo) =>
          halo.office !== moving.node.office &&
          Math.hypot(moving.x - halo.x, moving.y - halo.y) < halo.r,
      );
      if (target !== undefined) options.onMove(moving.node.key, target.office);
    }
    dragged = null;
    panning = null;
    downAt = null;
  };
  const onPointerLeave = () => {
    hovered = null;
  };
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    view.k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * (event.deltaY > 0 ? 0.92 : 1.08)));
  };

  canvas.style.cursor = "grab";
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  document.addEventListener("visibilitychange", onVisibility);
  start();

  return {
    update,
    focus(key) {
      selected = key;
      const sim = key === null ? undefined : sims.get(key);
      if (sim === undefined) return;
      view.x = -sim.x;
      view.y = -sim.y;
    },
    dispose() {
      stop();
      stopObservingResize();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
