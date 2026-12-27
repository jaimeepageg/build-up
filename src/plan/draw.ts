import type {Vec2} from '../geom2d/vec';
import {MATERIALS, getBuildUp} from '../model/buildups';
import {nodePos} from '../model/plan';
import {type Plan, ZONES} from '../model/types';
import type {Solution} from '../solver/types';
import type {SnapResult} from './snap';
import type {PlanView} from './view';

export interface PlanUi {
  selection: {kind: 'wall' | 'node'; id: number} | null;
  hover: SnapResult | null;
  drawFrom: Vec2 | null;
  cursor: Vec2 | null;
  sectionLine: [Vec2, Vec2] | null;
}

const PIECE_EDGE = 'rgba(0, 0, 0, 0.35)';
const CENTRE_LINE = '#555555';
const NODE = '#333333';
const SELECTION = '#1e88e5';
const HOVER = '#00897b';
const ERROR = '#d32f2f';
const INFO = '#f5a623';
const PREVIEW = '#1e88e5';
const SECTION = '#c2185b';

const NODE_RADIUS_PX = 3;
const FLAG_RADIUS_PX = 10;
const HOVER_RADIUS_PX = 6;

/** Clear the canvas and draw the plan: layer pieces, centre lines, nodes, overlays. */
export function drawPlan(
  ctx: CanvasRenderingContext2D,
  plan: Plan,
  sol: Solution,
  view: PlanView,
  ui: PlanUi,
): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  ctx.lineJoin = 'round';

  ctx.lineWidth = 0.5;
  ctx.strokeStyle = PIECE_EDGE;
  for (const [id, ws] of sol.walls) {
    const wall = plan.walls.get(id);
    if (!wall) {
      continue;
    }
    const bu = getBuildUp(wall.buildUp);
    ws.zones.forEach((pieces, z) => {
      const material = bu.layers.find(l => l.fn === ZONES[z])?.material;
      if (!material) {
        return;
      }
      ctx.fillStyle = hex(MATERIALS[material].color);
      for (const piece of pieces) {
        if (piece.length < 3) {
          continue;
        }
        polyPath(
          ctx,
          piece.map(p => view.toScreen(p)),
        );
        ctx.fill();
        ctx.stroke();
      }
    });
  }

  ctx.lineWidth = 1;
  ctx.strokeStyle = CENTRE_LINE;
  for (const w of plan.walls.values()) {
    line(ctx, view.toScreen(nodePos(plan, w.a)), view.toScreen(nodePos(plan, w.b)));
  }

  ctx.fillStyle = NODE;
  for (const n of plan.nodes.values()) {
    circle(ctx, view.toScreen(n), NODE_RADIUS_PX);
    ctx.fill();
  }

  const sel = ui.selection;
  ctx.strokeStyle = SELECTION;
  ctx.lineWidth = 3;
  if (sel?.kind === 'wall' && plan.walls.has(sel.id)) {
    const w = plan.walls.get(sel.id)!;
    line(ctx, view.toScreen(nodePos(plan, w.a)), view.toScreen(nodePos(plan, w.b)));
  } else if (sel?.kind === 'node' && plan.nodes.has(sel.id)) {
    circle(ctx, view.toScreen(nodePos(plan, sel.id)), HOVER_RADIUS_PX);
    ctx.stroke();
  }

  ctx.lineWidth = 2;
  for (const f of sol.flags) {
    ctx.strokeStyle = f.severity === 'error' ? ERROR : INFO;
    circle(ctx, view.toScreen(f.at), FLAG_RADIUS_PX);
    ctx.stroke();
  }

  if (ui.hover && ui.hover.kind !== 'none') {
    ctx.strokeStyle = HOVER;
    ctx.lineWidth = 1.5;
    circle(ctx, view.toScreen(ui.hover.p), HOVER_RADIUS_PX);
    ctx.stroke();
  }

  ctx.lineWidth = 1.5;
  if (ui.drawFrom && ui.cursor) {
    ctx.strokeStyle = PREVIEW;
    ctx.setLineDash([6, 4]);
    line(ctx, view.toScreen(ui.drawFrom), view.toScreen(ui.cursor));
  }
  if (ui.sectionLine) {
    ctx.strokeStyle = SECTION;
    ctx.setLineDash([12, 4, 2, 4]);
    line(ctx, view.toScreen(ui.sectionLine[0]), view.toScreen(ui.sectionLine[1]));
  }
  ctx.restore();
}

function hex(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

function polyPath(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) {
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function line(ctx: CanvasRenderingContext2D, p: Vec2, q: Vec2): void {
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(q.x, q.y);
  ctx.stroke();
}

function circle(ctx: CanvasRenderingContext2D, c: Vec2, r: number): void {
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, 2 * Math.PI);
}
