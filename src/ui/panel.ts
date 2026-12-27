import {dist} from '../geom2d/vec';
import {BUILDUPS, MATERIALS, getBuildUp} from '../model/buildups';
import {incidentWalls, nodePos} from '../model/plan';
import {
  type HatchKind,
  type MaterialId,
  type NodeId,
  type Plan,
  type WallId,
  ZONES,
} from '../model/types';
import type {SelectionRef} from '../plan/controller';
import type {Flag, FlagKind, Solution} from '../solver/types';

export interface PanelActions {
  setBuildUp(wallId: WallId, buildUp: string): void;
  flip(wallId: WallId): void;
  swap(nodeId: NodeId): void;
  showMaterial(id: MaterialId, visible: boolean): void;
  selectFlag(flag: Flag): void;
  showIn3d(): void;
  deleteWall(): void;
  /** Light up walls or nodes in the plan while a row naming them is hovered; [] clears. */
  highlight(refs: SelectionRef[]): void;
}

export interface PanelState {
  plan: Plan;
  sol: Solution;
  selection: SelectionRef | null;
  hiddenMaterials: Set<MaterialId>;
  tool: 'select' | 'draw';
  /** The build-up new walls get, shown as the detail when no wall is selected. */
  newWallBuildUp: string;
}

export interface FlagCopy {
  title: string;
  hint: string;
}

const FLAG_COPY: Record<FlagKind, FlagCopy> = {
  'sides-disagree': {
    title: "Exterior sides don't match",
    hint: 'Flip one of these walls so their outsides agree.',
  },
  'fold-back': {
    title: 'Walls fold back on each other',
    hint: 'Move a corner so the walls open out.',
  },
  'degree-4': {
    title: 'Four or more walls meet',
    hint: "Overlaps at this junction aren't resolved.",
  },
  crossing: {
    title: 'Walls cross without a junction',
    hint: "Drag one wall's end onto the other wall to join them.",
  },
  overlap: {title: 'Walls overlap', hint: 'Move a corner to separate them.'},
  'airtight-step': {
    title: 'Airtight layer steps here',
    hint: "Two build-ups meet in line and their airtight layers don't line up.",
  },
  'collapse-unresolved': {
    title: "Short walls couldn't be resolved",
    hint: 'This is a solver bug. Moving a corner may clear it.',
  },
};

/** What a warning says to the user: a title and what to do about it. */
export function flagCopy(f: Flag): FlagCopy {
  if (f.kind === 'overlap' && f.wallIds.length === 1) {
    return {title: "This wall's layers overlap", hint: 'Move its corners further apart.'};
  }
  return FLAG_COPY[f.kind];
}

/**
 * The plan's materials in the order a drawing key reads them: exterior to interior. Each is placed
 * by the innermost zone it fills, because a partition has plasterboard on its outer face too.
 */
export function legendMaterials(plan: Plan): MaterialId[] {
  const zone = new Map<MaterialId, number>();
  for (const w of plan.walls.values()) {
    for (const l of getBuildUp(w.buildUp).layers) {
      const z = ZONES.indexOf(l.fn);
      zone.set(l.material, Math.max(zone.get(l.material) ?? z, z));
    }
  }
  return [...zone.keys()].sort((a, b) => zone.get(a)! - zone.get(b)!);
}

type SectionKey = 'selection' | 'legend' | 'flags';

/** The bottom panel: the selection's properties, the material key and the warnings list. */
export class Panel {
  private state: PanelState | null = null;
  private readonly sections: Record<SectionKey, HTMLElement>;
  private readonly lastHtml = new Map<SectionKey, string>();

