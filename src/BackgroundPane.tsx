import { PartList, movePart } from './BackgroundParts';
import { useEffect, useRef, useState } from 'react';
import {
  acceptedBriefSourceStatus, backgroundBasis, briefTokens, estimatedTokens, newBackgroundPart, resolveBackgroundReference, sourceBytes, sourceTokens,
  type BackgroundBrief, type BackgroundPart, type BackgroundReference, type BriefSection,
} from './background';
import type { BackgroundImport } from './backgroundImport';
import { id, same, type Source } from './domain';
import type { Session } from './session';
import { adaptationModes, corpusLimit, defaultAdaptation, isDistilledBackground, type AdaptationMode, type AdaptationOptions } from './sourceAdaptation';
import { BackgroundSheet } from './BackgroundGuide';
import { SourceAdaptationDialog, SourcePreparationCard, sourcePreparationStatus, type SourceReviewDraft } from './SourceAdaptationDialog';
import { Dialog, useOnline } from './ui';

export type FoundationView = 'foundation' | 'background';
export type BackgroundSeed = { preview: BackgroundImport; label?: string };
type ImportDraft = BackgroundSeed & { name: string; text: string; mode: AdaptationMode; custom: string; intent: string; options: AdaptationOptions };
export type BackgroundPanel = (
  | { view: 'add'; seed?: BackgroundSeed; returning?: ImportDraft }
  | { view: 'analyze' | 'regenerate' | 'review' | 'edit-brief' | 'brief'; afterAdd?: boolean }
  | { view: 'progress'; previousCandidate?: string; afterAdd?: boolean }
  | { view: 'part'; part: BackgroundPart }
  | { view: 'passage'; reference: BackgroundReference }
  | { view: 'adapt-source'; manage?: boolean }
) & { scope?: string };

const format = (value: number) => value.toLocaleString();
const partsLabel = (length: number) => `${length} ${length === 1 ? 'part' : 'parts'}`;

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

export function BackgroundReference({ source, session, open, help, diagnostics }: {
  source: Source; session: Session; open: (panel: BackgroundPanel) => void; help?: () => void; diagnostics: (chain: string) => void;
}) {
  const parts = source.background ?? [];
  const accepted = source.backgroundBrief;
  const status = acceptedBriefSourceStatus(source);
  const { backgroundCandidate: candidate, backgroundRun: running, backgroundError: error } = session.snapshot;
  return <section className="story-foundations background-hub">
    <div className="background-heading">
      <p>Bring in notes, a book or a world you want to explore. Coauthor can read it for you.</p>
      {help && <button type="button" className="preparation-link" onClick={help}>Help</button>}
    </div>
    <button type="button" className="primary background-add" disabled={session.readOnly || !!session.snapshot.driveConflicts[`2.1/${source.id}`]}
      onClick={() => open({ view: 'add' })}>+ Add background</button>
    <h3>Material for your story</h3>
    {parts.length ? <>
      <small>{partsLabel(parts.length)} · ~{format(sourceTokens(parts))} tokens · supplied in this order</small>
      <LargeWarning tokens={sourceTokens(parts)} />
      <PartList parts={parts} open={part => open({ view: 'part', part })}
        move={session.readOnly ? undefined : (index, offset) => void session.changeBackground(source.id, backgroundBasis(source).parts, items => movePart(items, index, offset))} />
    </> : <p className="background-empty">No background yet. You can start without it.</p>}
    {source.kind === 'project' && <SourcePreparationCard session={session}
      open={() => open({ view: 'adapt-source' })} manage={() => open({ view: 'adapt-source', manage: true })} />}
    <h3>Background insights (Brief)</h3>
    <section className="card">
      <p>{accepted ? `Accepted Brief · v${accepted.version}${accepted.coverage.complete ? '' : ' · partial reading'}` :
        'Optional study of the material saved in Background.'}</p>
      {status && sourceNotice[status] && <p className="warning">{sourceNotice[status]}</p>}
      {running && <p role="status">Coauthor is studying your background.</p>}
      {error && <p className="warning" role="alert">{error.message}</p>}
      {candidate && <p>{session.backgroundCandidateCurrent ? 'New Brief ready for review' : 'Earlier Brief draft · material changed'}</p>}
      <div className="actions">
        {running ? <button type="button" className="outline" onClick={() => open({ view: 'progress', previousCandidate: candidate?.id })}>Show progress</button> :
          candidate ? <button type="button" className="outline" onClick={() => open({ view: 'review' })}>Review Brief</button> : null}
        {accepted ? <button type="button" className="outline" onClick={() => open({ view: 'brief' })}>View insights</button> :
          <button type="button" className="outline" disabled={!parts.length || session.readOnly || !!running ||
            !!session.snapshot.driveConflicts[`2.1/${source.id}`]} onClick={() => open({ view: 'analyze' })}>Study background</button>}
        {error?.chain && <button type="button" onClick={() => diagnostics(error.chain!)}>Analysis diagnostics</button>}
      </div>
    </section>
  </section>;
}

