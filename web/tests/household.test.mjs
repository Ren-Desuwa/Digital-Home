import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { handle, read, change, materialize, today, addDays, passwordMatches } from '../lib/household.mjs';

function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(new URL('../drizzle', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
  return { prepare(sql) { const stmt = sqlite.prepare(sql); let args = []; const query = { bind(...values) { args = values; return query; }, async first() { return stmt.get(...args) || null; }, async run() { const r = stmt.run(...args); return { meta: { changes: Number(r.changes) } }; }, async all() { return { results: stmt.all(...args) }; } }; return query; } };
}
function client(db) {
  let jar = {};
  const send = async (path, body, options = {}) => {
    const headers = { origin: 'http://home.test', 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...options.headers };
    const response = await handle(new Request('http://home.test/api/' + path, { method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), db);
    for (const c of response.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    return { status: response.status, body: await response.json() };
  };
  return { send, cookies: () => ({ ...jar }), setCookies: values => { jar = { ...values }; } };
}
async function fixture() {
  const db = database(); const parent = client(db);
  const setup = await parent.send('setup', { household: 'Test home', name: 'Ren', email: 'ren@example.com', password: 'correct-password' });
  assert.equal(setup.status, 200);
  const childResult = await parent.send('members/add', { name: 'Mia', login: 'mia', password: 'child-password', pin: '1234', role: 'child', requireApproval: true });
  assert.equal(childResult.status, 200);
  const state = (await parent.send('state')).body;
  const childId = state.members.find(m => m.role === 'child').id;
  const parentId = state.user.id;
  const child = client(db); assert.equal((await child.send('login', { login: 'mia', password: 'child-password' })).status, 200);
  return { db, parent, child, childId, parentId, recoveryCode: setup.body.recoveryCode };
}
async function chore(f, overrides = {}) {
  const result = await f.parent.send('chores/add', { title: 'Walis', repeat: 'daily', date: today(), time: '18:00', points: 10, assignees: [f.childId], ...overrides });
  assert.equal(result.status, 200, result.body.error);
  return (await f.parent.send('state')).body.occurrences.find(o => o.title === (overrides.title || 'Walis') && o.date === (overrides.date || today()));
}

test('setup is invite-only and can only be claimed once; secrets never leave state API', async () => {
  const f = await fixture();
  assert.equal((await f.parent.send('setup', { household: 'Other', name: 'Bad', email: 'bad@example.com', password: 'long-password' })).status, 409);
  const body = (await f.parent.send('state')).body;
  assert.ok(!JSON.stringify(body).includes('password'));
  assert.ok(!JSON.stringify(body).includes('pinHash'));
  assert.equal(body.sessions, undefined); assert.equal(body.devices, undefined);
  assert.equal((await client(f.db).send('state')).body.signedOut, true);
});
test('email and parent-created username sign in; incorrect credentials fail', async () => {
  const f = await fixture(); const emailClient = client(f.db);
  assert.equal((await emailClient.send('login', { login: 'REN@example.com', password: 'correct-password' })).status, 200);
  assert.equal((await client(f.db).send('login', { login: 'mia', password: 'incorrect' })).status, 401);
});
test('children cannot mutate settings, membership, schedules, recipes, meals, reviews or pairing', async () => {
  const f = await fixture();
  for (const path of ['settings', 'members/add', 'members/update', 'chores/add', 'chores/archive', 'recipes/add', 'meals/save', 'tasks/review', 'tasks/reassign', 'pair', 'devices/revoke', 'rewards/add', 'rewards/review']) assert.equal((await f.child.send(path, {})).status, 403, path);
  assert.equal((await f.child.send('status', { id: f.parentId, status: 'away' })).status, 403);
  assert.equal((await f.child.send('status', { status: 'away' })).status, 200);
});
test('PIN switching only works on paired screens and never opens a parent account', async () => {
  const f = await fixture(); const screen = client(f.db);
  assert.equal((await screen.send('switch', { memberId: f.childId, pin: '1234' })).status, 401);
  assert.equal((await f.parent.send('pair', {})).status, 200);
  screen.setCookies({ dh_device: f.parent.cookies().dh_device });
  assert.equal((await screen.send('state')).body.paired, true);
  assert.equal((await screen.send('settings', { name: 'No' })).status, 401);
  assert.equal((await screen.send('switch', { memberId: f.parentId, pin: '1234' })).status, 401);
  assert.equal((await screen.send('switch', { memberId: f.childId, pin: '9999' })).status, 401);
  assert.equal((await screen.send('switch', { memberId: f.childId, pin: '1234' })).status, 200);
  assert.equal((await screen.send('state')).body.user.role, 'child');
  await screen.send('logout', {}); assert.equal((await screen.send('state')).body.user, null);
  await screen.send('switch', { memberId: f.childId, pin: '1234' });
  await f.parent.send('devices/revoke', {}); assert.equal((await screen.send('state')).body.signedOut, true);
});
test('parent recovery rotates one-time code and revokes existing sessions and devices', async () => {
  const f = await fixture(); await f.parent.send('pair', {}); const recovery = client(f.db);
  assert.equal((await recovery.send('recover', { login: 'ren@example.com', code: 'bad', password: 'replacement-pass' })).status, 401);
  const reset = await recovery.send('recover', { login: 'ren@example.com', code: f.recoveryCode, password: 'replacement-pass' });
  assert.equal(reset.status, 200); assert.notEqual(reset.body.recoveryCode, f.recoveryCode);
  assert.equal((await f.parent.send('state')).body.signedOut, true);
  assert.equal((await client(f.db).send('recover', { login: 'ren@example.com', code: f.recoveryCode, password: 'another-password' })).status, 401);
  assert.equal((await client(f.db).send('login', { login: 'ren@example.com', password: 'replacement-pass' })).status, 200);
});
test('parent resets child password and PIN, revoking old child sessions', async () => {
  const f = await fixture();
  assert.equal((await f.parent.send('members/update', { id: f.childId, password: 'new-child-password', pin: '9876', requireApproval: false })).status, 200);
  assert.equal((await f.child.send('state')).body.signedOut, true);
  assert.equal((await f.child.send('login', { login: 'mia', password: 'new-child-password' })).status, 200);
  const stored = (await read(f.db)).state.members.find(m => m.id === f.childId);
  assert.equal(await passwordMatches('9876', stored.pinHash), true);
});
test('recurrence separates definitions and occurrences; rotation includes away members; generation is idempotent', async () => {
  const f = await fixture(); await f.parent.send('status', { id: f.childId, status: 'away' });
  await chore(f, { assignees: [f.childId, f.parentId] });
  const a = (await f.parent.send('state')).body;
  const dates = a.occurrences.sort((a,b) => a.date.localeCompare(b.date));
  assert.equal(dates.length, 15); assert.equal(dates[0].assigneeId, f.childId); assert.equal(dates[1].assigneeId, f.parentId);
  const state = (await read(f.db)).state; materialize(state); materialize(state);
  assert.equal(state.occurrences.length, 15);
  materialize(state, addDays(today(), 21)); assert.equal(state.occurrences.length, 22);
  assert.equal(new Set(state.occurrences.map(o => o.id)).size, 22);
  await chore(f, { title: 'Weekly', repeat: 'weekly' });
  assert.equal((await f.parent.send('state')).body.occurrences.filter(o => o.title === 'Weekly').length, 3);
});
test('completion, rejection, re-completion and simultaneous approval award points once', async () => {
  const f = await fixture(); await f.parent.send('settings', { rewardsEnabled: true }); const o = await chore(f);
  await Promise.all([f.child.send('tasks/complete', { id: o.id }), f.child.send('tasks/complete', { id: o.id })]);
  let state = (await f.parent.send('state')).body; assert.equal(state.members.find(m => m.id === f.childId).balance, 0); assert.equal(state.occurrences.find(t => t.id === o.id).status, 'pending');
  await f.parent.send('tasks/review', { id: o.id, decision: 'reject', note: 'Missed the corner.' });
  await f.child.send('tasks/complete', { id: o.id });
  await Promise.all(Array.from({ length: 6 }, () => f.parent.send('tasks/review', { id: o.id, decision: 'approve' })));
  state = (await f.parent.send('state')).body; assert.equal(state.members.find(m => m.id === f.childId).balance, 10); assert.equal(state.occurrences.find(t => t.date === addDays(today(), 1)).status, 'open');
  assert.equal(state.activity.filter(a => a.message === 'approved Walis').length, 1);
});
test('unapproved completions and rewards-disabled completions award no points; disabling hides point fields', async () => {
  const f = await fixture(); await f.parent.send('members/update', { id: f.childId, requireApproval: false }); const o = await chore(f);
  await Promise.all([f.child.send('tasks/complete', { id: o.id }), f.child.send('tasks/complete', { id: o.id })]);
  const hidden = (await f.child.send('state')).body; assert.equal(hidden.user.balance, undefined); assert.equal(hidden.occurrences[0].points, undefined); assert.equal(hidden.rewards.length, 0);
  await f.parent.send('settings', { rewardsEnabled: true }); const visible = (await f.child.send('state')).body; assert.equal(visible.user.balance, 0);
});
test('children cannot complete another member’s tasks or future occurrences', async () => {
  const f = await fixture(); const other = await chore(f, { assignees: [f.parentId] });
  assert.equal((await f.child.send('tasks/complete', { id: other.id })).status, 403);
  const future = await chore(f, { title: 'Tomorrow', date: addDays(today(), 1) });
  assert.equal((await f.child.send('tasks/complete', { id: future.id })).status, 400);
});
test('overdue occurrence remains available; reassign and help requests persist; archive preserves history', async () => {
  const f = await fixture(); const o = await chore(f, { date: addDays(today(), -1) });
  assert.equal((await f.child.send('tasks/help', { id: o.id, note: 'Please help move the chairs.' })).status, 200);
  await f.parent.send('tasks/reassign', { id: o.id, memberId: f.parentId });
  await f.parent.send('tasks/complete', { id: o.id });
  await f.parent.send('chores/archive', { id: o.choreId });
  const state = (await f.parent.send('state')).body;
  assert.equal(state.occurrences.filter(t => t.choreId === o.choreId).length, 1); assert.equal(state.occurrences[0].status, 'done');
});
test('real recipe links, YouTube detection, preferences, meal replacement and groceries sync across clients', async () => {
  const f = await fixture();
  assert.equal((await f.parent.send('recipes/add', { title: 'Unsafe', url: 'javascript:alert(1)', minutes: 20, servings: 4, tags: [], ingredients: [] })).status, 400);
  const saved = await f.parent.send('recipes/add', { title: 'Family omelette', url: 'https://youtu.be/12345', minutes: 15, servings: 2, tags: ['quick', 'family-choice'], ingredients: ['4 eggs', '1 onion'] }); assert.equal(saved.status, 200);
  let state = (await f.parent.send('state')).body; const recipe = state.recipes.find(r => r.title === 'Family omelette'); assert.equal(recipe.sourceType, 'youtube');
  await f.parent.send('settings', { preferenceTags: ['family-choice'] }); assert.equal((await f.parent.send('state')).body.suggestions[0].id, recipe.id);
  await f.parent.send('meals/save', { recipeId: 'adobo', date: today(), slot: 'dinner' }); await f.parent.send('meals/save', { recipeId: recipe.id, date: today(), slot: 'dinner' });
  assert.equal((await f.child.send('state')).body.meals.length, 1);
  await f.child.send('groceries/add', { items: ['8 eggs'] }); state = (await f.parent.send('state')).body;
  assert.equal(state.groceries[0].title, '8 eggs'); await f.child.send('groceries/toggle', { id: state.groceries[0].id, purchased: true }); assert.equal((await f.parent.send('state')).body.groceries[0].purchased, true);
});
test('simultaneous reward requests cannot overspend; rejection refunds once and approval never charges twice', async () => {
  const f = await fixture(); await f.parent.send('settings', { rewardsEnabled: true });
  await change(f.db, s => { s.members.find(m => m.id === f.childId).balance = 50; });
  await f.parent.send('rewards/add', { title: 'Movie night', cost: 40 }); await f.parent.send('rewards/add', { title: 'Game time', cost: 40 });
  let state = (await f.parent.send('state')).body;
  const results = await Promise.all(state.rewards.map(r => f.child.send('rewards/redeem', { id: r.id })));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  state = (await f.parent.send('state')).body; assert.equal(state.members.find(m => m.id === f.childId).balance, 10);
  const redemption = state.redemptions[0]; await Promise.all([f.parent.send('rewards/review', { id: redemption.id, decision: 'reject' }), f.parent.send('rewards/review', { id: redemption.id, decision: 'reject' })]);
  assert.equal((await f.child.send('state')).body.user.balance, 50);
  await f.child.send('rewards/redeem', { id: state.rewards[0].id }); const next = (await f.parent.send('state')).body.redemptions.find(r => r.status === 'pending');
  await Promise.all([f.parent.send('rewards/review', { id: next.id, decision: 'approve' }), f.parent.send('rewards/review', { id: next.id, decision: 'approve' })]);
  assert.equal((await f.child.send('state')).body.user.balance, 10);
});
test('writes require same-origin JSON, no public household data, and login attempts are throttled', async () => {
  const f = await fixture();
  assert.equal((await f.parent.send('settings', { name: 'Changed' }, { headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await f.parent.send('settings', {}, { headers: { 'content-type': 'text/plain' } })).status, 415);
  const bad = client(f.db); let result;
  for (let i = 0; i < 11; i++) result = await bad.send('login', { login: 'unknown', password: 'incorrect' });
  assert.equal(result.status, 429);
});
test('Manila dates roll over correctly and malformed calendar dates are rejected', async () => {
  assert.equal(today(Date.parse('2026-10-18T16:01:00Z')), '2026-10-19');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  const f = await fixture();
  assert.equal((await f.parent.send('meals/save', { recipeId: 'adobo', date: '2026-02-30', slot: 'dinner' })).status, 400);
});

test('device inventory persists across clients; only parents can manage it and it does not pair devices', async () => {
  const f = await fixture();
  const device = { name: 'Kitchen tablet', kind: 'tablet', system: 'Android 15', browser: 'Chrome', compatibility: 'untested', memberId: f.childId, notes: 'Check touch controls' };
  assert.equal((await f.child.send('inventory/save', device)).status, 403);
  assert.equal((await client(f.db).send('inventory/save', device)).status, 401);
  assert.equal((await f.parent.send('inventory/save', device)).status, 200);
  let state = (await f.child.send('state')).body;
  const saved = state.deviceInventory[0];
  assert.equal(saved.name, device.name); assert.equal(state.paired, false);
  assert.equal((await f.parent.send('inventory/save', { ...device, id: saved.id, compatibility: 'working' })).status, 200);
  assert.equal((await f.child.send('state')).body.deviceInventory[0].compatibility, 'working');
  assert.equal((await f.parent.send('inventory/save', { ...device, memberId: 'missing' })).status, 404);
  assert.equal((await f.parent.send('inventory/save', { ...device, kind: 'unknown' })).status, 400);
  assert.equal((await f.parent.send('inventory/save', { ...device, compatibility: 'autodetected' })).status, 400);
  assert.equal((await f.parent.send('inventory/save', { ...device, name: '' })).status, 400);
  assert.equal((await f.child.send('inventory/remove', { id: saved.id })).status, 403);
  assert.equal((await f.parent.send('inventory/remove', { id: saved.id })).status, 200);
  assert.deepEqual((await f.parent.send('state')).body.deviceInventory, []);
  assert.equal((await f.parent.send('inventory/save', { ...device, id: saved.id })).status, 404);
});

test('3D layout is parent-managed, persisted, and visible to members and paired screens only', async () => {
  const { starterHomePlan } = await import('../lib/home-plan.mjs');
  const f = await fixture(), plan = starterHomePlan();
  assert.equal((await f.parent.send('state')).body.homePlan, undefined);
  assert.equal((await f.child.send('home-plan/save', { plan, version: 0 })).status, 403);
  assert.equal((await client(f.db).send('home-plan/save', { plan, version: 0 })).status, 401);
  assert.equal((await f.parent.send('home-plan/save', { plan, version: 0 })).body.homePlanVersion, 1);
  const childState = (await f.child.send('state')).body;
  assert.deepEqual(childState.homePlan, plan); assert.equal(childState.homePlanVersion, 1);
  await f.parent.send('pair', {});
  const screen = client(f.db); screen.setCookies({ dh_device: f.parent.cookies().dh_device });
  assert.deepEqual((await screen.send('state')).body.homePlan, plan);
  assert.equal((await screen.send('home-plan/save', { plan, version: 1 })).status, 401);
  assert.equal((await client(f.db).send('state')).body.homePlan, undefined);
  const stored = await read(f.db); assert.deepEqual(stored.state.homePlan, plan);
});

test('layout saves reject stale or simultaneous edits rather than overwriting another parent’s layout', async () => {
  const { starterHomePlan } = await import('../lib/home-plan.mjs');
  const f = await fixture(), plan = starterHomePlan();
  const attempts = await Promise.all([f.parent.send('home-plan/save', { plan, version: 0 }), f.parent.send('home-plan/save', { plan, version: 0 })]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.equal((await f.parent.send('state')).body.homePlanVersion, 1);
  assert.equal((await f.parent.send('home-plan/save', { plan, version: 0 })).status, 409);
  assert.equal((await f.parent.send('home-plan/save', { plan, version: 1 })).status, 200);
});

test('invalid room geometry and out-of-room furniture leave the saved layout unchanged', async () => {
  const { starterHomePlan } = await import('../lib/home-plan.mjs');
  const f = await fixture(), plan = starterHomePlan();
  await f.parent.send('home-plan/save', { plan, version: 0 });
  const malformed = [
    p => { p.rooms[0].width = -1; },
    p => { p.rooms[0].x = 3000; },
    p => { p.rooms[0].height = 0; },
    p => { p.rooms[0].width = 200.5; },
    p => { p.rooms[0].color = 'url(https://example.com)'; },
    p => { p.rooms[1].x = 100; },
    p => { p.rooms[1].id = p.rooms[0].id; },
    p => { p.furniture[0].x = 499; },
    p => { p.furniture[0].rotation = 45; },
    p => { p.furniture[0].roomId = 'missing'; },
    p => { p.furniture[0].kind = '__proto__'; },
    p => { p.furniture[1].id = p.furniture[0].id; },
    p => { p.rooms = []; },
    p => { p.rooms = Array(21).fill(p.rooms[0]); },
    p => { p.furniture = Array(101).fill(p.furniture[0]); },
  ];
  for (const mutate of malformed) {
    const bad = structuredClone(plan); mutate(bad);
    assert.equal((await f.parent.send('home-plan/save', { plan: bad, version: 1 })).status, 400);
  }
  const state = (await f.parent.send('state')).body;
  assert.deepEqual(state.homePlan, plan); assert.equal(state.homePlanVersion, 1);
});

test('room dashboard links existing and new chore routines; deleting rooms clears links without deleting tasks', async () => {
  const { starterHomePlan } = await import('../lib/home-plan.mjs');
  const f = await fixture(), plan = starterHomePlan();
  await f.parent.send('home-plan/save', { plan, version: 0 });
  const task = await chore(f);
  assert.equal((await f.child.send('chores/set-room', { id: task.choreId, roomId: 'living' })).status, 403);
  assert.equal((await f.parent.send('chores/set-room', { id: task.choreId, roomId: 'missing' })).status, 400);
  assert.equal((await f.parent.send('chores/set-room', { id: task.choreId, roomId: 'living' })).status, 200);
  let state = (await f.child.send('state')).body;
  assert.equal(state.chores.find(c => c.id === task.choreId).roomId, 'living');
  assert.ok(state.occurrences.some(t => t.id === task.id));
  const second = await chore(f, { title: 'Kitchen clean', roomId: 'kitchen' });
  assert.equal((await f.parent.send('state')).body.chores.find(c => c.id === second.choreId).roomId, 'kitchen');
  assert.equal((await f.parent.send('chores/add', { roomId: 'missing' })).status, 400);
  plan.rooms = plan.rooms.filter(r => r.id !== 'living'); plan.furniture = plan.furniture.filter(i => i.roomId !== 'living');
  assert.equal((await f.parent.send('home-plan/save', { plan, version: 1 })).status, 200);
  state = (await f.parent.send('state')).body;
  assert.equal(state.chores.find(c => c.id === task.choreId).roomId, null);
  assert.ok(state.occurrences.some(t => t.id === task.id));
  assert.equal(state.chores.find(c => c.id === second.choreId).roomId, 'kitchen');
});

// Home Studio grid layouts saved in the household aggregate.
const studio = async () => (await import('../builder/model.ts'));
const migrate = async () => (await import('../builder/migrate.ts'));

test('Studio layouts are parent-managed, versioned, visible to members and paired screens, and leave the room layout untouched', async () => {
  const { starterPlan } = await studio();
  const { starterHomePlan } = await import('../lib/home-plan.mjs');
  const f = await fixture(), plan = starterPlan(), rooms = starterHomePlan();
  assert.equal((await f.parent.send('home-plan/save', { plan: rooms, version: 0 })).status, 200);
  assert.equal((await f.parent.send('state')).body.studioPlan, undefined);
  assert.equal((await f.child.send('studio/save', { plan, version: 0 })).status, 403);
  assert.equal((await client(f.db).send('studio/save', { plan, version: 0 })).status, 401);
  const saved = await f.parent.send('studio/save', { plan, version: 0 });
  assert.equal(saved.status, 200); assert.equal(saved.body.studioPlanVersion, 1);
  const childState = (await f.child.send('state')).body;
  assert.deepEqual(childState.studioPlan, plan); assert.equal(childState.studioPlanVersion, 1);
  assert.deepEqual(childState.homePlan, rooms); assert.equal(childState.homePlanVersion, 1);
  await f.parent.send('pair', {});
  const screen = client(f.db); screen.setCookies({ dh_device: f.parent.cookies().dh_device });
  assert.deepEqual((await screen.send('state')).body.studioPlan, plan);
  assert.equal((await screen.send('studio/save', { plan, version: 1 })).status, 401);
  assert.equal((await client(f.db).send('state')).body.studioPlan, undefined);
  const stored = await read(f.db);
  assert.deepEqual(stored.state.studioPlan, plan); assert.deepEqual(stored.state.homePlan, rooms);
  assert.ok(stored.state.activity.some(a => a.message === 'saved the Home Studio layout'));
});

test('Studio saves reject stale and simultaneous edits and invalid grids without changing the saved layout', async () => {
  const { starterPlan, emptyPlan } = await studio();
  const f = await fixture(), plan = starterPlan();
  const attempts = await Promise.all([f.parent.send('studio/save', { plan, version: 0 }), f.parent.send('studio/save', { plan: emptyPlan(), version: 0 })]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.match(attempts.find(r => r.status === 409).body.error, /another device/);
  const winner = (await f.parent.send('state')).body.studioPlan;
  assert.equal((await f.parent.send('studio/save', { plan, version: 0 })).status, 409);
  const malformed = [
    p => { p.schema = 3; }, p => { p.tiles.push({ ...p.tiles[0] }); }, p => { p.tiles[0].room = 'missing'; },
    p => { p.walls.push({ x: 19, z: 0, axis: 'h', kind: 'wall' }); }, p => { p.furniture[0].rotation = 45; },
    p => { p.furniture[0].kind = '__proto__'; }, p => { p.furniture.push({ ...p.furniture[1], id: 'clash' }); },
    p => { p.rooms = []; }, p => { delete p.name; },
  ];
  for (const mutate of malformed) {
    const bad = structuredClone(plan); mutate(bad);
    assert.equal((await f.parent.send('studio/save', { plan: bad, version: 1 })).status, 400);
  }
  assert.equal((await f.parent.send('studio/save', { version: 1 })).status, 400);
  const state = (await f.parent.send('state')).body;
  assert.deepEqual(state.studioPlan, winner); assert.equal(state.studioPlanVersion, 1);
  assert.equal((await f.parent.send('studio/save', { plan, version: 1 })).body.studioPlanVersion, 2);
});

test('the largest valid Studio grid fits within the request size limit', async () => {
  const { SIZE, validatePlan } = await studio();
  const f = await fixture();
  const rooms = Array.from({ length: 30 }, (_, i) => ({ id: crypto.randomUUID(), name: `Room number ${i + 1} with a long name`.slice(0, 60) }));
  const tiles = []; for (let x = 0; x < SIZE; x++) for (let z = 0; z < SIZE; z++) tiles.push({ x, z, surface: 'stone', room: rooms[(x + z) % 30].id });
  const walls = [];
  for (let x = 0; x < SIZE; x++) for (let z = 0; z <= SIZE; z++) walls.push({ x, z, axis: 'h', kind: 'window' });
  for (let x = 0; x <= SIZE; x++) for (let z = 0; z < SIZE; z++) walls.push({ x, z, axis: 'v', kind: 'window' });
  const furniture = Array.from({ length: 150 }, (_, i) => ({ id: crypto.randomUUID(), kind: 'plant', x: i % SIZE, z: Math.floor(i / SIZE), rotation: 270, color: '#aabbcc' }));
  const plan = validatePlan({ schema: 1, name: 'x'.repeat(70), rooms, tiles, walls, furniture });
  const result = await f.parent.send('studio/save', { plan, version: 0 });
  assert.equal(result.status, 200, result.body.error);
  assert.ok(JSON.stringify({ plan, version: 0 }).length < 100000);
});

test('a saved room layout converts to Studio with chore links intact; Studio then becomes the active layout for links', async () => {
  const { fromRoomsLayout } = await migrate();
  const { starterHomePlan } = await import('../lib/home-plan.mjs');
  const f = await fixture(), rooms = starterHomePlan();
  await f.parent.send('home-plan/save', { plan: rooms, version: 0 });
  const living = await chore(f, { title: 'Sweep living room', roomId: 'living' });
  const kitchen = await chore(f, { title: 'Wipe counters', roomId: 'kitchen' });
  const { plan } = fromRoomsLayout((await f.parent.send('state')).body.homePlan, 'Test home');
  assert.deepEqual(plan.rooms.map(r => r.id), rooms.rooms.map(r => r.id));
  const saved = await f.parent.send('studio/save', { plan, version: 0 });
  assert.equal(saved.status, 200); assert.equal(saved.body.clearedRoomLinks, 0);
  let state = (await f.parent.send('state')).body;
  assert.equal(state.chores.find(c => c.id === living.choreId).roomId, 'living');
  assert.equal(state.chores.find(c => c.id === kitchen.choreId).roomId, 'kitchen');
  // A Studio-only room can be linked; a room that exists only in the original layout cannot.
  const studioPlan = structuredClone(plan);
  studioPlan.rooms = studioPlan.rooms.filter(r => r.id !== 'kitchen').concat({ id: 'garden', name: 'Garden' });
  studioPlan.tiles = studioPlan.tiles.map(t => t.room === 'kitchen' ? { ...t, room: 'garden' } : t);
  const second = await f.parent.send('studio/save', { plan: studioPlan, version: 1 });
  assert.equal(second.status, 200); assert.equal(second.body.clearedRoomLinks, 1);
  state = (await f.parent.send('state')).body;
  assert.equal(state.chores.find(c => c.id === kitchen.choreId).roomId, null);
  assert.ok(state.occurrences.some(t => t.id === kitchen.id), 'unlinking keeps the routine history');
  assert.equal((await f.parent.send('chores/set-room', { id: kitchen.choreId, roomId: 'garden' })).status, 200);
  assert.equal((await f.parent.send('chores/set-room', { id: kitchen.choreId, roomId: 'kitchen' })).status, 400);
  assert.equal((await f.child.send('chores/set-room', { id: kitchen.choreId, roomId: 'living' })).status, 403);
  assert.equal((await chore(f, { title: 'Water plants', roomId: 'garden' })).title, 'Water plants');
  assert.equal((await f.parent.send('chores/add', { title: 'Old room', repeat: 'once', date: today(), time: '18:00', assignees: [f.childId], roomId: 'kitchen' })).status, 400);
  // Saving the original layout again keeps it readable and does not clear links to Studio rooms.
  assert.equal((await f.parent.send('home-plan/save', { plan: rooms, version: 1 })).status, 200);
  state = (await f.parent.send('state')).body;
  assert.equal(state.chores.find(c => c.id === kitchen.choreId).roomId, 'garden');
  assert.deepEqual(state.homePlan, rooms);
});

test('households saved before Studio persistence still load, link chores and accept a first Studio save', async () => {
  const { starterPlan } = await studio();
  const f = await fixture();
  await change(f.db, s => { delete s.studioPlan; delete s.studioPlanVersion; delete s.homePlan; delete s.homePlanVersion; });
  const state = (await f.child.send('state')).body;
  assert.equal(state.studioPlan, undefined); assert.equal(state.studioPlanVersion, undefined);
  const task = await chore(f);
  assert.equal((await f.parent.send('chores/set-room', { id: task.choreId, roomId: 'living' })).status, 400);
  assert.equal((await f.parent.send('studio/save', { plan: starterPlan(), version: 0 })).status, 200);
  assert.equal((await f.parent.send('chores/set-room', { id: task.choreId, roomId: 'living' })).status, 200);
});

test('a full four-floor Studio layout with stairs and a roof saves within the request size limit', async () => {
  const { SIZE, MAX_FLOORS, addFloor, emptyPlan, placeStairs, validatePlan } = await studio();
  const f = await fixture();
  let plan = { ...emptyPlan(), roof: { style: 'hip', color: '#5f6b73', ridge: 'auto' } };
  for (let level = 1; level < MAX_FLOORS; level++) plan = addFloor(plan);
  for (let level = 0; level < MAX_FLOORS; level++) for (let x = 0; x < SIZE; x++) for (let z = 0; z < SIZE; z++) plan.tiles.push({ x, z, surface: 'oak', room: 'living', ...(level ? { level } : {}) });
  // Walls on every edge except those crossing the stairs' columns, so the layout is close to the largest possible.
  for (let level = 0; level < MAX_FLOORS; level++) for (let x = 0; x < SIZE; x++) for (let z = 0; z <= SIZE; z++) if (z <= 2 || z >= 5 || ![2, 4, 6].includes(x)) plan.walls.push({ x, z, axis: 'h', kind: 'tall-window', ...(level ? { level } : {}) });
  for (let level = 0; level < MAX_FLOORS - 1; level++) plan = placeStairs(plan, { id: `stairs-${level}`, x: 2 + level * 2, z: 2, rotation: 0, level }).plan;
  plan = validatePlan(plan);
  assert.equal(plan.stairs.length, 3);
  const result = await f.parent.send('studio/save', { plan, version: 0 });
  assert.equal(result.status, 200, result.body.error);
  assert.ok(JSON.stringify({ plan, version: 0 }).length < 400000);
});

test('Home Studio versions are shared with the household, parent-only to change and capped at 20', async () => {
  const f = await fixture();
  const { starterPlan, emptyPlan } = await studio();
  const plan = starterPlan();
  assert.deepEqual((await f.parent.send('studio/versions')).body, { versions: [], canEdit: true });
  assert.equal((await client(f.db).send('studio/versions')).status, 401);
  assert.equal((await f.child.send('studio/versions/save', { id: 'v1', name: 'Kid try', plan })).status, 403);
  const saved = await f.parent.send('studio/versions/save', { id: 'v1', name: '  Before the kitchen  ', savedAt: '2026-12-20T02:00:00.000Z', plan });
  assert.equal(saved.status, 200, saved.body.error);
  assert.deepEqual(saved.body.versions.map(v => [v.id, v.name, v.savedAt, v.savedBy]), [['v1', 'Before the kitchen', '2026-12-20T02:00:00.000Z', 'Ren']]);
  assert.deepEqual(saved.body.versions[0].plan, plan);
  // Another device (the child's, read-only) sees the same list; the household row does not carry it.
  const childView = (await f.child.send('studio/versions')).body;
  assert.equal(childView.canEdit, false); assert.deepEqual(childView.versions, saved.body.versions);
  assert.equal((await f.parent.send('state')).body.studioVersions, undefined);
  // Saving the same id twice (a retried copy) keeps one version; a future time becomes now.
  assert.equal((await f.parent.send('studio/versions/save', { id: 'v1', name: 'Other name', plan: emptyPlan() })).body.versions.length, 1);
  const future = await f.parent.send('studio/versions/save', { id: 'v2', name: 'Empty', savedAt: '2999-01-01T00:00:00.000Z', plan: emptyPlan() });
  assert.ok(Date.parse(future.body.versions[0].savedAt) <= Date.now());
  assert.deepEqual(future.body.versions.map(v => v.id), ['v2', 'v1']);
  for (const bad of [{ id: 'bad id', name: 'x', plan }, { id: 'v3', name: '', plan }, { id: 'v3', name: 'x', plan: { ...plan, tiles: 'no' } }, { id: 'v3', name: 'x'.repeat(61), plan }]) assert.equal((await f.parent.send('studio/versions/save', bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  for (let i = 0; i < 21; i++) await f.parent.send('studio/versions/save', { id: 'n' + i, name: 'Try ' + i, savedAt: new Date(Date.parse('2026-12-21T00:00:00Z') + i * 60000).toISOString(), plan });
  const full = (await f.parent.send('studio/versions')).body.versions;
  assert.equal(full.length, 20); assert.equal(full[0].id, 'v2'); assert.ok(!full.some(v => v.id === 'v1' || v.id === 'n0' || v.id === 'n1'));
  assert.equal((await f.child.send('studio/versions/remove', { id: 'v2' })).status, 403);
  const removed = await f.parent.send('studio/versions/remove', { id: 'v2' });
  assert.equal(removed.status, 200); assert.equal(removed.body.versions.length, 19); assert.ok(!removed.body.versions.some(v => v.id === 'v2'));
  assert.equal((await f.parent.send('studio/versions/remove', { id: 'v2' })).status, 200);
  const activity = (await f.parent.send('state')).body.activity.map(a => a.message);
  assert.ok(activity.includes('saved the Home Studio version “Before the kitchen”')); assert.equal(activity.filter(m => m === 'deleted a Home Studio version').length, 1);
});
test('a deployment without the versions table explains that it needs a database update', async () => {
  const f = await fixture();
  const real = f.db.prepare; f.db.prepare = sql => sql.includes('studio_versions') ? { bind() { return this; }, async all() { throw new Error('D1_ERROR: no such table: studio_versions'); }, async run() { throw new Error('D1_ERROR: no such table: studio_versions'); } } : real(sql);
  const result = await f.parent.send('studio/versions');
  assert.equal(result.status, 503); assert.match(result.body.error, /database update/);
});
