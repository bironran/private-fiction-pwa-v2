import { PartList, movePart } from './BackgroundParts';
import { useEffect, useState } from 'react';
import { estimatedTokens, sourceTokens, type BackgroundPart } from './background';
import { same, type Source } from './domain';
import type { Session } from './session';
import { adaptationBasis, adaptationModes, corpusCoverage, defaultAdaptation, earlierDirections, isDistilledBackground, matchingSurvey, partialCandidate, rangeLabel,
  sameAdaptationIntent, sourceLocator, usesOpeningSurvey, type AdaptationCandidate, type AdaptationMode, type AdaptationOptions, type AdaptationPlan,
  type CorpusCoverage, type CorpusManifest, type ReadingStrategy } from './sourceAdaptation';
import { BackgroundSheet } from './BackgroundGuide';
import { useOnline } from './ui';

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
  const counts = manifest.documents.map((_, index) => options.documents && !options.documents.includes(index) ? 0 :
    options.readingOverrides?.[index] ?? recommendations[index].through);
  const selected = counts.filter(count => count > 0).length;
  const passages = counts.reduce((sum, count) => sum + count, 0);
  const total = manifest.documents.reduce((sum, part) => sum + part.passages, 0);
  return <details className="card background-section" open>
    <summary>Recommended reading by document</summary>
    <p><strong>{selected} of {manifest.documents.length} documents · {passages} of {total} passages</strong></p>
    <p>Set how many passages to read from the beginning of each document. Enter zero to skip a document.</p>
    {manifest.documents.map((part, index) => {
      const recommendation = recommendations[index];
      return <div key={part.id}>
        <label>{titleOf(part)} · passages to read
          <input type="number" disabled={!!options.documents && !options.documents.includes(index)} min={0} max={part.passages} step={1} placeholder={String(recommendation.through)}
            value={options.readingOverrides?.[index] ?? ''} onChange={event => {
              const readingOverrides = { ...options.readingOverrides };
              if (!event.target.value) delete readingOverrides[index];
              else readingOverrides[index] = event.target.valueAsNumber;
              update({ readingOverrides });
            }} />
        </label>
        <small>{options.documents && !options.documents.includes(index) ? 'Excluded in Advanced. ' : ''}
          Recommended {recommendation.through} of {part.passages} passages. {recommendation.reason}</small>
      </div>;
    })}
  </details>;
}

export function SourcePreparationCard({ session, open, manage }: { session: Session; open: () => void; manage: () => void }) {
  const { sourceCollection, adaptationRun, sourceCollectionIssue, adaptationDraft } = session.snapshot;
  const manifest = sourceCollection?.manifest;
  const status = sourcePreparationStatus(session);
  if (!manifest && !status) return null;
  const candidateCurrent = manifest?.candidate && session.snapshot.source &&
    same(adaptationBasis(session.snapshot.source), manifest.candidate.basis) && sameAdaptationIntent(manifest.candidate.options, adaptationDraft);
  const recommendations = manifest && !manifest.evidence && manifest.survey && sameAdaptationIntent(manifest.survey, adaptationDraft);
  const coverage = manifest && corpusCoverage(manifest);
  return <section className="source-preparation">
    <h3>Original material · on this device</h3>
    <div className="card">
      {manifest && <><strong>{manifest.label}</strong><p>{documentsLabel(manifest.documents.length)} ·
        {' '}~{number(Math.ceil(manifest.bytes / 4))} tokens</p></>}
      <p>{status}</p>
      {coverage?.count ? <progress aria-label="Passages read" max={coverage.total} value={coverage.count} /> : null}
      {sourceCollectionIssue && <p className="warning">{sourceCollectionIssue}</p>}
      {manifest && <div className="actions"><button type="button" className="outline" onClick={open}>
        {adaptationRun ? 'Show reading progress' : candidateCurrent ? 'Review background' :
          recommendations ? 'Review recommendations' : manifest.job && !manifest.job.finished ? 'Continue reading' :
            manifest.evidence ? 'Use for a different story direction' : 'Prepare background'}
      </button></div>}
      {!manifest && <p>Reviewed material remains available. Reimport the originals to prepare them again.</p>}
      {manifest && <details className="background-section"><summary>Advanced</summary>
        <button type="button" className="outline" onClick={manage}>Manage original material</button>
      </details>}
    </div>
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
  const analysis = adaptationRun ? 'Coauthor is reading' : sourceCollectionIssue ? 'Source preparation needs attention' :
    candidate ? current ? 'Proposed background awaiting review' : 'Earlier proposal · inputs changed' :
      manifest?.job && !manifest.job.finished ? 'Source analysis paused or ready to resume' :
        manifest?.evidence ? 'Saved source analysis' : manifest?.survey ? 'Recommended reading ready to review' :
          manifest ? 'Original saved locally · reading not started' : 'No source saved on this device';
  return [manifest || adaptationDraft ? `Selected mode · ${mode}` : '', analysis,
    manifest?.evidence ? coverageLabel(corpusCoverage(manifest)) : '',
    reviewed.length ? `Reviewed direction · ${[...new Set(reviewed)].join(', ')}` : distilled ? 'Reviewed background' : ''].filter(Boolean).join(' · ');
}

