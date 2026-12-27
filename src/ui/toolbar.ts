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
}

const TEMPLATE = `
<div class="group">
  <button data-tool="select" class="on" title="Select and drag (V)">Select</button>
  <button data-tool="draw" title="Draw walls; Escape ends the chain (D)">Draw</button>
  <select data-k="buildUp" title="Build-up for new walls"></select>
  <label><input type="checkbox" data-k="grid" checked /> Grid</label>
</div>
<div class="group">
  <label>Peel ext <input type="range" data-k="extPeel" min="0" max="8" value="0" /></label>
  <label>Peel int <input type="range" data-k="intPeel" min="0" max="8" value="0" /></label>
  <label>Explode <input type="range" data-k="explode" min="0" max="300" step="10" value="0" /></label>
</div>
<div class="group">
  <label><input type="checkbox" data-k="section" /> Section</label>
  <label>Offset <input type="range" data-k="offset" min="-8000" max="8000" step="50" value="0" disabled /></label>
  <label>Azimuth <input type="range" data-k="azimuth" min="0" max="360" value="0" disabled /></label>
  <label>Tilt <input type="range" data-k="tilt" min="0" max="90" value="0" disabled /></label>
  <button data-act="throughWall" title="Vertical section across the selected wall">Through wall</button>
  <button data-act="planCut" title="Horizontal cut at 1200 mm">Plan cut</button>
</div>
<div class="group end">
  <button data-act="reset">Reset sample</button>
</div>
`;

/** The toolbar's controls. It holds no state of its own beyond what the inputs show. */
export class Toolbar {
  constructor(
    private readonly el: HTMLElement,
    private readonly actions: ToolbarActions,
  ) {
    el.innerHTML = TEMPLATE;
    const buildUp = this.input('buildUp') as unknown as HTMLSelectElement;
    for (const b of BUILDUPS) {
      buildUp.add(new Option(b.name, b.id));
    }
    el.addEventListener('click', e => this.onClick(e));
    el.addEventListener('input', e => this.onInput(e));
  }

  setTool(t: 'select' | 'draw'): void {
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      b.classList.toggle('on', b.dataset.tool === t);
    }
  }

  /** Show section parameters chosen elsewhere (a preset), turning the section on. */
  setSection(p: SectionParams): void {
    this.input('section').checked = true;
    this.input('offset').value = String(Math.round(p.offset));
    this.input('azimuth').value = String(Math.round(p.azimuthDeg));
    this.input('tilt').value = String(Math.round(p.tiltDeg));
    this.enableSection(true);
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
      this.enableSection(on);
      this.actions.section(
        on
          ? {offset: this.num('offset'), azimuthDeg: this.num('azimuth'), tiltDeg: this.num('tilt')}
          : null,
      );
    }
  }

  private enableSection(on: boolean): void {
    for (const k of ['offset', 'azimuth', 'tilt']) {
      this.input(k).disabled = !on;
    }
  }

  private input(k: string): HTMLInputElement {
    // Every key passed here is a data-k in TEMPLATE.
    return this.el.querySelector<HTMLInputElement>(`[data-k="${k}"]`)!;
  }

  private num(k: string): number {
    return Number(this.input(k).value);
  }
}
