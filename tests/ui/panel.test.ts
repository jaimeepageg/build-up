import {getBuildUp} from '../../src/model/buildups';
import {sampleHouse} from '../../src/model/sample';
import {ZONES} from '../../src/model/types';
import type {Flag} from '../../src/solver/types';
import {detailBands, flagCopy, legendMaterials, spreadLabels} from '../../src/ui/panel';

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

// The build-up detail draws each layer as a band whose height follows its thickness, so the
// drawing reads like the wall; membranes are 2 mm, so they get a minimum height to stay visible.
test('detailBands stacks layers in order, proportional to thickness, none thinner than the minimum', () => {
  const layers = getBuildUp('tf140-larch').layers;
  const bands = detailBands(
    layers.map(l => l.thickness),
    160,
    3,
  );
  expect(bands).toHaveLength(layers.length);
  expect(bands[0].y).toBe(0);
  for (let i = 1; i < bands.length; i++) {
    expect(bands[i].y).toBeCloseTo(bands[i - 1].y + bands[i - 1].h, 9);
  }
  const last = bands.at(-1)!;
  expect(last.y + last.h).toBeCloseTo(160, 9);
  for (const b of bands) {
    expect(b.h).toBeGreaterThanOrEqual(3);
  }
  const studs = layers.findIndex(l => l.fn === 'structure');
  const cladding = layers.findIndex(l => l.fn === 'ext-finish');
  expect(bands[studs].h).toBeGreaterThan(bands[cladding].h);
  // Thicker layer, taller band: the extra over the minimum is shared in proportion.
  const extra = (i: number) => bands[i].h - 3;
  expect(extra(studs) / extra(cladding)).toBeCloseTo(
    layers[studs].thickness / layers[cladding].thickness,
    9,
  );
});

// The detail's labels sit beside their layers but must not overlap: a 2 mm membrane between thin
// boards would put three labels on the same line. They keep their order and stay inside the drawing.
test('spreadLabels keeps labels in order, a gap apart, inside the height, and moves them as little as needed', () => {
  const ys = spreadLabels([10, 11, 12, 80, 159], 14, 160);
  for (let i = 1; i < ys.length; i++) {
    expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(14 - 1e-9);
  }
  expect(ys[0]).toBeGreaterThanOrEqual(7);
  expect(ys.at(-1)!).toBeLessThanOrEqual(160 - 7);
  // A label with room around it stays on its layer.
  expect(ys[3]).toBe(80);
  // Labels already far enough apart do not move at all.
  expect(spreadLabels([20, 60, 100], 14, 160)).toEqual([20, 60, 100]);
});