function CoverageDetails({ coverage, manifest, planned }: { coverage: CorpusCoverage; manifest: CorpusManifest; planned?: boolean }) {
  return <details className="card"><summary>{planned ? 'Expected coverage after this batch' : 'Passage coverage'} · {coverageLabel(coverage)}</summary>
    {([[planned ? 'Expected to be saved after this batch' : 'Read and saved', coverage.covered], ['Outside this reading', coverage.missing]] as const).map(([label, ranges]) =>
      ranges.length > 0 && <div key={label}><strong>{label}</strong><ul>
        {ranges.map(range => <li key={`${range.document}/${range.first}`}>{rangeLabel(manifest, range)}</li>)}
      </ul></div>)}
  </details>;
}

function CollectionEditor({ session, source, manifest, done }: {
  session: Session; source: Source; manifest: CorpusManifest; done: () => void;
}) {
  const [parts, setParts] = useState<BackgroundPart[]>();
  const [label, setLabel] = useState(manifest.label);
  const [show, setShow] = useState<BackgroundPart>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const unavailable = session.sourcePreparationIssue;
  async function work(action: () => Promise<void>) {
    setWaiting(true);
    setError('');
    try { await action(); }
    catch (error) {
      setError(error instanceof Error && error.name === 'QuotaExceededError'
        ? 'Storage is full. The previous collection and your writing are still saved.'
        : error instanceof Error ? error.message : 'The collection could not be saved.');
    } finally { setWaiting(false); }
  }
  return <>
    <p>Use Add background to import a replacement. Saving changes here clears the local reading and draft. Accepted Background and Foundation stay in use.</p>
    <label>Collection name<input value={label} maxLength={160} onChange={event => setLabel(event.target.value)} disabled={waiting || !!unavailable} /></label>
    {parts ? <>
      <p>{parts.length} parts · ~{number(sourceTokens(parts))} tokens</p>
      <PartList parts={parts} open={part => setShow(show?.id === part.id ? undefined : part)}
        move={waiting || unavailable ? undefined : (index, offset) => setParts(movePart(parts, index, offset))}
        remove={part => { setParts(parts.filter(item => item.id !== part.id)); if (part.id === show?.id) setShow(undefined); }} />
      {show && <details className="card" open><summary>{titleOf(show)}</summary>
        <pre className="passage-text">{show.text.slice(0, 16_000)}</pre>{show.text.length > 16_000 && <small>First 16,000 characters shown.</small>}</details>}
    </> : <button type="button" className="outline" disabled={waiting} onClick={() => void work(async () => {
      setParts(await session.inspectCollection(source.id, manifest));
    })}>Load saved parts</button>}
    {unavailable && <p className="warning">{unavailable}</p>}
    {error && <p className="warning" role="alert">{error}</p>}
    <label className="check"><input type="checkbox" checked={confirm} disabled={waiting || !!unavailable} onChange={event => setConfirm(event.target.checked)} />
      Clear local reading and save the edited collection</label>
    <div className="actions background-dialog-actions">
      <button type="button" disabled={waiting} onClick={done}>Back</button>
      <button type="button" className="primary" disabled={waiting || !!unavailable || !confirm || !parts?.length} onClick={() => void work(async () => {
        const draft = session.snapshot.adaptationDraft;
        await session.saveCollection(source.id, label, parts!, manifest.revision, draft?.mode === 'custom' && !draft.intent.trim() ? undefined : draft);
        done();
      })}>{waiting ? 'Working…' : 'Save edited collection'}</button>
    </div>
  </>;
}

