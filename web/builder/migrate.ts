import { SIZE, catalog, emptyPlan, footprint, placementError, surfaces, tileKey, validatePlan, wallKey, type Furnishing, type Kind, type Plan, type Tile, type Wall } from './model';

// The original household layout (lib/home-plan.mjs): rectangular rooms measured in centimetres
// on a 30 × 30 m site, with furniture positioned relative to its room.
export type RoomsLayoutRoom = { id: string; name: string; x: number; z: number; width: number; depth: number; height: number; color: string };
export type RoomsLayoutItem = { id: string; roomId: string; kind: string; x: number; z: number; rotation: number };
export type RoomsLayout = { rooms: RoomsLayoutRoom[]; furniture: RoomsLayoutItem[] };
export type Migration = { plan: Plan; notes: string[] };

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function nearestSurface(color: string) {
  const target = rgb(color);
  const distance = (hex: string) => rgb(hex).reduce((sum, v, i) => sum + (v - target[i]) ** 2, 0);
  return surfaces.reduce((best, s) => distance(s.color) < distance(best.color) ? s : best, surfaces[0]).id;
}
const cells = (from: number, length: number) => {
  const start = Math.round(from / 100), end = Math.max(start + 1, Math.round((from + length) / 100));
  return Array.from({ length: end - start }, (_, i) => start + i);
};

/**
 * Convert a saved rectangular-room layout into a Studio grid layout. Room identifiers are kept so
 * chore routines linked to a room stay linked. Anything that cannot be represented on the 20 × 20 m
 * grid is left out and described in `notes`; the original layout itself is never modified.
 */
export function fromRoomsLayout(layout: RoomsLayout, name = 'Our home'): Migration {
  const notes: string[] = [];
  const rooms = layout.rooms.slice(0, 30).map(r => ({ id: r.id, name: r.name }));
  const owner = new Map<string, string>();
  const tiles: Tile[] = [];
  for (const room of layout.rooms) {
    let placed = 0, clipped = 0;
    for (const x of cells(room.x, room.width)) for (const z of cells(room.z, room.depth)) {
      const key = tileKey({ x, z });
      if (x < 0 || z < 0 || x >= SIZE || z >= SIZE || owner.has(key)) { clipped++; continue; }
      owner.set(key, room.id); tiles.push({ x, z, surface: nearestSurface(room.color), room: room.id }); placed++;
    }
    if (!placed) notes.push(`${room.name} is outside the 20 × 20 m Studio plot, so it has no floor yet. Its chore links are kept.`);
    else if (clipped) notes.push(`Part of ${room.name} was outside the Studio plot or overlapped after rounding to whole metres and was trimmed.`);
  }
  // Wall every tile edge that borders empty ground or a different room. Doors are not inferred.
  const walls = new Map<string, Wall>();
  const add = (wall: Wall) => walls.set(wallKey(wall), wall);
  for (const t of tiles) {
    const roomAt = (x: number, z: number) => owner.get(tileKey({ x, z }));
    if (roomAt(t.x, t.z - 1) !== t.room) add({ x: t.x, z: t.z, axis: 'h', kind: 'wall' });
    if (roomAt(t.x, t.z + 1) !== t.room) add({ x: t.x, z: t.z + 1, axis: 'h', kind: 'wall' });
    if (roomAt(t.x - 1, t.z) !== t.room) add({ x: t.x, z: t.z, axis: 'v', kind: 'wall' });
    if (roomAt(t.x + 1, t.z) !== t.room) add({ x: t.x + 1, z: t.z, axis: 'v', kind: 'wall' });
  }
  const plan: Plan = { ...emptyPlan(), name: name.trim().slice(0, 70) || 'Our home', tiles, walls: [...walls.values()], furniture: [], rooms: rooms.length ? rooms : [{ id: 'living', name: 'Living room' }] };
  for (const item of layout.furniture.slice(0, 150)) {
    const room = layout.rooms.find(r => r.id === item.roomId);
    const label = Object.hasOwn(catalog, item.kind) ? catalog[item.kind as Kind].name : item.kind;
    if (!room || !Object.hasOwn(catalog, item.kind)) { notes.push(`${label} could not be matched to the Studio catalog and was left out.`); continue; }
    const kind = item.kind as Kind;
    // Round to the nearest metre, then nudge the piece back inside its room when the
    // Studio catalog's whole-metre footprint would overhang the room's edge.
    const { w, d } = footprint({ kind, rotation: item.rotation });
    const xs = cells(room.x, room.width), zs = cells(room.z, room.depth);
    const clamp = (v: number, range: number[], size: number) => Math.max(range[0], Math.min(v, range[range.length - 1] + 1 - size));
    const piece: Furnishing = { id: item.id, kind, x: clamp(Math.round((room.x + item.x) / 100), xs, w), z: clamp(Math.round((room.z + item.z) / 100), zs, d), rotation: item.rotation, color: catalog[kind].color };
    if (piece.x < 0 || piece.z < 0 || piece.x >= SIZE || piece.z >= SIZE || placementError(plan, piece)) { notes.push(`${label} in ${room.name} didn't fit on the Studio grid and was left out.`); continue; }
    plan.furniture.push(piece);
  }
  return { plan: validatePlan(plan), notes };
}
