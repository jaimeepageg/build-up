# Build-up MVP — Design

Date: 2026-12-27
Status: draft for approval (revised after builder check)

## 1. Intent

Build-up turns a house plan into a 3D model where every layer of every wall is its own solid (cladding, battens, membrane, studs and insulation, service void, plasterboard). You drag a wall in the plan and every layer re-joins live in 3D. You can peel the house layer by layer, explode it, or slice it with a section plane whose cut faces are filled and hatched by material.

It is for self-builders who choose a build-up early and then struggle to see what it means at each corner, and for designers and kit firms who still explain build-ups with hand-drawn details.

The hard part, and the point of the project, is keeping a whole layered house valid while it changes under the mouse, in the author's own TypeScript with no geometry library. Junctions decide which layer runs through. Where two different build-ups meet, layers are matched by what they do, so the airtight membrane stays continuous. Short walls (such as a bay's) vanish inside their neighbours' layers without flicker, holes or overlaps, and only what moved is rebuilt.

This MVP is a foundation the author will keep building on. The target size is roughly 5–10k lines including tests. Every house in it is made up.

## 2. Goals (MVP)

1. **Plan editor (2D):** draw walls, drag a node, drag a whole wall, delete a wall, assign a build-up to a wall, flip its exterior side. The plan shows each wall's layer footprints, filled by material.
2. **Live 3D:** every layer of every wall is its own solid. It updates on every pointer move during a drag, with no flicker, holes or overlaps.
3. **Junctions:** free ends, L-corners (any angle, convex or reflex), straight continuations, T-junctions. Mixed build-ups are matched by layer function.
4. **Vanishing short walls:** a wall shorter than its neighbours' layers produces fewer solids, or none, instead of inverted or overlapping geometry.
5. **Incremental rebuild:** a drag recomputes only the affected junctions and walls.
6. **Peel:** hide layers progressively from the exterior inward (and optionally from the interior outward).
7. **Explode:** push each layer outward along its wall's exterior normal by an amount scaled by its order.
8. **Section plane:** any position and orientation (offset, azimuth, tilt). Cut faces are filled and hatched by material.
9. **Sample house:** a made-up single-storey plan that loads on start. It includes a bay with short walls, at least one corner between two different build-ups, and at least one T-junction with an internal partition.

## 3. Non-goals (MVP)

- Windows and doors, floors, roofs and eaves, multiple storeys, walls of different heights, curved walls.
- A UI for editing build-ups. Presets are defined in code.
- Undo/redo, export (IFC, DXF, glTF), accounts, a backend, mobile/touch support.
- Junctions of degree 4 or more, solved properly (see 6.6).
- Automatic splitting where two walls cross mid-span (it is detected and flagged instead).

The architecture must not block windows, floors and eaves (see 7).

## 4. Anti-goals (failure even if it "works")

