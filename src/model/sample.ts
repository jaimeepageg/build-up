import type {NodeId, Plan} from './types';

/**
 * A made-up single-storey house. The outer loop runs counter-clockwise, so flip=false puts every
 * external wall's exterior outside. It has a bay (short walls), corners between different build-ups,
 * T-junctions where partitions meet external walls, and one partition-on-partition T.
 */
export function sampleHouse(): Plan {
  const plan: Plan = {
    nodes: new Map(),
    walls: new Map(),
    primaryOverride: new Map(),
    wallHeight: 2700,
    nextId: 1,
  };
  const node = (x: number, y: number): NodeId => {
    const id = plan.nextId++;
    plan.nodes.set(id, {id, x, y});
    return id;
  };
  const wall = (a: NodeId, b: NodeId, buildUp: string) => {
    const id = plan.nextId++;
    plan.walls.set(id, {id, a, b, buildUp, flip: false});
  };

  const sw = node(0, 0);
  const bay0 = node(3500, 0);
  const bay1 = node(4100, -600);
  const bay2 = node(5900, -600);
  const bay3 = node(6500, 0);
  const sT = node(7500, 0);
  const se = node(10000, 0);
  const ne = node(10000, 7000);
  const nT = node(7500, 7000);
  const nw = node(0, 7000);
  const wT = node(0, 3500);
  const mid = node(7500, 3500);

  wall(sw, bay0, 'tf140-larch');
  wall(bay0, bay1, 'tf140-larch');
  wall(bay1, bay2, 'tf140-larch');
  wall(bay2, bay3, 'tf140-larch');
  wall(bay3, sT, 'tf140-larch');
  wall(sT, se, 'tf140-larch');
  wall(se, ne, 'tf200-larch');
  wall(ne, nT, 'tf140-render');
  wall(nT, nw, 'tf140-render');
  wall(nw, wT, 'tf140-larch');
  wall(wT, sw, 'tf140-larch');
  wall(sT, mid, 'partition-89');
  wall(mid, nT, 'partition-89');
  wall(wT, mid, 'partition-89');
  return plan;
}
