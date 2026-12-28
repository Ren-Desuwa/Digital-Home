// Chore actions on the 3D dashboard's room cards (components/room-tasks.tsx).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { handle, today } from '../lib/household.mjs';
import { completeMessage, roomTaskActions } from '../lib/room-tasks.mjs';
import { RoomTasks } from '../components/room-tasks.tsx';

function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(new URL('../drizzle', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
  return { prepare(sql) { const stmt = sqlite.prepare(sql); let args = []; const query = { bind(...values) { args = values; return query; }, async first() { return stmt.get(...args) || null; }, async run() { const r = stmt.run(...args); return { meta: { changes: Number(r.changes) } }; } }; return query; } };
}
function client(db) {
  let jar = {};
  const send = async (path, body) => {
    const headers = { origin: 'http://home.test', 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    const response = await handle(new Request('http://home.test/api/' + path, { method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), db);
    for (const c of response.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    return { status: response.status, body: await response.json() };
  };
  return { send, cookies: () => ({ ...jar }), setCookies: values => { jar = { ...values }; } };
}
// Parent Ren; Mia (child, needs approval, PIN 1234); Leo (child, no approval). One open chore each, due today.
async function household() {
  const db = database(); const parent = client(db);
  assert.equal((await parent.send('setup', { household: 'Test home', name: 'Ren', email: 'ren@example.com', password: 'correct-password' })).status, 200);
  assert.equal((await parent.send('members/add', { name: 'Mia', login: 'mia', password: 'child-password', pin: '1234', role: 'child', requireApproval: true })).status, 200);
  assert.equal((await parent.send('members/add', { name: 'Leo', login: 'leo', password: 'child-password', pin: '5678', role: 'child', requireApproval: false })).status, 200);
  const members = (await parent.send('state')).body.members;
  const id = name => members.find(m => m.name === name).id;
  for (const [title, who] of [['Walis', 'Mia'], ['Hugas', 'Leo']]) assert.equal((await parent.send('chores/add', { title, repeat: 'once', date: today(), time: '18:00', points: 10, assignees: [id(who)] })).status, 200);
  const viewers = { parent };
  viewers.mia = client(db); assert.equal((await viewers.mia.send('login', { login: 'mia', password: 'child-password' })).status, 200);
  assert.equal((await parent.send('pair', {})).status, 200);
  viewers.screen = client(db); viewers.screen.setCookies({ dh_device: parent.cookies().dh_device });
  viewers.miaOnScreen = client(db); viewers.miaOnScreen.setCookies({ dh_device: parent.cookies().dh_device });
  assert.equal((await viewers.miaOnScreen.send('switch', { memberId: id('Mia'), pin: '1234' })).status, 200);
  return { viewers, id };
}
const task = (state, title) => state.occurrences.find(o => o.title === title && o.date === today());

test('room card actions follow the complete and review rules', () => {
  const parent = { id: 'p', role: 'parent' }, child = { id: 'c', role: 'child' };
  const open = { assigneeId: 'c', status: 'open', date: '2026-12-28' };
  assert.deepEqual(roomTaskActions(open, parent, '2026-12-28'), { canComplete: true, canReview: false });
  assert.deepEqual(roomTaskActions(open, child, '2026-12-28'), { canComplete: true, canReview: false });
  assert.equal(roomTaskActions({ ...open, assigneeId: 'x' }, child, '2026-12-28').canComplete, false);
  assert.equal(roomTaskActions({ ...open, date: '2026-12-29' }, parent, '2026-12-28').canComplete, false);
  assert.deepEqual(roomTaskActions(open, null, '2026-12-28'), { canComplete: false, canReview: false });
  assert.deepEqual(roomTaskActions({ ...open, status: 'pending' }, parent, '2026-12-28'), { canComplete: false, canReview: true });
  assert.deepEqual(roomTaskActions({ ...open, status: 'pending' }, child, '2026-12-28'), { canComplete: false, canReview: false });
  assert.equal(completeMessage({ requireApproval: true }), 'Submitted for approval.');
  assert.equal(completeMessage({ requireApproval: false }), 'Nice work. Task completed!');
});

test('the card offers "mark done" exactly when the API accepts it, for every kind of viewer', async () => {
  for (const viewer of ['parent', 'mia', 'screen', 'miaOnScreen']) for (const title of ['Walis', 'Hugas']) {
    const { viewers } = await household(); const who = viewers[viewer];
    const state = (await who.send('state')).body; const o = task(state, title);
    const { canComplete } = roomTaskActions(o, state.user, today());
    const result = await who.send('tasks/complete', { id: o.id });
    assert.equal(result.status === 200, canComplete, `${viewer} completing ${title}: ${result.status} ${result.body.error || ''}`);
  }
});

test('the card offers review exactly when the API accepts it, and a return keeps the note', async () => {
  for (const viewer of ['parent', 'mia', 'screen', 'miaOnScreen']) {
    const { viewers } = await household();
    assert.equal((await viewers.mia.send('tasks/complete', { id: task((await viewers.mia.send('state')).body, 'Walis').id })).status, 200);
    const state = (await viewers[viewer].send('state')).body; const o = task(state, 'Walis');
    assert.equal(o.status, 'pending');
    const { canReview } = roomTaskActions(o, state.user, today());
    const result = await viewers[viewer].send('tasks/review', { id: o.id, decision: 'reject', note: 'Missed the corner.' });
    assert.equal(result.status === 200, canReview, `${viewer} reviewing: ${result.status}`);
    if (canReview) { const back = task((await viewers.parent.send('state')).body, 'Walis'); assert.equal(back.status, 'open'); assert.equal(back.note, 'Missed the corner.'); }
  }
});

test('room cards render the right buttons for parents, children and shared screens', async () => {
  const { viewers } = await household();
  await viewers.mia.send('tasks/complete', { id: task((await viewers.mia.send('state')).body, 'Walis').id });
  const html = state => renderToStaticMarkup(createElement(RoomTasks, { tasks: state.occurrences.filter(o => o.status !== 'done'), data: state, today: today(), act: async () => true }));
  const asParent = html((await viewers.parent.send('state')).body);
  assert.match(asParent, /aria-label="Approve Walis"/); assert.match(asParent, /aria-label="Return Walis"/);
  assert.match(asParent, /aria-label="Mark Hugas done"/); assert.doesNotMatch(asParent, /Open your profile/);
  const asMia = html((await viewers.mia.send('state')).body);
  assert.doesNotMatch(asMia, /Approve|Return|aria-label="Mark/); assert.match(asMia, /Waiting for a parent to review/);
  const screen = html((await viewers.screen.send('state')).body);
  assert.doesNotMatch(screen, /<button/); assert.match(screen, /Open your profile in Household/);
  const { viewers: fresh } = await household();
  const miaFresh = html((await fresh.miaOnScreen.send('state')).body);
  assert.match(miaFresh, /aria-label="Mark Walis done"/); assert.match(miaFresh, /Done · send for review/); assert.doesNotMatch(miaFresh, /Mark Hugas done/);
  assert.match(renderToStaticMarkup(createElement(RoomTasks, { tasks: [], data: { members: [] }, today: today(), act: async () => true })), /No chores due in this room/);
});
