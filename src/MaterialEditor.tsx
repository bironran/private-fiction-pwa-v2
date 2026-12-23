import { useEffect, useRef, useState } from 'react';
import type { MaterialField, Source } from './domain';
import type { Session } from './session';
import { Dialog, shortcuts } from './ui';

export function SavedMaterial({ source, session, field, edit }: {
  source: Source; session: Session; field: MaterialField; edit: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const draft = session.materialDraft(field);
  const text = source[field];
  return <div className="saved-material">
    <p aria-label={field === 'foundation' ? 'Saved Foundation' : 'Saved Opening'}>{text ? expanded || text.length <= 280 ? text : text.slice(0, 280) + '…' : 'No saved ' + field + '.'}</p>
    <div className="actions">
      {text.length > 280 && <button type="button" onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show all'}</button>}
      {draft && <small>Unsaved edits</small>}
      <button className="outline" type="button" onClick={edit}>{session.readOnly ? 'View ' + field : draft ? 'Resume editing' : `${text ? 'Edit' : 'Add'} ${field}`}</button>
    </div>
  </div>;
}

export function MaterialEditorDialog({ source, session, field, close, saved, extracted, importCard, paste, existing = false }: {
  source: Source; session: Session; field: MaterialField; close: () => void; saved: () => void;
  extracted?: () => void; importCard?: () => void; paste?: () => void; existing?: boolean;
}) {
  const draft = session.materialDraft(field);
  const text = session.materialInput(field);
  const issue = session.materialIssue(field);
  const stale = draft && draft.base !== source[field];
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState<{ go: () => void }>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<{ start: number; end: number; top: number } | undefined>(undefined);
  const guard = (go = close) => {
    if (submitting.current) return;
    if (!draft || text === source[field]) { go(); return; }
    if (editor.current) caret.current = { start: editor.current.selectionStart, end: editor.current.selectionEnd, top: editor.current.scrollTop };
    setLeaving({ go });
  };
  const keepEditing = () => {
    setLeaving(undefined);
    requestAnimationFrame(() => {
      if (!editor.current) return;
      editor.current.focus({ preventScroll: true });
      if (caret.current) {
        editor.current.setSelectionRange(caret.current.start, caret.current.end);
        editor.current.scrollTop = caret.current.top;
      }
    });
  };
  const save = async (after = saved) => {
    if (issue || stale || submitting.current || !draft) return;
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      if (await session.saveMaterial(field)) {
        setLeaving(undefined);
        after();
      } else {
        setLeaving(undefined);
        setError(session.snapshot.error || 'The local save failed. Your edit is still available.');
      }
    } finally { setSaving(false); submitting.current = false; }
  };
  useEffect(() => {
    if (!draft) return;
    const unload = (event: BeforeUnloadEvent) => {
      if (session.continuity.value.recovery && !session.snapshot.continuityWarning) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, [session, draft]);
  const title = field === 'foundation' ? 'Foundation' : existing ? 'Existing text' : 'Opening';
  return <>
    <Dialog title={existing ? 'Use existing text' : `Edit ${field}`} close={() => guard()}>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        {draft && <p role="status">Unsaved edits. {draft.recovered ? 'This draft is on this device. Save to update the saved text.' :
          !session.continuity.value.recovery ? 'Unsaved edits are kept only while unlocked.' : ''}</p>}
        {issue && <p role="status">{issue}</p>}
        {session.snapshot.continuityWarning && <p className="warning">{session.snapshot.continuityWarning}</p>}
        {stale && <div className="card">
          <strong>The saved {field} changed while you were editing.</strong>
          <p>{source[field] || 'No saved text'}</p>
          <div className="actions">
            <button type="button" onClick={() => void navigator.clipboard.writeText(source[field])}>Copy saved text</button>
            <button type="button" onClick={() => session.discardMaterial(field, draft.stamp)}>Discard local edit</button>
            <button type="button" disabled={Boolean(issue)} onClick={() => session.reviewMaterialBase(field, source[field], draft.stamp)}>Review draft against this version</button>
          </div>
        </div>}
        <textarea ref={editor} autoFocus name={field} aria-label={title} className="foundation" readOnly={Boolean(issue) || saving}
          maxLength={32_000} value={text} onChange={event => session.editMaterial(field, event.target.value)} onKeyDown={shortcuts} />
        {error && <p role="alert">{error}</p>}
        <div className="material-editor-actions">
          {extracted && <button type="button" className="preparation-link" onClick={() => guard(extracted)}>Show extracted information</button>}
          <button type="button" onClick={() => guard()}>Cancel</button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(text)}>Copy text</button>
          <button type="submit" className="primary" aria-label={existing ? 'Save project text' : `Save ${field}`}
            disabled={!draft || text === source[field] || Boolean(issue || stale) || saving}>{saving ? 'Saving…' : error ? 'Retry' : 'Save'}</button>
        </div>
      </form>
      {importCard && <button type="button" className="outline" disabled={Boolean(issue)} onClick={() => guard(importCard)}>Import character card…</button>}
      {paste && <button type="button" className="outline" disabled={Boolean(issue)} onClick={() => guard(paste)}>Use existing text</button>}
    </Dialog>
    {leaving && <Dialog title={`Save changes to the ${field}?`} close={keepEditing}>
      <p>Your edit is still open. Save it or explicitly discard it before leaving.</p>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={keepEditing} disabled={saving}>Keep editing</button>
        <button type="button" disabled={saving} onClick={() => { session.discardMaterial(field, draft?.stamp); setLeaving(undefined); leaving.go(); }}>Discard changes</button>
        <button type="button" className="primary" disabled={saving || Boolean(issue || stale)} onClick={() => void save(leaving.go)}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </Dialog>}
  </>;
}
