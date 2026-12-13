import { useEffect, useRef, useState } from 'react';
import { estimatedTokens, newBackgroundPart, sourceBytes, sourceTokens, type BackgroundPart } from './background';
import type { BackgroundImport } from './backgroundImport';
import { same, type Source } from './domain';
import type { Session } from './session';
import { adaptationBasis, adaptationModes, corpusCoverage, defaultAdaptation, earlierDirections, isDistilledBackground, matchingSurvey, partialCandidate, rangeLabel,
  sameAdaptationIntent, sourceLocator, usesOpeningSurvey, type AdaptationCandidate, type AdaptationMode, type AdaptationOptions, type AdaptationPlan,
  type CorpusCoverage, type CorpusManifest, type ReadingStrategy } from './sourceAdaptation';
import { Dialog } from './ui';

const number = (value: number) => value.toLocaleString();
const documentsLabel = (count: number) => `${number(count)} ${count === 1 ? 'document' : 'documents'}`;
const localNotice = 'Source files and analysis are encrypted on this device. They are not synced or included in normal exports/backups. Keep your original files. Only the Background you review and accept becomes part of your story.';
const coverageLabel = (coverage: CorpusCoverage) => `${number(coverage.count)} of ${number(coverage.total)} passages · ${coverage.total ? Math.floor(100 * coverage.count / coverage.total) : 0}%`;
const titleOf = (part: Pick<BackgroundPart, 'path' | 'title'>) => part.path ?? part.title;

function ReadingRecommendations({ manifest, options, update }: { manifest: CorpusManifest; options: AdaptationOptions;
  update: (options: Partial<AdaptationOptions>) => void }) {
  const recommendations = matchingSurvey(manifest, options)?.recommendations;
  if (!recommendations || Object.keys(recommendations).length < manifest.documents.length) {
    return <p>Automatic reading starts with opening excerpts from every document. Choose Comprehensive or Quick sampled reading in Advanced options to set the scope yourself.</p>;
  }
  return <details className="card background-section" open={manifest.documents.length <= 4 || undefined}>
    <summary>Recommended reading by document</summary>
    <p>Choose how many passages to read from the start of each document. Enter zero to skip it.</p>
    {manifest.documents.map((part, index) => {
      const recommendation = recommendations[index];
      return <div key={part.id}>
        <label>{titleOf(part)} · passages to read
          <input type="number" min={0} max={part.passages} step={1} placeholder={String(recommendation.through)}
            value={options.readingOverrides?.[index] ?? ''} onChange={event => {
              const readingOverrides = { ...options.readingOverrides };
              if (!event.target.value) delete readingOverrides[index];
              else readingOverrides[index] = event.target.valueAsNumber;
              update({ readingOverrides });
            }} />
        </label>
        <small>Recommended {recommendation.through} of {part.passages} passages. {recommendation.reason}</small>
      </div>;
    })}
  </details>;
}

export function SourcePreparationCard({ session, open }: { session: Session; open: () => void }) {
  const { sourceCollection, adaptationRun, sourceCollectionIssue } = session.snapshot;
  const manifest = sourceCollection?.manifest;
  const status = sourcePreparationStatus(session);
  return <section className="card source-preparation">
    <strong>Source preparation</strong>
    {manifest ? <>
      <p>{manifest.label} · {documentsLabel(manifest.documents.length)} ·
        {' '}~{number(Math.ceil(manifest.bytes / 4))} tokens · on this device</p>
      <small>{status}</small>
    </> : <p>Adapt a novel, a world or a collection of lore. Reviewed distilled material can become Background.</p>}
    {sourceCollectionIssue && <p className="warning">{sourceCollectionIssue}</p>}
    <div className="actions"><button type="button" className="outline" onClick={open}>
      {adaptationRun ? 'Show source progress' : manifest?.candidate ? 'Review distilled background' :
        manifest?.job && !manifest.job.finished ? 'Resume source preparation…' : manifest?.survey && !manifest.evidence ? 'Review recommended reading…' : 'Adapt source material…'}
    </button></div>
  </section>;
}