export type SourceReviewDraft = {
  candidate: string;
  sections: { index: number; title: string; text: string; include: boolean }[];
  replace: string[]; direction: string; replaceDirection: string; acceptDirection: boolean; referenceOnly: boolean;
  acknowledgeCoverage: boolean; resolvedConflicts: boolean;
};

function CandidateReview({ session, source, manifest, candidate, close, saved, back, discuss, reviewDraft, replan }: {
  session: Session; source: Source; manifest: CorpusManifest; candidate: AdaptationCandidate; close: () => void; saved: () => void;
  back: () => void; discuss: () => void; reviewDraft: React.RefObject<SourceReviewDraft | undefined>;
  replan: (saved: boolean, readMore?: boolean) => void;
}) {
  const initial = reviewDraft.current?.candidate === candidate.id ? reviewDraft.current : undefined;
  const [sections, setSections] = useState(initial?.sections ?? candidate.sections.map(({ title, text }, index) => ({ index, title, text, include: true })));
  const [replace, setReplace] = useState<string[]>(initial?.replace ?? []);
  const [direction, setDirection] = useState(initial?.direction ?? candidate.direction);
  const [replaceDirection, setReplaceDirection] = useState(initial?.replaceDirection ?? '');
  const [acceptDirection, setAcceptDirection] = useState(initial?.acceptDirection ?? false);
  const [referenceOnly, setReferenceOnly] = useState(initial?.referenceOnly ?? false);
  const [acknowledgeCoverage, setAcknowledgeCoverage] = useState(initial?.acknowledgeCoverage ?? false);
  const [resolvedConflicts, setResolvedConflicts] = useState(initial?.resolvedConflicts ?? false);
  const [passage, setPassage] = useState<{ ref: string; label: string; text: string }>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    reviewDraft.current = { candidate: candidate.id, sections, replace, direction, replaceDirection,
      acceptDirection, referenceOnly, acknowledgeCoverage, resolvedConflicts };
  }, [reviewDraft, candidate.id, sections, replace, direction, replaceDirection, acceptDirection, referenceOnly, acknowledgeCoverage, resolvedConflicts]);
  const readOnly = !!session.sourcePreparationIssue;
  const partial = partialCandidate(candidate);
  const current = same(adaptationBasis(source), candidate.basis) && sameAdaptationIntent(candidate.options, session.snapshot.adaptationDraft);
  const background = source.background ?? [];
  const selected = sections.filter(section => section.include).map(({ include: _include, ...section }) => section);
  const tokens = selected.reduce((total, section) => total + estimatedTokens(section.text), 0);
  const requiresDirection = candidate.options.mode !== 'reference' && !referenceOnly;
  const online = useOnline();
  const canPrepare = !readOnly && !session.aiConnectionIssue && online;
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
    void session.inspectSourcePassage(source.id, manifest, ref).then(text => setPassage({ ref, label: sourceLocator(manifest, ref), text }),
      error => setError(error instanceof Error ? error.message : 'This source passage is unavailable.'));
  }
  return <BackgroundSheet title="Review background" topic={3} close={close} className="source-dialog" actions={<div className="actions">
    <button type="button" onClick={back}>Back</button>
    <button type="button" disabled={waiting || readOnly} onClick={() => void write(async () => {
      await session.rejectAdaptation(source.id, candidate.id); reviewDraft.current = undefined; back();
    })}>Reject</button>
    <button type="button" className="outline" disabled={!current || !selected.length || readOnly}
      onClick={() => { session.discussAdaptationCandidate(candidate.id, selected); discuss(); }}>Discuss with Coauthor</button>
    <button type="button" className="primary" disabled={!current || waiting || readOnly ||
      !selected.length || selected.some(section => !section.title.trim() || !section.text.trim()) ||
      (partial && !acknowledgeCoverage) || (requiresDirection && (!acceptDirection || !direction.trim())) ||
      (!referenceOnly && acceptDirection && !!candidate.conflicts.length && !resolvedConflicts)}
      onClick={() => void write(async () => {
        await session.acceptAdaptation(source.id, candidate.id, { sections: selected, replace,
          direction: acceptDirection ? direction : '', replaceDirection, referenceOnly, acknowledgeCoverage, resolvedConflicts });
        reviewDraft.current = undefined;
        saved();
      })}>Accept background</button>
  </div>}>
    <p>{adaptationModes[candidate.options.mode].label} · {candidate.strategy}</p>
    {candidate.options.intent && <blockquote className="card passage-text">{candidate.options.intent}</blockquote>}
    <p>~{number(tokens)} tokens in selected sections</p>
    {tokens > 4000 && <p className="warning">Large distilled Background. Some models may omit portions when the story and current instructions also need room.</p>}
    {!current && <p className="warning" role="alert">The intended story or saved author material changed. Adapt again using the saved analysis.</p>}
    {candidate.coverage.count < candidate.coverage.total && <p className="warning">This reading covers part of the original collection. Important events or details may be missing.</p>}
    <CoverageDetails coverage={candidate.coverage} manifest={manifest} />
    {(!current || partial) && <div className="actions">
      <button type="button" className="outline" disabled={!canPrepare || !manifest.evidence}
        onClick={() => replan(true)}>Prepare again using saved reading</button>
      {candidate.coverage.count < candidate.coverage.total && <button type="button" className="outline" disabled={!canPrepare}
        onClick={() => replan(false, true)}>Read more</button>}
    </div>}
    {candidate.omittedEvidence && <p className="warning">Some relevant saved observations exceeded the adaptation request budget.</p>}
    {candidate.gaps.length > 0 && <details className="card"><summary>Uncertainties and gaps</summary><ul>{candidate.gaps.map((gap, index) => <li key={index}>{gap}</li>)}</ul></details>}
    {candidate.furtherReading.length > 0 && <details className="card"><summary>Source passages for further review</summary>
      <div className="actions">{candidate.furtherReading.map(ref => <button type="button" className="outline" key={ref} onClick={() => inspect(ref)}>{sourceLocator(manifest, ref)}</button>)}</div></details>}
    <fieldset className="background-review-fields">
    {(candidate.direction || candidate.conflicts.length > 0 || candidate.options.mode !== 'reference') && <details className="card background-section" open={requiresDirection || undefined}>
      <summary>Story direction (Foundation)</summary>
      {source.foundation && <details><summary>Current Foundation</summary><p className="passage-text source-excerpt">{source.foundation}</p></details>}
      <label>Proposed Foundation addition<textarea value={direction} readOnly={readOnly} maxLength={2400} onChange={event => {
        setDirection(event.target.value); setAcceptDirection(false); setResolvedConflicts(false);
      }} /></label>
      <label className="check"><input type="checkbox" disabled={readOnly || referenceOnly || !direction.trim()} checked={acceptDirection && !referenceOnly}
        onChange={event => setAcceptDirection(event.target.checked)} /> Apply this reviewed direction</label>
      {acceptDirection && !referenceOnly && previousDirections.length > 0 && <label>Earlier adaptation direction
        <select disabled={readOnly} value={replaceDirection} onChange={event => { setReplaceDirection(event.target.value); setResolvedConflicts(false); }}>
          <option value="">Keep earlier direction and append</option>
          {previousDirections.map((previous, index) => <option key={index} value={previous}>Replace {previous.split('\n').at(0)}</option>)}
        </select>
        {replaceDirection && <small className="passage-text">{replaceDirection}</small>}
      </label>}
      {candidate.conflicts.length > 0 && <div className="background-notice warning"><ul>{candidate.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul>
        {!referenceOnly && <label className="check"><input type="checkbox" disabled={readOnly} checked={resolvedConflicts} onChange={event => setResolvedConflicts(event.target.checked)} /> I resolved these conflicts in the reviewed direction</label>}
      </div>}
      {candidate.options.mode !== 'reference' && <label className="check"><input type="checkbox" disabled={readOnly} checked={referenceOnly} onChange={event => { setReferenceOnly(event.target.checked); setAcceptDirection(false); setResolvedConflicts(false); }} /> Accept the selected material as reference only</label>}
    </details>}
    <h3>Sections to save</h3>
    {sections.map(({ index, title, text, include }) => <details className="card background-section" key={index} open={index === 0 || undefined}>
      <summary><span><strong>{title || 'Prepared section'}</strong><small>{include ? 'Included' : 'Excluded'} · {text.slice(0, 96)}{text.length > 96 ? '…' : ''}</small></span></summary>
      <label className="check"><input type="checkbox" disabled={readOnly} checked={include} onChange={event => edit(index, { include: event.target.checked })} /> Include section</label>
      <label>Section title<input value={title} readOnly={readOnly} maxLength={160} onChange={event => edit(index, { title: event.target.value })} /></label>
      <label>Section text<textarea value={text} readOnly={readOnly} maxLength={12_000} onChange={event => edit(index, { text: event.target.value })} /></label>
      <small>{candidate.sections[index].role.replaceAll('-', ' ')}</small>
      <div className="actions">{candidate.sections[index].references.map(ref =>
        <button type="button" className="outline" key={ref} onClick={() => inspect(ref)}>{sourceLocator(manifest, ref)}</button>)}</div>
      {passage && candidate.sections[index].references.includes(passage.ref) && <div className="card source-excerpt">
        <div className="background-heading"><strong>{passage.label}</strong><button type="button" onClick={() => setPassage(undefined)}>Close passage</button></div>
        <blockquote className="passage-text">{passage.text}</blockquote>
      </div>}
    </details>)}
    {passage && !candidate.sections.some(section => section.references.includes(passage.ref)) &&
      <blockquote className="card passage-text">{passage.label}{'\n'}{passage.text}</blockquote>}
    {background.length > 0 && <details className="card"><summary>Existing Background · keep {background.length - replace.length} · replace {replace.length}</summary>
      {background.map(part => <details className="background-section" key={part.id}>
        <summary>{titleOf(part)}</summary>
        <p className="passage-text source-excerpt">{part.text}</p>
        {isDistilledBackground(part) ? <label className="check"><input type="checkbox" disabled={readOnly} checked={replace.includes(part.id)} onChange={event =>
          setReplace(items => event.target.checked ? [...items, part.id] : items.filter(item => item !== part.id))} /> Replace this earlier distilled part with the selected sections</label> :
          <small>Kept as existing Background. Original material here will still be available to ordinary story requests.</small>}
      </details>)}
    </details>}
    {source.backgroundBrief && <p className="background-notice">Your accepted Brief stays saved. References to replaced parts may need review.</p>}
    {partial && <label className="check"><input type="checkbox" disabled={readOnly} checked={acknowledgeCoverage} onChange={event => setAcknowledgeCoverage(event.target.checked)} /> I reviewed the limits of this source reading</label>}
    {error && <p role="alert" className="warning">{error}</p>}
    </fieldset>
  </BackgroundSheet>;
}