  constructor(
    el: HTMLElement,
    private readonly actions: PanelActions,
  ) {
    el.innerHTML = `
      <section class="selection" aria-label="Selection"></section>
      <section class="legend" aria-label="Materials"></section>
      <section class="flags" aria-label="Warnings"></section>`;
    // The three sections come from the markup just above.
    this.sections = {
      selection: el.querySelector<HTMLElement>('.selection')!,
      legend: el.querySelector<HTMLElement>('.legend')!,
      flags: el.querySelector<HTMLElement>('.flags')!,
    };
    el.addEventListener('click', e => this.onClick(e));
    el.addEventListener('change', e => this.onChange(e));
    el.addEventListener('mouseover', e => this.onHover(e));
    el.addEventListener('mouseleave', () => this.actions.highlight([]));
  }

  /**
   * Called on every solve, including each drag frame, so a section is only rebuilt when its
   * markup changes: an open dropdown or a hovered row isn't torn down under the pointer.
   */
  render(state: PanelState): void {
    this.state = state;
    this.set('selection', selectionHtml(state));
    this.set('legend', legendHtml(state));
    this.set('flags', flagsHtml(state.sol.flags));
  }

  private set(k: SectionKey, html: string): void {
    // Compared with what was last set, not innerHTML, which the browser re-serialises.
    if (this.lastHtml.get(k) !== html) {
      this.lastHtml.set(k, html);
      this.sections[k].innerHTML = html;
    }
  }

  private onClick(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    const s = this.state;
    if (!t || !s) {
      return;
    }
    const id = Number(t.dataset.id);
    if (t.dataset.act === 'flip') {
      this.actions.flip(id);
    } else if (t.dataset.act === 'swap') {
      this.actions.swap(id);
    } else if (t.dataset.act === 'flag') {
      this.actions.selectFlag(s.sol.flags[id]);
    } else if (t.dataset.act === 'show3d') {
      this.actions.showIn3d();
    } else if (t.dataset.act === 'delete') {
      this.actions.deleteWall();
    }
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.dataset.act === 'buildUp') {
      this.actions.setBuildUp(Number(t.dataset.id), t.value);
    } else if (t.dataset.act === 'material') {
      this.actions.showMaterial(t.dataset.id as MaterialId, (t as HTMLInputElement).checked);
    }
  }

  private onHover(e: Event): void {
    const hl = (e.target as HTMLElement).closest<HTMLElement>('[data-hl]')?.dataset.hl;
    this.actions.highlight(hl ? parseRefs(hl) : []);
  }
}

function parseRefs(s: string): SelectionRef[] {
  return s.split(' ').map(r => {
    const [kind, id] = r.split(':');
    return {kind: kind as SelectionRef['kind'], id: Number(id)};
  });
}

function selectionHtml(s: PanelState): string {
  const sel = s.selection;
  if (sel?.kind === 'wall' && s.plan.walls.has(sel.id)) {
    const w = s.plan.walls.get(sel.id)!;
    const length = dist(nodePos(s.plan, w.a), nodePos(s.plan, w.b)) / 1000;
    const options = BUILDUPS.map(
      b =>
        `<option value="${b.id}"${b.id === w.buildUp ? ' selected' : ''}>${esc(b.name)}</option>`,
    ).join('');
    return `<div class="controls">
      <h3>Wall ${w.id} <span class="dim">${length.toFixed(2)} m</span></h3>
      <label class="field"><span>Build-up</span>
        <select data-act="buildUp" data-id="${w.id}">${options}</select></label>
      <div class="actions">
        <button data-act="flip" data-id="${w.id}" title="Swap which side is the exterior">Flip inside and outside</button>
        <button data-act="show3d" title="Frame this wall in the 3D view">Show in 3D</button>
        <button class="danger" data-act="delete" title="Delete this wall (Delete key). Undo brings it back.">Delete wall</button>
      </div>
      <div class="corners">
        ${cornerHtml(s, w.a, 'Start corner', w.id)}
        ${cornerHtml(s, w.b, 'End corner', w.id)}
      </div></div>
      ${detailHtml(w.buildUp, 'This wall')}`;
  }
  if (sel?.kind === 'node' && s.plan.nodes.has(sel.id)) {
    const n = incidentWalls(s.plan, sel.id).length;
    const title = n === 1 ? 'Free end' : n === 2 ? 'Corner' : `Junction of ${n} walls`;
    return `<h3>${title}</h3>
      <div class="corners">${cornerHtml(s, sel.id, 'Runs through', null)}</div>
      <div class="actions"><button data-act="show3d" title="Frame this corner in the 3D view">Show in 3D</button></div>`;
  }
  if (s.tool === 'draw') {
    return `<div class="controls"><h3>Drawing walls</h3>
      <p>Click to place each corner. Press Esc to finish the run.</p>
      <p class="dim">New walls use the build-up chosen in the toolbar. Undo takes back the last wall.</p></div>
      ${detailHtml(s.newWallBuildUp, 'New walls')}`;
  }
  return `<div class="controls"><h3>Nothing selected</h3>
    <ul class="tips">
      <li>Drag a corner to reshape the house. The layers re-join in 3D as you drag.</li>
      <li>Click a wall to change its build-up, flip it or delete it.</li>
      <li>Click a corner to choose which wall runs through.</li>
    </ul></div>
    ${detailHtml(s.newWallBuildUp, 'New walls')}`;
}

