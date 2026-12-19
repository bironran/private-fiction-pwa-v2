import { useEffect, useId, useRef, useState } from 'react';
import { same, type Source } from './domain';
import { ScenePositionEditor } from './SceneEditor';
import { resolveScenes, sceneReviewBasis, sceneReviewProblem, type SceneObservation, type ScenePosition, type SceneSelection } from './scenes';
import type { Session } from './session';

export function SituationReview({ group, pending, source, session, jump }: {
  group: SceneObservation; pending: boolean; source: Source; session: Session;
  jump: (position: ScenePosition, trigger: HTMLElement) => void;
}) {
  const proposals = group.proposals!;
  const { derived } = session.snapshot;
  const scenes = resolveScenes(source, derived);
  const turn = source.turns.findIndex(item => item.version === group.version) + 1;
  const prefix = useId();
  const [choices, setChoices] = useState<SceneSelection[]>(proposals);
  const [selectedId, setSelectedId] = useState<string>();
  const [basis, setBasis] = useState(() => sceneReviewBasis(source, derived, group));
  const [expanded, expand] = useState(false);
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const card = useRef<HTMLElement>(null);
  const focusAfterSave = useRef(false);
  useEffect(() => {
    if (!focusAfterSave.current || busy) return;
    focusAfterSave.current = false;
    card.current?.querySelector<HTMLElement>('[data-review-focus]')?.focus({ preventScroll: true });
  }, [busy, pending]);
  const selected = choices.find(choice => choice.id === selectedId);
  const problem = sceneReviewProblem(source, derived, group, selected);
  const stale = !same(basis, sceneReviewBasis(source, derived, group));
  const retained = scenes.ranges.find(range => source.sceneMarks?.some(mark => mark.group === group.id && mark.id === range.id && !mark.removed));
  const undo = session.canUndoSceneGroup(group.id);
  const late = proposals[0]?.late;
  const update = (id: string, patch: Partial<SceneSelection>) =>
    setChoices(value => value.map(choice => choice.id === id ? { ...choice, ...patch } : choice));
  async function save(selection?: SceneSelection) {
    setBusy(true);
    setError('');
    try {
      const issue = await session.reviewSceneGroup(group, basis, selection);
      if (issue) setError(issue);
      else { focusAfterSave.current = true; edit(false); setSelectedId(undefined); }
    } finally { setBusy(false); }
  }
  async function undoReview() {
    setBusy(true);
    try {
      if (await session.undoScene()) {
        setBasis(sceneReviewBasis(session.snapshot.source!, session.snapshot.derived, group));
        setChoices(proposals);
        focusAfterSave.current = true;
      } else setError('Couldn’t undo the review. Check the current situations.');
    } finally { setBusy(false); }
  }
  if (!pending && !retained && !undo) return null;
  return <aside ref={card} id={`situation-review-${group.id}`} tabIndex={-1}
    className="card scene-change-card situation-review" aria-labelledby={`${prefix}-heading`}>
    <div className="situation-review-heading"><strong aria-live="polite" id={`${prefix}-heading`}>{pending ? late ? 'Review earlier situation changes' : 'Review situation changes'
      : retained ? 'Change confirmed' : 'Changes dismissed'}</strong>
    </div>
    {pending && <>
      <p className="muted">{late && `Turn ${turn}. `}You can keep writing while you review.</p>
      <fieldset className="situation-options">
        <legend>Which situation change should be kept?</legend>
        {choices.slice(0, expanded ? choices.length : 3).map((choice, index) => {
          const span = scenes.surfaces[scenes.locate(choice.position) ?? -1];
          const passage = span?.text.slice(choice.position.at, choice.position.at + 100).trim();
          const label = choice.title || `Change ${index + 1}`;
          return <div key={choice.id} className="situation-choice">
            <input type="radio" name={prefix} id={`${prefix}-${index}`} checked={selectedId === choice.id} disabled={busy || session.readOnly}
              onChange={() => { setSelectedId(choice.id); setError(''); edit(false); }} />
            <div className="situation-choice-copy">
              <label htmlFor={`${prefix}-${index}`}><strong>{label}</strong><small>{passage}{span && span.end > choice.position.at + 100 ? '…' : ''}</small></label>
              {editing && selectedId === choice.id && <div className="form-stack">
                <label>Title <input data-adjust-title value={choice.title ?? ''} maxLength={100}
                  onChange={event => update(choice.id, { title: event.target.value })} /></label>
                <ScenePositionEditor scenes={scenes} position={choice.position} setPosition={position => update(choice.id, { position })}
                  valid={position => !sceneReviewProblem(source, derived, group, { ...choice, position })} />
              </div>}
            </div>
            <button type="button" data-scene-jump={choice.id + '-proposal'} disabled={!span || choice.position.at >= span.end}
              onClick={event => jump(choice.position, event.currentTarget)}>View</button>
          </div>;
        })}
        {choices.length > 3 && !editing && <div className="actions"><button type="button" aria-expanded={expanded}
          disabled={expanded && choices.slice(3).some(choice => choice.id === selectedId)}
          onClick={() => expand(!expanded)}>{expanded ? 'Show first 3' : `Show all ${choices.length}`}</button></div>}
      </fieldset>
      {(error || (stale ? 'This passage changed. Reopen the suggestions to review them.' : problem)) &&
        <p role="alert">{error || (stale ? 'This passage changed. Reopen the suggestions to review them.' : problem)}</p>}
      <div className="actions">
        {!editing && <button type="button" className="primary" disabled={busy || session.readOnly || stale || Boolean(problem) || !selected}
          onClick={() => void save(selected)}>Confirm change</button>}
        <button type="button" disabled={busy || session.readOnly || stale || !selected} onClick={() => {
          edit(!editing);
          if (!editing) requestAnimationFrame(() => card.current?.querySelector<HTMLInputElement>('[data-adjust-title]')?.focus());
        }}>{editing ? 'Done editing' : 'Adjust'}</button>
        <button type="button" data-review-focus disabled={busy || session.readOnly || stale} onClick={() => void save()}>Dismiss all</button>
        {stale && <button type="button" disabled={busy || session.readOnly} onClick={() => {
          setBasis(sceneReviewBasis(source, derived, group));
          if (problem) { setSelectedId(undefined); edit(false); }
          setError('');
        }}>Reopen suggestions</button>}
      </div>
    </>}
    {!pending && <>
      {retained && <div className="actions"><button type="button" data-scene-jump={retained.id + '-confirmed'}
        onClick={event => jump(retained.position, event.currentTarget)}>{retained.title}</button></div>}
      {undo && <button type="button" data-review-focus disabled={busy || session.readOnly} onClick={() => void undoReview()}>Undo</button>}
      {error && <p role="alert">{error}</p>}
    </>}
  </aside>;
}
