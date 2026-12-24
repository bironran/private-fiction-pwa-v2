import { coverageLabel, detailEvidenceCurrent, detailKey, omittedReviewRange, type ReviewRange } from './planning';
import { RememberedDetails } from './PlanningReview';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { backgroundStatus } from './BackgroundPane';
import type { Source } from './domain';
import { Icon, type IconName } from './Icon';
import { NarrativeStyleDialog } from './NarrativeStyleDialog';
import { narrativeStyleLabel } from './narrativeStyle';
import type { Panel } from './Panes';
import { agreementStatus, coauthorStatus, discussionSummary, materialStatus, sameReviewedGeneratorMaterial, storySetupRevision, type StoryCopySelection } from './preparationState';
import type { Session } from './session';
import { Dialog } from './ui';

export type ReviewDraft = { acknowledgment?: string; scrollTop?: number; opener?: string; title: string; options: StoryCopySelection; source: Source };
type SummaryState = ReturnType<typeof discussionSummary>;

export function PreparationRow({ icon, title, status, action, label, include }: {
  icon: IconName; title: string; status: string; action: () => void; label?: string;
  include?: { checked: boolean; change: (checked: boolean) => void; disabled?: boolean; label?: string };
}) {
  const statusId = useId();
  return <div className="preparation-row">
    {include && <label className="preparation-check">
      <input type="checkbox" id={`${statusId}-include`} aria-label={include.label ?? `Include ${title.toLowerCase()}`} checked={include.checked}
        disabled={include.disabled} onChange={event => include.change(event.target.checked)} />
    </label>}
    <button type="button" onClick={action} className="preparation-row-action" aria-label={title} aria-describedby={statusId}>
      <Icon name={icon} /><span><strong>{title}</strong><small id={statusId}>{status}</small></span>
      {label && <span className="preparation-action-label" aria-hidden="true">{label}</span>}<Icon name="chevron" />
    </button>
  </div>;
}

function SuggestButton({ session, source, suggest }: { session: Session; source: Source; suggest: () => void }) {
  return <>
    <button type="button" className="primary preparation-primary" disabled={session.readOnly || session.busy('brainstorm') || session.busy('summary')}
      onClick={suggest}>{source.foundation.trim() || source.opening.trim() ? 'Suggest fresh foundation & opening' : 'Suggest foundation & opening'}</button>
    {session.snapshot.drafts.brainstorm.trim() && <small className="preparation-note">Uses saved planning and reference material. Earlier drafts and rewrite directions stay out of this request.</small>}
  </>;
}

export function GeneratorShortcuts({ source, session, summary, open, discuss, suggest }: {
  source: Source; session: Session; summary: SummaryState; open: (panel: Panel) => void; discuss: () => void; suggest: () => void;
}) {
  const [expanded, setExpanded] = useState(!summary.count);
  return <details className="card generator-shortcuts" open={expanded}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary><Icon name="book" /><span><strong>{expanded ? 'Build your story' : 'Story preparation'}</strong>
      <small>{expanded ? summary.label : [
        source.foundation.trim() ? 'Foundation saved' : 'Foundation empty',
        source.opening.trim() ? 'Opening saved' : 'Opening empty', summary.label,
      ].join(' · ')}</small></span><Icon name="chevron" /></summary>
    <PreparationRow icon="book" title="Background & reference" status="Optional · Reading material and source preparation"
      action={() => open({ kind: 'references' })} />
    <PreparationRow icon="conversation" title="Discuss your story" status="Explore a premise with Coauthor" action={discuss} />
    <PreparationRow icon="users" title="POV & agency" status={agreementStatus(source)} action={() => open({ kind: 'partnership' })} />
    <SuggestButton session={session} source={source} suggest={suggest} />
    <button className="preparation-link" type="button" onClick={() => open({ kind: 'prepare-story' })}>View story preparation</button>
  </details>;
}

