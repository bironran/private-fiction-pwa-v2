import { useEffect, useRef, useState } from 'react';
import { anchorText, id, type Message, type Source } from './domain';
import { detailEvidenceCurrent, detailKey, detailSupersession, dismissedDetail, sameSpan } from './planning';
import { type NotePlan } from './organizeNotes';
import type { Panel } from './Panes';
import type { Session } from './session';
import { storyTopics, topicMarks, topicOrder } from './storyBuilderTopics';
import { retainedSketchReply, sketchReplyAuthor, sketchReceiptMatches, storySketchChoices, storySketchLabel } from './storySketch';
import { sketchWording } from './sensoryBatch';
import { Dialog } from './ui';
import { PreparationRow } from './StoryPreparation';
import { backgroundStatus } from './BackgroundPane';
import { discussionSummary } from './preparationState';
import { documentStatus } from './StoryDocument';
import { RememberedDetails } from './PlanningReview';
import { SavedFact } from './SavedFact';

type Props = { source: Source; session: Session; close: () => void; open: (panel: Panel) => void; discuss: () => void };
type ToolsProps = Pick<Props, 'source' | 'session' | 'open' | 'discuss'> & {
  review: () => void; compact?: boolean; expand?: () => void; notes: boolean; filter?: string; back: () => void;
};

export function StoryTools(props: ToolsProps) {
  const { source, session, open, discuss, review } = props;
  const run = session.notesRun;
  const marks = topicMarks(source);
  const summary = discussionSummary(source, session.snapshot.derived, session.busy('summary'), !!session.snapshot.summaryFailed);
  const details = source.brainstorm.flatMap(row => row.detailReview?.rows ?? []).filter(row => detailEvidenceCurrent(source, row) &&
    !source.receipts.some(receipt => receipt.id === row.id));
  const notesCount = (run?.rows.filter(row => !source.receipts.some(receipt => receipt.id === row.id) && !session.noteProblem(source, row)).length ?? 0) + details.length;
  const latest = source.brainstorm.findLast(row => row.kind === 'author' && (!row.planning || row.planning.kind === 'ordinary'));
  const evidence = source.brainstorm.findLast(row => row.kind === 'partner' && (!row.planning || row.planning.kind === 'ordinary'));
  const snapshot = JSON.stringify([latest?.id, evidence?.revision, notesCount, source.foundation, source.opening]);
  const unresolvedCheck = run?.jobs.some(job => job.result?.findings.length);
  const hasPendingNotes = session.deferredNotes !== snapshot && (notesCount || unresolvedCheck || run?.jobs.some(job => job.status === 'failed'));
  const next = hasPendingNotes ? 'notes' : source.opening ? 'create' : !latest && !source.foundation && !source.background?.length ? 'discussion' :
    !source.foundation ? 'foundation' : 'opening';
  const nextStatus = (step: string, status: string) => next === step ? `Next · ${status}` : status;
  if (props.notes) return <OrganizeNotes source={source} session={session} open={open} close={props.back} filterOwner={props.filter}
    defer={() => { session.deferNotes(snapshot); props.back(); }} />;
  if (props.compact && !source.foundation && !source.opening && !source.background?.length &&
      !source.brainstorm.some(message => message.kind === 'partner' || message.kind === 'summary')) {
    return <div className="card story-tools-summary">
      <p>Shape the foundation and opening as your idea develops.</p>
      <button type="button" className="outline" onClick={props.expand}>Expand Story tools</button>
    </div>;
  }
  return <div className="story-tools-body">
    <PreparationRow icon="book" title="Background & reference" status={!source.background?.length && !session.snapshot.sourceCollection ? 'Optional · Import existing material' : backgroundStatus(source, session)} action={() => open({ kind: 'references' })} />
    <PreparationRow icon="conversation" title="Discuss your story" status={nextStatus('discussion', marks.size ? `${marks.size} of ${topicOrder.length} topics discussed` : 'Start with a premise or a sketch')} action={discuss} />
    <ul className="story-topic-list">
      {topicOrder.map(topic => <li key={topic}>
        <label><input name={topic} type="checkbox" checked={marks.has(topic)} disabled={session.readOnly}
          onChange={event => void session.setTopic(source.id, topic, event.target.checked)} />{storyTopics[topic][0]}</label>
        <button type="button" className="outline" aria-label={`Sketch ${storyTopics[topic][0].toLowerCase()}`} disabled={session.sketchBlocked}
          onClick={() => { if (session.insertSketch(source.id, topic)) discuss(); }}><span aria-hidden="true">✎ </span>Sketch</button>
        {topic === 'sensory' && <button type="button" className="preparation-link" data-sensory-entry disabled={session.sensoryBatchBlocked}
          onClick={() => open({ kind: 'sensory-batch' })}>Sketch several…</button>}
      </li>)}
    </ul>
    <details className="story-topic-evidence"><summary>Topic evidence and automatic marks</summary>
      {topicOrder.map(topic => {
        const support = source.brainstorm.findLast(row => row.topicsDiscussed?.includes(topic) || row.topicEvidence?.some(evidence =>
          evidence.topic === topic && evidence.from.every(span => source.brainstorm.some(message => sameSpan(span, message)))));
        return <div key={topic}><strong>{storyTopics[topic][0]}</strong>
          {source.topicOverrides?.[topic] !== undefined && <button type="button" disabled={session.readOnly}
            onClick={() => void session.setTopic(source.id, topic)}>Use automatic marks</button>}
          {support ? <p>{support.text.slice(0, 240)}</p> : <small> · No automatic evidence</small>}
        </div>;
      })}
    </details>
    <PreparationRow icon="book" title="Organize notes" status={nextStatus('notes', notesCount ? `${notesCount} to review · ${session.notesStatus(source)}` : session.notesStatus(source))}
      action={() => open({ kind: 'organize-notes' })} />
    {(['foundation', 'opening'] as const).map(field => <PreparationRow key={field} icon={field === 'opening' ? 'pencil' : 'book'}
      title={field === 'opening' ? 'Opening' : 'Foundation'} status={nextStatus(field, documentStatus(source, field, session))}
      action={() => open({ kind: 'story-document', navigation: { field } })} />)}
    <PreparationRow icon="copy" title="Review & create" status={nextStatus('create', 'Choose what to carry into a new story')} action={review} />
    <button type="button" className="preparation-link" onClick={() => open({ kind: 'discussion-summary' })}>Summarize discussion · {summary.label}</button>
  </div>;
}

