import {v} from '../../src/geom2d/vec';
import {createPlan, deserializePlan, nodePos, serializePlan} from '../../src/model/plan';
import {
  addNode,
  addWall,
  moveNode,
  translateWall,
  deleteWall,
  deleteWallAndHeal,
  splitWall,
  mergeNodes,
  setBuildUp,
  toggleFlip,
  swapPrimary,
  extRightOfOutgoing,
  flipToMatch,
} from '../../src/model/edit';

// Walls only ever meet at shared nodes. Splitting and merging are what keep that true
// while the user draws and drops, so the solver never sees a wall ending mid-span on another.

test('splitWall keeps build-up and flip, projects the point onto the wall', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const w = addWall(p, a, b, 'tf140-larch', true);
  const n = splitWall(p, w, v(400, 250));
  expect(nodePos(p, n)).toEqual(v(400, 0));
  expect([...p.walls.values()].every(x => x.flip && x.buildUp === 'tf140-larch')).toBe(true);
  expect(p.walls.size).toBe(2);
  // The original id stays on the a-side half; the halves are joined at the new node.
  expect(p.walls.get(w)).toMatchObject({a, b: n});
});

test('mergeNodes removes zero-length and duplicate walls', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const c = addNode(p, v(1000, 10));
  const ab = addWall(p, a, b, 'tf140-larch', false);
  addWall(p, b, c, 'tf140-larch', false);
  addWall(p, a, c, 'tf140-larch', false);
  mergeNodes(p, b, c); // b-c becomes zero length; a-c duplicates a-b
  expect([...p.walls.keys()]).toEqual([ab]);
  expect(p.nodes.has(c)).toBe(false);
});

test('deleteWall removes orphan nodes and stale primary overrides', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const w = addWall(p, a, b, 'tf140-larch', false);
  p.primaryOverride.set(a, w);
  deleteWall(p, w);
  expect(p.nodes.size).toBe(0);
  expect(p.primaryOverride.size).toBe(0);
});

test('deleteWall keeps nodes still used by other walls', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const c = addNode(p, v(1000, 1000));
  const w1 = addWall(p, a, b, 'tf140-larch', false);
  addWall(p, b, c, 'tf140-larch', false);
  deleteWall(p, w1);
  expect([...p.nodes.keys()].sort()).toEqual([b, c].sort());
});

test('addWall refuses a wall from a node to itself', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  expect(() => addWall(p, a, a, 'tf140-larch', false)).toThrow();
});

test('translateWall moves both nodes, dragging connected walls with them', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const c = addNode(p, v(1000, 1000));
  const w = addWall(p, a, b, 'tf140-larch', false);
  addWall(p, b, c, 'tf140-larch', false);
  expect(translateWall(p, w, v(0, -200)).sort()).toEqual([a, b].sort());
  expect([nodePos(p, a), nodePos(p, b), nodePos(p, c)]).toEqual([
    v(0, -200),
    v(1000, -200),
    v(1000, 1000),
  ]);
  moveNode(p, c, v(5, 5));
  expect(nodePos(p, c)).toEqual(v(5, 5));
});

test('setBuildUp, toggleFlip and swapPrimary', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const c = addNode(p, v(1000, 1000));
  const w1 = addWall(p, a, b, 'tf140-larch', false);
  const w2 = addWall(p, b, c, 'tf140-larch', false);
  setBuildUp(p, w1, 'tf200-larch');
  toggleFlip(p, w1);
  expect(p.walls.get(w1)).toMatchObject({buildUp: 'tf200-larch', flip: true});
  swapPrimary(p, b, w2);
  expect(p.primaryOverride.get(b)).toBe(w1);
  swapPrimary(p, b, w1);
  expect(p.primaryOverride.get(b)).toBe(w2);
});

test('extRightOfOutgoing follows the a→b exterior-right convention', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const w = p.walls.get(addWall(p, a, b, 'tf140-larch', false))!;
  expect([extRightOfOutgoing(w, a), extRightOfOutgoing(w, b)]).toEqual([true, false]);
  w.flip = true;
  expect([extRightOfOutgoing(w, a), extRightOfOutgoing(w, b)]).toEqual([false, true]);
});

test('flipToMatch: a wall drawn on from a CCW wall keeps the exterior on the same side', () => {
  // Wall 1 runs east with exterior south (flip=false). Continuing north from its end node:
  // the exterior must be east, which is right of travel → flip=false.
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const w = addWall(p, a, b, 'tf140-larch', false);
  expect(flipToMatch(p, b, w)).toBe(false);
  // Continuing from its START node (drawing westward out of a), exterior must stay south = left of travel → flip=true.
  expect(flipToMatch(p, a, w)).toBe(true);
  expect(flipToMatch(p, a, null)).toBe(false);
});

// A wall whose nodes coincide mid-drag must not produce a NaN node: NaN serialises to null, and the
// saved plan would then fail to load and be silently replaced by the sample house.
test('splitWall on a zero-length wall returns its node and creates nothing', () => {
  const p = createPlan();
  const a = addNode(p, v(500, 500));
  const b = addNode(p, v(500, 500));
  const w = addWall(p, a, b, 'tf140-larch', false);
  expect(splitWall(p, w, v(600, 600))).toBe(a);
  expect([p.nodes.size, p.walls.size]).toEqual([2, 1]);
});

