import { StoryTools } from './StoryBuilderNotes';
import { useStoryDocument, type DocumentNavigation } from './StoryDocument';
import { RevisionActions } from './RevisionActions';
import { SavedFact } from './SavedFact';
import { readTopics, topicMarks } from './storyBuilderTopics';
import { actionFor, coverageLabel, documentLabel, proposalReference, replaceDocument, resolveDocument, resolveProposal, type ProposalReference } from './planning';
import { RememberedDetails } from './PlanningReview';
import { SavedMaterial } from './MaterialEditor';
import { SituationReview } from './SituationReview';
import { ideaTimingStatus, projectActivations, proposalPresentation, resolveSceneLink, timingOptions } from './ideaTiming';
import { describedCondition, type IdeaOpportunity } from './ideaOpportunities';
import { SceneMemory } from './SceneMemory';
import { pendingSceneGroups, retainedSceneObservation, resolveScenes, sceneElementId, type PlannedScene, type SceneMark, type ScenePosition, type SceneRange, type SceneReference } from './scenes';
import { backgroundProposalCurrent, resolveBackgroundReference } from './background';
import { BackgroundReference, backgroundStatus, type BackgroundPanel, type FoundationView } from './BackgroundPane';
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { anchorText, automaticNotes, compatibleBatches, currentSummaryRevision, generatedReply, id, ideaDurations, ideaInScope, latest, limitedContinuity, memoryEvent, replaceUnique, same, viewpoints, type Entry, type Idea, type Message, type Proposal, type RevisionAction, type Source, type Turn, type Workspace } from './domain';
import type { Session } from './session';
import type { GuideEntry } from './Guide';
import { agreementStatus } from './preparationState';
import { PreparationRow, SummaryEditor } from './StoryPreparation';
import { Icon } from './Icon';
import { shortcuts } from './ui';

export type NewSourceDraft = { target: Entry['kind']; title?: string; opening?: string };

export type Panel = { kind: 'settings'; driveData?: boolean; savedBackup?: boolean } |
  { kind: 'guide'; entry: GuideEntry } |
  { kind: 'showcase' } |
  { kind: 'partnership' | 'personality' | 'viewpoints' | 'passage' | 'rename' | 'import' | 'project-text' | 'foundation' | 'extracted-foundation' } |
  { kind: 'prepare-story' | 'review-story' | 'quick-setup' | 'references' | 'opening-editor' | 'discussion-summary' | 'starting-ideas' | 'story-tools' | 'story-settings' | 'story-narrative-style' | 'story-writing-instructions' }
  | { kind: 'organize-notes'; owner?: string }
  | { kind: 'story-document'; navigation: DocumentNavigation }
  | { kind: 'sketch-options' }
  | { kind: 'save-sketch'; message: Message; seed?: string } |
  ({ kind: 'new'; returning?: boolean } & NewSourceDraft) |
  { kind: 'edit' | 'rollback'; turn: Turn } | { kind: 'copy'; through?: string; target: 'story' | 'project' } | { kind: 'remove-source'; entry: Entry } |
  { kind: 'remove-turn'; preview: NonNullable<ReturnType<Session['removalPreview']>> } |
  { kind: 'discussion-rollback'; preview: NonNullable<ReturnType<Session['discussionRollback']>> } |
  { kind: 'removed-text'; text: string } | { kind: 'scene'; mark?: SceneMark; remove?: boolean; rename?: boolean } |
  { kind: 'scene-plan'; plan?: PlannedScene } | { kind: 'scene-link' | 'scene-discussion'; reference: SceneReference } |
  { kind: 'revision-draft'; story: string; turn: Turn; draft: NonNullable<Session['snapshot']['drafts']['revision']> } |
  { kind: 'idea'; idea?: Idea; role?: 'director'; reactivate?: boolean; opportunity?: IdeaOpportunity } | { kind: 'rebuild-memory' | 'unsaved-input' } | { kind: 'proposal'; proposal: Proposal } | { kind: 'rewrite-directions'; origin: ProposalReference } | { kind: 'remembered-review' } | { kind: 'diagnostics'; chain?: string } |
  { kind: 'background'; panel: BackgroundPanel } |
  { kind: 'character-cards'; from: 'new'; creation: NewSourceDraft } |
  { kind: 'character-cards'; from: 'foundation' | 'background' } |
  { kind: 'sync-diagnostics'; stream?: string; sequence?: number };

type PaneProps = { session: Session; source: Source; active: boolean; open: (panel: Panel) => void };
export const inputClass = 'composer-input';

type Transcript = { entry?: string; streamText?: string; error?: string; endOnNewEntry?: boolean; late?: string };

function revealReadingTarget(pane: HTMLDivElement, selector: string, openAtEnd = false) {
  const target = pane.querySelector<HTMLElement>(selector);
  if (!target) return false;
  const visible = pane.getBoundingClientRect();
  const text = target.getBoundingClientRect();
  const padding = getComputedStyle(pane);
  const start = text.top - visible.top - parseFloat(padding.paddingTop);
  const end = text.bottom - visible.bottom + parseFloat(padding.paddingBottom);
  // Follow the end until showing more would push the start out of the pane.
  pane.scrollTop += openAtEnd ? end : Math.min(Math.max(0, end), start);
  return end >= start;
}

function Reading({ session, pane, active, transcript, className = '', children }: {
  session: Session; pane: string; active: boolean; transcript?: Transcript; className?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef<{ entry?: string; error?: string; late?: string; streaming: boolean; filled: boolean } | undefined>(undefined);
  const bottom = useRef(true);
  const { entry, streamText, error, endOnNewEntry, late } = transcript ?? {};
  const initialEntry = useRef(entry);
  const followText = transcript !== undefined;
  useLayoutEffect(() => {
    const element = ref.current!;
    function position() {
      if (!element.clientHeight) return;
      const last = previous.current;
      const streaming = streamText !== undefined;
      const next = { entry, error, late, streaming, filled: streaming && last?.streaming === true && last.entry === entry && last.filled };
      if (!followText) {
        if (!last) element.scrollTop = session.readingPosition(pane);
      } else if (error && error !== last?.error) {
        revealReadingTarget(element, '[data-reading-error]');
      } else if (streaming) {
        if (streamText && !next.filled) next.filled = revealReadingTarget(element, '[data-reading-text]');
      } else if (!last || (!last.streaming && entry !== last.entry)) {
        revealReadingTarget(element, '[data-reading-text]', endOnNewEntry || (!last && entry === initialEntry.current));
      } else if (late !== last.late && bottom.current) {
        element.scrollTop = element.scrollHeight;
      }
      bottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      previous.current = next;
    }
    position();
    const narrow = matchMedia('(max-width: 760px)');
    narrow.addEventListener('change', position);
    return () => narrow.removeEventListener('change', position);
  }, [active, pane, followText, entry, streamText, error, endOnNewEntry, late, session]);
  return <div ref={ref} className={`reading ${className}`} tabIndex={0} onScroll={event => {
    const element = event.currentTarget;
    if (element.clientHeight) {
      bottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      session.setReadingPosition(pane, element.scrollTop);
    }
  }}>{children}</div>;
}

function PovMenu({ session, source, more }: { session: Session; source: Source; more: () => void }) {
  const [opened, setOpened] = useState(false);
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const valid = viewpoints(source);
  const { recent } = session.snapshot.drafts;
  const checked = session.currentViewpoint;
  const options = recent.filter(name => valid.includes(name)).slice(0, 3);
  useLayoutEffect(() => {
    if (!opened) return;
    const selected = menu.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? menu.current?.querySelector<HTMLElement>('[role="option"]');
    selected?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!event.composedPath().includes(popover.current!)) setOpened(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [opened]);
  function close() { setOpened(false); trigger.current?.focus({ preventScroll: true }); }
  function keys(event: KeyboardEvent) {
    const rows = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const current = rows.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 :
        (current + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      rows[next]?.focus();
    }
  }
  return <div className="pov" ref={popover} onBlur={event => {
    // Safari can clear focus before delivering a click on another option.
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpened(false);
  }}>
    <button type="button" ref={trigger} className="outline truncate" role="combobox" aria-label={`Viewpoint: ${checked || 'Narrator / No POV'}`}
      aria-expanded={opened} aria-controls="viewpoint-options" onClick={() => setOpened(value => !value)} onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpened(true); }
        if (event.key === 'Escape') close();
      }}>{checked ? `As ${checked}` : 'Narrator / No POV'} <span aria-hidden="true">▾</span></button>
    {opened && <div id="viewpoint-options" role="listbox" aria-label="Recent viewpoints" className="popover pov-menu" ref={menu} onKeyDown={keys}>
      {[...options, ''].map(name => <button type="button" key={name} role="option" disabled={session.readOnly} aria-selected={checked === name} onClick={() => { void session.pov(name); close(); }}>{name || 'Narrator / No POV'}</button>)}
      <button type="button" role="option" aria-selected={false} onClick={() => { close(); more(); }}>More…</button>
    </div>}
  </div>;
}