export function StorySketchMenu({ source, session, close, discuss, open }: Props) {
  return <Dialog title="Sketch…" close={close} className="story-sketch-dialog">
    <div className="story-sketch-choices">{storySketchChoices.map(topic => <div className="story-sketch-choice" key={topic}>
      <button type="button" disabled={session.sketchBlocked} onClick={() => { if (session.insertSketch(source.id, topic)) discuss(); }}>
        {storySketchLabel(topic)}
      </button>
      {topic === 'sensory' && <button type="button" className="preparation-link" data-sensory-entry disabled={session.sensoryBatchBlocked}
        onClick={() => open({ kind: 'sensory-batch' })}>Sketch several…</button>}
    </div>)}</div>
  </Dialog>;
}

export function SketchOptions({ source, session, close, discuss, open }: Props) {
  const selection = session.sketchSelection;
  const [subject, setSubject] = useState(selection?.subject ?? '');
  const [result, setResult] = useState<Awaited<ReturnType<Session['sketchAnalysis']>>>();
  const [selected, setSelected] = useState<number[]>([]);
  const [working, setWorking] = useState(false);
  const [finding, setFinding] = useState(false);
  const [scope, setScope] = useState('');
  const operation = useRef<AbortController>(undefined);
  useEffect(() => () => operation.current?.abort(), []);
  if (!selection) return null;
  const topic = selection.topic;
  const busy = session.busy('background-analysis');
  const names = session.characterSuggestions(source);
  const hasDiscussion = session.sketchHasDiscussion(source);
  const enabled = !busy && !working && !finding && !session.sketchBlocked && hasDiscussion;
  const append = !session.canUndoChecklistInsertion && !!session.snapshot.drafts.brainstorm;
  const subjectLabels: Partial<Record<typeof topic, string>> = { main_characters: 'Who?', supporting_cast: 'Who?',
    relationships: 'Which relationship?', setting: 'Which place or routine?', rules: 'Which rule or limit?', opening: 'Which situation?' };
  const subjectLabel = subjectLabels[topic] ?? 'Who or what?';
  const label = source.kind === 'story' && topic !== 'premise' ? storySketchLabel(topic) : storyTopics[topic][0];
  function insert(name: string, text?: string) {
    if (session.insertSketch(source.id, topic, name, text)) discuss();
  }
  return <Dialog title={`Sketch · ${label}`} close={close} className="story-sketch-dialog">
    <label>{subjectLabel}<input value={subject} maxLength={100}
      placeholder={topic === 'sensory' ? 'Mara, the kitchen at closing, Otis, the ferry in winter…' : undefined}
      onChange={event => { operation.current?.abort(); setSubject(event.target.value); setResult(undefined); setScope(''); }} /></label>
    <div className="actions">
      <button type="button" disabled={session.sketchBlocked} onClick={() => insert(subject)}>{append ? 'Append to draft' : 'Use for this sketch'}</button>
      <button type="button" disabled={session.sketchBlocked} onClick={() => insert('')}>{append ? 'Append generic sketch' : 'Use the discussion'}</button>
    </div>
    {topic === 'sensory' && <button type="button" className="preparation-link" data-sensory-entry disabled={session.sensoryBatchBlocked}
      onClick={() => open({ kind: 'sensory-batch' })}>Sketch several…</button>}
    {!!names.length && <div className="story-name-list">{names.map(name => <details key={name.name}><summary>{name.name} · {name.label}</summary>
      {name.quote && <blockquote>{name.quote}</blockquote>}
      <button type="button" disabled={session.sketchBlocked} onClick={() => insert(name.name)}>{append ? 'Append sketch for' : 'Use'} {name.name}</button>
    </details>)}</div>}
    <div className="actions">
      <button type="button" disabled={!enabled} onClick={async () => {
        setFinding(true);
        const controller = new AbortController();
        operation.current = controller;
        const found = await session.sketchAnalysis(source.id, 'names', controller.signal);
        setFinding(false);
        if (!controller.signal.aborted) setScope(found?.heading ?? 'No current results. You can still use the local sketch.');
      }}>Find more characters</button>
      <button type="button" disabled={!enabled} onClick={async () => {
        setWorking(true);
        setScope('');
        setResult(undefined);
        const controller = new AbortController();
        operation.current = controller;
        const tailored = await session.sketchAnalysis(source.id, { topic, subject: subject.trim() }, controller.signal);
        setWorking(false);
        if (controller.signal.aborted) return;
        setResult(tailored);
        setSelected(tailored?.facets.map((_, index) => index) ?? []);
        if (!tailored) setScope('No current questions. You can still use the local sketch.');
      }}>Tailor with AI</button>
      {(working || finding) && <button type="button" onClick={() => operation.current?.abort()}>Cancel</button>}
    </div>
    {!hasDiscussion && <p className="muted">Discuss a sketch first to tailor questions or look up names in that discussion.</p>}
    {scope && <p role="status">{scope}</p>}
    {result?.facets.length && result.current() ? <fieldset>
      <legend>{result.heading}</legend>
      {result.facets.map((row, index) => <label className="check" key={row.prompt}><input type="checkbox" checked={selected.includes(index)}
        onChange={event => setSelected(event.target.checked ? [...selected, index] : selected.filter(item => item !== index))} />
        <span><strong>{row.label}</strong><br />{row.prompt}</span></label>)}
      <button type="button" className="primary" disabled={!selected.length || session.sketchBlocked} onClick={() => {
        if (!result.current()) { setResult(undefined); setScope('The discussion changed. Tailor a fresh sketch or use the local starter.'); return; }
        const questions = result.facets.filter((_, index) => selected.includes(index)).map(row => row.prompt).join('\n\n');
        const focus = subject.trim();
        insert(subject, focus && !questions.includes(focus) ? `About ${focus}:\n\n${questions}` : questions);
      }}>{append ? 'Append selected questions' : 'Use selected'}</button>
    </fieldset> : null}
  </Dialog>;
}

