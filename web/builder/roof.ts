import { levelOf, stairFootprint, type Plan, type Roof } from './model';

// Roofs are worked out from the plan, not drawn by hand: every floor area with nothing built above it
// gets the household's roof style. Pure geometry so it can be tested without a browser.
/** Roof rise per metre of run (about 27°), and the tallest a roof may get. */
export const ROOF_PITCH = .5;
export const ROOF_MAX = 3;
/** Corner heights go (x, z), (x + 1, z), (x + 1, z + 1), (x, z + 1); `center` is the middle of the tile. */
export type RoofTile = { x: number; z: number; corners: [number, number, number, number]; center: number };
/** A vertical face that closes a gable end, from the wall top up to the roof line. */
export type RoofEdge = { x1: number; z1: number; x2: number; z2: number; h1: number; h2: number };
export type RoofSection = { level: number; ridge: 'x' | 'z'; tiles: RoofTile[]; edges: RoofEdge[] };
type Cell = { x: number; z: number };
const key = (x: number, z: number) => `${x},${z}`;

/** Cells on a level that are floor or an open stairwell coming up from below. */
function occupied(plan: Plan, level: number) {
  const cells = new Set(plan.tiles.filter(t => levelOf(t) === level).map(t => key(t.x, t.z)));
  for (const s of plan.stairs) if (s.level + 1 === level) {
    const { w, d } = stairFootprint(s);
    for (let x = s.x; x < s.x + w; x++) for (let z = s.z; z < s.z + d; z++) cells.add(key(x, z));
  }
  return cells;
}

/** Floor areas on each level that are open to the sky, split into connected pieces. */
export function roofAreas(plan: Plan) {
  const areas: { level: number; cells: Cell[] }[] = [];
  for (let level = 0; level < plan.floors.length; level++) {
    const above = occupied(plan, level + 1);
    const open = new Set([...occupied(plan, level)].filter(k => !above.has(k)));
    const seen = new Set<string>();
    for (const start of [...open].sort()) {
      if (seen.has(start)) continue;
      const cells: Cell[] = [], queue = [start]; seen.add(start);
      while (queue.length) {
        const [x, z] = queue.pop()!.split(',').map(Number); cells.push({ x, z });
        for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
          const k = key(nx, nz); if (open.has(k) && !seen.has(k)) { seen.add(k); queue.push(k); }
        }
      }
      areas.push({ level, cells });
    }
  }
  return areas;
}

const rise = (run: number) => Math.min(run * ROOF_PITCH, ROOF_MAX);

/** Sloped roof surfaces for gable and hip roofs. Flat and no roof return no sections. */
export function roofSections(plan: Plan, roof: Roof = plan.roof): RoofSection[] {
  if (roof.style !== 'gable' && roof.style !== 'hip') return [];
  return roofAreas(plan).map(({ level, cells }) => {
    const inside = new Set(cells.map(c => key(c.x, c.z)));
    const has = (x: number, z: number) => inside.has(key(x, z));
    const xs = cells.map(c => c.x), zs = cells.map(c => c.z);
    const width = Math.max(...xs) - Math.min(...xs) + 1, depth = Math.max(...zs) - Math.min(...zs) + 1;
    // Auto runs the ridge along the longer side, so the roof stays low.
    const ridge: 'x' | 'z' = roof.ridge === 'auto' ? (width >= depth ? 'x' : 'z') : roof.ridge;
    const run = new Map<string, number>();
    if (roof.style === 'hip') {
      // Distance in tiles to the nearest edge of the area, by a breadth-first walk inward.
      let frontier = cells.filter(c => !has(c.x + 1, c.z) || !has(c.x - 1, c.z) || !has(c.x, c.z + 1) || !has(c.x, c.z - 1));
      for (const c of frontier) run.set(key(c.x, c.z), 1);
      for (let step = 2; frontier.length; step++) {
        const next: Cell[] = [];
        for (const c of frontier) for (const [nx, nz] of [[c.x + 1, c.z], [c.x - 1, c.z], [c.x, c.z + 1], [c.x, c.z - 1]]) {
          const k = key(nx, nz); if (has(nx, nz) && !run.has(k)) { run.set(k, step); next.push({ x: nx, z: nz }); }
        }
        frontier = next;
      }
    } else {
      // Gable: distance to the eave measured across the ridge only, so the ends stay vertical.
      for (const c of cells) {
        const [dx, dz] = ridge === 'x' ? [0, 1] : [1, 0];
        let back = 1, forward = 1;
        while (has(c.x - dx * back, c.z - dz * back)) back++;
        while (has(c.x + dx * forward, c.z + dz * forward)) forward++;
        run.set(key(c.x, c.z), Math.min(back, forward));
      }
    }
    const runAt = (x: number, z: number) => run.get(key(x, z)) || 0;
    const corner = (cx: number, cz: number) => {
      if (roof.style === 'hip') {
        const around = [[cx - 1, cz - 1], [cx, cz - 1], [cx - 1, cz], [cx, cz]];
        return around.every(([x, z]) => has(x, z)) ? rise(Math.min(...around.map(([x, z]) => runAt(x, z)))) : 0;
      }
      // Along the ridge a corner may sit at the end of the area (a gable end); across it, a missing tile is an eave.
      const values: number[] = [];
      for (const lane of ridge === 'x' ? [cx - 1, cx] : [cz - 1, cz]) {
        const [a, b] = ridge === 'x' ? [[lane, cz - 1], [lane, cz]] : [[cx - 1, lane], [cx, lane]];
        const inA = has(a[0], a[1]), inB = has(b[0], b[1]);
        if (inA && inB) values.push(Math.min(runAt(a[0], a[1]), runAt(b[0], b[1]))); else if (inA || inB) values.push(0);
      }
      return values.length ? rise(Math.min(...values)) : 0;
    };
    const tiles: RoofTile[] = cells.map(({ x, z }) => ({ x, z, corners: [corner(x, z), corner(x + 1, z), corner(x + 1, z + 1), corner(x, z + 1)], center: rise(runAt(x, z) - .5) }));
    const edges: RoofEdge[] = [];
    for (const t of tiles) {
      const [a, b, c, d] = t.corners;
      const sides: [boolean, RoofEdge][] = [
        [!has(t.x, t.z - 1), { x1: t.x, z1: t.z, x2: t.x + 1, z2: t.z, h1: a, h2: b }],
        [!has(t.x + 1, t.z), { x1: t.x + 1, z1: t.z, x2: t.x + 1, z2: t.z + 1, h1: b, h2: c }],
        [!has(t.x, t.z + 1), { x1: t.x + 1, z1: t.z + 1, x2: t.x, z2: t.z + 1, h1: c, h2: d }],
        [!has(t.x - 1, t.z), { x1: t.x, z1: t.z + 1, x2: t.x, z2: t.z, h1: d, h2: a }],
      ];
      for (const [open, edge] of sides) if (open && (edge.h1 > 0 || edge.h2 > 0)) edges.push(edge);
    }
    return { level, ridge, tiles, edges };
  });
}

/** Tiles that get a flat roof slab. */
export function flatRoofTiles(plan: Plan) {
  return plan.roof.style === 'flat' ? roofAreas(plan).flatMap(a => a.cells.map(c => ({ ...c, level: a.level }))) : [];
}
