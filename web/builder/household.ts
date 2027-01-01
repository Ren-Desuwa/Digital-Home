import { validatePlan, type Plan } from './model';
import { fromRoomsLayout, type RoomsLayout } from './migrate';
import { readVersions, type LayoutVersion } from './versions';

// Studio runs in two places: inside the household app (same-origin /api) and as a static Vercel
// site with no backend. Anything other than a household JSON response keeps Studio browser-local.
export type HouseholdChore = { id: string; title: string; roomId: string | null; dueToday: number };
export type HouseholdLayout = {
  kind: 'household';
  canEdit: boolean;
  name: string;
  version: number;
  /** The saved Studio layout, or null when the household has not saved one yet. */
  plan: Plan | null;
  /** The original rectangular layout converted for Studio, offered while no Studio layout exists. */
  migrated: { plan: Plan; notes: string[] } | null;
  /** Rooms that chore routines can link to right now (the household's active saved layout). */
  linkableRooms: string[];
  chores: HouseholdChore[];
};
export type StudioBackend = { kind: 'local' } | { kind: 'signed-out'; name: string } | HouseholdLayout;
type Fetch = typeof fetch;
type State = Record<string, any>;

const manilaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function householdLayout(state: State, today = manilaToday()): HouseholdLayout {
  let plan: Plan | null = null, migrated: HouseholdLayout['migrated'] = null;
  if (state.studioPlan) plan = validatePlan(state.studioPlan);
  else if (state.homePlan) migrated = fromRoomsLayout(state.homePlan as RoomsLayout, state.name);
  const due = new Map<string, number>();
  for (const t of state.occurrences || []) if (t.date <= today && t.status !== 'done') due.set(t.choreId, (due.get(t.choreId) || 0) + 1);
  return {
    kind: 'household',
    canEdit: state.user?.role === 'parent',
    name: String(state.name || ''),
    version: Number.isInteger(state.studioPlanVersion) ? state.studioPlanVersion : 0,
    plan, migrated,
    linkableRooms: ((state.studioPlan || state.homePlan)?.rooms || []).map((r: { id: string }) => r.id),
    chores: (state.chores || []).filter((c: State) => !c.archived).map((c: State) => ({ id: c.id, title: c.title, roomId: c.roomId || null, dueToday: due.get(c.id) || 0 })),
  };
}

async function readJson(response: Response): Promise<State | null> {
  if (!response.headers.get('content-type')?.includes('application/json')) return null;
  try { return await response.json(); } catch { return null; }
}

export async function connectHousehold(fetchImpl: Fetch = fetch): Promise<StudioBackend> {
  try {
    const response = await fetchImpl('/api/state', { credentials: 'same-origin', headers: { accept: 'application/json' } });
    const body = response.ok ? await readJson(response) : null;
    if (!body || body.setup) return { kind: 'local' };
    if (body.signedOut) return { kind: 'signed-out', name: String(body.name || '') };
    return householdLayout(body);
  } catch { return { kind: 'local' }; }
}

async function post(path: string, body: unknown, fetchImpl: Fetch) {
  const response = await fetchImpl('/api/' + path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: (await readJson(response)) || ({} as State) };
}

export type SaveResult = { ok: true; version: number; clearedRoomLinks: number } | { ok: false; conflict: boolean; message: string };

export async function saveHouseholdLayout(plan: Plan, version: number, fetchImpl: Fetch = fetch): Promise<SaveResult> {
  try {
    const { status, body } = await post('studio/save', { plan: validatePlan(plan), version }, fetchImpl);
    if (status === 200) return { ok: true, version: body.studioPlanVersion, clearedRoomLinks: body.clearedRoomLinks || 0 };
    return { ok: false, conflict: status === 409, message: body.error || 'The household could not save this home. Please try again.' };
  } catch (error) {
    return { ok: false, conflict: false, message: error instanceof Error && !(error instanceof TypeError) ? error.message : 'The household could not be reached. Your changes are still here.' };
  }
}

export async function linkChoreToRoom(choreId: string, roomId: string | null, fetchImpl: Fetch = fetch) {
  try {
    const { status, body } = await post('chores/set-room', { id: choreId, roomId }, fetchImpl);
    return status === 200 ? '' : body.error || 'The routine could not be linked.';
  } catch { return 'The household could not be reached.'; }
}

// Layout versions shared through the household. Every result carries the household's whole list,
// so each device shows the same versions after any save or delete.
export type VersionsResult = { ok: true; versions: LayoutVersion[] } | { ok: false; message: string };
const versionsFrom = (body: State, fallback: string): VersionsResult => {
  try { return { ok: true, versions: readVersions(body.versions) }; } catch { return { ok: false, message: body.error || fallback }; }
};

export async function loadHouseholdVersions(fetchImpl: Fetch = fetch): Promise<VersionsResult> {
  try {
    const response = await fetchImpl('/api/studio/versions', { credentials: 'same-origin', headers: { accept: 'application/json' } });
    return versionsFrom((await readJson(response)) || {}, 'Your household’s saved versions could not be loaded.');
  } catch { return { ok: false, message: 'The household could not be reached, so saved versions could not be loaded.' }; }
}

export async function saveHouseholdVersion(version: LayoutVersion, fetchImpl: Fetch = fetch): Promise<VersionsResult> {
  try {
    const { status, body } = await post('studio/versions/save', { id: version.id, name: version.name, savedAt: version.savedAt, plan: validatePlan(version.plan) }, fetchImpl);
    return status === 200 ? versionsFrom(body, 'The version was saved, but the list could not be read. Reopen Versions.') : { ok: false, message: body.error || 'The household could not save this version. Please try again.' };
  } catch { return { ok: false, message: 'The household could not be reached, so this version was not saved.' }; }
}

export async function removeHouseholdVersion(id: string, fetchImpl: Fetch = fetch): Promise<VersionsResult> {
  try {
    const { status, body } = await post('studio/versions/remove', { id }, fetchImpl);
    return status === 200 ? versionsFrom(body, 'The version was deleted, but the list could not be read. Reopen Versions.') : { ok: false, message: body.error || 'The household could not delete this version. Please try again.' };
  } catch { return { ok: false, message: 'The household could not be reached, so this version was not deleted.' }; }
}