export function SketchPassageActions({ source, session, message, open }: Pick<Props, 'source' | 'session' | 'open'> & { message: Message }) {
  const captured = useRef<string>(undefined);
  if (!sketchReplyAuthor(source, message)) return null;
  function selectedText() {
    const selection = window.getSelection();
    const text = document.getElementById(`discussion-text-${message.id}`);
    if (selection?.rangeCount !== 1 || selection.isCollapsed || !text) return;
    const range = selection.getRangeAt(0);
    if (text.contains(range.startContainer) && text.contains(range.endContainer)) return range.toString();
  }
  return <div className="actions">
    <button type="button" className="preparation-link" disabled={session.readOnly}
      onPointerDown={() => { captured.current = selectedText(); }} onPointerCancel={() => { captured.current = undefined; }}
      onClick={event => {
        const seed = selectedText() ?? (event.detail && window.getSelection()?.isCollapsed ? captured.current : undefined);
        captured.current = undefined;
        open({ kind: 'save-sketch', message, seed: seed || undefined });
      }}>Save to Background</button>
    {source.receipts.filter(receipt => sketchReceiptMatches(receipt, message)).map(receipt => {
      const part = source.background?.find(part => part.id === receipt.object);
      if (!part || receipt.proposal.kind !== 'background-supplement') return null;
      return <div className="background-save-receipt" key={receipt.id}>
        <small>Saved to Background · {receipt.proposal.title ?? part.title}</small>
        <button type="button" disabled={session.readOnly || part.revision !== receipt.backgroundUndo?.revision}
          aria-label={`Undo Background save · ${receipt.proposal.title ?? part.title}`}
          onClick={() => void session.undo(receipt)}>Undo Background save</button>
      </div>;
    })}
  </div>;
}

