import * as THREE from 'three';
import type {Vec2} from '../geom2d/vec';
import {clipByPlane} from '../geom3d/clip';
import {type ConvexSolid, type Plane, type Vec3, prism} from '../geom3d/solid';
import {toTriangles} from '../geom3d/triangulate';
import {getBuildUp, MATERIALS} from '../model/buildups';
import {type MaterialId, type Plan, type WallId, ZONES} from '../model/types';
import {wallFrame} from '../solver/frame';
import type {Solution} from '../solver/types';
import {type ViewState, explodeOffset, planCentre, sectionPlane, zoneVisible} from './convert';
import {createHatchMaterial, setHatchPlane} from './hatch';

interface LayerInfo {
  wallId: WallId;
  zone: number;
  material: MaterialId;
  hasGeometry: boolean;
}

/**
 * The section as geometry: each solid is cut by the plane, and the faces left on the kept side are
 * returned apart from the cut faces (the caps), which are drawn by their own hatched mesh.
 */
export function sectionPieces(
  solids: ConvexSolid[],
  plane: Plane | null,
): {bodyFaces: Vec3[][]; caps: Vec3[][]} {
  if (!plane) {
    return {bodyFaces: solids.flatMap(s => s.faces), caps: []};
  }
  const bodyFaces: Vec3[][] = [];
  const caps: Vec3[][] = [];
  for (const s of solids) {
    const {kept, cap} = clipByPlane(s, plane);
    if (!kept) {
      continue;
    }
    // clipByPlane closes the kept solid with the cap itself; drawing it in the body as well would
    // put two coplanar faces in the same place.
    bodyFaces.push(...kept.faces.filter(f => f !== cap));
    if (cap) {
      caps.push(cap);
    }
  }
  return {bodyFaces, caps};
}

/**
 * One mesh per (wall, zone), with its section cap as a child mesh so that it shares the layer's
 * visibility and explode offset. Meshes and their buffers are reused across rebuilds and hidden
 * rather than removed when a layer vanishes, so a drag never creates or destroys GPU objects
 * mid-gesture — that is what keeps the model from flickering.
 */
export class LayerMeshes {
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly info = new Map<string, LayerInfo>();
  private readonly materials = new Map<MaterialId, THREE.MeshStandardMaterial>();
  private readonly hatches = new Map<MaterialId, THREE.ShaderMaterial>();
  /**
   * Fixed by setSection rather than recomputed on each update: the plane is placed from the plan's
   * centre, which a drag can move, and the walls a drag doesn't touch keep their old cut.
   */
  private currentPlane: Plane | null = null;
  private readonly planeQuad: THREE.Mesh;

  constructor(private readonly root: THREE.Group) {
    this.planeQuad = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        // Graphite and faint: the hatched caps carry the section, the quad only places the plane.
        color: 0x1d2125,
        transparent: true,
        opacity: 0.05,
        side: THREE.DoubleSide,
        depthWrite: false,
        // Pushed back so it loses the depth test to the caps it is coplanar with, and only tints
        // the empty part of the plane.
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    this.planeQuad.visible = false;
    this.root.add(this.planeQuad);
  }

  /** The section plane the model is cut by, or null; the plan's section line should use this. */
  get plane(): Plane | null {
    return this.currentPlane;
  }