export function StoryPane({ session, source, active, open, sceneBack, sceneBackLabel }: PaneProps & { sceneBack?: () => void; sceneBackLabel?: string }) {
  const snapshot = session.snapshot;
  const { drafts, stream } = snapshot;
  const mode = drafts.story.trim() ? (drafts.mode === 'instruct' ? 'Instruct' : 'Write') : 'Continue';
  const label = drafts.writing.trim() ? `Discuss and ${mode.toLowerCase()}` : mode;
  const latestTurn = latest(source.turns);
  const revising = Boolean(drafts.revising && latestTurn);
  const busy = session.busy('narrative');
  const locked = session.readOnly || busy;
  const generated = latestTurn && generatedReply(latestTurn);
  const removed = session.removedTurnRecovery;
  const rolledBack = session.rolledBackPassages;
  const canRestore = removed && same(source.turns.map(turn => turn.version), removed.prefix);
  const partial = revising ? drafts.revisionPartial : drafts.partial;
  const readingTurn = stream?.id ?? latestTurn?.id;
  const scenes = resolveScenes(source, snapshot.derived);
  const breaks = new Map<string, SceneRange[]>();
  for (const range of scenes.ranges.slice(1)) {
    const key = range.position.version + '/' + range.position.field;
    breaks.set(key, [...breaks.get(key) ?? [], range]);
  }
  function passage(turn: Turn, field: 'input' | 'prose', text: string) {
    const cuts = breaks.get(turn.version + '/' + field);
    if (!cuts?.length) return text;
    let offset = 0;
    return <>{cuts.map(cut => {
      const preceding = text.slice(offset, cut.position.at);
      offset = cut.position.at;
      return <Fragment key={cut.id}>{preceding}<span className={`scene-divider${(!preceding.trim() || /\n\s*$/u.test(preceding)) ? ' paragraph' : ''}`} aria-label={cut.baseTitle || 'Situation change'}
        role="separator" id={sceneElementId(cut.position)}><button type="button" className="scene-edit-target"
          aria-label={`Edit situation · ${cut.title}`} data-title={cut.baseTitle}
          onClick={() => open({ kind: 'scene', mark: markForScene(source, cut) })} /></span></Fragment>;
    })}{text.slice(offset)}</>;
  }
  function revise(action: RevisionAction) {
    if (!latestTurn || !generated || locked) return;
    const draft = drafts.revision;
    if (draft?.text.trim() && (draft.version !== latestTurn.version || draft.turnId !== latestTurn.id)) {
      open({ kind: 'revision-draft', story: source.id, turn: latestTurn, draft });
    } else void session.sendRevision(action);
  }
  function actions(turn: Turn) {
    const post = latestTurn?.version === turn.version && turn.operation ? session.postStatus(turn) : undefined;
    return <details className="turn-menu">
      <summary aria-label={`Actions for turn ${source.turns.indexOf(turn) + 1}`}>···</summary>
      <div className="turn-actions">
        <button type="button" onClick={() => open({ kind: 'edit', turn })}>Edit turn</button>
        {latestTurn?.version !== turn.version && <button type="button" onClick={() => open({ kind: 'rollback', turn })}>Roll back here</button>}
        <button type="button" onClick={() => open({ kind: 'copy', target: 'story', through: turn.version })}>Fork from here</button>
        <button type="button" onClick={() => open({ kind: 'diagnostics', chain: turn.operation ?? turn.version })}>Diagnostics</button>
        {post && post !== 'admitted' && !session.busy('post') && <button type="button" disabled={session.readOnly} onClick={() => session.retryPost(turn)}>{post === 'failed' ? 'Retry Coauthor reaction' : 'Request Coauthor reaction'}</button>}
      </div>
    </details>;
  }
  return <section className={`pane story ${active ? 'mobile-active' : ''}`} aria-label="Story" data-testid="story-pane">
    <header className="pane-heading"><h2 className="eyebrow">Story</h2>{sceneBack && <button type="button" onClick={sceneBack}>{sceneBackLabel ?? 'Back to situations'}</button>}<button type="button" onClick={() => open({ kind: 'passage' })}>Add passage</button></header>
    <Reading session={session} pane="story" active={active} className="story-reading"
      transcript={{ entry: stream?.id ?? latestTurn?.version, streamText: stream?.text, endOnNewEntry: !generated }}>
      {!source.turns.length && !stream && <div className="empty-reading"><h2>The first page</h2><p>Write a passage, give Coauthor an instruction, or add your own prose.</p></div>}
      {[...source.turns, ...(stream && !stream.replace && !source.turns.some(turn => turn.id === stream.id)
        ? [{ id: stream.id, version: '', input: stream.input, prose: stream.text, mode: stream.mode, pov: stream.pov }] : [])].map((turn, index) =>
        <article key={turn.id} id={turn.version ? `turn-${turn.version}` : undefined} className={`turn ${!turn.version ? 'streaming' : ''}`}>
          <div className="turn-header"><span>Turn {index + 1}{turn.pov ? ` · As ${turn.pov}` : ''}</span>{turn.version && actions(turn)}</div>
          {turn.input && (turn.mode === 'write' ? <blockquote data-story-field="input">{passage(turn, 'input', turn.input)}</blockquote> : <details className="instructions"><summary>Instruction</summary><p>{turn.input}</p></details>)}
          <div className="prose" data-story-field="prose" data-reading-text={turn.id === readingTurn ? '' : undefined}>{stream?.replace === turn.version && stream.text ? stream.text : passage(turn, 'prose', turn.prose)}</div>
        </article>)}
      {partial && !stream && <details className="card recovery"><summary>{revising ? 'Recovered partial revision' : 'Recovered partial reply'}</summary>
        <p>This partial reply was never saved to the story.</p><div className="prose">{partial}</div></details>}
      {rolledBack?.length ? <details className="card recovery"><summary>Recover rolled-back passages</summary>
        {rolledBack.map(turn => <p key={turn.id}>{turn.prose}</p>)}<button type="button" className="outline" disabled={locked}
          onClick={() => void session.restore()}>Restore passages</button></details> : null}
      {removed && <details className="card recovery"><summary>Recover removed turn</summary>
        <p>{canRestore ? 'Restore the turn, its related Coauthor messages and any still-applicable directions together.'
          : 'The timeline changed after removal. You can copy the recovery text below.'}</p>
        {removed.turn.input && <p>{removed.turn.input}</p>}
        <p className="prose">{removed.turn.prose}</p>
        {removed.writing.removed.map(message => <p key={message.id}>{message.kind === 'author' ? 'You' : 'Coauthor'} · {message.text}</p>)}
        {removed.directions.removed.map(direction => <p key={direction.id}>Next reply · {direction.text}</p>)}
        <button type="button" onClick={() => open({ kind: 'removed-text', text: [
          removed.turn.input, removed.turn.prose,
          ...removed.writing.removed.map(message => `${message.kind === 'author' ? 'You' : 'Coauthor'} · ${message.text}`),
          ...removed.directions.removed.map(direction => `Next reply · ${direction.text}`),
        ].filter(Boolean).join('\n\n') })}>Copy recovery text…</button>
        <button type="button" className="outline" disabled={!canRestore || session.readOnly || busy}
          onClick={() => void session.restoreRemovedTurn()}>Restore turn</button>
      </details>}
      {!latestTurn && drafts.revision?.text.trim() && <details className="card recovery"><summary>Saved revision instructions</summary><p>{drafts.revision.text}</p></details>}
    </Reading>
    <form className="composer" onSubmit={(event: FormEvent) => {
      event.preventDefault();
      if (revising) revise('edit');
      else void session.sendNarrative();
    }}>
      <div className="composer-tools">
        <div className="mode" aria-label="Writing mode">
          <button type="button" aria-pressed={!revising && drafts.mode === 'write'} onClick={() => void session.mode('write')}>Write</button>
          <button type="button" aria-pressed={!revising && drafts.mode === 'instruct'} onClick={() => void session.mode('instruct')}>Instruction</button>
          <button type="button" aria-pressed={revising} disabled={!latestTurn} onClick={() => void session.mode('revise')}>Revise</button>
        </div>
        {revising ? <output className="revision-pov truncate" aria-label={`Original viewpoint: ${latestTurn?.pov || 'Narrator / No POV'}`}
          title={latestTurn?.pov || 'Narrator / No POV'}>{latestTurn?.pov ? `As ${latestTurn.pov}` : 'Narrator / No POV'}</output>
          : <PovMenu session={session} source={source} more={() => open({ kind: 'viewpoints' })} />}
      </div>
      <textarea key={revising ? 'revision' : 'forward'} name={revising ? 'revision-draft' : 'story-draft'} className={inputClass}
        aria-label={revising ? 'Revision instructions' : 'Story draft'} readOnly={session.readOnly} maxLength={32_000}
        value={revising ? drafts.revision?.text ?? '' : drafts.story} onChange={event => {
          if (revising) session.draftRevision(event.target.value);
          else session.draft('story', event.target.value);
        }} onKeyDown={shortcuts}
        placeholder={revising ? 'Tell Coauthor how to rewrite the last reply...' : drafts.mode === 'instruct' ? 'Tell Coauthor what happens next…' : 'Write your next line…'} />
      {revising && latestTurn ? <RevisionActions busy={busy} disabled={locked} canGenerate={!!generated} removeDisabled={session.readOnly}
        description={generated ? undefined : 'Edit and Retry require a reply generated by Coauthor.'}
        directEdit={() => open({ kind: 'edit', turn: latestTurn })} remove={() => {
          const preview = session.removalPreview();
          if (preview) open({ kind: 'remove-turn', preview });
        }} retry={() => revise('retry')} cancel={() => session.cancel()} /> : <div className="composer-actions">
        <span className="keyboard-hint">Ctrl / ⌘ + Enter to submit</span>
        <div className="aux">
          {busy ? <button type="button" onClick={() => session.cancel()}>Cancel</button>
            : drafts.retry && <button type="button" onClick={() => void session.sendNarrative(true)}>Retry</button>}
        </div>
        <button className="primary submit" disabled={locked}>{label}</button>
      </div>}
    </form>
  </section>;
}

