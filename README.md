# Build-up

Build-up turns a house plan into a 3D model in which every layer of every wall is its own solid: cladding, battens, breather membrane, sheathing, studs and insulation, airtight membrane, service void and plasterboard. The solver decides, junction by junction, which layer runs through and how each one is cut, so the layers meet without gaps or overlaps.

It is written in TypeScript with no geometry, CSG or triangulation library. three.js is used only to draw triangles and for orbit controls.

## Current state

`npm run dev` opens the app. The plan is on the left and the 3D model on the right; every edit in the plan rebuilds the model as you make it. It opens the plan saved in the browser, or the built-in sample house if none is saved.

- **Toolbar:** split so each half sits over the view it controls.
  - Over the plan: Select and Draw, Undo and Redo, the build-up for new walls, snap to grid, and "Load sample house".
  - Over the model: peel outside, peel inside and explode, each showing its value.
- **Section card** (over the 3D view): turns the section cut on and sets its position, rotation and tilt. Two presets: a cut square across the selected wall, turned so its cut face looks at the camera, and a plan cut at 1.2 m.
- **Panel:**
  - **Selection:** a wall's length, build-up, "Flip inside and outside", "Show in 3D", which frames it in the 3D view, and "Delete wall". Each end says which wall runs through, as a pair of buttons; pressing the other one swaps it. Where nothing can run through, it says why. Beside it, the wall's build-up is drawn as a construction detail: its layers from outside to inside, in proportion, each named with its thickness. With no wall selected, the detail shows the build-up new walls get.
  - **Materials:** a key from exterior to interior, each with a swatch of its section hatch and a checkbox that hides it in 3D.
  - **Warnings:** each flag with a title and what to do about it. Hovering a warning, or a wall named in the panel, highlights it in the plan. Clicking a warning selects its wall and zooms the plan to it.
- **Plan view:** draws the snap grid when snapping is on, a scale bar, a section mark with arrows pointing into the half that is kept, and "start" and "end" at the selected wall's ends. The wheel zooms; the middle button, or Space with the left button, pans. Keys: V selects, D draws, F fits the plan, Escape ends a chain, Delete or Backspace removes the selected wall, ⌘Z or Ctrl+Z undoes, and ⇧⌘Z or Ctrl+Y redoes.
- **3D view:** drag to orbit, scroll to zoom; "Reset view" frames the whole house again.
- **Undo:** every finished edit is one step: a drag, a wall drawn (with the click that started it), a delete, a panel change, or loading the sample. The last 100 are kept.
- **Autosave:** the plan is saved to the browser after every finished edit: a drag is saved when it ends, and a run being drawn once it has its first wall.
- **Fonts:** Barlow and Barlow Condensed, loaded from Google Fonts; without them the page falls back to the system font.

## Commands

```sh
npm install
npm run dev        # the app on http://localhost:5173
npm test           # Vitest, all tests
npm run lint       # Biome: Google TypeScript style, formatting and lint rules
npm run lint:fix   # apply safe fixes
npm run format     # format only
npm run build      # type-check, then production build into dist/
```

## Conventions

- Units are millimetres. The plan is the XY plane with Z up. Conversion to three.js (metres, Y up) happens only in `src/render3d`.
- A wall runs from node `a` to node `b`. Its exterior is on the right of a→b unless the wall is flipped.
- Every build-up is described by 8 function zones, exterior to interior: `ext-finish`, `ext-cavity`, `weather`, `sheathing`, `structure`, `airtight`, `service`, `int-finish`. A build-up that lacks a zone has it at zero thickness. That is how layers of two different build-ups are matched by what they do.
- Membranes are modelled 2 mm thick so they are visible; real membranes are much thinner.

## What the code does

### `src/geom2d`, `src/geom3d`: geometry from scratch

- 2D vectors, lines, half-planes and convex polygon clipping.
- 3D convex solids: prisms from polygons, cutting a solid by any plane with the cut face returned as a filled cap, volume, and triangulation for drawing.

### `src/model`: the plan and the build-ups

- **Plan:** nodes and walls with numeric ids, wall height, and optional overrides of which wall runs through at a junction.
- **Build-up presets:** TF-140 larch, TF-200 larch, TF-140 render and an 89 mm partition. Each comes with zone thicknesses and offsets.
- **Edit operations:** add, move, translate, delete, split and merge, plus changing a wall's build-up, flipping it, and swapping which wall runs through. Deleting a wall that joined another mid-span merges the two halves it leaves back into one wall, when they run straight on with the same build-up and exterior side.
- **Saving:** `localStorage` under `build-up:plan:v1`, with strict checks on load. A plan that fails to load is replaced by the sample house.
- **Sample house:** a rectangle with a splayed bay on one side and three partitions.

### `src/solver`: junctions

For every node, the solver works out how each zone of each wall is cut there. Each zone's outline is a band along the wall, clipped by those cuts, so every layer piece is convex.

