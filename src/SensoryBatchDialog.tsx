import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { id, type Source } from './domain';
import { sketchKinds, sketchLabel, sketchLevels, sketchRequestCount, sketchRowProblem, sketchTitle, sketchWording, type SketchRow } from './sensoryBatch';
import type { Session } from './session';
import { retainedSketchReply } from './storySketch';
import { Dialog } from './ui';

type Preview = ReturnType<Session['previewSensoryBatch']>;
type Outcome = Awaited<ReturnType<Session['runSensoryBatch']>>;
type Answer = NonNullable<Awaited<ReturnType<NonNullable<Outcome['recover']>>>>;
type Result = { row: SketchRow; answer: Answer; title: string; text: string; selected: boolean; operation: string; receiptId?: string };
type Phase = 'list' | 'preview' | 'running' | 'results' | 'another';

const blank = { name: '', kind: 'person', level: 'brief', focus: '' } satisfies Omit<SketchRow, 'id'>;
const newRow = (row: Omit<SketchRow, 'id'>): SketchRow => ({ ...row, id: id() });
const caps = (value: string) => value[0].toUpperCase() + value.slice(1);
const total = (rows: readonly SketchRow[], count = sketchRequestCount(rows)) =>
  `${rows.length} ${rows.length === 1 ? 'sketch' : 'sketches'} · ${count} ${count === 1 ? 'request' : 'requests'}`;

function Category({ value, change }: { value: SketchRow['kind']; change: (kind: SketchRow['kind']) => void }) {
  return <label>Category<select value={value} onChange={event => change(event.target.value as SketchRow['kind'])}>
    {sketchKinds.map(kind => <option key={kind} value={kind}>{caps(kind)}</option>)}
  </select></label>;
}

function Level({ value, change }: { value: SketchRow['level']; change: (level: SketchRow['level']) => void }) {
  return <label>Level<select value={value} onChange={event => change(event.target.value as SketchRow['level'])}>
    {sketchLevels.map(level => <option key={level} value={level}>{caps(level)}</option>)}
  </select></label>;
}

function SketchFields({ row, change, more, remove }: {
  row: SketchRow; change: (patch: Partial<SketchRow>) => void; more?: () => void; remove?: () => void;
}) {
  return <fieldset className="sensory-row">
    <legend>{row.name || 'New sketch'}</legend>
    <div className="sensory-fields">
      <Category value={row.kind} change={kind => change({ kind })} />
      <label>Name<input value={row.name} maxLength={100} onChange={event => change({ name: event.target.value })} /></label>
      <Level value={row.level} change={level => change({ level })} />
    </div>
    <label>Focus (optional)<input id={`sensory-focus-${row.id}`} value={row.focus} maxLength={32_000}
      onChange={event => change({ focus: event.target.value })} /></label>
    {more && remove && <div className="actions">
      <button type="button" aria-label={`Add another sketch for ${row.name || 'this subject'}`} onClick={more}>+</button>
      <button type="button" aria-label={`Remove sketch for ${row.name || 'this subject'}`} onClick={remove}>Remove</button>
    </div>}
    {sketchRowProblem(row) && <p className="warning">{sketchRowProblem(row)}</p>}
  </fieldset>;
}