const labelIdea = (state: Idea['state']) => state[0].toUpperCase() + state.slice(1);

export function ProposalCard({ proposal, source, session, open, old, message, discuss, revised = false }: {
  proposal: Proposal; source: Source; session: Session; open: PaneProps['open']; old: boolean; message?: Message; discuss?: () => void; revised?: boolean;
}) {
  const reference = source.kind === 'project' && message &&
    ((proposal.kind === 'foundation' && (proposal.whole || actionFor(source, source.brainstorm.find(row => row.id === message.replyTo))?.kind === 'setup')) ||
    proposal.kind === 'opening') ? proposalReference(message, proposal) : undefined;
  const startDiscussion = () => { if (reference && session.discussProposal(reference)) discuss?.(); };
  const material = proposal.kind === 'background-brief' || proposal.kind === 'background-replace' || proposal.kind === 'background-supplement' ? proposal : undefined;
  const receipt = source.receipts.find(item => item.id === proposal.id);
  const idea = source.ideas.find(value => value.id === receipt?.object);
  const reviewed = message?.planning?.kind === 'setup' && Boolean(message.planning.reviewAuthority);
  revised ||= reviewed;
  const field = proposal.kind === 'foundation' || proposal.kind === 'opening' ? proposal.kind : undefined;
  const savedFact = proposal.kind === 'fact' && receipt?.object ? source.facts.find(fact => fact.id === receipt.object) : undefined;
  if (receipt?.selection === 'rejected') return <div className="compact-card">Proposal dismissed</div>;
  if (receipt && idea?.state === 'later' && idea.timing) {
    const timing = idea.timing;
    const condition = timing.kind === 'upcoming' && !timing.planId ? timing.description : undefined;
    const label = timing.kind === 'next-scene' ? timing.automatic ? 'Scheduled for the next change' : 'Ask me when the situation changes' : timing.kind === 'this-scene' ? 'Saved for this situation' :
      timing.kind === 'maybe' ? 'Saved for someday' : timing.kind === 'later-story' ? 'Saved for later' : condition ? 'Saved for when this happens' :
        `${timing.automatic ? 'Scheduled in' : 'Saved for'} ${source.plannedScenes?.find(plan => plan.id === timing.planId)?.title ?? 'an upcoming situation'}`;
    return <article className="compact-card scheduled-receipt">
      <strong>{label} · {ideaDurations[idea.duration ?? 'permanent']}</strong>
      {condition && <p><small>{condition}</small></p>}<p>{idea.text}</p>
      <div className="actions"><button type="button" onClick={() => open({ kind: 'idea', idea })}>Edit</button>
        <button type="button" disabled={session.readOnly} onClick={() => void session.undo(receipt)}>Undo</button></div>
    </article>;
  }
  if (receipt) {
    const current = field ? source[field] : proposal.kind === 'fact' ? savedFact && savedFact.text : receipt.text;
    return <details className="compact-card"><summary>{idea ? `${labelIdea(idea.state)} · ${idea.text}` : proposal.kind === 'next' ? 'Next reply' : proposal.kind === 'idea' ? 'Saved idea removed' : material ? 'Background change accepted' : revised && field ? `${field === 'opening' ? 'Opening' : 'Foundation'} saved` : 'Memory change accepted'}</summary>
      {!idea && current && proposal.kind !== 'fact' && <p>{current}</p>}
      {proposal.kind === 'fact' && receipt.object && <SavedFact session={session} scope={source.id} fact={savedFact || undefined} factId={receipt.object} removed />}
      {idea && <button className="outline" type="button" onClick={() => open({ kind: 'idea', idea })}>Edit</button>}
      <button type="button" disabled={session.readOnly || Boolean(field && source[field] !== receipt.document?.after) || proposal.kind === 'fact' && savedFact?.text !== receipt.text} onClick={() => void session.undo(receipt)}>{revised && field ? 'Undo' : 'Undo acceptance'}</button>
    </details>;
  }
  if (old) return null;
  const document = proposal.kind === 'foundation' || proposal.kind === 'opening' ? source[proposal.kind] : undefined;
  const before = proposal.kind === 'foundation' || proposal.kind === 'opening' ? proposal.before : '';
  const ideaTarget = proposal.kind === 'idea' && proposal.target ? source.ideas.find(item => item.id === proposal.target) : undefined;
  const dirty = Boolean(field && session.materialDraft(field));
  const staleReview = reviewed && message && !session.revisedProposalCurrent(source, message);
  const stale = staleReview || (material !== undefined && !backgroundProposalCurrent(source, material)) ||
    (document !== undefined && (proposal.kind === 'foundation' || proposal.kind === 'opening') && replaceDocument(document, proposal) === undefined) ||
    (proposal.kind === 'idea' && !!proposal.target && (!ideaTarget || ideaTarget.text !== proposal.before || ideaTarget.state !== proposal.beforeState));
  const markDone = proposal.kind === 'idea' && proposal.state === 'done';
  const presentation = proposal.kind === 'idea' && !markDone ? proposalPresentation(proposal, source, session.snapshot.derived) : undefined;
  const shortcut = presentation?.command;
  return <article className="card proposal">
    <span className="eyebrow accent">{proposal.kind === 'idea' ? (proposal.role ? 'Director instruction' : markDone ? 'Idea completed?' : 'Idea proposal') : proposal.kind === 'next' ? 'Next reply' : proposal.kind === 'foundation' ? 'Foundation change' : proposal.kind === 'opening' ? 'Opening proposal' :
      proposal.kind === 'background-brief' ? 'Proposed brief change' : proposal.kind === 'background-supplement' ? 'Proposed author supplement' :
      proposal.kind === 'background-replace' ? 'Proposed source correction' : 'Fact proposal'}</span>
    {document !== undefined && <div className="before"><small>Current wording</small><p>{(stale ? document : before) || 'Empty document'}</p></div>}
    {material && 'before' in material && <div className="before"><small>Current wording</small><p>{material.before}</p></div>}
    {presentation && <small>{[presentation.timingLabel,
      presentation.duration === 'few-turns' ? `Active for ${presentation.durationLabel}` : presentation.durationLabel].filter(Boolean).join(' · ')}</small>}
    {reference && source.brainstorm.some(row => row.planning?.kind === 'setup' && row.planning.origin?.proposal === proposal.id)
      ? <details><summary>Earlier version</summary><p>{proposal.text}</p></details> : <p>{proposal.text}</p>}
    {material?.kind === 'background-brief' && material.references.map(ref => {
      const passage = resolveBackgroundReference(source, ref);
      return passage && <button key={`${ref.id}/${ref.passage}`} className="outline" type="button"
        onClick={() => open({ kind: 'background', panel: { view: 'passage', reference: ref } })}>{passage.part.path ?? passage.part.title} · ¶{ref.passage}</button>;
    })}
    {presentation?.explanation && <small>{presentation.explanation}</small>}
    {dirty && revised && <p className="warning">Save or discard manual edits before applying proposed wording.</p>}
    {stale && !presentation && <p className="warning">The original wording changed. Review the comparison before applying.</p>}
    <div className="actions">
      {markDone ? <button type="button" className="primary" disabled={session.readOnly || stale}
        onClick={() => void session.decide(proposal, 'accepted')}>Mark done</button> : presentation ? <>
        <button type="button" className="primary" disabled={session.readOnly} onClick={() => shortcut?.action === 'save'
          ? void session.decide(proposal, 'accepted', undefined, undefined, undefined, undefined, undefined, shortcut)
          : open({ kind: 'proposal', proposal })}>{presentation.label}</button>
        {shortcut?.action === 'save' && shortcut.state === 'now' &&
          <button type="button" className="outline" disabled={session.readOnly} onClick={() => void session.decide(proposal, 'accepted',
            undefined, undefined, undefined, undefined, undefined, { action: 'save', state: 'later', timing: null })}>Save for later</button>}
      </> : <button type="button" className="primary" disabled={session.readOnly || stale || revised && dirty} onClick={() => void session.decide(proposal, 'accepted')}>{revised && field ? `Accept revised ${field === 'opening' ? 'opening' : 'Foundation'}` : proposal.kind === 'next' ? 'Use next reply' : proposal.kind === 'opening' ? 'Use as project opening' : material ? 'Accept' : 'Accept memory change'}</button>}
      {!markDone && !(proposal.kind === 'idea' && proposal.role) && <button type="button" disabled={session.readOnly || (material !== undefined && stale)} onClick={() => open({ kind: 'proposal', proposal })}>{revised && field ? 'Edit & accept' : 'Edit'}</button>}
      {reference && <button type="button" aria-label={`Discuss ${proposal.kind} proposal`} disabled={session.readOnly || session.busy('brainstorm')}
        onClick={startDiscussion}>Discuss</button>}
      {reference && !revised && <button type="button" disabled={session.readOnly || session.busy('brainstorm')}
        onClick={() => open({ kind: 'rewrite-directions', origin: reference })}>Write directions</button>}
      {revised && message && field && <button type="button" disabled={!!session.retryReplyProblem(source.id, 'brainstorm', message)}
        onClick={() => void session.retryReply(source.id, 'brainstorm', message)}>Try again</button>}
      <button type="button" disabled={session.readOnly} onClick={() => void session.decide(proposal, 'rejected')}>{material || revised ? 'Reject' : 'Dismiss'}</button>
    </div>
  </article>;
}

