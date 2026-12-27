import * as THREE from 'three';
import {prism} from '../geom3d/solid';
import {toTriangles} from '../geom3d/triangulate';
import {getBuildUp, MATERIALS} from '../model/buildups';
import {type MaterialId, type Plan, type WallId, ZONES} from '../model/types';
import {wallFrame} from '../solver/frame';
import type {Solution} from '../solver/types';
import {type ViewState, explodeOffset, zoneVisible} from './convert';

interface LayerInfo {
  wallId: WallId;
  zone: number;
  material: MaterialId;
  hasGeometry: boolean;
}

/**
 * One mesh per (wall, zone). Meshes and their buffers are reused across rebuilds and hidden rather
 * than removed when a layer vanishes, so a drag never creates or destroys GPU objects mid-gesture —
 * that is what keeps the model from flickering.
 */
export class LayerMeshes {
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly info = new Map<string, LayerInfo>();
  private readonly materials = new Map<MaterialId, THREE.MeshStandardMaterial>();

  constructor(private readonly root: THREE.Group) {}

  update(plan: Plan, sol: Solution, changed: Set<WallId> | 'all', view: ViewState): void {
    if (changed === 'all') {
      for (const [key, layer] of this.info) {
        if (!plan.walls.has(layer.wallId)) {
          this.remove(key);
        }
      }
    }
    const ids = changed === 'all' ? [...sol.walls.keys()] : [...changed];
    for (const id of ids) {
      const wall = plan.walls.get(id);
      const wallSol = sol.walls.get(id);
      if (!wall || !wallSol) {
        for (let z = 0; z < ZONES.length; z++) {
          this.remove(`${id}:${z}`);
        }
        continue;
      }
      const buildUp = getBuildUp(wall.buildUp);
      for (let z = 0; z < ZONES.length; z++) {
        const key = `${id}:${z}`;
        const material = buildUp.layers.find(l => l.fn === ZONES[z])?.material;
        const pieces = wallSol.zones[z];
        if (!material || !pieces.length) {
          // Keep the mesh for when the layer comes back; applyView hides it.
          const layer = this.info.get(key);
          if (layer) {
            layer.hasGeometry = false;
          }
          continue;
        }
        const mesh = this.meshFor(key, material);
        this.info.set(key, {wallId: id, zone: z, material, hasGeometry: true});
        writeGeometry(
          mesh.geometry,
          pieces.flatMap(p => prism(p, 0, plan.wallHeight).faces),
        );
      }
    }
    this.applyView(plan, view);
  }

  /** Visibility (peel, legend) and explode offsets only; geometry is untouched. */
  applyView(plan: Plan, view: ViewState): void {
    for (const [key, layer] of this.info) {
      // info is only set after meshFor, and remove deletes both, so the mesh exists.
      const mesh = this.meshes.get(key)!;
      mesh.visible =
        layer.hasGeometry &&
        zoneVisible(layer.zone, view.extPeel, view.intPeel) &&
        !view.hiddenMaterials.has(layer.material);
      const frame = view.explode ? wallFrame(plan, layer.wallId) : null;
      const offset = frame ? explodeOffset(frame, layer.zone, view.explode) : {x: 0, y: 0};
      mesh.position.set(offset.x / 1000, 0, -offset.y / 1000);
    }
  }

  dispose(): void {
    for (const key of [...this.meshes.keys()]) {
      this.remove(key);
    }
    for (const m of this.materials.values()) {
      m.dispose();
    }
    this.materials.clear();
  }

  private meshFor(key: string, material: MaterialId): THREE.Mesh {
    let mesh = this.meshes.get(key);
    if (!mesh) {
      const geometry = new THREE.BufferGeometry();
      mesh = new THREE.Mesh(geometry, this.material(material));
      // Bounds change on every drag; skipping culling avoids recomputing them each frame.
      mesh.frustumCulled = false;
      this.meshes.set(key, mesh);
      this.root.add(mesh);
    } else {
      mesh.material = this.material(material);
    }
    return mesh;
  }

  private material(id: MaterialId): THREE.MeshStandardMaterial {
    let m = this.materials.get(id);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: MATERIALS[id].color,
        roughness: 0.85,
        metalness: 0,
      });
      this.materials.set(id, m);
    }
    return m;
  }

  private remove(key: string): void {
    const mesh = this.meshes.get(key);
    if (mesh) {
      this.root.remove(mesh);
      mesh.geometry.dispose();
    }
    this.meshes.delete(key);
    this.info.delete(key);
  }
}

/**
 * Write triangles into an existing geometry, reusing its buffers when they are big enough and
 * growing them with headroom otherwise, so steady dragging allocates nothing.
 */
export function writeGeometry(
  geometry: THREE.BufferGeometry,
  faces: Parameters<typeof toTriangles>[0],
): void {
  const {positions, normals} = toTriangles(faces);
  const count = positions.length / 3;
  // Only this function sets these attributes: always both together, as plain BufferAttributes over
  // Float32Arrays. That is what the casts and non-null assertions below rely on.
  let pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  let nor = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!pos || pos.array.length < positions.length) {
    const size = Math.ceil(positions.length * 1.5);
    pos = new THREE.BufferAttribute(new Float32Array(size), 3);
    nor = new THREE.BufferAttribute(new Float32Array(size), 3);
    geometry.setAttribute('position', pos);
    geometry.setAttribute('normal', nor);
  }
  const pa = pos.array as Float32Array;
  const na = nor!.array as Float32Array;
  for (let i = 0; i < positions.length; i += 3) {
    // Plan (x, y, z-up, mm) → Three (x, y-up, -z, m).
    pa[i] = positions[i] / 1000;
    pa[i + 1] = positions[i + 2] / 1000;
    pa[i + 2] = -positions[i + 1] / 1000;
    na[i] = normals[i];
    na[i + 1] = normals[i + 2];
    na[i + 2] = -normals[i + 1];
  }
  pos.needsUpdate = true;
  nor!.needsUpdate = true;
  geometry.setDrawRange(0, count);
}
