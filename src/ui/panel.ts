import {dist} from '../geom2d/vec';
import {BUILDUPS, MATERIALS, getBuildUp} from '../model/buildups';
import {incidentWalls, nodePos} from '../model/plan';
import type {MaterialId, NodeId, Plan, WallId} from '../model/types';
import type {SelectionRef} from '../plan/controller';
import type {Flag, Solution} from '../solver/types';

export interface PanelActions {
  setBuildUp(wallId: WallId, buildUp: string): void;
  flip(wallId: WallId): void;
  swap(nodeId: NodeId): void;
  showMaterial(id: MaterialId, visible: boolean): void;
  selectFlag(flag: Flag): void;
}

export interface PanelState {
  plan: Plan;
  sol: Solution;
  selection: SelectionRef | null;
  hiddenMaterials: Set<MaterialId>;
}

/** The bottom panel: the selection's properties, the material legend and the warnings list. */
export class Panel {
  private state: PanelState | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly actions: PanelActions,
  ) {
    el.addEventListener('click', e => this.onClick(e));
    el.addEventListener('change', e => this.onChange(e));
  }

  render(state: PanelState): void {
    this.state = state;
    this.el.innerHTML = `
      <section class="selection">${selectionHtml(state)}</section>
      <section class="legend"><h3>Materials</h3>${legendHtml(state)}</section>
      <section class="flags"><h3>Warnings</h3>${flagsHtml(state.sol.flags)}</section>`;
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
    const ends = [
      ['Start', w.a],
      ['End', w.b],
    ] as const;
    return `<h3>Wall ${w.id} <span class="dim">${length.toFixed(2)} m</span></h3>
      <label>Build-up <select data-act="buildUp" data-id="${w.id}">${options}</select></label>
      <button data-act="flip" data-id="${w.id}" title="Swap which side is the exterior">Flip</button>
      ${ends.map(([name, node]) => cornerHtml(s, node, name, w.id)).join('')}`;
  }
  if (sel?.kind === 'node' && s.plan.nodes.has(sel.id)) {
    return `<h3>Node ${sel.id}</h3>${cornerHtml(s, sel.id, 'Corner', null)}`;
  }
  return '<h3>Nothing selected</h3><p class="dim">Click a wall or a node in the plan.</p>';
}

/** At a two-wall corner, which wall runs through, and a button to swap it. */
function cornerHtml(s: PanelState, node: NodeId, name: string, wallId: WallId | null): string {
  const primary = s.sol.junctions.get(node)?.primary;
  if (incidentWalls(s.plan, node).length !== 2 || primary === undefined) {
    return '';
  }
  const who =
    wallId === null ? `wall ${primary}` : primary === wallId ? 'this wall' : `wall ${primary}`;
  return `<p>${name}: ${who} runs through
    <button data-act="swap" data-id="${node}">Swap</button></p>`;
}

function legendHtml(s: PanelState): string {
  const used = new Set<MaterialId>();
  for (const w of s.plan.walls.values()) {
    for (const l of getBuildUp(w.buildUp).layers) {
      used.add(l.material);
    }
  }
  return [...used]
    .map(id => {
      const m = MATERIALS[id];
      const colour = `#${m.color.toString(16).padStart(6, '0')}`;
      const checked = s.hiddenMaterials.has(id) ? '' : ' checked';
      return `<label class="swatch"><input type="checkbox" data-act="material" data-id="${id}"${checked} />
        <i style="background:${colour}"></i>${esc(m.name)}</label>`;
    })
    .join('');
}

function flagsHtml(flags: Flag[]): string {
  if (!flags.length) {
    return '<p class="dim">No warnings.</p>';
  }
  return `<ul>${flags
    .map(
      (f, i) =>
        `<li data-act="flag" data-id="${i}" class="${f.severity}">${esc(f.message)}
          <span class="dim">${f.wallIds.map(id => `wall ${id}`).join(', ')}</span></li>`,
    )
    .join('')}</ul>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!);
}