type PreparationProps = {
  source: Source; session: Session; close: () => void; edit: (panel: Panel) => void;
};
export function PrepareStory({ source, session, close, edit, discuss, ideas, suggest, review }: PreparationProps & {
  discuss: () => void; ideas: () => void; suggest: () => void; review: () => void;
}) {
  const summary = discussionSummary(source, session.snapshot.derived, session.busy('summary'), !!session.snapshot.summaryFailed);
  const [editingStyle, setEditingStyle] = useState(false);
  return <><Dialog title="Prepare your story" className="preparation-sheet" close={close}>
    <div className="preparation-body">
      <p className="muted">Develop a reusable starting point at your own pace.</p>
      <PreparationRow icon="book" title="Background & reference" status={`Optional · ${backgroundStatus(source, session)}`}
        action={() => edit({ kind: 'references' })} />
      <PreparationRow icon="conversation" title="Discuss with Coauthor" status={summary.count ? `${summary.count} saved discussion messages` : 'Explore your premise'} action={discuss} />
      <PreparationRow icon="conversation" title="Story checklist" status="Optional · Discuss any topic" action={() => edit({ kind: 'story-checklist' })} />
      <PreparationRow icon="users" title="POV & agency" status={agreementStatus(source)} action={() => edit({ kind: 'partnership' })} />
      <PreparationRow icon="pencil" title="Narrative style" status={narrativeStyleLabel(source.narrativeStyle)} action={() => setEditingStyle(true)} />
      <h3 className="eyebrow">Foundation &amp; opening</h3>
      <PreparationRow icon="book" title="Foundation" status={materialStatus(source, 'foundation', session.materialInput('foundation'))}
        action={() => edit({ kind: 'foundation' })} />
      <PreparationRow icon="pencil" title="Opening" status={materialStatus(source, 'opening', session.materialInput('opening'))}
        action={() => edit({ kind: 'opening-editor' })} />
      <SuggestButton session={session} source={source} suggest={suggest} />
      <PreparationRow icon="bulb" title="Starting ideas" status={`Optional · ${source.ideas.length} saved`} action={ideas} />
      <PreparationRow icon="conversation" title="Discussion summary" status={summary.label} action={() => edit({ kind: 'discussion-summary' })} />
      <PreparationRow icon="users" title="Coauthor" status={coauthorStatus(source)} action={() => edit({ kind: 'personality' })} />
      <PreparationRow icon="book" title="Organize notes" status={session.notesStatus(source)} action={() => edit({ kind: 'organize-notes' })} />
    </div>
    <footer className="preparation-footer">
      <button type="button" className="primary" onClick={review}>Review &amp; create story</button>
      <button type="button" className="preparation-link" onClick={close}>Continue brainstorming</button>
    </footer>
  </Dialog>
    {editingStyle && <NarrativeStyleDialog session={session} source={source} close={() => setEditingStyle(false)}
      settings={() => { setEditingStyle(false); edit({ kind: 'settings' }); }} />}
  </>;
}

