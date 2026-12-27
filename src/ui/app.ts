import {type Vec2, dist, v} from '../geom2d/vec';
import {setBuildUp, swapPrimary, toggleFlip} from '../model/edit';
import {loadPlan, nodePos, savePlan} from '../model/plan';
import {sampleHouse} from '../model/sample';
import type {NodeId, Plan} from '../model/types';
import {type ChangeEvent, PlanController} from '../plan/controller';
import {drawPlan} from '../plan/draw';
import {PlanView} from '../plan/view';
import {
  type SectionParams,
  type ViewState,
  planCentre,
  planeTrace,
  sectionAcross,
} from '../render3d/convert';
import {LayerMeshes} from '../render3d/layers';
import {type SceneCtx, createScene} from '../render3d/scene';
import {solveIncremental} from '../solver/incremental';
import {solveAll} from '../solver/solve';
import type {Flag, Solution} from '../solver/types';
import {Panel} from './panel';
import {Toolbar} from './toolbar';

/** How close, in screen pixels, a click must be to a node or wall line to pick it. */
const PICK_PX = 8;
/** Zoom factor per unit of wheel delta. */
const WHEEL_ZOOM = 1.0015;

const LAYOUT = `
<header class="toolbar"></header>
<main class="views">
  <div class="plan"><canvas></canvas></div>
  <div class="model"></div>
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
  private cursor: Vec2 | null = null;
  private panFrom: Vec2 | null = null;
  private spaceDown = false;

  constructor(root: HTMLElement) {
    root.innerHTML = LAYOUT;
    // The elements come from LAYOUT just above.
    this.canvas = root.querySelector('canvas')!;
    this.plan = loadPlan();
    this.sol = solveAll(this.plan);
    this.controller = new PlanController(this.plan, e => this.onChange(e));
    this.controller.solution = this.sol;
    this.scene = createScene(root.querySelector<HTMLElement>('.model')!);
    this.layers = new LayerMeshes(this.scene.root);
    this.sectionAnchor = planCentre(this.plan);
    this.layers.setSection(this.plan, this.sol, this.view, this.sectionAnchor);
    this.toolbar = new Toolbar(root.querySelector<HTMLElement>('.toolbar')!, {
      tool: t => {
        this.controller.tool = t;
        this.needsDraw = true;
      },
      grid: on => {
        this.controller.gridOn = on;
      },
      drawBuildUp: id => {
        this.controller.currentBuildUp = id;
      },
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
    });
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
    });
    this.refreshPanel();
    this.listen();
    new ResizeObserver(() => this.resizeCanvas()).observe(this.canvas.parentElement!);
    this.resizeCanvas();
    this.focus3d();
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
    if (this.needsSave) {
      this.needsSave = false;
      savePlan(this.plan);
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
    });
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
        ? planeTrace(plane, this.plan.wallHeight / 2, this.sectionAnchor, this.planRadius() + 2000)
        : null,
    });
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
      } else if (e.button === 0) {
        this.controller.pointerUp(this.world(e), this.tolMm());
        this.needsSave = true;
      }
      this.needsDraw = true;
    });
    c.addEventListener('pointerleave', () => {
      this.cursor = null;
      this.needsDraw = true;
    });
    c.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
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
      } else if (e.key === 'v' || e.key === 'd') {
        const t = e.key === 'v' ? 'select' : 'draw';
        this.controller.tool = t;
        this.toolbar.setTool(t);
      } else {
        this.controller.keyDown(e.key);
      }
      this.needsDraw = true;
    });
    window.addEventListener('keyup', e => {
      if (e.key === ' ') {
        this.spaceDown = false;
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
    if (this.needsFit && box.width > 0) {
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
      const s = sectionAcross(
        nodePos(this.plan, w.a),
        nodePos(this.plan, w.b),
        planCentre(this.plan),
      );
      this.presetSection(s);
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
    const box = this.canvas.parentElement!.getBoundingClientRect();
    this.planView.panX = box.width / 2 - f.at.x * this.planView.scale;
    this.planView.panY = box.height / 2 + f.at.y * this.planView.scale;
    this.refreshPanel();
    this.needsDraw = true;
  }

  private resetSample(): void {
    if (!window.confirm('Replace the current plan with the sample house?')) {
      return;
    }
    this.plan = sampleHouse();
    this.controller.setPlan(this.plan);
    this.sol = solveAll(this.plan);
    this.controller.solution = this.sol;
    this.sectionAnchor = planCentre(this.plan);
    this.layers.setSection(this.plan, this.sol, this.view, this.sectionAnchor);
    this.needsFit = true;
    this.resizeCanvas();
    this.focus3d();
    this.refreshPanel();
    this.needsSave = true;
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
    this.scene.focus(planCentre(this.plan), 2.6 * this.planRadius());
  }
}