  /**
   * Set the section plane (or none) and recut every wall. Call when the section parameters change.
   * The plane is placed from `anchor`, which the caller keeps fixed while the plan is edited.
   */
  setSection(plan: Plan, sol: Solution, view: ViewState, anchor: Vec2 = planCentre(plan)): void {
    this.currentPlane = view.section ? sectionPlane(view.section, anchor) : null;
    for (const m of this.hatches.values()) {
      if (this.currentPlane) {
        setHatchPlane(m, this.currentPlane);
      }
    }
    this.placePlaneQuad(plan, anchor);
    this.update(plan, sol, 'all', view);
  }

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
        if (!material) {
          // The build-up has no layer here; only a build-up change, a full rebuild, brings one.
          const layer = this.info.get(key);
          if (layer) {
            layer.hasGeometry = false;
          }
          continue;
        }
        if (!pieces.length) {
          // Make the mesh now, empty and hidden, so a drag that grows this layer back creates
          // nothing; an existing one is kept for the same reason.
          const mesh = this.meshFor(key, material);
          this.info.set(key, {wallId: id, zone: z, material, hasGeometry: false});
          capOf(mesh).visible = false;
          continue;
        }
        const {bodyFaces, caps} = sectionPieces(
          pieces.map(p => prism(p, 0, plan.wallHeight)),
          this.currentPlane,
        );
        const mesh = this.meshFor(key, material);
        this.info.set(key, {wallId: id, zone: z, material, hasGeometry: bodyFaces.length > 0});
        writeGeometry(mesh.geometry, bodyFaces);
        const cap = capOf(mesh);
        writeGeometry(cap.geometry, caps);
        cap.visible = caps.length > 0;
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
    for (const m of [...this.materials.values(), ...this.hatches.values()]) {
      m.dispose();
    }
    this.materials.clear();
    this.hatches.clear();
    this.root.remove(this.planeQuad);
    this.planeQuad.geometry.dispose();
    (this.planeQuad.material as THREE.Material).dispose();
  }

  /** The faint quad that shows where the plane is, centred near the plan and sized to cover it. */
  private placePlaneQuad(plan: Plan, centre: {x: number; y: number}): void {
    const plane = this.currentPlane;
    this.planeQuad.visible = plane !== null;
    if (!plane) {
      return;
    }
    let size = plan.wallHeight;
    for (const n of plan.nodes.values()) {
      size = Math.max(size, 2 * Math.hypot(n.x - centre.x, n.y - centre.y));
    }
    const mid = {x: centre.x, y: centre.y, z: plan.wallHeight / 2};
    const off = plane.n.x * mid.x + plane.n.y * mid.y + plane.n.z * mid.z - plane.d;
    const onPlane = {
      x: mid.x - off * plane.n.x,
      y: mid.y - off * plane.n.y,
      z: mid.z - off * plane.n.z,
    };
    this.planeQuad.position.set(onPlane.x / 1000, onPlane.z / 1000, -onPlane.y / 1000);
    this.planeQuad.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(plane.n.x, plane.n.z, -plane.n.y),
    );
    this.planeQuad.scale.setScalar((size * 1.2) / 1000);
  }

  private meshFor(key: string, material: MaterialId): THREE.Mesh {
    let mesh = this.meshes.get(key);
    if (!mesh) {
      const geometry = new THREE.BufferGeometry();
      mesh = new THREE.Mesh(geometry, this.material(material));
      // Bounds change on every drag; skipping culling avoids recomputing them each frame.
      mesh.frustumCulled = false;
      // The cap is made with its layer, never later, so turning the section on mid-drag creates
      // nothing.
      const cap = new THREE.Mesh(new THREE.BufferGeometry(), this.hatch(material));
      reserve(cap.geometry, CAP_RESERVE_TRIANGLES);
      cap.frustumCulled = false;
      cap.visible = false;
      mesh.add(cap);
      this.meshes.set(key, mesh);
      this.root.add(mesh);
    } else {
      mesh.material = this.material(material);
      capOf(mesh).material = this.hatch(material);
    }
    return mesh;
  }

  private hatch(id: MaterialId): THREE.ShaderMaterial {
    let m = this.hatches.get(id);
    if (!m) {
      m = createHatchMaterial(MATERIALS[id].color, MATERIALS[id].hatch);
      if (this.currentPlane) {
        setHatchPlane(m, this.currentPlane);
      }
      this.hatches.set(id, m);
    }
    return m;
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
      capOf(mesh).geometry.dispose();
    }
    this.meshes.delete(key);
    this.info.delete(key);
  }
}

/**
 * A cut layer usually has one or two caps of up to eight sides. Reserving room for this many
 * triangles when the layer is made means a wall first pushed through the plane mid-drag fills an
 * existing buffer instead of creating one.
 */
const CAP_RESERVE_TRIANGLES = 16;

function reserve(geometry: THREE.BufferGeometry, triangles: number): void {
  const floats = triangles * 9;
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(floats), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(floats), 3));
  geometry.setDrawRange(0, 0);
}

function capOf(mesh: THREE.Mesh): THREE.Mesh {
  // meshFor gives every layer mesh exactly one child, its cap.
  return mesh.children[0] as THREE.Mesh;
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