/** One end of a wall, or a selected node: which wall runs through, or why nothing does. */
function cornerHtml(s: PanelState, node: NodeId, label: string, wallId: WallId | null): string {
  const walls = incidentWalls(s.plan, node);
  const row = (body: string) =>
    `<div class="corner" data-hl="node:${node}"><span class="label">${label}</span>${body}</div>`;
  if (walls.length === 1) {
    return wallId === null ? '' : row('<span class="dim">Free end</span>');
  }
  if (walls.length > 2) {
    return row(
      `<span class="dim">${walls.length} walls meet. The solver decides which run through.</span>`,
    );
  }
  const junction = s.sol.junctions.get(node);
  const primary = junction?.primary;
  if (primary === undefined) {
    const f = junction?.flags[0];
    const why = f ? `${flagCopy(f).title}. ${flagCopy(f).hint}` : 'Not joined here.';
    return row(`<span class="dim">${esc(why)}</span>`);
  }
  // Two buttons, one pressed: pressing the other swaps which wall runs through.
  const ordered = wallId !== null && walls[0].id !== wallId ? [walls[1], walls[0]] : walls;
  const buttons = ordered.map(w => {
    const on = w.id === primary;
    const name = w.id === wallId ? 'This wall' : `Wall ${w.id}`;
    const act = on ? 'disabled' : `data-act="swap" data-id="${node}"`;
    return `<button class="seg${on ? ' on' : ''}" aria-pressed="${on}" data-hl="wall:${w.id}" ${act}>${name}</button>`;
  });
  const caption = wallId === null ? '' : '<span class="dim">runs through</span>';
  return row(`${caption}<span class="segmented">${buttons.join('')}</span>`);
}

function legendHtml(s: PanelState): string {
  const rows = legendMaterials(s.plan)
    .map(id => {
      const m = MATERIALS[id];
      const shown = !s.hiddenMaterials.has(id);
      return `<label class="key" title="Show or hide ${esc(m.name)} in 3D">
        <input type="checkbox" data-act="material" data-id="${id}"${shown ? ' checked' : ''} />
        ${swatch(m.color, m.hatch)}<span>${esc(m.name)}</span></label>`;
    })
    .join('');
  return `<h3>Materials <span class="dim">exterior to interior</span></h3><div class="keys">${rows}</div>`;
}

const SWATCH_W = 26;
const SWATCH_H = 14;

/** A small sample of the material as the section shows it: its colour and its hatch. */
function swatch(color: number, hatch: HatchKind): string {
  const bg = `#${color.toString(16).padStart(6, '0')}`;
  const ink = inkOf(color);
  return `<svg class="swatch" width="${SWATCH_W}" height="${SWATCH_H}" viewBox="0 0 ${SWATCH_W} ${SWATCH_H}" aria-hidden="true"><rect width="${SWATCH_W}" height="${SWATCH_H}" fill="${bg}"/>${hatchMarks(hatch, ink, SWATCH_W, SWATCH_H)}</svg>`;
}