export function SensoryBatchDialog({ source, session, open, close, done }: {
  source: Source; session: Session; open: boolean; close: () => void; done: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('list');
  const [rows, setRows] = useState<SketchRow[]>([]);
  const [focus, setFocus] = useState('');
  const [add, setAdd] = useState({ ...blank } as Omit<SketchRow, 'id'>);
  const [picked, setPicked] = useState<string[]>([]);
  const [another, setAnother] = useState<SketchRow>();
  const [preview, setPreview] = useState<Preview>();
  const [results, setResults] = useState<Result[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [progress, setProgress] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [problem, setProblem] = useState('');
  const [recover, setRecover] = useState<Outcome['recover']>();
  const [stopping, setStopping] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const operation = useRef<AbortController>(undefined);
  const stop = useRef(false);
  const pendingSave = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const phaseTitle = useRef<HTMLSpanElement>(null);

  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!open) operation.current?.abort();
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    if (body.current) body.current.scrollTop = 0;
    phaseTitle.current?.focus({ preventScroll: true });
  }, [open, phase]);

  if (!open) return null;
  const outstanding = rows.filter(row => !results.some(result => result.row.id === row.id));
  const editableRows = phase === 'another' && another ? [another] : outstanding;
  const reviewResults = results.map(result => {
    // Removing or editing a Background part leaves its receipt. Undo removes the receipt too.
    const receipt = source.receipts.find(item => item.id === result.receiptId);
    const part = receipt && source.background?.find(item => item.id === receipt.object);
    const stale = !receipt && !retainedSketchReply(source, result.answer.reply, result.answer.author);
    return { result, receipt, part, stale };
  });
  const chosen = reviewResults.filter(({ result, receipt, stale }) => result.selected && !receipt && !stale).map(({ result }) => result);
  const savedCount = reviewResults.filter(({ part }) => part).length;
  const staleCount = reviewResults.filter(({ stale }) => stale).length;
  const connectionIssue = phase === 'preview' ? session.aiConnectionIssue : '';
  const pasted = add.name.split(/[\r\n\u2028\u2029]+/u).map(name => name.trim()).filter(Boolean);
  const invalidPaste = pasted.some(name => name.length > 100);
  const pendingNames = pasted.length > 0 || picked.length > 0;
  const title = phase === 'results' ? 'Review sketches' : phase === 'preview' ? 'Review requests' :
    phase === 'running' ? 'Sketching several subjects' : phase === 'another' ? 'Another sketch' : 'Sketch several';

  function receive(answer: Answer) {
    setAnswers(previous => [...previous, answer]);
    setResults(previous => [...previous, ...answer.passages.map(({ row, text }) => ({
      row, answer, title: sketchTitle(row), text, selected: false, operation: id(),
    }))]);
  }

  function stopAfterThis() {
    stop.current = true;
    setStopping(true);
  }

  function dismiss() {
    if (operation.current) { stopAfterThis(); return; }
    if (pendingSave.current) return;
    if (another) { setAnother(undefined); setPhase('results'); }
    if (phase === 'preview') setPhase(another || answers.length ? 'results' : 'list');
    setConfirmNew(false);
    close();
  }

  function review(planRows: SketchRow[] = editableRows, planFocus = focus) {
    setProblem('');
    try {
      const next = session.previewSensoryBatch(source.id, planRows, planFocus, answers.flatMap(answer => [answer.author.id, answer.reply.id]));
      if (!next.jobs.length) return;
      setPreview(next);
      setPhase('preview');
    } catch (error) { setProblem((error as Error).message); }
  }

  async function run() {
    if (!preview || operation.current || session.sensoryBatchBlocked) return;
    const running = new AbortController();
    operation.current = running;
    stop.current = false;
    setStopping(false);
    setAttempts(0);
    setProblem('');
    setProgress('Preparing the first request…');
    setPhase('running');
    if (another) {
      setRows(previous => [...previous, another]);
      setAnother(undefined);
    }
    try {
      const outcome = await session.runSensoryBatch(preview, ({ index, attempted, job, answer }) => {
        setProgress(`Request ${index} of ${preview.jobs.length} · ${job.rows.map(row => row.name).join(', ')}`);
        if (attempted) setAttempts(index);
        if (answer) receive(answer);
      }, () => stop.current, running.signal);
      setProblem(outcome.problem ?? '');
      setRecover(() => outcome.recover);
    } finally {
      operation.current = undefined;
      setPhase('results');
    }
  }

  function fresh() {
    setRows([]); setResults([]); setAnswers([]); setPicked([]); setAdd({ ...blank });
    setFocus(''); setAnother(undefined); setPreview(undefined); setProblem(''); setRecover(undefined); setConfirmNew(false);
    setPhase('list');
  }

  function changeResult(row: string, patch: Partial<Result>) {
    setResults(previous => previous.map(result => result.row.id === row ? { ...result, ...patch } : result));
  }

  async function save() {
    if (pendingSave.current || !chosen.length) return;
    pendingSave.current = true;
    setSaving(true);
    setProblem('');
    try {
      const saved = await session.saveSketches(source.id, chosen.map(({ answer, title, text, operation: id }) =>
        ({ id, author: answer.author, reply: answer.reply, title, text })));
      if (saved) {
        const completed = new Map(chosen.map(result => [result,
          { ...result, selected: false, receiptId: result.operation, operation: id() }]));
        setResults(previous => previous.map(result => completed.get(result) ?? result));
      } else setProblem('The selection could not be saved. Your edits are still here.');
    } finally { pendingSave.current = false; setSaving(false); }
  }

  function addNames() {
    if (!pasted.length || invalidPaste) return;
    setRows(previous => [...previous, ...pasted.map(name => newRow({ ...add, name }))]);
    setAdd({ ...add, name: '' });
  }

  const names = phase === 'list' ? session.characterSuggestions(source) : [];
  const prior = new Map((source.background ?? []).map(part => [sketchWording(part.text), part.title]));
  const matches = new Map<string, string>();
  for (const { result, receipt, stale } of reviewResults) {
    if (receipt || stale) continue;
    const key = sketchWording(result.text);
    const match = prior.get(key);
    if (match) matches.set(result.row.id, match);
    else if (key && result.selected) prior.set(key, result.title.trim() || result.row.name);
  }
  return <Dialog title={title} heading={<span tabIndex={-1} ref={phaseTitle}>{title}</span>} close={dismiss} className="preparation-sheet sensory-batch">
    <div className="preparation-body sensory-body" ref={body}>
      {session.snapshot.drafts.brainstorm && <p className="muted">Your discussion draft will stay separate and unsent.</p>}
      {problem && <p role="alert" className="warning">{problem}</p>}
      {phase === 'list' && <>
        {names.length > 0 && <details>
          <summary>Suggested people</summary>
          {names.map(({ name, label, quote }, index) => {
            const key = `${label}/${name}/${index}`;
            return <div key={key} className="sensory-suggestion">
              <label className="check"><input type="checkbox" checked={picked.includes(key)}
                onChange={event => setPicked(event.target.checked ? [...picked, key] : picked.filter(item => item !== key))} />{name} · {label}</label>
              {quote && <details><summary>Evidence for {name}</summary><blockquote>{quote}</blockquote></details>}
            </div>;
          })}
          <button type="button" disabled={!picked.length} onClick={() => {
            setRows(previous => [...previous, ...names.flatMap(({ name, label }, index) => picked.includes(`${label}/${name}/${index}`)
              ? [newRow({ ...blank, name })] : [])]);
            setPicked([]);
          }}>Add selected people</button>
        </details>}
        <fieldset className="sensory-row"><legend>Add subjects</legend>
          <div className="sensory-fields"><Category value={add.kind} change={kind => setAdd({ ...add, kind })} />
            <Level value={add.level} change={level => setAdd({ ...add, level })} /></div>
          <label>Names (one per line)<textarea rows={3} value={add.name} onChange={event => setAdd({ ...add, name: event.target.value })} /></label>
          {invalidPaste &&
            <p className="warning">Shorten each name to 100 characters.</p>}
          <button type="button" onClick={addNames} disabled={!pasted.length || invalidPaste}>Add to list</button>
          <button type="button" className="outline" onClick={() => {
            const row = newRow({ ...add, name: '' });
            setRows([...rows, row]);
            requestAnimationFrame(() => document.getElementById(`sensory-focus-${row.id}`)?.closest('fieldset')?.querySelector('input')?.focus());
          }}>Add a row</button>
        </fieldset>
        {outstanding.map(row => <SketchFields key={row.id} row={row}
          change={patch => setRows(rows.map(item => item.id === row.id ? { ...item, ...patch } : item))}
          more={() => {
            const copy = newRow({ ...row, focus: '' });
            setRows(rows.flatMap(item => item.id === row.id ? [item, copy] : [item]));
            requestAnimationFrame(() => document.getElementById(`sensory-focus-${copy.id}`)?.focus());
          }} remove={() => setRows(rows.filter(item => item.id !== row.id))} />)}
      </>}
      {phase === 'another' && another && <SketchFields row={another} change={patch => setAnother({ ...another, ...patch })} />}
      {(phase === 'list' || phase === 'another') &&
        <label>Shared focus (optional)<textarea rows={2} maxLength={32_000} value={focus} readOnly={phase === 'another'}
          placeholder="What would a regular notice after closing?"
          onChange={event => setFocus(event.target.value)} /></label>}
      {phase === 'preview' && preview && <>
        <p>Requests run one at a time from the same starting context.</p>
        <p>Model · {preview.model.id}<br /><small>
          About {preview.jobs.reduce((sum, job) => sum + job.estimatedInput, 0).toLocaleString()} input tokens across these requests
        </small></p>
        {connectionIssue && <p role="status" className="warning">{connectionIssue}</p>}
        {focus.trim() && <p className="sensory-prose">Shared focus · {focus.trim()}</p>}
        <ol className="sensory-requests">{preview.jobs.map(job => <li key={job.author.id}>
          <details><summary>{caps(job.level)} · {job.rows.map(sketchLabel).join(', ')}</summary><p className="sensory-prose">{job.question}</p></details>
        </li>)}</ol>
      </>}
      {phase === 'running' && <p role="status">{progress}{stopping ? ' · Stopping after this request' : ''}</p>}
      {(phase === 'running' || phase === 'results') && <>
        <p>{staleCount ? `${results.length - staleCount} available · ${staleCount} out of date` : `${results.length} received`}
          {' · '}{savedCount} saved{preview ? ` · ${attempts} of ${preview.jobs.length} requests attempted this run` : ''}</p>
        {outstanding.length > 0 && <details><summary>{outstanding.length} outstanding</summary>
          <ul>{outstanding.map(row => <li key={row.id}>{sketchLabel(row)}</li>)}</ul>
        </details>}
        {recover && <div className="actions">
          <button type="button" disabled={saving} onClick={async () => {
            if (pendingSave.current) return;
            pendingSave.current = true;
            setSaving(true);
            try {
              const answer = await recover();
              if (answer) { receive(answer); setRecover(undefined); setProblem(''); }
              else setProblem('Could not retain this reply. Check the current discussion before continuing.');
            } finally { pendingSave.current = false; setSaving(false); }
          }}>Retry saving reply</button>
          <button type="button" disabled={saving} onClick={() => setRecover(undefined)}>Discard unsaved reply</button>
        </div>}
        {answers.map(answer => <details key={answer.reply.id}>
          <summary>Original reply · {answer.job.rows.map(sketchLabel).join(', ')}{answer.unmatched ? ' · Unassigned text' : ''}</summary>
          <p className="sensory-prose">{answer.reply.text}</p>
        </details>)}
        {reviewResults.map(({ result, receipt, part, stale }) => {
          const { row } = result;
          const edited = part && part.revision !== receipt?.backgroundUndo?.revision;
          return <fieldset className="sensory-row" key={row.id} disabled={phase === 'running' || saving}>
            <legend>{sketchLabel(row)} · {caps(row.level)}</legend>
            {receipt ? <><p>{part ? edited ? 'Edited in Background' : 'Saved to Background' : 'Removed from Background'}</p>
              <p className="sensory-prose">{part?.text ?? result.text}</p>
              {part && <button type="button" disabled={session.readOnly || edited}
                onClick={async () => {
                  if (pendingSave.current) return;
                  pendingSave.current = true;
                  setSaving(true);
                  try {
                    await session.undo(receipt);
                  } finally { pendingSave.current = false; setSaving(false); }
                }}>Undo Background save</button>}</> : <>
              {stale ? <p role="status" className="warning">This discussion exchange changed or was removed. You can copy this draft. Review any replacement in the discussion before saving it.</p>
                : <label className="check"><input type="checkbox" checked={result.selected}
                  onChange={event => changeResult(row.id, { selected: event.target.checked })} />Select for saving</label>}
              <label>Passage title<input maxLength={120} value={result.title} readOnly={stale}
                onChange={event => changeResult(row.id, { title: event.target.value })} /></label>
              <label>Passage<textarea rows={3} maxLength={24_000} value={result.text} readOnly={stale}
                onChange={event => changeResult(row.id, { text: event.target.value })} /></label>
              {!stale && result.text.length > 24_000 && <p className="warning">Shorten this passage to 24,000 characters before saving.</p>}
              {matches.has(row.id) && <p className="warning" role="status">This wording matches “{matches.get(row.id)}”. Edit it or select it to save another copy.</p>}
            </>}
            <button type="button" className="outline" disabled={session.sensoryBatchBlocked || !!recover} onClick={() => {
              setAnother(newRow({ ...row, focus: '' }));
              setProblem('');
              setPhase('another');
            }}>Another sketch for {row.name}</button>
          </fieldset>;
        })}
        {confirmNew && <p role="alert">Starting a new batch clears this review, including pending requests and unsaved edits.</p>}
      </>}
    </div>
    <footer className="preparation-footer sensory-footer">
      {phase === 'list' || phase === 'another' ? <>
        <div role="status">{total(editableRows)}{phase === 'list' && pendingNames ? ' · Add or clear the pending names to review.' : ''}</div>
        <div className="actions">
          {(another || answers.length > 0 || rows.length > 0 && preview) && <button type="button" onClick={() => {
            setAnother(undefined); setProblem(''); setPhase('results');
          }}>{another ? 'Cancel' : 'Back to sketches'}</button>}
          <button type="button" className="primary" disabled={!editableRows.length || editableRows.some(sketchRowProblem) ||
            (!another && pendingNames) || session.sensoryBatchBlocked} onClick={() => review()}>Review requests</button>
        </div>
      </> : phase === 'preview' && preview ? <>
        <div role="status">{total(preview.jobs.flatMap(job => job.rows), preview.jobs.length)}</div>
        <div className="actions">
          <button type="button" onClick={() => setPhase(another ? 'another' : 'list')}>Back</button>
          <button type="button" className="primary" disabled={!!connectionIssue || session.sensoryBatchBlocked}
            onClick={() => void run()}>Run {preview.jobs.length} {preview.jobs.length === 1 ? 'request' : 'requests'}</button>
        </div>
      </> : phase === 'running' ? <button type="button" disabled={stopping} onClick={stopAfterThis}>Stop after this</button> : <>
        {confirmNew ? <div className="actions">
          <button type="button" onClick={() => setConfirmNew(false)}>Keep review</button>
          <button type="button" onClick={fresh}>Clear and start new</button>
        </div> : <>
          {chosen.length > 0 && <button type="button" className="primary" disabled={saving || session.readOnly ||
            chosen.some(result => !result.title.trim() || !result.text.trim() || result.text.length > 24_000)}
            onClick={() => void save()}>Save selected ({chosen.length})</button>}
          <div className="actions">
            <button type="button" onClick={done} disabled={saving}>Done</button>
            {outstanding.length > 0 && <button type="button" onClick={() => review(outstanding, focus)}
              disabled={session.sensoryBatchBlocked || saving || !!recover || pendingNames}>Review remaining</button>}
            <button type="button" onClick={() => setPhase('list')} disabled={saving || !!recover}>Edit list</button>
            <button type="button" disabled={saving} onClick={() => {
              if (outstanding.length || recover || reviewResults.some(({ receipt }) => !receipt)) setConfirmNew(true);
              else fresh();
            }}>New batch…</button>
          </div>
        </>}
      </>}
    </footer>
  </Dialog>;
}
