import {BUILDUPS} from '../model/buildups';
import type {SectionParams} from '../render3d/convert';

export interface ToolbarActions {
  tool(t: 'select' | 'draw'): void;
  grid(on: boolean): void;
  drawBuildUp(id: string): void;
  peel(ext: number, int: number): void;
  explode(mm: number): void;
  section(params: SectionParams | null): void;
  sectionThroughWall(): void;
  planCut(): void;
  resetSample(): void;
  undo(): void;
  redo(): void;
}

function icon(d: string): string {
  return `<svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${d}"/></svg>`;
}
const ICON_SELECT = icon('M4 2.5v10.5l3-3 2 4.5 1.8-.8-2-4.4h4.2z');
const ICON_DRAW = icon('M2.5 13.5l1-3.5 7.5-7.5 2.5 2.5-7.5 7.5zM9.5 4l2.5 2.5');
const ICON_UNDO = icon('M5.5 3.5l-3 3 3 3M2.5 6.5h7a4 4 0 010 8h-3');
const ICON_REDO = icon('M10.5 3.5l3 3-3 3M13.5 6.5h-7a4 4 0 000 8h3');

/** The mark: a wall cut through, its layers in their own colours. */
const LOGO = `<svg class="logo" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
  <rect x="1" y="1" width="3" height="18" fill="#c8955a"/><rect x="4.5" y="1" width="1.5" height="18" fill="#3c6e9e"/>
  <rect x="6.5" y="1" width="8" height="18" fill="#e6cf6e"/><rect x="15" y="1" width="1.5" height="18" fill="#c0392b"/>
  <rect x="17" y="1" width="2" height="18" fill="#f2f2ee"/></svg>`;

// Each bar sits over the view it changes: plan tools over the plan, layer controls over the model.
const BARS = `
<div class="bar plan-bar">
  <span class="brand">${LOGO}<strong class="wordmark">Build-up</strong></span>
  <div class="segmented tools" role="group" aria-label="Tool">
    <button data-tool="select" class="seg on" aria-pressed="true" title="Select and move">${ICON_SELECT}Select<kbd>V</kbd></button>
    <button data-tool="draw" class="seg" aria-pressed="false" title="Draw walls. Esc finishes the run.">${ICON_DRAW}Draw<kbd>D</kbd></button>
  </div>
  <div class="history">
    <button class="icon-btn" data-act="undo" aria-label="Undo" title="Undo (⌘Z or Ctrl+Z)" disabled>${ICON_UNDO}</button>
    <button class="icon-btn" data-act="redo" aria-label="Redo" title="Redo (⇧⌘Z or Ctrl+Y)" disabled>${ICON_REDO}</button>
  </div>
  <label class="group">New walls <select data-k="buildUp"></select></label>
  <label class="group check"><input type="checkbox" data-k="grid" checked /> Snap to grid</label>
  <button class="end ghost" data-act="reset" title="Replace the current plan with the sample house. Undo brings your plan back.">Load sample house</button>
</div>
<div class="bar model-bar">
  <label class="group">Peel outside <input type="range" data-k="extPeel" min="0" max="8" value="0" />
    <output data-o="extPeel"></output></label>
  <label class="group">Peel inside <input type="range" data-k="intPeel" min="0" max="8" value="0" />
    <output data-o="intPeel"></output></label>
  <label class="group">Explode <input type="range" data-k="explode" min="0" max="300" step="10" value="0" />
    <output data-o="explode"></output></label>
</div>
`;

const SECTION_CARD = `
<label class="card-title check"><input type="checkbox" data-k="section" /> Section cut</label>
<div class="presets">
  <button data-act="throughWall">Across selected wall</button>
  <button data-act="planCut" title="A horizontal cut 1.2 m above the floor">Plan cut at 1.2 m</button>
</div>
<div class="params" hidden>
  <label>Position <input type="range" data-k="offset" min="-8000" max="8000" step="50" value="0" />
    <output data-o="offset"></output></label>
  <label>Rotate <input type="range" data-k="azimuth" min="0" max="360" value="0" />
    <output data-o="azimuth"></output></label>
  <label>Tilt <input type="range" data-k="tilt" min="0" max="90" value="0" />
    <output data-o="tilt"></output></label>
</div>
`;

