import test from 'node:test';
import assert from 'node:assert/strict';
import { dragTarget, dropPiece, grabPiece, nudgePiece } from '../builder/drag';
import { MAX_VERSIONS, addVersion, createVersion, matchingVersion, parseVersions, removeVersion, sameLayout, serializeVersions, type LayoutVersion } from '../builder/versions';
import { MAX_FLOORS, addFloor, catalog, edgeAt, edgeOnFloor, emptyPlan, floorIsEmpty, footprint, placeStairs, placementError, removeTopFloor, stairError, stairFootprint, stairwellAt, starterPlan, tileKey, validatePlan, wallKey, type Furnishing, type Plan, type Stair } from '../builder/model';
import { ROOF_PITCH, roofAreas, roofSections } from '../builder/roof';
const fixture = (): Plan => ({ ...emptyPlan(), tiles: Array.from({ length: 16 }, (_, i) => ({ x: i % 4, z: Math.floor(i / 4), surface: 'oak', room: 'living' })) });
const piece = (patch: Partial<Furnishing> = {}): Furnishing => ({ id: 'test-piece', kind: 'sofa', x: 0, z: 0, rotation: 0, color: catalog.sofa.color, ...patch });
test('starter layout is valid and survives a save/export/import round-trip', () => {
  const p = starterPlan(); assert.equal(p.tiles.length, 90); assert.equal(p.rooms.length, 4);
  assert.deepEqual(validatePlan(JSON.parse(JSON.stringify(p))), p); assert.deepEqual(validatePlan(emptyPlan()), emptyPlan());
});
test('quarter turns swap the footprint and require the entire piece to fit', () => {
  assert.deepEqual(footprint(piece()), { w: 3, d: 1 }); assert.deepEqual(footprint(piece({ rotation: 90 })), { w: 1, d: 3 });
  assert.equal(placementError(fixture(), piece({ x: 3 })), 'Place the whole piece on a floor.');
  assert.equal(placementError(fixture(), piece({ x: 3, rotation: 90 })), '');
  const p = fixture(); p.tiles = p.tiles.filter(t => t.x !== 1 || t.z !== 0); assert.match(placementError(p, piece()), /whole piece/);
});
test('furniture collision checks permit rugs and ignore the item being moved', () => {
  const p = fixture(); p.furniture.push(piece()); assert.equal(placementError(p, piece({ x: 1 })), '');
  assert.match(placementError(p, piece({ id: 'other' })), /Another piece/);
  assert.equal(placementError(p, piece({ id: 'rug', kind: 'rug' })), '');
  p.furniture = [piece({ kind: 'rug' })]; assert.equal(placementError(p, piece({ id: 'chair', kind: 'chair' })), '');
});
test('furniture cannot cross walls or openings but may touch an edge', () => {
  const p = fixture(); p.walls.push({ axis: 'v', x: 1, z: 0, kind: 'door' }); assert.match(placementError(p, piece()), /wall crosses/);
  p.walls[0].x = 0; assert.equal(placementError(p, piece()), '');
  p.walls = [{ axis: 'h', x: 0, z: 1, kind: 'window' }]; assert.match(placementError(p, piece({ rotation: 90 })), /wall crosses/);
});
test('shared tile edges have one canonical identity and require adjacent floor', () => {
  assert.equal(wallKey(edgeAt(.99, .5)), wallKey(edgeAt(1.01, .5))); assert.equal(wallKey(edgeAt(.5, .99)), wallKey(edgeAt(.5, 1.01)));
  assert.equal(edgeOnFloor(fixture(), { x: 4, z: 0, axis: 'v', kind: 'wall' }), true);
  assert.equal(edgeOnFloor(fixture(), { x: 5, z: 0, axis: 'v', kind: 'wall' }), false);
});
test('import rejects duplicate, out-of-bounds, unsupported and orphaned geometry', () => {
  const mutations: ((p: Plan) => void)[] = [
    p => { p.tiles.push({ ...p.tiles[0] }); }, p => { p.tiles[0].x = -1; }, p => { p.tiles[0].x = 20; },
    p => { p.tiles[0].surface = 'unknown'; }, p => { p.tiles[0].room = 'missing'; }, p => { p.rooms.push({ ...p.rooms[0] }); },
    p => { p.walls.push({ x: 9, z: 9, axis: 'h', kind: 'wall' }); },
    p => { p.walls.push({ x: 0, z: 0, axis: 'h', kind: 'wall' }, { x: 0, z: 0, axis: 'h', kind: 'door' }); },
    p => { p.furniture.push(piece({ rotation: 45 })); }, p => { p.furniture.push(piece({ color: 'url(example)' })); },
    p => { p.furniture.push(piece({ x: 3 })); }, p => { p.furniture.push(piece(), piece()); },
    p => { p.furniture.push(piece(), piece({ id: 'different' })); }, p => { p.schema = 3 as 2; }, p => { p.name = ''; },
  ];
  for (const mutate of mutations) { const p = fixture(); mutate(p); assert.throws(() => validatePlan(p)); }
  for (const p of [null, {}, [], { schema: 1, name: 'Bad' }]) assert.throws(() => validatePlan(p));
});
test('import strips unknown fields and rejects colliding furniture added across walls', () => {
  const p = { ...fixture(), token: 'discard', furniture: [piece()] }; assert.equal('token' in validatePlan(p), false);
  p.walls = [{ axis: 'v', x: 1, z: 0, kind: 'wall' }]; assert.throws(() => validatePlan(p), /wall crosses/);
});
test('name edits keep the trimmed draft and fall back to the previous name when blank', async () => {
  const { settledName } = await import('../builder/NameInput');
  assert.equal(settledName('  Lola’s house ', 'Our little home'), 'Lola’s house');
  assert.equal(settledName('', 'Our little home'), 'Our little home');
  assert.equal(settledName('   ', 'Kitchen'), 'Kitchen');
});
test('dragging keeps the grabbed tile under the pointer and snaps the footprint onto the plot', () => {
  const sofa = piece({ x: 0, z: 0 }); const grab = grabPiece(sofa, { x: 2, z: 0 });
  assert.deepEqual(grab, { id: 'test-piece', dx: 2, dz: 0 });
  assert.deepEqual(dragTarget(sofa, grab, { x: 3, z: 2 }), { x: 1, z: 2 });
  assert.deepEqual(dragTarget(sofa, grab, { x: 1, z: 25 }), { x: 0, z: 19 });
  assert.deepEqual(dragTarget(sofa, grab, { x: 30, z: -4 }), { x: 17, z: 0 });
  const turned = piece({ rotation: 90 }); assert.deepEqual(dragTarget(turned, grabPiece(turned, { x: 5, z: 9 }), { x: 19, z: 19 }), { x: 19, z: 17 });
});
test('dropping a dragged piece applies the existing floor, collision and wall rules', () => {
  const p = fixture(); p.furniture.push(piece(), piece({ id: 'chair', kind: 'chair', x: 3, z: 3 }));
  const moved = dropPiece(p, 'test-piece', { x: 1, z: 2 }); assert.equal(moved.error, ''); assert.equal(moved.moved, true);
  assert.deepEqual(moved.plan.furniture.find(f => f.id === 'test-piece'), piece({ x: 1, z: 2 })); assert.equal(p.furniture[0].x, 0);
  assert.match(dropPiece(p, 'test-piece', { x: 1, z: 3 }).error, /Another piece/);
  assert.match(dropPiece(p, 'test-piece', { x: 2, z: 0 }).error, /whole piece/);
  p.walls.push({ axis: 'v', x: 2, z: 1, kind: 'wall' }); assert.match(dropPiece(p, 'test-piece', { x: 0, z: 1 }).error, /wall crosses/);
  const same = dropPiece(p, 'test-piece', { x: 0, z: 0 }); assert.equal(same.moved, false); assert.equal(same.plan, p);
  assert.match(dropPiece(p, 'missing', { x: 0, z: 0 }).error, /no longer/);
  p.furniture.push(piece({ id: 'rug', kind: 'rug', x: 0, z: 2 })); assert.equal(dropPiece(p, 'chair', { x: 0, z: 3 }).error, '');
});
test('arrow-key nudges move one tile and refuse to leave the plot or overlap', () => {
  const p = fixture(); p.furniture.push(piece({ id: 'chair', kind: 'chair', x: 0, z: 1 }), piece({ x: 0, z: 0 }));
  assert.equal(nudgePiece(p, 'chair', 1, 0).plan.furniture[0].x, 1);
  assert.match(nudgePiece(p, 'chair', -1, 0).error, /leave the plot/);
  assert.match(nudgePiece(p, 'chair', 0, -1).error, /Another piece/);
});
const version = (plan: Plan, name: string, at: string, id: string) => createVersion(plan, name, new Date(at), id);
test('layout versions are named or timestamped, newest first and capped', () => {
  const a = version(fixture(), '  Before the new sofa  ', '2026-12-27T10:00:00Z', 'a'); assert.equal(a.name, 'Before the new sofa');
  const b = version(starterPlan(), '', '2026-12-27T11:30:00Z', 'b'); assert.ok(b.name.length > 0); assert.notEqual(b.name, 'Before the new sofa');
  assert.deepEqual(addVersion([a], b).map(v => v.id), ['b', 'a']);
  let list: LayoutVersion[] = [];
  for (let i = 0; i < MAX_VERSIONS + 3; i++) list = addVersion(list, version(fixture(), `v${i}`, new Date(Date.UTC(2026, 0, 1, i)).toISOString(), `v${i}`));
  assert.equal(list.length, MAX_VERSIONS); assert.equal(list[0].id, `v${MAX_VERSIONS + 2}`); assert.equal(list.at(-1)!.id, 'v3');
  assert.deepEqual(removeVersion(list, 'v10').some(v => v.id === 'v10'), false);
});
test('versions copy the layout, find a matching save and survive storage round-trips', () => {
  const p = fixture(); const v = version(p, 'Kept', '2026-12-27T10:00:00Z', 'kept');
  p.tiles.pop(); assert.equal(v.plan.tiles.length, 16);
  assert.equal(matchingVersion([v], fixture())?.id, 'kept'); assert.equal(matchingVersion([v], p), undefined);
  assert.equal(sameLayout(v.plan, fixture()), true);
  const older = version(starterPlan(), 'Older', '2026-12-26T10:00:00Z', 'older');
  assert.deepEqual(parseVersions(serializeVersions([older, v])).map(x => x.id), ['kept', 'older']);
  assert.deepEqual(parseVersions(serializeVersions([v]))[0], v); assert.deepEqual(parseVersions(null), []);
});
test('stored versions with broken layouts or fields are rejected, not silently replaced', () => {
  const good = version(fixture(), 'Good', '2026-12-27T10:00:00Z', 'good');
  const bad: unknown[] = [
    { ...good, id: 'has spaces' }, { ...good, name: '' }, { ...good, savedAt: 'yesterday' },
    { ...good, plan: { ...good.plan, schema: 3 } }, { ...good, plan: { ...good.plan, furniture: [piece({ x: 3 })] } },
  ];
  for (const entry of bad) assert.throws(() => parseVersions(JSON.stringify([good, entry])));
  for (const raw of ['{', '{}', '"text"']) assert.throws(() => parseVersions(raw));
  assert.equal('extra' in parseVersions(JSON.stringify([{ ...good, extra: 1, plan: { ...good.plan, token: 'x' } }]))[0].plan, false);
});

