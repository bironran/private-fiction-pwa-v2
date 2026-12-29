import { useEffect, useRef, useState, type FormEvent } from 'react';
import { same, type Source } from './domain';
import { instructionTargets } from './instructionAnalysis';
import type { Session } from './session';
import { Dialog } from './ui';
import { longWritingInstructions, savedWritingInstructions, savedWritingPromptLabel } from './writingPrompts';

type Review = Awaited<ReturnType<Session['analyzeWritingInstructions']>>;

const coverage = (status: Review['foundation']) => ({
  included: 'Saved Foundation included.',
  omitted: 'Foundation omitted because it does not fit. The review covers your draft and saved writing settings.',
  empty: 'This story has no saved Foundation text.',
})[status];

export function WritingInstructionsDialog({ session, source, close }: { session: Session; source: Source; close: () => void }) {
  const [baseline] = useState(() => savedWritingInstructions(source.writingInstructions));
  const [draft, setDraft] = useState(baseline ?? '');
  const [undo, setUndo] = useState<string>();
  const [result, setResult] = useState<Review>();
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const request = useRef<AbortController | undefined>(undefined);
  const input = useRef<HTMLTextAreaElement>(null);
  const reviewPanel = useRef<HTMLElement>(null);
  const basis = useRef(session.instructionReviewBasis(source.id));

  function stopReview() {
    request.current?.abort();
    request.current = undefined;
    setAnalyzing(false);
    setResult(undefined);
  }

  useEffect(() => {
    const lock = () => {
      stopReview();
      setDraft('');
      setUndo(undefined);
      setError('');
      setStatus('');
    };
    const network = () => setOnline(navigator.onLine);
    const unsubscribe = session.subscribe(() => {
      const current = session.instructionReviewBasis(source.id);
      if (same(basis.current, current)) return;
      basis.current = current;
      if (!request.current) return;
      stopReview();
      setStatus('Saved review context changed. Analyze again to use the current settings and Foundation.');
    });
    session.lockSignal.addEventListener('abort', lock, { once: true });
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    return () => {
      unsubscribe();
      session.lockSignal.removeEventListener('abort', lock);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      request.current?.abort();
      request.current = undefined;
    };
  }, [session, source.id]);

  useEffect(() => {
    if (result) reviewPanel.current?.scrollIntoView({ block: 'start' });
  }, [result]);

  let preview: Review['foundation'] | undefined;
  let analysisIssue = '';
  if (!draft.trim()) analysisIssue = 'Enter instructions to analyze.';
  else if (!online) analysisIssue = 'Connect to the internet to analyze. You can still save locally.';
  else {
    try { preview = session.previewInstructionAnalysis(source.id, draft); }
    catch (error) { analysisIssue = (error as Error).message; }
  }

  const closeEditor = () => {
    if (saving) return;
    if (draft !== (baseline ?? '')) setDiscard(true);
    else close();
  };

  async function analyze() {
    if (analyzing || saving || analysisIssue) return;
    stopReview();
    const controller = new AbortController();
    request.current = controller;
    setAnalyzing(true);
    setError('');
    setStatus('Analyzing instructions…');
    try {
      const next = await session.analyzeWritingInstructions(source.id, draft, controller.signal);
      if (request.current !== controller) return;
      setResult(next);
      setStatus('Review ready.');
    } catch (error) {
      if (request.current !== controller || controller.signal.aborted) return;
      request.current = undefined;
      setStatus('');
      setError((error as Error).message);
    } finally {
      if (request.current === controller || !request.current) setAnalyzing(false);
    }
  }

  function changeDraft(value: string) {
    stopReview();
    setStatus('');
    setError('');
    setDraft(value);
    setUndo(undefined);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || session.readOnly) return;
    stopReview();
    setUndo(undefined);
    setStatus('');
    setError('');
    setSaving(true);
    try {
      await session.saveWritingInstructions(source.id, baseline, draft);
      if (!session.lockSignal.aborted) close();
    } catch (error) {
      if (!session.lockSignal.aborted) setError((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const advice = result?.advice;
  const suggestion = advice?.suggestion;
  return <>
    <Dialog title="Custom writing instructions" className="writing-instructions-dialog" close={closeEditor}>
      <form onSubmit={event => void save(event)}>
        <div className="writing-instructions-content">
          <label>Custom writing instructions
            <textarea ref={input} name="writing-instructions" data-dialog-focus rows={6} value={draft} disabled={saving} readOnly={session.readOnly}
              aria-describedby="writing-instructions-help" onChange={event => changeDraft(event.target.value)}
              placeholder="Keep the humor dry. Let people talk over each other when they’re nervous." />
          </label>
          <p className="muted" id="writing-instructions-help">Describe how you want the prose to read. For story facts use Foundation. For who writes whom use POV &amp; agency.</p>
          {longWritingInstructions(draft) && <p className="warning">Long instructions leave less room for story context. You can shorten them or keep them as written.</p>}
          <p className="muted">Uses your selected AI to review this draft, your writing settings and Foundation. Nothing changes automatically.</p>
          <p className="muted">Writing prompt is {savedWritingPromptLabel(session.snapshot.globals.settings)}. {preview && coverage(preview)}</p>
          <div className="actions">
            <button type="button" className="outline" disabled={Boolean(analysisIssue) || analyzing || saving} onClick={() => void analyze()}>Analyze instructions</button>
            {analyzing && <button type="button" onClick={() => { stopReview(); setStatus('Review cancelled.'); }}>Cancel analysis</button>}
            {undo !== undefined && <button type="button" onClick={() => { changeDraft(undo); input.current?.focus(); }}>Undo suggestion</button>}
          </div>
          {analysisIssue && <p className="muted">{analysisIssue}</p>}
          <p role="status">{status}</p>
          {advice && result && <section ref={reviewPanel} className="card writing-instructions-result" aria-label="Instructions review">
            <h3>{{ fit: 'Works as written', adjust: 'Suggested changes', clarify: 'Clarification needed' }[advice.verdict]}</h3>
            <p>{advice.summary}</p>
            {advice.question && <p>{advice.question}</p>}
            <p className="muted">{coverage(result.foundation)}</p>
            {advice.partial && <p className="muted">Some steps could not be matched to available controls.</p>}
            {advice.steps.length > 0 && <>
              <h4>Changes you can make in Private Fiction</h4>
              <ul>{advice.steps.map(({ target, action }, index) => <li key={index}>{target && <strong>{instructionTargets[target]}</strong>}<p>{action}</p></li>)}</ul>
            </>}
            {suggestion !== undefined && suggestion !== null && <div className="writing-instructions-comparison">
              <section><h4>Current draft</h4><pre>{draft || 'Empty draft'}</pre></section>
              <section><h4>Suggested text</h4><pre>{suggestion || 'Empty draft'}</pre></section>
            </div>}
            <div className="actions">
              {suggestion !== undefined && suggestion !== null && <button type="button" className="outline"
                onClick={() => {
                  changeDraft(suggestion);
                  setUndo(draft);
                  setStatus('Draft updated. Save to keep this change.');
                  input.current?.focus();
                }}>{suggestion === '' ? 'Clear draft' : 'Use suggestion'}</button>}
              <button type="button" onClick={() => { stopReview(); setStatus('Review dismissed.'); }}>Keep current instructions</button>
            </div>
          </section>}
          {error && <p className="warning" role="alert">{error}</p>}
        </div>
        <div className="actions writing-instructions-save">
          <button type="button" onClick={closeEditor} disabled={saving}>Cancel</button>
          <button type="submit" className="primary" disabled={saving || session.readOnly}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
    {discard && <Dialog title="Discard writing instructions draft?" close={() => setDiscard(false)}>
      <p>Your saved instructions will stay as they are.</p>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={() => setDiscard(false)}>Keep editing</button>
        <button type="button" className="outline" onClick={close}>Discard draft</button>
      </div>
    </Dialog>}
  </>;
}
