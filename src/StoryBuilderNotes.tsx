import { useLayoutEffect, useRef, useState } from 'react';
import type { Message, Source } from './domain';
import { detailKey, detailReviewLimit, priorDraftMask, type SetupScope } from './planning';
import { type NotePlan } from './organizeNotes';
import { ProposalCard, type Panel } from './Panes';
import type { Session } from './session';
import { storyTopics, topicMarks, topicOrder, type StoryTopic } from './storyBuilderTopics';
import { Dialog } from './ui';

type Props = { source: Source; session: Session; close: () => void; open: (panel: Panel) => void; discuss: () => void };

export function StoryChecklist({ source, session, close, open, discuss, docked = false }: Props & { docked?: boolean }) {
  const dock = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (docked) dock.current?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
  }, [docked]);
  const [expanded, setExpanded] = useState<StoryTopic>();
  const marks = topicMarks(source);
  function insert(topic: StoryTopic, sketch: boolean) {
    const text = sketch ? topic === 'supporting_cast' ? 'Sketch one or two supporting characters who fit what we’ve already established.'
      : `Sketch one concrete possibility for ${storyTopics[topic][1]}.`
      : `Ask me one question about ${storyTopics[topic][1]} that would help us develop this story.`;
    if (session.appendPlanningStarter(source.id, text)) discuss();
  }
  const content = <>
    <div className="preparation-body">
      {topicOrder.map(topic => <section className="checklist-topic" key={topic}>
        <div>
          <label className="check"><input name={topic} type="checkbox" checked={marks.has(topic)} disabled={session.readOnly}
            aria-label={`Discussed: ${storyTopics[topic][0]}`} onChange={event => void session.setTopic(source.id, topic, event.target.checked)} /></label>
          <button type="button" aria-expanded={expanded === topic} onClick={() => setExpanded(expanded === topic ? undefined : topic)}>{storyTopics[topic][0]}</button>
          {marks.has(topic) && <small>Discussed</small>}
        </div>
        {expanded === topic && <div className="actions">
          <button type="button" disabled={session.planningStarterBlocked} onClick={() => insert(topic, false)}>Ask me</button>
          <button type="button" disabled={session.planningStarterBlocked} onClick={() => insert(topic, true)}>Sketch it for me</button>
          {source.topicOverrides?.[topic] !== undefined && <button type="button" disabled={session.readOnly}
            onClick={() => void session.setTopic(source.id, topic)}>Use automatic marks</button>}
        </div>}
      </section>)}
      {session.planningStarterBlocked && !session.readOnly && <p>Return to the discussion and remove the current attachment before inserting a starter.</p>}
    </div>
    <footer className="preparation-footer"><button type="button" onClick={() => open({ kind: 'organize-notes' })}>Organize notes</button></footer>
  </>;
  if (docked) return <aside ref={dock} className="story-checklist-dock" aria-label="Story checklist" onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
  }}>
    <header className="dialog-heading"><h2>Story checklist</h2><button type="button" onClick={close} aria-label="Close checklist">×</button></header>
    {content}
  </aside>;
  return <Dialog title="Story checklist" className="preparation-sheet story-checklist" close={close}>{content}</Dialog>;
}

