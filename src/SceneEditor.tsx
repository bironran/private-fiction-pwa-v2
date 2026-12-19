import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Source } from './domain';
import { candidateOffsets, resolveScenes, sceneExcerpt, sceneRoot, type PlannedScene, type SceneMark, type ScenePosition, type SceneReference, type ResolvedScenes } from './scenes';
import type { Session } from './session';
import { Dialog } from './ui';

export function SceneEditor({ session, source, mark, remove, rename, close }: {
  session: Session; source: Source; mark?: SceneMark; remove?: boolean; rename?: boolean; close: () => void;
}) {
  const scenes = resolveScenes(source, session.snapshot.derived);
  const root = mark?.id === sceneRoot;
  const [rootTitle] = useState(source.rootSceneTitle);
  const current = mark && scenes.find(mark.id);
  const index = current ? scenes.ranges.indexOf(current) : -1;
  const previous = index > 0 ? scenes.ranges[index - 1] : undefined;
  const next = index >= 0 ? scenes.ranges[index + 1] : undefined;
  const valid = (position: ScenePosition) => scenes.valid(position) &&
    (!previous || scenes.compare(previous.position, position) < 0) && (!next || scenes.compare(position, next.position) < 0);
  const turns = source.turns.flatMap((turn, number) => {
    const span = scenes.surfaces.find(span => span.position.version === turn.version && /\S/u.test(span.text));
    if (!span) return [];
    const position = { ...span.position, at: span.text.search(/\S/u) };
    return valid(position) ? [{ position, label: `Turn ${number + 1} · ${span.text.trim().slice(0, 68)}` }] : [];
  });
  const [position, setPosition] = useState(() => mark?.position ?? turns.at(-1)?.position ?? scenes.surfaces.flatMap(span =>
    candidateOffsets(span.text).map(at => ({ ...span.position, at })).filter(valid)).at(-1));
  const [title, setTitle] = useState(mark?.title ?? current?.baseTitle ?? '');
  const [removing, setRemoving] = useState(Boolean(remove));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const surface = position && scenes.surfaces[scenes.locate(position) ?? -1];
  const custom = position && !turns.some(turn => turn.position.version === position.version && turn.position.field === position.field && turn.position.at === position.at);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || session.readOnly || (!root && !removing && (!position || !valid(position)))) return;
    setSaving(true);
    setError('');
    try {
      const ok = await session.saveScene(removing ? undefined : position, title, mark, rootTitle);
      if (ok) close();
      else setError('The situation could not be saved. Reopen it to review the current range.');
    } finally { setSaving(false); }
  }
  return <Dialog title={root || rename ? 'Rename situation' : mark ? 'Edit situation' : 'Mark a change here'} close={close}>
    <form className="form-stack" onSubmit={save}>
      {mark && !root && !scenes.valid(mark.position) && <p>The passage changed. Choose a new start. {mark.preview}</p>}
      {removing ? <>
        <p>Merge these situations? Your writing will stay the same.</p>
        <p>The earlier name is kept. This situation’s summary and scheduled references may need review.</p>
      </> : <>
        <label>Name <input name="scene-title" data-dialog-focus maxLength={100} value={title} onChange={event => setTitle(event.target.value)} /></label>
        {!root && !rename && <>
          <label>Situation starts at <select name="scene-passage" value={custom ? 'custom' : position?.version ?? ''} onChange={event => {
            const turn = turns.find(turn => turn.position.version === event.target.value);
            if (turn) setPosition(turn.position);
          }}>
            {custom && <option value="custom">Partway through turn {source.turns.findIndex(turn => turn.version === position?.version) + 1}</option>}
            {!position && <option value="">Choose a turn</option>}
            {turns.map(turn => <option key={turn.position.version} value={turn.position.version}>{turn.label}</option>)}
          </select></label>
          <p>The selected passage begins the new situation. Moving the start changes which guidance applies.</p>
          {position && <ScenePositionEditor scenes={scenes} position={position} setPosition={setPosition} valid={valid} />}
          {position && surface && <p className="scene-preview">{surface.text.slice(Math.max(0, position.at - 100), position.at)}
            <strong> · Situation starts here · </strong>{surface.text.slice(position.at, position.at + 100)}</p>}
        </>}
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={saving || session.readOnly || (!root && !removing && (!position || !valid(position)))}>{removing ? 'Remove change' : 'Save changes'}</button>
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
        {mark && !root && !removing && !rename && <button type="button" disabled={saving || session.readOnly} onClick={() => setRemoving(true)}>Remove change…</button>}
      </div>
    </form>
  </Dialog>;
}

