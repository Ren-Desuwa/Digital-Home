'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AppWindow, Armchair, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, BedDouble, Box, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Columns3, CookingPot, DoorOpen, Eraser, Expand, Footprints, Grid2X2, Hand, House, Layers3, LayersMinus, LayersPlus, Leaf, Minus, MousePointer2, Plus, Redo2, RotateCcw, RotateCw, Save, Settings2, Sofa, Sparkles, Square, SquareDashed, Table2, Tent, Trash2, Undo2, X } from 'lucide-react';
import { MAX_FLOORS, MAX_FURNITURE, SIZE, STORAGE_KEY, addFloor, catalog, edgeAt, edgeOnFloor, emptyPlan, floorIsEmpty, footprint, levelOf, placeStairs, placementError, removeTopFloor, roofColors, roofStyles, stairDirection, stairError, stairFootprint, stairwellAt, starterPlan, surfaces, tileKey, validatePlan, wallKey, type Furnishing, type Hit, type Kind, type Plan, type Roof, type Stair, type Wall, type WallKind } from './model';
import type { HomeScene } from './scene';
import { NameInput } from './NameInput';
import { connectHousehold, loadHouseholdVersions, removeHouseholdVersion, saveHouseholdLayout, saveHouseholdVersion, type StudioBackend, type VersionsResult } from './household';
import RoomRoutines from './RoomRoutines';
import { dragTarget, dropPiece, grabPiece, nudgePiece, type Grab } from './drag';
import { MAX_VERSIONS, VERSIONS_KEY, addVersion, createVersion, matchingVersion, parseVersions, removeVersion, sameLayout, serializeVersions, versionLabel, versionsToCopy, type LayoutVersion } from './versions';
import './studio.css';

type Tool = 'select' | 'orbit' | 'floor' | 'room' | 'wall' | 'door' | 'window' | 'stairs' | 'furniture' | 'erase-floor' | 'erase-wall';
type History = { past: Plan[]; present: Plan; future: Plan[] };
const icons = { sofa: Sofa, armchair: Armchair, table: Table2, bed: BedDouble, cabinet: Columns3, cooking: CookingPot, plant: Leaf, rug: SquareDashed };
const tools: { id: Tool; label: string; icon: typeof Square }[] = [
  { id: 'select', label: 'Select', icon: MousePointer2 }, { id: 'floor', label: 'Floors', icon: Grid2X2 }, { id: 'wall', label: 'Walls', icon: Columns3 },
  { id: 'door', label: 'Doors', icon: DoorOpen }, { id: 'window', label: 'Windows', icon: Square }, { id: 'stairs', label: 'Stairs', icon: Footprints }, { id: 'erase-floor', label: 'Erase', icon: Eraser },
];
const roofLabels: Record<Roof['style'], string> = { none: 'No roof', flat: 'Flat', gable: 'Gable', hip: 'Hip' };
/** Ground-floor items leave `level` out, matching the saved layout format. */
const onLevel = (level: number) => level ? { level } : {};
// Small read-only drawing of a saved version's ground floor for the version list.
function PlanThumb({ plan: full }: { plan: Plan }) {
  const plan = { ...full, tiles: full.tiles.filter(t => !levelOf(t)), walls: full.walls.filter(w => !levelOf(w)), furniture: full.furniture.filter(f => !levelOf(f)) };
  const xs = plan.tiles.map(t => t.x), zs = plan.tiles.map(t => t.z);
  const minX = xs.length ? Math.min(...xs) : 0, minZ = zs.length ? Math.min(...zs) : 0;
  const w = xs.length ? Math.max(...xs) - minX + 1 : SIZE, d = zs.length ? Math.max(...zs) - minZ + 1 : SIZE;
  return <svg className="version-thumb" viewBox={`${minX - .5} ${minZ - .5} ${w + 1} ${d + 1}`} aria-hidden="true">
    {plan.tiles.map(t => <rect key={tileKey(t)} x={t.x} y={t.z} width="1" height="1" fill={surfaces.find(s => s.id === t.surface)?.color} />)}
    {plan.furniture.map(f => { const s = footprint(f); return <rect key={f.id} x={f.x + .12} y={f.z + .12} width={s.w - .24} height={s.d - .24} rx=".15" fill={f.color} />; })}
    {plan.walls.map(wl => <line key={wallKey(wl)} x1={wl.x} y1={wl.z} x2={wl.x + (wl.axis === 'h' ? 1 : 0)} y2={wl.z + (wl.axis === 'v' ? 1 : 0)} stroke={wl.kind === 'wall' ? '#655f4f' : '#bb916c'} strokeWidth=".16" />)}
  </svg>;
}
/** Pointer position in floor-plan (viewBox) coordinates, padding and letterboxing included. */
function planPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const matrix = svg.getScreenCTM(); if (!matrix) return null;
  const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return p.x >= 0 && p.x < SIZE && p.y >= 0 && p.y < SIZE ? { x: Math.floor(p.x), z: Math.floor(p.y), px: p.x, pz: p.y } : null;
}
function download(url: string, name: string) { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); }

