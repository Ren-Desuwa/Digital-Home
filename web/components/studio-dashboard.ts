import { catalog, floorName, footprint, levelOf, surfaces, tileKey, type Plan } from '../builder/model';

// Home Studio plans use a 1 m grid; the household 3D view works in centimetres.
const CELL = 100;
// Low walls, like the original dashboard's cutaway walls, so every room stays visible from any angle.
export const WALL_HEIGHT = 90;
const WALL_THICKNESS = 8;
const furnitureHeight: Record<string, number> = { sofa: 75, chair: 80, table: 45, dining: 75, bed: 55, cabinet: 160, counter: 90, plant: 70, rug: 2 };
const wallColor = { wall: '#f2ece1', window: '#cfdfe0', 'tall-window': '#cfdfe0' } as const;

export type StudioFloor = { x: number; z: number; size: number; color: string; roomId: string; label: string };
export type StudioBox = { x: number; y: number; z: number; w: number; h: number; d: number; color: string; id: string; roomId: string; label: string; rug?: boolean };
export type StudioRoomLabel = { id: string; name: string; x: number; z: number; area: number };
export type StudioGeometry = { floors: StudioFloor[]; boxes: StudioBox[]; labels: StudioRoomLabel[] };

/**
 * Turn a saved Home Studio plan into the floors, boxes and room labels the household dashboard draws.
 * Doors are drawn as gaps. Walls are owned by a room on one side so clicking them selects that room.
 */
const surfaceColors: Record<string, string> = Object.fromEntries(surfaces.map(s => [s.id, s.color]));

/** The floor a room is drawn on: the lowest floor with any of its tiles, or the ground floor. */
export function roomLevel(plan: Plan, roomId: string) {
  const levels = plan.tiles.filter(t => t.room === roomId).map(levelOf);
  return levels.length ? Math.min(...levels) : 0;
}
/** Which floors a room spans, by name, for the room summary in multi-floor homes. */
export function roomFloors(plan: Plan, roomId: string) {
  const levels = [...new Set(plan.tiles.filter(t => t.room === roomId).map(levelOf))].sort();
  return levels.map(l => plan.floors?.[l]?.name || floorName(l));
}

/** One floor of the plan (multi-floor homes are drawn a floor at a time), with levels stripped. */
function oneFloor(plan: Plan, level: number): Plan {
  const on = <T extends { level?: number }>(items: T[]) => items.filter(i => levelOf(i) === level).map(({ level: _level, ...rest }) => rest as T);
  return { ...plan, tiles: on(plan.tiles), walls: on(plan.walls), furniture: on(plan.furniture) };
}

export function studioGeometry(full: Plan, level = 0): StudioGeometry {
  const plan = oneFloor(full, level);
  const roomName = new Map(plan.rooms.map(r => [r.id, r.name]));
  const owner = new Map(plan.tiles.map(t => [tileKey(t), t.room]));
  const floors: StudioFloor[] = plan.tiles.map(t => ({ x: t.x * CELL, z: t.z * CELL, size: CELL, color: surfaceColors[t.surface] || '#e6decd', roomId: t.room, label: roomName.get(t.room) || 'Room' }));
  const boxes: StudioBox[] = [];
  for (const wall of plan.walls) {
    if (wall.kind === 'door') continue;
    const roomId = wall.axis === 'h'
      ? owner.get(tileKey({ x: wall.x, z: wall.z })) || owner.get(tileKey({ x: wall.x, z: wall.z - 1 }))
      : owner.get(tileKey({ x: wall.x, z: wall.z })) || owner.get(tileKey({ x: wall.x - 1, z: wall.z }));
    if (!roomId) continue;
    const half = WALL_THICKNESS / 2;
    const label = `${wall.kind === 'wall' ? 'Wall' : 'Window'} of ${roomName.get(roomId) || 'room'}`;
    boxes.push(wall.axis === 'h'
      ? { x: wall.x * CELL, y: 0, z: wall.z * CELL - half, w: CELL, h: WALL_HEIGHT, d: WALL_THICKNESS, color: wallColor[wall.kind], id: roomId, roomId, label }
      : { x: wall.x * CELL - half, y: 0, z: wall.z * CELL, w: WALL_THICKNESS, h: WALL_HEIGHT, d: CELL, color: wallColor[wall.kind], id: roomId, roomId, label });
  }
  for (const item of plan.furniture) {
    const roomId = owner.get(tileKey(item));
    if (!roomId) continue;
    const { w, d } = footprint(item);
    const spec = catalog[item.kind];
    // Inset each piece a little so neighbouring pieces read as separate objects.
    const inset = item.kind === 'rug' ? 4 : 8;
    boxes.push({ x: item.x * CELL + inset, y: item.kind === 'rug' ? 1 : 0, z: item.z * CELL + inset, w: w * CELL - inset * 2, h: furnitureHeight[item.kind] ?? 60, d: d * CELL - inset * 2, color: item.color, id: item.id, roomId, label: `${spec.name} in ${roomName.get(roomId) || 'room'}`, rug: item.kind === 'rug' || undefined });
    if (item.kind === 'plant') boxes.push({ x: item.x * CELL + 18, y: 70, z: item.z * CELL + 18, w: CELL - 36, h: 45, d: CELL - 36, color: '#6c916f', id: item.id, roomId, label: `${spec.name} in ${roomName.get(roomId) || 'room'}` });
  }
  const labels: StudioRoomLabel[] = plan.rooms.flatMap(room => {
    const tiles = plan.tiles.filter(t => t.room === room.id);
    if (!tiles.length) return [];
    const x = tiles.reduce((n, t) => n + t.x + .5, 0) / tiles.length * CELL;
    const z = tiles.reduce((n, t) => n + t.z + .5, 0) / tiles.length * CELL;
    return [{ id: room.id, name: room.name, x, z, area: tiles.length }];
  });
  return { floors, boxes, labels };
}

/**
 * The saved Studio plan the dashboard should draw, or null when the household hasn't saved one
 * (or saved one with no floor yet), in which case the dashboard keeps the rectangular layout.
 */
export function savedStudioPlan(data: { studioPlan?: unknown }): Plan | null {
  const p = data.studioPlan as Plan | undefined;
  return p && [1, 2].includes(p.schema as number) && Array.isArray(p.tiles) && p.tiles.length > 0 && Array.isArray(p.rooms) && p.rooms.length > 0 && Array.isArray(p.walls) && Array.isArray(p.furniture) ? p : null;
}
