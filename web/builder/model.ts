export const SIZE = 20;
export const STORAGE_KEY = 'digital-home-studio-v1';
export const surfaces = [
  { id: 'oak', label: 'Honey oak', color: '#c7aa81' },
  { id: 'stone', label: 'Warm stone', color: '#e6decd' },
  { id: 'sage', label: 'Soft sage', color: '#aeb9a2' },
  { id: 'clay', label: 'Terracotta', color: '#ce9d85' },
  { id: 'chalk', label: 'Chalk white', color: '#f0eadd' },
];
export const catalog = {
  sofa: { name: 'Sunday sofa', category: 'Living', w: 3, d: 1, color: '#819581', icon: 'sofa' },
  chair: { name: 'Lounge chair', category: 'Living', w: 1, d: 1, color: '#c89970', icon: 'armchair' },
  table: { name: 'Coffee table', category: 'Living', w: 2, d: 1, color: '#ad825c', icon: 'table' },
  dining: { name: 'Dining table', category: 'Kitchen', w: 2, d: 2, color: '#b9916d', icon: 'table' },
  bed: { name: 'Cloud bed', category: 'Bedroom', w: 2, d: 3, color: '#b4a7b8', icon: 'bed' },
  cabinet: { name: 'Oak cabinet', category: 'Bedroom', w: 2, d: 1, color: '#b5906b', icon: 'cabinet' },
  counter: { name: 'Kitchen counter', category: 'Kitchen', w: 2, d: 1, color: '#c3b599', icon: 'cooking' },
  plant: { name: 'Happy plant', category: 'Decor', w: 1, d: 1, color: '#708b61', icon: 'plant' },
  rug: { name: 'Woven rug', category: 'Decor', w: 3, d: 2, color: '#d4b59a', icon: 'rug' },
};
export type Kind = keyof typeof catalog;
// Schema 2 adds floors, stairs and a roof. Every tile, wall and piece sits on a floor level (0 = ground).
// Schema 1 layouts (one flat floor) still load: validatePlan upgrades them with everything on level 0.
export const MAX_FLOORS = 4;
/** Height from one floor's surface to the next, in metres. Walls are 2.35 m plus their base. */
export const LEVEL_HEIGHT = 2.6;
/** Straight stairs are 1 m wide and climb one floor over 3 m. */
export const STAIR_SIZE = { w: 1, d: 3 };
export const roofColors = [
  { id: '#b5654a', label: 'Clay tile' },
  { id: '#5f6b73', label: 'Slate' },
  { id: '#7b8a5f', label: 'Moss' },
  { id: '#cdb68f', label: 'Thatch' },
  { id: '#efe8da', label: 'Lime white' },
];
export const roofStyles = ['none', 'flat', 'gable', 'hip'] as const;
export type RoofStyle = typeof roofStyles[number];
export type Roof = { style: RoofStyle; color: string; ridge: 'auto' | 'x' | 'z' };
export type WallKind = 'wall' | 'door' | 'window' | 'tall-window';
export const wallKinds: WallKind[] = ['wall', 'door', 'window', 'tall-window'];
export type Tile = { x: number; z: number; surface: string; room: string; level?: number };
export type Wall = { x: number; z: number; axis: 'h' | 'v'; kind: WallKind; level?: number };
export type Furnishing = { id: string; kind: Kind; x: number; z: number; rotation: number; color: string; level?: number };
/** Stairs start on `level` and arrive on `level + 1`, climbing away from (x, z) in the rotation's direction. */
export type Stair = { id: string; x: number; z: number; rotation: number; level: number };
export type Floor = { level: number; name: string };
export type Room = { id: string; name: string };
export type Plan = { schema: 2; name: string; floors: Floor[]; tiles: Tile[]; walls: Wall[]; furniture: Furnishing[]; stairs: Stair[]; rooms: Room[]; roof: Roof };
export type Hit = { x: number; z: number; edge: Wall; itemId?: string; stairId?: string; level?: number };
export const levelOf = (p: { level?: number }) => p.level ?? 0;
const suffix = (level: number) => level ? `,${level}` : '';
// Ground-floor keys keep their schema 1 form so existing links and tests stay stable.
export const tileKey = (p: { x: number; z: number; level?: number }) => `${p.x},${p.z}${suffix(levelOf(p))}`;
export const wallKey = (p: Wall) => `${p.axis},${p.x},${p.z}${suffix(levelOf(p))}`;
export const floorName = (level: number) => ['Ground floor', 'Second floor', 'Third floor', 'Fourth floor'][level] || `Floor ${level + 1}`;
export function footprint(f: Pick<Furnishing, 'kind' | 'rotation'>) {
  const { w, d } = catalog[f.kind];
  return f.rotation % 180 === 0 ? { w, d } : { w: d, d: w };
}
/** The way a staircase climbs, as a unit step on the grid: rotation 0 climbs toward +z. */
export function stairDirection(rotation: number) {
  return ({ 0: { dx: 0, dz: 1 }, 90: { dx: -1, dz: 0 }, 180: { dx: 0, dz: -1 }, 270: { dx: 1, dz: 0 } } as Record<number, { dx: number; dz: number }>)[rotation] || { dx: 0, dz: 1 };
}
export function stairFootprint(s: Pick<Stair, 'rotation'>) {
  return s.rotation % 180 === 0 ? { w: STAIR_SIZE.w, d: STAIR_SIZE.d } : { w: STAIR_SIZE.d, d: STAIR_SIZE.w };
}
/** Tiles covered by a footprint, as tile keys on one level. */
function cellsOf(x: number, z: number, w: number, d: number, level: number) {
  const out: string[] = [];
  for (let i = x; i < x + w; i++) for (let j = z; j < z + d; j++) out.push(tileKey({ x: i, z: j, level }));
  return out;
}
const overlaps = (a: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }) => a.x < b.x + b.w && a.x + a.w > b.x && a.z < b.z + b.d && a.z + a.d > b.z;
const wallCrosses = (plan: Plan, level: number, r: { x: number; z: number; w: number; d: number }) => plan.walls.some(wall => levelOf(wall) === level && (wall.axis === 'h'
  ? wall.z > r.z && wall.z < r.z + r.d && wall.x < r.x + r.w && wall.x + 1 > r.x
  : wall.x > r.x && wall.x < r.x + r.w && wall.z < r.z + r.d && wall.z + 1 > r.z));
