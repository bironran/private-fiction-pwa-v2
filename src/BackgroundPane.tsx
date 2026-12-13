import { useEffect, useRef, useState } from 'react';
import {
  acceptedBriefSourceStatus, backgroundBasis, briefTokens, estimatedTokens, newBackgroundPart, resolveBackgroundReference, sourceBytes, sourceTokens,
  type BackgroundBrief, type BackgroundPart, type BackgroundReference, type BriefSection,
} from './background';
import type { BackgroundImport } from './backgroundImport';
import { id, same, type Source } from './domain';
import type { Session } from './session';
import { isDistilledBackground } from './sourceAdaptation';
import { SourceAdaptationDialog, SourcePreparationCard, sourcePreparationStatus } from './SourceAdaptationDialog';
import { Dialog } from './ui';

export type FoundationView = 'foundation' | 'background' | 'brief';
export type BackgroundPanel = (
  | { view: 'paste' | 'import' | 'analyze' | 'regenerate' | 'review' | 'edit-brief' }
  | { view: 'progress'; previousCandidate?: string }
  | { view: 'part'; part: BackgroundPart }
  | { view: 'passage'; reference: BackgroundReference }
  | { view: 'adapt-source'; seed?: BackgroundImport; label?: string }
) & { scope?: string };

const format = (value: number) => value.toLocaleString();
const partsLabel = (length: number) => `${length} ${length === 1 ? 'part' : 'parts'}`;
const titles = { background: 'Background', brief: 'Brief' };

function LargeWarning({ tokens }: { tokens: number }) {
  return tokens > 4000 && <p className="background-notice warning">Large background (~{format(tokens)} tokens). This may increase model cost and latency; some models may not fit all of it together with your story.</p>;
}

const sourceNotice = {
  current: undefined,
  added: 'New background material has not been analyzed. The existing brief is still available. Regenerate when you are ready.',
  changed: 'Some source material changed or was removed. Review the source links or regenerate the brief.',
  removed: 'All background was removed. The earlier brief remains available for review.',
};

function BriefRanges({ ranges, parts }: { ranges: BackgroundBrief['coverage']['ranges']; parts: BackgroundPart[] }) {
  return <ul>{ranges.map(range => {
    const part = parts.find(item => item.id === range.source.id && item.revision === range.source.revision);
    return <li key={`${range.source.id}/${range.source.revision}/${range.first}`}>{part?.path ?? part?.title ?? 'Earlier source'} · ¶{range.first}–{range.last}</li>;
  })}</ul>;
}

function PartList({ parts, open, move }: {
  parts: BackgroundPart[]; open: (part: BackgroundPart) => void; move?: (index: number, offset: number) => void;
}) {
  return <ol className="background-parts">{parts.map((part, index) => <li key={part.id} className="card">
    <span className="part-order" aria-hidden="true">{index + 1}.</span>
    <button className="part-title" type="button" onClick={() => open(part)}>
      <strong>{part.path ?? part.title}</strong>
      {part.path && part.title !== part.path.split('/').at(-1) && <small>{part.title}</small>}
      <small>{isDistilledBackground(part) ? 'Distilled source' : part.origin === 'file' ? 'Imported text' : part.origin === 'supplement' ? 'Author supplement' : 'Pasted text'} · ~{format(estimatedTokens(part.text))} tokens</small>
    </button>
    {move && <div className="background-order">
      <button className="outline" type="button" disabled={!index} aria-label={`Move ${part.path ?? part.title} up`} onClick={() => move(index, -1)}>↑</button>
      <button className="outline" type="button" disabled={index === parts.length - 1} aria-label={`Move ${part.path ?? part.title} down`} onClick={() => move(index, 1)}>↓</button>
    </div>}
  </li>)}</ol>;
}
function movePart(parts: BackgroundPart[], index: number, offset: number) {
  const next = parts.slice();
  [next[index], next[index + offset]] = [next[index + offset], next[index]];
  return next;
}

