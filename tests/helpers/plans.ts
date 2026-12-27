import { Plan } from '../../src/model/types';

/** Build a plan from coordinates. Node ids = index+1, wall ids = index+1. */
export function makePlan(nodes: [number, number][], walls: [number, number, string, boolean?][]): Plan {
  const plan: Plan = { nodes: new Map(), walls: new Map(), primaryOverride: new Map(), wallHeight: 2700, nextId: 1 };
  nodes.forEach(([x, y], i) => plan.nodes.set(i + 1, { id: i + 1, x, y }));
  walls.forEach(([a, b, buildUp, flip], i) => plan.walls.set(i + 1, { id: i + 1, a, b, buildUp, flip: !!flip }));
  plan.nextId = Math.max(nodes.length, walls.length) + 1;
  return plan;
}

/** Counter-clockwise rectangle from (0,0); flip=false puts every exterior outside. */
export const rect = (w: number, h: number, buildUp: string) =>
  makePlan([[0, 0], [w, 0], [w, h], [0, h]], [[1, 2, buildUp], [2, 3, buildUp], [3, 4, buildUp], [4, 1, buildUp]]);

/**
 * Two walls meeting at (0,0). Wall 1 runs (-5000,0)→(0,0), wall 2 runs (0,0)→5000·(cos φ, sin φ)
 * with φ = 180° − angleDeg. 90 = convex L, −90 = reflex, 135 = obtuse convex, 170 = a 10° bend.
 */
export function corner(angleDeg: number, buA: string, buB: string): Plan {
  const phi = ((180 - angleDeg) * Math.PI) / 180;
  return makePlan([[-5000, 0], [0, 0], [5000 * Math.cos(phi), 5000 * Math.sin(phi)]], [[1, 2, buA], [2, 3, buB]]);
}
