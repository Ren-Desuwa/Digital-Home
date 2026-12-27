import { useState, type InputHTMLAttributes } from 'react';

/** The name to keep after editing: the trimmed draft, or the previous name when the draft is blank. */
export function settledName(draft: string, previous: string) {
  return draft.trim() || previous;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onCommit: (name: string) => void };

/**
 * A text box for home and room names. Typing edits a local draft, so the box can be cleared and
 * retyped, and the plan changes once (one undo step) when the box loses focus or Enter is pressed.
 * Escape, or leaving it blank, puts the previous name back.
 */
export function NameInput({ value, onCommit, onBlur, onKeyDown, ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  // Follow outside changes (undo, import, another room selected) without an effect.
  const [shown, setShown] = useState(value);
  if (shown !== value) { setShown(value); setDraft(value); }
  const settle = () => { const next = settledName(draft, value); setDraft(next); if (next !== value) onCommit(next); };
  return <input {...rest} value={draft} onChange={e => setDraft(e.target.value)}
    onBlur={e => { settle(); onBlur?.(e); }}
    onKeyDown={e => {
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
      else if (e.key === 'Escape') { setDraft(value); e.stopPropagation(); }
      onKeyDown?.(e);
    }} />;
}