export function ReviewStory({ source, session, close, edit: drill, draft, change, created }: PreparationProps & {
  draft: ReviewDraft; change: (value: ReviewDraft) => void; created: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [editingStyle, setEditingStyle] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const body = useRef<HTMLFormElement>(null);
  const initialPosition = useRef({ top: draft.scrollTop, opener: draft.opener });
  useLayoutEffect(() => {
    if (!body.current) return;
    const { top, opener } = initialPosition.current;
    if (top !== undefined) body.current.scrollTop = top;
    const trigger = [...body.current.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === opener);
    trigger?.focus({ preventScroll: true });
  }, []);
  const edit = (panel: Panel) => {
    const opener = document.activeElement?.getAttribute('aria-label') ?? undefined;
    change({ ...draft, opener, scrollTop: body.current?.scrollTop });
    drill(panel);
  };
  const { options } = draft;
  const local = session.savedVersionAcknowledgment(options);
  const needsAcknowledgment = local && local.token !== draft.acknowledgment;
  const summary = discussionSummary(source, session.snapshot.derived, session.busy('summary'), !!session.snapshot.summaryFailed);
  const savedDetails = new Set(source.facts.filter(fact => !fact.legacy).map(fact => detailKey(fact.text)));
  const decided = new Set(source.receipts.map(receipt => receipt.id));
  const pendingDetails = [...source.brainstorm, ...(summary.candidate ? [summary.candidate] : [])].reduce((count, row) =>
    count + (row.detailReview && session.detailReviewCurrent(row.id, row.detailReview) ?
      row.detailReview.rows.filter(item => !decided.has(item.id) && detailEvidenceCurrent(source, item) &&
        !savedDetails.has(detailKey(session.detailInputs(row.id)[item.id]?.text ?? item.text))).length : 0), 0);
  const conflict = !!session.snapshot.driveConflicts[`2.1/${source.id}`];
  const changed = !sameReviewedGeneratorMaterial(source, draft.source, options);
  const include = (field: keyof StoryCopySelection, label: string, disabled = false) => ({
    label, checked: options[field] !== false, disabled: disabled || saving,
    change: (value: boolean) => change({ ...draft, acknowledgment: undefined, options: { ...options, [field]: value } }),
  });
  async function create() {
    if (submitting.current || !draft.title.trim() || session.readOnly || conflict || changed || needsAcknowledgment) return;
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      if (await session.copy(draft.title, 'story', undefined, options, draft.source, draft.acknowledgment)) created();
      else setError(session.snapshot.error || 'The story could not be created. Try again.');
    } finally { submitting.current = false; setSaving(false); }
  }
  const background = backgroundStatus(source, session);
  let notice = summary.warning ? `${summary.warning} The full conversation stays in the generator.` :
    'Creates an independent story. Your generator remains available.';
  if (session.readOnly) notice = 'Open an editable tab to create the story.';
  if (changed) notice = 'Saved material changed while you were reviewing.';
  if (conflict) notice = 'Resolve the generator’s saved versions before creating a story.';
  if (error) notice = error;
  return <><Dialog title="Review & create story" className="preparation-sheet" close={() => { if (!submitting.current) close(); }}>
    <form ref={body} id="review-story-form" className="preparation-body" onSubmit={event => { event.preventDefault(); void create(); }}>
      <label>Title<input name="title" value={draft.title} maxLength={180} required disabled={saving}
        onChange={event => change({ ...draft, title: event.target.value })} /></label>
      <p className="preparation-note">Edits here update the generator. Creation copies its saved material.</p>
      <h3 className="eyebrow">Story essentials</h3>
      <PreparationRow icon="book" title="Foundation" status={materialStatus(source, 'foundation', session.materialInput('foundation'))}
        label="Review" action={() => edit({ kind: 'foundation' })} />
      <PreparationRow icon="users" title="POV & agency" status={agreementStatus(source)} label="Configure" action={() => edit({ kind: 'partnership' })} />
      <PreparationRow icon="pencil" title="Narrative style" label="Review"
        status={options.narrativeStyle === false ? 'Natural in the new story' : narrativeStyleLabel(source.narrativeStyle)}
        include={source.narrativeStyle ? include('narrativeStyle', 'Include narrative style') : undefined} action={() => setEditingStyle(true)} />
      <PreparationRow icon="pencil" title="Opening" status={`${materialStatus(source, 'opening', session.materialInput('opening'))}${options.opening ? '' : ' · Excluded from the copy'}`}
        label="Review" include={include('opening', 'Include the opening')} action={() => edit({ kind: 'opening-editor' })} />
      <PreparationRow icon="users" title="Coauthor" status={coauthorStatus(source)} label="Configure" action={() => edit({ kind: 'personality' })} />
      {local && <section className="card">
        <strong>Unsaved edits to {local.fields.join(' and ')}</strong>
        {local.fields.map(field => <div key={field}><small>Saved {field}</small><p>{source[field].slice(0, 240) || 'Empty'}</p>
          <button type="button" onClick={() => edit({ kind: field === 'foundation' ? 'foundation' : 'opening-editor' })}>Review {field} edits</button>
        </div>)}
        {needsAcknowledgment ? <button type="button" className="outline" onClick={() => change({ ...draft, acknowledgment: local.token })}>Use saved version</button>
          : <p role="status">Creation will use the saved version. Your edits will stay with the generator.</p>}
      </section>}
      <h3 className="eyebrow">Additional material</h3>
      <PreparationRow icon="book" title="Remembered details" status={`${source.facts.filter(fact => fact.text && !fact.legacy).length} saved · ${pendingDetails} to review`}
        action={() => edit({ kind: 'remembered-review' })} />
      <PreparationRow icon="book" title="Background & Brief" status={options.background ? background : `Excluded from the copy · ${background}`}
        label="Review" include={include('background', 'Include background and its accepted brief')} action={() => edit({ kind: 'references' })} />
      {session.snapshot.sourceCollection && <p className="preparation-note">Original source collection and analysis stay on this device with the generator.</p>}
      <PreparationRow icon="bulb" title="Starting ideas" status={options.ideas ? `${source.ideas.length} saved ideas` : 'Excluded from the copy'}
        label="Review" include={include('ideas', 'Include starting ideas')} action={() => edit({ kind: 'starting-ideas' })} />
      <div className={summary.warning ? 'preparation-summary has-warning' : 'preparation-summary'}>
        <PreparationRow icon="conversation" title="Discussion summary" status={summary.label}
          label="Review"
          include={summary.accepted.length ? include('summaries', 'Include accepted Brainstorm summaries') : undefined}
          action={() => edit({ kind: 'discussion-summary' })} />
        {summary.accepted.length > 0 && <p className="preparation-note">{summary.accepted.length} accepted {summary.accepted.length === 1 ? 'summary' : 'summaries'}
          {options.summaries ? ' included' : ' excluded'}</p>}
      </div>
      <PreparationRow icon="book" title="Organize notes" status={session.notesStatus(source)} action={() => edit({ kind: 'organize-notes' })} />
    </form>
    <footer className="preparation-footer">
      <small className={error || conflict || changed || session.readOnly || summary.warning ? 'warning' : undefined}
        role={error || conflict ? 'alert' : changed || session.readOnly ? 'status' : undefined}>{notice}</small>
      {changed && !conflict && !session.readOnly
        ? <button type="button" className="outline" disabled={saving} onClick={() => { change({ ...draft, source }); setError(''); }}>Review current material</button>
        : <button form="review-story-form" className="primary" type="submit" disabled={saving || session.readOnly || conflict || !draft.title.trim() || !!needsAcknowledgment}>
          {saving ? 'Creating story…' : 'Create independent story'}
        </button>}
    </footer>
  </Dialog>
    {editingStyle && <NarrativeStyleDialog session={session} source={source} close={() => setEditingStyle(false)}
      saved={narrativeStyle => change({ ...draft, source: { ...draft.source, narrativeStyle } })}
      settings={() => { setEditingStyle(false); edit({ kind: 'settings' }); }} />}
  </>;
}

