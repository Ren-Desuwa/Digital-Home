import { validatePlan, type Plan } from './model';

// Named or timestamped layout versions kept in this browser, separate from the autosaved working layout.
export const VERSIONS_KEY = 'digital-home-studio-versions-v1';
export const MAX_VERSIONS = 20;
/** savedBy is set on versions shared through the household: the name of the parent who saved it. */
export type LayoutVersion = { id: string; name: string; savedAt: string; savedBy?: string; plan: Plan };

// Key order differs between freshly built and validated plans, so compare with sorted keys.
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical((value as Record<string, unknown>)[k])])) : value;
export function sameLayout(a: Plan, b: Plan) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }

export function versionLabel(savedAt: string, locale?: string) {
  const date = new Date(savedAt);
  return Number.isNaN(date.getTime()) ? 'Saved version' : date.toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** A version of the current layout. A blank name falls back to the save time. */
export function createVersion(plan: Plan, name: string, now: Date, id: string): LayoutVersion {
  const savedAt = now.toISOString();
  const trimmed = name.trim().slice(0, 60);
  return { id, name: trimmed || versionLabel(savedAt), savedAt, plan: validatePlan(JSON.parse(JSON.stringify(plan))) };
}

/** Newest first. The oldest versions drop off past the limit so browser storage stays small. */
export function addVersion(list: LayoutVersion[], version: LayoutVersion, limit = MAX_VERSIONS) {
  return [version, ...list.filter(v => v.id !== version.id)].slice(0, limit);
}

export function removeVersion(list: LayoutVersion[], id: string) { return list.filter(v => v.id !== id); }

export function renameVersion(list: LayoutVersion[], id: string, name: string) {
  const trimmed = name.trim().slice(0, 60);
  return trimmed ? list.map(v => v.id === id ? { ...v, name: trimmed } : v) : list;
}

/** The saved version that already matches this layout, if any. */
export function matchingVersion(list: LayoutVersion[], plan: Plan) { return list.find(v => sameLayout(v.plan, plan)); }

/** Parse stored versions. Throws on a malformed list so the caller can leave the stored value untouched. */
export function parseVersions(raw: string | null): LayoutVersion[] {
  return raw ? readVersions(JSON.parse(raw)) : [];
}

/** Check a version list read from storage or from the household. Throws if any entry is malformed. */
export function readVersions(input: unknown): LayoutVersion[] {
  if (!Array.isArray(input) || input.length > 200) throw new Error('Saved versions could not be read.');
  return input.map(entry => {
    const v = entry as LayoutVersion;
    if (!v || typeof v.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(v.id) || typeof v.name !== 'string' || !v.name.trim() || v.name.length > 60 || typeof v.savedAt !== 'string' || Number.isNaN(Date.parse(v.savedAt))) throw new Error('Saved versions could not be read.');
    const by = typeof v.savedBy === 'string' && v.savedBy.trim() ? { savedBy: v.savedBy.trim().slice(0, 60) } : {};
    return { id: v.id, name: v.name.trim(), savedAt: v.savedAt, ...by, plan: validatePlan(v.plan) };
  }).sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
}

/** Browser versions the household does not have yet, by id or by identical layout. Oldest first, ready to copy in order. */
export function versionsToCopy(browser: LayoutVersion[], shared: LayoutVersion[]) {
  return browser.filter(v => !shared.some(x => x.id === v.id || sameLayout(x.plan, v.plan))).reverse();
}

export function serializeVersions(list: LayoutVersion[]) { return JSON.stringify(list); }