function SectionCard({ section, previous, removed, source, open, comparison }: {
  section: BriefSection; source: Source; open: (ref: BackgroundReference) => void;
  previous?: BriefSection; removed?: boolean; comparison?: boolean;
}) {
  const difference = removed ? 'Removed' : previous ? (same(previous, section) ? 'Unchanged' : 'Changed') : 'Added';
  return <details className="card background-section" open={comparison && difference === 'Changed' ? true : undefined}>
    <summary><span><strong>{section.title}</strong>{section.description && <small>{section.description}</small>}</span>
      {comparison && difference !== 'Unchanged' && <small className="accent">{difference}</small>}</summary>
    {previous && difference === 'Changed' ? <div className="brief-comparison">
      <div className="before"><small>Current wording</small><p>{previous.text}</p></div>
      <div className="brief-proposed"><small>Proposed wording</small><p>{section.text}</p></div>
    </div> : <p>{section.text}</p>}
    {section.references.length > 0 && <div className="actions background-references" aria-label="Source passages">
      {section.references.map(ref => {
        const resolved = resolveBackgroundReference(source, ref);
        return <button key={`${ref.id}/${ref.revision}/${ref.passage}`} className="outline" type="button" disabled={!resolved}
          onClick={() => open(ref)}>{resolved ? `${resolved.part.path ?? resolved.part.title} · ¶${ref.passage}` : 'Earlier source passage'}</button>;
      })}
    </div>}
  </details>;
}

export function backgroundStatus(source: Source, session: Session) {
  const count = source.background?.length ?? 0;
  const brief = source.backgroundBrief;
  const status = acceptedBriefSourceStatus(source);
  const { backgroundCandidate, backgroundRun, backgroundError } = session.snapshot;
  return [
    count ? `${partsLabel(count)} of Background` : 'No saved Background',
    brief ? status === 'added' ? 'Brief accepted · new material awaiting analysis' :
      status === 'changed' || status === 'removed' ? 'Earlier Brief · material changed' :
        brief.coverage.complete ? 'Brief accepted' : 'Brief accepted from a partial reading' : 'No accepted Brief',
    backgroundRun ? 'Brief analysis in progress' : backgroundError ? 'Brief analysis interrupted' :
      backgroundCandidate ? session.backgroundCandidateCurrent ? 'New Brief awaiting review' : 'Earlier Brief candidate' : '',
    sourcePreparationStatus(session),
  ].filter(Boolean).join(' · ');
}

