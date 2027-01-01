import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, starterPlan, tileKey, validatePlan, wallKey } from '../builder/model';
import { fromRoomsLayout, type RoomsLayout } from '../builder/migrate';
import { connectHousehold, householdLayout, linkChoreToRoom, loadHouseholdVersions, removeHouseholdVersion, saveHouseholdLayout, saveHouseholdVersion } from '../builder/household';
import { createVersion, versionsToCopy } from '../builder/versions';
import { starterHomePlan } from '../lib/home-plan.mjs';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fake = (...responses: (Response | Error)[]) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => { calls.push({ url, init }); const next = responses.shift(); if (next instanceof Error) throw next; return next!; }) as unknown as typeof fetch;
  return { impl, calls };
};

test('the original starter room layout converts to a valid grid that keeps room ids, names and furniture', () => {
  const legacy = starterHomePlan() as RoomsLayout;
  const { plan, notes } = fromRoomsLayout(legacy, 'Test home');
  assert.deepEqual(validatePlan(plan), plan);
  assert.equal(plan.name, 'Test home');
  assert.deepEqual(plan.rooms, legacy.rooms.map(({ id, name }) => ({ id, name })));
  // Living room is 5 × 4 m, kitchen 3 × 4 m and bedroom 5 × 3 m.
  const count = (room: string) => plan.tiles.filter(t => t.room === room).length;
  assert.deepEqual([count('living'), count('kitchen'), count('bedroom')], [20, 12, 15]);
  assert.equal(new Set(plan.tiles.map(tileKey)).size, plan.tiles.length);
  assert.deepEqual(plan.furniture.map(f => f.id).sort(), legacy.furniture.map(f => f.id).sort());
  assert.ok(plan.furniture.every(f => f.color === catalog[f.kind].color));
  assert.deepEqual(notes, []);
  // Walls enclose each room: an interior edge between living room and kitchen, none inside a room.
  const keys = new Set(plan.walls.map(wallKey));
  assert.ok(keys.has('v,5,0')); assert.ok(!keys.has('v,2,0')); assert.ok(keys.has('h,0,0')); assert.ok(keys.has('h,0,4'));
  assert.ok(plan.walls.every(w => w.kind === 'wall'));
});

test('room layout conversion trims rooms beyond the 20 m plot, keeps their ids and reports dropped furniture', () => {
  const legacy: RoomsLayout = {
    rooms: [
      { id: 'hall', name: 'Hall', x: 1800, z: 0, width: 400, depth: 200, height: 270, color: '#aeb9a2' },
      { id: 'shed', name: 'Shed', x: 2200, z: 2200, width: 300, depth: 300, height: 270, color: '#ce9d85' },
    ],
    furniture: [
      { id: 'sofa-in-shed', roomId: 'shed', kind: 'sofa', x: 0, z: 0, rotation: 0 },
      { id: 'plant-in-hall', roomId: 'hall', kind: 'plant', x: 20, z: 20, rotation: 0 },
      { id: 'plant-overflow', roomId: 'hall', kind: 'plant', x: 350, z: 20, rotation: 0 },
    ],
  };
  const { plan, notes } = fromRoomsLayout(legacy);
  assert.deepEqual(plan.rooms.map(r => r.id), ['hall', 'shed']);
  assert.equal(plan.tiles.filter(t => t.room === 'hall').length, 4);
  assert.equal(plan.tiles.filter(t => t.room === 'shed').length, 0);
  assert.ok(plan.tiles.every(t => t.surface === 'sage'));
  assert.deepEqual(plan.furniture.map(f => f.id), ['plant-in-hall']);
  assert.equal(notes.length, 4);
  assert.match(notes.join(' '), /Part of Hall/); assert.match(notes.join(' '), /Shed is outside/);
  assert.match(notes.join(' '), /Sunday sofa in Shed/); assert.match(notes.join(' '), /Happy plant in Hall/);
});

test('household state prefers a saved Studio layout, otherwise offers the converted room layout', () => {
  const studio = starterPlan();
  const base = { name: 'Home', user: { role: 'child' }, chores: [{ id: 'c1', title: 'Sweep', roomId: 'living' }, { id: 'c2', title: 'Old', archived: true }], occurrences: [{ choreId: 'c1', date: '2026-12-01', status: 'open' }, { choreId: 'c1', date: '2026-12-01', status: 'done' }, { choreId: 'c1', date: '2027-01-01', status: 'open' }] };
  const saved = householdLayout({ ...base, studioPlan: studio, studioPlanVersion: 3, homePlan: starterHomePlan() }, '2026-12-27');
  assert.equal(saved.canEdit, false); assert.equal(saved.version, 3); assert.deepEqual(saved.plan, studio); assert.equal(saved.migrated, null);
  assert.deepEqual(saved.linkableRooms, studio.rooms.map(r => r.id));
  assert.deepEqual(saved.chores, [{ id: 'c1', title: 'Sweep', roomId: 'living', dueToday: 1 }]);
  const legacy = householdLayout({ ...base, user: { role: 'parent' }, homePlan: starterHomePlan() });
  assert.equal(legacy.canEdit, true); assert.equal(legacy.version, 0); assert.equal(legacy.plan, null);
  assert.deepEqual(legacy.migrated?.plan.rooms.map(r => r.id), ['living', 'kitchen', 'bedroom']);
  assert.deepEqual(legacy.linkableRooms, ['living', 'kitchen', 'bedroom']);
  const fresh = householdLayout({ ...base, paired: true, user: null });
  assert.equal(fresh.canEdit, false); assert.equal(fresh.plan, null); assert.equal(fresh.migrated, null); assert.deepEqual(fresh.linkableRooms, []);
});

