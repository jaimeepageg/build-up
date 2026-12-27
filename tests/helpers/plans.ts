import type {Plan} from '../../src/model/types';

/** Build a plan from coordinates. Node ids = index+1, wall ids = index+1. */
export function makePlan(
  nodes: Array<[number, number]>,
  walls: Array<[number, number, string, boolean?]>,
): Plan {
  const plan: Plan = {
    nodes: new Map(),
    walls: new Map(),
    primaryOverride: new Map(),
    wallHeight: 2700,
    nextId: 1,
  };
  nodes.forEach(([x, y], i) => {
    plan.nodes.set(i + 1, {id: i + 1, x, y});
  });
  walls.forEach(([a, b, buildUp, flip], i) => {
    plan.walls.set(i + 1, {id: i + 1, a, b, buildUp, flip: !!flip});
  });
  plan.nextId = Math.max(nodes.length, walls.length) + 1;
  return plan;
}

/** Counter-clockwise rectangle from (0,0); flip=false puts every exterior outside. */
export function rect(w: number, h: number, buildUp: string): Plan {
  return makePlan(
    [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ],
    [
      [1, 2, buildUp],
      [2, 3, buildUp],
      [3, 4, buildUp],
      [4, 1, buildUp],
    ],
  );
}

/**
 * Two walls meeting at (0,0). Wall 1 runs (-5000,0)→(0,0), wall 2 runs (0,0)→5000·(cos φ, sin φ)
 * with φ = 180° − angleDeg. 90 = convex L, −90 = reflex, 135 = obtuse convex, 170 = a 10° bend.
 */
export function corner(angleDeg: number, buA: string, buB: string): Plan {
  const phi = ((180 - angleDeg) * Math.PI) / 180;
  return makePlan(
    [
      [-5000, 0],
      [0, 0],
      [5000 * Math.cos(phi), 5000 * Math.sin(phi)],
    ],
    [
      [1, 2, buA],
      [2, 3, buB],
    ],
  );
}

/**
 * A closed CCW house with a bay like the sample house: wall 3 is the bay front, of length `front`;
 * walls 2 and 4 are 45° sides of depth 600. bayPlan(1800) has the sample house's bay.
 */
export function bayPlan(front: number): Plan {
  const x0 = 3500;
  const d = 600;
  const x1 = x0 + d;
  const x2 = x1 + front;
  const x3 = x2 + d;
  const xe = x3 + 3500;
  return makePlan(
    [
      [0, 0],
      [x0, 0],
      [x1, -d],
      [x2, -d],
      [x3, 0],
      [xe, 0],
      [xe, 7000],
      [0, 7000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
      [3, 4, 'tf140-larch'],
      [4, 5, 'tf140-larch'],
      [5, 6, 'tf140-larch'],
      [6, 7, 'tf200-larch'],
      [7, 8, 'tf140-render'],
      [8, 1, 'tf140-larch'],
    ],
  );
}
