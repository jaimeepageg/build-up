import * as THREE from 'three';
import {v} from '../../src/geom2d/vec';
import {
  type ConvexSolid,
  type Plane,
  type Vec3,
  dot3,
  norm3,
  prism,
  volume,
} from '../../src/geom3d/solid';
import {moveNode} from '../../src/model/edit';
import {sampleHouse} from '../../src/model/sample';
import {solveAll} from '../../src/solver/solve';
import {solveIncremental} from '../../src/solver/incremental';
import {type ViewState, planCentre, sectionPlane} from '../../src/render3d/convert';
import {hatchBasis} from '../../src/render3d/hatch';
import {LayerMeshes, sectionPieces} from '../../src/render3d/layers';
import {polyArea3} from '../helpers/geom3';
import {rect} from '../helpers/plans';
import {mulberry32} from '../helpers/rng';

function view(section: ViewState['section']): ViewState {
  return {extPeel: 0, intPeel: 0, explode: 0, hiddenMaterials: new Set(), section};
}

/** Every directed edge is matched by its reverse: the surface has no hole. */
function watertight(faces: Vec3[][]): boolean {
  const edges: Array<[Vec3, Vec3]> = faces.flatMap(f =>
    f.map((p, i): [Vec3, Vec3] => [p, f[(i + 1) % f.length]]),
  );
  const near = (p: Vec3, q: Vec3) =>
    Math.abs(p.x - q.x) < 1e-5 && Math.abs(p.y - q.y) < 1e-5 && Math.abs(p.z - q.z) < 1e-5;
  return edges.every(([a, b]) => edges.some(([c, d]) => near(a, d) && near(b, c)));
}

function flipped(p: Plane): Plane {
  return {n: {x: -p.n.x, y: -p.n.y, z: -p.n.z}, d: -p.d};
}

// A vertical cut across the south wall of a plain rectangle meets each of its eight layers once.
test('a vertical section across a wall gives one cap per non-empty layer', () => {
  const plan = rect(6000, 4000, 'tf140-larch');
  const sol = solveAll(plan);
  const plane = sectionPlane({offset: 0, azimuthDeg: 0, tiltDeg: 0}, planCentre(plan));
  const pieces = sol.walls
    .get(1)!
    .zones.flat()
    .map(poly => prism(poly, 0, 2700));
  expect(sectionPieces(pieces, plane).caps.length).toBe(8);
});

// The cap is the real cut face, so its area is what a drawn section would show: the stud zone's
// 140 mm by the 2700 mm wall height.
test('the section cap area of a structure layer = thickness × wall height', () => {
  const plan = rect(6000, 4000, 'tf140-larch');
  const sol = solveAll(plan);
  const plane = sectionPlane({offset: 0, azimuthDeg: 0, tiltDeg: 0}, planCentre(plan));
  const {caps} = sectionPieces(
    sol.walls.get(1)!.zones[4].map(p => prism(p, 0, 2700)),
    plane,
  );
  expect(caps.length).toBe(1);
  expect(polyArea3(caps[0])).toBeCloseTo(140 * 2700, 0);
});

// Tilting the plane by t stretches the cut across the wall's height by 1 / cos t; a cap faked or
// projected onto a vertical plane would keep the untilted area.
test('a section tilted 30° cuts the stud layer in a face 1 / cos 30° larger', () => {
  const plan = rect(6000, 4000, 'tf140-larch');
  const sol = solveAll(plan);
  const plane = sectionPlane({offset: 0, azimuthDeg: 0, tiltDeg: 30}, planCentre(plan));
  const {caps} = sectionPieces(
    sol.walls.get(1)!.zones[4].map(p => prism(p, 0, 2700)),
    plane,
  );
  expect(caps.length).toBe(1);
  expect(polyArea3(caps[0])).toBeCloseTo((140 * 2700) / Math.cos(Math.PI / 6), 0);
});

// With no section the model must be exactly the uncut solids.
test('no section → no caps, faces untouched', () => {
  const s = prism([v(0, 0), v(10, 0), v(10, 10), v(0, 10)], 0, 10);
  expect(sectionPieces([s], null)).toEqual({bodyFaces: s.faces, caps: []});
});

// The cap is drawn by its own hatched mesh. If the body also drew it, the two coplanar faces would
// fight for the same pixels and the hatching would flicker.
test('the body faces leave out the cap', () => {
  const s = prism([v(0, 0), v(1000, 0), v(1000, 1000), v(0, 1000)], 0, 1000);
  const plane = {n: norm3({x: 1, y: 1, z: 1}), d: 900};
  const {bodyFaces, caps} = sectionPieces([s], plane);
  expect(caps.length).toBe(1);
  const onPlane = (f: Vec3[]) => f.every(p => Math.abs(dot3(plane.n, p) - plane.d) < 1e-6);
  expect(bodyFaces.some(onPlane)).toBe(false);
});

