import {type Vec2, v} from '../geom2d/vec';
import {MATERIALS, getBuildUp} from '../model/buildups';
import {nodePos} from '../model/plan';
import {type Plan, ZONES} from '../model/types';
import type {Solution} from '../solver/types';
import type {SnapResult} from './snap';
import {type PlanView, scaleBar} from './view';

export interface PlanUi {
  selection: {kind: 'wall' | 'node'; id: number} | null;
  hover: SnapResult | null;
  drawFrom: Vec2 | null;
  cursor: Vec2 | null;
  sectionLine: [Vec2, Vec2] | null;
  /** Unit plan direction the section looks in (towards the kept half), for the end marks. */
  sectionLook: Vec2 | null;
  /** Walls and nodes to light up, such as those a hovered warning names. */
  highlight: {kind: 'wall' | 'node'; id: number}[];
  /** Snap grid step in mm, or null when snapping to the grid is off. */
  grid: number | null;
}

const GRAPHITE = '#1d2125';
const ACCENT = '#6a3fd1';
const PIECE_EDGE = 'rgba(29, 33, 37, 0.45)';
const CENTRE_LINE = 'rgba(29, 33, 37, 0.5)';
const GRID_LINE = 'rgba(29, 33, 37, 0.045)';
const GRID_METRE = 'rgba(29, 33, 37, 0.11)';
const ERROR = '#c62828';
const ERROR_FILL = 'rgba(198, 40, 40, 0.15)';
const INFO = '#b7791f';
export const SELECTION_FILL = 'rgba(106, 63, 209, 0.24)';
export const HIGHLIGHT_FILL = 'rgba(106, 63, 209, 0.2)';

const NODE_RADIUS_PX = 3;
const FLAG_RADIUS_PX = 10;
const HOVER_RADIUS_PX = 6;
const GRID_MIN_PX = 12;
/** Multiples of the snap step the drawn grid may use, finest first. */
const GRID_MULTIPLES = [1, 2, 5, 10, 20, 50, 100, 200];
const SECTION_TICK_PX = 18;
const ARROW_PX = 6;
const END_LABEL_OFFSET_PX = 10;

/** Clear the canvas and draw the plan: grid, layer pieces, centre lines, nodes, overlays. */
/** The page's typeface, so canvas labels match the rest of the interface. */
const LABEL_FONT = "'Barlow Condensed', 'Barlow', system-ui, sans-serif";
const SCALE_BAR_MAX_PX = 110;
const SCALE_BAR_INSET_PX = 14;

/** A drawing's scale bar in the bottom right: alternate black and white halves, labelled in metres. */
export function drawScaleBar(
  ctx: CanvasRenderingContext2D,
  view: PlanView,
  w: number,
  h: number,
): void {
  const bar = scaleBar(view.scale, SCALE_BAR_MAX_PX);
  const x1 = w - SCALE_BAR_INSET_PX;
  const x0 = x1 - bar.px;
  const y = h - SCALE_BAR_INSET_PX - 4;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = GRAPHITE;
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = i ? '#ffffff' : GRAPHITE;
    ctx.fillRect(x0 + (i * bar.px) / 2, y, bar.px / 2, 4);
  }
  ctx.strokeRect(x0 + 0.5, y + 0.5, bar.px - 1, 4);
  ctx.fillStyle = GRAPHITE;
  ctx.font = `500 11px ${LABEL_FONT}`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText('0', x0, y - 2);
  ctx.textAlign = 'right';
  const m = bar.mm / 1000;
  ctx.fillText(`${Number.isInteger(m) ? m : m.toFixed(1)} m`, x1, y - 2);
  ctx.restore();
}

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

  if (ui.grid) {
    drawGrid(ctx, view, ui.grid);
  }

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

  for (const h of ui.highlight) {
    if (h.kind === 'wall') {
      washWall(ctx, sol, view, h.id, HIGHLIGHT_FILL);
    }
  }
  const sel = ui.selection;
  if (sel?.kind === 'wall') {
    washWall(ctx, sol, view, sel.id, SELECTION_FILL);
  }

  // A chain line is the drawing convention for a reference line, so it doesn't read as a joint.
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = CENTRE_LINE;
  ctx.setLineDash([10, 3, 2, 3]);
  for (const w of plan.walls.values()) {
    line(ctx, view.toScreen(nodePos(plan, w.a)), view.toScreen(nodePos(plan, w.b)));
  }
  ctx.setLineDash([]);

  ctx.fillStyle = GRAPHITE;
  for (const n of plan.nodes.values()) {
    circle(ctx, view.toScreen(n), NODE_RADIUS_PX);
    ctx.fill();
  }

  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 2;
  for (const h of ui.highlight) {
    if (h.kind === 'node' && plan.nodes.has(h.id)) {
      circle(ctx, view.toScreen(nodePos(plan, h.id)), HOVER_RADIUS_PX + 2);
      ctx.stroke();
    }
  }
  // A hovered wall gets a dashed accent line, so it reads apart from the solid selected one.
  ctx.setLineDash([6, 3]);
  for (const h of ui.highlight) {
    const w = h.kind === 'wall' ? plan.walls.get(h.id) : undefined;
    if (w) {
      line(ctx, view.toScreen(nodePos(plan, w.a)), view.toScreen(nodePos(plan, w.b)));
    }
  }
  ctx.setLineDash([]);
  if (sel?.kind === 'wall' && plan.walls.has(sel.id)) {
    const w = plan.walls.get(sel.id)!;
    const a = view.toScreen(nodePos(plan, w.a));
    const b = view.toScreen(nodePos(plan, w.b));
    line(ctx, a, b);
    endLabels(ctx, a, b);
  } else if (sel?.kind === 'node' && plan.nodes.has(sel.id)) {
    circle(ctx, view.toScreen(nodePos(plan, sel.id)), HOVER_RADIUS_PX);
    ctx.stroke();
  }

  ctx.lineWidth = 2;
  for (const f of sol.flags) {
    const error = f.severity === 'error';
    circle(ctx, view.toScreen(f.at), FLAG_RADIUS_PX);
    if (error) {
      ctx.fillStyle = ERROR_FILL;
      ctx.fill();
    }
    ctx.strokeStyle = error ? ERROR : INFO;
    ctx.setLineDash(error ? [] : [3, 3]);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (ui.hover && ui.hover.kind !== 'none') {
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    circle(ctx, view.toScreen(ui.hover.p), HOVER_RADIUS_PX);
    ctx.stroke();
  }

  ctx.lineWidth = 1.5;
  if (ui.drawFrom && ui.cursor) {
    ctx.strokeStyle = ACCENT;
    ctx.setLineDash([6, 4]);
    line(ctx, view.toScreen(ui.drawFrom), view.toScreen(ui.cursor));
    ctx.setLineDash([]);
  }
  if (ui.sectionLine) {
    drawSectionMark(
      ctx,
      view.toScreen(ui.sectionLine[0]),
      view.toScreen(ui.sectionLine[1]),
      ui.sectionLook,
    );
  }
  ctx.restore();
}