export function BackgroundReference({ source, session, view, choose, open, importCard, discuss, diagnostics }: {
  source: Source; session: Session; view: Exclude<FoundationView, 'foundation'>; choose: (view: FoundationView) => void;
  open: (panel: BackgroundPanel) => void; importCard: () => void; discuss: (candidate?: string) => void; diagnostics: (chain: string) => void;
}) {
  const parts = source.background ?? [];
  const accepted = source.backgroundBrief;
  const status = acceptedBriefSourceStatus(source);
  const notice = status && sourceNotice[status];
  const tokens = sourceTokens(parts);
  const estimate = accepted && briefTokens(accepted.sections, accepted.corrections);
  const { backgroundCandidate: candidate, backgroundRun: running, backgroundError: error } = session.snapshot;
  const canAnalyze = !!parts.length && !session.busy('background-analysis') && !session.readOnly && !session.snapshot.driveConflicts[`2.1/${source.id}`];
  return <section className="story-foundations">
    <nav className="foundation-tabs" aria-label="Background & reference">
      {(['background', 'brief'] as const).map(tab => <button type="button" key={tab}
        aria-pressed={view === tab} onClick={() => choose(tab)}>{titles[tab]}</button>)}
    </nav>
      {view === 'background' ? <>
        {source.kind === 'project' && <SourcePreparationCard session={session} open={() => open({ view: 'adapt-source' })} />}
        <p className="background-intro">Reading material for Coauthor. Add earlier stories, summaries, world rules, character notes or voice references.</p>
        <div className="background-meta"><strong>{partsLabel(parts.length)} · ~{format(tokens)} tokens</strong>{!!parts.length && <span>{parts.some(isDistilledBackground) ? 'Includes reviewed distilled material' : 'Original text retained'}</span>}</div>
        <LargeWarning tokens={tokens} />
        <div className="actions background-actions">
          <button type="button" className="outline" disabled={session.readOnly} onClick={() => open({ view: 'paste' })}>Paste text</button>
          <button type="button" className="outline" disabled={session.readOnly} onClick={() => open({ view: 'import' })}>Import text or ZIP</button>
          <button type="button" className="outline" disabled={session.readOnly} onClick={importCard}>Import character card…</button>
          <button type="button" className="primary" disabled={!canAnalyze} onClick={() => open({ view: accepted ? 'regenerate' : 'analyze' })}>{accepted ? 'Analyze again…' : 'Analyze & review'}</button>
        </div>
        {parts.length ? <><PartList parts={parts} open={part => open({ view: 'part', part })}
          move={session.readOnly ? undefined : (index, offset) => void session.changeBackground(source.id, backgroundBasis(source).parts, items => movePart(items, index, offset))} />
          <small>Parts are supplied in this order. Open a part to read or edit it.</small></> :
          <div className="background-empty"><strong>No background yet</strong><p>Start without background or add reading material whenever you need it.</p></div>}
      </> : <>
        <p className="background-intro">A reviewed reading guide for the background. It preserves interpretations, unknowns and creative possibilities alongside the original material.</p>
        <div className="background-meta"><strong>{accepted ? `Accepted brief · v${accepted.version}` : 'No accepted brief'}</strong>
          {estimate !== undefined && <span>~{format(estimate)} brief tokens</span>}</div>
        {estimate !== undefined && <small>Background ~{format(tokens)} tokens · combined ~{format(tokens + estimate)}</small>}
        {accepted && !accepted.coverage.complete && <details className="background-notice warning">
          <summary>This brief was accepted from a partial reading of the source.</summary>
          <BriefRanges ranges={accepted.coverage.ranges} parts={parts} />
        </details>}
      </>}
      {notice && <p className="background-notice warning">{notice}</p>}
      {running && <div className="background-notice" role="status">Analysis in progress. <button type="button" onClick={() => open({ view: 'progress', previousCandidate: candidate?.id })}>Show progress</button></div>}
      {error && <div className="background-notice warning" role="alert"><strong>Analysis interrupted</strong><p>{error.message}</p>
        {error.chain && <button type="button" onClick={() => diagnostics(error.chain!)}>Analysis diagnostics</button>}</div>}
      {candidate && <div className="background-notice"><strong>{session.backgroundCandidateCurrent ? 'New brief ready for review' : 'Earlier candidate · analysis inputs changed'}</strong>
        <div className="actions"><button type="button" className="primary" onClick={() => open({ view: 'review' })}>Review candidate</button>
          <button type="button" onClick={() => session.rejectBackground(candidate.id)}>Reject</button></div></div>}
      {view === 'brief' && <>
        <div className="actions background-actions">
          <button type="button" className="outline" disabled={!parts.length || session.readOnly} onClick={() => discuss()}>Discuss with Coauthor</button>
          <button type="button" className="primary" disabled={!canAnalyze} onClick={() => open({ view: accepted ? 'regenerate' : 'analyze' })}>{accepted ? 'Regenerate…' : 'Analyze & review'}</button>
          {accepted && <button type="button" className="outline" disabled={session.readOnly} onClick={() => open({ view: 'edit-brief' })}>Edit</button>}
        </div>
        {accepted ? <>
          {accepted.sections.map(section => <SectionCard key={section.id} section={section} source={source} open={reference => open({ view: 'passage', reference })} />)}
          {accepted.corrections.length > 0 && <details className="card background-section"><summary>From you · retained corrections</summary>
            {accepted.corrections.map(item => <p key={item.target}><strong>{item.title}</strong><br />{item.text || 'Earlier section removed'}</p>)}</details>}
        </> : <div className="background-empty"><strong>Let Coauthor study your background</strong>
          <p>Focused readings can bring out continuity, characters, world rules or voice where the material supports them.</p></div>}
      </>}
  </section>;
}