export const markForScene = (source: Source, scene: SceneRange): SceneMark =>
  source.sceneMarks?.find(mark => mark.id === scene.id) ?? {
    id: scene.id, position: scene.position, title: scene.baseTitle, revision: '',
  };

type OpportunityStatus = ReturnType<typeof ideaTimingStatus>;
type OpportunityAction = Parameters<Session['decideOpportunity']>[2];

function OpportunityControls({ source, idea, timing, session, open, jump, ready, notice, feed }: {
  source: Source; idea: Idea; timing: OpportunityStatus; session: Session; open: PaneProps['open'];
  jump?: (position: ScenePosition, trigger: HTMLElement) => void; ready?: boolean; notice: (text: string) => void; feed?: boolean;
}) {
  const match = 'match' in timing ? timing.match : undefined;
  const dismissed = session.dismissedOpportunity?.id === idea.id;
  const included = session.includedOpportunity(idea);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const disabled = session.readOnly || pending || included;
  const act = async (action: OpportunityAction, trigger: HTMLButtonElement) => {
    if (disabled) return;
    const reading = trigger.closest<HTMLElement>('.reading');
    const row = trigger.closest<HTMLElement>('article, aside');
    setPending(true);
    setError('');
    const problem = await session.decideOpportunity(source.id, idea, action, match);
    setPending(false);
    if (problem) { setError(problem); return; }
    notice({ use: 'Idea is active.', defer: 'Waiting for another opportunity.', dismiss: 'Moved to Someday / Maybe.',
      rearm: 'Idea returned to the waiting list.', undo: 'Idea restored with Ask me first.' }[action]);
    requestAnimationFrame(() => {
      if ((!trigger.isConnected || trigger.disabled) && document.activeElement === document.body) {
        (row?.isConnected ? row.querySelector<HTMLElement>('button:not(:disabled)') : reading)?.focus({ preventScroll: true });
      }
    });
  };
  const evidence = match && source.turns.find(turn => turn.version === match.basis.versions[0]);
  const assessed = match && source.turns.findIndex(turn => turn.version === match.basis.versions.at(-1));
  const activate = (event: React.MouseEvent<HTMLButtonElement>) => idea.role
    ? open({ kind: 'idea', idea, reactivate: true, opportunity: match }) : void act('use', event.currentTarget);
  if (dismissed && !match) return <><div className="actions opportunity-actions">
    <button type="button" disabled={disabled} onClick={event => void act('undo', event.currentTarget)}>Undo dismissal</button>
  </div>{error && <small role="alert">{error}</small>}</>;
  if (timing.state === 'deferred') return <><div className="actions opportunity-actions">
    <button type="button" disabled={disabled} onClick={event => void act('rearm', event.currentTarget)}>Ask again</button>
  </div>{error && <small role="alert">{error}</small>}</>;
  if (!match) return null;
  const autoGranted = idea.conditionDecision?.mode === 'auto' && idea.conditionDecision.revision === idea.revision;
  return <>
    {assessed !== undefined && assessed < source.turns.length - 1 && <small>Last seen on turn {assessed + 1}</small>}
    {included ? <small>Included in the reply being written</small> : ready ? !feed && <small>Starts with the next reply</small> :
      autoGranted && <small>{match.reviewOnly ? 'Partial evidence · review before use' : assessed !== undefined && assessed < source.turns.length - 1
        ? 'Automatic start needs a fresh check' : !session.canAutoUseOpportunity ? 'Automatic start is unavailable while saved story data needs review' :
          timing.state === 'eligible' ? 'Outside the next request · review to use now' : 'Review timing or replacement before automatic use'}</small>}
    <div className="actions opportunity-actions">
      {!included && (ready ? feed && <button type="button" className="primary" onClick={() => open({ kind: 'idea', idea })}>Edit</button> :
        <button type="button" className="primary" disabled={disabled} onClick={activate}>{idea.role ? 'Review Director instructions' : 'Use now'}</button>)}
      {evidence && jump && <button type="button" data-scene-jump={`idea-${idea.id}`}
        onClick={event => jump({ turnId: evidence.id, version: evidence.version, field: match.field, at: 0 }, event.currentTarget)}>View in story</button>}
      {!included && <>
        <button type="button" disabled={disabled} onClick={event => void act('defer', event.currentTarget)}>Keep waiting</button>
        <button type="button" disabled={disabled} onClick={event => void act('dismiss', event.currentTarget)}>Dismiss</button>
      </>}
    </div>
    {!included && <small>Keep waiting skips this opening. Dismiss moves the idea to Someday / Maybe.</small>}
    {error && <small role="alert">{error}</small>}
  </>;
}

function ReplyActions({ session, source, workspace, reply, open }: Pick<PaneProps, 'session' | 'source' | 'open'> & {
  workspace: Workspace; reply: Message;
}) {
  const popoverId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const retryProblem = menuOpen ? session.retryReplyProblem(source.id, workspace, reply) : undefined;
  const rollback = menuOpen ? session.discussionRollback(source.id, workspace, reply) : undefined;
  const hasDiagnostics = menuOpen && reply.operation && session.diagnostics.list().some(trace => trace.chain === reply.operation);
  function activate(action: () => void) {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
    action();
  }
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      const menu = panel.current;
      if (menu?.matches(':popover-open') && !(event.target instanceof Node && menu.contains(event.target))) menu.hidePopover();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menuOpen]);
  return <>
    <button ref={trigger} type="button" className="message-trace reply-actions-trigger" aria-label="Reply actions" popoverTarget={popoverId}
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const menu = panel.current!;
        const opensAbove = window.innerHeight - rect.bottom < 220 && rect.top > window.innerHeight - rect.bottom;
        menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
        menu.style.top = opensAbove ? 'auto' : `${rect.bottom}px`;
        menu.style.bottom = opensAbove ? `${window.innerHeight - rect.top}px` : 'auto';
        menu.style.maxHeight = `${Math.max(44, (opensAbove ? rect.top : window.innerHeight - rect.bottom) - 8)}px`;
      }}>···</button>
    <div ref={panel} id={popoverId} popover="auto" role="group" aria-label="Reply actions" className="reply-actions"
      onToggle={event => setMenuOpen(event.currentTarget.matches(':popover-open'))}>
      <button type="button" disabled={!!retryProblem} aria-describedby={retryProblem ? popoverId + '-retry' : undefined}
        onClick={() => activate(() => void session.retryReply(source.id, workspace, reply))}>Retry</button>
      {retryProblem && <small id={popoverId + '-retry'}>{retryProblem}</small>}
      <button type="button" disabled={!rollback}
        onClick={() => rollback && activate(() => open({ kind: 'discussion-rollback', preview: rollback }))}>Rollback to here</button>
      {hasDiagnostics && <button type="button" onClick={() => activate(() => open({ kind: 'diagnostics', chain: reply.operation }))}>Diagnostics</button>}
    </div>
  </>;
}

