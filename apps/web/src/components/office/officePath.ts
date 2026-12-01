import type { OfficeLayout } from "./officeLayout";

export interface GridPoint {
  readonly x: number;
  readonly y: number;
}

const STEPS: ReadonlyArray<GridPoint> = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function findPath(
  layout: OfficeLayout,
  from: GridPoint,
  to: GridPoint,
): ReadonlyArray<GridPoint> | null {
  const start = { x: Math.round(from.x), y: Math.round(from.y) };
  const goal = { x: Math.round(to.x), y: Math.round(to.y) };
  const inside = (point: GridPoint) =>
    point.x >= 0 && point.y >= 0 && point.x < layout.cols && point.y < layout.rows;
  const index = (point: GridPoint) => point.y * layout.cols + point.x;
  if (!inside(start) || !inside(goal) || !layout.walkable[index(goal)]) return null;
  if (start.x === goal.x && start.y === goal.y) return [];

  const cameFrom = new Map<number, number>([[index(start), -1]]);
  const frontier: Array<GridPoint> = [start];
  for (let head = 0; head < frontier.length; head++) {
    const current = frontier[head]!;
    for (const step of STEPS) {
      const next = { x: current.x + step.x, y: current.y + step.y };
      if (!inside(next)) continue;
      const nextIndex = index(next);
      if (cameFrom.has(nextIndex) || !layout.walkable[nextIndex]) continue;
      cameFrom.set(nextIndex, index(current));
      if (next.x === goal.x && next.y === goal.y) {
        const path: Array<GridPoint> = [];
        let cursor = nextIndex;
        while (cursor !== index(start)) {
          path.push({ x: cursor % layout.cols, y: Math.floor(cursor / layout.cols) });
          cursor = cameFrom.get(cursor)!;
        }
        return path.toReversed();
      }
      frontier.push(next);
    }
  }
  return null;
}

export function nearestWalkable(layout: OfficeLayout, point: GridPoint): GridPoint | null {
  const origin = {
    x: Math.min(layout.cols - 1, Math.max(0, Math.round(point.x))),
    y: Math.min(layout.rows - 1, Math.max(0, Math.round(point.y))),
  };
  const seen = new Set<number>([origin.y * layout.cols + origin.x]);
  const frontier: Array<GridPoint> = [origin];
  for (let head = 0; head < frontier.length; head++) {
    const current = frontier[head]!;
    if (layout.walkable[current.y * layout.cols + current.x]) return current;
    for (const step of STEPS) {
      const next = { x: current.x + step.x, y: current.y + step.y };
      if (next.x < 0 || next.y < 0 || next.x >= layout.cols || next.y >= layout.rows) continue;
      const index = next.y * layout.cols + next.x;
      if (seen.has(index)) continue;
      seen.add(index);
      frontier.push(next);
    }
  }
  return null;
}
