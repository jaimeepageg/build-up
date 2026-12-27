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
