import type {Vec2} from '../geom2d/vec';
import {getBuildUp} from './buildups';
import {sampleHouse} from './sample';
import type {Node, NodeId, Plan, Wall, WallId} from './types';

export const STORAGE_KEY = 'build-up:plan:v1';

export function createPlan(wallHeight = 2700): Plan {
  return {nodes: new Map(), walls: new Map(), primaryOverride: new Map(), wallHeight, nextId: 1};
}

export function newId(plan: Plan): number {
  return plan.nextId++;
}

export function nodePos(plan: Plan, id: NodeId): Vec2 {
  const n = plan.nodes.get(id);
  if (!n) {
    throw new Error(`unknown node: ${id}`);
  }
  return {x: n.x, y: n.y};
}

export function incidentWalls(plan: Plan, nodeId: NodeId): Wall[] {
  const out: Wall[] = [];
  for (const w of plan.walls.values()) {
    if (w.a === nodeId || w.b === nodeId) {
      out.push(w);
    }
  }
  return out.sort((p, q) => p.id - q.id);
}

export function otherNode(wall: Wall, nodeId: NodeId): NodeId {
  return wall.a === nodeId ? wall.b : wall.a;
}

export function serializePlan(plan: Plan): string {
  const byId = <T extends {id: number}>(m: Map<number, T>) =>
    [...m.values()].sort((a, b) => a.id - b.id);
  return JSON.stringify({
    nodes: byId(plan.nodes).map(n => ({id: n.id, x: n.x, y: n.y})),
    walls: byId(plan.walls).map(w => ({
      id: w.id,
      a: w.a,
      b: w.b,
      buildUp: w.buildUp,
      flip: w.flip,
    })),
    primaryOverride: [...plan.primaryOverride].sort((a, b) => a[0] - b[0]),
    wallHeight: plan.wallHeight,
    nextId: plan.nextId,
  });
}

function isNum(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}
function isId(x: unknown): x is number {
  // Number.isInteger only returns true for numbers, but it is not a type guard.
  return Number.isInteger(x) && (x as number) > 0;
}

/** Parse a saved plan. Throws on any shape problem, so callers can fall back to the sample. */
export function deserializePlan(s: string): Plan {
  const raw = JSON.parse(s);
  if (
    !raw ||
    !Array.isArray(raw.nodes) ||
    !Array.isArray(raw.walls) ||
    !Array.isArray(raw.primaryOverride)
  ) {
    throw new Error('invalid plan shape');
  }
  if (!isNum(raw.wallHeight) || raw.wallHeight <= 0 || !isId(raw.nextId)) {
    throw new Error('invalid plan header');
  }
  const plan = createPlan(raw.wallHeight);
  plan.nextId = raw.nextId;
  // raw is unchecked JSON. The casts below only name the expected shape; each field is checked
  // before it is copied.
  for (const n of raw.nodes as Node[]) {
    if (!isId(n?.id) || !isNum(n.x) || !isNum(n.y) || n.id >= plan.nextId) {
      throw new Error('invalid node');
    }
    plan.nodes.set(n.id, {id: n.id, x: n.x, y: n.y});
  }
  for (const w of raw.walls as Wall[]) {
    if (!isId(w?.id) || w.id >= plan.nextId || typeof w.flip !== 'boolean') {
      throw new Error('invalid wall');
    }
    if (!plan.nodes.has(w.a) || !plan.nodes.has(w.b) || w.a === w.b) {
      throw new Error('wall references a missing node');
    }
    getBuildUp(w.buildUp); // throws on an unknown build-up id
    plan.walls.set(w.id, {id: w.id, a: w.a, b: w.b, buildUp: w.buildUp, flip: w.flip});
  }
  for (const pair of raw.primaryOverride as Array<[NodeId, WallId]>) {
    if (!Array.isArray(pair) || !plan.nodes.has(pair[0]) || !plan.walls.has(pair[1])) {
      throw new Error('invalid override');
    }
    plan.primaryOverride.set(pair[0], pair[1]);
  }
  return plan;
}

export function savePlan(plan: Plan, storage: Storage = localStorage): void {
  storage.setItem(STORAGE_KEY, serializePlan(plan));
}

/** The saved plan, or the sample house when nothing valid is saved. */
export function loadPlan(storage: Storage = localStorage): Plan {
  const s = storage.getItem(STORAGE_KEY);
  if (!s) {
    return sampleHouse();
  }
  try {
    return deserializePlan(s);
  } catch {
    return sampleHouse();
  }
}
