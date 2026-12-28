'use client';

import { useState, type FormEvent } from 'react';
import { Check, Clock3, RotateCw } from 'lucide-react';
import { completeMessage, roomTaskActions } from '../lib/room-tasks.mjs';

type Member = { id: string; name: string; role: string; requireApproval?: boolean };
type Task = { id: string; title: string; assigneeId: string; status: string; date: string; time: string; note?: string | null };
type Household = { user?: Member | null; members: Member[] };
type Action = (path: string, body?: Record<string, unknown>, message?: string, close?: boolean) => Promise<boolean>;

// Due and pending chores for one room in the 3D dashboard, with the same
// complete / approve / return actions as Chores & tasks (same API calls).
export function RoomTasks({ tasks, data, today, act }: { tasks: Task[]; data: Household; today: string; act: Action }) {
  const [working, setWorking] = useState('');
  const [returning, setReturning] = useState('');
  const [note, setNote] = useState('');
  const user = data.user || null;
  const member = (id: string) => data.members.find(m => m.id === id);
  async function run(id: string, path: string, body: Record<string, unknown>, message: string) {
    if (working) return false;
    setWorking(id);
    try { return await act(path, body, message, false); } finally { setWorking(''); }
  }
  async function sendBack(event: FormEvent<HTMLFormElement>, task: Task) {
    event.preventDefault();
    if (await run(task.id, 'tasks/review', { id: task.id, decision: 'reject', note }, 'Task returned with your note.')) { setReturning(''); setNote(''); }
  }
  if (!tasks.length) return <p className="home-note"><Check size={16} /> No chores due in this room.</p>;
  return <>
    {tasks.map(task => {
      const assignee = member(task.assigneeId);
      const { canComplete, canReview } = roomTaskActions(task, user, today);
      const busy = Boolean(working);
      const pending = task.status === 'pending';
      return <div className="home-task" key={task.id}>
        <span aria-hidden="true">{pending ? <Clock3 size={17} /> : '○'}</span>
        <div>
          <strong>{task.title}</strong>
          <p>{assignee?.name || 'Household'} · {pending ? 'Needs parent review' : `${task.date} · ${task.time}`}{!pending && task.date < today && <span className="late"> · Overdue</span>}</p>
          {task.note && !pending && <p className="task-note">{task.note}</p>}
          {canComplete && <div className="home-task-actions"><button className="button secondary" disabled={busy} aria-label={`Mark ${task.title} done`} onClick={() => run(task.id, 'tasks/complete', { id: task.id }, completeMessage(assignee))}><Check size={14} />{working === task.id ? 'Saving…' : assignee?.requireApproval ? 'Done · send for review' : 'Mark done'}</button></div>}
          {canReview && returning !== task.id && <div className="home-task-actions"><button className="button secondary" disabled={busy} aria-label={`Approve ${task.title}`} onClick={() => run(task.id, 'tasks/review', { id: task.id, decision: 'approve' }, 'Completion approved.')}><Check size={14} />{working === task.id ? 'Saving…' : 'Approve'}</button><button className="text-button" disabled={busy} aria-label={`Return ${task.title}`} onClick={() => { setReturning(task.id); setNote(''); }}><RotateCw size={13} />Return</button></div>}
          {canReview && returning === task.id && <form className="home-task-return" onSubmit={e => sendBack(e, task)}>
            <label className="field"><span>What needs another look?</span><textarea value={note} onChange={e => setNote(e.target.value)} maxLength={250} rows={3} required autoFocus placeholder="A kind, specific reminder…" /></label>
            <div className="home-task-actions"><button className="button secondary" disabled={busy || !note.trim()}>{working === task.id ? 'Saving…' : 'Send back'}</button><button type="button" className="text-button" disabled={busy} onClick={() => setReturning('')}>Cancel</button></div>
          </form>}
          {pending && !canReview && <p>Waiting for a parent to review.</p>}
        </div>
      </div>;
    })}
    {!user && <p className="home-note">Open your profile in Household to mark chores done here.</p>}
  </>;
}
