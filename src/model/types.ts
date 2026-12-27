/** Layer functions, ordered exterior → interior. The index in ZONES is the zone index. */
export type LayerFn =
  | 'ext-finish' // cladding, render, or partition lining on side A
  | 'ext-cavity' // battens / ventilated cavity
  | 'weather' // breather membrane
  | 'sheathing' // OSB, woodfibre board
  | 'structure' // studs + insulation (one solid per wall)
  | 'airtight' // vapour control / airtight membrane
  | 'service' // service void battens
  | 'int-finish'; // plasterboard

export const ZONES: readonly LayerFn[] = [
  'ext-finish',
  'ext-cavity',
  'weather',
  'sheathing',
  'structure',
  'airtight',
  'service',
  'int-finish',
];
export const STRUCTURE_ZONE = 4;

export type MaterialId =
  | 'larch'
  | 'render'
  | 'battens'
  | 'membrane-breather'
  | 'osb'
  | 'woodfibre'
  | 'mineral-wool-stud'
  | 'membrane-airtight'
  | 'plasterboard';

export type HatchKind =
  'diagonal' | 'diagonal-steep' | 'cross' | 'zigzag' | 'dots' | 'stipple' | 'solid';

export interface Layer {
  fn: LayerFn;
  thickness: number;
  material: MaterialId;
  name: string;
}

export interface BuildUp {
  id: string;
  name: string;
  /** Exterior → interior, strictly increasing fn, at most one layer per fn. */
  layers: Layer[];
  /** Which line sits on the wall's location line. */
  reference: 'structure-outer' | 'structure-centre';
}

export type NodeId = number;
export type WallId = number;

export interface Node {
  id: NodeId;
  x: number;
  y: number;
}

/** Exterior side is to the RIGHT of a→b when flip is false. */
export interface Wall {
  id: WallId;
  a: NodeId;
  b: NodeId;
  buildUp: string;
  flip: boolean;
}

export interface Plan {
  nodes: Map<NodeId, Node>;
  walls: Map<WallId, Wall>;
  /** Per-node choice of which wall's structure runs through at a corner. */
  primaryOverride: Map<NodeId, WallId>;
  wallHeight: number;
  /** Shared id counter for nodes and walls. */
  nextId: number;
}