// Floors, stairs and roofs (schema 2).
const twoFloors = (): Plan => {
  const p = addFloor(fixture());
  for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) p.tiles.push({ x, z, surface: 'stone', room: 'living', level: 1 });
  return p;
};
const stairs = (patch: Partial<Stair> = {}): Stair => ({ id: 'stairs-1', x: 0, z: 0, rotation: 0, level: 0, ...patch });
test('schema 1 layouts load unchanged as a single ground floor with no stairs or roof', () => {
  const legacy = { schema: 1, name: 'Old home', rooms: [{ id: 'living', name: 'Living room' }], tiles: [{ x: 1, z: 1, surface: 'oak', room: 'living' }], walls: [{ x: 1, z: 1, axis: 'h', kind: 'window' }], furniture: [{ id: 'p', kind: 'plant', x: 1, z: 1, rotation: 0, color: '#708b61' }] };
  const p = validatePlan(legacy);
  assert.equal(p.schema, 2); assert.deepEqual(p.floors, [{ level: 0, name: 'Ground floor' }]); assert.deepEqual(p.stairs, []); assert.equal(p.roof.style, 'none');
  assert.deepEqual({ tiles: p.tiles, walls: p.walls, furniture: p.furniture, rooms: p.rooms }, { tiles: legacy.tiles, walls: legacy.walls, furniture: legacy.furniture, rooms: legacy.rooms });
  assert.deepEqual(validatePlan(JSON.parse(JSON.stringify(p))), p);
  // A schema 1 document can't smuggle in upper-floor items.
  assert.equal(validatePlan({ ...legacy, tiles: [{ ...legacy.tiles[0], level: 3 }] }).tiles[0].level, undefined);
});
test('each floor has its own tiles, walls and furniture, and keys stay unique per floor', () => {
  const p = twoFloors(); p.walls.push({ x: 0, z: 0, axis: 'h', kind: 'wall' }, { x: 0, z: 0, axis: 'h', kind: 'tall-window', level: 1 });
  p.furniture.push(piece(), piece({ id: 'upstairs', level: 1 }));
  const v = validatePlan(p); assert.equal(v.tiles.length, 32); assert.equal(new Set(v.tiles.map(tileKey)).size, 32);
  assert.equal(tileKey({ x: 1, z: 2 }), '1,2'); assert.equal(tileKey({ x: 1, z: 2, level: 1 }), '1,2,1');
  assert.equal(placementError(v, piece({ id: 'x', level: 1 })), 'Another piece is in the way.');
  assert.equal(placementError(v, piece({ id: 'x', level: 2 })), 'Place the whole piece on a floor.');
  assert.throws(() => validatePlan({ ...p, tiles: [...p.tiles, { x: 0, z: 0, surface: 'oak', room: 'living', level: 2 }] }), /floor tiles/);
  assert.throws(() => validatePlan({ ...p, floors: [p.floors[1], p.floors[0]] }), /floor list/);
  assert.throws(() => validatePlan({ ...p, walls: [{ x: 9, z: 9, axis: 'h', kind: 'wall', level: 1 }] }), /wall placement/);
});
test('stairs need floor below, an open floor above and a clear path', () => {
  const p = twoFloors();
  assert.equal(stairError(fixture(), stairs()), 'Add a floor above before placing stairs.');
  assert.equal(stairError(p, stairs()), 'Open the floor above the stairs first.');
  const placed = placeStairs(p, stairs());
  assert.equal(placed.error, ''); assert.equal(placed.plan.tiles.filter(t => t.level === 1).length, 13);
  assert.deepEqual(validatePlan(placed.plan).stairs, [stairs()]);
  assert.equal(stairwellAt(placed.plan, 1, 0, 2)?.id, 'stairs-1'); assert.equal(stairwellAt(placed.plan, 1, 1, 2), undefined);
  assert.equal(placeStairs(p, stairs({ z: 2 })).error, 'Stairs need a floor under all three steps.');
  assert.equal(placeStairs(p, stairs({ z: 18 })).error, 'Keep the whole staircase on the plot.');
  assert.deepEqual(stairFootprint(stairs({ rotation: 90 })), { w: 3, d: 1 });
  assert.equal(placementError(placed.plan, piece({ rotation: 90 })), 'The stairs are in the way.');
  const blocked = { ...p, furniture: [piece({ id: 'up', kind: 'plant', level: 1 })] };
  assert.equal(placeStairs(blocked, stairs()).error, 'Move the furniture upstairs off this spot first.');
  assert.equal(placeStairs({ ...p, walls: [{ x: 0, z: 1, axis: 'h', kind: 'wall' }] }, stairs()).error, 'A wall crosses these stairs.');
  assert.equal(placeStairs(placed.plan, stairs({ id: 'stairs-2', x: 0 })).error, 'Another staircase is in the way.');
});
test('floors can be added up to the limit and the top floor removed with its stairs', () => {
  let p = fixture(); for (let i = 0; i < 6; i++) p = addFloor(p);
  assert.equal(p.floors.length, MAX_FLOORS); assert.deepEqual(p.floors.map(f => f.name), ['Ground floor', 'Second floor', 'Third floor', 'Fourth floor']);
  const placed = placeStairs(twoFloors(), stairs()).plan;
  const removed = removeTopFloor(placed);
  assert.equal(removed.floors.length, 1); assert.deepEqual(removed.stairs, []); assert.ok(removed.tiles.every(t => !t.level));
  assert.equal(floorIsEmpty(addFloor(fixture()), 1), true); assert.equal(floorIsEmpty(twoFloors(), 1), false);
});
test('roofs cover open floor areas: gable ends stay vertical, hips slope on every side', () => {
  // The 4 × 4 ground floor is fully covered by the upper floor, so only the upper floor gets a roof.
  const p = twoFloors();
  assert.deepEqual(roofAreas(p).map(a => [a.level, a.cells.length]), [[1, 16]]);
  const gable = roofSections({ ...p, roof: { style: 'gable', color: '#b5654a', ridge: 'x' } })[0];
  const corner = (x: number, z: number) => gable.tiles.find(t => t.x === x && t.z === z)!.corners;
  assert.deepEqual(corner(0, 0), [0, 0, ROOF_PITCH, ROOF_PITCH]); assert.deepEqual(corner(0, 1), [ROOF_PITCH, ROOF_PITCH, 2 * ROOF_PITCH, 2 * ROOF_PITCH]);
  assert.ok(gable.edges.length > 0 && gable.edges.every(e => e.x1 === e.x2));
  const hip = roofSections({ ...p, roof: { style: 'hip', color: '#b5654a', ridge: 'auto' } })[0];
  assert.equal(hip.edges.length, 0); assert.equal(Math.max(...hip.tiles.flatMap(t => t.corners)), 2 * ROOF_PITCH);
  // An open stairwell is roofed with the floor around it; part of the ground floor sticking out gets its own roof.
  const placed = placeStairs(p, stairs()).plan; placed.tiles.push({ x: 4, z: 0, surface: 'oak', room: 'living' });
  assert.deepEqual(roofAreas(placed).map(a => [a.level, a.cells.length]).sort(), [[0, 1], [1, 16]]);
  assert.equal(roofSections({ ...placed, roof: { ...placed.roof, style: 'flat' } }).length, 0);
});
test('roof settings are validated and stripped like the rest of the layout', () => {
  const p = { ...fixture(), roof: { style: 'hip', color: '#5f6b73', ridge: 'auto', extra: 1 } } as unknown as Plan;
  assert.deepEqual(validatePlan(p).roof, { style: 'hip', color: '#5f6b73', ridge: 'auto' });
  for (const roof of [{ style: 'dome', color: '#5f6b73', ridge: 'auto' }, { style: 'hip', color: 'red', ridge: 'auto' }, { style: 'gable', color: '#5f6b73', ridge: 'y' }, null]) assert.throws(() => validatePlan({ ...fixture(), roof }), /roof/);
  assert.equal(starterPlan().roof.style, 'gable');
});