/** The toolbar and the section card. They hold no state beyond what their inputs show. */
export class Toolbar {
  constructor(
    private readonly el: HTMLElement,
    private readonly card: HTMLElement,
    private readonly actions: ToolbarActions,
  ) {
    el.innerHTML = BARS;
    card.innerHTML = SECTION_CARD;
    const buildUp = this.input('buildUp') as unknown as HTMLSelectElement;
    for (const b of BUILDUPS) {
      buildUp.add(new Option(b.name, b.id));
    }
    for (const root of [el, card]) {
      root.addEventListener('click', e => this.onClick(e));
      root.addEventListener('input', e => this.onInput(e));
    }
    this.showValues();
    this.setWallSelected(false);
  }

  setTool(t: 'select' | 'draw'): void {
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      b.classList.toggle('on', b.dataset.tool === t);
      b.setAttribute('aria-pressed', String(b.dataset.tool === t));
    }
  }

  setHistory(canUndo: boolean, canRedo: boolean): void {
    this.el.querySelector<HTMLButtonElement>('[data-act="undo"]')!.disabled = !canUndo;
    this.el.querySelector<HTMLButtonElement>('[data-act="redo"]')!.disabled = !canRedo;
  }

  /** "Across selected wall" needs a wall to cut across. */
  setWallSelected(on: boolean): void {
    const b = this.card.querySelector<HTMLButtonElement>('[data-act="throughWall"]')!;
    b.disabled = !on;
    b.title = on ? 'A vertical cut square across the selected wall' : 'Select a wall first';
  }

  /** Show section parameters chosen elsewhere (a preset), turning the section on. */
  setSection(p: SectionParams): void {
    this.input('section').checked = true;
    this.input('offset').value = String(Math.round(p.offset));
    this.input('azimuth').value = String(Math.round(p.azimuthDeg));
    this.input('tilt').value = String(Math.round(p.tiltDeg));
    this.showSection(true);
    this.showValues();
  }

  private onClick(e: Event): void {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) {
      return;
    }
    if (b.dataset.tool === 'select' || b.dataset.tool === 'draw') {
      this.setTool(b.dataset.tool);
      this.actions.tool(b.dataset.tool);
    } else if (b.dataset.act === 'throughWall') {
      this.actions.sectionThroughWall();
    } else if (b.dataset.act === 'planCut') {
      this.actions.planCut();
    } else if (b.dataset.act === 'reset') {
      this.actions.resetSample();
    } else if (b.dataset.act === 'undo') {
      this.actions.undo();
    } else if (b.dataset.act === 'redo') {
      this.actions.redo();
    }
  }

  private onInput(e: Event): void {
    const k = (e.target as HTMLElement).dataset.k;
    if (k === 'buildUp') {
      this.actions.drawBuildUp((e.target as HTMLSelectElement).value);
    } else if (k === 'grid') {
      this.actions.grid(this.input('grid').checked);
    } else if (k === 'extPeel' || k === 'intPeel') {
      this.actions.peel(this.num('extPeel'), this.num('intPeel'));
    } else if (k === 'explode') {
      this.actions.explode(this.num('explode'));
    } else if (k === 'section' || k === 'offset' || k === 'azimuth' || k === 'tilt') {
      const on = this.input('section').checked;
      this.showSection(on);
      this.actions.section(
        on
          ? {offset: this.num('offset'), azimuthDeg: this.num('azimuth'), tiltDeg: this.num('tilt')}
          : null,
      );
    }
    this.showValues();
  }

  private showSection(on: boolean): void {
    this.card.querySelector<HTMLElement>('.params')!.hidden = !on;
    this.card.classList.toggle('on', on);
  }

  /** Every slider's readout, in the units the user thinks in. */
  private showValues(): void {
    const layers = (n: number) => (n === 0 ? 'none' : n === 1 ? '1 layer' : `${n} layers`);
    this.output('extPeel', layers(this.num('extPeel')));
    this.output('intPeel', layers(this.num('intPeel')));
    this.output('explode', this.num('explode') ? `${this.num('explode')} mm` : 'off');
    this.output('offset', `${(this.num('offset') / 1000).toFixed(2)} m`);
    this.output('azimuth', `${this.num('azimuth')}°`);
    this.output('tilt', `${this.num('tilt')}°`);
  }

  private output(k: string, text: string): void {
    // Every key passed here is a data-o in BARS or SECTION_CARD.
    this.find<HTMLOutputElement>(`[data-o="${k}"]`).value = text;
  }

  private input(k: string): HTMLInputElement {
    // Every key passed here is a data-k in BARS or SECTION_CARD.
    return this.find<HTMLInputElement>(`[data-k="${k}"]`);
  }

  private find<T extends HTMLElement>(sel: string): T {
    return (this.el.querySelector<T>(sel) ?? this.card.querySelector<T>(sel))!;
  }

  private num(k: string): number {
    return Number(this.input(k).value);
  }
}
