# Build-up: working conventions

Read `README.md` first for what the code does. This file is how to work on it.

## Commands

```sh
npm install
npm run dev          # http://localhost:5173 (pass -- --port N --strictPort to use another port)
npm test             # Vitest
npm run lint         # Biome: Google TypeScript style
npm run lint:fix     # safe fixes only
npx tsc --noEmit     # types
npm run build        # types + production build
```

## Before every commit

`npm run lint`, `npx tsc --noEmit` and `npm test` must all pass. If any check is skipped or fails, say so in your report.

## Units and axes

- Millimetres everywhere in the model and solver.
- The plan is the XY plane with Z up. Only `src/render3d` converts to three.js coordinates (metres, Y up).
- A wall runs from node `a` to node `b`. Its exterior is on the right of a→b unless `flip` is set.
- Each build-up maps onto 8 function zones, exterior to interior: `ext-finish, ext-cavity, weather, sheathing, structure, airtight, service, int-finish`.
  - A zone the build-up lacks has zero thickness. That is how layers of different build-ups are matched by function.
- Zone boundary offsets are measured from the wall's location line and are positive towards the exterior (`zoneOffsets`).
- Membranes are 2 mm for visibility only.

## Geometry

- No geometry, CSG, polygon-clipping or triangulation libraries; we write our own. three.js is used only to draw triangles and for `OrbitControls`. `three` is the only runtime dependency.
- Every layer piece is a convex polygon (2D) or a convex solid (3D). Keep it that way: cut with half-planes or planes, and split rather than make a piece concave.
- Tolerances are named constants (`AREA_EPS`, `LEN_EPS`, `MIN_WALL_LEN` and others). Use them instead of new magic numbers.
- The incremental rebuild must give the same result as a full solve.
- The 3D view reuses meshes and buffers. Never create or destroy GPU objects during a drag.

## Module boundaries

Imports only point down this list:
1. `src/geom2d`
2. `src/geom3d` (imports geom2d)
3. `src/model` (imports geom2d)
4. `src/solver` (imports geom2d and model)
5. `src/render3d` (imports all of the above; the only module that imports three.js) and `src/plan` (imports geom2d, model and solver; no three.js, and the controller has no DOM code)
6. `src/ui` (the DOM page; imports all of the above). Wiring only: no geometry, junction or solver logic.

Tests live in `tests/`, mirroring `src/`. Shared helpers are in `tests/helpers` (plans, invariants, a seeded RNG).

## Tests

- Write the test first and watch it fail for the right reason. Then write the code.
- Every test says why the behaviour matters, in its name or in a one-line comment above it. A test that would still pass if the rule it guards changed is not a test.
- Prefer real geometry and analytic checks, such as areas, convexity and overlap, to mocks.
- Random tests use `mulberry32` with a fixed seed, so a failure can be replayed.
- Never edit an assertion just to make it pass. If you think an expected value is wrong, say why.

## Style

- Google TypeScript style, enforced by Biome. Consequences:
  - module-level named functions are `function` declarations, not `const` arrows;
  - exports declare their types;
  - object shapes are `interface`s;
  - no default exports.
- Comments explain *why*, and only where the code doesn't make it obvious. No comments restating the code.
- `README.md` describes only what the code does now. Don't write plans or future work into the repo.

## Git and parallel sessions

- `main` is the only long-lived branch. Work on your own branch off `main`.
- Commit only to your own branch. Never merge, rebase or push unless you're asked to.
- When several sessions work at once, each one owns a set of files, named in its task.
  - Edit only the files you own. You may read anything.
  - If you find a bug or need a change outside your files, don't patch it. Report it in your hand-back with the file, what's wrong and what you needed.
- If a change would alter how layers join, which layer runs through, or any solver threshold, stop and ask before making it.
- End your work with a hand-back:
  - your branch and commits;
  - what you built;
  - test counts before and after;
  - what you couldn't do and why;
  - anything you found outside your files;
  - the exact commands to check it.
