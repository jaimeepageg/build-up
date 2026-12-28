import {type Vec2, dist, v} from '../geom2d/vec';
import {setBuildUp, swapPrimary, toggleFlip} from '../model/edit';
import {deserializePlan, loadPlan, nodePos, savePlan, serializePlan} from '../model/plan';
import {sampleHouse} from '../model/sample';
import type {NodeId, Plan} from '../model/types';
import {type ChangeEvent, PlanController, type SelectionRef} from '../plan/controller';
import {drawPlan, drawScaleBar} from '../plan/draw';
import {History} from '../plan/history';
import {PlanView} from '../plan/view';
import {
  type SectionParams,
  type ViewState,
  planCentre,
  traceOver,
  sectionAcross,
  sectionKeptSide,
} from '../render3d/convert';
import {LayerMeshes} from '../render3d/layers';
import {FOCUS_FROM, type SceneCtx, createScene} from '../render3d/scene';
import {solveIncremental} from '../solver/incremental';
import {solveAll} from '../solver/solve';
import type {Flag, Solution} from '../solver/types';
import {Panel} from './panel';
import {Toolbar} from './toolbar';

/** How close, in screen pixels, a click must be to a node or wall line to pick it. */
const PICK_PX = 8;
/** Zoom factor per unit of wheel delta. */
const WHEEL_ZOOM = 1.0015;
/** Smallest extent, in mm, framed when zooming to a warning or a selection. */
const MIN_FRAME_MM = 3000;
/** The 3D camera's distance from the plan centre, as a multiple of the plan's radius. */
const FRAME_PLAN = 2.2;
/** The 3D camera's distance from a selected wall, as a multiple of its length. */
const FRAME_WALL = 1.8;
/** How far the plan's section mark runs past the outermost node, so its arrows sit beside it. */
const SECTION_MARK_MARGIN_MM = 600;

const LAYOUT = `
<header class="toolbar"></header>
<main class="views">
  <div class="plan">
    <canvas aria-label="Plan"></canvas>
    <span class="view-label">Plan</span>
    <button class="view-btn" data-view="fit" title="Fit the whole plan in view (F)">Fit plan</button>
    <p class="status"></p>
  </div>
  <div class="model">
    <span class="view-label">Model</span>
    <button class="view-btn" data-view="reset" title="Back to the starting view of the whole house">Reset view</button>
    <div class="section-card"></div>
  </div>
</main>
<footer class="panel"></footer>
`;

/**
 * The page: plan on the left, 3D on the right, toolbar above, panel below. It owns the plan and the
 * solution and runs at most one solve per frame; everything it decides is wiring.
 */
export class App {
  private plan: Plan;
  private sol: Solution;
  private readonly view: ViewState = {
    extPeel: 0,
    intPeel: 0,
    explode: 0,
    hiddenMaterials: new Set(),
    section: null,
  };
  private readonly planView = new PlanView();
  private readonly controller: PlanController;
  private readonly scene: SceneCtx;
  private readonly layers: LayerMeshes;
  private readonly canvas: HTMLCanvasElement;
  private readonly toolbar: Toolbar;
  private readonly panel: Panel;
  /** Where the section plane is placed from; kept while editing so the plane doesn't jump. */
  private sectionAnchor: Vec2;
  /** Nodes moved since the last frame; dragging solves once per frame, not once per event. */
  private readonly pendingMoved = new Set<NodeId>();
  private pendingTopology = false;
  private needsSave = false;
  private needsDraw = true;
  private needsFit = true;
  /** Refit the plan when the canvas resizes, until the user zooms or pans it themselves. */
  private autoFit = true;
  private cursor: Vec2 | null = null;
  private panFrom: Vec2 | null = null;
  private spaceDown = false;
  /** What a hovered panel row names, lit up in the plan. */
  private highlight: SelectionRef[] = [];
  private readonly status: HTMLElement;
  /** Each finished edit, so it can be undone; the drag in progress is committed when it ends. */
  private history: History;