export function sourcePreparationStatus(session: Session) {
  const { source, sourceCollection, sourceCollectionIssue, adaptationRun, adaptationDraft } = session.snapshot;
  if (source?.kind !== 'project') return '';
  const manifest = sourceCollection?.manifest;
  const candidate = manifest?.candidate;
  const reviewed = earlierDirections(source.foundation).map(section => section.split('\n')[0].slice('Story adaptation · '.length))
    .filter(label => Object.values(adaptationModes).some(mode => mode.label === label));
  const distilled = source.background?.some(isDistilledBackground);
  if (!manifest && !adaptationDraft && !distilled && !reviewed.length && !sourceCollectionIssue && !adaptationRun) return '';
  const mode = adaptationModes[(adaptationDraft ?? manifest?.job?.options ?? defaultAdaptation).mode].label;
  const current = candidate && sameAdaptationIntent(candidate.options, adaptationDraft) && same(adaptationBasis(source), candidate.basis);
  const analysis = adaptationRun ? 'Source analysis in progress' : sourceCollectionIssue ? 'Source preparation needs attention' :
    candidate ? current ? 'Distilled background awaiting review' : 'Earlier distilled candidate' :
      manifest?.job && !manifest.job.finished ? 'Source analysis paused or ready to resume' :
        manifest?.evidence ? 'Saved source analysis' : manifest?.survey ? 'Recommended reading ready to review' :
          manifest ? 'Source saved · analysis not started' : 'No source saved on this device';
  return [manifest || adaptationDraft ? `Selected mode · ${mode}` : '', analysis,
    manifest?.evidence ? coverageLabel(corpusCoverage(manifest)) : '',
    reviewed.length ? `Reviewed direction · ${[...new Set(reviewed)].join(', ')}` : distilled ? 'Reviewed distilled background' : ''].filter(Boolean).join(' · ');
}

function CoverageDetails({ coverage, manifest, planned }: { coverage: CorpusCoverage; manifest: CorpusManifest; planned?: boolean }) {
  return <details className="card"><summary>{planned ? 'Expected coverage after this batch' : 'Passage coverage'} · {coverageLabel(coverage)}</summary>
    {([[planned ? 'Expected to be saved after this batch' : 'Read and saved', coverage.covered], ['Outside this reading', coverage.missing]] as const).map(([label, ranges]) =>
      ranges.length > 0 && <div key={label}><strong>{label}</strong><ul>
        {ranges.map(range => <li key={`${range.document}/${range.first}`}>{rangeLabel(manifest, range)}</li>)}
      </ul></div>)}
  </details>;
}