export default function Studio() {
  const [history, setHistory] = useState<History>(() => ({ past: [], present: starterPlan(), future: [] }));
  const current = useRef(history); current.current = history;
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState<Tool>('select');
  const [mode, setMode] = useState<'build' | 'explore'>('build');
  const [kind, setKind] = useState<Kind>('sofa');
  const [rotation, setRotation] = useState(0);
  const [surface, setSurface] = useState('oak');
  const [roomId, setRoomId] = useState('living');
  const [selected, setSelected] = useState('');
  const [selectedStair, setSelectedStair] = useState('');
  // The floor being built on. Floors above it are hidden while building unless shown with the toggle.
  const [level, setLevel] = useState(0);
  const [showAbove, setShowAbove] = useState(false);
  const [showRoof, setShowRoof] = useState(false);
  const [windowKind, setWindowKind] = useState<WallKind>('window');
  const [stairRotation, setStairRotation] = useState(0);
  const [confirmRemoveFloor, setConfirmRemoveFloor] = useState(false);
  const [moving, setMoving] = useState('');
  const [category, setCategory] = useState('All');
  const [top, setTop] = useState(false);
  const [cutaway, setCutaway] = useState(true);
  const [grid, setGrid] = useState(true);
  const [panel, setPanel] = useState(true);
  const [saved, setSaved] = useState('Loading your home…');
  const [notice, setNotice] = useState('');
  const [newDialog, setNewDialog] = useState(false);
  const [help, setHelp] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [cursor, setCursor] = useState<Hit | null>(null);
  const [keyboardX, setKeyboardX] = useState(4), [keyboardZ, setKeyboardZ] = useState(5);
  const [edgeAxis, setEdgeAxis] = useState<'h' | 'v'>('h');
  const [storageBlocked, setStorageBlocked] = useState(false);
  // Inside the household app Studio saves to the household; elsewhere it stays browser-local.
  const [backend, setBackend] = useState<StudioBackend>({ kind: 'local' });
  const householdVersion = useRef(0);
  const household = backend.kind === 'household' ? backend : null;
  const viewOnly = !!household && !household.canEdit;
  // In the household, versions come from the household and every device shares them; elsewhere they stay in this browser.
  const [versions, setVersions] = useState<LayoutVersion[]>([]);
  const [browserVersions, setBrowserVersions] = useState<LayoutVersion[]>([]);
  const sharedVersions = useRef(false);
  const [versionsBusy, setVersionsBusy] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsBlocked, setVersionsBlocked] = useState(false);
  const [versionName, setVersionName] = useState('');
  const [previewId, setPreviewId] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [planDrag, setPlanDrag] = useState<{ id: string; x: number; z: number; valid: boolean } | null>(null);
  const grab = useRef<Grab | null>(null);
  const planPointer = useRef<{ id: string; x: number; y: number; pointerId: number; dragging: boolean; tile: { x: number; z: number } } | null>(null);
  const suppressClick = useRef(false);
  const sceneHost = useRef<HTMLDivElement>(null);
  const scene = useRef<HomeScene | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDialogElement>(null);
  const painting = useRef(false);
  const savedPlan = useRef('');
  const plan = history.present;
  const preview = versions.find(v => v.id === previewId) || null;
  // While a saved version is previewed, the views show it read-only; the working layout and autosave are untouched.
  const shown = preview ? preview.plan : plan;
  const item = plan.furniture.find(f => f.id === selected);
  const stair = plan.stairs.find(st => st.id === selectedStair);
  const room = plan.rooms.find(r => r.id === roomId) || plan.rooms[0];
  const topLevel = plan.floors.length - 1;
  // A previewed version may have fewer floors than the working layout.
  const viewLevel = Math.min(level, shown.floors.length - 1);
  const floor = plan.floors[Math.min(level, topLevel)];
  const options = { edit: mode === 'build' && !preview, tool: mode === 'build' && !preview ? tool : 'orbit', top, cutaway, grid, selected: preview ? '' : selectedStair || selected, level: viewLevel, above: showAbove, roof: showRoof };
  const callbacks = useRef({ hit: (_hit: Hit, _paint: boolean) => {}, hover: (_hit: Hit | null) => {}, dragStart: (_id: string, _tile: { x: number; z: number }) => false as boolean, dragMove: (_tile: { x: number; z: number }) => {}, drop: (_tile: { x: number; z: number } | null) => {} });

  function commit(next: Plan, paint = false) {
    const h = current.current;
    if (JSON.stringify(next) === JSON.stringify(h.present)) return;
    const nextHistory = { past: paint && painting.current ? h.past : [...h.past.slice(-59), h.present], present: next, future: [] };
    if (paint) painting.current = true;
    setPreviewId('');
    current.current = nextHistory; setHistory(nextHistory); setSaved('Unsaved changes');
  }
  function undo() { setPreviewId(''); const h = current.current; if (!h.past.length) return; setSaved('Unsaved changes'); const next = { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }; current.current = next; setHistory(next); setSelected(''); setMoving(''); painting.current = false; }
  function redo() { setPreviewId(''); const h = current.current; if (!h.future.length) return; setSaved('Unsaved changes'); const next = { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }; current.current = next; setHistory(next); setSelected(''); setMoving(''); }
  function save(p = current.current.present) {
    try { validatePlan(p); const value = JSON.stringify(p); localStorage.setItem(STORAGE_KEY, value); savedPlan.current = value; setSaved('Saved in this browser'); setStorageBlocked(false); return true; }
    catch { setSaved('Couldn’t save on this device'); setNotice('Browser storage is unavailable or full. Export your layout to keep a copy.'); return false; }
  }
  function loadPlan(p: Plan) { const h = { past: [], present: p, future: [] }; current.current = h; setHistory(h); setRoomId(p.rooms[0].id); setLevel(0); savedPlan.current = JSON.stringify(p); }
  /** Build mode starts on one floor with the roof off; Explore shows the whole home with its roof. */
  function switchMode(next: 'build' | 'explore') { setMode(next); setShowAbove(next === 'explore'); setShowRoof(next === 'explore'); if (next === 'explore') setMoving(''); }
  function chooseLevel(next: number) { setLevel(next); setSelected(''); setSelectedStair(''); setMoving(''); setConfirmRemoveFloor(false); scene.current?.hover(null, null, true); }
  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) loadPlan(validatePlan(JSON.parse(raw)));
      setSaved(raw ? 'Saved in this browser' : 'Sample home · make it yours');
    } catch { setStorageBlocked(true); setSaved('Saved layout could not be loaded'); setNotice('Your stored layout was left untouched. Import a backup or start a new home to continue saving.'); }
  }
  async function refreshHousehold() { const next = await connectHousehold(); if (next.kind === 'household') setBackend(next); }
  async function saveHome() {
    if (!household) { if (save()) setNotice('Saved on this browser. Export a copy to use it on another device.'); return; }
    const p = current.current.present; setSaved('Saving to your household…');
    const result = await saveHouseholdLayout(p, householdVersion.current);
    if (result.ok) {
      householdVersion.current = result.version; savedPlan.current = JSON.stringify(p); setSaved('Saved to your household');
      setNotice(result.clearedRoomLinks ? `Saved. ${result.clearedRoomLinks === 1 ? 'One routine was' : `${result.clearedRoomLinks} routines were`} linked to a room that is no longer in this home, so ${result.clearedRoomLinks === 1 ? 'its link was' : 'their links were'} cleared.` : 'Saved to your household. Everyone at home can see it.');
      refreshHousehold();
    } else {
      setSaved(result.conflict ? 'Changed on another device' : 'Not saved');
      setNotice(result.conflict ? 'This home was saved on another device. Export your work, then reload to see the newest layout.' : result.message);
    }
  }
  useEffect(() => {
    let cancelled = false;
    connectHousehold().then(found => {
      if (cancelled) return;
      let local: LayoutVersion[] = [];
      try { local = parseVersions(localStorage.getItem(VERSIONS_KEY)); setBrowserVersions(local); }
      catch { setVersionsBlocked(true); }
      if (found.kind === 'household') {
        setBackend(found); householdVersion.current = found.version;
        sharedVersions.current = true; refreshVersions();
        const p = found.plan || found.migrated?.plan;
        if (p) loadPlan(p);
        setSaved(found.plan ? 'Saved in your household' : found.migrated ? 'Converted from your saved rooms · not saved yet' : found.canEdit ? 'Sample home · save to share it' : 'Sample home');
        if (found.migrated?.notes.length) setNotice(found.migrated.notes.join(' '));
        if (!found.canEdit) switchMode('explore');
      } else {
        setVersions(local);
        if (found.kind === 'signed-out') setNotice('Sign in to Digital Home to save this home for your household. Until then it saves in this browser.');
        loadLocal();
      }
      setReady(true);
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!ready || storageBlocked || household) return;
    const timeout = setTimeout(() => save(plan), 900);
    return () => clearTimeout(timeout);
  }, [plan, ready, storageBlocked, backend.kind]);
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => { if (ready && JSON.stringify(current.current.present) !== savedPlan.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [ready]);
  useEffect(() => {
    if (!ready) return;
    const listener = (e: StorageEvent) => {
      if (e.key === VERSIONS_KEY) { try { const list = parseVersions(e.newValue); setBrowserVersions(list); if (!sharedVersions.current) setVersions(list); setVersionsBlocked(false); } catch { setVersionsBlocked(true); } }
      if (e.key === STORAGE_KEY && e.newValue && e.newValue !== savedPlan.current) { setStorageBlocked(true); setSaved('Changed in another tab'); setNotice('This home changed in another tab. Export your work, then reload to use that version. Automatic saving is paused.'); }
    };
    window.addEventListener('storage', listener); return () => window.removeEventListener('storage', listener);
  }, [ready]);
  useEffect(() => {
    if (!sceneHost.current || fallback) return;
    let disposed = false;
    import('./scene').then(({ HomeScene }) => {
      if (disposed || !sceneHost.current) return;
      try {
        scene.current = new HomeScene(sceneHost.current, current.current.present, options, (h, p) => callbacks.current.hit(h, p), h => callbacks.current.hover(h), () => { painting.current = false; }, { start: (id, tile) => callbacks.current.dragStart(id, tile), move: tile => callbacks.current.dragMove(tile), drop: tile => callbacks.current.drop(tile) });
        setSceneReady(true);
      } catch { setFallback(true); setNotice('3D is unavailable in this browser. You can still build in the interactive floor plan.'); }
    }).catch(() => { if (!disposed) { setFallback(true); setNotice('The 3D view could not load. The floor plan is available.'); } });
    return () => { disposed = true; scene.current?.dispose(); scene.current = null; setSceneReady(false); };
  }, [fallback]);
  useEffect(() => { scene.current?.update(shown, options); }, [shown, tool, top, cutaway, grid, selected, selectedStair, mode, sceneReady, viewLevel, showAbove, showRoof]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea,dialog') || newDialog || help || versionsOpen) return;
      if (preview) { if (e.key === 'Escape') setPreviewId(''); return; }
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrows[e.key] && selected && !selectedStair && mode === 'build' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); const [dx, dz] = arrows[e.key]; const result = nudgePiece(plan, selected, dx, dz);
        if (result.error) setNotice(result.error); else if (result.moved) commit(result.plan); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!viewOnly && (household || !storageBlocked)) saveHome(); }
      if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && mode === 'build') rotate();
      if (e.key === 'Escape') { chooseTool('select'); setSelected(''); setSelectedStair(''); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && (selected || selectedStair) && mode === 'build') { e.preventDefault(); if (selectedStair) removeStair(); else removeItem(); }
    };
    window.addEventListener('keydown', keys); return () => window.removeEventListener('keydown', keys);
  });
  // Opening Versions fetches the household's list again, so saves from other devices show up.
  useEffect(() => { if (versionsOpen && sharedVersions.current) refreshVersions(); }, [versionsOpen]);
  useEffect(() => { if (newDialog || help || versionsOpen) { if (!modalRef.current?.open) modalRef.current?.showModal(); } else modalRef.current?.close(); }, [newDialog, help, versionsOpen]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => {
    if (!plan.rooms.some(r => r.id === roomId)) setRoomId(plan.rooms[0].id);
    if (selected && !plan.furniture.some(f => f.id === selected)) setSelected('');
    if (selectedStair && !plan.stairs.some(st => st.id === selectedStair)) setSelectedStair('');
    if (level > plan.floors.length - 1) setLevel(plan.floors.length - 1);
  }, [plan, roomId, selected, selectedStair, level]);

  function chooseTool(next: Tool) { setTool(next); setMoving(''); painting.current = false; scene.current?.hover(null, null, true); }
  function candidate(hit: Hit): Furnishing { return { id: moving || 'preview', kind, x: hit.x, z: hit.z, rotation, color: moving ? (plan.furniture.find(f => f.id === moving)?.color || catalog[kind].color) : catalog[kind].color, ...onLevel(level) }; }
  /** Stairs placed at a tile start on that tile's corner of the footprint and climb to the floor above. */
  function stairCandidate(hit: Hit): Stair { return { id: 'preview-stairs', x: hit.x, z: hit.z, rotation: stairRotation, level }; }
  /** The wall kind the current edge tool draws. */
  const edgeKind = (): WallKind => tool === 'window' ? windowKind : tool as WallKind;
  function errorFor(hit: Hit) {
    if (tool === 'furniture') return placementError(plan, candidate(hit));
    if (tool === 'stairs') return placeStairs(plan, stairCandidate(hit)).error;
    if (tool === 'floor' && stairwellAt(plan, level, hit.x, hit.z)) return 'Stairs from the floor below come up here.';
    if (['wall', 'door', 'window'].includes(tool)) {
      if (!edgeOnFloor(plan, hit.edge)) return 'Build a floor next to this edge first.';
      const walls = [...plan.walls.filter(w => wallKey(w) !== wallKey(hit.edge)), { ...hit.edge, kind: edgeKind() }];
      if (plan.furniture.some(f => placementError({ ...plan, walls }, f))) return 'Move the furniture crossing this edge first.';
      if (plan.stairs.some(st => stairError({ ...plan, walls }, st))) return 'Walls can’t cross the stairs.';
    }
    return '';
  }
  callbacks.current.hover = hit => {
    setCursor(hit);
    scene.current?.hover(hit, hit && tool === 'furniture' ? candidate(hit) : null, !hit || !errorFor(hit), hit && tool === 'stairs' ? stairCandidate(hit) : null);
  };
  callbacks.current.dragStart = (id, tile) => {
    const piece = plan.furniture.find(f => f.id === id);
    if (!piece || mode !== 'build' || preview) return false;
    grab.current = grabPiece(piece, tile); setSelected(id); return true;
  };
  callbacks.current.dragMove = tile => {
    const piece = plan.furniture.find(f => f.id === grab.current?.id);
    if (!piece || !grab.current) return;
    const ghost = { ...piece, ...dragTarget(piece, grab.current, tile) };
    scene.current?.dragPreview(ghost, !placementError(plan, ghost));
  };
  callbacks.current.drop = tile => {
    const g = grab.current; grab.current = null;
    const piece = plan.furniture.find(f => f.id === g?.id);
    if (!g || !piece || !tile) return;
    const result = dropPiece(plan, g.id, dragTarget(piece, g, tile));
    if (result.error) setNotice(`${result.error} The piece stayed where it was.`); else if (result.moved) commit(result.plan);
  };
  callbacks.current.hit = (hit, paint) => {
    if (mode === 'explore' || tool === 'select' || tool === 'orbit') {
      setSelected(hit.itemId || ''); setSelectedStair(hit.stairId || '');
      const tile = plan.tiles.find(t => tileKey(t) === tileKey({ ...hit, level })); if (tile) setRoomId(tile.room); return;
    }
    const error = errorFor(hit); if (error) { setNotice(error); return; }
    if (tool === 'floor') {
      commit({ ...plan, tiles: [...plan.tiles.filter(t => tileKey(t) !== tileKey(hit)), { x: hit.x, z: hit.z, surface, room: room.id, ...onLevel(level) }] }, paint);
    } else if (tool === 'room') {
      commit({ ...plan, tiles: plan.tiles.map(t => tileKey(t) === tileKey(hit) ? { ...t, room: room.id } : t) }, paint);
    } else if (['wall', 'door', 'window'].includes(tool)) {
      commit({ ...plan, walls: [...plan.walls.filter(w => wallKey(w) !== wallKey(hit.edge)), { ...hit.edge, kind: edgeKind() }] }, paint);
    } else if (tool === 'erase-wall') {
      commit({ ...plan, walls: plan.walls.filter(w => wallKey(w) !== wallKey(hit.edge)) }, paint);
    } else if (tool === 'erase-floor') {
      const tiles = plan.tiles.filter(t => tileKey(t) !== tileKey(hit));
      const next = { ...plan, tiles, walls: plan.walls.filter(w => edgeOnFloor({ ...plan, tiles }, w)) };
      if (plan.furniture.some(f => placementError(next, f))) { setNotice('Move or remove the furniture on this tile first.'); return; }
      if (plan.stairs.some(st => stairError(next, st))) { setNotice('Remove the stairs on this tile first.'); return; }
      commit(next, paint);
    } else if (tool === 'stairs') {
      const id = crypto.randomUUID(), result = placeStairs(plan, { ...stairCandidate(hit), id });
      if (result.error) { setNotice(result.error); return; }
      commit(result.plan); setSelectedStair(id); chooseTool('select');
      setNotice(result.plan.tiles.length < plan.tiles.length ? `Stairs placed. The ${plan.floors[level + 1].name.toLowerCase()} was opened above them.` : `Stairs placed, climbing to the ${plan.floors[level + 1].name.toLowerCase()}.`);
    } else if (tool === 'furniture') {
      if (plan.furniture.length >= MAX_FURNITURE && !moving) { setNotice(`This home can hold up to ${MAX_FURNITURE} furniture pieces.`); return; }
      const f = { ...candidate(hit), id: moving || crypto.randomUUID() };
      commit({ ...plan, furniture: [...plan.furniture.filter(i => i.id !== f.id), f] });
      setSelected(f.id); if (moving) chooseTool('select');
    }
  };
  function rotate() {
    if (tool === 'furniture') { setRotation((rotation + 90) % 360); return; }
    if (tool === 'stairs') { setStairRotation((stairRotation + 90) % 360); return; }
    if (stair) { const result = placeStairs(plan, { ...stair, rotation: (stair.rotation + 90) % 360 }); if (result.error) setNotice(result.error); else commit(result.plan); return; }
    if (item) { const next = { ...item, rotation: (item.rotation + 90) % 360 }; const error = placementError(plan, next); if (error) setNotice(error); else commit({ ...plan, furniture: plan.furniture.map(f => f.id === item.id ? next : f) }); }
  }
  function removeItem() { if (!item) return; commit({ ...plan, furniture: plan.furniture.filter(f => f.id !== item.id) }); setSelected(''); chooseTool('select'); }
  function removeStair() { if (!stair) return; commit({ ...plan, stairs: plan.stairs.filter(st => st.id !== stair.id) }); setSelectedStair(''); setNotice('Stairs removed. The opening above stays until you paint its floor back.'); }
  function addFloorAbove() {
    if (plan.floors.length >= MAX_FLOORS) return;
    const next = addFloor(plan); commit(next); chooseLevel(next.floors.length - 1); setShowAbove(false);
    setNotice(`${next.floors[next.floors.length - 1].name} added. Paint its floor here, then place stairs on the floor below.`);
  }
  function removeFloor() {
    const gone = plan.floors[topLevel]; commit(removeTopFloor(plan)); chooseLevel(Math.min(level, topLevel - 1));
    setNotice(`Removed the ${gone.name.toLowerCase()}. Undo brings it back.`);
  }
  function setRoof(patch: Partial<Roof>) { commit({ ...plan, roof: { ...plan.roof, ...patch } }); if (patch.style) setShowRoof(patch.style !== 'none'); }
  function reset(empty: boolean) { commit(empty ? emptyPlan() : starterPlan()); setRoomId('living'); setSelected(''); setSelectedStair(''); setLevel(0); chooseTool(empty ? 'floor' : 'select'); setNewDialog(false); setStorageBlocked(false); scene.current?.reset(); setNotice(empty ? 'A fresh plot. Start by painting a floor.' : 'Starter home loaded. Make yourself at home.'); }
  function exportPlan() {
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob);
    download(url, 'digital-home-layout.json'); setTimeout(() => URL.revokeObjectURL(url), 1000); setNotice('Layout exported. Import this file to continue on another device.');
  }
  async function importPlan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    try { if (file.size > 1000000) throw new Error('Choose a layout file smaller than 1 MB.'); const next = validatePlan(JSON.parse(await file.text())); commit(next); setRoomId(next.rooms[0].id); setSelected(''); setStorageBlocked(false); chooseTool('select'); setNotice('Layout imported. You can undo to return to your previous home.'); }
    catch (error) { setNotice(error instanceof SyntaxError ? 'That file is not valid JSON.' : (error as Error).message); }
    e.target.value = '';
  }
  function closeDialogs() { setNewDialog(false); setHelp(false); setVersionsOpen(false); setConfirmDelete(''); }
  function writeVersions(change: (list: LayoutVersion[]) => LayoutVersion[]) {
    if (versionsBlocked) { setNotice('Saved versions in this browser could not be read, so they were left untouched. Export your layout to keep a copy.'); return null; }
    try { const list = change(parseVersions(localStorage.getItem(VERSIONS_KEY))); localStorage.setItem(VERSIONS_KEY, serializeVersions(list)); setBrowserVersions(list); setVersions(list); return list; }
    catch { setNotice('Couldn’t save versions on this device. Browser storage may be full or turned off. Export your layout to keep a copy.'); return null; }
  }
  /** Apply a household versions result. Returns the new list, or null after showing why it failed. */
  function applyShared(result: VersionsResult) {
    if (!result.ok) { setNotice(result.message); return null; }
    setVersions(result.versions); return result.versions;
  }
  async function refreshVersions() { const result = await loadHouseholdVersions(); if (result.ok) setVersions(result.versions); else setNotice(result.message); }
  async function saveVersion() {
    const existing = matchingVersion(versions, plan);
    if (existing) { setNotice(`This layout is already saved as “${existing.name}”.`); return; }
    let version: LayoutVersion;
    try { version = createVersion(plan, versionName, new Date(), crypto.randomUUID()); } catch { setNotice('This layout could not be saved as a version.'); return; }
    const full = versions.length >= MAX_VERSIONS;
    const done = () => { setVersionName(''); setNotice(full ? `Saved “${version.name}”. The oldest version was removed to keep ${MAX_VERSIONS}.` : `Saved “${version.name}”.${household ? ' Everyone at home can see it.' : ''}`); };
    if (!household) { if (writeVersions(list => addVersion(list, version))) done(); return; }
    if (viewOnly) return;
    setVersionsBusy(true);
    if (applyShared(await saveHouseholdVersion(version))) done();
    setVersionsBusy(false);
  }
  /** Copy versions saved in this browser before Studio shared them, oldest first. Browser copies stay as they are. */
  async function copyBrowserVersions() {
    const pending = versionsToCopy(browserVersions, versions);
    if (!household || viewOnly || !pending.length) return;
    setVersionsBusy(true);
    let copied = 0, list = versions;
    for (const version of pending) { const next = applyShared(await saveHouseholdVersion(version)); if (!next) break; list = next; copied++; }
    setVersionsBusy(false);
    if (!copied) return;
    const kept = pending.filter(v => list.some(x => x.id === v.id)).length;
    setNotice(`Copied ${copied === 1 ? 'one version' : `${copied} versions`} from this browser to your household.${kept < copied ? ` Only the newest ${MAX_VERSIONS} are kept, so ${copied - kept === 1 ? 'one older version was' : `${copied - kept} older versions were`} left out.` : ''}`);
  }
  function restoreVersion(version: LayoutVersion) {
    closeDialogs(); if (viewOnly) return;
    if (sameLayout(version.plan, plan)) { setPreviewId(''); setNotice('This version is already your current layout.'); return; }
    // Keep the layout being replaced as a version too, so restoring never loses work after the undo history is gone.
    if ((household || !versionsBlocked) && !matchingVersion(versions, plan)) {
      try {
        const keep = createVersion(plan, `Before restoring ${version.name}`, new Date(), crypto.randomUUID());
        if (household) saveHouseholdVersion(keep).then(applyShared); else writeVersions(list => addVersion(list, keep));
      } catch { /* the restore itself can still be undone */ }
    }
    commit(version.plan); setRoomId(version.plan.rooms[0].id); setSelected(''); chooseTool('select');
    setNotice(`Restored “${version.name}”. Undo brings back the layout you had.${household ? ' Save home to share it with your household.' : ''}`);
  }
  async function deleteVersion(version: LayoutVersion) {
    setConfirmDelete('');
    const done = () => { if (previewId === version.id) setPreviewId(''); setNotice(`Deleted “${version.name}”.`); };
    if (!household) { if (writeVersions(list => removeVersion(list, version.id))) done(); return; }
    if (viewOnly) return;
    setVersionsBusy(true);
    if (applyShared(await removeHouseholdVersion(version.id))) done();
    setVersionsBusy(false);
  }
  function cancelPlanDrag() { planPointer.current = null; grab.current = null; setPlanDrag(null); }
  const hint = mode === 'explore' || tool === 'orbit' ? 'Drag to orbit · scroll to zoom · two fingers to pan' : tool === 'furniture' ? `${moving ? 'Move' : 'Place'} ${catalog[kind].name.toLowerCase()} · R to rotate · right-drag to orbit` : tool === 'stairs' ? 'Click a floor tile to place stairs · R turns them · they climb to the floor above' : tool === 'select' ? 'Drag a piece to move it · arrow keys nudge · right-drag to orbit · scroll to zoom' : ['wall', 'door', 'window', 'erase-wall'].includes(tool) ? 'Choose a tile edge · drag to draw walls · right-drag to orbit' : 'Click or drag across tiles · right-drag to orbit · scroll to zoom';
  const keyboardHit: Hit = { x: keyboardX, z: keyboardZ, edge: { x: keyboardX, z: keyboardZ, axis: edgeAxis, kind: 'wall', ...onLevel(level) }, ...onLevel(level) };
  const stairsUp = shown.stairs.filter(st => st.level === viewLevel), stairsDown = shown.stairs.filter(st => st.level + 1 === viewLevel);

  return <main className="studio">
    <header className="studio-header">
      <a className="studio-brand" href="/" aria-label="Digital Home studio"><span className="brand-mark"><House size={22} strokeWidth={1.7} /></span><span>digital home<small>A LITTLE SPACE TO MAKE YOURS</small></span></a>
      <nav className="studio-mode" aria-label="Studio mode"><button className={mode === 'build' ? 'active' : ''} aria-pressed={mode === 'build'} disabled={viewOnly} title={viewOnly ? 'Only parents can edit the household home' : undefined} onClick={() => switchMode('build')}><Box size={15} />Build mode</button><button className={mode === 'explore' ? 'active' : ''} aria-pressed={mode === 'explore'} onClick={() => switchMode('explore')}><House size={15} />Explore</button></nav>
      <div className="header-actions"><button className="studio-icon help-button" aria-label="How to build" onClick={() => setHelp(true)}><CircleHelp size={19} /></button><button className="studio-button save-button" aria-label="Save home" disabled={!ready || viewOnly || (storageBlocked && !household)} onClick={saveHome}><Save size={16} /><span>Save home</span></button><span className="studio-avatar" aria-label="Your personal studio">R</span></div>
    </header>
    <div className="studio-titlebar"><div><div className="studio-eyebrow"><span />YOUR HOME STUDIO</div><h1>Your home, your way<span>.</span></h1><p>A little imagination. A place that feels like you.</p></div><button className="new-home studio-button secondary" onClick={() => setNewDialog(true)}><Plus size={16} />New home</button></div>
    <div className="studio-workspace">
      <aside className={`studio-catalog ${mode === 'explore' ? 'exploring' : ''}`} aria-label="Building catalog">
        <div className="catalog-heading"><h2>Make yourself at home</h2><Sparkles size={17} /></div>
        {mode === 'explore' ? <div className="explore-note"><House size={32} /><h3>Room to breathe.</h3><p>Take a look around. Drag the house to rotate, or select a room to see its details.</p>{!viewOnly && <button className="studio-button secondary" onClick={() => switchMode('build')}>Back to building</button>}</div> : <>
          <span className="catalog-label">FLOORS</span>
          <div className="floor-list" role="group" aria-label="Floors">{[...plan.floors].reverse().map(f => <button key={f.level} aria-pressed={level === f.level} className={level === f.level ? 'active' : ''} onClick={() => chooseLevel(f.level)}><Layers3 size={14} /><span>{f.name}</span><small>{plan.tiles.filter(t => levelOf(t) === f.level).length} m²</small></button>)}</div>
          <div className="floor-actions"><button disabled={plan.floors.length >= MAX_FLOORS} title={plan.floors.length >= MAX_FLOORS ? `Up to ${MAX_FLOORS} floors` : undefined} onClick={addFloorAbove}><LayersPlus size={14} />Add floor</button>{plan.floors.length > 1 && (confirmRemoveFloor ? <button className="danger" onClick={() => { setConfirmRemoveFloor(false); removeFloor(); }}>Remove {plan.floors[topLevel].name.toLowerCase()}?</button> : <button onClick={() => floorIsEmpty(plan, topLevel) ? removeFloor() : setConfirmRemoveFloor(true)}><LayersMinus size={14} />Remove top floor</button>)}</div>
          <label className="floor-name">Floor name<NameInput maxLength={40} value={floor.name} onCommit={name => commit({ ...plan, floors: plan.floors.map(f => f.level === floor.level ? { ...f, name } : f) })} /></label>
          <span className="catalog-label">THE FOUNDATIONS</span>
          <div className="build-tools">{tools.map(({ id, label, icon: Icon }) => <button key={id} aria-pressed={tool === id || id === 'erase-floor' && tool === 'erase-wall'} className={tool === id || id === 'erase-floor' && tool === 'erase-wall' ? 'active' : ''} onClick={() => chooseTool(id)}><Icon size={21} strokeWidth={1.5} /><span>{label}</span></button>)}</div>
          {['floor', 'room'].includes(tool) && <div className="material-section"><label className="catalog-label" htmlFor="paint-room">PAINT INTO ROOM</label><select id="paint-room" value={room.id} onChange={e => setRoomId(e.target.value)}>{plan.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select><span className="catalog-label">FLOOR FINISH</span><div className="surface-swatches">{surfaces.map(s => <button key={s.id} title={s.label} aria-label={s.label} aria-pressed={surface === s.id} style={{ background: s.color }} className={surface === s.id ? 'active' : ''} onClick={() => setSurface(s.id)}>{surface === s.id && <Check size={17} />}</button>)}</div><small>{surfaces.find(s => s.id === surface)?.label} · one tile = 1 m²</small></div>}
          {tool === 'window' && <div className="erase-options" role="group" aria-label="Window style"><button aria-pressed={windowKind === 'window'} className={windowKind === 'window' ? 'active' : ''} onClick={() => setWindowKind('window')}><Square size={13} /> Window</button><button aria-pressed={windowKind === 'tall-window'} className={windowKind === 'tall-window' ? 'active' : ''} onClick={() => setWindowKind('tall-window')}><AppWindow size={13} /> Tall window</button><small>{windowKind === 'window' ? 'A window above a sill, like the starter home’s.' : 'Floor-to-ceiling glass.'}</small></div>}
          {tool === 'stairs' && <div className="erase-options">{level < topLevel ? <><button onClick={rotate}><RotateCw size={13} /> Turn stairs · {stairRotation}°</button><small>Stairs are 1 × 3 m and climb from the {floor.name.toLowerCase()} to the {plan.floors[level + 1].name.toLowerCase()}. Placing them opens the floor above.</small></> : <><button disabled={plan.floors.length >= MAX_FLOORS} onClick={addFloorAbove}><LayersPlus size={13} /> Add a floor above</button><small>Stairs climb to the floor above, so add one first.</small></>}</div>}
          {tool.startsWith('erase') && <div className="erase-options"><button className={tool === 'erase-floor' ? 'active' : ''} aria-pressed={tool === 'erase-floor'} onClick={() => chooseTool('erase-floor')}>Floor tiles</button><button className={tool === 'erase-wall' ? 'active' : ''} aria-pressed={tool === 'erase-wall'} onClick={() => chooseTool('erase-wall')}>Wall edges</button><small>Select a furniture piece to remove it.</small></div>}
          <div className="catalog-divider" />
          <div className="furniture-heading"><span className="catalog-label">THE LITTLE DETAILS</span><span>{Object.keys(catalog).length} pieces</span></div>
          <div className="catalog-categories" aria-label="Furniture categories">{['All', 'Living', 'Bedroom', 'Kitchen', 'Decor'].map(c => <button key={c} className={category === c ? 'active' : ''} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</div>
          <div className="furniture-catalog">{(Object.entries(catalog) as [Kind, typeof catalog[Kind]][]).filter(([, spec]) => category === 'All' || category === spec.category).map(([id, spec]) => { const Icon = icons[spec.icon as keyof typeof icons]; return <button key={id} className={tool === 'furniture' && kind === id ? 'active' : ''} aria-pressed={tool === 'furniture' && kind === id} onClick={() => { chooseTool('furniture'); setKind(id); setRotation(0); setSelected(''); }}><span className={`furniture-art art-${id}`}><Icon size={42} strokeWidth={1.2} style={{ color: spec.color }} /></span><strong>{spec.name}</strong><small>{spec.w} × {spec.d} m</small></button>; })}</div>
          {tool === 'furniture' && <button className="rotate-placement studio-button secondary" onClick={rotate}><RotateCw size={15} />Rotate piece <span>{rotation}°</span></button>}
          <div className="catalog-divider" />
          <span className="catalog-label">THE ROOF</span>
          <div className="erase-options" role="group" aria-label="Roof style">{roofStyles.map(st => <button key={st} aria-pressed={plan.roof.style === st} className={plan.roof.style === st ? 'active' : ''} onClick={() => setRoof({ style: st })}>{st === 'none' ? <X size={13} /> : <Tent size={13} />} {roofLabels[st]}</button>)}</div>
          {plan.roof.style !== 'none' && <><div className="surface-swatches roof-swatches">{roofColors.map(c => <button key={c.id} title={c.label} aria-label={`${c.label} roof`} aria-pressed={plan.roof.color === c.id} style={{ background: c.id }} className={plan.roof.color === c.id ? 'active' : ''} onClick={() => setRoof({ color: c.id })}>{plan.roof.color === c.id && <Check size={15} />}</button>)}</div>
            {plan.roof.style === 'gable' && <label className="floor-name">Ridge<select value={plan.roof.ridge} onChange={e => setRoof({ ridge: e.target.value as Roof['ridge'] })}><option value="auto">Along the longer side</option><option value="x">Left to right</option><option value="z">Front to back</option></select></label>}
            <small className="roof-note">The roof covers every floor with nothing built above it. Turn it on or off with the Roof switch on the view.</small></>}
        </>}
        <div className="catalog-bottom"><Leaf size={16} /><p>Small touches.<br /><strong>Very you.</strong></p></div>
      </aside>
      <section className="studio-viewport" aria-label="Home design workspace">
        <div className="viewport-toolbar"><div className="home-name"><House size={17} /><NameInput aria-label="Home name" maxLength={70} value={plan.name} onCommit={name => commit({ ...plan, name })} /><ChevronDown size={13} /></div><label className="floor-badge"><Layers3 size={13} /><select aria-label="Floor shown" value={viewLevel} onChange={e => chooseLevel(Number(e.target.value))}>{shown.floors.map(f => <option key={f.level} value={f.level}>{f.name}</option>)}</select></label><div className="history-controls"><button className="studio-icon" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.past.length} onClick={undo}><Undo2 size={17} /></button><button className="studio-icon" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 size={17} /></button><span /><button className="studio-icon" aria-label={panel ? 'Hide room details' : 'Show room details'} aria-pressed={panel} onClick={() => setPanel(!panel)}><Settings2 size={17} /></button></div></div>
        <div className={`scene-area tool-${tool}`}>
          {!fallback && <div className="three-host" ref={sceneHost} />}
          {!fallback && !sceneReady && <div className="scene-loading"><House size={28} /><span>Opening your little home…</span></div>}
          {fallback && <svg className={`floorplan ${mode === 'build' && tool === 'select' && !preview ? 'can-drag' : ''}`} viewBox="-1 -1 22 22" role="group" aria-label="Interactive floor plan"
            onPointerDown={e => { if (!e.isPrimary) cancelPlanDrag(); }}
            onPointerMove={e => {
              const t = planPoint(e.currentTarget, e.clientX, e.clientY); if (t) setCursor({ x: t.x, z: t.z, edge: edgeAt(t.px, t.pz, viewLevel), ...onLevel(viewLevel) });
              const p = planPointer.current; if (!p || e.pointerId !== p.pointerId) return;
              if (!p.dragging && Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 4) { p.dragging = true; setSelected(p.id); }
              const piece = plan.furniture.find(f => f.id === p.id);
              if (p.dragging && t && piece && grab.current) { p.tile = { x: t.x, z: t.z }; const target = dragTarget(piece, grab.current, t); setPlanDrag({ id: piece.id, ...target, valid: !placementError(plan, { ...piece, ...target }) }); }
            }}
            onPointerUp={e => {
              const p = planPointer.current; if (!p || e.pointerId !== p.pointerId) return;
              if (p.dragging) { suppressClick.current = true; setTimeout(() => { suppressClick.current = false; }, 0); callbacks.current.drop(p.tile); }
              planPointer.current = null; grab.current = null; setPlanDrag(null);
            }}
            onPointerCancel={cancelPlanDrag}>
            {Array.from({ length: SIZE * SIZE }, (_, i) => {
              const x = i % SIZE, z = Math.floor(i / SIZE), t = shown.tiles.find(t => t.x === x && t.z === z && levelOf(t) === viewLevel);
              // On upper floors, the floor below shows faintly so the new storey can line up with it.
              const below = !t && viewLevel > 0 && shown.tiles.some(t => t.x === x && t.z === z && levelOf(t) === viewLevel - 1);
              const well = !t && !!stairwellAt(shown, viewLevel, x, z);
              return <rect key={i} x={x} y={z} width=".99" height=".99" fill={t ? surfaces.find(s => s.id === t.surface)!.color : well ? '#e8dfcf' : below ? '#c4ccb5' : '#d4dbc8'} stroke={grid ? '#b5bfa9' : 'none'} strokeWidth=".025" onClick={() => !suppressClick.current && callbacks.current.hit(cursor && cursor.x === x && cursor.z === z ? cursor : { x, z, edge: { x, z, axis: edgeAxis, kind: 'wall', ...onLevel(viewLevel) }, ...onLevel(viewLevel) }, false)}><title>{t ? shown.rooms.find(r => r.id === t.room)?.name : well ? 'Stairwell' : 'Empty tile'} · {x}, {z}</title></rect>;
            })}
            {stairsUp.map(st => { const { w, d } = stairFootprint(st), dir = stairDirection(st.rotation), cx = st.x + w / 2, cz = st.z + d / 2; return <g key={st.id} className="plan-stairs" onClick={e => { e.stopPropagation(); if (!suppressClick.current) callbacks.current.hit({ x: st.x, z: st.z, edge: edgeAt(st.x, st.z, viewLevel), stairId: st.id, ...onLevel(viewLevel) }, false); }}>
              <rect x={st.x + .06} y={st.z + .06} width={w - .12} height={d - .12} fill="#d8c3a5" stroke={st.id === selectedStair ? '#a06c45' : '#8f6f52'} strokeWidth={st.id === selectedStair ? .09 : .03} />
              {Array.from({ length: 11 }, (_, i) => { const f = (i + 1) / 12; return dir.dx ? <line key={i} x1={st.x + (dir.dx > 0 ? f : 1 - f) * w} y1={st.z + .1} x2={st.x + (dir.dx > 0 ? f : 1 - f) * w} y2={st.z + d - .1} stroke="#8f6f52" strokeWidth=".02" /> : <line key={i} x1={st.x + .1} y1={st.z + (dir.dz > 0 ? f : 1 - f) * d} x2={st.x + w - .1} y2={st.z + (dir.dz > 0 ? f : 1 - f) * d} stroke="#8f6f52" strokeWidth=".02" />; })}
              <line x1={cx - dir.dx} y1={cz - dir.dz} x2={cx + dir.dx * 1.1} y2={cz + dir.dz * 1.1} stroke="#5d4a37" strokeWidth=".07" markerEnd="url(#stair-arrow)" /><text x={cx} y={cz + (dir.dz ? 0 : .55)} fontSize=".26" textAnchor="middle" fill="#3c483c" pointerEvents="none">Up</text><title>Stairs up to the {shown.floors[st.level + 1]?.name.toLowerCase()}</title></g>; })}
            {stairsDown.map(st => { const { w, d } = stairFootprint(st); return <g key={st.id} pointerEvents="none"><rect x={st.x + .06} y={st.z + .06} width={w - .12} height={d - .12} fill="none" stroke="#8f6f52" strokeWidth=".04" strokeDasharray=".15 .1" /><text x={st.x + w / 2} y={st.z + d / 2 + .1} fontSize=".26" textAnchor="middle" fill="#5d4a37">Down</text></g>; })}
            <defs><marker id="stair-arrow" viewBox="0 0 4 4" refX="2" refY="2" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L4 2L0 4z" fill="#5d4a37" /></marker></defs>
            {shown.furniture.filter(f => levelOf(f) === viewLevel).map(f => { const { w, d } = footprint(f); return <g key={f.id} opacity={planDrag?.id === f.id ? .35 : 1}
              onPointerDown={e => { if (preview || mode !== 'build' || tool !== 'select' || e.button !== 0 || !e.isPrimary) return; const svg = e.currentTarget.ownerSVGElement; if (!svg) return; svg.setPointerCapture(e.pointerId); const t = planPoint(svg, e.clientX, e.clientY); planPointer.current = { id: f.id, x: e.clientX, y: e.clientY, pointerId: e.pointerId, dragging: false, tile: t ? { x: t.x, z: t.z } : { x: f.x, z: f.z } }; grab.current = grabPiece(f, planPointer.current.tile); }}
              onClick={e => { e.stopPropagation(); if (!suppressClick.current) callbacks.current.hit({ x: f.x, z: f.z, edge: edgeAt(f.x, f.z, viewLevel), itemId: f.id, ...onLevel(viewLevel) }, false); }}><rect x={f.x + .08} y={f.z + .08} width={w - .16} height={d - .16} rx=".12" fill={f.color} stroke={f.id === selected ? '#a06c45' : '#736b5a'} strokeWidth={f.id === selected ? .09 : .025} /><text x={f.x + w / 2} y={f.z + d / 2 + .1} fontSize=".26" textAnchor="middle" fill="#3c483c" pointerEvents="none">{catalog[f.kind].name.split(' ').at(-1)}</text></g>; })}
            {planDrag && (() => { const f = plan.furniture.find(i => i.id === planDrag.id); if (!f) return null; const { w, d } = footprint(f); return <rect x={planDrag.x + .08} y={planDrag.z + .08} width={w - .16} height={d - .16} rx=".12" fill={planDrag.valid ? '#71906a8c' : '#d57b658c'} stroke={planDrag.valid ? '#496347' : '#a8543f'} strokeWidth=".06" strokeDasharray=".18 .12" pointerEvents="none" />; })()}
            {shown.walls.filter(w => levelOf(w) === viewLevel).map(w => <line key={wallKey(w)} x1={w.x} y1={w.z} x2={w.x + (w.axis === 'h' ? 1 : 0)} y2={w.z + (w.axis === 'v' ? 1 : 0)} stroke={w.kind === 'door' ? '#bb916c' : w.kind === 'wall' ? '#655f4f' : '#7caaa7'} strokeWidth={w.kind === 'wall' ? .12 : w.kind === 'tall-window' ? .1 : .07} strokeDasharray={w.kind === 'door' ? '.2 .2' : w.kind === 'tall-window' ? '.08 .04' : undefined} pointerEvents="none" />)}
            {cursor && <rect x={cursor.x} y={cursor.z} width="1" height="1" fill="#6d87674a" pointerEvents="none" />}
          </svg>}
          <div className="view-switch"><button className={!top && !fallback ? 'active' : ''} aria-pressed={!top && !fallback} onClick={() => { if (fallback) setFallback(false); setTop(false); }}><Box size={14} />3D view</button><button className={top || fallback ? 'active' : ''} aria-pressed={top || fallback} onClick={() => setTop(true)}><Grid2X2 size={14} />Floor plan</button></div>
          <div className="plot-label"><span />20 × 20 m plot</div>
          {preview && <div className="version-banner" role="status"><span>Previewing <strong>{preview.name}</strong> · {versionLabel(preview.savedAt)}</span><div><button className="studio-button" disabled={viewOnly} onClick={() => restoreVersion(preview)}><RotateCcw size={14} />Restore this version</button><button className="studio-button secondary" onClick={() => setPreviewId('')}>Back to my home</button></div></div>}
          {panel && !preview && <aside className="room-inspector" aria-label="Room details"><div className="inspector-eyebrow">{stair ? 'SELECTED STAIRS' : item ? 'SELECTED PIECE' : 'A PLACE FOR EVERYDAY'}<button className="studio-icon" aria-label="Close details" onClick={() => setPanel(false)}><X size={13} /></button></div>{stair ? <>
            <h2>Stairs</h2><p>{plan.floors[stair.level].name} to {plan.floors[stair.level + 1]?.name.toLowerCase()} · {stairFootprint(stair).w} × {stairFootprint(stair).d} m</p>
            <div className="item-actions"><button onClick={() => chooseLevel(stair.level + 1)}><ArrowUpFromLine size={15} />Go up</button>{mode === 'build' && <><button onClick={rotate}><RotateCw size={15} />Turn</button><button onClick={removeStair}><Trash2 size={15} />Remove</button></>}</div>
          </> : item ? <>
            <h2>{catalog[item.kind].name}</h2><p>{footprint(item).w} × {footprint(item).d} m · {item.rotation}°</p>
            {mode === 'build' && <><label className="item-color">Finish<input type="color" aria-label="Furniture color" value={item.color} onChange={e => commit({ ...plan, furniture: plan.furniture.map(f => f.id === item.id ? { ...f, color: e.target.value } : f) })} /></label><div className="item-actions"><button onClick={() => { setKind(item.kind); setRotation(item.rotation); setMoving(item.id); setTool('furniture'); }}><Expand size={15} />Move</button><button onClick={rotate}><RotateCw size={15} />Rotate</button><button onClick={removeItem}><Trash2 size={15} />Remove</button></div></>}
          </> : <>
            <select className="room-select" aria-label="Selected room" value={room.id} onChange={e => setRoomId(e.target.value)}>{plan.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select><p>{plan.tiles.filter(t => t.room === room.id).length} m² <span>·</span> {plan.floors.filter(f => plan.tiles.some(t => t.room === room.id && levelOf(t) === f.level)).map(f => f.name).join(', ') || floor.name}</p>
            {mode === 'build' && <details><summary>Room settings</summary><label>Room name<NameInput maxLength={60} value={room.name} onCommit={name => commit({ ...plan, rooms: plan.rooms.map(r => r.id === room.id ? { ...r, name } : r) })} /></label><button className="inspector-text-button" onClick={() => chooseTool('room')}>Paint tiles into this room</button><button className="inspector-text-button" disabled={plan.rooms.length >= 30} onClick={() => { const id = crypto.randomUUID(); commit({ ...plan, rooms: [...plan.rooms, { id, name: `Room ${plan.rooms.length + 1}` }] }); setRoomId(id); chooseTool('room'); }}>+ Add a room</button></details>}
            {household && <RoomRoutines home={household} roomId={room.id} onChanged={refreshHousehold} onNotice={setNotice} />}
            <div className="inspector-note"><Leaf size={15} /><span>A little room to make<br />good things happen.</span></div>
          </>}</aside>}
          <div className="scene-bottom"><div className="camera-tools"><button className={`studio-icon ${tool === 'orbit' ? 'active' : ''}`} aria-label="Camera mode" aria-pressed={tool === 'orbit'} onClick={() => chooseTool(tool === 'orbit' ? 'select' : 'orbit')}><Hand size={17} /></button><span /><button className="studio-icon" aria-label="Rotate view left" onClick={() => scene.current?.orbit(Math.PI / 6)}><RotateCcw size={17} /></button><button className="studio-icon" aria-label="Rotate view right" onClick={() => scene.current?.orbit(-Math.PI / 6)}><RotateCw size={17} /></button><span /><button className="studio-icon" aria-label="Zoom out" onClick={() => scene.current?.zoom(.85)}><Minus size={17} /></button><button className="studio-icon" aria-label="Zoom in" onClick={() => scene.current?.zoom(1.18)}><Plus size={17} /></button><button className="studio-icon" aria-label="Reset camera" onClick={() => scene.current?.reset()}><Expand size={16} /></button></div><div className="view-toggles">{shown.floors.length > 1 && <button className="studio-button secondary wall-toggle" aria-label="Show floors above" aria-pressed={showAbove} onClick={() => setShowAbove(!showAbove)}><Layers3 size={15} /><span>Floors above</span><span className={`tiny-switch ${showAbove ? 'on' : ''}`} /></button>}{shown.roof.style !== 'none' && <button className="studio-button secondary wall-toggle" aria-label="Show roof" aria-pressed={showRoof} onClick={() => setShowRoof(!showRoof)}><Tent size={15} /><span>Roof</span><span className={`tiny-switch ${showRoof ? 'on' : ''}`} /></button>}<button className="studio-button secondary wall-toggle" aria-label="Cutaway walls" aria-pressed={cutaway} onClick={() => setCutaway(!cutaway)}><Layers3 size={15} /><span>{cutaway ? 'Cutaway walls' : 'Full walls'}</span><span className={`tiny-switch ${cutaway ? 'on' : ''}`} /></button></div></div>
        </div>
        <div className="viewport-footer"><span className="interaction-hint"><MousePointer2 size={13} />{hint}</span><button aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2X2 size={14} />Grid {grid ? 'on' : 'off'}</button></div>
        <details className="keyboard-placement"><summary>Precise placement & keyboard controls</summary><div><label>Column<input type="number" min="0" max={SIZE - 1} value={keyboardX} onChange={e => setKeyboardX(Math.max(0, Math.min(SIZE - 1, Number(e.target.value) || 0)))} /></label><label>Row<input type="number" min="0" max={SIZE - 1} value={keyboardZ} onChange={e => setKeyboardZ(Math.max(0, Math.min(SIZE - 1, Number(e.target.value) || 0)))} /></label><label>Edge<select value={edgeAxis} onChange={e => setEdgeAxis(e.target.value as 'h' | 'v')}><option value="h">Top</option><option value="v">Left</option></select></label><button className="studio-button secondary" disabled={mode !== 'build' || tool === 'orbit'} onClick={() => callbacks.current.hit(keyboardHit, false)}>{tool === 'select' ? 'Select tile' : 'Apply tool'}</button><button className="studio-button secondary" onClick={() => setFallback(!fallback)}>{fallback ? 'Try 3D' : 'Use 2D plan'}</button></div><button className="inspector-text-button" onClick={() => setHelp(true)}>How to build</button><small>Choose a tool or furniture piece, then apply it at these coordinates. R rotates; Ctrl/Cmd+Z undoes.</small></details>
      </section>
    </div>
    <footer className="studio-bottom"><span className="save-state" role="status"><span className={saved.startsWith('Saved') ? 'saved' : ''} />{saved}</span><span className="local-note">{household ? household.canEdit ? 'Shared with your household · save to update everyone' : 'Your household’s home · only parents can edit' : 'Your private sketchbook · layouts stay on this browser'}</span><div><button onClick={() => setVersionsOpen(true)}><Layers3 size={14} />Versions{versions.length ? ` (${versions.length})` : ''}</button><button onClick={exportPlan}><ArrowDownToLine size={14} />Export</button><button onClick={() => importInput.current?.click()}><ArrowUpFromLine size={14} />Import</button><button onClick={() => { if (scene.current) download(scene.current.snapshot(), 'our-little-home.png'); else setNotice('Switch to the 3D view to save a picture.'); }}><SquareDashed size={14} />Snapshot</button></div></footer>
    <input ref={importInput} type="file" accept=".json,application/json" hidden aria-label="Import layout file" onChange={importPlan} />
    {notice && <div className="studio-toast" role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={15} /></button></div>}
    <dialog ref={modalRef} className="studio-dialog" aria-labelledby="studio-dialog-title" onCancel={closeDialogs} onClick={e => { if (e.target === e.currentTarget) closeDialogs(); }}><button className="dialog-close studio-icon" aria-label="Close dialog" onClick={closeDialogs}><X size={18} /></button>{versionsOpen ? <><span className="dialog-symbol"><Layers3 size={28} /></span><h2 id="studio-dialog-title">Layout versions</h2>
      <p>{household ? <>Keep a copy of this layout before trying something new. Versions are shared with your household on every device, up to {MAX_VERSIONS}.{viewOnly ? ' Only parents can save or delete them.' : ' Restoring one can be undone.'}</> : <>Keep a copy of this layout before trying something new. Versions stay in this browser, up to {MAX_VERSIONS}. Restoring one can be undone.</>}</p>
      {!viewOnly && <form className="version-save" onSubmit={e => { e.preventDefault(); saveVersion(); }}><input aria-label="Version name" maxLength={60} placeholder="Name this version (optional)" value={versionName} onChange={e => setVersionName(e.target.value)} /><button className="studio-button" type="submit" disabled={versionsBusy || (!household && versionsBlocked)}><Save size={15} />Save version</button></form>}
      {!household && versionsBlocked && <small className="version-warning">Saved versions in this browser could not be read, so they were left untouched.</small>}
      {household && !viewOnly && versionsToCopy(browserVersions, versions).length > 0 && <p className="version-copy"><span>{versionsToCopy(browserVersions, versions).length === 1 ? 'One version is' : `${versionsToCopy(browserVersions, versions).length} versions are`} saved only in this browser.</span><button className="studio-button secondary" disabled={versionsBusy} onClick={copyBrowserVersions}>Copy to household</button></p>}
      {versions.length ? <ul className="version-list">{versions.map(v => <li key={v.id} className={v.id === previewId ? 'active' : ''}><PlanThumb plan={v.plan} /><div><strong>{v.name}</strong><small>{versionLabel(v.savedAt)}{v.savedBy ? ` · by ${v.savedBy}` : ''} · {v.plan.furniture.length} pieces{sameLayout(v.plan, plan) ? ' · current layout' : ''}</small><span className="version-actions"><button onClick={() => { setPreviewId(v.id); closeDialogs(); }}>Preview</button><button disabled={viewOnly} onClick={() => restoreVersion(v)}>Restore</button>{viewOnly ? null : confirmDelete === v.id ? <button className="danger" disabled={versionsBusy} onClick={() => deleteVersion(v)}>Confirm delete</button> : <button onClick={() => setConfirmDelete(v.id)}>Delete</button>}</span></div></li>)}</ul> : <p className="version-empty">No saved versions yet.</p>}
    </> : newDialog ? <><span className="dialog-symbol"><House size={28} /></span><h2 id="studio-dialog-title">A fresh beginning.</h2><p>Start with a cozy little home or a blank canvas. Export your current layout to keep a separate copy. You can undo this change.</p><button className="new-option" onClick={() => reset(false)}><House size={24} /><span><strong>A little starter home</strong><small>Four rooms, a few favorite pieces. Make it yours.</small></span><ChevronRight size={18} /></button><button className="new-option" onClick={() => reset(true)}><Grid2X2 size={24} /><span><strong>An empty plot</strong><small>20 × 20 tiles and all the possibilities.</small></span><ChevronRight size={18} /></button><button className="inspector-text-button" onClick={exportPlan}>Export current home first</button></> : <><span className="dialog-symbol"><Sparkles size={28} /></span><h2 id="studio-dialog-title">Make a little space.</h2><p>Choose Floors and paint tiles. Each tile is one square meter. Choose Walls, Doors or Windows and place them along tile edges. Windows come with a sill or as tall floor-to-ceiling glass.</p><p>Add floor builds a new storey above. Pick a floor in the Floors list to build on it; floors above it are hidden until you turn on Floors above. Stairs are 1 × 3 m and climb to the next floor; placing them opens the floor above. Choose a roof style under The roof. It covers every floor with nothing built above it, and Explore shows it.</p><p>Pick a furniture piece, point to a floor and click to place. Press R to rotate it. With Select, drag a placed piece to move it: it snaps to the grid and stays put if something is in the way. Select a piece to rotate, recolor or remove it, or nudge it one tile with the arrow keys.</p><p>Right-drag to orbit. Scroll to zoom. On touchscreens, tap to place, drag a piece with one finger, use two fingers to zoom/pan, and choose Camera mode to orbit with one finger.</p><p>{household ? 'Save home shares your layout with your household. Use Versions to keep named copies everyone at home can preview; parents can restore them. Export/import keeps a file copy.' : 'Changes save in this browser. Use Versions to keep named copies you can preview and restore. Export/import transfers layouts between devices.'}</p><button className="studio-button" onClick={() => setHelp(false)}>Let’s make it home <ArrowLeft size={15} style={{ transform: 'rotate(180deg)' }} /></button></>}</dialog>
  </main>;
}
