import {type Vec2, add, cross, dot, len, lerp, norm, sub} from '../geom2d/vec';
import {getBuildUp} from './buildups';
import {incidentWalls, newId, nodePos, otherNode} from './plan';
import type {NodeId, Plan, Wall, WallId} from './types';

// Editing operations. All of them mutate the plan in place.

export function addNode(plan: Plan, p: Vec2): NodeId {
  const id = newId(plan);
  plan.nodes.set(id, {id, x: p.x, y: p.y});
  return id;
}

export function addWall(plan: Plan, a: NodeId, b: NodeId, buildUp: string, flip: boolean): WallId {
  if (a === b) {
    throw new Error('a wall needs two different nodes');
  }
  if (!plan.nodes.has(a) || !plan.nodes.has(b)) {
    throw new Error('unknown node');
  }
  getBuildUp(buildUp); // throws on an unknown build-up id
  const id = newId(plan);
  plan.walls.set(id, {id, a, b, buildUp, flip});
  return id;
}

export function moveNode(plan: Plan, id: NodeId, p: Vec2): void {
  const n = plan.nodes.get(id);
  if (!n) {
    throw new Error(`unknown node: ${id}`);
  }
  n.x = p.x;
  n.y = p.y;
}

/** Move both nodes of a wall; walls sharing those nodes stretch to follow. */
export function translateWall(plan: Plan, wallId: WallId, delta: Vec2): NodeId[] {
  const w = mustWall(plan, wallId);
  for (const id of [w.a, w.b]) {
    moveNode(plan, id, add(nodePos(plan, id), delta));
  }
  return [w.a, w.b];
}

export function deleteWall(plan: Plan, wallId: WallId): void {
  const w = mustWall(plan, wallId);
  plan.walls.delete(wallId);
  for (const [node, wall] of plan.primaryOverride) {
    if (wall === wallId) {
      plan.primaryOverride.delete(node);
    }
  }
  for (const id of [w.a, w.b]) {
    if (incidentWalls(plan, id).length === 0) {
      plan.nodes.delete(id);
      plan.primaryOverride.delete(id);
    }
  }
}

/**
 * The user deleting a wall: deleteWall, then heal each end left with two walls. Only this path
 * heals; mergeNodes deletes walls as housekeeping and must keep the node it merged onto.
 */
export function deleteWallAndHeal(plan: Plan, wallId: WallId): void {
  const w = mustWall(plan, wallId);
  deleteWall(plan, wallId);
  for (const id of [w.a, w.b]) {
    if (plan.nodes.has(id) && incidentWalls(plan, id).length === 2) {
      healNode(plan, id);
    }
  }
}

/** Sine of the angle under which two walls through a node count as running straight on. */
const STRAIGHT_SIN = 1e-6;

/**
 * Merge the two walls at a node back into one when that changes nothing about the shape: they run
 * straight on, share a build-up and keep the exterior on the same side. This undoes the split left
 * behind when a wall that joined mid-span is deleted. The lower id survives.
 */
function healNode(plan: Plan, nodeId: NodeId): void {
  const [w1, w2] = incidentWalls(plan, nodeId).sort((x, y) => x.id - y.id);
  if (w1.buildUp !== w2.buildUp) {
    return;
  }
  if (extRightOfOutgoing(w1, nodeId) === extRightOfOutgoing(w2, nodeId)) {
    return;
  }
  const near = otherNode(w1, nodeId);
  const far = otherNode(w2, nodeId);
  // A wall already joining the two far ends would be duplicated by the merge.
  if (near === far || incidentWalls(plan, near).some(w => otherNode(w, near) === far)) {
    return;
  }
  const p = nodePos(plan, nodeId);
  const u1 = norm(sub(nodePos(plan, near), p));
  const u2 = norm(sub(nodePos(plan, far), p));
  if (Math.abs(cross(u1, u2)) > STRAIGHT_SIN || dot(u1, u2) > 0) {
    return;
  }
  // w1 keeps its direction, only reaching further along it, so its flip still holds.
  if (w1.a === nodeId) {
    w1.a = far;
  } else {
    w1.b = far;
  }
  plan.walls.delete(w2.id);
  plan.nodes.delete(nodeId);
  plan.primaryOverride.delete(nodeId);
  for (const [node, wall] of plan.primaryOverride) {
    if (wall === w2.id) {
      plan.primaryOverride.set(node, w1.id);
    }
  }
}