export function SourceAdaptationDialog({ session, source, manage, close, saved, discuss, reviewDraft }: {
  session: Session; source: Source; manage?: boolean; close: () => void; saved: () => void; discuss: () => void;
  reviewDraft: React.RefObject<SourceReviewDraft | undefined>;
}) {
  const { sourceCollection, sourceCollectionIssue, adaptationRun, adaptationDraft } = session.snapshot;
  const manifest = sourceCollection?.manifest;
  const candidate = manifest?.candidate;
  const options = adaptationDraft ?? defaultAdaptation;
  const candidateCurrent = candidate && sameAdaptationIntent(candidate.options, options) && same(adaptationBasis(source), candidate.basis);
  const [view, setView] = useState<'edit' | 'manage' | 'setup' | 'run' | 'review'>(adaptationRun ? 'run' :
    manage ? 'manage' : candidateCurrent ? 'review' : 'setup');
  const [plan, setPlan] = useState<AdaptationPlan>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'remove' | 'discard'>();
  const [customIntent, setCustomIntent] = useState(options.mode === 'custom' ? options.intent : '');
  const [presetIntent, setPresetIntent] = useState(options.mode === 'custom' ? '' : options.intent);
  useEffect(() => () => session.discardAdaptationPlan(), [session]);
  const update = (patch: Partial<AdaptationOptions>) => session.setAdaptationDraft({ ...options, ...patch });
  const online = useOnline();
  const issue = session.sourcePreparationIssue || session.aiConnectionIssue || (!online ? 'Connect to the internet to read with Coauthor.' : '');
  const coverage = manifest && corpusCoverage(manifest);
  const survey = manifest && usesOpeningSurvey(options) && matchingSurvey(manifest, options);
  const recommendations = survey && Object.keys(survey.recommendations).length === manifest!.documents.length;
  const previousJob = manifest?.job;
  const invalid = waiting || !!issue || (options.mode === 'custom' && !options.intent.trim());
  const readDisabled = invalid || options.documents?.length === 0;
  async function work(action: () => Promise<void>) {
    setWaiting(true); setError('');
    try { await action(); }
    catch (error) { setError(error instanceof Error && error.name === 'QuotaExceededError' ?
      'Storage is full. Completed reading and author material remain saved.' :
      error instanceof Error ? error.message : 'Source preparation could not finish.'); }
    finally { setWaiting(false); }
  }
  function reviewPlan(useSaved: boolean, readMore = false) {
    const next = { ...options, useSaved, ...(readMore && { strategy: 'comprehensive' as const }) };
    session.setAdaptationDraft(next);
    setView('setup');
    void work(async () => setPlan(await session.prepareAdaptation(source.id, next)));
  }
  const errorText = error || sourceCollectionIssue;
  const errorNotice = errorText && <p role="alert" className="warning">{errorText}</p>;
  const back = () => { session.discardAdaptationPlan(); setPlan(undefined); setError(''); setView('setup'); };
  if (view === 'edit' && manifest) return <BackgroundSheet title="Edit original material" topic={0} className="source-dialog" close={close}>
    <CollectionEditor session={session} source={source} manifest={manifest} done={back} />
  </BackgroundSheet>;
  if (view === 'manage' && manifest && !adaptationRun) return <BackgroundSheet title="Manage original material" topic={0} className="source-dialog" close={close}
    actions={<div className="actions">
      <button type="button" onClick={back}>Back</button>
      <button type="button" className="outline" disabled={waiting || !!session.sourcePreparationIssue} onClick={() => setView('edit')}>Edit collection…</button>
      <button type="button" disabled={waiting || !!session.sourcePreparationIssue || !(manifest.evidence || manifest.survey)} onClick={() => {
        if (confirm !== 'discard') { setConfirm('discard'); return; }
        void work(async () => { await session.removeCollection(source.id, manifest.revision, true); setConfirm(undefined); back(); });
      }}>{confirm === 'discard' ? 'Discard saved reading' : 'Discard reading…'}</button>
      <button type="button" disabled={waiting || !!session.sourcePreparationIssue} onClick={() => {
        if (confirm !== 'remove') { setConfirm('remove'); return; }
        void work(async () => { await session.removeCollection(source.id, manifest.revision); close(); });
      }}>{confirm === 'remove' ? 'Remove collection' : 'Remove collection…'}</button>
    </div>}>
    <p>{manifest.label} · {documentsLabel(manifest.documents.length)}</p>
    <p>{localNotice}</p>
    {coverage && <CoverageDetails coverage={coverage} manifest={manifest} />}
    {confirm && <p className="warning">{confirm === 'remove' ? 'Remove this collection and its reading from this device?' :
      'Clear the saved reading and draft? You can study the collection again.'} Accepted author material stays in use.</p>}
    {errorNotice}
  </BackgroundSheet>;
  if ((view === 'review' || view === 'run') && candidate && manifest && !adaptationRun && !waiting) return <CandidateReview
    key={candidate.id} candidate={candidate} session={session} source={source} manifest={manifest} close={close} saved={saved}
    back={back} discuss={discuss} replan={reviewPlan} reviewDraft={reviewDraft} />;
  if (adaptationRun || (view === 'run' && waiting)) return <BackgroundSheet
    title={adaptationRun?.stage.startsWith('Reviewing') ? 'Coauthor is reviewing openings' :
      adaptationRun?.stage.startsWith('Reading') ? 'Coauthor is reading' : 'Preparing your background'}
    topic={2} className="source-dialog" close={close} actions={<div className="actions">
      <button type="button" className="outline" onClick={() => { session.pauseAdaptation(); setView('setup'); }}>Pause reading</button>
      <button type="button" className="primary" onClick={close}>Keep working</button>
    </div>}>
    <div role="status"><strong>{adaptationRun?.stage ?? 'Preparing saved material'}</strong>
      {coverage && <p>{coverageLabel(coverage)} read and saved on this device</p>}
      {adaptationRun && previousJob?.id === adaptationRun.chain && <><progress aria-label="Confirmed preparation steps completed" max={previousJob.planned} value={previousJob.completed} />
        <small> {previousJob.completed} of {previousJob.planned} steps in this batch saved</small></>}
    </div>
    {manifest && coverage && <CoverageDetails coverage={coverage} manifest={manifest} />}
    <p className="muted">Pausing stops new requests. Requests already sent may still incur charges.</p>
    {errorNotice}
  </BackgroundSheet>;
  if (plan && manifest) {
    const openings = plan.strategy === 'Opening excerpts';
    const title = openings ? 'Review document openings' : plan.readings ? 'Ready to read' : 'Ready to prepare background';
    return <BackgroundSheet title={title} topic={2} className="source-dialog" close={close} actions={<div className="actions">
      <button type="button" onClick={back}>Back</button>
      <button type="button" className="primary" disabled={!!issue || waiting} onClick={() => {
        setPlan(undefined); setView('run');
        void work(() => session.runAdaptation(plan));
      }}>{openings ? 'Start opening review' : plan.readings ? 'Start reading' : 'Start preparation'}</button>
    </div>}>
      <div className="card">
        <strong>{manifest.label}</strong>
        <p>{documentsLabel(manifest.documents.length)} · ~{number(Math.ceil(manifest.bytes / 4))} source tokens</p>
        <p>{plan.model.label} · {plan.strategy}</p>
      </div>
      <p>{openings ? 'Coauthor will send opening excerpts to your provider and suggest how far into each document to read. You can change the recommendations before approving close reading. This step adds zero passages to close-reading coverage.' : plan.readings
        ? 'Coauthor will send source text from the planned ranges to your provider.' : 'Coauthor will send saved findings and author guidance to your provider.'}</p>
      <dl className="background-plan-limits">
        <div><dt>Requests</dt><dd>{plan.steps.length} expected · {plan.maxCalls} maximum with retries</dd></div>
        <div><dt>Token allowances</dt><dd>Up to ~{number(plan.input)} input · {number(plan.output)} output</dd></div>
        {plan.selectedCoverage && <div><dt>Selected scope</dt><dd>{coverageLabel(plan.selectedCoverage)} in the original collection</dd></div>}
      </dl>
      {!!plan.remaining && <p>Another batch will need your approval after this one.</p>}
      {plan.priorModel && <p>Saved readings came from {plan.priorModel}.</p>}
      {!!previousJob?.pending && <p className="warning">{previousJob.pending} {previousJob.pending === 1 ? 'request may' : 'requests may'} already have been charged. Unfinished results were not saved.</p>}
      {!openings && <>
        {plan.selectedCoverage && plan.selectedCoverage.count < plan.selectedCoverage.total && <p className="warning">The selected reading leaves some original passages out.</p>}
        <CoverageDetails coverage={plan.expectedCoverage} manifest={manifest} planned />
        <details className="card background-section"><summary>Steps in this batch</summary>
          <p>{plan.readings} readings · {plan.reductions} consolidations · {plan.steps.some(step => step.kind === 'adapt') ? 1 : 0} preparations</p></details>
      </>}
      <p className="muted">Charges depend on your provider and model. Actual token counts can differ.</p>
      {issue && <p className="warning" role="status">{issue}</p>}
      {errorNotice}
    </BackgroundSheet>;
  }
  if (!manifest) return <BackgroundSheet title="Original material" topic={0} close={close}>{errorNotice ?? <p>Reimport the original files from Add background.</p>}</BackgroundSheet>;
  const setupTitle = recommendations ? 'Recommended reading' : previousJob && !previousJob.finished ? 'Continue reading' : 'Let Coauthor read your material';
  return <BackgroundSheet title={setupTitle} topic={2} className="source-dialog" close={close} actions={<div className="actions">
    <button type="button" onClick={close}>Back</button>
    {coverage && coverage.count > 0 && <button type="button" className="outline" disabled={invalid}
      onClick={() => reviewPlan(true)}>Prepare using saved reading</button>}
    <button type="button" className="primary" disabled={readDisabled} onClick={() => reviewPlan(false)}>
      {waiting ? 'Preparing plan…' : recommendations ? 'Review close-reading plan' : 'Review reading plan'}</button>
  </div>}>
    <div className="card"><strong>{manifest.label}</strong><p>{documentsLabel(manifest.documents.length)} · ~{number(Math.ceil(manifest.bytes / 4))} tokens · saved on this device</p></div>
    {coverage && manifest.evidence && <CoverageDetails coverage={coverage} manifest={manifest} />}
    {previousJob && !previousJob.finished && <p role="status">Reading paused or interrupted. Completed passages are saved. Confirm a plan to continue.</p>}
    {candidate && <button type="button" className="outline" onClick={() => setView('review')}>{candidateCurrent ? 'Review background' : 'View earlier proposal'}</button>}
    <details className="card background-section">
      <summary>{adaptationModes[options.mode].label} · change story direction</summary>
      <label>How would you like to use it?<select value={options.mode} disabled={waiting || !!session.sourcePreparationIssue}
        onChange={event => {
          const mode = event.target.value as AdaptationMode;
          update({ mode, intent: mode === 'custom' ? customIntent : presetIntent, readingOverrides: undefined });
        }}>
        {Object.entries(adaptationModes).map(([key, mode]) => <option value={key} key={key}>
          {key === 'reference' ? 'Use as reference' : key === 'custom' ? 'Or something else…' : mode.label}</option>)}
      </select></label>
      <p>{adaptationModes[options.mode].description}</p>
      <label>{options.mode === 'custom' ? 'How would you like to use this material?' : 'Your intended story (optional)'}<textarea value={options.intent}
        maxLength={4000} required={options.mode === 'custom'} readOnly={waiting || !!session.sourcePreparationIssue}
        onChange={event => {
          (options.mode === 'custom' ? setCustomIntent : setPresetIntent)(event.target.value);
          update({ intent: event.target.value, readingOverrides: undefined });
        }} /></label>
    </details>
    {options.intent && <blockquote className="card passage-text">{options.intent}</blockquote>}
    {usesOpeningSurvey(options) && <fieldset className="background-review-fields" disabled={waiting || !!session.sourcePreparationIssue}>
      <ReadingRecommendations manifest={manifest} options={options} update={update} />
    </fieldset>}
    <details className="card background-section"><summary>Advanced reading options</summary>
      <label>Reading strategy<select value={options.strategy} disabled={waiting || !!session.sourcePreparationIssue}
        onChange={event => update({ strategy: event.target.value as ReadingStrategy })}>
        <option value="automatic">Automatic (recommended)</option><option value="comprehensive">Comprehensive</option><option value="quick">Quick sampled reading</option>
      </select></label>
      <p>{options.strategy === 'quick' ? 'Quick reads selected portions and can miss important details or plot events.' :
        options.strategy === 'comprehensive' ? 'Comprehensive reads every selected passage.' :
          options.mode === 'continue' ? 'Automatic reads the selected scope directly for Continue the story.' :
            'Automatic recommends a reading scope after reviewing document openings.'}</p>
      {manifest.documents.length > 1 && <details><summary>Source documents</summary>
        {manifest.documents.map((part, index) => <label className="check" key={part.id}>
          <input type="checkbox" disabled={waiting || !!session.sourcePreparationIssue} checked={!options.documents || options.documents.includes(index)}
            onChange={event => {
              const selected = options.documents ?? manifest.documents.map((_, position) => position);
              const documents = event.target.checked ? [...selected, index].sort((a, b) => a - b) : selected.filter(position => position !== index);
              update({ documents: documents.length === manifest.documents.length ? undefined : documents });
            }} /> {part.path ?? part.title}
        </label>)}
      </details>}
    </details>
    {issue && <p className="warning" role="status">{issue}</p>}
    {errorNotice}
  </BackgroundSheet>;
}