function Passage({ source, reference }: { source: Source; reference: BackgroundReference }) {
  const passage = resolveBackgroundReference(source, reference);
  return passage ? <><p className="muted">{passage.part.path ?? passage.part.title} · ¶{reference.passage}</p>
    <blockquote className="card passage-text">{passage.text}</blockquote></> : <p>This passage belongs to an earlier source revision.</p>;
}

function PartEditor({ part, otherBytes, scope, session, close, remove, analyze, prepare }: {
  part?: BackgroundPart; otherBytes: number; scope: string; session: Session; close: () => void; remove?: () => void; analyze?: () => void;
  prepare?: (parts: BackgroundPart[], label: string) => void;
}) {
  const [name, setName] = useState(part?.title ?? '');
  const [text, setText] = useState(part?.text ?? '');
  const [waiting, setWaiting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmRaw, setConfirmRaw] = useState(false);
  const source = session.snapshot.source!;
  const atOpen = useRef(backgroundBasis(source).parts).current;
  const count = Math.ceil((otherBytes + new TextEncoder().encode(text).byteLength) / 4);
  const recommendPreparation = !!prepare && estimatedTokens(text) > 4000;
  async function save(study = false) {
    setWaiting(true);
    const title = name.trim() || part?.title || 'Pasted background';
    const saved = part ? await session.changeBackground(scope, atOpen, parts => parts.map(item => item.id === part.id &&
      (item.text !== text || item.title !== title) ? { ...item, title, text, revision: id() } : item))
      : await session.addBackground(scope, [newBackgroundPart(title, text, 'paste')]);
    setWaiting(false);
    if (saved) study && analyze ? analyze() : close();
  }
  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <label>Title<input name="background-title" value={name} onChange={event => setName(event.target.value)} maxLength={1024} readOnly={session.readOnly} placeholder="Pasted background" /></label>
    {part?.path && <small>{part.path}</small>}
    <label>{part ? isDistilledBackground(part) ? 'Distilled text' : 'Original text' : 'Background text'}<textarea name="background-text" autoFocus className="background-editor" spellCheck={false}
      value={text} readOnly={session.readOnly} onChange={event => { setText(event.target.value); setConfirmRaw(false); }} required /></label>
    <small>~{format(estimatedTokens(text))} tokens in this part · ~{format(count)} total</small>
    <LargeWarning tokens={count} />
    {session.snapshot.error && <p role="alert" className="warning">{session.snapshot.error}</p>}
    {confirmRemove && <p className="warning">Remove this part from the background? Earlier brief references to it will need review.</p>}
    {recommendPreparation && <RawImportChoice checked={confirmRaw} change={setConfirmRaw} />}
    {analyze && <small>Analysis uses your selected AI provider and may incur charges.</small>}
    <div className="actions background-dialog-actions">
      {remove && <button type="button" disabled={waiting || session.readOnly} onClick={() => confirmRemove ? remove() : setConfirmRemove(true)}>{confirmRemove ? 'Remove part' : 'Remove…'}</button>}
      <button type="button" onClick={close}>Cancel</button>
      <button className={analyze || recommendPreparation ? 'outline' : 'primary'} disabled={waiting || session.readOnly || !text.trim() || (recommendPreparation && !confirmRaw)}>{part ? 'Save part' : 'Save background'}</button>
      {analyze && (!recommendPreparation || confirmRaw) && <button type="button" className={recommendPreparation ? 'outline' : 'primary'} disabled={waiting || session.readOnly || !text.trim()} onClick={() => void save(true)}>Save &amp; analyze</button>}
      {recommendPreparation && <button type="button" className="primary" disabled={waiting || session.readOnly || !text.trim()} onClick={() => {
        const title = name.trim() || 'Pasted source';
        prepare([newBackgroundPart(title, text, 'paste')], title);
      }}>Prepare as source</button>}
    </div>
  </form>;
}