export function ScenePositionEditor({ scenes, position, setPosition, valid }: {
  scenes: ResolvedScenes; position: ScenePosition; setPosition: (position: ScenePosition) => void;
  valid: (position: ScenePosition) => boolean;
}) {
  const surface = scenes.surfaces[scenes.locate(position) ?? -1];
  const parts = scenes.surfaces.filter(span => span.position.version === position.version &&
    candidateOffsets(span.text).some(at => valid({ ...span.position, at })));
  const options = surface ? candidateOffsets(surface.text).filter(at => valid({ ...surface.position, at })) : [];
  return <details><summary>Start partway through a turn</summary>
    {parts.length > 1 && <label>Passage <select value={position.field} onChange={event => {
      const part = parts.find(span => span.position.field === event.target.value);
      const at = part && candidateOffsets(part.text).find(at => valid({ ...part.position, at }));
      if (part && at !== undefined) setPosition({ ...part.position, at });
    }}>{parts.map(part => <option key={part.position.field} value={part.position.field}>{part.position.field === 'input' ? 'Contribution' : 'Reply'}</option>)}</select></label>}
    <label>Start at <select name="scene-offset" value={options.includes(position.at) ? position.at : ''} onChange={event => {
      if (surface && event.target.value) setPosition({ ...surface.position, at: Number(event.target.value) });
    }}><option value="">Choose a paragraph or sentence</option>
      {options.map(at => <option key={at} value={at}>{surface?.text.slice(at, at + 88).trim()}</option>)}
    </select></label>
    {surface && <label>Or place the cursor at the first character of the new situation
      <textarea name="scene-position" readOnly value={surface.text} onSelect={event => setPosition({ ...surface.position, at: event.currentTarget.selectionStart })} />
    </label>}
  </details>;
}

export function PlannedSceneEditor({ session, plan, close }: { session: Session; plan?: PlannedScene; close: () => void }) {
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const references = plan ? session.snapshot.source?.ideas.filter(idea => idea.timing?.planId === plan.id).length ?? 0 : 0;
  return <Dialog title={plan ? 'Edit planned situation' : 'Add planned situation'} close={close}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const values = new FormData(event.currentTarget);
      setBusy(true);
      try {
        const ok = removing && plan ? await session.removePlannedScene(plan) :
          await session.savePlannedScene(String(values.get('name')), String(values.get('description')), plan);
        if (ok) close();
        else setError(true);
      } finally { setBusy(false); }
    }}>
      {references > 0 && <p>{references} scheduled {references === 1 ? 'item refers' : 'items refer'} to this plan. Removing the plan leaves those items waiting for review.</p>}
      {removing ? <p>Remove “{plan?.title}” from planned situations?</p> : <>
        <label>Name <input name="name" required maxLength={100} defaultValue={plan?.title} data-dialog-focus /></label>
        <label>Description (optional)<textarea name="description" maxLength={500} defaultValue={plan?.description} /></label>
      </>}
      {error && <p role="alert">The plan could not be saved. Check its name or open it again.</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy || session.readOnly}>{removing ? 'Remove plan' : 'Save plan'}</button>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        {plan && !removing && <button type="button" disabled={busy || session.readOnly} onClick={() => setRemoving(true)}>Remove planned situation…</button>}
      </div>
    </form>
  </Dialog>;
}

export function SceneLinkEditor({ session, reference, close }: { session: Session; reference: SceneReference; close: () => void }) {
  const source = session.snapshot.source!;
  const scenes = resolveScenes(source, session.snapshot.derived);
  const range = scenes.find(reference.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return <Dialog title="Link to planned situation" close={close}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const value = new FormData(event.currentTarget).get('plan');
      const plan = scenes.plans.find(item => item.id === value);
      if (!plan && value !== '') return;
      setBusy(true);
      try {
        if (await session.linkPlannedScene(reference, plan)) close();
        else setError(true);
      } finally { setBusy(false); }
    }}>
      <p>{reference.title}</p>
      <label>Planned situation <select name="plan" defaultValue={range?.suggestedPlan?.id ?? ''} data-dialog-focus>
        <option value="">{range?.plan ? 'Unlink' : 'Choose a plan'}</option>
        {scenes.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.title}</option>)}
      </select></label>
      <p>Confirm the plan that happened in this retained situation. Approved automatic schedules can start after you link it.</p>
      {error && <p role="alert">The plan or situation changed. Reopen this dialog.</p>}
      <div className="actions"><button type="submit" className="primary" disabled={busy || session.readOnly}>Save link</button>
        <button type="button" disabled={busy} onClick={close}>Cancel</button></div>
    </form>
  </Dialog>;
}

export function SceneDiscussion({ session, reference, close }: { session: Session; reference: SceneReference; close: () => void }) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const excerpt = sceneExcerpt(reference);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  const dismiss = () => { active.current?.abort(); close(); };
  return <Dialog title="Discuss with Coauthor" close={dismiss}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (!question.trim() || active.current) return;
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      try {
        if (await session.discuss('writing', undefined, undefined, question.trim(), reference, controller.signal)) close();
        else if (!controller.signal.aborted) setError(true);
      } finally { active.current = undefined; if (!controller.signal.aborted) setBusy(false); }
    }}>
      <h3>{reference.title}</h3>
      <blockquote>{excerpt.omitted ? '…' : ''}{excerpt.retainedExcerpt}</blockquote>
      <label>Question<textarea data-dialog-focus required maxLength={16000} value={question} onChange={event => setQuestion(event.target.value)} /></label>
      {error && <p role="alert">The discussion did not finish. If the situation changed, close this dialog and select it again.</p>}
      <div className="actions"><button type="submit" className="primary" disabled={busy || !question.trim() || session.readOnly}>Send</button>
        <button type="button" onClick={dismiss}>Cancel</button></div>
    </form>
  </Dialog>;
}