function CollectionEditor({ session, source, manifest, seed, seedLabel, done }: {
  session: Session; source: Source; manifest?: CorpusManifest; seed?: BackgroundImport; seedLabel?: string; done: () => void;
}) {
  const [parts, setParts] = useState(seed?.parts ?? []);
  const [ignored, setIgnored] = useState(seed?.ignored ?? []);
  const [unreadable, setUnreadable] = useState(seed?.unreadable ?? []);
  const [label, setLabel] = useState(seedLabel ?? manifest?.label ?? '');
  const [text, setText] = useState('');
  const [partTitle, setPartTitle] = useState('');
  const [paste, setPaste] = useState(false);
  const [show, setShow] = useState<BackgroundPart>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [replace, setReplace] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  const unavailable = session.sourcePreparationIssue;
  function work(action: () => Promise<void>) {
    setWaiting(true);
    setError('');
    void action().catch(error => setError(error instanceof Error && error.name === 'QuotaExceededError'
      ? 'The browser reported a storage limit. The previous collection and your writing are still saved.'
      : error instanceof Error ? error.message : 'The collection could not be saved.')).finally(() => setWaiting(false));
  }
  const bytes = sourceBytes(parts);
  const overLimit = parts.length > 300 || bytes > 20 * 1024 * 1024;
  return <>
    <p>{localNotice}</p>
    {unavailable && <p className="warning">{unavailable}</p>}
    {manifest && <p className="background-notice">Saving an edited or replacement collection clears its previous local analysis and candidate. Accepted Background and Foundation stay in use.</p>}
    <label>Collection name<input value={label} maxLength={160} onChange={event => setLabel(event.target.value)} disabled={waiting || !!unavailable} /></label>
    <div className="actions">
      {manifest && <button type="button" className="outline" disabled={waiting} onClick={() => work(async () => {
        const existing = await session.inspectCollection(source.id, manifest);
        setParts(current => [...existing.filter(part => !current.some(item => item.id === part.id)), ...current]);
      })}>Load saved parts</button>}
      <button type="button" className="outline" disabled={waiting} onClick={() => setPaste(!paste)}>{paste ? 'Close paste editor' : 'Paste source text'}</button>
    </div>
    <label>Source text files or ZIP<input type="file" accept=".txt,.text,.md,.zip" multiple disabled={waiting} onChange={event => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (!files.length) return;
      controller.current?.abort();
      const run = controller.current = new AbortController();
      work(async () => {
        const { previewBackgroundImport } = await import('./backgroundImport');
        const preview = await previewBackgroundImport(files, AbortSignal.any([run.signal, session.lockSignal]));
        if (run.signal.aborted) return;
        if (!label && files.length === 1) setLabel(files[0].name);
        setIgnored(preview.ignored); setUnreadable(preview.unreadable);
        setParts(current => [...current, ...preview.parts]);
      });
    }} /></label>
    {paste && <div className="card">
      <label>Part title<input value={partTitle} maxLength={160} onChange={event => setPartTitle(event.target.value)} /></label>
      <label>Source text<textarea className="background-editor" value={text} spellCheck={false} onChange={event => setText(event.target.value)} /></label>
      <button type="button" className="outline" disabled={!text.trim() || waiting} onClick={() => {
        const title = partTitle.trim() || 'Pasted source';
        setParts(current => [...current, newBackgroundPart(title, text, 'paste')]);
        if (!label) setLabel(title);
        setText(''); setPartTitle(''); setPaste(false);
      }}>Add to local preview</button>
    </div>}
    {ignored.length > 0 && <p>Ignored files · {ignored.join(', ')}</p>}
    {unreadable.length > 0 && <p className="warning">Unreadable or empty text · {unreadable.join(', ')}</p>}
    {!!parts.length && <>
      <p>{parts.length} parts · {number(bytes)} bytes · ~{number(sourceTokens(parts))} tokens. Review their reading order.</p>
      <ol className="background-parts">{parts.map((part, index) => <li className="card" key={part.id}>
        <button className="part-title" type="button" onClick={() => setShow(show?.id === part.id ? undefined : part)}>{titleOf(part)}</button>
        <div className="background-order">
          {([-1, 1] as const).map(offset => <button key={offset} type="button" className="outline" disabled={waiting || !parts[index + offset]}
            aria-label={`Move ${titleOf(part)} ${offset === -1 ? 'up' : 'down'}`} onClick={() => setParts(items => {
              const next = items.slice();
              [next[index], next[index + offset]] = [next[index + offset], next[index]];
              return next;
            })}>{offset === -1 ? '↑' : '↓'}</button>)}
          <button type="button" disabled={waiting} aria-label={`Remove ${titleOf(part)} from preview`} onClick={() => {
            setParts(items => items.filter(item => item.id !== part.id));
            if (show?.id === part.id) setShow(undefined);
          }}>Remove</button>
        </div>
      </li>)}</ol>
    </>}
    {show && <details className="card" open><summary>{titleOf(show)}</summary>
      <pre className="passage-text">{show.text.slice(0, 16_000)}</pre>{show.text.length > 16_000 && <small>First 16,000 characters shown.</small>}</details>}
    {overLimit && <p className="warning" role="alert">A collection can contain up to 20 MiB of decoded text and 300 parts.</p>}
    {replace && <label className="check"><input type="checkbox" checked={replace} onChange={() => setReplace(false)} /> Replace the saved collection and its analysis</label>}
    {error && <p className="warning" role="alert">{error}</p>}
    <div className="actions background-dialog-actions">
      <button type="button" onClick={done}>Back</button>
      <button type="button" className="primary" disabled={waiting || !!unavailable || !parts.length || overLimit || !!text.trim()} onClick={() => {
        if (manifest && !replace) { setReplace(true); return; }
        work(async () => { await session.saveCollection(source.id, label, parts, manifest?.revision); done(); });
      }}>{waiting ? 'Working…' : manifest && replace ? 'Replace collection' : 'Save collection'}</button>
    </div>
  </>;
}