/** Snap distance (mm) within which a split lands on an existing end node instead of making a new one. */
const SPLIT_END_TOL = 1;

/**
 * Split a wall at the projection of p onto it. Both halves keep the build-up and flip; the original
 * id stays on the a-side half. A projection at (or past) an end returns that end node unchanged.
 */
export function splitWall(plan: Plan, wallId: WallId, p: Vec2): NodeId {
  const w = mustWall(plan, wallId);
  const a = nodePos(plan, w.a);
  const b = nodePos(plan, w.b);
  const ab = sub(b, a);
  const abLen = len(ab);
  if (abLen < SPLIT_END_TOL) {
    return w.a;
  }
  const t = dot(sub(p, a), ab) / (abLen * abLen);
  if (t * abLen <= SPLIT_END_TOL) {
    return w.a;
  }
  if ((1 - t) * abLen <= SPLIT_END_TOL) {
    return w.b;
  }
  const n = addNode(plan, lerp(a, b, t));
  const oldB = w.b;
  w.b = n;
  const id = newId(plan);
  plan.walls.set(id, {id, a: n, b: oldB, buildUp: w.buildUp, flip: w.flip});
  if (plan.primaryOverride.get(oldB) === wallId) {
    plan.primaryOverride.set(oldB, id);
  }
  return n;
}

/**
 * Merge node `drop` into node `keep`. Walls that become zero length are removed, and of walls that
 * now join the same pair of nodes only the lowest id is kept.
 */
export function mergeNodes(plan: Plan, keep: NodeId, drop: NodeId): void {
  if (keep === drop) {
    return;
  }
  if (!plan.nodes.has(keep) || !plan.nodes.has(drop)) {
    throw new Error('unknown node');
  }
  for (const w of plan.walls.values()) {
    if (w.a === drop) {
      w.a = keep;
    }
    if (w.b === drop) {
      w.b = keep;
    }
  }
  plan.nodes.delete(drop);
  plan.primaryOverride.delete(drop);

  const seen = new Set<string>();
  for (const w of [...plan.walls.values()].sort((p, q) => p.id - q.id)) {
    const key = w.a < w.b ? `${w.a}-${w.b}` : `${w.b}-${w.a}`;
    if (w.a === w.b || seen.has(key)) {
      deleteWall(plan, w.id);
    } else {
      seen.add(key);
    }
  }
}

export function setBuildUp(plan: Plan, wallId: WallId, id: string): void {
  getBuildUp(id); // throws on an unknown build-up id
  mustWall(plan, wallId).buildUp = id;
}

export function toggleFlip(plan: Plan, wallId: WallId): void {
  const w = mustWall(plan, wallId);
  w.flip = !w.flip;
}

/** At a two-wall corner, make the wall that is not currently primary run through. */
export function swapPrimary(plan: Plan, nodeId: NodeId, currentPrimary: WallId): void {
  const walls = incidentWalls(plan, nodeId);
  if (walls.length !== 2) {
    throw new Error('swapPrimary needs a node with exactly two walls');
  }
  const other = walls.find(w => w.id !== currentPrimary);
  if (!other || !walls.some(w => w.id === currentPrimary)) {
    throw new Error('currentPrimary is not at this node');
  }
  plan.primaryOverride.set(nodeId, other.id);
}

/** Travelling out of nodeId along the wall, is the exterior on the right? */
export function extRightOfOutgoing(wall: Wall, nodeId: NodeId): boolean {
  return (nodeId === wall.a) !== wall.flip;
}

/**
 * The flip for a new wall whose `a` is nodeId, so its exterior agrees with `continuesFrom`.
 * Sides agree iff extRightOfOutgoing differs between the two walls at the node; for the new wall
 * extRightOfOutgoing = !flip, so flip = extRightOfOutgoing(continuesFrom, node).
 */
export function flipToMatch(plan: Plan, nodeId: NodeId, continuesFrom: WallId | null): boolean {
  if (continuesFrom === null) {
    return false;
  }
  return extRightOfOutgoing(mustWall(plan, continuesFrom), nodeId);
}

function mustWall(plan: Plan, id: WallId): Wall {
  const w = plan.walls.get(id);
  if (!w) {
    throw new Error(`unknown wall: ${id}`);
  }
  return w;
}