/** Stairs and the open stairwell they climb through, as footprints on each level they touch. */
function stairAreas(plan: Plan, level: number) {
  return (plan.stairs || []).filter(s => s.level === level || s.level + 1 === level).map(s => ({ id: s.id, x: s.x, z: s.z, ...stairFootprint(s) }));
}
export function placementError(plan: Plan, item: Furnishing): string {
  const { w, d } = footprint(item);
  const level = levelOf(item);
  const keys = new Set(plan.tiles.map(tileKey));
  for (const key of cellsOf(item.x, item.z, w, d, level)) if (!keys.has(key)) return 'Place the whole piece on a floor.';
  if (item.kind !== 'rug' && plan.furniture.some(other => {
    if (other.id === item.id || other.kind === 'rug' || levelOf(other) !== level) return false;
    return overlaps({ x: item.x, z: item.z, w, d }, { x: other.x, z: other.z, ...footprint(other) });
  })) return 'Another piece is in the way.';
  if (stairAreas(plan, level).some(s => overlaps({ x: item.x, z: item.z, w, d }, s))) return 'The stairs are in the way.';
  if (wallCrosses(plan, level, { x: item.x, z: item.z, w, d })) return 'A wall crosses this piece.';
  return '';
}
/** Why a staircase can't go here, or '' when it fits. The floor above must already be open over it. */
export function stairError(plan: Plan, stair: Stair): string {
  const { w, d } = stairFootprint(stair);
  if (!Number.isInteger(stair.level) || stair.level < 0 || stair.level + 1 >= plan.floors.length) return 'Add a floor above before placing stairs.';
  if (stair.x < 0 || stair.z < 0 || stair.x + w > SIZE || stair.z + d > SIZE) return 'Keep the whole staircase on the plot.';
  const keys = new Set(plan.tiles.map(tileKey));
  if (cellsOf(stair.x, stair.z, w, d, stair.level).some(k => !keys.has(k))) return 'Stairs need a floor under all three steps.';
  if (cellsOf(stair.x, stair.z, w, d, stair.level + 1).some(k => keys.has(k))) return 'Open the floor above the stairs first.';
  const area = { x: stair.x, z: stair.z, w, d };
  if (plan.furniture.some(f => levelOf(f) === stair.level && overlaps(area, { x: f.x, z: f.z, ...footprint(f) }))) return 'Move the furniture off this spot first.';
  for (const level of [stair.level, stair.level + 1]) if (stairAreas(plan, level).some(s => s.id !== stair.id && overlaps(area, s))) return 'Another staircase is in the way.';
  if (wallCrosses(plan, stair.level, area)) return 'A wall crosses these stairs.';
  return '';
}
/**
 * Place (or move) a staircase. The floor above is opened over it so the stairs can come through;
 * walls left without a floor beside them go too. Refuses when furniture upstairs would lose its floor.
 */