function RawImportChoice({ checked, change }: { checked: boolean; change: (value: boolean) => void }) {
  return <>
    <p className="background-notice">Prepare this large import as source and review a smaller Background for your story.</p>
    <label className="check"><input type="checkbox" checked={checked} onChange={event => change(event.target.checked)} /> Add original to Background for story requests and sync</label>
  </>;
}

function ImportEditor({ session, source, close, analyze, prepare }: {
  session: Session; source: Source; close: () => void; analyze: () => void; prepare?: (preview: BackgroundImport, label?: string) => void;
}) {
  const [preview, setPreview] = useState<BackgroundImport>();
  const [part, setPart] = useState<BackgroundPart>();
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [confirmRaw, setConfirmRaw] = useState(false);
  const [collectionLabel, setCollectionLabel] = useState<string>();
  const importRun = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => importRun.current?.abort(), []);
  async function read(files: File[]) {
    importRun.current?.abort();
    const run = new AbortController();
    importRun.current = run;
    setConfirmRaw(false);
    setCollectionLabel(files.length === 1 ? files[0].name : undefined);
    setError('');
    setPreview(undefined);
    setWaiting(true);
    try {
      const { previewBackgroundImport } = await import('./backgroundImport');
      const result = await previewBackgroundImport(files, AbortSignal.any([run.signal, session.lockSignal]));
      if (!run.signal.aborted) setPreview(result);
    } catch (error) {
      if (!run.signal.aborted && !session.lockSignal.aborted) setError(error instanceof Error ? error.message : 'Unable to read these files.');
    } finally { if (!run.signal.aborted) setWaiting(false); }
  }
  async function save(study: boolean) {
    if (!preview?.parts.length || waiting) return;
    setWaiting(true);
    const saved = await session.addBackground(source.id, preview.parts);
    setWaiting(false);
    if (saved) study ? analyze() : close();
  }
  const tokens = sourceTokens(preview?.parts ?? []);
  const total = sourceTokens([...(source.background ?? []), ...(preview?.parts ?? [])]);
  const recommendPreparation = !!prepare && tokens > 4000;
  return <>
    {!preview && <label>Text files or ZIP<input name="background-files" type="file" accept=".txt,.text,.md,.zip" multiple disabled={waiting || session.readOnly}
      onChange={event => void read(Array.from(event.target.files ?? []))} /></label>}
    {waiting && <p role="status">Working…</p>}
    {(error || session.snapshot.error) && <p role="alert" className="warning">{error || session.snapshot.error}</p>}
    {preview && <>
      <p>Adjust the reading order before saving.</p>
      <div className="background-meta"><strong>{partsLabel(preview.parts.length)} · ~{format(tokens)} tokens</strong><span>~{format(total)} total after import</span></div>
      <LargeWarning tokens={total} />
      {preview.ignored.length > 0 && <p className="background-notice">Ignored files · {preview.ignored.join(', ')}</p>}
      {preview.unreadable.length > 0 && <p className="background-notice warning">Unreadable or empty text · {preview.unreadable.join(', ')}. Only the readable parts below will be imported.</p>}
      {!preview.parts.length && <p role="alert">There are no readable background parts in this selection.</p>}
      <p className="muted">Import only saves locally. Import &amp; analyze also uses the selected AI provider and can incur charges.</p>
      <PartList parts={preview.parts} open={setPart} move={(index, offset) => setPreview({ ...preview, parts: movePart(preview.parts, index, offset) })} />
      {part && <div className="card"><div className="background-heading"><strong>{part.path}</strong><button type="button" onClick={() => setPart(undefined)}>Close preview</button></div>
        <pre className="passage-text">{part.text}</pre></div>}
      {recommendPreparation && <RawImportChoice checked={confirmRaw} change={setConfirmRaw} />}
    </>}
    <div className="actions background-dialog-actions">
      {preview && <button type="button" disabled={waiting} onClick={() => { setPreview(undefined); setPart(undefined); }}>Choose different files</button>}
      <button type="button" onClick={close}>Cancel</button>
      {preview && <>
        <button type="button" className="outline" disabled={waiting || !preview.parts.length || (recommendPreparation && !confirmRaw)} onClick={() => void save(false)}>Import only</button>
        <button type="button" className={recommendPreparation ? 'outline' : 'primary'} disabled={waiting || !preview.parts.length || !session.hasProvider() || (recommendPreparation && !confirmRaw)}
          onClick={() => void save(true)}>Import &amp; analyze</button>
        {recommendPreparation && <button type="button" className="primary" disabled={waiting}
          onClick={() => prepare(preview, collectionLabel)}>Prepare as source</button>}
      </>}
    </div>
  </>;
}