function Passage({ source, reference }: { source: Source; reference: BackgroundReference }) {
  const passage = resolveBackgroundReference(source, reference);
  return passage ? <><p className="muted">{passage.part.path ?? passage.part.title} · ¶{reference.passage}</p>
    <blockquote className="card passage-text">{passage.text}</blockquote></> : <p>This passage belongs to an earlier source revision.</p>;
}

function PartEditor({ part, otherBytes, scope, session, close, remove }: {
  part: BackgroundPart; otherBytes: number; scope: string; session: Session; close: () => void; remove: () => void;
}) {
  const [name, setName] = useState(part.title);
  const [text, setText] = useState(part.text);
  const [waiting, setWaiting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const atOpen = useRef(backgroundBasis(session.snapshot.source!).parts).current;
  const count = Math.ceil((otherBytes + new TextEncoder().encode(text).byteLength) / 4);
  async function save() {
    setWaiting(true);
    const title = name.trim() || part.title;
    const saved = await session.changeBackground(scope, atOpen, parts => parts.map(item => item.id === part.id &&
      (item.text !== text || item.title !== title) ? { ...item, title, text, revision: id() } : item));
    setWaiting(false);
    if (saved) close();
  }
  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <label>Title<input name="background-title" value={name} onChange={event => setName(event.target.value)} maxLength={1024} readOnly={session.readOnly} /></label>
    {part.path && <small>{part.path}</small>}
    <label>{isDistilledBackground(part) ? 'Prepared text' : 'Original text'}<textarea name="background-text" className="background-editor" spellCheck={false}
      value={text} readOnly={session.readOnly} onChange={event => setText(event.target.value)} required /></label>
    <small>~{format(estimatedTokens(text))} tokens in this part · ~{format(count)} total</small>
    <LargeWarning tokens={count} />
    {session.snapshot.error && <p role="alert" className="warning">{session.snapshot.error}</p>}
    {confirmRemove && <p className="warning">Remove this part from the background? Earlier Brief references to it will need review.</p>}
    <div className="actions background-dialog-actions">
      <button type="button" disabled={waiting || session.readOnly} onClick={() => confirmRemove ? remove() : setConfirmRemove(true)}>{confirmRemove ? 'Remove part' : 'Remove…'}</button>
      <button type="button" onClick={close}>Cancel</button>
      <button className="primary" disabled={waiting || session.readOnly || !text.trim()}>Save part</button>
    </div>
  </form>;
}

const useLabels = { reference: 'Use as reference', custom: 'Or something else…' };
const modeOrder = ['reference', 'continue', 'world-new-story', 'characters-new-plot', 'replay', 'custom'] as const;
const emptyImport: BackgroundImport = { parts: [], ignored: [], unreadable: [] };
const localSourceNotice = 'Original files and reading results are encrypted on this device. Keep your original files. Reviewed Background can sync and travel with your story.';

function GuidedImport({ session, source, seed, returning, close, saved, study, prepare, cards, createGenerator }: {
  session: Session; source: Source; seed?: BackgroundSeed; returning?: ImportDraft; close: () => void; saved: () => void; study: () => void; prepare: () => void;
  cards: (draft?: ImportDraft) => void; createGenerator: (scope: string, seed: BackgroundSeed) => void;
}) {
  const [view, setView] = useState<'add' | 'paste' | 'files' | 'intent' | 'route' | 'generator'>(seed ? 'intent' : 'add');
  const [formatOfInput, setFormatOfInput] = useState<'paste' | 'files'>(seed ? 'files' : 'paste');
  const [preview, setPreview] = useState(returning?.preview ?? seed?.preview ?? emptyImport);
  const [label, setLabel] = useState(returning?.label ?? seed?.label ?? '');
  const [name, setName] = useState(returning?.name ?? '');
  const [text, setText] = useState(returning?.text ?? '');
  const [show, setShow] = useState<BackgroundPart>();
  const [mode, setMode] = useState<AdaptationMode>(returning?.mode ?? 'reference');
  const [custom, setCustom] = useState(returning?.custom ?? '');
  const [intent, setIntent] = useState(returning?.intent ?? '');
  const [options, setOptions] = useState<AdaptationOptions>(returning?.options ?? defaultAdaptation);
  const [ackRaw, setAckRaw] = useState(false);
  const [replace, setReplace] = useState(false);
  const [generatorTitle, setGeneratorTitle] = useState('');
  const [localError, setLocalError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const importRun = useRef<AbortController | undefined>(undefined);
  const capturedRevision = useRef(session.snapshot.sourceCollection?.manifest.revision).current;
  useEffect(() => () => importRun.current?.abort(), []);
  const generator = source.kind === 'project';
  const online = useOnline();
  const blocked = session.readOnly || !!session.snapshot.driveConflicts[`2.1/${source.id}`];
  const tokens = sourceTokens(preview.parts);
  const total = sourceTokens([...(source.background ?? []), ...preview.parts]);
  const large = total > Math.min(4000, session.backgroundContextBudget ?? 4000);
  const limit = sourceBytes(preview.parts) > corpusLimit || preview.parts.length > 300;
  const prepareLocally = generator && (large || mode !== 'reference');
  const title = { add: 'Add background', paste: 'Paste text', files: 'Import files', intent: 'Use your material',
    route: prepareLocally ? 'Prepare background' : 'Add to background', generator: 'Prepare in a separate generator' }[view];
  function go(next: typeof view) {
    setLocalError('');
    setView(next);
  }
  function useMaterial() {
    if (view === 'paste') {
      const title = name.trim() || 'Pasted background';
      setLabel(title);
      setPreview({ ...emptyImport, parts: [newBackgroundPart(title, text, 'paste')] });
      setShow(undefined);
    }
    setAckRaw(false);
    setReplace(false);
    go(generator ? 'intent' : 'route');
  }
  async function read(files: File[]) {
    importRun.current?.abort();
    const run = importRun.current = new AbortController();
    setWaiting(true);
    setLocalError('');
    try {
      const { previewBackgroundImport } = await import('./backgroundImport');
      const result = await previewBackgroundImport(files, AbortSignal.any([run.signal, session.lockSignal]));
      if (!run.signal.aborted) {
        setPreview(result);
        setLabel(files.length === 1 ? files[0].name : '');
        setShow(undefined);
      }
    } catch (error) {
      if (!run.signal.aborted && !session.lockSignal.aborted) setLocalError(error instanceof Error ? error.message : 'Unable to read these files.');
    } finally { if (!run.signal.aborted) setWaiting(false); }
  }
  async function save(action: 'direct' | 'study' | 'prepare' | 'local' | 'generator') {
    if (blocked || waiting || !preview.parts.length || limit) return;
    setWaiting(true);
    setLocalError('');
    try {
      if (action === 'generator') {
        const created = await session.create(generatorTitle, 'project');
        const target = session.snapshot.source;
        if (created && target?.kind === 'project' && target.id !== source.id) createGenerator(target.id, { preview, label });
        else setLocalError(session.snapshot.error || 'The generator could not be created.');
      } else if (action === 'prepare' || action === 'local') {
        await session.saveCollection(source.id, label, preview.parts, capturedRevision, {
          ...options, mode, intent: mode === 'custom' ? custom.trim() : intent.trim(),
        });
        if (action === 'prepare') prepare();
        else saved();
      } else if (await session.addBackground(source.id, preview.parts)) {
        if (action === 'study') study();
        else saved();
      } else setLocalError(session.snapshot.error || 'Your background could not be saved. Try again.');
    } catch (error) {
      setLocalError(error instanceof Error && error.name === 'QuotaExceededError' ? 'Storage is full. Your import is still here. Free space and try again.' :
        error instanceof Error ? error.message : 'Your material could not be saved.');
    } finally { setWaiting(false); }
  }
  const summary = <div className="card">
    <strong>{label || 'Selected material'}</strong>
    <p>{partsLabel(preview.parts.length)} · ~{format(tokens)} tokens</p>
    {preview.ignored.length > 0 && <p className="muted">Ignored files · {preview.ignored.join(', ')}</p>}
    {preview.unreadable.length > 0 && <p className="warning">Unreadable or empty text · {preview.unreadable.join(', ')}</p>}
  </div>;
  const order = <>
    <PartList parts={preview.parts} open={part => setShow(show?.id === part.id ? undefined : part)}
      move={(index, offset) => setPreview({ ...preview, parts: movePart(preview.parts, index, offset) })}
      remove={part => {
        setPreview({ ...preview, parts: preview.parts.filter(item => item.id !== part.id) });
        if (part.id === show?.id) setShow(undefined);
      }} />
    {show && <div className="card"><strong>{show.path ?? show.title}</strong><pre className="passage-text">{show.text.slice(0, 16_000)}</pre>
      {show.text.length > 16_000 && <small>First 16,000 characters shown.</small>}</div>}
  </>;
  const invalid = waiting || blocked || !preview.parts.length || limit;
  const canSaveSource = !invalid && (!capturedRevision || replace) && !session.sourcePreparationIssue;
  const back = () => go(view === 'generator' ? 'route' : view === 'route' && generator ? 'intent' :
    view === 'route' || view === 'intent' ? formatOfInput : 'add');
  return <BackgroundSheet title={title} topic={view === 'intent' ? 1 : view === 'route' && prepareLocally ? 2 : 0}
    close={() => { if (!waiting) close(); }} actions={<div className="actions">
      {view === 'add' ? <button type="button" onClick={close}>Back</button> :
        <button type="button" disabled={waiting} onClick={back}>Back</button>}
      {(view === 'paste' || view === 'files') && <button type="button" className="primary" disabled={view === 'paste'
        ? waiting || blocked || !text.trim() || estimatedTokens(text) * 4 > corpusLimit : invalid} onClick={useMaterial}>Review material</button>}
      {view === 'intent' && <button type="button" className="primary" disabled={invalid || (mode === 'custom' && !custom.trim())}
        onClick={() => go('route')}>Continue</button>}
      {view === 'route' && mode === 'reference' && !large && <button type="button" className="outline" disabled={invalid}
        onClick={() => void save('study')}>Study first</button>}
      {view === 'route' && (prepareLocally ? <>
        <button type="button" className="outline" disabled={!canSaveSource} onClick={() => void save('local')}>Save locally for later</button>
        <button type="button" className="primary" disabled={!canSaveSource || !!session.aiConnectionIssue || !online}
          onClick={() => void save('prepare')}>Prepare background</button>
      </> : large ? <button type="button" className="primary" disabled={invalid} onClick={() => {
        setGeneratorTitle(label || source.title); go('generator');
      }}>Use a separate generator</button> : <button type="button" className="primary" disabled={invalid} onClick={() => void save('direct')}>Add to background</button>)}
      {view === 'generator' && <button type="button" className="primary" disabled={invalid || !generatorTitle.trim()}
        onClick={() => void save('generator')}>Create generator</button>}
    </div>}>
    {view === 'add' && <div className="background-add-choices">
      <button type="button" className="outline" disabled={blocked} onClick={() => { setFormatOfInput('paste'); go('paste'); }}>Paste text</button>
      <button type="button" className="outline" aria-label="Import files" aria-describedby="background-file-formats" disabled={blocked} onClick={() => { setFormatOfInput('files'); go('files'); }}>Import files <small id="background-file-formats">TXT, TEXT, Markdown or ZIP</small></button>
      <button type="button" className="outline" aria-label="Import character cards" aria-describedby="background-card-formats" disabled={blocked} onClick={() => cards(name || text || preview !== emptyImport || custom || intent || mode !== 'reference'
        ? { preview, label, name, text, mode, custom, intent, options } : undefined)}>Import character cards <small id="background-card-formats">PNG or JSON</small></button>
    </div>}
    {view === 'paste' && <>
      <label>Title (optional)<input name="background-title" value={name} maxLength={1024} readOnly={blocked} onChange={e => setName(e.target.value)} /></label>
      <label>Background text<textarea name="background-text" className="background-editor" value={text} readOnly={blocked} onChange={e => setText(e.target.value)} /></label>
      <small>~{format(estimatedTokens(text))} tokens</small>
      {estimatedTokens(text) * 4 > corpusLimit && <p className="warning">Use up to 20 MiB of text.</p>}
    </>}
    {view === 'files' && <>
      <label>Text files or ZIP<input name="background-files" type="file" accept=".txt,.text,.md,.zip" multiple disabled={waiting || blocked}
        onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) void read(files); }} /></label>
      {!!(preview.parts.length || preview.ignored.length || preview.unreadable.length) && <>{summary}{order}</>}
    </>}
    {view === 'intent' && <>
      {summary}
      <details className="card background-section"><summary>Review files &amp; reading order</summary>{order}</details>
      <fieldset className="background-intent"><legend>How would you like to use it?</legend>
        {modeOrder.map(value => <div key={value} className={value === 'custom' ? 'background-custom' : ''}>
          <label className="check card"><input type="radio" name="background-use" checked={mode === value} onChange={() => setMode(value)} />
            <span><strong>{value === 'custom' || value === 'reference' ? useLabels[value] : adaptationModes[value].label}</strong>
              <small>{adaptationModes[value].description}</small></span></label>
          {value === 'custom' && mode === 'custom' && <label>How would you like to use this material?
            <textarea value={custom} maxLength={4000} onChange={event => setCustom(event.target.value)} required /></label>}
        </div>)}
      </fieldset>
    </>}
    {view === 'route' && <>
      {summary}
      {prepareLocally ? <>
        <p>{localSourceNotice}</p>
        <p>Coauthor can read the material and propose Background for you to review.</p>
        {mode === 'custom' ? <blockquote className="card passage-text">{custom.trim()}</blockquote> :
          mode !== 'reference' && <label>Your intended story (optional)<textarea value={intent} maxLength={4000}
            placeholder="Starting point, player, cast or what you’d like to change" onChange={event => setIntent(event.target.value)} /></label>}
        <details className="card background-section"><summary>Advanced reading options</summary>
          <label>Reading strategy<select value={options.strategy} onChange={event => setOptions({ ...options, strategy: event.target.value as AdaptationOptions['strategy'] })}>
            <option value="automatic">Automatic</option><option value="comprehensive">Comprehensive</option><option value="quick">Quick sampled reading</option>
          </select></label>
          <p>Automatic reviews document openings first for most modes. Continue reads the selected passages directly. Comprehensive reads every selected passage. Quick can miss details.</p>
        </details>
        {capturedRevision && <label className="check warning"><input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} />
          Replace the saved originals and clear their local reading and draft. Accepted Background and Foundation stay in use.</label>}
        {(session.sourcePreparationIssue || session.aiConnectionIssue || !online) && <p className="warning">{session.sourcePreparationIssue || session.aiConnectionIssue || 'Connect to the internet to read with Coauthor.'}</p>}
      </> : <p>{large ? 'A separate generator can prepare a shorter, reviewed Background from this collection. Your current story stays as it is.' :
        'Coauthor can use these notes directly after you add them to Background.'}</p>}
      {mode === 'reference' && large && <details className="card background-section"><summary>Advanced · add original text</summary>
        <LargeWarning tokens={total} /><label className="check"><input type="checkbox" checked={ackRaw}
          onChange={event => setAckRaw(event.target.checked)} /> Add originals to story requests, sync and copies</label>
        <div className="actions"><button type="button" className="outline" disabled={invalid || !ackRaw} onClick={() => void save('direct')}>Add originals to Background</button>
          <button type="button" className="outline" disabled={invalid || !ackRaw} onClick={() => void save('study')}>Study first</button></div>
      </details>}
    </>}
    {view === 'generator' && <>
      <p>This creates a separate generator and opens a preview of your selected material there. You choose how to use it before saving it. Your current story stays as it is.</p>
      <label>Generator title<input value={generatorTitle} maxLength={180} onChange={event => setGeneratorTitle(event.target.value)} /></label>
    </>}
    {waiting && <p role="status">Working…</p>}
    {limit && <p className="warning" role="alert">Use up to 20 MiB of decoded text and 300 parts.</p>}
    {localError && <p className="warning" role="alert">{localError}</p>}
  </BackgroundSheet>;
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

