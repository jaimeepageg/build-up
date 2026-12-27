import {type BuildUp, STRUCTURE_ZONE, ZONES} from './types';

/** Thickness of each of the 8 zones; 0 where the build-up has no layer with that function. */
export function zoneThicknesses(b: BuildUp): number[] {
  return ZONES.map(fn => b.layers.find(l => l.fn === fn)?.thickness ?? 0);
}

/**
 * Offsets of the 9 zone boundaries from the wall's location line, positive towards the exterior.
 * Boundary k sits between zone k-1 and zone k. Missing zones are zero-thick at the boundary
 * where they would sit.
 */
export function zoneOffsets(b: BuildUp): number[] {
  const t = zoneThicknesses(b);
  const o = Array.from({length: 9}, () => 0);
  for (let k = STRUCTURE_ZONE - 1; k >= 0; k--) {
    o[k] = o[k + 1] + t[k];
  }
  for (let k = STRUCTURE_ZONE + 1; k <= 8; k++) {
    o[k] = o[k - 1] - t[k - 1];
  }
  if (b.reference === 'structure-centre') {
    const shift = t[STRUCTURE_ZONE] / 2;
    for (let k = 0; k <= 8; k++) {
      o[k] += shift;
    }
  }
  return o;
}