function BriefEditor({ initial, submit, cancel }: { initial: BriefSection[]; submit: (sections: BriefSection[]) => Promise<void> | void; cancel: () => void }) {
  const [sections, setSections] = useState(initial);
  const [waiting, setWaiting] = useState(false);
  const patch = (id: string, change: Partial<BriefSection>) => setSections(items => items.map(item => item.id === id ? { ...item, ...change } : item));
  const names = new Set(sections.map(section => section.title.trim().toLowerCase()));
  return <form onSubmit={async event => { event.preventDefault(); setWaiting(true); await submit(sections.map(section => ({ ...section, title: section.title.trim() }))); setWaiting(false); }}>
    {sections.map(section => <details className="card background-section" key={section.id} open={sections.length === 1 || undefined}>
      <summary>{section.title || 'New section'}</summary>
      <label>Section title<input name="brief-title" value={section.title} maxLength={180} required onChange={event => patch(section.id, { title: event.target.value })} /></label>
      <label>Short description<input name="brief-description" value={section.description} maxLength={500} onChange={event => patch(section.id, { description: event.target.value })} /></label>
      <label>Section text<textarea name="brief-text" value={section.text} maxLength={32_000} required onChange={event => patch(section.id, { text: event.target.value })} /></label>
      <button type="button" onClick={() => setSections(sections.filter(item => item.id !== section.id))}>Remove section</button>
    </details>)}
    <div className="actions background-dialog-actions">
      <button type="button" className="outline" disabled={sections.length >= 24} onClick={() => setSections([...sections, { id: id(), title: '', description: '', text: '', references: [] }])}>Add section</button>
      <button type="button" onClick={cancel}>Cancel</button>
      <button className="primary" disabled={waiting || !sections.length || names.size !== sections.length || sections.some(section => !section.title.trim() || !section.text.trim())}>Save edits</button>
    </div>
  </form>;
}