export function SketchSupplement({ source, session, message, seed, close }: Pick<Props, 'source' | 'session' | 'close'> & { message: Message; seed?: string }) {
  const [title, setTitle] = useState('Discussion sketch');
  const [text, setText] = useState(seed || message.text);
  const [saving, setSaving] = useState(false);
  return <Dialog title="Save to Background" className="preparation-sheet" close={() => { if (!saving) close(); }}>
    <form className="preparation-body note-form" onSubmit={async event => {
      event.preventDefault();
      setSaving(true);
      if (await session.saveSketch(source.id, message, title, text)) close();
      else setSaving(false);
    }}>
      <label>Passage title<input name="title" value={title} maxLength={120} onChange={event => setTitle(event.target.value)} /></label>
      <label>Passage<textarea name="passage" value={text} rows={10} maxLength={24_000} onChange={event => setText(event.target.value)} /></label>
      <button className="primary" type="submit" disabled={saving || session.readOnly || !title.trim() || !text.trim()}>Save passage</button>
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

export function OrganizeNotes({ session, source, close, open, discuss }: Props) {
  const run = session.notesRun;
  const [editing, setEditing] = useState<{ scope: SetupScope; directions: string; keep: string }>();
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [visible, setVisible] = useState<Record<string, number>>({});
  const { model, limit } = session.notesSetup;
  const busy = session.busy('background-analysis') || session.busy('brainstorm') || session.busy('summary');
  const current = !!run && session.notesAreCurrent(source);
  const canSave = !!run && session.notesAreCurrent(source, false);
  const done = run?.jobs.filter(job => job.status === 'done').length ?? 0;
  const planned = run ? run.jobs.length + (run.plan.mode === 'segmented' && !run.jobs.some(job =>
    job.packet.product !== 'read' && job.packet.product !== 'reconcile') ? run.plan.products.length +
      (run.jobs.some(job => job.packet.product === 'reconcile') ? 0 : 1) : 0) : 0;
  const incomplete = !!run && (done < planned || run.problem);
  const documentsChanged = !!run && (source.foundation !== run.plan.source.foundation || source.opening !== run.plan.source.opening);
  const selected = run ? Object.keys(run.selected).length : 0;
  const reply = source.brainstorm.findLast(row => row.kind === 'partner' && row.replyTo && row.replyTo === run?.revision);
  const fresh = (scope: 'opening' | 'foundation') => { void session.suggestProject(scope); discuss(); };
  return <Dialog title="Organize notes" className="preparation-sheet organize-notes" close={close}>
    <div className="preparation-body">
      {!run ? <>
        <p>Review the full saved discussion and check the current Foundation and Opening. You choose what to keep.</p>
        <p>{source.brainstorm.filter(row => row.kind !== 'epoch').length} retained messages · {model} · Up to {limit} parallel requests</p>
        <p>{3 + Number(Boolean(source.foundation.trim())) + Number(Boolean(source.opening.trim()))} checks, with extra readings if the discussion needs to be split. Progress stays in this unlocked generator.</p>
      </> : <>
        <div className="notes-progress">
          <progress aria-label="Organize notes progress" value={done} max={Math.max(1, planned)} />
          <p role="status">{done} of {planned} steps · {run.running ? `${run.jobs.filter(job => job.status === 'running').length} active` :
            !current ? 'Saved material changed' : incomplete ? 'Review incomplete' : documentsChanged ? 'Document updated · Recheck available' : 'Review findings'}</p>
          <p>{run.plan.discussion.length} retained messages · {run.plan.mode === 'direct' ? 'Full discussion per check' : 'Chronological readings'} · Up to {run.limit} parallel requests</p>
          {!run.plan.discussion.some(row => row.role === 'author' || row.role === 'partner') && <p>No saved discussion decisions were available to check against.</p>}
          {run.problem && <p className="warning" role="alert">{run.problem}</p>}
          {run.failure && <p className="warning" role="alert">{run.failure}</p>}
          <details><summary>Review steps</summary><ul>{run.jobs.map(job => <li key={job.id}>{jobLabel(job)} · {job.status}{job.error ? ` · ${job.error}` : ''}</li>)}</ul></details>
          <button type="button" onClick={() => open({ kind: 'diagnostics', chain: run.id })}>Diagnostics</button>
        </div>
        {reply && <section className="revision-review"><h3>Revised documents</h3>
          {reply.proposals?.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} source={source} session={session}
            open={open} old={false} message={reply} discuss={discuss} revised />)}
        </section>}
        {(['foundation', 'opening'] as const).map(field => {
          const job = run.jobs.find(job => job.packet.product === field);
          const findings = job?.result?.findings ?? [];
          const changed = source[field] !== run.plan.source[field];
          return <section key={field} className="card document-check">
            <h3>{labels[field]}</h3>
            {!source[field] ? <div className="actions"><span>No saved {labels[field]}</span>
              <button type="button" disabled={busy || session.readOnly} onClick={() => fresh(field)}>Suggest {labels[field]}</button></div>
              : changed ? <p>{labels[field]} updated · Recheck available</p>
              : !current || job?.status !== 'done' ? <p>Check incomplete</p>
              : !findings.length && <p>{run.plan.discussion.some(row => row.role === 'author') ? 'No conflict found in reviewed decisions' : 'No discussion decisions available'}</p>}
            {!changed && findings.map((finding, index) => <article className="card" key={index}>
              <strong>{finding.kind === 'conflict' ? 'Conflict' : finding.kind === 'missing' ? 'Missing' : 'Suggestion'}</strong>
              <p>{finding.reason}</p>
              {finding.passage && <blockquote>{finding.passage}</blockquote>}
              <Evidence plan={run.plan} aliases={finding.from} />
              <div className="actions">
                <button type="button" disabled={session.planningStarterBlocked}
                  onClick={() => { if (session.appendPlanningStarter(source.id, `Discuss this possible ${field} change: ${finding.direction}`)) discuss(); }}>Discuss</button>
                <button className="outline" type="button" disabled={!current || busy || session.readOnly}
                  onClick={() => setEditing({ scope: field, directions: finding.direction, keep: '' })}>Suggest a revised {field}</button>
                {source.foundation && source.opening && !documentsChanged && <button type="button" disabled={!current || busy || session.readOnly}
                  onClick={() => setEditing({ scope: 'both', directions: finding.direction, keep: '' })}>Revise both</button>}
              </div>
            </article>)}
          </section>;
        })}
        {editing && <form className="card note-form" onSubmit={async event => {
          event.preventDefault();
          setGenerating(true);
          if (await session.reviseFromNotes(run, editing.scope, editing.directions, editing.keep)) setEditing(undefined);
          setGenerating(false);
        }}>
          <h3>{editing.scope === 'both' ? 'Revise Foundation and Opening' : `Revise ${labels[editing.scope]}`}</h3>
          <label>Directions<textarea name="directions" autoFocus value={editing.directions} maxLength={2000} onChange={event => setEditing({ ...editing, directions: event.target.value })} /></label>
          <label>Exact words to keep (optional)<input name="exact-words" value={editing.keep} maxLength={240} onChange={event => setEditing({ ...editing, keep: event.target.value })} /></label>
          <div className="actions"><button className="primary" type="submit" disabled={generating || busy || !current || !editing.directions.trim() ||
            priorDraftMask(source)(editing.directions) !== editing.directions}>{generating ? 'Generating…' : 'Generate revision'}</button>
            <button type="button" disabled={generating} onClick={() => setEditing(undefined)}>Cancel revision</button></div>
        </form>}
        {(['facts', 'background', 'ideas'] as const).map(product => {
          const rows = session.noteRows(run).filter(row => row.product === product);
          return rows.length > 0 && <section key={product} className="card note-group"><h3>{labels[product]}</h3>
            {rows.slice(0, visible[product] ?? detailReviewLimit).map(row => {
              const receipt = source.receipts.find(item => item.id === row.id);
              const duplicate = product === 'facts' && source.facts.some(fact => detailKey(fact.text) === detailKey(row.text)) ||
                product === 'ideas' && source.ideas.some(idea => detailKey(idea.text) === detailKey(row.text)) ||
                product === 'background' && source.background?.some(part => detailKey(part.text) === detailKey(row.text));
              const selectedRow = run.selected[row.id];
              const compared = run.plan.authority.facts.find(fact => fact.alias === row.compare);
              return <article key={row.id} className="note-row">
                <p>{row.text}</p>
                {row.title && <strong>{row.title}</strong>}
                {row.suggested && <small>Suggested</small>}
                {compared && !receipt && <p>Compare with the saved detail: {compared.text}</p>}
                <Evidence plan={run.plan} aliases={row.from} />
                {receipt ? receipt.selection === 'accepted' ? <div className="actions"><span>Saved</span>
                  <button type="button" disabled={session.readOnly || !current} onClick={() => void session.undoOrganizedNote(run, receipt)}>Undo</button></div> : <small>Dismissed</small>
                  : duplicate ? <small>Already saved</small> : <div className="actions"><label className="check"><input name={row.id} type="checkbox" checked={!!selectedRow} disabled={!selectedRow && (!canSave || run.running || session.readOnly)}
                    onChange={event => session.selectNote(run, row.id, event.target.checked ? { text: row.text, title: row.title } : undefined)} />
                    {compared ? 'Replace this saved detail' : 'Select for saving'}</label>
                    <button type="button" disabled={!canSave || run.running || session.readOnly}
                      onClick={() => void session.dismissOrganizedNote(run, row.id)}>Dismiss</button></div>}
                {selectedRow && <div className="note-form">
                  {product === 'background' && <label>Passage title<input name="title" maxLength={120} value={selectedRow.title} onChange={event =>
                    session.selectNote(run, row.id, { ...selectedRow, title: event.target.value })} /></label>}
                  <label>Reviewed wording<textarea name="wording" maxLength={1200} value={selectedRow.text} onChange={event =>
                    session.selectNote(run, row.id, { ...selectedRow, text: event.target.value })} /></label>
                </div>}
              </article>;
            })}
            {rows.length > (visible[product] ?? detailReviewLimit) && <button type="button" onClick={() =>
              setVisible({ ...visible, [product]: (visible[product] ?? detailReviewLimit) + detailReviewLimit })}>
              Show more ({rows.length - (visible[product] ?? detailReviewLimit)} remaining)</button>}
          </section>;
        })}
      </>}
    </div>
    <footer className="preparation-footer">
      {run?.running ? <><button type="button" onClick={close}>Keep working</button><button type="button" onClick={() => session.cancelNotes()}>Cancel</button>
        <small>Requests already sent may incur charges.</small></> : <>
        {selected > 0 && run && <button type="button" className="primary" disabled={saving || !canSave || session.readOnly}
          onClick={async () => { setSaving(true); await session.saveOrganizedNotes(run); setSaving(false); }}>Save selected ({selected})</button>}
        {incomplete && current && !documentsChanged && !run?.problem && <button type="button" disabled={busy || session.readOnly}
          onClick={() => void session.organizeNotes(true)}>Retry incomplete</button>}
        <button type="button" className={run ? 'outline' : 'primary'} disabled={busy || session.readOnly}
          onClick={() => void session.organizeNotes()}>{run ? 'Start new review' : 'Start review'}</button>
      </>}
    </footer>
  </Dialog>;
}
