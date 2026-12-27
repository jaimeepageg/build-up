import {type Vec2, v} from '../geom2d/vec';
import type {Plan} from '../model/types';

/** Margin around the plan's nodes when fitting, so wall layers outside the location lines show. */
const FIT_MARGIN_MM = 1000;
/** Extent shown when fitting a plan with no nodes. */
const EMPTY_PLAN_HALF_MM = 5000;

/** Lengths a scale bar may show, in mm: round numbers a reader can take in at a glance. */
const SCALE_BAR_MM = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

export interface ScaleBar {
  mm: number;
  px: number;
}

/** The longest round length no longer than maxPx on screen at this scale (px per mm). */
export function scaleBar(scale: number, maxPx: number): ScaleBar {
  const fits = SCALE_BAR_MM.filter(mm => mm * scale <= maxPx);
  const mm = fits.length ? fits[fits.length - 1] : SCALE_BAR_MM[0];
  return {mm, px: mm * scale};
}

/** World (mm, Y up) to screen (px, Y down): screen = pan + world · scale, with Y negated. */
export class PlanView {
  /** Pixels per millimetre. */
  scale = 0.05;
  panX = 0;
  panY = 0;

  toScreen(p: Vec2): Vec2 {
    return v(this.panX + p.x * this.scale, this.panY - p.y * this.scale);
  }

  toWorld(s: Vec2): Vec2 {
    return v((s.x - this.panX) / this.scale, (this.panY - s.y) / this.scale);
  }

  zoomAt(screen: Vec2, factor: number): void {
    const w = this.toWorld(screen);
    this.scale *= factor;
    this.panX = screen.x - w.x * this.scale;
    this.panY = screen.y + w.y * this.scale;
  }

  fit(plan: Plan, w: number, h: number): void {
    const nodes = [...plan.nodes.values()];
    const xs = nodes.length ? nodes.map(n => n.x) : [-EMPTY_PLAN_HALF_MM, EMPTY_PLAN_HALF_MM];
    const ys = nodes.length ? nodes.map(n => n.y) : [-EMPTY_PLAN_HALF_MM, EMPTY_PLAN_HALF_MM];
    this.fitBox(v(Math.min(...xs), Math.min(...ys)), v(Math.max(...xs), Math.max(...ys)), w, h);
  }

  /** Show the box min–max, plus a margin, centred in a w × h px canvas. */
  fitBox(min: Vec2, max: Vec2, w: number, h: number): void {
    const minX = min.x - FIT_MARGIN_MM;
    const maxX = max.x + FIT_MARGIN_MM;
    const minY = min.y - FIT_MARGIN_MM;
    const maxY = max.y + FIT_MARGIN_MM;
    this.scale = Math.min(w / (maxX - minX), h / (maxY - minY));
    this.panX = w / 2 - ((minX + maxX) / 2) * this.scale;
    this.panY = h / 2 + ((minY + maxY) / 2) * this.scale;
  }
}