export function QuickStorySetup({ source, session, close, edit }: PreparationProps) {
  const [suppress, setSuppress] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  async function finish() {
    if (pending.current) return;
    if (!suppress || session.readOnly) { close(); return; }
    pending.current = true;
    setSaving(true); setError('');
    const settings = session.snapshot.globals.settings;
    try {
      const saved = await session.settings({ ...settings, newStorySetupDismissedRevision: storySetupRevision }, settings, setError);
      if (saved) close();
      else setSuppress(false);
    } finally { pending.current = false; setSaving(false); }
  }
  return <Dialog title="Make it your story" className="preparation-sheet" close={() => void finish()}>
    <div className="preparation-body">
      <p className="muted">Choose how you and Coauthor write together. You can change these settings later.</p>
      <PreparationRow icon="users" title="POV & agency" status={agreementStatus(source)} action={() => edit({ kind: 'partnership' })} />
      <PreparationRow icon="conversation" title="Your Coauthor" status={coauthorStatus(source)} action={() => edit({ kind: 'personality' })} />
      <PreparationRow icon="pencil" title="Story foundation" status={materialStatus(source, 'foundation', session.materialInput('foundation'))}
        action={() => edit({ kind: 'foundation' })} />
      <PreparationRow icon="book" title="Existing material" status={backgroundStatus(source, session)} action={() => edit({ kind: 'references' })} />
    </div>
    <footer className="preparation-footer">
      {error && <small className="warning" role="alert">{error}</small>}
      <label className="check"><input type="checkbox" name="suppress-setup" checked={suppress} disabled={saving || session.readOnly}
        onChange={event => setSuppress(event.target.checked)} /> Do not show this again</label>
      <button type="button" className="primary" disabled={saving} onClick={() => void finish()}>{saving ? 'Saving…' : 'Start writing'}</button>
    </footer>
  </Dialog>;
}