  constructor(root: HTMLElement) {
    root.innerHTML = LAYOUT;
    // The elements come from LAYOUT just above.
    this.canvas = root.querySelector('canvas')!;
    this.status = root.querySelector<HTMLElement>('.status')!;
    this.plan = loadPlan();
    this.history = new History(serializePlan(this.plan));
    this.sol = solveAll(this.plan);
    this.controller = new PlanController(this.plan, e => this.onChange(e));
    this.controller.solution = this.sol;
    this.scene = createScene(root.querySelector<HTMLElement>('.model')!);
    this.layers = new LayerMeshes(this.scene.root);
    this.sectionAnchor = planCentre(this.plan);
    this.layers.setSection(this.plan, this.sol, this.view, this.sectionAnchor);
    this.toolbar = new Toolbar(
      root.querySelector<HTMLElement>('.toolbar')!,
      root.querySelector<HTMLElement>('.section-card')!,
      {
        tool: t => this.setTool(t),
        grid: on => {
          this.controller.gridOn = on;
          this.needsDraw = true;
        },
        drawBuildUp: id => {
          this.controller.currentBuildUp = id;
          this.refreshPanel();
        },
        undo: () => this.undo(),
        redo: () => this.redo(),
        peel: (ext, int) => {
          this.view.extPeel = ext;
          this.view.intPeel = int;
          this.layers.applyView(this.plan, this.view);
        },
        explode: mm => {
          this.view.explode = mm;
          this.layers.applyView(this.plan, this.view);
        },
        section: p => this.setSection(p),
        sectionThroughWall: () => this.sectionThroughWall(),
        planCut: () => this.presetSection({offset: 1200, azimuthDeg: 0, tiltDeg: 90}),
        resetSample: () => this.resetSample(),
      },
    );
    this.panel = new Panel(root.querySelector<HTMLElement>('.panel')!, {
      setBuildUp: (id, buildUp) => this.edit(() => setBuildUp(this.plan, id, buildUp)),
      flip: id => this.edit(() => toggleFlip(this.plan, id)),
      swap: node => {
        const primary = this.sol.junctions.get(node)?.primary;
        if (primary !== undefined) {
          this.edit(() => swapPrimary(this.plan, node, primary));
        }
      },
      showMaterial: (id, visible) => {
        if (visible) {
          this.view.hiddenMaterials.delete(id);
        } else {
          this.view.hiddenMaterials.add(id);
        }
        this.layers.applyView(this.plan, this.view);
      },
      selectFlag: f => this.selectFlag(f),
      showIn3d: () => this.showIn3d(),
      deleteWall: () => this.controller.deleteSelected(),
      highlight: refs => {
        this.highlight = refs;
        this.needsDraw = true;
      },
    });
    root.querySelector('[data-view="fit"]')!.addEventListener('click', () => this.fitPlan());
    root.querySelector('[data-view="reset"]')!.addEventListener('click', () => this.focus3d());
    this.refreshPanel();
    this.listen();
    new ResizeObserver(() => this.resizeCanvas()).observe(this.canvas.parentElement!);
    this.resizeCanvas();
    this.focus3d();
    // Canvas text is drawn once; redraw when the web font arrives so labels use it too.
    document.fonts.ready.then(() => {
      this.needsDraw = true;
    });
    requestAnimationFrame(() => this.frame());
  }

  private onChange(e: ChangeEvent): void {
    if (e.kind === 'drag') {
      for (const id of e.movedNodes) {
        this.pendingMoved.add(id);
      }
    } else if (e.kind === 'topology') {
      this.pendingTopology = true;
    } else {
      this.refreshPanel();
    }
    this.needsDraw = true;
  }

  /** An edit from the panel: apply it, then re-solve everything on the next frame. */
  private edit(change: () => void): void {
    change();
    this.pendingTopology = true;
  }

