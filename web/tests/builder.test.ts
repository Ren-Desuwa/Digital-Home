import test from 'node:test';
import assert from 'node:assert/strict';
import { dragTarget, dropPiece, grabPiece, nudgePiece } from '../builder/drag';
import { MAX_VERSIONS, addVersion, createVersion, matchingVersion, parseVersions, removeVersion, sameLayout, serializeVersions, type LayoutVersion } from '../builder/versions';
import { catalog, edgeAt, edgeOnFloor, emptyPlan, footprint, placementError, starterPlan, validatePlan, wallKey, type Furnishing, type Plan } from '../builder/model';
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
    p => { p.furniture.push(piece(), piece({ id: 'different' })); }, p => { p.schema = 2 as 1; }, p => { p.name = ''; },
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
    { ...good, plan: { ...good.plan, schema: 2 } }, { ...good, plan: { ...good.plan, furniture: [piece({ x: 3 })] } },
  ];
  for (const entry of bad) assert.throws(() => parseVersions(JSON.stringify([good, entry])));
  for (const raw of ['{', '{}', '"text"']) assert.throws(() => parseVersions(raw));
  assert.equal('extra' in parseVersions(JSON.stringify([{ ...good, extra: 1, plan: { ...good.plan, token: 'x' } }]))[0].plan, false);
});