export function SummaryEditor({ session, candidate, current, busy, accepted, reviewOmitted }: {
  session: Session; candidate: NonNullable<SummaryState['candidate']>; current: boolean; busy: boolean; accepted?: () => void; reviewOmitted?: () => void;
}) {
  const draft = session.snapshot.drafts.summary;
  const text = draft?.id === candidate.id ? draft.text : candidate.text;
  const [saving, setSaving] = useState(false);
  return <article className="card summary-card">
    <span className="eyebrow accent">{busy ? 'Updating summary…' : current ? 'Current summary · for review' : 'Earlier summary · refresh to accept'}</span>
    {candidate.coverage && <p className="muted">{coverageLabel(candidate.coverage)}</p>}
    {!!candidate.coverage?.missing && reviewOmitted && <button type="button" className="preparation-link" onClick={reviewOmitted}>Review omitted discussion</button>}
    <textarea name="brainstorm-summary" aria-label="Review Brainstorm summary" value={text} readOnly={session.readOnly}
      onChange={event => session.editSummary({ id: candidate.id, text: event.target.value.slice(0, 12_000) })} />
    {session.snapshot.source && candidate.detailReview ?
      <RememberedDetails source={session.snapshot.source} session={session} owner={candidate.id} review={candidate.detailReview}
        summary={{ disabled: !current || busy || !text.trim(), accept: async selected => {
          if (await session.acceptSummary(selected)) accepted?.();
        } }} /> :
      <button className="primary" type="button" disabled={!current || busy || saving || session.readOnly || !text.trim()}
        onClick={async () => {
          setSaving(true);
          try { if (await session.acceptSummary()) accepted?.(); } finally { setSaving(false); }
        }}>Accept summary</button>}
    {draft?.id === candidate.id && draft.text !== candidate.text &&
      <button type="button" onClick={() => session.discardSummaryEdits()}>Discard summary edits</button>}
    {draft && draft.id !== candidate.id && <details className="compact-card"><summary>Recover earlier summary edits</summary><p>{draft.text}</p>
      <button type="button" disabled={session.readOnly} onClick={() => session.editSummary({ id: candidate.id, text: draft.text })}>Use this text in current summary</button>
    </details>}
  </article>;
}

