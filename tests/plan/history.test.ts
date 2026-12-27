import {addNode, addWall} from '../../src/model/edit';
import {deserializePlan, serializePlan} from '../../src/model/plan';
import {sampleHouse} from '../../src/model/sample';
import {v} from '../../src/geom2d/vec';
import {History} from '../../src/plan/history';

// Undo walks back through finished edits and redo walks forward again. A new edit after an undo
// starts a new branch, so the undone steps can no longer be redone.

test('undo returns earlier states in reverse order and redo replays them', () => {
  const h = new History('s0');
  h.commit('s1');
  h.commit('s2');
  expect(h.undo()).toBe('s1');
  expect(h.undo()).toBe('s0');
  expect(h.undo()).toBeNull();
  expect(h.redo()).toBe('s1');
  expect(h.redo()).toBe('s2');
  expect(h.redo()).toBeNull();
});

// Saving happens on every frame that changed something; a state equal to the current one is not
// an edit, or undo would need several presses to get past it.
test('committing the current state again adds no step', () => {
  const h = new History('s0');
  expect(h.commit('s0')).toBe(false);
  expect(h.canUndo).toBe(false);
  expect(h.commit('s1')).toBe(true);
  expect(h.commit('s1')).toBe(false);
  expect(h.undo()).toBe('s0');
  expect(h.canUndo).toBe(false);
});

test('a new edit after an undo drops the redo steps', () => {
  const h = new History('s0');
  h.commit('s1');
  h.undo();
  expect(h.canRedo).toBe(true);
  h.commit('s2');
  expect(h.canRedo).toBe(false);
  expect(h.undo()).toBe('s0');
});

// The history is bounded so a long session doesn't grow memory without end; the oldest go first.
test('only the most recent steps are kept', () => {
  const h = new History('s0', 3);
  for (let i = 1; i <= 5; i++) {
    h.commit(`s${i}`);
  }
  expect(h.undo()).toBe('s4');
  expect(h.undo()).toBe('s3');
  expect(h.undo()).toBe('s2');
  expect(h.undo()).toBeNull();
});

// Undo reloads a snapshot and the app then saves the plan again. That save must reproduce the
// snapshot exactly, or it would count as a new edit and throw away every redo step.
test('a plan loaded from a snapshot serializes back to the same snapshot', () => {
  const p = sampleHouse();
  addWall(p, addNode(p, v(123.4, 567.8)), addNode(p, v(-901.2, 345.6)), 'partition-89', true);
  for (const plan of [sampleHouse(), p]) {
    const s = serializePlan(plan);
    expect(serializePlan(deserializePlan(s))).toBe(s);
  }
});
