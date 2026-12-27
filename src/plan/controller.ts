import {type Vec2, add, dist, sub, v} from '../geom2d/vec';
import {
  addNode,
  addWall,
  deleteWallAndHeal,
  flipToMatch,
  mergeNodes,
  moveNode,
  splitWall,
} from '../model/edit';
import {incidentWalls, nodePos, otherNode} from '../model/plan';
import type {NodeId, Plan, WallId} from '../model/types';
import {MIN_WALL_LEN} from '../solver/frame';
import type {Solution} from '../solver/types';
import {hitTest} from './hit';
import {type SnapOpts, type SnapResult, snapPoint} from './snap';

export type ChangeEvent =
  {kind: 'drag'; movedNodes: NodeId[]} | {kind: 'topology'} | {kind: 'selection'};

export interface SelectionRef {
  kind: 'wall' | 'node';
  id: number;
}

type Drag =
  | {kind: 'node'; id: NodeId; press: Vec2; started: boolean}
  | {kind: 'wall'; id: WallId; press: Vec2; started: boolean; from: Map<NodeId, Vec2>};

const GRID_MM = 50;

/**
 * Turns pointer and key input, in world millimetres, into plan edits. It has no DOM, so the shell
 * converts screen events to world points and passes a hit tolerance in mm.
 */
export class PlanController {
  selection: SelectionRef | null = null;
  hover: SnapResult | null = null;
  drawFrom: NodeId | null = null;
  gridOn = true;
  currentBuildUp = 'tf140-larch';
  /** The latest solution, set by the app, so that clicks on a wall's drawn layers hit it. */
  solution: Solution | null = null;

  private toolValue: 'select' | 'draw' = 'select';
  /** The wall the next drawn wall continues from, for flipToMatch. */
  private prevWall: WallId | null = null;
  /** Whether the run being drawn has made a wall yet. */
  private chainHasWall = false;
  private drag: Drag | null = null;
  private selectionAtPress: SelectionRef | null = null;

  constructor(
    private plan: Plan,
    private readonly onChange: (e: ChangeEvent) => void,
  ) {}

  get tool(): 'select' | 'draw' {
    return this.toolValue;
  }

  /** Changing tool ends any chain being drawn and any drag. */
  set tool(t: 'select' | 'draw') {
    if (t !== this.toolValue) {
      this.endChain();
      this.drag = null;
      this.hover = null;
    }
    this.toolValue = t;
  }

  setPlan(plan: Plan): void {
    this.plan = plan;
    this.solution = null;
    this.selection = null;
    this.hover = null;
    this.drawFrom = null;
    this.prevWall = null;
    this.chainHasWall = false;
    this.drag = null;
  }

  pointerDown(p: Vec2, tolMm: number): void {
    if (this.toolValue === 'draw') {
      return;
    }
    // A press while a drag is still live means its release was lost: end it where it is.
    this.cancelDrag();
    this.selectionAtPress = this.selection;
    const hit = hitTest(this.plan, p, tolMm, this.solution ?? undefined);
    if (!hit) {
      this.selection = null;
      return;
    }
    this.selection = {kind: hit.kind, id: hit.id};
    if (hit.kind === 'node') {
      this.drag = {kind: 'node', id: hit.id, press: p, started: false};
    } else {
      const w = this.plan.walls.get(hit.id)!;
      const from = new Map([w.a, w.b].map(id => [id, nodePos(this.plan, id)]));
      this.drag = {kind: 'wall', id: hit.id, press: p, started: false, from};
    }
  }

  pointerMove(p: Vec2, tolMm: number): void {
    if (this.toolValue === 'draw') {
      this.hover = snapPoint(this.plan, p, this.drawSnapOpts(tolMm));
      return;
    }
    const d = this.drag;
    if (!d) {
      const hit = hitTest(this.plan, p, tolMm, this.solution ?? undefined);
      this.hover = hit ? this.snapForHit(hit, p) : null;
      return;
    }
    // A press only becomes a drag once the pointer leaves the hit tolerance, so a click never moves
    // a node onto the grid or drops it onto a neighbour.
    if (!d.started && dist(p, d.press) <= tolMm) {
      return;
    }
    d.started = true;
    this.applyDrag(d, p, tolMm);
  }

  pointerUp(p: Vec2, tolMm: number): void {
    if (this.toolValue === 'draw') {
      this.drawClick(p, tolMm);
      return;
    }
    const d = this.drag;
    this.drag = null;
    if (d?.started) {
      if (d.kind === 'node') {
        const s = snapPoint(this.plan, p, this.nodeDragSnapOpts(d.id, tolMm));
        const keep =
          s.kind === 'node'
            ? s.nodeId!
            : s.kind === 'wall'
              ? splitWall(this.plan, s.wallId!, s.p)
              : null;
        if (keep !== null) {
          mergeNodes(this.plan, keep, d.id);
          this.selection = {kind: 'node', id: keep};
          this.hover = null;
          this.onChange({kind: 'topology'});
          return;
        }
      }
      this.applyDrag(d, p, tolMm);
    }
    if (!sameSelection(this.selection, this.selectionAtPress)) {
      this.onChange({kind: 'selection'});
    }
  }

  keyDown(key: string): void {
    if (key === 'Escape') {
      this.endChain();
    } else if (key === 'Delete' || key === 'Backspace') {
      this.deleteSelected();
    }
  }

