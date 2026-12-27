import { SIZE, footprint, placementError, type Furnishing, type Plan } from './model';

// Direct furniture dragging. Pure helpers so the 3D scene and the 2D plan snap identically.
export type Grab = { id: string; dx: number; dz: number };
export type DragTarget = { x: number; z: number };

/** Remember which tile of the piece was grabbed, so the piece does not jump to the pointer. */
export function grabPiece(item: Furnishing, tile: DragTarget): Grab {
  const { w, d } = footprint(item);
  return { id: item.id, dx: Math.max(0, Math.min(w - 1, tile.x - item.x)), dz: Math.max(0, Math.min(d - 1, tile.z - item.z)) };
}

/** Snap the dragged piece to whole tiles and keep its footprint on the 20 × 20 plot. */
export function dragTarget(item: Furnishing, grab: Grab, tile: DragTarget): DragTarget {
  const { w, d } = footprint(item);
  return { x: Math.max(0, Math.min(SIZE - w, tile.x - grab.dx)), z: Math.max(0, Math.min(SIZE - d, tile.z - grab.dz)) };
}

/** The plan after dropping a piece, or the existing placement rule that blocks it. */
export function dropPiece(plan: Plan, id: string, target: DragTarget): { plan: Plan; error: string; moved: boolean } {
  const item = plan.furniture.find(f => f.id === id);
  if (!item) return { plan, error: 'That piece is no longer in this home.', moved: false };
  if (item.x === target.x && item.z === target.z) return { plan, error: '', moved: false };
  const next = { ...item, x: target.x, z: target.z };
  const error = placementError(plan, next);
  if (error) return { plan, error, moved: false };
  return { plan: { ...plan, furniture: plan.furniture.map(f => f.id === id ? next : f) }, error: '', moved: true };
}

/** Arrow-key nudging for the selected piece, using the same snap and collision rules as dragging. */
export function nudgePiece(plan: Plan, id: string, dx: number, dz: number) {
  const item = plan.furniture.find(f => f.id === id);
  if (!item) return { plan, error: '', moved: false };
  const { w, d } = footprint(item);
  const x = item.x + dx, z = item.z + dz;
  if (x < 0 || z < 0 || x > SIZE - w || z > SIZE - d) return { plan, error: 'That would leave the plot.', moved: false };
  return dropPiece(plan, id, { x, z });
}