  private frame(): void {
    if (this.pendingTopology) {
      this.pendingTopology = false;
      this.pendingMoved.clear();
      this.setSolution(solveAll(this.plan), 'all');
      this.needsSave = true;
    } else if (this.pendingMoved.size) {
      const r = solveIncremental(this.plan, this.sol, [...this.pendingMoved]);
      this.pendingMoved.clear();
      this.setSolution(r.solution, r.changed);
    }
    // Mid-drag, or after only the start of a run, the plan is part-way through one edit; it is
    // saved and recorded once that edit is finished.
    if (this.needsSave && !this.controller.dragging && !this.controller.startingChain) {
      this.needsSave = false;
      savePlan(this.plan);
      if (this.history.commit(serializePlan(this.plan))) {
        this.showHistory();
      }
    }
    if (this.needsDraw) {
      this.needsDraw = false;
      this.draw();
    }
    this.scene.render();
    requestAnimationFrame(() => this.frame());
  }

  private setSolution(sol: Solution, changed: Parameters<LayerMeshes['update']>[2]): void {
    this.sol = sol;
    this.controller.solution = sol;
    this.layers.update(this.plan, sol, changed, this.view);
    this.refreshPanel();
    this.needsDraw = true;
  }

  private refreshPanel(): void {
    this.panel.render({
      plan: this.plan,
      sol: this.sol,
      selection: this.controller.selection,
      hiddenMaterials: this.view.hiddenMaterials,
      tool: this.controller.tool,
      newWallBuildUp: this.controller.currentBuildUp,
    });
    const sel = this.controller.selection;
    this.toolbar.setWallSelected(sel?.kind === 'wall' && this.plan.walls.has(sel.id));
  }

  private setTool(t: 'select' | 'draw'): void {
    this.controller.tool = t;
    this.toolbar.setTool(t);
    this.refreshPanel();
    this.needsDraw = true;
  }

  private draw(): void {
    const ctx = this.canvas.getContext('2d')!;
    const plane = this.layers.plane;
    const drawing = this.controller.tool === 'draw';
    drawPlan(ctx, this.plan, this.sol, this.planView, {
      selection: this.controller.selection,
      hover: this.controller.hover,
      drawFrom:
        this.controller.drawFrom === null ? null : nodePos(this.plan, this.controller.drawFrom),
      cursor: drawing ? (this.controller.hover?.p ?? this.cursor) : null,
      sectionLine: plane
        ? traceOver(
            plane,
            this.plan.wallHeight / 2,
            [...this.plan.nodes.values()],
            SECTION_MARK_MARGIN_MM,
          )
        : null,
      sectionLook: plane ? sectionKeptSide(plane) : null,
      highlight: this.highlight,
      grid: this.controller.snapGrid,
    });
    const box = this.canvas.getBoundingClientRect();
    drawScaleBar(ctx, this.planView, box.width, box.height);
    this.canvas.style.cursor = this.panFrom
      ? 'grabbing'
      : this.spaceDown
        ? 'grab'
        : drawing
          ? 'crosshair'
          : this.controller.hover && this.controller.hover.kind !== 'none'
            ? 'move'
            : 'default';
    this.status.textContent = drawing
      ? 'Click to place corners. Esc finishes the run.'
      : 'Drag corners or walls to reshape. Wheel zooms, Space and drag pans, F fits the plan.';
  }