- Visible gaps, overlaps or flicker during a drag.
- Using a geometry, CSG, polygon-clipping or triangulation library (e.g. three-bvh-csg, earcut, clipper, Three's ExtrudeGeometry or ShapeGeometry). All geometry is the author's own code. Three.js is used only to draw triangles, plus camera controls.
- Silent failure. If a junction is unsupported or a state is invalid, it is drawn as best it can be and visibly flagged, never silently wrong.
- A plain geometric mitre between different build-ups that lines up the wrong layers.

## 5. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Solve junctions in 2D plan, extrude each layer outline to a prism | Simple, testable maths. But "polygon + height" blocks later 3D work (eaves, sloped tops, tilted sections). | Rejected as stated |
| **A+** | **Solve junctions in 2D plan; store every layer as a true 3D convex solid that can be cut by any plane** | Junction logic stays in plan, where the decisions are. One robust plane-cut routine gives a tilted section plane now and roof or eaves trims later. Full 3D booleans can still be added later if a feature needs them. | **Chosen** |
| B | General 3D solid engine: boxes combined with home-made booleans | Most general, but robust booleans written from scratch are a project of their own, and they are exactly where holes and flicker appear during a drag. They also don't solve the real problem: something still has to decide the junction rules. | Rejected |
| C | Voxels or distance fields | No crisp cut faces or clean hatching. | Rejected |

The author asked for A+ after pushing back on A.

## 6. Design

### 6.1 Stack

- TypeScript (strict), Vite, Vitest.
- Three.js for rendering only, with OrbitControls for the camera.
- Plan editor on a plain 2D `<canvas>`.
- No UI framework: plain DOM for the toolbar and panels. (Builder may choose a tiny one if it clearly saves code; React is not needed.)
- State is saved to localStorage automatically. "Reset to sample house" restores the sample.

### 6.2 Units and coordinates

- Millimetres throughout. Plan is the XY plane; Z is up. (Map to Three's Y-up only at the render boundary.)
- Walls run from Z=0 to a single global wall height (default 2700 mm).
- Plan snaps to a 50 mm grid by default (toggleable).

### 6.3 Data model

```ts
type LayerFn =            // ordered exterior → interior
  | 'ext-finish'          // cladding, render, or partition lining on side A
  | 'ext-cavity'          // battens / ventilated cavity
  | 'weather'             // breather membrane
  | 'sheathing'           // OSB, woodfibre board
  | 'structure'           // studs + insulation (one solid per wall)
  | 'airtight'            // vapour control / airtight membrane
  | 'service'             // service void battens
  | 'int-finish';         // plasterboard

interface Layer { fn: LayerFn; thickness: number; material: MaterialId; name: string }

interface BuildUp {
  id: string; name: string;
  layers: Layer[];                       // exterior → interior, strictly increasing fn, at most one per fn
  reference: 'structure-outer' | 'structure-centre';  // which line sits on the wall's location line
}

interface Node { id: string; x: number; y: number }
interface Wall { id: string; a: NodeId; b: NodeId; buildUp: BuildUpId; flip: boolean }
// Exterior side is to the RIGHT of a→b when flip=false.
```

- Walls meet only at shared nodes. Dropping a wall endpoint onto another wall's span splits that wall at a new node. Dropping onto a node merges into it.
- A layer's offsets from the location line come from its build-up's layer thicknesses and `reference`. External build-ups use `structure-outer` (the outer face of the frame is the setting-out line, as is usual in timber frame). Partitions use `structure-centre`.
- **Exterior side consistency:** zone matching assumes both walls put the exterior on the same side at a junction.
  - When drawing, a new wall's `flip` is set to match the wall it continues from.
  - Partitions (symmetric build-ups: `structure-centre` reference, finishes the same both sides) are mirrored internally by the solver whenever that makes them agree with their neighbour, so the user never has to think about a partition's "side".
  - If two non-symmetric walls at a junction still disagree, the node is flagged ("exterior sides disagree, flip one") and both walls get perpendicular caps there. *(Builder's call, from review.)*
- **Function zones:** every build-up is treated as having all 8 zones in order. Zones a build-up doesn't have are zero-thick, placed at the boundary where they would sit. This makes the layers of any two build-ups match one-to-one and in order, which is how "matched by what they do" is implemented.

### 6.4 Build-up presets (made up but plausible)

1. **TF-140 larch:** larch cladding 20, battens/cavity 25, breather membrane 2*, OSB 9, studs + mineral wool 140, airtight membrane 2*, service void 25, plasterboard 12.5.
2. **TF-200 larch:** as 1 but structure 200.
3. **TF-140 render:** render 10, woodfibre board 60 (sheathing), studs + mineral wool 140, airtight 2*, service void 25, plasterboard 12.5. (No cavity and no breather membrane.)
4. **Partition 89:** plasterboard 12.5 (`ext-finish`), studs 89, plasterboard 12.5 (`int-finish`); `structure-centre`.

\*Membranes are modelled 2 mm thick so they are visible. That is a display compromise, noted in the code.

Materials: larch, render, battens, membrane-breather, osb, woodfibre, mineral-wool-stud, membrane-airtight, plasterboard. Each has a colour and a hatch pattern.

### 6.5 The junction solver (2D core)

Every wall is a straight strip. For each zone, the wall's band is the strip between its two zone-boundary lines (offset lines parallel to the location line). Every layer outline is the band intersected with half-planes. **So every layer outline is a convex polygon, possibly empty, and never inverted.** This is what makes vanishing short walls safe: when a short wall's two end cuts cross, the intersection is simply empty.

At each node the solver produces, for every incident wall and every zone, one **cut**: a half-plane that wall's zone band is clipped by at that end.

**Degree 1 (free end):** perpendicular cut through the node, across all zones.

**Degree 2:**
- *Near-straight*: every zone of both walls is cut by the same line through the node, along the angle bisector. Different build-ups that meet in a straight line therefore show a clean step. Thresholds:
  - **Identical build-ups:** within 1° of collinear. Above that, the corner mitre is safe because the mitre points all lie on the bisector.
  - **Different build-ups:** within 15° of collinear. A mitre between different offsets reaches about Δoffset / tan(angle) from the node (0.4 m at 10°, 3.4 m at 1°), which produces long slivers that can run past short neighbours. A visible change at the 15° threshold is accepted. *(Builder's call, from review.)*
  - When different build-ups meet near-straight and their airtight zones don't line up, the node gets an **informational flag**: "airtight layer steps here, not continuous". Showing this is part of the product's value. Invariant 4 does not apply to these joints.
- *Corner (any other angle, convex or reflex):* for each zone boundary `k`, let `P_k` = intersection of wall A's boundary-`k` line with wall B's boundary-`k` line. These shared points are what keep neighbouring zones and the two walls consistent. Each zone then uses one of two rules:
  - **Mitre (default for every zone except structure):** both walls' zone bands are cut by the line through `P_out` and `P_in` (the zone's two boundary points). The membrane meets the membrane, the cladding meets the cladding, and so on. If a zone is zero-thick in one wall, that layer tapers out at the corner.
  - **Butt (default for structure):** one wall is *primary* and runs through. The primary's zone band is cut by the secondary's boundary line of that zone that lies **farther** along the primary's direction **towards the node**. The secondary's band is cut by the primary's boundary line that lies **nearer** along the secondary's direction towards the node. "Towards the node" matters: using the wall's a→b direction instead is wrong for about half of all walls. The reviewer checked this rule at convex and reflex corners. The two pieces exactly fill the same corner region a mitre would, so the neighbouring zones (which use `P_out` and `P_in`) stay consistent.
  - Primary selection: per-node override if set, else the wall with the thicker structure, else the lower wall id (deterministic, so it doesn't swap during a drag). The UI lets the user click a corner to swap primary.
- Walls that fold back (directions within 1° of overlapping): invalid. Draw with perpendicular caps and flag the node.

**Degree 3 (T and Y):** one pair of walls is the **through pair**; the third wall is the **stem**. The through pair is chosen in this order:
1. **The envelope wins.** If exactly two of the walls are external (their build-up has a `weather` or `sheathing` zone), they are the through pair, joined by the degree-2 rule (an L-corner or straight joint), and the partition is the stem. Otherwise, in an L-shaped house where a partition continues one external wall's line from the re-entrant corner, collinearity alone would make the other external wall the stem and break the envelope's airtight corner.
2. Otherwise, the pair closest to collinear.
3. Ties within 0.5° are broken by the lowest sum of wall ids, so the choice is deterministic. A near-symmetric Y may visibly change at a threshold during a drag. That is accepted: invariant 7 is about the same plan giving the same output, not about smoothness across thresholds. *(Builder's call, from review.)*
- The through pair joins each other with the degree-2 rule (normally near-straight).
- The through pair is **not** interrupted by the stem. Their layers, including the airtight membrane, run through. This is the "which layer runs through" answer for T-junctions.
- Every zone of the stem is clipped by the through pair's outermost face on the stem's side. Each layer stays convex: if that face bends towards the stem (the stem sits in a reflex angle), the clip is the intersection of two half-planes, which is still convex. If it bends away, the stem's layer is split into convex pieces. The builder chooses how; the invariants in 6.8 must hold.

**Degree ≥ 4:** treat the most collinear pair as through and the rest as stems. Overlaps between stems are not solved; flag the node visibly.

**Vanishing walls and neighbour re-joining.** An empty piece on the short wall isn't enough on its own. The two neighbours are still cut only at their own nodes, so they overshoot into each other: at a 45° bay, a front wall shorter than about 150 mm lets the side walls' service layers overlap by about 625 mm², and two primary structure butts on either side of a short wall overlap below about 200 mm. Rule *(builder's call, from review)*:
- After computing pieces, for each zone, any wall whose piece in that zone is empty, or whose neighbours' pieces in that zone overlap each other across it, is **collapsed for that zone**. Its two neighbours are joined directly in that zone with the degree-2 rule, as if the short wall weren't there for that zone. This repeats along a chain until stable, at most N passes (N = chain length).
- If both neighbours of a short wall would be structure-primary, the collapse makes them meet each other directly, so they can't both run across.
- A wall whose nodes are closer than 1 mm (for example mid-drag) is treated as fully collapsed. Its direction is undefined and is never used.
- Anything still overlapping after the passes is flagged (see invariant 2).
- Consequence: a node's cuts can depend on walls two or more hops away. See 6.9 for the dirty set.

**Mid-span crossings and near-parallel overlaps** (two walls crossing without a shared node, or a wall dragged so close to a parallel wall that their layers overlap): detected by a global overlap check (bounding-box pass, then convex–convex intersection) and flagged. Not solved.

**Flags** are shown as red markers on the plan and listed in a small status area. They never block editing.

### 6.6 3D solids

- `ConvexSolid`: a closed convex polyhedron stored as vertices plus faces (each face a convex polygon with an outward plane). Built from a layer's convex outline and its Z range as a prism, but after that it is treated as a general polyhedron.
- One core operation: `clipByPlane(solid, plane) → { kept: ConvexSolid | null, cap: ConvexPolygon3D | null }`. Each face is clipped against the plane (Sutherland–Hodgman), and the cap is built from the intersection points, ordered by angle around their centroid within the plane. Convexity makes this robust and simple.
- A layer may be split into several convex solids (6.5, Y-junctions), so a layer has `ConvexSolid[]`.
- Triangulation is a fan per convex face (own code).

### 6.7 Rendering

- One Three.js `Mesh` per layer of each wall, with `BufferGeometry` updated in place on rebuild. Meshes are never recreated during a drag. A vanished layer has its mesh hidden, not disposed. This is the main defence against flicker.
- Material colour per material (MeshStandardMaterial or similar).
- **Section:** when on, every solid is clipped by the section plane using our own `clipByPlane`. Three's built-in clipping planes are not used, because caps need real geometry. The kept part is drawn normally and the cap is drawn with a hatch material.
- **Hatching:** a small ShaderMaterial draws the pattern in the plane's own 2D coordinates, so hatching stays continuous across neighbouring solids of the same material. Patterns: insulation zig-zag, timber/battens diagonal, OSB/woodfibre cross-hatch, plasterboard dots, render stipple, cladding diagonal at a different angle, membranes solid dark. The exact look is the builder's call.
- **Section UI:** on/off, offset (mm), azimuth (°), tilt (° from vertical; 90 = horizontal plan cut). Presets: "vertical through selected wall" and "plan cut at 1200 mm". The plane is shown faintly in 3D and as a line in plan when vertical.
- **Peel:** two sliders, exterior peel and interior peel. Each hides layers by zone order from that side. Hiding is just mesh visibility.
- **Explode:** a slider. Each layer is offset by `explode × zoneIndexFromStructure × wallExteriorNormal` (structure stays put, outer layers move out, inner layers move in). Applied as a mesh transform, without rebuilding geometry.
- Layer legend with per-material visibility toggles.

### 6.8 Validity invariants (the tests encode these)

Over any plan the editor can produce:

1. Every layer outline is convex with positive area, or empty. Never self-intersecting or inverted.
2. **No overlaps, or a flag:** any two layer outlines (same wall or different walls) overlap by ≤ ε area. *Or* the overlap is in a case this MVP doesn't solve (degree ≥ 4, fold-back, mid-span crossing, near-parallel walls, unresolved collapse), **and** a flag covering it is raised. An unflagged overlap is always a bug. On the sample house and in the scenario tests (other than the deliberately unsupported cases), no flags may be raised.
3. **No gaps at corners:** at an L-corner, the union of both walls' pieces for each zone equals the corner region a pure zone-mitre would give (same total area within ε, and invariant 2 holds).
4. **Membrane continuity:** at an L-corner (any degree-2 or through-pair joint solved as a corner, not near-straight), the airtight-zone pieces of the two walls share an edge, including between different build-ups. Near-straight joints between build-ups whose airtight zones don't line up are excluded and must carry the "airtight layer steps" flag instead (6.5). This is the business reason for matching by function, and the test must fail if matching falls back to plain geometric mitring.
5. Partition at a T: no stem layer enters the through wall's layers (follows from 2, stated explicitly).
6. Vanishing: shortening a bay wall continuously to zero never produces invalid geometry. Its layers drop out one by one, and its neighbours stay valid.
7. Determinism: the same plan always gives identical output, and primary selection doesn't flip during a small drag.

Tests (Vitest):
- Unit tests for 2D primitives (line intersection, half-plane clip, convex area, convex–convex intersection area) and for `clipByPlane` (cube cut at an angle: kept volume and cap area match analytic values).
- Scenario tests for each junction type, including different build-ups at a corner (TF-140 larch meeting TF-140 render, and TF-140 meeting TF-200), convex and reflex corners, 45° and 135° corners, a straight joint between different build-ups, a T with a partition, a Y, and the bay shrinking to zero.
- A fuzz test: random small node moves on the sample house for N iterations, checking invariants 1, 2 and 7 every time (and 3 and 4 at every L-corner), **and that the incremental rebuild equals a full rebuild**.
- Scenario tests also cover: a flipped wall at a corner (flagged, no unflagged overlap), partitions drawn in opposite directions (mirrored, no flag), an L-house re-entrant corner with a partition continuing one external wall (external walls stay the through pair), and a straight TF-140/TF-200 joint (the "airtight steps" flag is raised).

### 6.9 Incremental rebuild

- Moving node `n` changes the directions of the walls incident to `n`, which changes the junctions at their far nodes too. Collapse (6.5) can also reach further along degree-2 chains. So:
  - **dirty nodes** = `n`, plus its neighbours, plus any node reachable from those along a chain of walls collapsed in the previous or the current solve;
  - **dirty walls** = walls incident to any dirty node, plus their immediate neighbours, which may need to re-join across a collapse.
  
  The fuzz test checks the incremental result is identical to a full rebuild after every move. That is the real guarantee that the dirty set is big enough.
- Recompute cuts only at dirty nodes. Recompute outlines and solids only for dirty walls, reading cached cuts at clean nodes.
- Dragging a whole wall moves its two nodes: take the union of both dirty sets.
- Topology edits (add, delete, split, merge, build-up change, flip) may do a full rebuild. The sample house is small enough that a full rebuild is fast, but drag must use the incremental path.
- Order of work per pointer move: update model → solve dirty → update geometry in place → render on the next animation frame. Only the latest pointer position per frame is processed.
- Target: 60 fps drag on the sample house (~25 walls × ~8 layers) on a laptop.

### 6.10 Plan editor

- Tools: **Select** (click a wall or node; drag a node; drag a wall body to translate it) and **Draw** (click-click chains walls; Esc ends). Delete key removes the selected wall, and orphan nodes are removed.
- Snapping: grid, existing nodes (merge), wall spans (split), and 15° angle steps while drawing.
- Selected-wall panel: build-up dropdown, flip-exterior button, length readout.
- Clicking an L-corner node gives a "swap which wall runs through" action.
- The plan draws each layer outline filled by material colour, from the same 2D solver output as the 3D, so plan and 3D always agree.
- Pan/zoom with wheel and middle-drag.

### 6.11 Screen layout

```
┌──────────────────────────── toolbar ─────────────────────────────┐
│ [Select][Draw]  Grid ☑  | Peel ext ▭  Peel int ▭  Explode ▭  │
│ Section ☐ offset ▭ azimuth ▭ tilt ▭   [Reset sample]            │
├──────────────────────────────┬───────────────────────────────────┤
│                              │                                   │
│   Plan (2D canvas)           │   3D view (Three.js)              │
│   layer footprints, flags    │   layer solids, section caps      │
│                              │                                   │
├──────────────────────────────┴───────────────────────────────────┤
│ Selected wall: [TF-140 larch ▾] [Flip]  4.20 m │ Legend │ Flags  │
└──────────────────────────────────────────────────────────────────┘
```

## 7. Built so it can be extended (not built now)

- **Openings:** a wall's zone band is split along its length into convex segments around an opening. Reveal rules become more cut rules. Nothing in the solver assumes one solid per layer.
- **Eaves and sloped tops:** `clipByPlane` trims wall solids under a roof plane.
- **Floors:** horizontal layered slabs as convex solids, with junction rules between wall zones and floor zones.
- **Build-up editor:** the data model already allows arbitrary presets. The editor is only UI plus validation (strictly increasing `fn`).
- If a later feature truly needs non-convex booleans, they can be added beside `ConvexSolid` without changing the solver.

## 8. Suggested code layout (builder may adjust)

```
src/
  geom2d/      vec, line, halfplane, convex polygon ops
  geom3d/      ConvexSolid, plane, clipByPlane, triangulate
  model/       types, build-up presets, sample house, store + persistence, dirty tracking
  solver/      zones/offsets, junction classification, cut rules, outlines, flags
  render3d/    scene, layer meshes, hatch shader, section, peel, explode
  plan/        canvas renderer, tools, snapping, hit-testing
  ui/          toolbar, panels, legend, flags
  main.ts
tests/         mirrors src/, plus scenarios/ and fuzz/
```

Rough budget: geom ~1.2k, solver ~1.5k, render3d ~1.2k, plan ~1.5k, model + ui ~1.2k, tests ~1.5–2k lines, for a total of ~8–9k.

## 9. Left to the builder

- Colours, hatch styling and general visual design.
- Whether section controls are sliders or an in-scene gizmo.
- How a stem on the convex side of a bent through pair is split into convex pieces (invariants must hold).
- Epsilon values, the exact fuzz-test parameters, and the file layout within the folders above.
- The sample house's exact dimensions, provided it meets goal 9.