// No missing caps and no holes at any angle or tilt: every cut piece of the sample house is closed,
// and the two sides of the cut add up to the whole piece.
test('random sections through the sample house leave every piece closed, with no volume lost', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const solids: ConvexSolid[] = [...sol.walls.values()].flatMap(ws =>
    ws.zones.flat().map(poly => prism(poly, 0, plan.wallHeight)),
  );
  const centre = planCentre(plan);
  const rnd = mulberry32(12);
  let cut = 0;
  let fiveSided = 0;
  for (let k = 0; k < 40; k++) {
    const plane = sectionPlane(
      {
        offset: (rnd() - 0.5) * 6000,
        azimuthDeg: rnd() * 360,
        tiltDeg: (rnd() - 0.5) * 170,
      },
      centre,
    );
    for (const s of solids) {
      const a = sectionPieces([s], plane);
      const b = sectionPieces([s], flipped(plane));
      // Checked on every side that has faces, not only where a cap came back: a missing cap must
      // fail here, not switch the check off.
      for (const side of [a, b]) {
        if (side.bodyFaces.length) {
          expect(watertight([...side.bodyFaces, ...side.caps])).toBe(true);
        }
      }
      if (a.bodyFaces.length && b.bodyFaces.length) {
        cut++;
        fiveSided += a.caps.filter(c => c.length === 5).length;
      }
      const va = a.bodyFaces.length ? volume({faces: [...a.bodyFaces, ...a.caps]}) : 0;
      const vb = b.bodyFaces.length ? volume({faces: [...b.bodyFaces, ...b.caps]}) : 0;
      expect(va + vb).toBeCloseTo(volume(s), -2);
    }
  }
  // The planes must actually cut pieces, including the corner cuts that give five-sided caps, or
  // the checks above prove nothing.
  expect(cut).toBeGreaterThan(500);
  expect(fiveSided).toBeGreaterThan(0);
});

// A plane through a cube's centre, square to its diagonal, cuts every face: the cap is the regular
// hexagon of side 1000 / √2, the most sided cut a box can give.
test('a cut oblique to every face of a box gives the six-sided cap with its exact area', () => {
  const s = prism([v(0, 0), v(1000, 0), v(1000, 1000), v(0, 1000)], 0, 1000);
  const n = norm3({x: 1, y: 1, z: 1});
  const {bodyFaces, caps} = sectionPieces([s], {n, d: dot3(n, {x: 500, y: 500, z: 500})});
  expect(caps.length).toBe(1);
  expect(caps[0].length).toBe(6);
  expect(polyArea3(caps[0])).toBeCloseTo(((3 * Math.sqrt(3)) / 4) * 1e6, 0);
  expect(watertight([...bodyFaces, ...caps])).toBe(true);
});

// The hatch coordinates are taken along the plane in Three space. They must be unit length and lie
// in the plane, or the pattern would be scaled wrongly (mm vs m) or smeared along the cut.
test('the hatch basis is orthonormal and lies in the section plane, in Three axes', () => {
  const plane = sectionPlane({offset: 0, azimuthDeg: 35, tiltDeg: 30}, v(0, 0));
  const {e1, e2} = hatchBasis(plane);
  const n = new THREE.Vector3(plane.n.x, plane.n.z, -plane.n.y);
  expect(e1.length()).toBeCloseTo(1);
  expect(e2.length()).toBeCloseTo(1);
  expect(e1.dot(e2)).toBeCloseTo(0);
  expect(e1.dot(n)).toBeCloseTo(0);
  expect(e2.dot(n)).toBeCloseTo(0);
});

function capMeshes(root: THREE.Group): THREE.Mesh[] {
  return root.children.flatMap(m => m.children as THREE.Mesh[]);
}

// Hatching runs on across walls because it depends only on position: caps of one material share a
// single material object, and every hatch material uses the same plane axes.
test('caps of the same material share one hatch material, and all hatches share the plane axes', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  layers.setSection(plan, sol, view({offset: 0, azimuthDeg: 0, tiltDeg: 0}));
  const caps = capMeshes(root).filter(c => c.visible && c.geometry.drawRange.count > 0);
  const byMaterial = new Map<THREE.Material, number>();
  for (const c of caps) {
    const m = c.material as THREE.Material;
    byMaterial.set(m, (byMaterial.get(m) ?? 0) + 1);
  }
  // The cut crosses the house twice, so some material is cut in more than one wall.
  expect(Math.max(...byMaterial.values())).toBeGreaterThan(1);
  const axes = [...byMaterial.keys()].map(m => {
    const u = (m as THREE.ShaderMaterial).uniforms;
    return [u.uE1.value.toArray(), u.uE2.value.toArray()];
  });
  for (const a of axes) {
    expect(a).toEqual(axes[0]);
  }
});