  private listen(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
        this.panFrom = this.screen(e);
      } else if (e.button === 0) {
        this.controller.pointerDown(this.world(e), this.tolMm());
      }
      this.needsDraw = true;
    });
    c.addEventListener('pointermove', e => {
      if (this.panFrom) {
        const s = this.screen(e);
        this.autoFit = false;
        this.planView.panX += s.x - this.panFrom.x;
        this.planView.panY += s.y - this.panFrom.y;
        this.panFrom = s;
      } else {
        this.cursor = this.world(e);
        this.controller.pointerMove(this.cursor, this.tolMm());
      }
      this.needsDraw = true;
    });
    c.addEventListener('pointerup', e => {
      if (this.panFrom) {
        this.panFrom = null;
      } else if (e.button === 0 || this.controller.dragging) {
        // A drag's release can come on another button if a second one was pressed meanwhile.
        this.controller.pointerUp(this.world(e), this.tolMm());
        this.needsSave = true;
      }
      this.needsDraw = true;
    });
    // The browser can take the pointer away mid-drag; end the drag where it is and record it.
    const lost = () => {
      this.panFrom = null;
      if (this.controller.dragging) {
        this.controller.cancelDrag();
        this.needsSave = true;
      }
      this.needsDraw = true;
    };
    c.addEventListener('pointercancel', lost);
    c.addEventListener('lostpointercapture', lost);
    c.addEventListener('pointerleave', e => {
      this.cursor = null;
      // Keep the hover of a drag in progress; otherwise its ring would stay where the pointer left.
      if (!e.buttons) {
        this.controller.hover = null;
      }
      this.needsDraw = true;
    });
    c.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        this.autoFit = false;
        this.planView.zoomAt(this.screen(e), WHEEL_ZOOM ** -e.deltaY);
        this.needsDraw = true;
      },
      {passive: false},
    );
    window.addEventListener('keydown', e => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) {
        return;
      }
      if (e.key === ' ') {
        this.spaceDown = true;
      } else if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'z' || e.key === 'y')) {
        e.preventDefault();
        if (e.key === 'y' || e.shiftKey) {
          this.redo();
        } else {
          this.undo();
        }
      } else if (e.metaKey || e.ctrlKey) {
        return;
      } else if (e.key === 'v' || e.key === 'd') {
        this.setTool(e.key === 'v' ? 'select' : 'draw');
      } else if (e.key === 'f') {
        this.fitPlan();
      } else {
        this.controller.keyDown(e.key);
      }
      this.needsDraw = true;
    });
    window.addEventListener('keyup', e => {
      if (e.key === ' ') {
        this.spaceDown = false;
        this.needsDraw = true;
      }
    });
  }

  private world(e: PointerEvent): Vec2 {
    return this.planView.toWorld(this.screen(e));
  }

  /** The event's position in the canvas, in CSS pixels. */
  private screen(e: MouseEvent): Vec2 {
    const box = this.canvas.getBoundingClientRect();
    return v(e.clientX - box.left, e.clientY - box.top);
  }

  private tolMm(): number {
    return PICK_PX / this.planView.scale;
  }

  /** Backing store at device resolution; drawing stays in CSS pixels. */
  private resizeCanvas(): void {
    const box = this.canvas.parentElement!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(box.width * dpr);
    this.canvas.height = Math.round(box.height * dpr);
    this.canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    if ((this.needsFit || this.autoFit) && box.width > 0) {
      this.needsFit = false;
      this.planView.fit(this.plan, box.width, box.height);
    }
    this.needsDraw = true;
  }

  private setSection(p: SectionParams | null): void {
    if (p && !this.view.section) {
      this.sectionAnchor = planCentre(this.plan);
    }
    this.view.section = p;
    this.layers.setSection(this.plan, this.sol, this.view, this.sectionAnchor);
    this.needsDraw = true;
  }

  private presetSection(p: SectionParams): void {
    this.sectionAnchor = planCentre(this.plan);
    this.toolbar.setSection(p);
    this.view.section = p;
    this.layers.setSection(this.plan, this.sol, this.view, this.sectionAnchor);
    this.needsDraw = true;
  }

  /** A vertical section square across the selected wall, through its middle. */
  private sectionThroughWall(): void {
    const sel = this.controller.selection;
    const w = sel?.kind === 'wall' ? this.plan.walls.get(sel.id) : undefined;
    if (w) {
      // Cut so the kept half's cut face looks at the camera, then frame the cut.
      const s = sectionAcross(
        nodePos(this.plan, w.a),
        nodePos(this.plan, w.b),
        planCentre(this.plan),
        FOCUS_FROM,
      );
      this.presetSection(s);
      this.showIn3d();
    }
  }

  private selectFlag(f: Flag): void {
    const wall = f.wallIds[0];
    this.controller.selection =
      wall !== undefined
        ? {kind: 'wall', id: wall}
        : f.nodeId !== undefined
          ? {kind: 'node', id: f.nodeId}
          : null;
    const pts = [f.at];
    for (const id of f.wallIds) {
      const w = this.plan.walls.get(id);
      if (w) {
        pts.push(nodePos(this.plan, w.a), nodePos(this.plan, w.b));
      }
    }
    this.frameInPlan(pts);
    this.refreshPanel();
    this.needsDraw = true;
  }

  /** Zoom the plan to show every point, framing at least MIN_FRAME_MM. */
  private frameInPlan(pts: Vec2[]): void {
    this.autoFit = false;
    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const hx = Math.max((Math.max(...xs) - Math.min(...xs)) / 2, MIN_FRAME_MM / 2);
    const hy = Math.max((Math.max(...ys) - Math.min(...ys)) / 2, MIN_FRAME_MM / 2);
    const box = this.canvas.parentElement!.getBoundingClientRect();
    this.planView.fitBox(v(cx - hx, cy - hy), v(cx + hx, cy + hy), box.width, box.height);
  }

  private fitPlan(): void {
    this.autoFit = true;
    const box = this.canvas.parentElement!.getBoundingClientRect();
    this.planView.fit(this.plan, box.width, box.height);
    this.needsDraw = true;
  }

  /** Frame the selected wall or corner in 3D, close enough to see its layers. */
  private showIn3d(): void {
    const sel = this.controller.selection;
    if (sel?.kind === 'wall' && this.plan.walls.has(sel.id)) {
      const w = this.plan.walls.get(sel.id)!;
      const a = nodePos(this.plan, w.a);
      const b = nodePos(this.plan, w.b);
      const size = FRAME_WALL * Math.max(dist(a, b), MIN_FRAME_MM);
      this.scene.focus(v((a.x + b.x) / 2, (a.y + b.y) / 2), size);
    } else if (sel?.kind === 'node' && this.plan.nodes.has(sel.id)) {
      this.scene.focus(nodePos(this.plan, sel.id), FRAME_WALL * MIN_FRAME_MM);
    }
  }

  /** Loading the sample is an edit like any other, so undo brings the previous plan back. */
  private resetSample(): void {
    this.replacePlan(sampleHouse(), true);
    this.needsSave = true;
  }

  private undo(): void {
    const s = this.history.undo();
    if (s !== null) {
      this.replacePlan(deserializePlan(s), false);
      this.needsSave = true;
      this.showHistory();
    }
  }

  private redo(): void {
    const s = this.history.redo();
    if (s !== null) {
      this.replacePlan(deserializePlan(s), false);
      this.needsSave = true;
      this.showHistory();
    }
  }

  private showHistory(): void {
    this.toolbar.setHistory(this.history.canUndo, this.history.canRedo);
  }

  /** Swap in a whole plan. Undo keeps the view where it is; a new plan is framed afresh. */
  private replacePlan(plan: Plan, frame: boolean): void {
    this.plan = plan;
    this.controller.setPlan(this.plan);
    this.sol = solveAll(this.plan);
    this.controller.solution = this.sol;
    this.pendingMoved.clear();
    this.pendingTopology = false;
    if (frame) {
      this.sectionAnchor = planCentre(this.plan);
      this.needsFit = true;
      this.resizeCanvas();
      this.focus3d();
    }
    this.layers.setSection(this.plan, this.sol, this.view, this.sectionAnchor);
    this.refreshPanel();
    this.needsDraw = true;
  }

  /** The largest distance of a node from the plan centre, at least the wall height. */
  private planRadius(): number {
    const c = planCentre(this.plan);
    let r = this.plan.wallHeight;
    for (const n of this.plan.nodes.values()) {
      r = Math.max(r, dist(n, c));
    }
    return r;
  }

  private focus3d(): void {
    this.scene.focus(planCentre(this.plan), FRAME_PLAN * this.planRadius());
  }
}