function CandidateReview({ session, source, manifest, candidate, close, back, discuss }: {
  session: Session; source: Source; manifest: CorpusManifest; candidate: AdaptationCandidate; close: () => void; back: () => void; discuss: () => void;
}) {
  const [sections, setSections] = useState(candidate.sections.map(({ title, text }, index) => ({ index, title, text, include: true })));
  const [replace, setReplace] = useState<string[]>([]);
  const [direction, setDirection] = useState(candidate.direction);
  const [replaceDirection, setReplaceDirection] = useState('');
  const [acceptDirection, setAcceptDirection] = useState(false);
  const [referenceOnly, setReferenceOnly] = useState(false);
  const [acknowledgeCoverage, setAcknowledgeCoverage] = useState(false);
  const [resolvedConflicts, setResolvedConflicts] = useState(false);
  const [passage, setPassage] = useState<{ label: string; text: string }>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const partial = partialCandidate(candidate);
  const current = same(adaptationBasis(source), candidate.basis) && sameAdaptationIntent(candidate.options, session.snapshot.adaptationDraft);
  const background = source.background ?? [];
  const selected = sections.filter(section => section.include).map(({ include: _include, ...section }) => section);
  const tokens = selected.reduce((total, section) => total + estimatedTokens(section.text), 0);
  const requiresDirection = candidate.options.mode !== 'reference' && !referenceOnly;
  const previousDirections = earlierDirections(source.foundation);
  async function write(action: () => Promise<void>) {
    setWaiting(true); setError('');
    try { await action(); }
    catch (error) { setError(error instanceof Error && error.name === 'QuotaExceededError' ?
      'The browser reported a storage limit. Your candidate is still available to review.' :
      error instanceof Error ? error.message : 'The background could not be accepted.'); }
    finally { setWaiting(false); }
  }
  function edit(index: number, patch: Partial<(typeof sections)[number]>) {
    setSections(items => items.map(item => item.index === index ? { ...item, ...patch } : item));
  }
  function inspect(ref: string) {
    void session.inspectSourcePassage(source.id, manifest, ref).then(text => setPassage({ label: sourceLocator(manifest, ref), text }),
      error => setError(error instanceof Error ? error.message : 'This source passage is unavailable.'));
  }
  return <>
    <p>{adaptationModes[candidate.options.mode].label} · {candidate.strategy} · Candidate only</p>
    {candidate.options.intent && <blockquote className="card passage-text">{candidate.options.intent}</blockquote>}
    <p>~{number(tokens)} tokens in selected sections</p>
    {tokens > 4000 && <p className="warning">Large distilled Background. Some models may omit portions when the story and current instructions also need room.</p>}
    {!current && <p className="warning" role="alert">The intended story or saved author material changed. Adapt again using the saved analysis.</p>}
    <CoverageDetails coverage={candidate.coverage} manifest={manifest} />
    {candidate.omittedEvidence && <p className="warning">Some relevant saved observations exceeded the adaptation request budget.</p>}
    {candidate.gaps.length > 0 && <details className="card"><summary>Uncertainties and gaps</summary><ul>{candidate.gaps.map((gap, index) => <li key={index}>{gap}</li>)}</ul></details>}
    {candidate.furtherReading.length > 0 && <details className="card"><summary>Source passages for further review</summary>
      <div className="actions">{candidate.furtherReading.map(ref => <button type="button" className="outline" key={ref} onClick={() => inspect(ref)}>{sourceLocator(manifest, ref)}</button>)}</div></details>}
    {sections.map(({ index, title, text, include }) => <details className="card background-section" key={index} open={index === 0 || undefined}>
      <summary>{title || 'Distilled section'}</summary>
      <label className="check"><input type="checkbox" checked={include} onChange={event => edit(index, { include: event.target.checked })} /> Include section</label>
      <label>Section title<input value={title} maxLength={160} onChange={event => edit(index, { title: event.target.value })} /></label>
      <label>Section text<textarea value={text} maxLength={12_000} onChange={event => edit(index, { text: event.target.value })} /></label>
      <small>{candidate.sections[index].role.replaceAll('-', ' ')}</small>
      <div className="actions">{candidate.sections[index].references.map(ref =>
        <button type="button" className="outline" key={ref} onClick={() => inspect(ref)}>{sourceLocator(manifest, ref)}</button>)}</div>
      {passage && candidate.sections[index].references.some(ref => sourceLocator(manifest, ref) === passage.label) && <div className="card source-excerpt">
        <div className="background-heading"><strong>{passage.label}</strong><button type="button" onClick={() => setPassage(undefined)}>Close passage</button></div>
        <blockquote className="passage-text">{passage.text}</blockquote>
      </div>}
    </details>)}
    {passage && !candidate.sections.some(section => section.references.some(ref => sourceLocator(manifest, ref) === passage.label)) &&
      <blockquote className="card passage-text">{passage.label}{'\n'}{passage.text}</blockquote>}
    {background.length > 0 && <details className="card"><summary>Existing Background · keep {background.length - replace.length} · replace {replace.length}</summary>
      {background.map(part => <details className="background-section" key={part.id}>
        <summary>{titleOf(part)}</summary>
        <p className="passage-text source-excerpt">{part.text}</p>
        {isDistilledBackground(part) ? <label className="check"><input type="checkbox" checked={replace.includes(part.id)} onChange={event =>
          setReplace(items => event.target.checked ? [...items, part.id] : items.filter(item => item !== part.id))} /> Replace this earlier distilled part with the selected sections</label> :
          <small>Kept as existing Background. Original material here will still be available to ordinary story requests.</small>}
      </details>)}
    </details>}
    {source.backgroundBrief && <p className="background-notice">Your accepted Brief stays saved. References to replaced parts may need review.</p>}
    {(candidate.direction || candidate.options.mode !== 'reference') && <details className="card background-section" open={requiresDirection || undefined}>
      <summary>Suggested story direction (Foundation)</summary>
      {source.foundation && <details><summary>Current Foundation</summary><p className="passage-text source-excerpt">{source.foundation}</p></details>}
      <label>Proposed Foundation addition<textarea value={direction} maxLength={2400} onChange={event => {
        setDirection(event.target.value); setAcceptDirection(false); setResolvedConflicts(false);
      }} /></label>
      <label className="check"><input type="checkbox" disabled={referenceOnly || !direction.trim()} checked={acceptDirection && !referenceOnly}
        onChange={event => setAcceptDirection(event.target.checked)} /> Apply this reviewed direction</label>
      {acceptDirection && !referenceOnly && previousDirections.length > 0 && <label>Earlier adaptation direction
        <select value={replaceDirection} onChange={event => setReplaceDirection(event.target.value)}>
          <option value="">Keep earlier direction and append</option>
          {previousDirections.map((previous, index) => <option key={index} value={previous}>Replace {previous.split('\n').at(0)}</option>)}
        </select>
        {replaceDirection && <small className="passage-text">{replaceDirection}</small>}
      </label>}
      {candidate.conflicts.length > 0 && <div className="background-notice warning"><ul>{candidate.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul>
        {!referenceOnly && <label className="check"><input type="checkbox" checked={resolvedConflicts} onChange={event => setResolvedConflicts(event.target.checked)} /> I resolved these conflicts in the reviewed direction</label>}
      </div>}
      {candidate.options.mode !== 'reference' && <label className="check"><input type="checkbox" checked={referenceOnly} onChange={event => setReferenceOnly(event.target.checked)} /> Accept the selected material as reference only</label>}
    </details>}
    {partial && <label className="check"><input type="checkbox" checked={acknowledgeCoverage} onChange={event => setAcknowledgeCoverage(event.target.checked)} /> I reviewed the limits of this source reading</label>}
    {error && <p role="alert" className="warning">{error}</p>}
    <div className="actions background-dialog-actions">
      <button type="button" onClick={back}>Back to adaptation</button>
      <button type="button" disabled={waiting || !!session.sourcePreparationIssue} onClick={() => void write(async () => {
        await session.rejectAdaptation(source.id, candidate.id); back();
      })}>Reject</button>
      <button type="button" className="outline" disabled={!current || !selected.length || !!session.sourcePreparationIssue}
        onClick={() => { session.discussAdaptationCandidate(candidate.id, selected); discuss(); }}>Discuss in Brainstorm</button>
      <button type="button" className="primary" disabled={!current || waiting || !!session.sourcePreparationIssue ||
        !selected.length || selected.some(section => !section.title.trim() || !section.text.trim()) ||
        (partial && !acknowledgeCoverage) || (requiresDirection && (!acceptDirection || !direction.trim())) ||
        (!referenceOnly && acceptDirection && !!candidate.conflicts.length && !resolvedConflicts)}
        onClick={() => void write(async () => {
          await session.acceptAdaptation(source.id, candidate.id, { sections: selected, replace,
            direction: acceptDirection ? direction : '', replaceDirection, referenceOnly, acknowledgeCoverage, resolvedConflicts });
          close();
        })}>Accept background</button>
    </div>
  </>;
}

export function SourceAdaptationDialog({ session, source, seed, seedLabel, close, discuss }: {
  session: Session; source: Source; seed?: BackgroundImport; seedLabel?: string; close: () => void; discuss: () => void;
}) {
  const { sourceCollection, sourceCollectionIssue, adaptationRun, adaptationDraft } = session.snapshot;
  const manifest = sourceCollection?.manifest;
  const candidate = manifest?.candidate;
  const [view, setView] = useState<'import' | 'manage' | 'setup' | 'run' | 'review'>(seed ? 'import' : adaptationRun ? 'run' :
    candidate ? 'review' : manifest ? 'setup' : 'import');
  const [plan, setPlan] = useState<AdaptationPlan>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'remove' | 'discard'>();
  const [initialSeed, setInitialSeed] = useState(seed);
  useEffect(() => () => session.discardAdaptationPlan(), [session]);
  const options = adaptationDraft ?? defaultAdaptation;
  const update = (patch: Partial<AdaptationOptions>) => session.setAdaptationDraft({ ...options, ...patch });
  const issue = session.sourcePreparationIssue || session.aiConnectionIssue;
  const coverage = manifest && corpusCoverage(manifest);
  const title = view === 'import' ? 'Save source collection' : view === 'manage' ? 'Manage source collection' :
    (view === 'review' || view === 'run') && candidate && !adaptationRun ? 'Review distilled background' : adaptationRun ? 'Studying your source' :
      plan ? 'Review analysis plan' : 'Adapt source material';
  async function work(action: () => Promise<void>) {
    setWaiting(true); setError('');
    try { await action(); }
    catch (error) { setError(error instanceof Error && error.name === 'QuotaExceededError' ?
      'The browser reported a storage limit. Completed work and author material remain saved.' :
      error instanceof Error ? error.message : 'Source preparation could not finish.'); }
    finally { setWaiting(false); }
  }
  function reviewPlan(useSaved: boolean, readMore = false) {
    const next = { ...options, useSaved, ...(readMore && { strategy: 'comprehensive' as const }) };
    session.setAdaptationDraft(next);
    void work(async () => setPlan(await session.prepareAdaptation(source.id, next)));
  }
  const previousJob = manifest?.job;
  const errorText = error || sourceCollectionIssue;
  return <Dialog title={title} className="background-dialog source-dialog" close={close}>
    {view === 'import' ? <CollectionEditor session={session} source={source} manifest={manifest} seed={initialSeed} seedLabel={seedLabel}
      done={() => { setInitialSeed(undefined); setView('setup'); }} /> : view === 'manage' && manifest ? <>
      <p>{manifest.label} · {documentsLabel(manifest.documents.length)}</p>
      <p>{localNotice}</p>
      {coverage && <CoverageDetails coverage={coverage} manifest={manifest} />}
      {confirm && <p className="warning">{confirm === 'remove' ? 'Remove this collection and its analysis from this device?' : 'Clear the saved analysis and candidate? You can study the collection again.'} Accepted author material stays in use.</p>}
      <div className="actions background-dialog-actions">
        <button type="button" onClick={() => setView('setup')}>Back</button>
        <button type="button" className="outline" disabled={waiting} onClick={() => { setInitialSeed(undefined); setView('import'); }}>
          {session.sourcePreparationIssue ? 'Review saved collection…' : 'Edit or replace collection…'}
        </button>
        <button type="button" disabled={waiting || !!session.sourcePreparationIssue || !(manifest.evidence || manifest.survey)} onClick={() => {
          if (confirm !== 'discard') { setConfirm('discard'); return; }
          void work(async () => { await session.removeCollection(source.id, manifest.revision, true); setConfirm(undefined); setView('setup'); });
        }}>{confirm === 'discard' ? 'Discard saved analysis' : 'Discard analysis…'}</button>
        <button type="button" disabled={waiting || !!session.sourcePreparationIssue} onClick={() => {
          if (confirm !== 'remove') { setConfirm('remove'); return; }
          void work(async () => { await session.removeCollection(source.id, manifest.revision); setConfirm(undefined); setView('setup'); });
        }}>{confirm === 'remove' ? 'Remove collection' : 'Remove collection…'}</button>
      </div>
    </> : (view === 'review' || view === 'run') && candidate && manifest && !adaptationRun ? <CandidateReview
      key={candidate.id} candidate={candidate} session={session} source={source} manifest={manifest} close={close}
      back={() => setView('setup')} discuss={discuss} /> : adaptationRun || (view === 'run' && waiting) ? <>
      <div role="status"><strong>{adaptationRun?.stage ?? 'Preparing saved material'}</strong>
        {coverage && <p>{coverageLabel(coverage)} saved on this device</p>}
        {adaptationRun && previousJob?.id === adaptationRun.chain && <><progress aria-label="Confirmed preparation steps completed" max={previousJob.planned} value={previousJob.completed} />
          <small> {previousJob.completed} of {previousJob.planned} steps saved</small></>}
      </div>
      {manifest && coverage && <CoverageDetails coverage={coverage} manifest={manifest} />}
      <p className="muted">Pausing stops new requests. Requests already sent may still incur charges.</p>
      <div className="actions background-dialog-actions">
        <button type="button" className="outline" onClick={() => { session.pauseAdaptation(); setView('setup'); }}>Pause analysis</button>
        <button type="button" className="primary" onClick={close}>Keep working</button>
      </div>
    </> : plan && manifest ? <>
      <p><strong>Model</strong> {plan.model.label}</p>
      <p><strong>Strategy</strong> {plan.strategy} · {documentsLabel(plan.strategy === 'Opening excerpts' ? manifest.documents.length :
        new Set(plan.expectedCoverage.covered.map(range => range.document)).size)}</p>
      <p><strong>Estimated source size</strong> ~{number(Math.ceil(manifest.bytes / 4))} tokens</p>
      {plan.strategy === 'Opening excerpts' ? <p>Coauthor samples the beginning of each document and recommends which passages to study. You can adjust the recommendations before approving the deeper reading.</p> :
        <p><strong>This batch</strong> {plan.readings} readings · {plan.reductions} consolidations · {plan.steps.some(step => step.kind === 'adapt') ? 1 : 0} adaptations</p>}
      <p><strong>Calls</strong> {plan.steps.length} expected · {plan.maxCalls} maximum including structural retries</p>
      <p><strong>Reserved tokens</strong> up to ~{number(plan.input)} input · {number(plan.output)} output</p>
      {!!plan.remaining && <p>More work remains after this batch. Review another plan to continue.</p>}
      {plan.priorModel && <p>Saved readings came from {plan.priorModel}.</p>}
      {!!previousJob?.pending && <p className="warning">{previousJob.pending} {previousJob.pending === 1 ? 'request may' : 'requests may'} already have been charged. The result of the unfinished step was not saved.</p>}
      {plan.strategy !== 'Opening excerpts' && <CoverageDetails coverage={plan.expectedCoverage} manifest={manifest} planned />}
      <p>{plan.strategy === 'Opening excerpts' ? 'Opening excerpts will be sent to the selected provider.' : plan.readings
        ? 'Source text in the planned ranges will be sent to the selected provider.' : 'This plan sends saved findings and author guidance to the selected provider.'} Charges depend on your provider and model. Actual token counts can differ.</p>
      <div className="actions background-dialog-actions">
        <button type="button" onClick={() => { session.discardAdaptationPlan(); setPlan(undefined); }}>Back</button>
        <button type="button" className="primary" disabled={!!issue || waiting} onClick={() => {
          const confirmed = plan;
          setPlan(undefined); setView('run');
          void work(() => session.runAdaptation(confirmed));
        }}>{plan.strategy === 'Opening excerpts' ? 'Review document openings' : plan.readings ? 'Start analysis' : 'Start adaptation'}</button>
      </div>
    </> : manifest ? <>
      <p><strong>{manifest.label}</strong> · {documentsLabel(manifest.documents.length)} · ~{number(Math.ceil(manifest.bytes / 4))} tokens · saved on this device</p>
      {coverage && manifest.evidence && <CoverageDetails coverage={coverage} manifest={manifest} />}
      {previousJob && !previousJob.finished && <p role="status">Analysis paused or interrupted. Completed passages are saved. Confirm a plan to continue.</p>}
      <div className="actions">
        <button type="button" className="outline" onClick={() => { setConfirm(undefined); setView('manage'); }}>Manage source…</button>
        {candidate && <button type="button" className="outline" onClick={() => setView('review')}>Review candidate</button>}
      </div>
      <label>How do you want to use the source?<select value={options.mode} onChange={event => update({ mode: event.target.value as AdaptationMode, readingOverrides: undefined })}>
        {Object.entries(adaptationModes).map(([key, mode]) => <option value={key} key={key}>{mode.label}</option>)}
      </select></label>
      <p>{adaptationModes[options.mode].description}</p>
      <label>Your intended story (optional)<textarea value={options.intent} maxLength={4000} placeholder="Starting point, player, cast or what you’d like to change"
        onChange={event => update({ intent: event.target.value, readingOverrides: undefined })} /></label>
      {usesOpeningSurvey(options) && <ReadingRecommendations manifest={manifest} options={options} update={update} />}
      <details className="card background-section"><summary>Advanced options</summary>
        <label>Reading strategy<select value={options.strategy} onChange={event => update({ strategy: event.target.value as ReadingStrategy })}>
          <option value="automatic">Automatic (recommended)</option><option value="comprehensive">Comprehensive</option><option value="quick">Quick sampled reading</option>
        </select></label>
        {options.strategy === 'quick' && <p className="warning">Reads selected portions only. Important details, character changes or plot events may be missed.</p>}
        {manifest.documents.length > 1 && <details><summary>Source documents</summary>
          {manifest.documents.map((part, index) => <label className="check" key={part.id}>
            <input type="checkbox" checked={!options.documents || options.documents.includes(index)} onChange={event => {
              const selected = options.documents ?? manifest.documents.map((_, position) => position);
              const documents = event.target.checked ? [...selected, index].sort((a, b) => a - b) : selected.filter(position => position !== index);
              update({ documents: documents.length === manifest.documents.length ? undefined : documents });
            }} /> {part.path ?? part.title}
          </label>)}
        </details>}
      </details>
      {issue && <p className="warning" role="status">{issue}</p>}
      {coverage && coverage.count > 0 && <p>Saved passages can be reused for a new mode or starting point. Continuing a reading uses the chosen scope and strategy.</p>}
      <div className="actions background-dialog-actions">
        {coverage && coverage.count > 0 && <button type="button" className="primary" disabled={waiting || !!issue} onClick={() => reviewPlan(true)}>Adapt using saved analysis…</button>}
        <button type="button" className={coverage?.count ? 'outline' : 'primary'} disabled={waiting || !!issue || options.documents?.length === 0}
          onClick={() => reviewPlan(false)}>{previousJob && !previousJob.finished ? 'Review remaining plan…' : 'Review analysis plan…'}</button>
        {coverage && coverage.count > 0 && coverage.count < coverage.total && <button type="button" className="outline"
          disabled={waiting || !!issue || options.documents?.length === 0} onClick={() => reviewPlan(false, true)}>Read more…</button>}
      </div>
    </> : <>
      <p>{localNotice}</p>
      <button type="button" className="primary" onClick={() => setView('import')}>Add a source collection…</button>
    </>}
    {errorText && <p role="alert" className="warning">{errorText}</p>}
  </Dialog>;
}