export function placeStairs(plan: Plan, stair: Stair): { plan: Plan; error: string } {
  const { w, d } = stairFootprint(stair);
  const hole = new Set(cellsOf(stair.x, stair.z, w, d, stair.level + 1));
  const tiles = plan.tiles.filter(t => !hole.has(tileKey(t)));
  const opened: Plan = { ...plan, tiles, stairs: plan.stairs.filter(s => s.id !== stair.id) };
  opened.walls = plan.walls.filter(wall => edgeOnFloor(opened, wall));
  if (plan.furniture.some(f => levelOf(f) === stair.level + 1 && placementError(opened, f))) return { plan, error: 'Move the furniture upstairs off this spot first.' };
  const error = stairError(opened, stair);
  if (error) return { plan, error };
  return { plan: { ...opened, stairs: [...opened.stairs, stair] }, error: '' };
}
export function edgeOnFloor(plan: Plan, edge: Wall) {
  const level = levelOf(edge);
  return plan.tiles.some(t => levelOf(t) === level && (edge.axis === 'h' ? t.x === edge.x && (t.z === edge.z || t.z + 1 === edge.z) : t.z === edge.z && (t.x === edge.x || t.x + 1 === edge.x)));
}
/** Stairs from the floor below that come up through this tile, if any. */
export function stairwellAt(plan: Plan, level: number, x: number, z: number) {
  return (plan.stairs || []).find(s => s.level + 1 === level && overlaps({ x, z, w: 1, d: 1 }, { x: s.x, z: s.z, ...stairFootprint(s) }));
}
export function stairAt(plan: Plan, level: number, x: number, z: number) {
  return (plan.stairs || []).find(s => s.level === level && overlaps({ x, z, w: 1, d: 1 }, { x: s.x, z: s.z, ...stairFootprint(s) }));
}
/** Add the next floor up, empty. */
export function addFloor(plan: Plan): Plan {
  if (plan.floors.length >= MAX_FLOORS) return plan;
  const level = plan.floors.length;
  return { ...plan, floors: [...plan.floors, { level, name: floorName(level) }] };
}
/** Remove the top floor with everything on it, and the stairs that led up to it. */
export function removeTopFloor(plan: Plan): Plan {
  if (plan.floors.length <= 1) return plan;
  const top = plan.floors.length - 1;
  return { ...plan, floors: plan.floors.slice(0, -1), tiles: plan.tiles.filter(t => levelOf(t) !== top), walls: plan.walls.filter(w => levelOf(w) !== top), furniture: plan.furniture.filter(f => levelOf(f) !== top), stairs: plan.stairs.filter(s => s.level + 1 < top) };
}
export function floorIsEmpty(plan: Plan, level: number) {
  return !plan.tiles.some(t => levelOf(t) === level) && !plan.walls.some(w => levelOf(w) === level) && !plan.furniture.some(f => levelOf(f) === level);
}
export const defaultRoof = (): Roof => ({ style: 'none', color: roofColors[0].id, ridge: 'auto' });
export function edgeAt(x: number, z: number, level = 0): Wall {
  const fx = Math.floor(x), fz = Math.floor(z), dx = x - fx, dz = z - fz;
  return Math.min(dx, 1 - dx) < Math.min(dz, 1 - dz)
    ? { x: Math.round(x), z: fz, axis: 'v', kind: 'wall', level }
    : { x: fx, z: Math.round(z), axis: 'h', kind: 'wall', level };
}
export function emptyPlan(): Plan {
  return { schema: 2, name: 'Our little home', floors: [{ level: 0, name: floorName(0) }], tiles: [], walls: [], furniture: [], stairs: [], rooms: [{ id: 'living', name: 'Living room' }], roof: defaultRoof() };
}
export function starterPlan(): Plan {
  const plan = emptyPlan();
  plan.roof = { style: 'gable', color: roofColors[0].id, ridge: 'auto' };
  plan.rooms.push({ id: 'kitchen', name: 'Kitchen' }, { id: 'bedroom', name: 'Bedroom' }, { id: 'bathroom', name: 'Bathroom' });
  for (let x = 4; x < 14; x++) for (let z = 5; z < 14; z++) plan.tiles.push({ x, z, surface: z < 10 ? (x < 10 ? 'oak' : 'stone') : (x < 10 ? 'oak' : 'sage'), room: z < 10 ? (x < 10 ? 'living' : 'kitchen') : (x < 10 ? 'bedroom' : 'bathroom') });
  const wall = (x: number, z: number, axis: Wall['axis'], kind: Wall['kind'] = 'wall') => plan.walls.push({ x, z, axis, kind });
  for (let x = 4; x < 14; x++) { wall(x, 5, 'h', [6, 7, 11, 12].includes(x) ? 'window' : 'wall'); wall(x, 14, 'h', x === 8 ? 'door' : [5, 6, 11].includes(x) ? 'window' : 'wall'); wall(x, 10, 'h', [8, 12].includes(x) ? 'door' : 'wall'); }
  for (let z = 5; z < 14; z++) { wall(4, z, 'v', [7, 8, 11].includes(z) ? 'window' : 'wall'); wall(14, z, 'v', [7, 11, 12].includes(z) ? 'window' : 'wall'); wall(10, z, 'v', [8, 12].includes(z) ? 'door' : 'wall'); }
  const add = (kind: Kind, x: number, z: number, rotation = 0) => plan.furniture.push({ id: `starter-${plan.furniture.length}`, kind, x, z, rotation, color: catalog[kind].color });
  add('rug', 6, 7); add('sofa', 5, 6); add('table', 6, 8); add('chair', 8, 9); add('plant', 4, 9);
  add('counter', 11, 5); add('dining', 11, 7); add('plant', 13, 9);
  add('bed', 5, 11); add('cabinet', 7, 10); add('plant', 9, 13); add('cabinet', 11, 10); add('plant', 13, 13);
  return plan;
}
export const MAX_FURNITURE = 300;
export const MAX_STAIRS = 24;
export function validatePlan(input: unknown): Plan {
  const p = input as Omit<Plan, 'schema'> & { schema: number };
  const check = (valid: boolean, message: string) => { if (!valid) throw new Error(message); };
  const integer = (n: number, max = SIZE - 1) => Number.isInteger(n) && n >= 0 && n <= max;
  const color = (s: string) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
  const id = (s: string) => typeof s === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(s);
  check(!!p && (p.schema === 1 || p.schema === 2) && typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 70, 'This is not a supported Digital Home layout.');
  // Schema 1 is a single ground floor with no stairs and no roof; upgrade it in place of rejecting it.
  const legacy = p.schema === 1;
  const floors = legacy ? [{ level: 0, name: floorName(0) }] : p.floors;
  check(Array.isArray(floors) && floors.length >= 1 && floors.length <= MAX_FLOORS && floors.every((f, i) => f && f.level === i && typeof f.name === 'string' && f.name.trim().length > 0 && f.name.length <= 40), 'Invalid floor list.');
  const levelIn = (item: { level?: unknown }) => legacy ? 0 : item.level === undefined ? 0 : item.level as number;
  const onFloor = (item: { level?: unknown }) => integer(levelIn(item), floors.length - 1);
  check(Array.isArray(p.rooms) && p.rooms.length > 0 && p.rooms.length <= 30 && p.rooms.every(r => r && id(r.id) && typeof r.name === 'string' && r.name.trim().length > 0 && r.name.length <= 60), 'Invalid room list.');
  check(new Set(p.rooms.map(r => r.id)).size === p.rooms.length, 'Duplicate room identifiers.');
  check(Array.isArray(p.tiles) && p.tiles.length <= SIZE * SIZE * floors.length && p.tiles.every(t => t && integer(t.x) && integer(t.z) && onFloor(t) && surfaces.some(s => s.id === t.surface) && p.rooms.some(r => r.id === t.room)), 'Invalid floor tiles.');
  check(Array.isArray(p.walls) && p.walls.length <= 840 * floors.length && p.walls.every(w => w && ['h', 'v'].includes(w.axis) && integer(w.x, w.axis === 'v' ? SIZE : SIZE - 1) && integer(w.z, w.axis === 'h' ? SIZE : SIZE - 1) && onFloor(w) && wallKinds.includes(w.kind)), 'Invalid wall placement.');
  check(Array.isArray(p.furniture) && p.furniture.length <= MAX_FURNITURE && p.furniture.every(f => f && id(f.id) && Object.hasOwn(catalog, f.kind) && integer(f.x) && integer(f.z) && onFloor(f) && [0, 90, 180, 270].includes(f.rotation) && color(f.color)), 'Invalid furniture.');
  const stairs = legacy ? [] : p.stairs;
  check(Array.isArray(stairs) && stairs.length <= MAX_STAIRS && stairs.every(s => s && id(s.id) && integer(s.x) && integer(s.z) && integer(s.level, MAX_FLOORS - 1) && [0, 90, 180, 270].includes(s.rotation)), 'Invalid stairs.');
  const roof = legacy ? defaultRoof() : p.roof;
  check(!!roof && roofStyles.includes(roof.style) && color(roof.color) && ['auto', 'x', 'z'].includes(roof.ridge), 'Invalid roof.');
  // Ground-floor items leave `level` out, which keeps single-floor layouts the same size and shape as before.
  const up = (item: { level?: unknown }) => levelIn(item) ? { level: levelIn(item) } : {};
  // Strip unknown properties before accepting an imported or persisted document.
  const out: Plan = {
    schema: 2, name: p.name.trim(),
    floors: floors.map(({ level, name }) => ({ level, name: name.trim() })),
    rooms: p.rooms.map(({ id, name }) => ({ id, name: name.trim() })),
    tiles: p.tiles.map(t => ({ x: t.x, z: t.z, surface: t.surface, room: t.room, ...up(t) })),
    walls: p.walls.map(w => ({ x: w.x, z: w.z, axis: w.axis, kind: w.kind, ...up(w) })),
    furniture: p.furniture.map(f => ({ id: f.id, kind: f.kind, x: f.x, z: f.z, rotation: f.rotation, color: f.color, ...up(f) })),
    stairs: stairs.map(({ id, x, z, rotation, level }) => ({ id, x, z, rotation, level })),
    roof: { style: roof.style, color: roof.color, ridge: roof.ridge },
  };
  check(new Set(out.tiles.map(tileKey)).size === out.tiles.length, 'Duplicate floor tiles.');
  check(out.walls.every(w => edgeOnFloor(out, w)), 'Invalid wall placement.');
  check(new Set(out.walls.map(wallKey)).size === out.walls.length, 'Duplicate wall edges.');
  check(new Set(out.furniture.map(f => f.id)).size === out.furniture.length, 'Duplicate furniture identifiers.');
  check(new Set(out.stairs.map(s => s.id)).size === out.stairs.length, 'Duplicate stair identifiers.');
  for (const stair of out.stairs) check(!stairError(out, stair), stairError(out, stair));
  for (const item of out.furniture) check(!placementError(out, item), placementError(out, item));
  return out;
}
