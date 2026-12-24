import { useState, type FormEvent } from 'react';
import type { Fact } from './domain';
import type { Session } from './session';

export function SavedFact({ session, scope, fact, factId, removed = false, inMemory = false }: {
  session: Session; scope: string; fact?: Fact; factId: string; removed?: boolean; inMemory?: boolean;
}) {
  const [draft, setDraft] = useState<{ original: Fact; text: string }>();
  const [saving, setSaving] = useState(false);
  const canUndo = session.canUndoFact(scope, factId);
  const disabled = session.readOnly || saving;
  if (!fact && !removed && !canUndo) return null;
  const input = (draft ?? (fact && inMemory ? { original: fact, text: fact.text } : undefined));
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!input || disabled || !input.text.trim()) return;
    setSaving(true);
    if (await session.changeSavedFact(scope, input.original, input.text)) setDraft(undefined);
    setSaving(false);
  }
  async function remove() {
    if (!fact || disabled) return;
    setSaving(true);
    if (await session.changeSavedFact(scope, fact)) setDraft(undefined);
    setSaving(false);
  }
  const undo = canUndo && <button type="button" disabled={disabled}
    onClick={() => void session.undoSavedFact(scope, factId)}>Undo note change</button>;
  return <div className="saved-fact">
    {input ? <form onSubmit={save}>
      <label>{inMemory ? fact?.legacy ? 'Imported · authority uncertain' : 'From you' : 'Remembered detail'}
        <textarea name="fact" value={input.text} maxLength={Math.max(32_000, input.original.text.length)} aria-label="Remembered detail"
          readOnly={disabled} onChange={event => setDraft({ ...input, text: event.target.value })} /></label>
      <div className="actions">
        <button type="submit" className="outline" disabled={disabled || !input.text.trim()}>{inMemory ? 'Save' : 'Save detail'}</button>
        {inMemory ? <button type="button" disabled={disabled} onClick={() => void remove()}>Delete</button> :
          <button type="button" onClick={() => setDraft(undefined)}>Cancel edit</button>}
        {undo}
      </div>
    </form> : <>
      <p>{fact?.text || (fact ? 'Memory suppression' : 'Removed')}</p>
      <div className="actions">
        {fact?.text && <button type="button" disabled={disabled} onClick={() => setDraft({ original: fact, text: fact.text })}>Edit</button>}
        {fact && <button type="button" disabled={disabled} onClick={() => void remove()}>Remove</button>}
        {undo}
      </div>
    </>}
  </div>;
}