/** The section ink for a material: 30% of its colour, as the cut-face shader draws it. */
function inkOf(color: number): string {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  return `rgb(${Math.round(r * 0.3)},${Math.round(g * 0.3)},${Math.round(b * 0.3)})`;
}

/** Hatch marks filling a w × h box; drawn past its edges, so the caller clips. */
function hatchMarks(hatch: HatchKind, ink: string, w: number, h: number): string {
  const lines = (slope: number) => {
    let d = '';
    for (let x = -h * 2; x < w + h; x += 4) {
      d += `M${x} ${h}L${(x + h / slope).toFixed(2)} 0`;
    }
    return d;
  };
  const stroke = (d: string) => `<path d="${d}" stroke="${ink}" stroke-width="0.8" fill="none"/>`;
  const dot = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="0.8" fill="${ink}"/>`;
  switch (hatch) {
    case 'diagonal':
      return stroke(lines(1));
    case 'diagonal-steep':
      return stroke(lines(Math.sqrt(3)));
    case 'cross':
      return stroke(lines(1) + lines(-1));
    case 'zigzag': {
      let d = '';
      for (let y = 5; y < h + 3; y += 6) {
        d += `M0 ${y}`;
        for (let x = 3; x <= w; x += 3) {
          d += `L${x} ${(x / 3) % 2 ? y - 2.5 : y}`;
        }
      }
      return stroke(d);
    }
    case 'dots': {
      let out = '';
      for (let x = 2.5; x < w; x += 5) {
        for (let y = 2.5; y < h; y += 5) {
          out += dot(x, y);
        }
      }
      return out;
    }
    case 'stipple': {
      // The swatch's eight dots, repeated to fill the box.
      const tile = [
        [3, 3],
        [9, 7],
        [15, 2],
        [21, 10],
        [5, 11],
        [12, 12],
        [18, 5],
        [24, 3],
      ];
      let out = '';
      for (let ox = 0; ox < w; ox += SWATCH_W) {
        for (let oy = 0; oy < h; oy += SWATCH_H) {
          out += tile.map(([x, y]) => dot(ox + x, oy + y)).join('');
        }
      }
      return out;
    }
    default:
      // 'solid': membranes are a flat colour.
      return '';
  }
}

export interface Band {
  y: number;
  h: number;
}

/**
 * Bands for layers stacked top to bottom in a given height: each gets the minimum, and the rest of
 * the height is shared in proportion to thickness, so thick layers read thick and membranes still show.
 */
export function detailBands(thicknesses: number[], height: number, min: number): Band[] {
  const total = thicknesses.reduce((a, t) => a + t, 0);
  const spare = Math.max(0, height - min * thicknesses.length);
  let y = 0;
  return thicknesses.map(t => {
    const band = {y, h: min + (total > 0 ? (spare * t) / total : 0)};
    y += band.h;
    return band;
  });
}

/**
 * Label positions near their wanted centres, in order, at least gap apart and at least gap / 2 from
 * either end of the height: pushed down past any label above, then up from the bottom if they overflow.
 */
export function spreadLabels(centres: number[], gap: number, height: number): number[] {
  const ys: number[] = [];
  centres.forEach((c, i) => {
    ys.push(Math.max(c, i ? ys[i - 1] + gap : gap / 2));
  });
  for (let i = ys.length - 1; i >= 0; i--) {
    ys[i] = Math.min(ys[i], i === ys.length - 1 ? height - gap / 2 : ys[i + 1] - gap);
  }
  return ys;
}

const DETAIL_W = 270;
const DETAIL_BAND_W = 46;
const DETAIL_H = 136;
const DETAIL_MIN_BAND = 3;
const DETAIL_LABEL_GAP = 15;
const DETAIL_PAD = 16;
/** Membranes are drawn 2 mm thick only so they show; their thickness is not a dimension. */
const MEMBRANE_FNS = new Set(['weather', 'airtight']);

/** The build-up as a construction detail: layers from outside to inside, each named and dimensioned. */
function detailHtml(buildUpId: string, caption: string): string {
  const bu = getBuildUp(buildUpId);
  const bands = detailBands(
    bu.layers.map(l => l.thickness),
    DETAIL_H,
    DETAIL_MIN_BAND,
  );
  const ys = spreadLabels(
    bands.map(b => b.y + b.h / 2),
    DETAIL_LABEL_GAP,
    DETAIL_H,
  );
  const top = DETAIL_PAD;
  const x1 = DETAIL_BAND_W;
  const xLabel = x1 + 30;
  let svg = '';
  bu.layers.forEach((l, i) => {
    const m = MATERIALS[l.material];
    const b = bands[i];
    const fill = `#${m.color.toString(16).padStart(6, '0')}`;
    svg += `<svg x="0" y="${(top + b.y).toFixed(2)}" width="${x1}" height="${b.h.toFixed(2)}"><rect width="${x1}" height="${b.h.toFixed(2)}" fill="${fill}"/>${hatchMarks(m.hatch, inkOf(m.color), x1, b.h)}</svg>`;
    const yc = top + b.y + b.h / 2;
    const yl = top + ys[i];
    svg += `<path class="leader" d="M${x1 - 6} ${yc.toFixed(2)}H${x1 + 8}L${xLabel - 6} ${yl.toFixed(2)}H${xLabel - 2}"/>`;
    svg += `<circle class="leader-dot" cx="${x1 - 6}" cy="${yc.toFixed(2)}" r="1.6"/>`;
    svg += `<text class="layer-name" x="${xLabel}" y="${yl.toFixed(2)}">${esc(l.name)}</text>`;
    if (!MEMBRANE_FNS.has(l.fn)) {
      svg += `<text class="layer-mm" x="${DETAIL_W}" y="${yl.toFixed(2)}">${formatMm(l.thickness)}</text>`;
    }
  });
  // Outline the whole build-up like a cut wall: heavier than the layer joints.
  svg += `<rect class="cut" x="0.5" y="${top}" width="${x1 - 1}" height="${DETAIL_H}"/>`;
  svg += `<text class="side" x="0" y="${top - 5}">Outside</text>`;
  svg += `<text class="side" x="0" y="${top + DETAIL_H + 12}">Inside</text>`;
  const total = bu.layers.filter(l => !MEMBRANE_FNS.has(l.fn)).reduce((a, l) => a + l.thickness, 0);
  return `<figure class="detail" aria-label="${esc(bu.name)} build-up, outside to inside">
    <figcaption><span class="dim">${esc(caption)}</span> <b class="detail-name">${esc(bu.name)}</b> <span class="total">${formatMm(total)} mm</span></figcaption>
    <svg viewBox="0 0 ${DETAIL_W} ${DETAIL_H + DETAIL_PAD * 2}" width="${DETAIL_W}" height="${DETAIL_H + DETAIL_PAD * 2}" aria-hidden="true">${svg}</svg>
  </figure>`;
}

function formatMm(mm: number): string {
  return Number.isInteger(mm) ? String(mm) : mm.toFixed(1);
}

function flagsHtml(flags: Flag[]): string {
  if (!flags.length) {
    return '<h3>Warnings</h3><p class="dim">No problems found.</p>';
  }
  const rows = flags
    .map((f, i) => {
      const c = flagCopy(f);
      const hl = f.wallIds.length
        ? ` data-hl="${f.wallIds.map(id => `wall:${id}`).join(' ')}"`
        : '';
      // The walls' names tell apart two warnings of the same kind.
      const names = f.wallIds.map(id => `wall ${id}`).join(', ');
      return `<li><button class="flag ${f.severity}" data-act="flag" data-id="${i}"${hl}>
        <b>${esc(c.title)}${names ? ` <span class="dim">${names}</span>` : ''}</b><span>${esc(c.hint)}</span></button></li>`;
    })
    .join('');
  return `<h3>Warnings <span class="count">${flags.length}</span></h3><ul>${rows}</ul>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!);
}
