import { useEffect, useId, useRef, useState } from 'react';
import { same, type Source } from './domain';
import { ideaTimingStatus, sceneAt } from './ideaTiming';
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
  const [choices, setChoices] = useState<SceneSelection[]>(proposals.map(({ id, position, title }) => ({ id, position, title })));
  const [includes, setIncludes] = useState(() => new Set(proposals.map(cut => cut.id)));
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
  }, [busy, pending, editing]);
  const selected = choices.filter(choice => includes.has(choice.id));
  const problem = sceneReviewProblem(source, derived, group, selected);
  const stale = !same(basis, sceneReviewBasis(source, derived, group));
  const retained = scenes.ranges.filter(range => source.sceneMarks?.some(mark => mark.group === group.id && mark.id === range.id && !mark.removed));
  const undo = session.canUndoSceneGroup(group.id);
  const late = proposals[0]?.late;
  const alertElapsed = selected.length > 1 && source.ideas.some(idea => {
    const schedule = idea.timing;
    if (idea.state !== 'later' || schedule?.kind !== 'next-scene' || !schedule.scheduledAt || idea.activation?.firstUsed ||
        ideaTimingStatus(idea, source, derived).state === 'review') return false;
    const origin = sceneAt(scenes, schedule.scheduledAt);
    return origin && selected.filter(choice => sceneAt(scenes, choice.position) === origin &&
      scenes.compare(choice.position, schedule.scheduledAt!) > 0).length > 1;
  });
  const update = (id: string, patch: Partial<SceneSelection>) =>
    setChoices(value => value.map(choice => choice.id === id ? { ...choice, ...patch } : choice));
  async function save(selection: SceneSelection[]) {
    setBusy(true);
    setError('');
    try {
      const issue = await session.reviewSceneGroup(group, basis, selection);
      if (issue) setError(issue);
      else { focusAfterSave.current = true; edit(false); }
    } finally { setBusy(false); }
  }
  async function undoReview() {
    setBusy(true);
    try {
      if (await session.undoScene()) {
        setBasis(sceneReviewBasis(session.snapshot.source!, session.snapshot.derived, group));
        focusAfterSave.current = true;
      } else setError('Couldn’t undo these changes. Review the current situations.');
    } finally { setBusy(false); }
  }
  if (!pending && !retained.length && !undo) return null;
  return <aside ref={card} id={`situation-review-${group.id}`} tabIndex={-1}
    className="card scene-change-card situation-review" aria-labelledby={`${prefix}-heading`}>
    <div className="situation-review-heading"><strong aria-live="polite" id={`${prefix}-heading`}>{pending ? late ? 'Review earlier situation changes' : 'Review situation changes'
      : retained.length ? 'Changes confirmed' : 'Changes dismissed'}</strong>
      {pending && <small role="status">{selected.length} of {choices.length} selected</small>}
    </div>
    {pending && <>
      <p className="muted">{late && `Turn ${turn} · `}{proposals.length} suggestions. Nothing changes until you confirm. You can keep writing.</p>
      {choices.slice(0, expanded || editing ? choices.length : 3).map((choice, index) => {
        const span = scenes.surfaces[scenes.locate(choice.position) ?? -1];
        const passage = span?.text.slice(choice.position.at, choice.position.at + 100).trim();
        const label = choice.title || `Change ${index + 1}`;
        return <div key={choice.id} className="situation-choice">
          <input type="checkbox" id={`${prefix}-${index}`} checked={includes.has(choice.id)} disabled={busy || session.readOnly}
            onChange={event => {
              const checked = event.target.checked;
              setIncludes(value => {
                const next = new Set(value);
                if (checked) next.add(choice.id);
                else next.delete(choice.id);
                return next;
              });
            }} />
          <div className="situation-choice-copy">
            <label htmlFor={`${prefix}-${index}`}><strong>{label}</strong><small>{passage}{span && span.end > choice.position.at + 100 ? '…' : ''}</small></label>
            {editing && <div className="form-stack">
              <label>Title <input data-adjust-title value={choice.title ?? ''} maxLength={100}
                onChange={event => update(choice.id, { title: event.target.value })} /></label>
              <ScenePositionEditor scenes={scenes} position={choice.position} setPosition={position => update(choice.id, { position })}
                valid={position => !sceneReviewProblem(source, derived, group, [{ ...choice, position }])} />
            </div>}
          </div>
          <button type="button" data-scene-jump={choice.id + '-proposal'} disabled={!span || choice.position.at >= span.end}
            onClick={event => jump(choice.position, event.currentTarget)}>View</button>
        </div>;
      })}
      <div className="actions">
        {choices.length > 3 && !editing && <button type="button" aria-expanded={expanded}
          onClick={() => expand(!expanded)}>{expanded ? 'Show first 3' : `Show all ${choices.length}`}</button>}
      </div>
      {alertElapsed && <p>The first situation will already be over. Review its waiting ideas afterward.</p>}
      {(error || (stale ? 'This passage changed. Reopen the suggestions to review them.' : problem)) &&
        <p role="alert">{error || (stale ? 'This passage changed. Reopen the suggestions to review them.' : problem)}</p>}
      <div className="actions">
        {!editing && <button type="button" className="primary" disabled={busy || session.readOnly || stale || Boolean(problem) || !selected.length}
          onClick={() => void save(selected)}>{`Confirm ${selected.length} change${selected.length === 1 ? '' : 's'}`}</button>}
        <button type="button" data-review-focus disabled={busy || session.readOnly} onClick={() => {
          edit(!editing);
          if (!editing) requestAnimationFrame(() => card.current?.querySelector<HTMLInputElement>('[data-adjust-title]')?.focus());
        }}>{editing ? 'Done editing' : 'Adjust'}</button>
        <button type="button" disabled={busy || session.readOnly || stale} onClick={() => void save([])}>Dismiss all</button>
        {stale && <button type="button" disabled={busy || session.readOnly} onClick={() => {
          setBasis(sceneReviewBasis(source, derived, group));
          setIncludes(value => new Set(choices.filter(choice => value.has(choice.id) &&
            !sceneReviewProblem(source, derived, group, [choice])).map(choice => choice.id)));
          setError('');
        }}>Reopen suggestions</button>}
      </div>
    </>}
    {!pending && <>
      {retained.length > 0 && <div className="actions">{retained.map(range => <button type="button" key={range.id}
        data-scene-jump={range.id + '-confirmed'} onClick={event => jump(range.position, event.currentTarget)}>{range.title}</button>)}</div>}
      {undo && <button type="button" data-review-focus disabled={busy || session.readOnly} onClick={() => void undoReview()}>Undo</button>}
      {error && <p role="alert">{error}</p>}
    </>}
  </aside>;
}
