import { useEffect, useRef, useState } from 'react';
import { same, type Source } from './domain';
import { documentLabel, proposalReference, resolveDocument, resolveProposal, savedDocumentReference,
  type DocumentField, type DocumentFocus, type ProposalReference, type SavedDocumentReference } from './planning';
import type { Panel } from './Panes';
import type { Session } from './session';
import { RevisionActions } from './RevisionActions';
import { Dialog, shortcuts } from './ui';

export type DocumentNavigation = {
  field: DocumentField; origin?: ProposalReference; directions?: string; feedback?: boolean;
  reviewed?: Source; savedOnly?: boolean; failed?: string;
};

export function documentVersions(source: Source, field: DocumentField) {
  return source.brainstorm.flatMap(message => (message.proposals ?? []).flatMap(proposal =>
    proposal.kind === field && (proposal.whole || field === 'opening') ? [{ message, proposal, origin: proposalReference(message, proposal) }] : []));
}

export function documentStatus(source: Source, field: DocumentField, session: Session) {
  if (session.materialDraft(field)) return 'Unsaved edits';
  if (documentVersions(source, field).some(row => !source.receipts.some(receipt => receipt.id === row.proposal.id))) return 'Proposal ready';
  return source[field] ? 'Saved' : 'Write or draft';
}

type Inputs = { directions: string; keep: string };
const emptyInputs: Inputs = { directions: '', keep: '' };