export function BackgroundDialog({ session, source, panel, close, change, discuss, discussAdaptation, selectBrief, diagnostics }: {
  session: Session; source: Source; panel: BackgroundPanel; close: () => void; change: (panel: BackgroundPanel) => void;
  discuss: (id?: string) => void; discussAdaptation: () => void; selectBrief: () => void; diagnostics: (chain: string) => void;
}) {
  const { backgroundCandidate: candidate, backgroundRun: run, backgroundError: failure } = session.snapshot;
  const [editing, setEditing] = useState(false);
  const [reference, setReference] = useState<BackgroundReference>();
  const [confirmed, setConfirmed] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [comments, setComments] = useState('');
  const parts = source.background ?? [];
  const accepted = source.backgroundBrief;
  const tokens = sourceTokens(parts);
  const capturedBrief = useRef(accepted?.revision).current;
  const capturedParts = useRef(backgroundBasis(source).parts).current;
  const canAnalyze = parts.length > 0 && !!session.hasProvider() && !session.readOnly && !session.snapshot.adaptationRun;
  const analyze = () => {
    selectBrief();
    change({ view: 'progress', previousCandidate: candidate?.id, scope: panel.scope });
    void session.analyzeBackground(comments, source.id);
  };
  const analyzeAddedMaterial = () => accepted ? change({ view: 'regenerate' }) : analyze();
  const reachedCandidate = panel.view === 'progress' && !run && !failure && candidate && candidate.id !== panel.previousCandidate;
  if (panel.scope && panel.scope !== source.id) return <Dialog title="Analyze background" close={close}>
    <p role="alert">The original story is no longer open. Reopen it to analyze its saved Background.</p>
  </Dialog>;
  const prepare = source.kind === 'project' ? (seed: BackgroundImport, label?: string) => change({ view: 'adapt-source', seed, label, scope: source.id }) : undefined;
  if (panel.view === 'adapt-source' && source.kind === 'project') return <SourceAdaptationDialog
    session={session} source={source} seed={panel.seed} seedLabel={panel.label} close={close} discuss={discussAdaptation} />;
  if (reference || panel.view === 'passage') return <Dialog title="Source passage" className="background-dialog" close={reference ? () => setReference(undefined) : close}>
    <Passage source={source} reference={reference ?? (panel as { reference: BackgroundReference }).reference} />
    {reference && <button type="button" onClick={() => setReference(undefined)}>Back to review</button>}
  </Dialog>;
  if (panel.view === 'paste' || panel.view === 'part') {
    const part = panel.view === 'part' ? panel.part : undefined;
    return <Dialog title={part ? 'Background part' : 'Paste background'} className="background-dialog" close={close}>
      <PartEditor part={part} otherBytes={sourceBytes(parts.filter(item => item.id !== part?.id))} scope={source.id} session={session} close={close}
        prepare={!part && prepare ? (parts, label) => prepare({ parts, ignored: [], unreadable: [] }, label) : undefined}
        analyze={!part && session.hasProvider() ? analyzeAddedMaterial : undefined} remove={part && (() =>
        void session.changeBackground(source.id, capturedParts, items => items.filter(item => item.id !== part.id)).then(saved => { if (saved) close(); }))} />
    </Dialog>;
  }
  if (panel.view === 'import') return <Dialog title="Import text or ZIP" className="background-dialog" close={close}>
      <ImportEditor source={source} session={session} close={close} analyze={analyzeAddedMaterial} prepare={prepare} />
  </Dialog>;
  if (panel.view === 'analyze' || panel.view === 'regenerate') return <Dialog title={panel.view === 'regenerate' ? 'Regenerate background brief' : 'Analyze background'}
    className="background-dialog" close={close}>
    <form onSubmit={event => { event.preventDefault(); analyze(); }}>
      <p>Coauthor will study the original material and choose focused readings. You can review the brief before accepting it.</p>
      {panel.view === 'regenerate' && <p>The accepted brief stays in use until you review and accept a replacement.</p>}
      <p className="muted">{partsLabel(parts.length)} · ~{format(tokens)} source tokens. Most readings use 3–5 requests. Large material can use up to 7 stages in batches, plus one possible retry per stage. Analysis uses your selected provider and may incur charges.</p>
      <LargeWarning tokens={tokens} />
      {panel.view === 'regenerate' && <label>Comments (optional)<textarea name="background-comments" value={comments} maxLength={8000}
        onChange={event => setComments(event.target.value)} placeholder="What should Coauthor revisit or pay closer attention to?" /></label>}
      {!canAnalyze && <p className="muted">{session.aiConnectionIssue || 'Add background before analyzing.'}</p>}
      <div className="actions background-dialog-actions"><button type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={!canAnalyze}>{panel.view === 'regenerate' ? 'Regenerate & review' : 'Analyze & review'}</button></div>
    </form>
  </Dialog>;
  if (panel.view === 'edit-brief' && accepted) return <Dialog title="Edit background brief" className="background-dialog" close={close}>
    <p>Edits are retained as author guidance for future regeneration.</p>
    {session.snapshot.error && <p className="warning" role="alert">{session.snapshot.error}</p>}
    <BriefEditor initial={accepted.sections} cancel={close} submit={async sections => {
      if (await session.reviseBackgroundBrief(source.id, capturedBrief!, sections)) close();
    }} />
  </Dialog>;
  if ((panel.view === 'review' || reachedCandidate) && candidate) {
    const current = session.backgroundCandidateCurrent;
    const previous = accepted?.sections ?? [];
    const removed = previous.filter(section => !candidate.sections.some(item => item.id === section.id));
    const changedCorrections = accepted?.corrections.filter(item => {
      const next = candidate.sections.find(section => section.id === item.target || section.title.toLowerCase() === item.title.toLowerCase());
      return item.text ? next?.text !== item.text : !!next;
    }) ?? [];
    const needsConfirmation = !candidate.coverage.complete || changedCorrections.length > 0;
    return <Dialog title={editing ? 'Edit candidate' : 'Review background brief'} className="background-dialog" close={close}>
      {editing ? <BriefEditor initial={candidate.sections} cancel={() => setEditing(false)} submit={sections => {
        session.editBackgroundCandidate(candidate, sections); setConfirmed(false); setEditing(false);
      }} /> : <>
        <p>{accepted ? 'Review the proposed reading. The accepted brief remains in use until you accept a replacement.' :
          'Review the interpretation before making it part of the story foundations.'}</p>
        <small>{candidate.sections.length} sections · ~{format(briefTokens(candidate.sections))} brief tokens · Candidate only</small>
        {!current && <p role="alert" className="background-notice warning">The inputs for this analysis changed. Start a new analysis to review an updated candidate.</p>}
        {!candidate.coverage.complete && <div className="background-notice warning"><strong>Partial reading</strong>
          <p>Only these passages were covered. Passages outside these ranges remain saved for later review.</p>
          <BriefRanges ranges={candidate.coverage.ranges} parts={parts} /></div>}
        {candidate.sections.map(section => <SectionCard key={section.id} section={section} source={source} open={setReference}
          previous={previous.find(item => item.id === section.id)} comparison={!!accepted} />)}
        {removed.map(section => <SectionCard key={section.id} section={section} source={source} open={setReference} comparison removed />)}
        {changedCorrections.length > 0 && <details className="card background-section"><summary>Review affected author corrections</summary>
          <p>These corrections remain in your author guidance. Check the proposed wording before accepting.</p>
          {changedCorrections.map(item => <p key={item.target}><strong>{item.title}</strong><br />{item.text || 'Earlier section removed'}</p>)}</details>}
        {needsConfirmation && <label className="check"><input name="confirm-brief" type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          {changedCorrections.length ? 'I reviewed the changes against my retained corrections' : 'Accept the brief with partial source coverage'}</label>}
        {session.snapshot.error && <p className="warning" role="alert">{session.snapshot.error}</p>}
        <div className="actions background-dialog-actions">
          <button type="button" disabled={waiting} onClick={() => { session.rejectBackground(candidate.id); close(); }}>Reject</button>
          <button type="button" className="outline" disabled={!current || session.readOnly} onClick={() => { close(); discuss(candidate.id); }}>Discuss</button>
          <button type="button" className="outline" disabled={!current || waiting || session.readOnly} onClick={() => setEditing(true)}>Edit candidate</button>
          <button type="button" className="primary" disabled={!current || waiting || session.readOnly || (needsConfirmation && !confirmed)} onClick={async () => {
            setWaiting(true); if (await session.acceptBackground(candidate)) close(); setWaiting(false);
          }}>Accept brief</button>
        </div>
      </>}
    </Dialog>;
  }
  return <Dialog title="Studying background" className="background-dialog" close={close}>
    <div role="status">{failure ? <><p className="warning">{failure.message}</p><p>Your Background is saved. You can analyze it again later.</p></> : <p>{run ? (run.stages.length ? 'Coauthor is reading your background.' : 'Preparing saved material…') : 'Analysis ended before a candidate was ready.'}</p>}</div>
    {run && <ol className="background-progress">{run.stages.map((stage, index) => <li key={index}><strong>{stage}</strong>
      <small>{index === run.stages.length - 1 ? 'In progress' : 'Done'}</small></li>)}</ol>}
    <div className="actions background-dialog-actions">
      {failure?.chain && <button type="button" className="outline" onClick={() => diagnostics(failure.chain!)}>Analysis diagnostics</button>}
      {run && !failure && <button type="button" className="outline" onClick={() => { session.cancelBackground(); close(); }}>Cancel analysis</button>}
      <button type="button" className="primary" onClick={close}>{run && !failure ? 'Keep working' : 'Close'}</button>
    </div>
  </Dialog>;
}
