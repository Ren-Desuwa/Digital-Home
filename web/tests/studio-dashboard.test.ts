import test from 'node:test';
import assert from 'node:assert/strict';
import { addFloor, emptyPlan, starterPlan, surfaces } from '../builder/model';
import { fromRoomsLayout, type RoomsLayout } from '../builder/migrate';
import { starterHomePlan } from '../lib/home-plan.mjs';
import { WALL_HEIGHT, roomFloors, roomLevel, savedStudioPlan, studioGeometry } from '../components/studio-dashboard';

test('the household view draws one floor per Studio tile, in the tile surface color, owned by its room', () => {
  const plan = starterPlan();
  const { floors } = studioGeometry(plan);
  assert.equal(floors.length, plan.tiles.length);
  const first = plan.tiles[0], floor = floors[0];
  assert.deepEqual([floor.x, floor.z, floor.size, floor.roomId], [first.x * 100, first.z * 100, 100, first.room]);
  assert.equal(floor.color, surfaces.find(s => s.id === first.surface)!.color);
});

test('doors become gaps, walls and windows become low boxes that select a room', () => {
  const plan = starterPlan();
  const { boxes } = studioGeometry(plan);
  const wallBoxes = boxes.filter(b => b.id === b.roomId);
  assert.equal(wallBoxes.length, plan.walls.filter(w => w.kind !== 'door').length);
  assert.ok(wallBoxes.every(b => b.h === WALL_HEIGHT && plan.rooms.some(r => r.id === b.roomId)));
  assert.ok(wallBoxes.some(b => b.label.startsWith('Window of')));
});

test('furniture sits in the room of its tile and rugs are flagged so they paint under other pieces', () => {
  const plan = starterPlan();
  const { boxes } = studioGeometry(plan);
  for (const item of plan.furniture) {
    const piece = boxes.find(b => b.id === item.id)!;
    const tile = plan.tiles.find(t => t.x === item.x && t.z === item.z)!;
    assert.equal(piece.roomId, tile.room, item.id);
    assert.equal(piece.color, item.color);
    assert.equal(Boolean(piece.rug), item.kind === 'rug');
  }
});

test('room labels sit at the middle of each room and report its floor area', () => {
  const { labels } = studioGeometry(starterPlan());
  const living = labels.find(l => l.id === 'living')!;
  // Living room covers x 4–9 and z 5–9 in the starter plan.
  assert.deepEqual([living.x, living.z, living.area], [700, 750, 30]);
  assert.deepEqual(labels.map(l => l.id), ['living', 'kitchen', 'bedroom', 'bathroom']);
});

test('a migrated original layout keeps its room ids, so chore counts per room still match', () => {
  const legacy = starterHomePlan() as RoomsLayout;
  const { plan } = fromRoomsLayout(legacy);
  const { labels } = studioGeometry(plan);
  assert.deepEqual(labels.map(l => l.id).sort(), legacy.rooms.map(r => r.id).sort());
});

test('the dashboard falls back to the rectangular layout when no Studio floor is saved', () => {
  assert.equal(savedStudioPlan({}), null);
  assert.equal(savedStudioPlan({ studioPlan: emptyPlan() }), null);
  assert.equal(savedStudioPlan({ studioPlan: { schema: 3, tiles: [{}], rooms: [{}], walls: [], furniture: [] } }), null);
  const plan = starterPlan();
  assert.equal(savedStudioPlan({ studioPlan: plan }), plan);
});

test('multi-floor Studio homes are drawn one floor at a time, picked by the selected room', () => {
  const plan = addFloor(starterPlan());
  plan.rooms.push({ id: 'loft', name: 'Loft' });
  for (let x = 4; x < 7; x++) for (let z = 5; z < 8; z++) plan.tiles.push({ x, z, surface: 'oak', room: 'loft', level: 1 });
  plan.walls.push({ x: 4, z: 5, axis: 'h', kind: 'tall-window', level: 1 });
  plan.furniture.push({ id: 'loft-bed', kind: 'bed', x: 4, z: 5, rotation: 0, color: '#b4a7b8', level: 1 });
  assert.equal(savedStudioPlan({ studioPlan: plan }), plan);
  assert.equal(roomLevel(plan, 'loft'), 1); assert.equal(roomLevel(plan, 'living'), 0);
  assert.deepEqual(roomFloors(plan, 'loft'), ['Second floor']);
  const ground = studioGeometry(plan), upstairs = studioGeometry(plan, 1);
  assert.equal(ground.floors.length, 90); assert.ok(!ground.boxes.some(b => b.id === 'loft-bed'));
  assert.equal(upstairs.floors.length, 9); assert.deepEqual(upstairs.labels.map(l => l.id), ['loft']);
  assert.equal(upstairs.boxes.find(b => b.id === 'loft-bed')?.roomId, 'loft');
  assert.ok(upstairs.boxes.some(b => b.label === 'Window of Loft'));
});