export function SketchSupplement({ source, session, message, seed, close }: Pick<Props, 'source' | 'session' | 'close'> & { message: Message; seed?: string }) {
  const [author] = useState(() => sketchReplyAuthor(source, message));
  const [operation] = useState(id);
  const [title, setTitle] = useState('Discussion sketch');
  const [text, setText] = useState(seed ?? message.text);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const stale = !retainedSketchReply(source, message, author);
  const duplicate = source.background?.find(part => sketchWording(part.text) === sketchWording(text));
  const overlong = text.length > 24_000;
  const blocked = saving || session.readOnly || stale || overlong || !title.trim() || !text.trim();
  return <Dialog title="Save to Background" className="preparation-sheet" close={() => { if (!pending.current) close(); }}>
    <form className="preparation-body note-form" onSubmit={async event => {
      event.preventDefault();
      if (pending.current || blocked) return;
      pending.current = true;
      setSaving(true);
      setFailed(false);
      if (await session.saveSketch(source.id, message, title, text, author, Boolean(duplicate), operation)) close();
      else { pending.current = false; setSaving(false); setFailed(true); }
    }}>
      <small>{seed === undefined ? 'Whole reply' : 'Selected text'}{source.kind === 'story' && message.anchor ? ` · ${anchorText(message.anchor, source)}` : ''}</small>
      <label>Passage title<input name="title" value={title} maxLength={120} onChange={event => setTitle(event.target.value)} /></label>
      <label>Passage<textarea name="passage" value={text} rows={10} maxLength={24_000} onChange={event => setText(event.target.value)} /></label>
      {stale ? <p role="status">This reply changed. Open Save to Background from the current reply to review it again.</p>
        : overlong ? <p role="status">Shorten the passage to 24,000 characters or select a smaller excerpt.</p>
        : failed ? <p role="status">The passage could not be saved. Your edits are still here.</p> : null}
      {duplicate && <p role="status">This wording matches “{duplicate.title}”. Edit it or save another copy.</p>}
      <button className="primary" type="submit" disabled={blocked}>{duplicate ? 'Save another copy' : 'Save passage'}</button>
    </form>
  </Dialog>;
}