/** Grid lines on the snap grid, thinned to multiples of the step so they stay apart on screen. */
function drawGrid(ctx: CanvasRenderingContext2D, view: PlanView, snap: number): void {
  const k = GRID_MULTIPLES.find(m => m * snap * view.scale >= GRID_MIN_PX);
  if (k === undefined) {
    return;
  }
  const step = k * snap;
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const lo = view.toWorld(v(0, h));
  const hi = view.toWorld(v(w, 0));
  ctx.lineWidth = 1;
  for (let i = Math.ceil(lo.x / step); i * step <= hi.x; i++) {
    const x = view.toScreen(v(i * step, 0)).x;
    ctx.strokeStyle = (i * step) % 1000 === 0 ? GRID_METRE : GRID_LINE;
    line(ctx, v(x, 0), v(x, h));
  }
  for (let i = Math.ceil(lo.y / step); i * step <= hi.y; i++) {
    const y = view.toScreen(v(0, i * step)).y;
    ctx.strokeStyle = (i * step) % 1000 === 0 ? GRID_METRE : GRID_LINE;
    line(ctx, v(0, y), v(w, y));
  }
}

function washWall(
  ctx: CanvasRenderingContext2D,
  sol: Solution,
  view: PlanView,
  id: number,
  fill: string,
): void {
  const ws = sol.walls.get(id);
  if (!ws) {
    return;
  }
  ctx.fillStyle = fill;
  for (const piece of ws.zones.flat()) {
    if (piece.length >= 3) {
      polyPath(
        ctx,
        piece.map(p => view.toScreen(p)),
      );
      ctx.fill();
    }
  }
}

/** "start" and "end" beyond each end of the selected wall, matching the panel's corner rows. */
function endLabels(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2): void {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 1) {
    return;
  }
  const u = v((b.x - a.x) / l, (b.y - a.y) / l);
  ctx.font = `500 11px ${LABEL_FONT}`;
  ctx.fillStyle = ACCENT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const o = END_LABEL_OFFSET_PX + 8;
  ctx.fillText('start', a.x - u.x * o, a.y - u.y * o);
  ctx.fillText('end', b.x + u.x * o, b.y + u.y * o);
}

/** A section mark: a graphite chain line with solid end ticks and arrows pointing the way it looks. */
function drawSectionMark(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, look: Vec2 | null): void {
  ctx.strokeStyle = GRAPHITE;
  ctx.fillStyle = GRAPHITE;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([14, 4, 2, 4]);
  line(ctx, a, b);
  ctx.setLineDash([]);
  if (!look) {
    return;
  }
  // Plan Y is up, screen Y is down.
  const d = v(look.x, -look.y);
  ctx.lineWidth = 2.5;
  for (const end of [a, b]) {
    const tip = v(end.x + d.x * SECTION_TICK_PX, end.y + d.y * SECTION_TICK_PX);
    line(ctx, end, tip);
    const side = v(-d.y * ARROW_PX * 0.6, d.x * ARROW_PX * 0.6);
    const back = v(tip.x - d.x * ARROW_PX, tip.y - d.y * ARROW_PX);
    polyPath(ctx, [
      v(tip.x + d.x * 2, tip.y + d.y * 2),
      v(back.x + side.x, back.y + side.y),
      v(back.x - side.x, back.y - side.y),
    ]);
    ctx.fill();
  }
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