export function useStoryDocument({ source, session, navigation, close, open }: {
  source: Source; session: Session; navigation?: DocumentNavigation; close: (saved?: DocumentField) => void; open: (panel: Panel) => void;
}) {
  const [mode, setMode] = useState<'discuss' | 'revise'>('revise');
  const [inputs, setInputs] = useState<Partial<Record<DocumentField, Inputs>>>({});
  const [questions, setQuestions] = useState<Record<string, string>>({});
  const [selection, select] = useState<ProposalReference | 'saved' | 'latest'>();
  const [savedSelection, setSavedSelection] = useState<SavedDocumentReference>();
  const [staged, stage] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<'edit' | 'remove' | 'words' | 'feedback' | 'retry'>();
  const [selectedAction, setSelectedAction] = useState<{ focus: DocumentFocus; text: string }>();
  const [manual, setManual] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    select(navigation?.savedOnly ? 'saved' : navigation?.origin ?? 'latest');
    setSavedSelection(navigation && savedDocumentReference(source, navigation.field));
    setMode('revise');
    setDialog(navigation?.feedback ? 'feedback' : undefined);
    if (navigation?.directions && !navigation.feedback) setInputs(previous => ({
      ...previous, [navigation.field]: { ...previous[navigation.field] ?? emptyInputs, directions: navigation.directions! },
    }));
    if (navigation) card.current?.scrollIntoView({ block: 'nearest' });
  }, [navigation]);

  if (!navigation) return;
  const { field } = navigation;
  const label = documentLabel(field);
  const versions = documentVersions(source, field);
  const undecided = versions.filter(row => !source.receipts.some(receipt => receipt.id === row.proposal.id));
  const picked = selection ?? (navigation.savedOnly ? 'saved' : navigation.origin ?? 'latest');
  const origin = picked === 'saved' ? undefined : picked === 'latest' ? undecided.at(-1)?.origin : picked;
  const visible = origin && resolveProposal(source, origin);
  const receipt = visible && source.receipts.find(row => row.id === visible.proposal.id);
  const past = Boolean(receipt);
  const draft = visible && staged[visible.proposal.id];
  const savedVersion = savedDocumentReference(source, field);
  const savedChanged = !origin && savedSelection?.field === field && !same(savedSelection, savedVersion);
  const text = visible ? draft ?? visible.proposal.text : origin || savedChanged ? '' : source[field];
  const focus: DocumentFocus = { field, ...(origin ? { origin } : text ? { saved: savedSelection ?? savedVersion } : {}) };
  const showSaved = () => {
    const latest = session.snapshot.source;
    if (latest?.id === source.id) setSavedSelection(savedDocumentReference(latest, field));
    select('saved');
  };
  const questionKey = JSON.stringify(focus);
  const question = questions[questionKey] ?? '';
  const form = inputs[field] ?? emptyInputs;
  const editInputs = (value: Inputs) => setInputs(previous => ({ ...previous, [field]: value }));
  const issue = session.materialIssue(field);
  const busy = session.busy('brainstorm');
  const disabled = !!issue || busy || saving;
  const resolved = origin ? !!visible : !savedChanged;
  const dirty = !!session.materialDraft(field);
  const canApply = visible && !past && !dirty && session.revisedProposalCurrent(source, visible.message) &&
    visible.proposal.before === source[field] && (!visible.proposal.documentGuard || same(visible.proposal.documentGuard, savedDocumentReference(source, field)));
  const latestRequest = navigation.failed ? source.brainstorm.find(row => row.id === navigation.failed) : session.documentRequest(source, focus);
  const reviewed = navigation.reviewed;
  const retry = (direction = form.directions, keep = form.keep) => {
    void session.requestDocument(focus, 'fresh', direction, keep, latestRequest, reviewed)?.then(ok => { if (ok) select('latest'); });
  };
  const apply = async () => {
    if (!canApply || disabled || !visible) return;
    setSaving(true);
    try {
      if (await session.decide(visible.proposal, 'accepted', undefined, draft)) showSaved();
    } finally { setSaving(false); }
  };
  function edit() {
    if (!visible && resolved) {
      open({ kind: field === 'foundation' ? 'foundation' : 'opening-editor' });
      return;
    }
    setSelectedAction({ focus, text });
    setManual(text);
    setConfirmDiscard(false);
    setDialog('edit');
  }
  const destructive = origin ? 'Remove proposal' : `Clear saved ${label}`;
  const savedReceipt = !origin && source.receipts.findLast(row => row.proposal.kind === field && row.selection === 'accepted' &&
    row.document?.after === source[field] && (!row.document?.revision || row.document.revision === source.setupRevisions?.[field]));
  const hint = 'Edit works from this version. Retry starts fresh. Add directions for either.';
  const submit = () => {
    if (disabled || !resolved) return;
    if (mode === 'discuss' && question.trim() && text && !draft) {
      void session.discussDocument(focus, question)?.then(ok => {
        if (ok) setQuestions(previous => previous[questionKey] === question ? { ...previous, [questionKey]: '' } : previous);
      });
    } else if (mode === 'revise' && !dirty) {
      if (!text) retry();
      else if (!draft) void session.requestDocument(focus, 'edit', form.directions, form.keep, undefined, reviewed)?.then(ok => { if (ok) select('latest'); });
    }
  };
  const inherited = latestRequest?.planning?.kind === 'setup' ? latestRequest.planning : undefined;
  const requestRetry = () => {
    if (!form.directions && !form.keep && (inherited?.directions || inherited?.keepWords)) setDialog('retry');
    else retry();
  };
  return {
    card: <article className="card setup-document" aria-label={label} tabIndex={-1} ref={card} onKeyDown={event => {
      if (event.key === 'Escape') close();
    }}>
      <header className="message-heading"><h3>{label}</h3>
        <button type="button" aria-label={`Close ${label}`} onClick={() => close()}>×</button>
      </header>
      <div className="setup-document-status"><small>{!resolved ? 'Version unavailable' : visible ? past ? 'Earlier version' : 'Proposal ready' :
        dirty ? 'Unsaved edits' : source[field] || savedReceipt ? 'Saved' : 'Write or draft'}</small>
        {versions.length > 0 && <details><summary>Versions</summary>
          <button type="button" onClick={showSaved}>Saved {label}</button>
          {versions.toReversed().map((row, index) => <button type="button" key={row.proposal.id} aria-pressed={same(origin, row.origin)}
            onClick={() => select(row.origin)}>Version {versions.length - index}{source.receipts.some(item => item.id === row.proposal.id) ? ' · Reviewed' : ' · Proposal'}</button>)}
        </details>}
      </div>
      {text ? <p className={field === 'opening' ? 'opening-text' : undefined}>{text}</p> :
        <p className="muted">{resolved ? `No saved ${label}. You can write your own or ask for a draft.` : 'This version changed. Choose the current saved wording or a retained version.'}</p>}
      {savedChanged && <button type="button" className="outline" onClick={showSaved}>View current {label}</button>}
      {dirty && <button type="button" onClick={edit}>Review unsaved edits</button>}
      {visible && !past && <div className="actions">
        <button type="button" className="primary" disabled={disabled || !canApply || draft !== undefined && !draft.trim()} onClick={() => void apply()}>
          {visible.proposal.before ? `Accept revised ${label}` : `Accept ${label}`}
        </button>
        {!canApply && <small>Review current saved material before accepting.</small>}
      </div>}
      {savedReceipt && <button type="button" disabled={disabled} onClick={() => void session.undo(savedReceipt).then(ok => { if (ok) showSaved(); })}>Undo</button>}
      {(busy || saving) && <small role="status">{saving ? 'Saving…' : 'Working…'}</small>}
    </article>,
    composer: <form className="composer setup-composer" onSubmit={event => { event.preventDefault(); submit(); }}>
      <div className="composer-tools"><div className="mode" aria-label={`${label} mode`}>
        <button type="button" aria-pressed={mode === 'discuss'} disabled={!text} onClick={() => setMode('discuss')}>Discuss</button>
        <button type="button" aria-pressed={mode === 'revise'} onClick={() => setMode('revise')}>Revise</button>
      </div>{mode === 'revise' && <button type="button" className="preparation-link" disabled={!!issue} onClick={() => setDialog('words')}>Keep wording</button>}</div>
      <textarea className="composer-input" aria-label={mode === 'discuss' ? `Question about ${label}` : `${label} revision instructions`}
        value={mode === 'discuss' ? question : form.directions} maxLength={mode === 'discuss' ? 32000 : 2000} readOnly={!!issue}
        name="setup-draft" onKeyDown={shortcuts} placeholder={mode === 'discuss' ? 'Ask about this version…' : hint}
        onChange={event => mode === 'discuss' ? setQuestions({ ...questions, [questionKey]: event.target.value }) : editInputs({ ...form, directions: event.target.value })} />
      {mode === 'revise' && text ? <RevisionActions label={`${label} revision actions`} busy={busy} disabled={disabled} canGenerate={!dirty && draft === undefined}
        removeDisabled={disabled || past || dirty} directEdit={edit}
        retry={requestRetry} cancel={() => session.cancel('brainstorm')}
        remove={() => { setSelectedAction({ focus, text }); setDialog('remove'); }} /> :
        <div className="composer-actions setup-simple-actions">
          {mode === 'revise' && <button type="button" className="direct-edit" onClick={edit} disabled={disabled || !resolved}>Write my own</button>}
          <div className="aux">{busy && <button type="button" onClick={() => session.cancel('brainstorm')}>Cancel</button>}</div>
          {mode === 'revise' && navigation.failed ? <button type="button" className="primary submit" disabled={disabled || dirty} onClick={requestRetry}>Retry</button> :
            <button type="submit" className="primary submit" disabled={disabled || !resolved || (mode === 'discuss' ? !question.trim() || !text || !!draft : dirty)}>
              {mode === 'discuss' ? 'Discuss' : `Draft ${label}`}
            </button>}
        </div>}
    </form>,
    dialog: dialog === 'words' ? <Dialog title="Keep wording" close={() => setDialog(undefined)}>
      <label>Exact words to retain<input maxLength={240} value={form.keep} onChange={event => editInputs({ ...form, keep: event.target.value })} /></label>
      <button type="button" onClick={() => setDialog(undefined)}>Done</button>
    </Dialog> : dialog === 'retry' ? <Dialog title={`Retry ${label}`} close={() => setDialog(undefined)}>
      {inherited?.directions && <p>{inherited.directions}</p>}{inherited?.keepWords && <blockquote>{inherited.keepWords}</blockquote>}
      <div className="actions"><button className="primary" type="button" onClick={() => {
        setDialog(undefined); retry(inherited?.directions, inherited?.keepWords);
      }}>Retry with these directions</button><button type="button" onClick={() => { setDialog(undefined); retry('', ''); }}>Retry without them</button></div>
    </Dialog> : dialog === 'feedback' ? <Dialog title="Use feedback in Revise" close={() => setDialog(undefined)}>
      <p>{navigation.directions}</p><div className="actions">
        <button type="button" onClick={() => {
          editInputs({ ...form, directions: [form.directions, navigation.directions].filter(Boolean).join('\n\n').slice(0, 2000) });
          setDialog(undefined);
        }}>Append</button>
        <button type="button" onClick={() => { editInputs({ ...form, directions: navigation.directions ?? '' }); setDialog(undefined); }}>Replace directions</button>
      </div>
    </Dialog> : dialog === 'remove' && selectedAction ? <Dialog title={destructive} close={() => { if (!saving) setDialog(undefined); }}>
      <blockquote>{selectedAction.text}</blockquote>
      <div className="actions"><button className="warning" type="button" disabled={disabled} onClick={async () => {
        setSaving(true);
        const live = selectedAction.focus.origin && resolveProposal(source, selectedAction.focus.origin);
        try {
          const ok = selectedAction.focus.origin ? live && await session.decide(live.proposal, 'rejected') :
            await session.clearDocument(source.id, selectedAction.focus);
          if (ok) { setDialog(undefined); showSaved(); }
        } finally { setSaving(false); }
      }}>{destructive}</button><button type="button" onClick={() => setDialog(undefined)}>Keep version</button></div>
    </Dialog> : dialog === 'edit' && selectedAction ? <Dialog title={`Edit ${label} proposal`} close={() => {
      if (manual !== selectedAction.text) setConfirmDiscard(true); else setDialog(undefined);
    }}>
      <textarea aria-label={`${label} wording`} rows={10} maxLength={32_000} value={manual}
        onChange={event => setManual(event.target.value)} />
      <div className="actions">
        <button className="primary" type="button" disabled={!manual.trim() || !selectedAction.focus.origin || !resolveDocument(source, selectedAction.focus)}
          onClick={() => { stage({ ...staged, [selectedAction.focus.origin!.proposal]: manual }); setDialog(undefined); }}>Done</button>
        {confirmDiscard && <><button type="button" onClick={() => setDialog(undefined)}>Discard changes</button>
          <button type="button" onClick={() => setConfirmDiscard(false)}>Keep editing</button></>}
      </div>
    </Dialog> : undefined,
  };
}