function Evidence({ plan, aliases }: { plan: NotePlan; aliases: string[] }) {
  return <details className="note-evidence"><summary>Source</summary>{aliases.map(alias => {
    const excerpt = plan.aliases.get(alias)?.excerpt;
    const fact = plan.authority.facts.find(item => item.alias === alias);
    return <blockquote key={alias}><small>{fact ? 'Saved fact' : excerpt?.role === 'author' ? 'You' : excerpt?.role === 'partner' ? 'Coauthor' : 'Retained material'}</small>
      <p>{fact?.text ?? excerpt?.text}</p></blockquote>;
  })}</details>;
}

const labels = { facts: 'Remembered details', background: 'Background passages', ideas: 'Later ideas', foundation: 'Foundation', opening: 'Opening' };
const jobLabel = (job: NonNullable<Session['notesRun']>['jobs'][number]) => {
  const product = job.packet.product;
  return product === 'read' ? `Reading ${job.id.split('-').at(-1)}` : product === 'reconcile' ? 'Reconcile decisions' : labels[product];
};

type NoteFilter = 'all' | 'facts' | 'ideas' | 'background';

function OrganizeNotes({ session, source, close, open, defer, filterOwner }: {
  session: Session; source: Source; close: () => void; open: Props['open']; defer: () => void; filterOwner?: string;
}) {
  const run = session.notesRun;
  const [filter, setFilter] = useState<NoteFilter>('all');
  const [allMessages, showAllMessages] = useState(false);
  const [saving, setSaving] = useState(false);
  const { model, limit } = session.notesSetup;
  const busy = session.busy('background-analysis') || session.busy('brainstorm') || session.busy('summary');
  const current = !!run && session.notesAreCurrent(source);
  const done = run?.jobs.filter(job => job.status === 'done').length ?? 0;
  const planned = run ? run.jobs.length + (run.plan.mode === 'segmented' && !run.jobs.some(job =>
    job.packet.product !== 'read' && job.packet.product !== 'reconcile') ? run.plan.products.length +
      (run.jobs.some(job => job.packet.product === 'reconcile') ? 0 : 1) : 0) : 0;
  const incomplete = !!run && (done < planned || run.problem);
  const documentsChanged = !!run && (source.foundation !== run.plan.source.foundation || source.opening !== run.plan.source.opening ||
    source.setupRevisions?.foundation !== run.plan.source.setupRevisions?.foundation || source.setupRevisions?.opening !== run.plan.source.setupRevisions?.opening);
  const showDurable = filter === 'all' || filter === 'facts';
  const discussion = session.noteDetailReviews(source);
  const durable = discussion.filter(row => !filterOwner || allMessages || row.owner === filterOwner);
  const rows = !run || filterOwner && !allMessages ? [] : session.noteRows(run).filter(row => filter === 'all' || row.product === filter);
  const pendingCount = (groups: typeof discussion) => groups.reduce((count, { owner, review }) => count + review.rows.filter(row =>
    session.detailInputs(owner)[row.id]?.selected && !source.receipts.some(receipt => receipt.id === row.id)).length, 0);
  const selected = (run ? Object.keys(run.selected).length : 0) + pendingCount(discussion);
  const hidden = selected - rows.filter(row => run?.selected[row.id]).length - (showDurable ? pendingCount(durable) : 0);
  const selectAll = () => {
    if (showDurable) for (const { owner, review } of durable) {
      if (!session.detailReviewCurrent(owner, review)) continue;
      const inputs = { ...session.detailInputs(owner) };
      for (const row of review.rows) {
        if (row.compare || row.wordingCheck || source.receipts.some(receipt => receipt.id === row.id) ||
            !detailEvidenceCurrent(source, row) || detailSupersession(source, detailKey(row.text), row.from) ||
            dismissedDetail(source, detailKey(row.text), row.from) ||
            source.facts.some(fact => detailKey(fact.text) === detailKey(row.text))) continue;
        inputs[row.id] = { ...inputs[row.id] ?? { text: row.text }, selected: true };
      }
      session.editDetailInputs(owner, inputs);
    }
    if (run) for (const row of rows) if (!row.target && !run.selected[row.id] && !source.receipts.some(receipt => receipt.id === row.id) &&
        !session.noteProblem(source, row)) session.selectNote(run, row.id, { text: row.text, title: row.title });
  };
  return <section className="organize-notes compact-notes" aria-label="Organize notes">
    <div className="notes-toolbar">
      <button type="button" onClick={close}>Back</button><strong>Organize notes</strong>
      <button type="button" className="outline" disabled={busy || session.readOnly} onClick={() => void session.organizeNotes()}>{run ? 'Scan again' : 'Scan discussion'}</button>
      {run?.running && <button type="button" onClick={() => session.cancelNotes()}>Cancel scan</button>}
    </div>
    {filterOwner && !allMessages && <button type="button" onClick={() => showAllMessages(true)}>All discussion</button>}
    <div className="actions" aria-label="Filter notes">{(['all', 'facts', 'ideas', 'background'] as const).map(item =>
      <button type="button" key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}</div>
    <div className="notes-scroll">
      {!run && <p className="muted">Scan the full discussion and check saved documents. Up to {limit} parallel requests with {model}.</p>}
      {run && <div className="notes-progress">
        <progress aria-label="Organize notes progress" value={done} max={Math.max(1, planned)} />
        <p role="status">{done} of {planned} steps · {run.running ? `${run.jobs.filter(job => job.status === 'running').length} active` :
          !current || documentsChanged ? 'Saved material changed · Recheck available' : incomplete ? 'Review incomplete' : 'Review findings'}</p>
        {run.problem && <p className="warning" role="alert">{run.problem}</p>}
        {run.failure && <p className="warning" role="alert">{run.failure}</p>}
        <details><summary>Review steps</summary><ul>{run.jobs.map(job => <li key={job.id}>{jobLabel(job)} · {job.status}{job.error ? ` · ${job.error}` : ''}</li>)}</ul>
          <button type="button" onClick={() => open({ kind: 'diagnostics', chain: run.id })}>Diagnostics</button>
        </details>
        {!run.running && (incomplete || !current || documentsChanged) && !run.problem && <button type="button" disabled={busy || session.readOnly}
          onClick={() => void session.organizeNotes(true)}>{current && !documentsChanged ? 'Retry incomplete' : 'Recheck saved material'}</button>}
      </div>}
      {(rows.length > 0 || showDurable && durable.length > 0) && <button type="button" disabled={session.readOnly} onClick={selectAll}>Select all eligible · {filter === 'all' ? 'All results' : filter}</button>}
      {showDurable && durable.map(({ owner, review }) =>
        <RememberedDetails key={owner} source={source} session={session} owner={owner} review={review} batch />)}
      {rows.map(row => {
        const receipt = source.receipts.find(item => item.id === row.id);
        const choice = run?.selected[row.id];
        const problem = !receipt && session.noteProblem(source, row, choice?.text);
        const saved = receipt?.selection === 'accepted' ? session.savedNoteText(source, receipt) : undefined;
        const currentPart = receipt?.proposal.kind === 'background-supplement' ? source.background?.find(part => part.id === receipt.object) : undefined;
        return <details className="note-row compact-note" key={row.id}>
          <summary><span className="note-kind">{labels[row.product]}</span><span>{currentPart?.title ?? choice?.title ?? row.title}{row.title ? ' · ' : ''}{saved ?? choice?.text ?? row.text}</span>
            <small>{receipt ? receipt.selection === 'rejected' ? 'Dismissed' : saved === undefined ? 'Removed' : 'Saved' : problem ? 'Review needed' :
              row.target ? 'Replacement' : choice ? 'Selected' : row.suggested ? 'Suggested' : 'To review'}</small>
          </summary>
          <div className="note-details">
            <p>{saved ?? choice?.text ?? row.text}</p>
            {row.target && <p>Current comparison: {row.target.text}</p>}
            {problem && <p className="warning">{problem}</p>}
            <details><summary>Source and original wording</summary><p>{row.text}</p>
              {row.spans.map(span => {
                const message = source.brainstorm.find(item => sameSpan(span, item));
                return <blockquote key={JSON.stringify(span)}>{message?.text.slice(span.start, span.end) ?? 'Source version unavailable'}</blockquote>;
              })}
              {row.citations.map(fact => <blockquote key={fact.id}>{fact.text}</blockquote>)}
            </details>
            {receipt ? <div className="actions">
              {receipt.selection === 'accepted' && receipt.object && row.product === 'facts' &&
                <SavedFact session={session} scope={source.id} factId={receipt.object} fact={source.facts.find(fact => fact.id === receipt.object)} removed />}
              {receipt.selection === 'accepted' && row.product === 'ideas' &&
                <button type="button" onClick={() => open({ kind: 'idea', idea: source.ideas.find(idea => idea.id === receipt.object) })} disabled={!saved}>Edit idea</button>}
              {receipt.selection === 'accepted' && row.product === 'background' && <button type="button" onClick={() => open({ kind: 'references' })}>Edit in Background</button>}
              <button type="button" disabled={session.readOnly} onClick={() => void session.undoOrganizedNote(run!, receipt)}>{receipt.selection === 'rejected' ? 'Restore' : 'Undo'}</button>
            </div> : <>
              <label className="check"><input type="checkbox" checked={!!choice} disabled={session.readOnly || !!problem && !choice}
                onChange={event => session.selectNote(run!, row.id, event.target.checked ? { text: row.text, title: row.title } : undefined)} />
                {row.target ? 'Replace this saved detail' : 'Select for saving'}</label>
              <button type="button" disabled={session.readOnly} onClick={() => void session.dismissOrganizedNote(run!, row.id)}>Dismiss</button>
              {choice && <div className="note-form">
                {row.product === 'background' && <label>Passage title<input maxLength={120} value={choice.title ?? ''}
                  onChange={event => session.selectNote(run!, row.id, { ...choice, title: event.target.value })} /></label>}
                <label>Reviewed wording<textarea maxLength={1200} value={choice.text}
                  onChange={event => session.selectNote(run!, row.id, { ...choice, text: event.target.value })} /></label>
              </div>}
            </>}
          </div>
        </details>;
      })}
      {filter === 'all' && (['foundation', 'opening'] as const).map(field => {
        const job = run?.jobs.find(job => job.packet.product === field);
        const findings = job?.result?.findings ?? [];
        const label = labels[field];
        return <details className="note-row document-check" key={field} open={findings.length > 0 || undefined}>
          <summary>{label} · {!source[field] ? `No saved ${label}` : !run ? 'Available to check' :
            !current || documentsChanged ? 'Recheck available' : job?.status !== 'done' ? 'Check incomplete' :
              findings.length ? `${findings.length} to review` : run.plan.discussion.some(row => row.role === 'author') ||
              run.plan.authority.facts.length ? 'No conflict found in checked material' : 'No discussion decisions available'}</summary>
          {run && findings.map((finding, index) => <article key={index} className="note-details">
            <strong>{finding.kind === 'conflict' ? 'Conflict' : finding.kind === 'missing' ? 'Missing' : 'Suggestion'}</strong>
            <p>{finding.reason}</p>{finding.passage && <blockquote>{finding.passage}</blockquote>}
            <Evidence plan={run.plan} aliases={finding.from} />
            <button type="button" className="outline" disabled={session.readOnly || !current || documentsChanged}
              onClick={() => open({ kind: 'story-document', navigation: { field, directions: finding.direction, reviewed: run.plan.source, savedOnly: true } })}>Review revision</button>
          </article>)}
          <button type="button" onClick={() => open({ kind: 'story-document', navigation: { field } })}>Open {label}</button>
        </details>;
      })}
    </div>
    <footer className="preparation-footer">
      <button type="button" onClick={defer}>Review later</button>
      {selected > 0 && <button type="button" className="primary" disabled={saving || session.readOnly}
        onClick={async () => { setSaving(true); await session.saveOrganizedNotes(run, true); setSaving(false); }}>Save selected ({selected}){hidden ? ` · ${hidden} hidden` : ''}</button>}
      <small>Scan review is kept until you leave this generator or lock.</small>
    </footer>
  </section>;
}