export function ConversationPane({ session, source, active, open, workspace, jump, discuss, navigation, closeDocument, sceneJump, reviewTiming }: PaneProps & {
  workspace: Workspace; jump: (version: string) => void; discuss?: () => void; navigation?: DocumentNavigation; closeDocument?: () => void; sceneJump?: (position: ScenePosition, trigger: HTMLElement) => void;
  reviewTiming?: (idea: string) => void;
}) {
  const { drafts, derived } = session.snapshot;
  const messages = source[workspace];
  const brainstorm = workspace === 'brainstorm';
  const earlier = brainstorm ? [] : session.earlierWritingReactions(source);
  const historicalReactions = [...earlier].sort((a, b) => a.at - b.at);
  const displayMessages = messages.flatMap(message => {
    const at = historicalReactions.findIndex(row => row.at > message.at);
    return [...historicalReactions.splice(0, at < 0 ? historicalReactions.length : at), message];
  }).concat(historicalReactions);
  const sceneView = resolveScenes(source, derived);
  const late = brainstorm ? '' : sceneView.ranges.filter(scene => scene.automatic && scene.late).map(scene => scene.id).join(' ');
  const groups = brainstorm ? [] : pendingSceneGroups(source, derived);
  const opportunities = brainstorm ? [] : source.ideas.flatMap(idea => {
    if (!describedCondition(idea)) return [];
    const timing = ideaTimingStatus(idea, source, derived, sceneView);
    return 'match' in timing && timing.match ? [{ idea, timing, match: timing.match }] : [];
  });
  const selectedOpportunities = opportunities.some(({ timing }) => timing.state === 'eligible')
    ? projectActivations(source, derived, session.canAutoUseOpportunity).selected : [];
  const offerKeys = opportunities.map(({ idea }) => `${idea.id}/${idea.revision}`).join(' ');
  const discovery = session.latestLateSceneDiscovery;
  const lastAnnouncement = useRef(discovery);
  const [announcement, announce] = useState('');
  const [decisionNotice, setDecisionNotice] = useState('');
  const lastOffers = useRef(offerKeys);
  useEffect(() => {
    const previous = lastOffers.current;
    lastOffers.current = offerKeys;
    if (offerKeys.split(' ').some(key => key && !previous.split(' ').includes(key))) setDecisionNotice('A saved idea has an opportunity.');
  }, [offerKeys]);
  useEffect(() => {
    if (brainstorm || !discovery || discovery === lastAnnouncement.current) return;
    lastAnnouncement.current = discovery;
    announce(discovery.count === 1 ? 'Earlier situation change detected.' : 'Earlier situation changes available.');
    const clear = setTimeout(() => announce(''), 2200);
    return () => { clearTimeout(clear); announce(''); };
  }, [brainstorm, discovery]);
  const generator = brainstorm && source.kind === 'project';
  const documentView = useStoryDocument({ source, session, navigation: generator ? navigation : undefined, close: closeDocument ?? (() => {}), open });
  const suggestion = generator ? messages.findLast(message => message.kind === 'author' && actionFor(source, message)?.kind === 'setup') : undefined;
  const readingMessage = messages.findLast(message => message.kind !== 'epoch' && message.kind !== 'summary' &&
    (message.text.trim() || (suggestion && message.replyTo === suggestion.id && message.proposals?.length)) &&
    (!message.post || source.turns.some(turn => turn.version === message.post)));
  const summary = brainstorm && derived.summary && !messages.some(message => message.id === derived.summary?.id) ? derived.summary : undefined;
  const summaryCurrent = summary?.revision === currentSummaryRevision(source, derived, summary?.id);
  const summaryRecommended = brainstorm && !summaryCurrent &&
    messages.slice(messages.findLastIndex(message => message.kind === 'summary') + 1).some(message => message.kind === 'partner');
  const task = brainstorm ? 'brainstorm' : 'discuss';
  const attached = generator ? session.proposalDiscussion : undefined;
  const attachedCard = attached && resolveProposal(source, attached.ref);
  const attachedVersion = attachedCard && source.brainstorm.slice(0, source.brainstorm.indexOf(attachedCard.message) + 1)
    .filter(row => row.proposals?.some(proposal => proposal.kind === attachedCard.proposal.kind)).length;
  const input = attached?.input ?? drafts[workspace];
  const starter = brainstorm ? session.planningStarter : undefined;
  const canSummarize = brainstorm && !generator && !input.trim();
  const busySummary = brainstorm && session.busy('summary');
  const showGeneratorWelcome = generator && !documentView && !attached && !summary && !busySummary && !session.busy(task) &&
    !session.draftSaveFailed && !session.editSaveFailed && !messages.some(message => message.kind !== 'epoch' &&
      (message.kind === 'author' || message.kind === 'summary' || message.text.trim() || message.proposals?.length));

  const reactions = new Map<string, ReactNode[]>();
  let currentFailure: string | undefined;
  if (!brainstorm) {
    const posts = session.diagnostics.list().filter(trace => trace.task === 'post');
    source.turns.forEach((turn, index) => {
      const chain = turn.operation ?? turn.version;
      const attempts = posts.filter(trace => trace.chain === chain);
      const last = attempts[0];
      if (!last || !['transport failure', 'reply rejected', 'local save failed'].includes(last.outcome) || source.discussionRetirements?.posts.includes(turn.version) ||
          messages.some(item => item.post === turn.version)) return;
      const anchor = attempts.at(-1)?.writingAnchor;
      const position = messages.findIndex(message => message.id === anchor);
      const history = index < source.turns.length - 1 ||
        messages.slice(position + 1).some(message => message.kind === 'partner' || message.kind === 'summary');
      const note = `Coauthor’s reaction to Turn ${index + 1} failed. The passage is saved.`;
      const marker = history
        ? <p key={chain} className="reaction-note">{note}</p>
        : <article key={chain} className="card" data-reading-error><p>{note}</p><div className="actions">
          <button type="button" className="outline" disabled={session.readOnly || session.busy('post')} onClick={() => session.retryPost(turn)}>Retry Coauthor reaction</button>
          <button type="button" onClick={() => open({ kind: 'diagnostics', chain })}>Reaction diagnostics</button>
        </div></article>;
      const key = history ? messages[position]?.id ?? '' : 'current';
      if (!history) currentFailure = chain;
      reactions.set(key, [...(reactions.get(key) ?? []), marker]);
    });
  }
  if (!brainstorm) {
    const turnOrder = new Map(source.turns.map((turn, index) => [turn.version, index]));
    for (const { idea, timing, match } of opportunities) {
      const index = turnOrder.get(match.discovered) ?? turnOrder.get(match.basis.versions.at(-1)!) ?? 0;
      const anchor = messages.findLast(message => message.post === match.discovered) ??
        messages.findLast(message => message.id === source.turns[index]?.discussion ||
          (turnOrder.get(message.post ?? message.anchor?.version ?? '') ?? -1) <= index);
      const key = anchor?.id ?? '';
      const ready = selectedOpportunities.some(({ waiting }) => waiting === idea);
      reactions.set(key, [...reactions.get(key) ?? [], <aside key={idea.id} className="card idea-opportunity" aria-label="Idea opportunity">
        <strong>{ready && !session.includedOpportunity(idea) ? 'Starts with the next reply' : idea.role ? 'A good time for these Director instructions?' : 'A good time for this idea?'}</strong>
        <p>{idea.text}</p><small>{describedCondition(idea)} · {ideaDurations[idea.duration ?? 'permanent']}</small><p>{match.reason}</p>
        <OpportunityControls source={source} idea={idea} session={session} timing={timing} open={open} jump={sceneJump} ready={ready} notice={setDecisionNotice} feed />
      </aside>]);
    }
    for (const group of derived.sceneObservations ?? []) {
      if (group.assessment !== 'pending' || !group.proposals?.length || !retainedSceneObservation(source, group) || !sceneJump) continue;
      const turn = source.turns.find(item => item.version === group.version)!;
      const late = group.proposals[0].late;
      const place = messages.find(message => message.id === (late?.message ?? turn.discussion)) ??
        messages.findLast(message => (turnOrder.get(message.post ?? message.anchor?.version ?? '') ?? -1) <
          (turnOrder.get(late?.version ?? group.version) ?? turnOrder.get(group.version)!));
      const key = place?.id ?? '';
      reactions.set(key, [...reactions.get(key) ?? [], <SituationReview key={group.id} group={group}
        source={source} session={session} pending={groups.includes(group)} jump={sceneJump} />]);
    }
    for (const [index, scene] of sceneView.ranges.entries()) {
      if (!scene.automatic || index === 0) continue;
      const turn = source.turns.find(turn => turn.version === scene.position.version);
      if (!turn) continue;
      const previous = sceneView.ranges[index - 1];
      const anchor = messages.findLast(message => message.post === turn.version) ??
        messages.findLast(message => message.id === turn.discussion ||
          (turnOrder.get(message.post ?? message.anchor?.version ?? '') ?? -1) < turnOrder.get(turn.version)!);
      const discovery = scene.late;
      const foundAt = discovery && (turnOrder.get(discovery.version) ??
        source.turns.findIndex(item => item.id === discovery.turnId));
      const place = discovery ? messages.find(message => message.id === discovery.message) ??
        messages.findLast(message => (turnOrder.get(message.post ?? message.anchor?.version ?? '') ?? -1) <=
          (foundAt !== undefined && foundAt >= 0 ? foundAt : turnOrder.get(turn.version)!)) : anchor;
      const key = place?.id ?? '';
      const mark = markForScene(source, scene);
      const timingReview = discovery && source.ideas.find(idea => {
        if (ideaTimingStatus(idea, source, derived, sceneView).state !== 'review') return false;
        const origin = resolveSceneLink(sceneView, idea.timing?.origin);
        return origin && sceneView.ranges[sceneView.ranges.indexOf(origin) + 1]?.id === scene.id;
      });
      reactions.set(key, [...(reactions.get(key) ?? []), <aside className="card scene-change-card" key={scene.id} aria-label={discovery ? 'Earlier situation change detected' : 'Situation changed'}>
        <strong>{discovery ? 'Earlier situation change detected' : 'Situation changed'}</strong>
        <p>{discovery && `Turn ${turnOrder.get(turn.version)! + 1} · `}{scene.title}
          {scene.previousTitle && <><br />Previous · {previous.title}</>}</p>
        {scene.suggestedPlan && <p>Possible match · {scene.suggestedPlan.title}</p>}
        <div className="actions">
          <button className="outline" type="button" data-scene-jump={scene.id} onClick={event => sceneJump?.(scene.position, event.currentTarget)}>View in story</button>
          <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark })}>Adjust</button>
          <button type="button" disabled={session.readOnly} onClick={() => void session.saveScene(undefined, '', mark)}>Undo</button>
          {timingReview && <button type="button" onClick={() => reviewTiming?.(timingReview.id)}>Review timing</button>}
          <details className="turn-menu"><summary aria-label={`Actions for situation ${scene.title}`}>···</summary>
            <div className="turn-actions">
              <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark: markForScene(source, previous), rename: true })}>Rename previous situation</button>
              {(scene.plan || sceneView.plans.length > 0) && <button type="button" disabled={session.readOnly}
                onClick={() => open({ kind: 'scene-link', reference: scene })}>{scene.plan ? 'Unlink planned situation…' : 'Link to planned situation…'}</button>}
              <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark, remove: true })}>Remove change</button>
            </div>
          </details>
        </div>
      </aside>]);
    }
  }
  const memoryByVersion = useMemo(() => {
    const result = new Map<string, ReturnType<typeof automaticNotes>>();
    if (brainstorm) return result;
    const versions = new Map(compatibleBatches(source, derived).flatMap(batch =>
      batch.sources.length === 1 ? [[memoryEvent(batch), batch.sources[0]] as const] : []));
    for (const note of automaticNotes(source, derived)) {
      const version = versions.get(note.event);
      if (version) {
        const notes = result.get(version);
        if (notes) notes.push(note);
        else result.set(version, [note]);
      }
    }
    return result;
  }, [brainstorm, source, derived]);
  function render(message: Message) {
    if (message.kind === 'epoch' && message.anchor) {
      const anchor = message.anchor;
      const live = anchor.version && source.turns.some(turn => turn.version === anchor.version);
      return live ? <button key={message.id} type="button" className="epoch" onClick={() => jump(anchor.version!)}>{anchorText(anchor, source)} ↗</button>
        : <p key={message.id} className="epoch">{anchorText(anchor, source)}</p>;
    }
    if (message.kind === 'summary') return <details key={message.id} className="card"><summary>Accepted Brainstorm summary</summary>
      {message.anchor && <small>{anchorText(message.anchor, source)}</small>}<p>{message.text}</p>
      <small>{coverageLabel(message.coverage)}</small>
      {brainstorm && message.detailReview && <RememberedDetails session={session} source={source} owner={message.id} review={message.detailReview} />}
    </details>;
    const old = Boolean(message.post && !source.turns.some(turn => turn.version === message.post));
    const historical = !brainstorm && !!message.anchor?.version && !source.turns.some(turn => turn.version === message.anchor?.version);
    const visibleProposals = message.proposals?.filter(proposal => !old || source.receipts.some(receipt => receipt.id === proposal.id));
    const approvedFacts = !brainstorm && !old && !historical ? visibleProposals?.filter(proposal => proposal.kind === 'fact' &&
      source.receipts.some(row => row.id === proposal.id && row.selection === 'accepted' &&
        source.facts.some(fact => fact.id === row.object && fact.text && !fact.legacy))) ?? [] : [];
    const proposals = visibleProposals?.filter(proposal => !approvedFacts.includes(proposal));
    const projectDocuments = generator ? proposals?.filter(proposal => proposal.kind === 'opening' || proposal.kind === 'foundation' && proposal.whole) ?? [] : [];
    const inlineProposals = proposals?.filter(proposal => !projectDocuments.includes(proposal));
    const notes = !old && !historical && message.post ? memoryByVersion.get(message.post) ?? [] : [];
    const memoryChanges = approvedFacts.length + notes.length > 0 && <details className="compact-card">
      <summary>Memory changes</summary>
      {approvedFacts.length > 0 && <small>Approved with Coauthor</small>}
      {approvedFacts.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} source={source} session={session}
        open={open} old={false} message={message} />)}
      {notes.map(note => <p key={note.id}><small>From the story</small>{' '}{note.text}</p>)}
    </details>;
    if (message.kind === 'partner' && !message.text.trim()) return proposals?.length || memoryChanges
      ? <div key={message.id} className="message" data-reading-text={message === readingMessage ? '' : undefined}>
        <div className="proposal-reply-actions"><ReplyActions session={session} source={source} workspace={workspace} reply={message} open={open} /></div>
        {memoryChanges}
        {inlineProposals?.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} source={source} session={session} open={open} old={old} message={message} discuss={discuss} />)}
      </div> : null;
    const direct = source.directions.find(direction => direction.id === message.id);
    const answered = messages.some(item => item.replyTo === message.id || (item.post && item.operation && item.operation === message.operation)) ||
      source.turns.some(turn => turn.discussion === message.id);
    return <article key={message.id} id={`discussion-${message.id}`} className={`message ${message.kind === 'author' ? 'yours' : ''}`}>
      <div className="message-heading"><span className="eyebrow">{message.kind === 'author' ? 'You' : message.kind === 'imported' ? 'Imported conversation' : message.post ? 'Coauthor · after the reply' : 'Coauthor'}</span>
        {message.kind === 'partner' ? <ReplyActions session={session} source={source} workspace={workspace} reply={message} open={open} />
          : message.operation && <button type="button" className="message-trace" aria-label="Discussion diagnostics" onClick={() => open({ kind: 'diagnostics', chain: message.operation })}>···</button>}
      </div>
      {(old || historical) && <small>Based on an earlier version</small>}
      {old ? <details><summary>Earlier reaction</summary><p>{message.text}</p></details> : message.text.trim()
        ? <p data-reading-text={message === readingMessage ? '' : undefined}>{message.text}</p> : null}
      {direct && <small className="accent">Next reply{direct.consumed ? ' · used' : ''}</small>}
      {message.idea && <small>Linked idea</small>}
      {generator && message.planning?.kind === 'proposal-discussion' && (() => {
        const selected = resolveDocument(source, message.planning);
        if (!selected) return <small>Earlier document version unavailable</small>;
        return message.kind === 'author' ? <details><summary>Discussing {documentLabel(selected.field)}</summary><blockquote>{selected.text}</blockquote></details>
          : message.rewriteDirections && <button type="button" onClick={() => open({ kind: 'story-document', navigation: {
            field: selected.field, origin: message.planning?.kind === 'proposal-discussion' ? message.planning.origin : undefined,
            savedOnly: !!(message.planning?.kind === 'proposal-discussion' && message.planning.saved), directions: message.rewriteDirections, feedback: true,
          } })}>Use feedback in Revise</button>;
      })()}
      {generator && (message.topicsDiscussed?.length || message.detailReview?.rows.length) && <button type="button" className="preparation-link"
        onClick={() => open({ kind: 'organize-notes', owner: message.id })}>
        {[
          message.topicsDiscussed?.length ? `${readTopics(message.topicsDiscussed).length} topics discussed` : '',
          message.detailReview?.rows.length ? `${message.detailReview.rows.filter(row => !source.receipts.some(receipt => receipt.id === row.id)).length} details to review` : '',
        ].filter(Boolean).join(' · ')}
      </button>}
      {memoryChanges}
      {brainstorm && message.detailReview && <RememberedDetails session={session} source={source} owner={message.id} review={message.detailReview}
        organize={generator ? () => open({ kind: 'organize-notes' }) : undefined} />}
      {generator && !historical && message.kind === 'partner' && message.text && (!message.planning || message.planning.kind === 'ordinary') &&
        !messages.find(row => row.id === message.replyTo)?.discussionSource && <div className="actions">
          <button type="button" className="preparation-link" disabled={session.readOnly} onClick={() => {
            const selection = window.getSelection();
            const article = document.getElementById(`discussion-${message.id}`);
            const seed = selection?.anchorNode && selection.focusNode && article?.contains(selection.anchorNode) &&
              article.contains(selection.focusNode) && message.text.includes(selection.toString()) ? selection.toString() : undefined;
            open({ kind: 'save-sketch', message, seed });
          }}>Save to Background</button>
          {source.receipts.filter(receipt => receipt.source === message.id && receipt.proposal.kind === 'background-supplement' && receipt.selection === 'accepted')
            .map(receipt => <button key={receipt.id} type="button" disabled={session.readOnly} onClick={() => void session.undo(receipt)}>Undo Background save</button>)}
        </div>}
      {brainstorm && message.planning?.kind === 'setup' && message.planning.origin && <button type="button" className="preparation-link"
        onClick={() => document.getElementById(`discussion-${message.planning?.kind === 'setup' && message.planning.origin?.message}`)?.scrollIntoView({ block: 'nearest' })}>Compare earlier version</button>}
      {inlineProposals?.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} source={source} session={session} open={open} old={old} message={message} discuss={discuss} />)}
      {projectDocuments.map(proposal => {
        if (proposal.kind !== 'foundation' && proposal.kind !== 'opening') return null;
        const field = proposal.kind;
        return <button className="outline" type="button" key={proposal.id} onClick={() =>
          open({ kind: 'story-document', navigation: { field, origin: proposalReference(message, proposal) } })}>Review {documentLabel(field)}</button>;
      })}
      {generator && message === readingMessage && message.kind === 'partner' && (!message.planning || message.planning.kind === 'ordinary') &&
        !topicMarks(source).has('main_characters') && (() => {
          const names = session.characterSuggestions(source).filter(item => item.label === 'Your message');
          const subject = names.length === 1 ? names[0].name : '';
          return <button type="button" className="outline" disabled={session.planningStarterBlocked} onClick={() => {
            if (session.insertSketch(source.id, 'main_characters', subject)) discuss?.();
          }}>Sketch {subject || 'main characters'}</button>;
        })()}
      {message.kind === 'author' && !answered && !session.busy(task) && message.operation && drafts.retry?.discussion !== message.id && !source.turns.some(turn => turn.discussion === message.id) &&
        (actionFor(source, message)?.kind === 'setup' ? (['foundation', 'opening'] as const).filter(field => {
          const action = actionFor(source, message);
          return action?.kind === 'setup' && (action.scope === field || action.scope === 'both');
        }).map(field => <button key={field} type="button" className="outline" onClick={() =>
          open({ kind: 'story-document', navigation: { field, failed: message.id } })}>Review {documentLabel(field)} request</button>) :
          <button type="button" className="outline" disabled={session.readOnly} onClick={() => void session.discuss(workspace, undefined, message)}>Retry reply</button>)}
    </article>;
  }
  return <section className={`pane conversation ${active ? 'mobile-active' : ''}`} aria-label={brainstorm ? 'Brainstorm Coauthor' : 'Writing Coauthor'} data-testid="coauthor-pane">
    <header className="pane-heading"><h2>Coauthor</h2>{brainstorm
      ? <span className="eyebrow">{source.turns.length ? `Brainstorm · turn ${source.turns.length}` : 'Before opening'}</span>
      : <details className="turn-menu coauthor-menu">
        <summary aria-label="Coauthor actions">···</summary>
        <div className="turn-actions">
          <button type="button" onClick={() => open({ kind: 'personality' })}>Personality</button>
          <button type="button" disabled={session.readOnly || !source.turns.length} onClick={() => open({ kind: 'scene' })}>Mark a change here</button>
        </div>
      </details>}{generator && <button type="button" className="story-tools-trigger" onClick={() => open({ kind: 'story-tools' })}>Story tools</button>}</header>
    <Reading session={session} pane={workspace} active={active} className="chat-reading"
      transcript={{ entry: readingMessage?.id, error: currentFailure, endOnNewEntry: readingMessage?.kind === 'author', late: late + offerKeys }}>
      <span className="scene-announcement" role="status" aria-live="polite">{announcement}</span>
      <span className="opportunity-announcement" role="status" aria-live="polite">{decisionNotice}</span>
      {showGeneratorWelcome && <div className="generator-welcome">
        <span className="generator-welcome-emblem"><Icon name="pencil" /></span>
        <h2>What’s the story so far?</h2>
        <p>Start with a person, a place or a problem. A sentence is enough. You can shape the opening later.</p>
        <div className="generator-welcome-actions">
          <button type="button" className="outline" onClick={() => open({ kind: 'references' })}>
            <Icon name="book" /> <span>Import background <span className="muted">· Optional</span></span>
          </button>
          <button type="button" className="generator-welcome-sketch" disabled={session.planningStarterBlocked} onClick={() => {
            if (session.insertSketch(source.id, 'premise')) discuss?.();
          }}><Icon name="sparkles" /> Sketch a premise</button>
        </div>
      </div>}
      {!displayMessages.length && !generator && reactions.size === 0 && <div className="empty-reading"><h2>{brainstorm ? 'Develop the story' : 'Write together'}</h2><p>{brainstorm ? 'Explore possibilities with Coauthor. Ideas and Memory are alongside the conversation.' : 'Discuss a scene, explore a possibility, or leave room for the next passage.'}</p></div>}
      {reactions.get('')}
      {displayMessages.map(message => <Fragment key={message.id}>{render(message)}{reactions.get(message.id)}</Fragment>)}
      {reactions.get('current')}
      {!brainstorm && session.dismissedOpportunity && <aside className="card idea-opportunity">
        <p>Idea moved to Someday / Maybe.</p>
        <OpportunityControls source={source} idea={session.dismissedOpportunity} session={session} timing={{ state: 'wait' }} open={open} notice={setDecisionNotice} />
      </aside>}
      {documentView?.card}
      {summary && <SummaryEditor session={session} candidate={summary} current={summaryCurrent} busy={busySummary}
        reviewOmitted={() => open({ kind: 'discussion-summary' })} />}
    </Reading>
    {documentView ? documentView.composer : <form className="composer" onSubmit={event => { event.preventDefault(); void session.discuss(workspace); }}>
      <div className="composer-tools">
        {attachedCard ? <><button type="button" className="preparation-link truncate" onClick={() =>
          document.getElementById(`discussion-${attachedCard.message.id}`)?.scrollIntoView({ block: 'nearest' })}>Discussing {attachedCard.proposal.kind === 'foundation' ? 'Foundation' : 'Opening'} · version {attachedVersion}</button>
          <button type="button" className="preparation-link" aria-label="Remove proposal attachment" onClick={() => session.detachProposal()}>×</button></>
          : <strong className="accent truncate">Discuss with Coauthor</strong>}
        {generator && session.sketchSelection && <button type="button" className="preparation-link"
          onClick={() => open({ kind: 'sketch-options' })}>Sketch options</button>}
        {starter && <button type="button" className="preparation-link planning-starter" title={'Send to Coauthor — ' + starter}
          disabled={session.readOnly || session.busy(task) || busySummary}
          onClick={() => void session.askWhatStandsOut(source.id)}>What stands out?</button>}
      </div>
      <textarea name={brainstorm ? 'brainstorm-draft' : 'writing-coauthor-draft'} className={inputClass} aria-label={brainstorm ? 'Brainstorm draft' : 'Writing Coauthor draft'} readOnly={session.readOnly} value={input}
        placeholder={generator && !attached ? 'Share a premise, a character or a question…'
          : brainstorm ? 'Explore. Ordinary ideas save automatically. Accept a summary for Writing…'
          : 'Discuss the story or guide the next reply. Review ideas here…'} onChange={event => attached ? session.editProposalDiscussion(event.target.value) : session.draft(workspace, event.target.value)} onKeyDown={shortcuts} />
      <div className={generator ? 'composer-actions generator-composer-actions' : 'composer-actions'}>
        {canSummarize && summaryRecommended && !busySummary ? <span id="summary-recommendation" className="summary-hint">Summary recommended</span>
          : <span className="keyboard-hint">Ctrl / ⌘ + Enter to submit</span>}
        <div className="aux">{(session.busy(task) || busySummary || !brainstorm && session.retryingReaction) &&
          <button type="button" onClick={() => session.cancel(busySummary ? 'summary' : session.retryingReaction && !brainstorm ? 'post' : task)}>Cancel</button>}
          {generator && !session.busy(task) && !busySummary && !attached && session.canUndoChecklistInsertion &&
            <button type="button" aria-label="Undo sketch insertion" onClick={() => {
              session.undoChecklistInsertion();
              document.querySelector<HTMLTextAreaElement>('[aria-label="Brainstorm draft"]')?.focus();
            }}>Undo</button>}</div>
        {canSummarize ? <button type="button" className="primary submit" disabled={session.readOnly || session.busy(task) || busySummary}
          aria-describedby={summaryRecommended && !busySummary ? 'summary-recommendation' : undefined}
          onClick={() => void session.summarize()}>Summarize</button>
          : <button type="submit" className="primary submit" disabled={session.readOnly || session.busy(task) || !brainstorm && session.retryingReaction ||
            (generator && busySummary) || !input.trim()}>Discuss</button>}
      </div>
    </form>}
    {documentView?.dialog}
  </section>;
}

