import * as THREE from 'three';
import {v} from '../../src/geom2d/vec';
import {prism, type Vec3} from '../../src/geom3d/solid';
import {moveNode} from '../../src/model/edit';
import {solveAll} from '../../src/solver/solve';
import {solveIncremental} from '../../src/solver/incremental';
import {LayerMeshes, writeGeometry} from '../../src/render3d/layers';
import type {ViewState} from '../../src/render3d/convert';
import {bayPlan} from '../helpers/plans';

function view(): ViewState {
  return {extPeel: 0, intPeel: 0, explode: 0, hiddenMaterials: new Set(), section: null};
}
function box(w: number): Vec3[][] {
  return prism([v(0, 0), v(w, 0), v(w, 10), v(0, 10)], 0, 10).faces;
}

// Reusing buffers is what keeps a drag from allocating (and flickering) every frame.
test('writeGeometry reuses its buffer when the new geometry fits, and grows it when not', () => {
  const g = new THREE.BufferGeometry();
  writeGeometry(g, box(100));
  const first = g.getAttribute('position');
  writeGeometry(g, box(50));
  expect(g.getAttribute('position')).toBe(first);
  expect(g.drawRange.count).toBe(36);
  writeGeometry(g, [...box(10), ...box(20)]);
  expect(g.getAttribute('position')).not.toBe(first);
  expect(g.drawRange.count).toBe(72);
});

test('writeGeometry converts plan mm (Z up) to Three metres (Y up)', () => {
  const g = new THREE.BufferGeometry();
  writeGeometry(g, [
    [
      {x: 1000, y: 2000, z: 3000},
      {x: 1000, y: 2000, z: 3000},
      {x: 1000, y: 2000, z: 3000},
    ],
  ]);
  expect(Array.from((g.getAttribute('position').array as Float32Array).slice(0, 3))).toEqual([
    1, 3, -2,
  ]);
});

// A vanished layer is hidden, not disposed, and meshes are never recreated mid-drag, so a drag
// neither allocates nor flickers.
test('dragging a bay front to nothing hides its layers without creating or removing meshes', () => {
  const plan = bayPlan(1800);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  let sol = solveAll(plan);
  layers.update(plan, sol, 'all', view());
  const meshes = [...root.children];
  for (let x = 5900; x >= 4100; x -= 50) {
    moveNode(plan, 4, v(x, -600));
    const r = solveIncremental(plan, sol, [4]);
    sol = r.solution;
    layers.update(plan, sol, r.changed, view());
    expect(root.children).toEqual(meshes);
  }
  expect(meshes.filter(m => m.visible).length).toBeLessThan(meshes.length); // the front wall's layers are now hidden
});

// The other way round: a plan loaded, or undone to, with a collapsed short wall has empty layers.
// Dragging that wall longer must not create their meshes mid-drag either.
test('dragging a collapsed bay front open shows its layers without creating meshes', () => {
  const plan = bayPlan(100);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  let sol = solveAll(plan);
  layers.update(plan, sol, 'all', view());
  const meshes = [...root.children];
  const visibleBefore = meshes.filter(m => m.visible).length;
  for (let x = 4250; x <= 5900; x += 50) {
    moveNode(plan, 4, v(x, -600));
    const r = solveIncremental(plan, sol, [4]);
    sol = r.solution;
    layers.update(plan, sol, r.changed, view());
    expect(root.children).toEqual(meshes);
  }
  expect(meshes.filter(m => m.visible).length).toBeGreaterThan(visibleBefore);
});

test('peel and hidden materials toggle visibility only', () => {
  const plan = bayPlan(1800);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  const sol = solveAll(plan);
  layers.update(plan, sol, 'all', view());
  const all = root.children.filter(m => m.visible).length;
  layers.applyView(plan, {...view(), extPeel: 1});
  const peeled = root.children.filter(m => m.visible).length;
  layers.applyView(plan, {...view(), hiddenMaterials: new Set(['plasterboard'])});
  const noBoard = root.children.filter(m => m.visible).length;
  expect([peeled < all, noBoard < all, root.children.length]).toEqual([
    true,
    true,
    root.children.length,
  ]);
});
