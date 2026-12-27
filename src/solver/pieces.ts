import {type Vec2, add, scale} from '../geom2d/vec';
import {clipConvex} from '../geom2d/halfplane';
import {AREA_EPS, area, ensureCCW} from '../geom2d/polygon';
import {zoneThicknesses} from '../model/zones';
import type {WallFrame} from './frame';
import {ZONE_COUNT, type ZoneCuts} from './types';

/** Zone band as a long CCW quad, extended well past both ends so the end cuts decide its length. */
export function bandPolygon(f: WallFrame, z: number): Vec2[] {
  const ext = f.len + 100000;
  const a = add(f.a, scale(f.u, -ext));
  const b = add(f.b, scale(f.u, ext));
  const o0 = scale(f.nExt, f.offsets[z]);
  const o1 = scale(f.nExt, f.offsets[z + 1]);
  return ensureCCW([add(a, o0), add(b, o0), add(b, o1), add(a, o1)]);
}

/** Convex pieces of every zone: the band clipped by each region of the cuts at both ends. */
export function wallPieces(f: WallFrame, cutsAtA: ZoneCuts, cutsAtB: ZoneCuts): Vec2[][][] {
  const t = zoneThicknesses(f.buildUp);
  const zones: Vec2[][][] = [];
  for (let z = 0; z < ZONE_COUNT; z++) {
    zones.push(t[z] > 0 ? zonePieces(f, z, cutsAtA, cutsAtB) : []);
  }
  return zones;
}

export function zonePieces(
  f: WallFrame,
  z: number,
  cutsAtA: ZoneCuts,
  cutsAtB: ZoneCuts,
): Vec2[][] {
  const out: Vec2[][] = [];
  const band = bandPolygon(f, z);
  for (const ra of cutsAtA[z]) {
    for (const rb of cutsAtB[z]) {
      let poly = band;
      for (const h of [...ra, ...rb]) {
        poly = clipConvex(poly, h);
        if (!poly.length) {
          break;
        }
      }
      if (poly.length && area(poly) >= AREA_EPS) {
        out.push(ensureCCW(poly));
      }
    }
  }
  return out;
}