- **Free end:** a square cut.
- **Fold-back** (walls doubling back under 1°): flagged.
- **Near-straight joint:** cut on the bisector.
- **Corner:** each zone is mitred between the points where the two walls' matching zone boundaries meet. Layers of different build-ups therefore join by function, and the membranes stay continuous.
  - Between 30° and 150°, the structure zone butts instead. The thicker structure runs through; on a tie, the lower wall id does. An override can choose.
- **Partition meeting an external wall the wrong way round:** a symmetric build-up is mirrored to match. Otherwise both walls get free ends and an error flag.
- **T, Y and higher junctions:** two walls run through, and the others stop against them.
  - At a three-way junction with exactly two external walls, those two run through. Otherwise, the pair closest to straight runs through.
- **Short walls in a chain** (walls meeting two at a time) give up overlapping zones to their neighbours, so they vanish without overlaps.
- **Global checks:** walls that cross without a shared node, and any remaining overlaps, are flagged.

Flags have a severity of `error` or `info`. The kinds are `sides-disagree`, `fold-back`, `degree-4`, `crossing`, `overlap` and `airtight-step`. A seventh, `collapse-unresolved`, only appears if the solver itself has a bug: it stops the short-wall collapse from looping forever.

**Incremental rebuild** (`solveIncremental`) re-solves only the walls at the nodes that moved, their neighbours, and any whole chain they touch. It returns the set of walls that changed.

### `src/render3d`: drawing

- One mesh per wall per zone, made at a full rebuild even for a layer that is empty then, and hidden rather than destroyed when a layer vanishes. A drag therefore creates and removes no meshes and doesn't flicker. A mesh's buffer is reused too, and only replaced, with headroom, when the layer's geometry outgrows it.
- Peel from either side, explode, and hiding layers by material are view settings that don't rebuild geometry.
- **Section plane:** every layer piece is cut by the plane as a solid, and each cut face is filled by its own cap mesh. Nothing is hidden with three.js clipping planes.
  - Caps are hatched by material in a shader. The pattern depends only on position along the plane, so it runs on unbroken across walls of the same material.
  - The plane stays where it was set during a drag; only the walls the drag changes are recut.
  - With explode on, each layer is cut before it moves, so its cap travels with it.

### `src/plan`: the plan view and editing

- **`PlanView`:** zoom and pan, and conversion between screen pixels (Y down) and plan millimetres (Y up).
- **Hit-testing:** finds the node or wall under a point. Nodes win, then a wall's location line, then, given the solution, the wall whose layer pieces contain the point, so a click anywhere on a wall's thickness selects it.
- **Snapping:** tries, in order, an existing node, a point along a wall, a 15° angle from the previous point of the chain (with the length rounded to the grid), the grid, then nothing.
- **`History`:** undo and redo over serialized snapshots of the plan, one per finished edit.
- **`drawPlan`:** draws the plan on a canvas: the snap grid, layer pieces in their material colours, centre lines, nodes, the selection and highlighted walls, flag markers, the drawing preview and the section mark.
- **`PlanController`:** turns pointer and key input, in plan millimetres, into edit operations. It has no DOM code.
  - Select: drag a node or a wall. Dropping a node on another node merges them; dropping it on a wall splits the wall and joins it.
  - Draw: each click adds a wall from the previous point, with its exterior side matched to the wall before. Escape ends the chain.
  - Delete or Backspace removes the selected wall.
  - Every drag reports the nodes it moved, so the incremental rebuild can run; changes to the plan's structure are reported separately.

### `src/ui`: the page

`App` lays out the page, owns the plan and its solution, and wires the toolbar, panel, plan view and 3D view together. Input events only mark what changed; once per animation frame it solves at most once: an incremental rebuild for moved nodes, a full solve for anything else. Undo, redo and loading the sample swap in a whole plan and solve it straight away. It then updates the meshes, saves, and redraws. The panel only rebuilds a section when its content changes, so a drag doesn't close an open dropdown. The UI decides nothing about geometry or junctions: the section presets and the section mark come from `src/render3d/convert`, and the panel's reasons come from the solver's flags.

## Known limitations

- Four or more walls meeting at one point, walls crossing mid-span, and a step in the airtight layer where two build-ups meet in a straight line are flagged, not solved.
- A short wall at the end of a chain beside a T-junction is not collapsed. It overlaps its neighbours and is flagged.
- As a short wall shrinks, its layers vanish in groups (on the sample bay, the outer five at about 197 mm), not one at a time.
- Two nearly parallel wall pieces that don't touch can, rarely, be flagged as `crossing`: the segment intersection test is dominated by rounding when the segments are almost collinear.

## Tests

Tests live in `tests/`, mirroring `src/`. Besides unit tests, they include:

- analytic area checks on rectangles;
- membrane continuity at corners;
- sweeps that shrink walls to nothing;
- a random-drag test on the sample house that checks every piece is convex and every overlap is flagged;
- checks that the incremental rebuild matches a full solve, including for drags fed through the plan controller;
- section caps checked against exact areas, and random section planes through the sample house that check every cut piece is closed and no volume is lost.

## Licence

MIT. See `LICENSE`.
