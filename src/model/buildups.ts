import {type BuildUp, type HatchKind, type MaterialId, ZONES} from './types';

export const MATERIALS: Record<MaterialId, {name: string; color: number; hatch: HatchKind}> = {
  larch: {name: 'Larch cladding', color: 0xc8955a, hatch: 'diagonal-steep'},
  render: {name: 'Render', color: 0xe9e4d8, hatch: 'stipple'},
  battens: {name: 'Battens / cavity', color: 0xa9825a, hatch: 'diagonal'},
  'membrane-breather': {name: 'Breather membrane', color: 0x3c6e9e, hatch: 'solid'},
  osb: {name: 'OSB', color: 0xd9b36c, hatch: 'cross'},
  woodfibre: {name: 'Woodfibre board', color: 0x8f6d4a, hatch: 'cross'},
  'mineral-wool-stud': {name: 'Studs + mineral wool', color: 0xe6cf6e, hatch: 'zigzag'},
  'membrane-airtight': {name: 'Airtight membrane', color: 0xc0392b, hatch: 'solid'},
  plasterboard: {name: 'Plasterboard', color: 0xf2f2ee, hatch: 'dots'},
};

// Membranes are modelled 2 mm thick so they are visible on screen. Real membranes are
// well under 1 mm; this is a display compromise, not a construction claim.
const MEMBRANE = 2;

const TF140_LARCH: BuildUp = {
  id: 'tf140-larch',
  name: 'TF-140 larch',
  reference: 'structure-outer',
  layers: [
    {fn: 'ext-finish', thickness: 20, material: 'larch', name: 'Larch cladding'},
    {fn: 'ext-cavity', thickness: 25, material: 'battens', name: 'Battens / cavity'},
    {fn: 'weather', thickness: MEMBRANE, material: 'membrane-breather', name: 'Breather membrane'},
    {fn: 'sheathing', thickness: 9, material: 'osb', name: 'OSB'},
    {fn: 'structure', thickness: 140, material: 'mineral-wool-stud', name: 'Studs + mineral wool'},
    {fn: 'airtight', thickness: MEMBRANE, material: 'membrane-airtight', name: 'Airtight membrane'},
    {fn: 'service', thickness: 25, material: 'battens', name: 'Service void'},
    {fn: 'int-finish', thickness: 12.5, material: 'plasterboard', name: 'Plasterboard'},
  ],
};

const TF200_LARCH: BuildUp = {
  ...TF140_LARCH,
  id: 'tf200-larch',
  name: 'TF-200 larch',
  layers: TF140_LARCH.layers.map(l => (l.fn === 'structure' ? {...l, thickness: 200} : l)),
};

const TF140_RENDER: BuildUp = {
  id: 'tf140-render',
  name: 'TF-140 render',
  reference: 'structure-outer',
  layers: [
    {fn: 'ext-finish', thickness: 10, material: 'render', name: 'Render'},
    {fn: 'sheathing', thickness: 60, material: 'woodfibre', name: 'Woodfibre board'},
    {fn: 'structure', thickness: 140, material: 'mineral-wool-stud', name: 'Studs + mineral wool'},
    {fn: 'airtight', thickness: MEMBRANE, material: 'membrane-airtight', name: 'Airtight membrane'},
    {fn: 'service', thickness: 25, material: 'battens', name: 'Service void'},
    {fn: 'int-finish', thickness: 12.5, material: 'plasterboard', name: 'Plasterboard'},
  ],
};

const PARTITION_89: BuildUp = {
  id: 'partition-89',
  name: 'Partition 89',
  reference: 'structure-centre',
  layers: [
    {fn: 'ext-finish', thickness: 12.5, material: 'plasterboard', name: 'Plasterboard'},
    {fn: 'structure', thickness: 89, material: 'mineral-wool-stud', name: 'Studs'},
    {fn: 'int-finish', thickness: 12.5, material: 'plasterboard', name: 'Plasterboard'},
  ],
};

export const BUILDUPS: BuildUp[] = [TF140_LARCH, TF200_LARCH, TF140_RENDER, PARTITION_89];

export function getBuildUp(id: string): BuildUp {
  const b = BUILDUPS.find(x => x.id === id);
  if (!b) {
    throw new Error(`unknown build-up: ${id}`);
  }
  return b;
}

export function validateBuildUp(b: BuildUp): string[] {
  const errors: string[] = [];
  let prev = -1;
  for (const l of b.layers) {
    const i = ZONES.indexOf(l.fn);
    if (i <= prev) {
      errors.push(`${b.id}: layer "${l.name}" (${l.fn}) is out of order or repeated`);
    }
    prev = Math.max(prev, i);
    if (!(l.thickness > 0)) {
      errors.push(`${b.id}: layer "${l.name}" has non-positive thickness`);
    }
  }
  return errors;
}

export function isExternal(b: BuildUp): boolean {
  return b.layers.some(l => l.fn === 'weather' || l.fn === 'sheathing');
}

export function isSymmetric(b: BuildUp): boolean {
  if (b.reference !== 'structure-centre') {
    return false;
  }
  if (
    !b.layers.every(l => l.fn === 'ext-finish' || l.fn === 'structure' || l.fn === 'int-finish')
  ) {
    return false;
  }
  const ext = b.layers.find(l => l.fn === 'ext-finish');
  const int = b.layers.find(l => l.fn === 'int-finish');
  if (!ext && !int) {
    return true;
  }
  return !!ext && !!int && ext.material === int.material && ext.thickness === int.thickness;
}