  /** Delete the selected wall; returns false, changing nothing, if no wall is selected. */
  deleteSelected(): boolean {
    const sel = this.selection;
    if (sel?.kind !== 'wall' || !this.plan.walls.has(sel.id)) {
      return false;
    }
    // The chain or drag may refer to this wall or the nodes deleteWall removes with it.
    this.endChain();
    this.drag = null;
    deleteWallAndHeal(this.plan, sel.id);
    this.selection = null;
    this.onChange({kind: 'topology'});
    return true;
  }

  /** End a drag without its drop: the dragged node or wall stays where it was last moved. */
  cancelDrag(): void {
    this.drag = null;
  }

  /** A run has its start but no wall yet; its first wall and its start make one undo step. */
  get startingChain(): boolean {
    return this.drawFrom !== null && !this.chainHasWall;
  }

  /** Whether a node or wall is being dragged; a drag becomes one undo step when it ends. */
  get dragging(): boolean {
    return this.drag !== null;
  }

  /** The snap grid step in mm, or null when grid snapping is off. */
  get snapGrid(): number | null {
    return this.gridOn ? GRID_MM : null;
  }

  private nodeDragSnapOpts(id: NodeId, tolMm: number): SnapOpts {
    return {
      grid: this.snapGrid,
      tolMm,
      excludeNodes: new Set([id]),
      excludeWalls: new Set(incidentWalls(this.plan, id).map(w => w.id)),
    };
  }

  /**
   * While drawing, the chain's own end and its walls are excluded: snapping to a span of a wall
   * that ends at drawFrom would make a wall lying on top of it.
   */
  private drawSnapOpts(tolMm: number): SnapOpts {
    if (this.drawFrom === null) {
      return {grid: this.snapGrid, tolMm};
    }
    return {
      ...this.nodeDragSnapOpts(this.drawFrom, tolMm),
      from: nodePos(this.plan, this.drawFrom),
    };
  }

  private snapForHit(hit: NonNullable<ReturnType<typeof hitTest>>, p: Vec2): SnapResult {
    if (hit.kind === 'node') {
      return {p: nodePos(this.plan, hit.id), kind: 'node', nodeId: hit.id};
    }
    return {p, kind: 'wall', wallId: hit.id};
  }

  private applyDrag(d: Drag, p: Vec2, tolMm: number): void {
    const moved: NodeId[] = [];
    if (d.kind === 'node') {
      const s = snapPoint(this.plan, p, this.nodeDragSnapOpts(d.id, tolMm));
      this.hover = s;
      if (dist(nodePos(this.plan, d.id), s.p) > 0) {
        moveNode(this.plan, d.id, s.p);
        moved.push(d.id);
      }
    } else {
      const raw = sub(p, d.press);
      const g = this.snapGrid;
      const delta = g ? v(Math.round(raw.x / g) * g, Math.round(raw.y / g) * g) : raw;
      for (const [id, start] of d.from) {
        const to = add(start, delta);
        if (dist(nodePos(this.plan, id), to) > 0) {
          moveNode(this.plan, id, to);
          moved.push(id);
        }
      }
    }
    if (moved.length) {
      this.onChange({kind: 'drag', movedNodes: moved});
    }
  }

  private drawClick(p: Vec2, tolMm: number): void {
    const s = snapPoint(this.plan, p, this.drawSnapOpts(tolMm));
    const from = this.drawFrom;
    if (from === null) {
      const [node, changed] = this.nodeFor(s);
      this.drawFrom = node;
      // Continue from the wall the chain starts on: the split wall, or the first wall at the node.
      this.prevWall =
        s.kind === 'wall' ? s.wallId! : (incidentWalls(this.plan, node)[0]?.id ?? null);
      if (changed) {
        this.onChange({kind: 'topology'});
      }
      return;
    }
    if (dist(s.p, nodePos(this.plan, from)) < MIN_WALL_LEN) {
      return;
    }
    const [to] = this.nodeFor(s);
    const existing = incidentWalls(this.plan, from).find(w => otherNode(w, from) === to);
    this.prevWall =
      existing?.id ??
      addWall(
        this.plan,
        from,
        to,
        this.currentBuildUp,
        flipToMatch(this.plan, from, this.prevWall),
      );
    this.drawFrom = to;
    this.chainHasWall = true;
    this.onChange({kind: 'topology'});
  }

  /** The node at a snap result, splitting a wall or adding a node if needed; true if one was made. */
  private nodeFor(s: SnapResult): [NodeId, boolean] {
    if (s.kind === 'node') {
      return [s.nodeId!, false];
    }
    if (s.kind === 'wall') {
      return [splitWall(this.plan, s.wallId!, s.p), true];
    }
    return [addNode(this.plan, s.p), true];
  }

  private endChain(): void {
    const n = this.drawFrom;
    this.drawFrom = null;
    this.prevWall = null;
    this.chainHasWall = false;
    // A chain ended after its first click leaves a node with no walls. There is no deleteNode
    // edit, and deleteWall only removes nodes it orphans, so remove it here.
    if (n !== null && this.plan.nodes.has(n) && incidentWalls(this.plan, n).length === 0) {
      this.plan.nodes.delete(n);
      // Give back its id if it was the last one handed out, so the plan is as it was before.
      if (n === this.plan.nextId - 1) {
        this.plan.nextId = n;
      }
      this.onChange({kind: 'topology'});
    }
  }
}

function sameSelection(a: SelectionRef | null, b: SelectionRef | null): boolean {
  return a?.kind === b?.kind && a?.id === b?.id;
}