export function DevelopmentPane({ session, source, active, open, view, choose, foundationView, selectFoundation, sceneJump, openSituationReview, storyTools }: PaneProps & {
  view: 'ideas' | 'memory' | 'tools'; choose: (view: 'ideas' | 'memory' | 'tools') => void; foundationView: FoundationView;
  storyTools?: React.ComponentProps<typeof StoryTools>;
  selectFoundation: (view: FoundationView) => void;
  sceneJump: (position: ScenePosition, trigger: HTMLElement) => void;
  openSituationReview: (group: string) => void;
}) {
  const { derived, damaged } = session.snapshot;
  const [decisionNotice, setDecisionNotice] = useState('');
  const ideaScenes = resolveScenes(source, derived);
  const projection = view === 'ideas' && source.kind === 'story' ? projectActivations(source, derived, session.canAutoUseOpportunity) : undefined;
  const nextIdeas = new Set(projection?.selected.map(item => item.waiting.id));
  const add = (event: React.MouseEvent<HTMLButtonElement>, role?: 'director') => {
    const menu = event.currentTarget.closest('details');
    if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
    open({ kind: 'idea', role });
  };
  const fulfilled = new Map(view === 'ideas' ? compatibleBatches(source, derived).flatMap(batch => batch.fulfilled ?? []).map(entry => [entry.id, entry.text]) : []);
  return <section className={`pane develop ${active ? 'mobile-active' : ''}`} aria-label={view === 'ideas' ? 'Ideas' : view === 'tools' ? 'Story tools' : 'Memory'}>
    <header className="pane-heading"><div className="segmented" aria-label="Brainstorm material">
      {source.kind === 'project' && <button type="button" className="story-tools-tab" aria-pressed={view === 'tools'} onClick={() => choose('tools')}>Story tools</button>}
      <button type="button" aria-pressed={view === 'ideas'} onClick={() => choose('ideas')}>Ideas</button>
      <button type="button" aria-pressed={view === 'memory'} onClick={() => choose('memory')}>Memory</button>
    </div>{view === 'ideas' && !session.readOnly && <details className="turn-menu idea-add-menu"><summary aria-label="Add">+ Add ▾</summary>
      <div className="turn-actions"><button type="button" onClick={event => add(event)}>Add idea</button>
        <button type="button" onClick={event => add(event, 'director')}>Add director instructions</button></div></details>}
      {view === 'tools' && <button type="button" aria-label="Story settings" title="Story settings" onClick={() => open({ kind: 'story-settings' })}>Settings</button>}</header>
    <Reading session={session} pane={view === 'tools' ? 'story-tools' : view} active={active} className="material-reading">
      {view === 'tools' && storyTools && <StoryTools {...storyTools} />}
      <span className="opportunity-announcement" role="status" aria-live="polite">{decisionNotice}</span>
      {view === 'tools' ? null : view === 'ideas' ? <>
        {!source.ideas.length && <div className="empty-reading"><h2>Ideas</h2><p>Keep possibilities for later or make them active in Writing.</p></div>}
        {!!projection?.competing.length && <p className="card">More than one scheduled Director instruction is ready. Choose one to activate. The current direction stays in use until you choose.</p>}
        {source.ideas.filter(idea => idea.role && idea.state === 'now' && ideaInScope(idea, source, derived)).length > 1 &&
          <p className="card">Choose which Director instructions to use. Open one and save it with Activate set to Now.</p>}
        {(['now', 'later', 'done'] as const).map(state => {
          const ideas = source.ideas.filter(idea => idea.state === state);
          return ideas.length ? <section key={state} className="ideas-list"><h3 className="eyebrow">{labelIdea(state)}</h3>{ideas.map(idea => {
            const timing = ideaTimingStatus(idea, source, derived, ideaScenes);
            const matched = Boolean(describedCondition(idea) && 'match' in timing && timing.match);
            const early = timing.state === 'wait' && source.kind === 'story' &&
              Boolean(idea.timing && ['next-scene', 'upcoming'].includes(idea.timing.kind));
            const ready = timing.state === 'eligible' && nextIdeas.has(idea.id);
            const review = timing.state === 'review';
            return <article className="card" key={idea.id} data-idea-review={idea.id}>
              {idea.role && <small>Director</small>}
              <p>{idea.text}</p>
              {idea.state === 'later' && idea.timing && <small>{timingOptions[idea.timing.kind]}
                {idea.timing.description ? ` · ${idea.timing.description}` : idea.timing.planId ? ` · ${source.plannedScenes?.find(plan => plan.id === idea.timing?.planId)?.title ?? 'Plan unavailable'}` : ''}
                {idea.timing.kind === 'maybe' ? ' · Manual only' : (describedCondition(idea) ? idea.conditionDecision?.mode === 'auto' &&
                  idea.conditionDecision.revision === idea.revision : idea.timing.automatic) ? ' · Start automatically' : ' · Ask me first'}</small>}
              {!matched && timing.state === 'eligible' && <small>{nextIdeas.has(idea.id) ? 'Starts with the next reply' : 'Eligible · outside the next request'}</small>}
              {(timing.state === 'suggest' || matched) && <small>Timing suggestion · {timing.reason}</small>}
              {(timing.state === 'review' || timing.state === 'wait' || timing.state === 'deferred') && timing.reason && <small>{timing.reason}</small>}
              <small>{ideaDurations[idea.duration ?? 'permanent']}{state === 'now' && !ideaInScope(idea, source, derived) ? ' · Ended' : ''}</small>
              {state === 'now' && !idea.role && fulfilled.get(idea.id) === idea.text && <small>May be fulfilled in the story</small>}
              {idea.source && !source.turns.some(turn => turn.version === idea.source) && <small>Linked to an earlier version</small>}
              <div className="actions">
                <button type="button" className="outline" disabled={session.includedOpportunity(idea)} onClick={() => open({ kind: 'idea', idea })}>Edit</button>
                {!matched && !ready && !(idea.role && source.kind === 'project') && (state !== 'now' || !ideaInScope(idea, source, derived)) &&
                  <button type="button" disabled={session.readOnly} onClick={() => review ? open({ kind: 'idea', idea }) : idea.role ? open({ kind: 'idea', idea, reactivate: true }) :
                    void session.updateIdea({ ...idea, state: 'now' }, true, null)}>{state !== 'later' ? 'Reactivate' :
                      review ? 'Review timing' : early ? 'Activate early' : 'Use now'}</button>}
                {state === 'now' && <button type="button" disabled={session.readOnly} onClick={() => void session.updateIdea({ ...idea, state: 'later' })}>{idea.role ? 'Disable' : 'Move to later'}</button>}
                <button type="button" disabled={session.readOnly} onClick={() => void session.discuss('brainstorm', idea.id, undefined, `Let's discuss this idea.`)}>Discuss</button>
                {state !== 'done' && <button type="button" disabled={session.readOnly} onClick={() => void session.updateIdea({ ...idea, state: 'done' })}>Mark as done</button>}
                {idea.swap && idea.revision === idea.swap.successorRevision && <button type="button" disabled={session.readOnly}
                  onClick={() => void session.undoDirectorReplacement(idea)}>Undo replacement</button>}
              </div>
              {(matched || timing.state === 'deferred' || session.dismissedOpportunity?.id === idea.id) &&
                <OpportunityControls source={source} idea={idea} timing={timing} session={session} open={open} jump={sceneJump} ready={ready} notice={setDecisionNotice} />}
            </article>;
          })}</section> : null;
        })}
      </> : <>
        <PreparationRow icon="users" title="POV & agency" status={agreementStatus(source)}
          action={() => open({ kind: 'partnership' })} />
        <section className="memory-group">
          <h3>Story foundation</h3>
          <p className="background-intro">The premise, starting circumstances and writing preferences for this story.</p>
          <SavedMaterial session={session} source={source} field="foundation" edit={() => open(source.kind === 'project' ? { kind: 'story-document', navigation: { field: 'foundation' } } : { kind: 'foundation' })} />
          <button type="button" className="preparation-link" onClick={() => open({ kind: 'extracted-foundation' })}>Show extracted information</button>
          <button type="button" className="outline" disabled={session.readOnly} onClick={() => open({ kind: 'character-cards', from: 'foundation' })}>Import character card…</button>
        </section>
        {source.kind === 'project' && <section className="memory-group"><h3>Opening</h3><SavedMaterial session={session} source={source} field="opening" edit={() => open({ kind: 'story-document', navigation: { field: 'opening' } })} />
          <button type="button" className="preparation-link" disabled={session.readOnly} onClick={() => open({ kind: 'project-text' })}>Use existing text</button>
        </section>}
        <details className="memory-group memory-disclosure" open={foundationView !== 'foundation'} onToggle={event => {
          if (event.currentTarget.open !== (foundationView !== 'foundation')) selectFoundation(event.currentTarget.open ? 'background' : 'foundation');
        }}>
          <summary><strong>Background &amp; reference</strong><small>{backgroundStatus(source, session)}</small></summary>
          {foundationView !== 'foundation' && <BackgroundReference source={source} session={session} open={panel => open({ kind: 'background', panel })} help={() => open({ kind: 'guide', entry: 'existing-material' })} diagnostics={chain => open({ kind: 'diagnostics', chain })} />}
        </details>
        <details className="memory-group memory-disclosure" id="remembered-details">
        <summary><strong>Remembered details</strong><small>{source.facts.filter(fact => fact.text && !fact.legacy).length} saved by you</small></summary>
        <p className="background-intro">Facts and changes established in this story.</p>
        <SceneMemory source={source} session={session} open={open} jump={sceneJump} review={openSituationReview} />
        {(damaged || limitedContinuity(source, derived)) && <p>Automatic memory has incomplete coverage. Writing can use the foundation and recent passages.</p>}
        <button type="button" className="outline" disabled={session.readOnly || (session.rebuilding && !session.rebuildCanResume)}
          onClick={() => session.rebuildCanResume ? session.resumeRebuild() : open({ kind: 'rebuild-memory' })}>
          {session.rebuildCanResume ? 'Resume automatic memory rebuild' : session.rebuildPaused ? 'Automatic memory rebuild paused' :
            session.rebuilding ? 'Automatic memory rebuild in progress…' : 'Rebuild automatic memory'}
        </button>
        {source.facts.map(fact => <div className="card" key={fact.id}>
          <SavedFact session={session} scope={source.id} fact={fact} factId={fact.id} inMemory />
        </div>)}
        {session.removedFactId(source.id) && <SavedFact session={session} scope={source.id} factId={session.removedFactId(source.id)!} removed />}
        {automaticNotes(source, derived).map(({ id: noteId, text: note }) => <form className="card" key={noteId + note} onSubmit={event => {
            event.preventDefault();
            const field = new FormData(event.currentTarget).get('fact')?.toString().trim();
            if (field) void session.changeSource(value => ({ ...value, facts: [...value.facts, { id: id(), text: field, suppresses: note, suppressesId: noteId }] }), true, `Remembered detail\n${field}`);
          }}><label>From the story<textarea name="fact" readOnly={session.readOnly} defaultValue={note} /></label>
            <button type="submit" disabled={session.readOnly}>Correct</button><button type="button" disabled={session.readOnly} onClick={() => void session.changeSource(value =>
              ({ ...value, facts: [...value.facts, { id: id(), text: '', suppresses: note, suppressesId: noteId }] }))}>Forget</button></form>)}
        <form className="card" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const text = new FormData(form).get('fact')?.toString().trim();
          if (text) { void session.changeSource(value => ({ ...value, facts: [...value.facts, { id: id(), text }] }), true, `Remembered detail\n${text}`); form.reset(); }
        }}><label>Add a remembered detail<textarea name="fact" readOnly={session.readOnly} /></label><button className="outline" disabled={session.readOnly}>Add detail</button></form>
        {source.legacy?.length ? <details className="card"><summary>Imported author material</summary>{source.legacy.map((text, index) => <p key={index}>{text}</p>)}</details> : null}
        </details>
      </>}
    </Reading>
  </section>;
}