export function DiscussionSummaryReview({ source, session, close }: Pick<PreparationProps, 'source' | 'session' | 'close'>) {
  const busy = session.busy('summary');
  const attempt = useRef<AbortController | undefined>(undefined);
  const [range, setRange] = useState<ReviewRange>();
  const state = discussionSummary(source, session.snapshot.derived, busy, !!session.snapshot.summaryFailed);
  const rangeRows = range ? source.brainstorm.slice(source.brainstorm.findIndex(row => row.id === range.first),
    source.brainstorm.findIndex(row => row.id === range.last) + 1).filter(row => state.uncovered.includes(row)) : [];
  const launch = (scope?: ReviewRange) => {
    if (attempt.current && !attempt.current.signal.aborted) return;
    const controller = new AbortController();
    attempt.current = controller;
    void session.summarize(() => !controller.signal.aborted, scope).finally(() => {
      if (attempt.current === controller) attempt.current = undefined;
    });
  };
  useEffect(() => () => {
    if (attempt.current && session.snapshot.source?.id === source.id) {
      attempt.current.abort();
      session.cancel('summary');
    }
  }, [session, source.id]);
  const dismiss = () => {
    attempt.current?.abort();
    close();
  };
  return <Dialog title="Discussion summary" className="preparation-sheet" close={dismiss}>
    <div className="preparation-body">
      <p role="status"><strong>{state.label}</strong></p>
      <p className="muted">Accepted summaries carry discussion context. Your saved story material guides what becomes part of the fiction.</p>
      {state.warning && <p>{state.warning}</p>}
      {state.candidate && <SummaryEditor session={session} candidate={state.candidate} current={state.current} busy={busy} accepted={close} />}
      {state.accepted.map((message, index) => <details className="card preparation-detail" key={message.id}>
        <summary>Accepted summary {index + 1}{index + 1 < state.accepted.length ? ' · Earlier context' : ''}</summary>
        <p>{message.text}</p><small>{coverageLabel(message.coverage)}</small>
        {source.brainstorm.find(row => row.id === message.id)?.detailReview && <RememberedDetails source={source} session={session}
          owner={message.id} review={source.brainstorm.find(row => row.id === message.id)!.detailReview!} />}
      </details>)}
      {(state.accepted.length > 0 || Boolean(state.candidate?.coverage?.missing)) && state.uncovered.length > 0 && !range &&
        <button type="button" className="outline" onClick={() => setRange(omittedReviewRange(source, state.uncovered))}>Review omitted discussion</button>}
      {range && <section className="card">
        <h3>Omitted discussion</h3>
        <p>{rangeRows.length} messages in this range
          {range.end !== undefined && ` · Characters ${(range.start ?? 0) + 1}–${range.end}`}</p>
        {state.candidate && session.snapshot.drafts.summary?.id === state.candidate.id &&
          session.snapshot.drafts.summary.text !== state.candidate.text && <p>Accept or discard the edited summary before starting this range.</p>}
        {rangeRows.map(row => <p key={row.id}><small>{row.kind === 'author' ? 'You' : 'Coauthor'}</small> {row.text.slice(range.start ?? 0, Math.min(range.end ?? row.text.length, (range.start ?? 0) + 170))}</p>)}
        <button type="button" onClick={() => setRange(undefined)}>Cancel range review</button>
        <button type="button" className="primary" disabled={busy || !rangeRows.length || session.readOnly || Boolean(state.candidate &&
          session.snapshot.drafts.summary?.id === state.candidate.id && session.snapshot.drafts.summary.text !== state.candidate.text)} onClick={() => {
          launch(range); setRange(undefined);
        }}>Summarize this range</button>
      </section>}
    </div>
    <footer className="preparation-footer">
      {busy ? <button className="outline" type="button" onClick={() => {
        attempt.current?.abort();
        session.cancel('summary');
      }}>Cancel summary</button> :
        state.canSummarize && <button className="primary" type="button" disabled={session.readOnly || session.busy('brainstorm')}
          onClick={() => launch()}>
          {session.snapshot.summaryFailed ? 'Retry summary' : state.candidate || state.accepted.length ? 'Update summary' : 'Summarize & review'}
        </button>}
      <button type="button" className="preparation-link" onClick={dismiss}>Back</button>
    </footer>
  </Dialog>;
}

export function PreparationDetail({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return <Dialog title={title} className="preparation-sheet" close={close}>
    <div className="preparation-body">{children}</div>
    <footer className="preparation-footer"><button type="button" className="preparation-link" onClick={close}>Back</button></footer>
  </Dialog>;
}