// The user's "which wall runs through" choice at the far corner must survive a split of that wall.
test('splitWall re-points a primary override at the old b-node to the new half', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1000, 0));
  const c = addNode(p, v(1000, 1000));
  const w = addWall(p, a, b, 'tf140-larch', false);
  addWall(p, b, c, 'tf140-larch', false);
  p.primaryOverride.set(b, w);
  const n = splitWall(p, w, v(500, 0));
  const half = [...p.walls.values()].find(x => x.a === n && x.b === b)!;
  expect(p.primaryOverride.get(b)).toBe(half.id);
});

// Drawing a wall onto another splits the host wall in two. Deleting the drawn wall must give the
// host wall back whole: otherwise a stray corner stays on it and a click selects only half of it.
test('deleteWallAndHeal heals a straight split it leaves behind into one wall with the original ends', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(4000, 0));
  const host = addWall(p, a, b, 'tf140-larch', true);
  const mid = splitWall(p, host, v(1500, 0));
  const t = addNode(p, v(1500, 2000));
  const drawn = addWall(p, mid, t, 'partition-89', false);
  expect(p.walls.size).toBe(3);
  deleteWallAndHeal(p, drawn);
  expect(p.walls.size).toBe(1);
  expect(p.nodes.has(mid)).toBe(false);
  expect(p.walls.get(host)).toMatchObject({a, b, flip: true, buildUp: 'tf140-larch'});
});

// Healing must never change the shape or the build-up, so it only happens where the two walls
// left at the corner run straight on with the same build-up and the same exterior side.
test.each([
  ['a bend', v(4000, 500), 'tf140-larch', false],
  ['a change of build-up', v(4000, 0), 'tf140-render', false],
  ['exteriors on opposite sides', v(4000, 0), 'tf140-larch', true],
] as const)('deleteWall keeps the corner at %s', (_, end, buildUp, flipSecond) => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const mid = addNode(p, v(1500, 0));
  const b = addNode(p, end);
  addWall(p, a, mid, 'tf140-larch', false);
  addWall(p, mid, b, buildUp, flipSecond);
  const t = addNode(p, v(1500, 2000));
  const drawn = addWall(p, mid, t, 'partition-89', false);
  deleteWallAndHeal(p, drawn);
  expect(p.walls.size).toBe(2);
  expect(p.nodes.has(mid)).toBe(true);
});

// A choice of which wall runs through, made at the far end of the half that goes away, must
// survive the heal by moving to the merged wall.
test('deleteWallAndHeal re-points a primary override on the removed half to the merged wall', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(4000, 0));
  const c = addNode(p, v(4000, 3000));
  const host = addWall(p, a, b, 'tf140-larch', false);
  addWall(p, b, c, 'tf140-larch', false);
  const mid = splitWall(p, host, v(1500, 0));
  const half = [...p.walls.values()].find(w => w.a === mid || w.b === mid)!;
  const otherHalf = [...p.walls.values()].find(
    w => w.id !== host && w.id !== half.id && (w.a === mid || w.b === mid),
  )!;
  p.primaryOverride.set(b, otherHalf.id);
  const drawn = addWall(p, mid, addNode(p, v(1500, 2000)), 'partition-89', false);
  deleteWallAndHeal(p, drawn);
  expect(p.primaryOverride.get(b)).toBe(host);
});

// Bay sides run at 45°, and plans go through a save and reload between drawing and deleting; the
// split point must still read as straight on so the side heals back into one wall.
test('deleteWallAndHeal heals a split on a diagonal wall, also after a save and reload', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const b = addNode(p, v(1300, 1300));
  const side = addWall(p, a, b, 'tf140-larch', false);
  const mid = splitWall(p, side, v(500, 520));
  const drawn = addWall(p, mid, addNode(p, v(-1500, 2500)), 'partition-89', false);
  const q = deserializePlan(serializePlan(p));
  deleteWallAndHeal(q, drawn);
  expect(q.walls.size).toBe(1);
  expect(q.walls.get(side)).toMatchObject({a, b});
});

// Healing belongs to the user deleting a wall. A node drop merges through mergeNodes, which drops
// zero-length walls as housekeeping; that must leave the node the user dropped onto in place.
test('mergeNodes never heals away the node it merged onto', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const m = addNode(p, v(1000, 0));
  const b = addNode(p, v(2000, 0));
  addWall(p, a, m, 'tf140-larch', false);
  addWall(p, m, b, 'tf140-larch', false);
  const c = addNode(p, v(1000, 5));
  addWall(p, m, c, 'tf140-larch', false);
  mergeNodes(p, m, c);
  expect(p.nodes.has(m)).toBe(true);
  expect(p.walls.size).toBe(2);
});

// Healing must never lay a wall on top of another: if a wall already joins the two far ends, the
// merged wall would duplicate it, and two walls on one node pair break the solver's chains.
test('deleteWallAndHeal keeps the corner when a wall already joins the far ends', () => {
  const p = createPlan();
  const a = addNode(p, v(0, 0));
  const m = addNode(p, v(2000, 0));
  const b = addNode(p, v(4000, 0));
  addWall(p, a, b, 'tf140-larch', false);
  addWall(p, a, m, 'tf140-larch', false);
  addWall(p, m, b, 'tf140-larch', false);
  const stub = addWall(p, m, addNode(p, v(2000, 2000)), 'tf140-larch', false);
  deleteWallAndHeal(p, stub);
  expect(p.nodes.has(m)).toBe(true);
  const pairs = [...p.walls.values()].map(w => [w.a, w.b].sort().join('-'));
  expect(new Set(pairs).size).toBe(pairs.length);
});