// A drag with the section on rewrites buffers only: no mesh is created or removed, so nothing
// flickers, and every cap stays on the plane that was set even when the drag moves the plan's
// centre.
test('dragging with the section on keeps meshes and keeps every cap on the plane that was set', () => {
  const plan = sampleHouse();
  let sol = solveAll(plan);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  const section = {offset: 0, azimuthDeg: 20, tiltDeg: 30};
  const plane = sectionPlane(section, planCentre(plan));
  layers.setSection(plan, sol, view(section));
  const meshes = [...root.children];
  const caps = capMeshes(root);
  // Node 8 is the north-east corner at (10000, 7000): moving it east moves the plan's centre.
  for (let k = 1; k <= 20; k++) {
    moveNode(plan, 8, v(10000 + 100 * k, 7000));
    const r = solveIncremental(plan, sol, [8]);
    sol = r.solution;
    layers.update(plan, sol, r.changed, view(section));
    expect(root.children).toEqual(meshes);
    expect(capMeshes(root)).toEqual(caps);
  }
  let checked = 0;
  for (const c of capMeshes(root)) {
    const pos = c.geometry.getAttribute('position');
    for (let i = 0; i < c.geometry.drawRange.count; i++) {
      // Back from Three metres (x, y-up, -z) to plan millimetres.
      const p = {x: pos.getX(i) * 1000, y: -pos.getZ(i) * 1000, z: pos.getY(i) * 1000};
      expect(Math.abs(dot3(plane.n, p) - plane.d)).toBeLessThan(0.5);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(0);
});

// A wall first pushed through the plane mid-drag must fill a cap buffer that already exists. If cap
// buffers were only made on first use, that drag would create GPU buffers mid-gesture.
test('a wall dragged through the plane fills its existing cap buffers', () => {
  const plan = sampleHouse();
  let sol = solveAll(plan);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  // A vertical plane at x = 11000, just east of the house, so at first it cuts nothing.
  layers.setSection(plan, sol, view({offset: 6000, azimuthDeg: 0, tiltDeg: 0}));
  const attrs = () => capMeshes(root).map(c => c.geometry.getAttribute('position'));
  const before = attrs();
  expect(capMeshes(root).some(c => c.visible)).toBe(false);
  // Nodes 7 and 8 are the east corners: dragging them east pushes the east wall through the plane.
  for (let x = 10100; x <= 12000; x += 100) {
    moveNode(plan, 7, v(x, 0));
    moveNode(plan, 8, v(x, 7000));
    const r = solveIncremental(plan, sol, [7, 8]);
    sol = r.solution;
    layers.update(plan, sol, r.changed, view({offset: 6000, azimuthDeg: 0, tiltDeg: 0}));
  }
  expect(capMeshes(root).some(c => c.visible)).toBe(true);
  const after = attrs();
  for (let i = 0; i < before.length; i++) {
    expect(after[i]).toBe(before[i]);
  }
});

// The app keeps one anchor for the section, so the plane does not jump when a drag moves the plan's
// centre, and the plan's section line reads the very plane the 3D view cut.
test('setSection cuts with the plane through the given anchor and exposes that plane', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const layers = new LayerMeshes(new THREE.Group());
  const section = {offset: 0, azimuthDeg: 0, tiltDeg: 0};
  const anchor = v(2000, 1000);
  layers.setSection(plan, sol, view(section), anchor);
  expect(layers.plane).toEqual(sectionPlane(section, anchor));
  layers.setSection(plan, sol, view(null), anchor);
  expect(layers.plane).toBeNull();
});

// Turning the section off must bring back the whole model: uncut bodies and no caps.
test('turning the section off restores uncut bodies and hides every cap', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const root = new THREE.Group();
  const layers = new LayerMeshes(root);
  layers.setSection(plan, sol, view(null));
  const full = root.children.map(m => (m as THREE.Mesh).geometry.drawRange.count);
  layers.setSection(plan, sol, view({offset: 0, azimuthDeg: 0, tiltDeg: 0}));
  expect(root.children.map(m => (m as THREE.Mesh).geometry.drawRange.count)).not.toEqual(full);
  layers.setSection(plan, sol, view(null));
  expect(root.children.map(m => (m as THREE.Mesh).geometry.drawRange.count)).toEqual(full);
  expect(capMeshes(root).some(c => c.visible)).toBe(false);
});
