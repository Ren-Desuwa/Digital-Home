import { useState, type FormEvent } from 'react';
import { linkChoreToRoom, type HouseholdLayout } from './household';
import './household.css';

// Chore routines linked to one Studio room. Links are stored on the routine in the household app,
// exactly like the original rectangular-room dashboard, so both views show the same links.
export default function RoomRoutines({ home, roomId, onChanged, onNotice }: { home: HouseholdLayout; roomId: string; onChanged: () => void; onNotice: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const linked = home.chores.filter(c => c.roomId === roomId);
  const available = home.chores.filter(c => c.roomId !== roomId);
  const linkable = home.linkableRooms.includes(roomId);
  async function update(choreId: string, target: string | null, done: string) {
    setBusy(true);
    const error = await linkChoreToRoom(choreId, target);
    setBusy(false);
    onNotice(error || done);
    if (!error) onChanged();
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const choreId = String(new FormData(e.currentTarget).get('choreId') || '');
    if (choreId) update(choreId, roomId, 'Routine linked to this room.');
  }
  return <div className="room-routines">
    <span className="catalog-label">ROUTINES IN THIS ROOM</span>
    {linked.length ? <ul>{linked.map(c => <li key={c.id}><span>{c.title}{c.dueToday > 0 && <b>{c.dueToday} due</b>}</span>{home.canEdit && <button className="inspector-text-button" disabled={busy} onClick={() => update(c.id, null, 'Room link removed.')}>Unlink</button>}</li>)}</ul> : <p>No routines linked yet.</p>}
    {home.canEdit && (linkable
      ? available.length > 0 && <form onSubmit={submit}><select name="choreId" aria-label="Routine to link" defaultValue="" required><option value="" disabled>Choose a routine</option>{available.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select><button className="inspector-text-button" disabled={busy}>Link routine</button></form>
      : <p>Save this home to the household before linking routines to this room.</p>)}
  </div>;
}
