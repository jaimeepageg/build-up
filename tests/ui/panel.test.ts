import {getBuildUp} from '../../src/model/buildups';
import {sampleHouse} from '../../src/model/sample';
import {ZONES} from '../../src/model/types';
import type {Flag} from '../../src/solver/types';
import {flagCopy, legendMaterials} from '../../src/ui/panel';

// The legend is read like a drawing key, from the outside of the wall in, so materials come in
// zone order: cladding first, plasterboard last. A material is placed by the innermost zone it
// fills, since partitions have plasterboard in their outer zone too.
test('legendMaterials lists the plan materials from exterior to interior', () => {
  const plan = sampleHouse();
  plan.walls.get([...plan.walls.keys()][0])!.buildUp = 'tf140-render';
  const zoneOf = new Map<string, number>();
  for (const w of plan.walls.values()) {
    for (const l of getBuildUp(w.buildUp).layers) {
      const z = ZONES.indexOf(l.fn);
      zoneOf.set(l.material, Math.max(zoneOf.get(l.material) ?? z, z));
    }
  }
  const order = legendMaterials(plan);
  expect(new Set(order)).toEqual(new Set(zoneOf.keys()));
  const zones = order.map(m => zoneOf.get(m)!);
  expect(zones).toEqual([...zones].sort((x, y) => x - y));
  expect(order[0]).toMatch(/larch|render/);
  expect(order.at(-1)).toBe('plasterboard');
});

// The solver uses one kind for two different problems; the panel must not tell the user two walls
// overlap when it is one wall's own layers.
test('flagCopy tells a one-wall overlap apart from two walls overlapping', () => {
  const flag = (wallIds: number[]): Flag => ({
    kind: 'overlap',
    severity: 'error',
    at: {x: 0, y: 0},
    wallIds,
    message: '',
  });
  expect(flagCopy(flag([3])).title).not.toBe(flagCopy(flag([3, 4])).title);
});