export function BackgroundDialog({ session, source, panel, close, saved, change, discuss, discussAdaptation, cards, createGenerator, diagnostics, reviewDraft }: {
  session: Session; source: Source; panel: BackgroundPanel; close: () => void; change: (panel: BackgroundPanel) => void;
  saved: () => void; cards: (draft?: ImportDraft) => void; createGenerator: (scope: string, seed: BackgroundSeed) => void;
  discuss: (id?: string) => void; discussAdaptation: () => void; diagnostics: (chain: string) => void;
  reviewDraft: React.RefObject<SourceReviewDraft | undefined>;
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
  const online = useOnline();
  const canAnalyze = parts.length > 0 && !!session.hasProvider() && online && !session.readOnly &&
    !session.snapshot.adaptationRun && !session.snapshot.driveConflicts[`2.1/${source.id}`];
  const analyze = () => {
    change({ view: 'progress', previousCandidate: candidate?.id, scope: source.id, afterAdd: 'afterAdd' in panel && panel.afterAdd });
    void session.analyzeBackground(comments, source.id);
  };
  const closeStudy = 'afterAdd' in panel && panel.afterAdd ? saved : close;
  const reachedCandidate = panel.view === 'progress' && !run && !failure && candidate && candidate.id !== panel.previousCandidate;
  if (panel.scope && panel.scope !== source.id) return <Dialog title="Analyze background" close={close}>
    <p role="alert">The original story is no longer open. Reopen it to analyze its saved Background.</p>
  </Dialog>;
  if (panel.view === 'add') return <GuidedImport session={session} source={source} seed={panel.seed} returning={panel.returning} close={close} saved={saved}
    cards={cards} createGenerator={createGenerator} study={() => change({ view: accepted ? 'regenerate' : 'analyze', afterAdd: true })}
    prepare={() => change({ view: 'adapt-source', scope: source.id })} />;
  if (panel.view === 'adapt-source' && source.kind === 'project') return <SourceAdaptationDialog
    session={session} source={source} manage={panel.manage} close={close} saved={saved} discuss={discussAdaptation} reviewDraft={reviewDraft} />;
  if (reference || panel.view === 'passage') return <Dialog title="Source passage" className="background-dialog" close={reference ? () => setReference(undefined) : close}>
    <Passage source={source} reference={reference ?? (panel as { reference: BackgroundReference }).reference} />
    {reference && <button type="button" onClick={() => setReference(undefined)}>Back to review</button>}
  </Dialog>;
  if (panel.view === 'part') {
    const part = panel.part;
    return <Dialog title="Background part" className="background-dialog" close={close}>
      <PartEditor part={part} otherBytes={sourceBytes(parts.filter(item => item.id !== part.id))} scope={source.id} session={session} close={close}
        remove={() => void session.changeBackground(source.id, capturedParts, items => items.filter(item => item.id !== part.id)).then(saved => { if (saved) close(); })} />
    </Dialog>;
  }
  if (panel.view === 'brief' && accepted) return <BackgroundSheet title="Background insights (Brief)" topic={3} close={close} actions={<div className="actions">
    <button type="button" onClick={close}>Back</button>
    <button type="button" className="outline" disabled={!parts.length || session.readOnly} onClick={() => discuss()}>Discuss with Coauthor</button>
    <button type="button" className="outline" disabled={session.readOnly} onClick={() => change({ view: 'edit-brief' })}>Edit Brief</button>
    <button type="button" className="primary" disabled={!parts.length || session.readOnly || !!run ||
      !!session.snapshot.driveConflicts[`2.1/${source.id}`]} onClick={() => change({ view: 'regenerate' })}>Regenerate…</button>
  </div>}>
    <p>Accepted Brief · v{accepted.version} · ~{format(briefTokens(accepted.sections, accepted.corrections))} tokens</p>
    {!accepted.coverage.complete && <details className="background-notice warning"><summary>Partial reading</summary>
      <BriefRanges ranges={accepted.coverage.ranges} parts={parts} /></details>}
    {accepted.sections.map(section => <SectionCard key={section.id} section={section} source={source} open={setReference} />)}
    {accepted.corrections.length > 0 && <details className="card background-section"><summary>From you · retained corrections</summary>
      {accepted.corrections.map(item => <p key={item.target}><strong>{item.title}</strong><br />{item.text || 'Earlier section removed'}</p>)}</details>}
  </BackgroundSheet>;
  if (panel.view === 'analyze' || panel.view === 'regenerate') return <BackgroundSheet topic={2} title={panel.view === 'regenerate' ? 'Regenerate background brief' : 'Study background'}
    close={closeStudy} actions={<div className="actions"><button type="button" onClick={closeStudy}>Cancel</button>
      <button type="submit" form="background-study" className="primary" disabled={!canAnalyze}>{panel.view === 'regenerate' ? 'Regenerate & review' : 'Analyze & review'}</button></div>}>
    <form id="background-study" onSubmit={event => { event.preventDefault(); if (canAnalyze) analyze(); }}>
      <p>Coauthor will study the original material and choose focused readings. You can review the brief before accepting it.</p>
      {panel.view === 'regenerate' && <p>The accepted brief stays in use until you review and accept a replacement.</p>}
      <p className="muted">{partsLabel(parts.length)} · ~{format(tokens)} source tokens. Most readings use 3–5 requests. Large material can use up to 7 stages in batches, plus one possible retry per stage. Analysis uses your selected provider and may incur charges.</p>
      <LargeWarning tokens={tokens} />
      {panel.view === 'regenerate' && <label>Comments (optional)<textarea name="background-comments" value={comments} maxLength={8000}
        onChange={event => setComments(event.target.value)} placeholder="What should Coauthor revisit or pay closer attention to?" /></label>}
      {!canAnalyze && <p className="muted">{session.aiConnectionIssue || (!online ? 'Connect to the internet to read with Coauthor.' : 'Study is currently unavailable.')}</p>}
    </form>
  </BackgroundSheet>;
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
    return <Dialog title={editing ? 'Edit candidate' : 'Review background brief'} className="background-dialog" close={closeStudy}>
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
          <button type="button" disabled={waiting} onClick={() => { session.rejectBackground(candidate.id); closeStudy(); }}>Reject</button>
          <button type="button" className="outline" disabled={!current || session.readOnly} onClick={() => { close(); discuss(candidate.id); }}>Discuss</button>
          <button type="button" className="outline" disabled={!current || waiting || session.readOnly} onClick={() => setEditing(true)}>Edit candidate</button>
          <button type="button" className="primary" disabled={!current || waiting || session.readOnly || (needsConfirmation && !confirmed)} onClick={async () => {
            setWaiting(true); if (await session.acceptBackground(candidate)) closeStudy(); setWaiting(false);
          }}>Accept brief</button>
        </div>
      </>}
    </Dialog>;
  }
  const activeReadings = run?.stages.filter(stage => stage.status === 'running').length ?? 0;
  return <Dialog title="Studying background" className="background-dialog" close={closeStudy}>
    <div role="status">{failure ? <><p className="warning">{failure.message}</p><p>Your Background is saved. You can analyze it again later.</p></> : <p>{run ? (
      activeReadings > 1 ? `${activeReadings} readings in progress` : run.stages.length ? 'Coauthor is reading your background.' : 'Preparing saved material…'
    ) : 'Analysis ended before a candidate was ready.'}</p>}</div>
    {run && <ol className="background-progress">{run.stages.map((stage, index) => <li key={index}><strong>{stage.title}</strong>
      <small>{stage.status === 'running' ? 'In progress' : stage.status === 'done' ? 'Done' : 'Interrupted'}</small></li>)}</ol>}
    <div className="actions background-dialog-actions">
      {failure?.chain && <button type="button" className="outline" onClick={() => diagnostics(failure.chain!)}>Analysis diagnostics</button>}
      {run && !failure && <button type="button" className="outline" onClick={() => { session.cancelBackground(); closeStudy(); }}>Cancel analysis</button>}
      <button type="button" className="primary" onClick={closeStudy}>{run && !failure ? 'Keep working' : 'Close'}</button>
    </div>
  </Dialog>;
}