test('Studio stays browser-local without a household backend', async () => {
  for (const response of [new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }), new Response('Not found', { status: 404 }), json({ setup: true }), new TypeError('offline')]) {
    assert.deepEqual(await connectHousehold(fake(response).impl), { kind: 'local' });
  }
  assert.deepEqual(await connectHousehold(fake(json({ signedOut: true, name: 'Home' })).impl), { kind: 'signed-out', name: 'Home' });
  const { impl, calls } = fake(json({ name: 'Home', user: { role: 'parent' }, chores: [], occurrences: [], studioPlan: starterPlan(), studioPlanVersion: 2 }));
  const found = await connectHousehold(impl);
  assert.equal(found.kind, 'household'); assert.equal(calls[0].url, '/api/state');
});

test('saving reports the new version, stale-save conflicts and server errors', async () => {
  const plan = starterPlan();
  const ok = fake(json({ ok: true, studioPlanVersion: 4, clearedRoomLinks: 2 }));
  assert.deepEqual(await saveHouseholdLayout(plan, 3, ok.impl), { ok: true, version: 4, clearedRoomLinks: 2 });
  assert.equal(ok.calls[0].url, '/api/studio/save'); assert.equal(ok.calls[0].init?.method, 'POST');
  assert.deepEqual(JSON.parse(String(ok.calls[0].init?.body)), { plan, version: 3 });
  assert.deepEqual(await saveHouseholdLayout(plan, 3, fake(json({ error: 'changed' }, 409)).impl), { ok: false, conflict: true, message: 'changed' });
  assert.deepEqual(await saveHouseholdLayout(plan, 3, fake(json({ error: 'Parent authentication required.' }, 403)).impl), { ok: false, conflict: false, message: 'Parent authentication required.' });
  const offline = await saveHouseholdLayout(plan, 3, fake(new TypeError('offline')).impl);
  assert.equal(offline.ok, false); assert.match((offline as { message: string }).message, /could not be reached/);
  const invalid = await saveHouseholdLayout({ ...plan, schema: 3 as 2 }, 3, fake().impl);
  assert.equal(invalid.ok, false); assert.match((invalid as { message: string }).message, /not a supported/);
  const link = fake(json({ ok: true }), json({ error: 'Choose a saved room.' }, 400));
  assert.equal(await linkChoreToRoom('c1', 'living', link.impl), '');
  assert.equal(await linkChoreToRoom('c1', 'gone', link.impl), 'Choose a saved room.');
  assert.deepEqual(JSON.parse(String(link.calls[0].init?.body)), { id: 'c1', roomId: 'living' });
});

test('shared versions load, save and delete through the household and always return its whole list', async () => {
  const plan = starterPlan();
  const version = createVersion(plan, 'Before the kitchen', new Date('2026-12-20T02:00:00Z'), 'v1');
  const shared = { ...version, savedBy: 'Ren' };
  const load = fake(json({ versions: [shared], canEdit: true }));
  assert.deepEqual(await loadHouseholdVersions(load.impl), { ok: true, versions: [shared] });
  assert.equal(load.calls[0].url, '/api/studio/versions');
  const save = fake(json({ ok: true, versions: [shared] }));
  assert.deepEqual(await saveHouseholdVersion(version, save.impl), { ok: true, versions: [shared] });
  assert.equal(save.calls[0].url, '/api/studio/versions/save');
  assert.deepEqual(JSON.parse(String(save.calls[0].init?.body)), { id: 'v1', name: 'Before the kitchen', savedAt: version.savedAt, plan: validatePlan(plan) });
  const remove = fake(json({ ok: true, versions: [] }));
  assert.deepEqual(await removeHouseholdVersion('v1', remove.impl), { ok: true, versions: [] });
  assert.deepEqual(JSON.parse(String(remove.calls[0].init?.body)), { id: 'v1' });
});

test('shared version failures keep a readable message and never pretend to succeed', async () => {
  const version = createVersion(starterPlan(), '', new Date('2026-12-20T02:00:00Z'), 'v1');
  assert.deepEqual(await saveHouseholdVersion(version, fake(json({ error: 'Parent authentication required.' }, 403)).impl), { ok: false, message: 'Parent authentication required.' });
  assert.deepEqual(await loadHouseholdVersions(fake(json({ error: 'Shared layout versions need a database update before they can be used.' }, 503)).impl), { ok: false, message: 'Shared layout versions need a database update before they can be used.' });
  assert.equal((await removeHouseholdVersion('v1', fake(new TypeError('offline')).impl)).ok, false);
  assert.equal((await loadHouseholdVersions(fake(json({ versions: [{ id: 'bad id' }] })).impl)).ok, false);
});

test('only browser versions the household lacks are offered for copying, oldest first', () => {
  const plan = starterPlan();
  const a = createVersion(plan, 'A', new Date('2026-12-20T01:00:00Z'), 'a');
  const b = createVersion({ ...plan, name: 'B home' }, 'B', new Date('2026-12-20T02:00:00Z'), 'b');
  const c = createVersion({ ...plan, name: 'C home' }, 'C', new Date('2026-12-20T03:00:00Z'), 'c');
  const sameAsA = createVersion(plan, 'Shared copy of A', new Date('2026-12-21T00:00:00Z'), 'other');
  assert.deepEqual(versionsToCopy([c, b, a], [sameAsA]).map(v => v.id), ['b', 'c']);
  assert.deepEqual(versionsToCopy([c, b], [b, c]), []);
});
