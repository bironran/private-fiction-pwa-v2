import { useState } from 'react';
import type { Source } from './domain';
import { resolveSceneLink } from './ideaTiming';
import type { Panel } from './Panes';
import { resolveScenes, sceneBasis, sceneRoot, summaryForScene, type ScenePosition } from './scenes';
import type { Session } from './session';

export function SceneMemory({ source, session, open, jump, plan }: {
  source: Source; session: Session; open: (panel: Panel) => void; jump: (position: ScenePosition, trigger: HTMLElement) => void; plan: (id: string) => void;
}) {
  const { derived } = session.snapshot;
  const scenes = resolveScenes(source, derived);
  if (!scenes.ranges.length && !scenes.unresolved.length && !source.sceneSummaryEdits?.length) return null;
  const turn = (position: ScenePosition) => source.turns.findIndex(turn => turn.version === position.version) + 1;
  return <details className="card scene-list"><summary>Scenes</summary>
    {scenes.ranges.map((scene, index) => {
      const title = scene.title || `Scene ${index + 1}`;
      const end = scene.spans.findLast(span => span.text.trim());
      const summary = summaryForScene(source, derived, scene);
      const basis = sceneBasis(scene);
      const mark = source.sceneMarks?.find(item => item.id === scene.id) ?? { ...scene, revision: '' };
      const ideas = source.ideas.filter(idea => [idea.timing?.target, idea.activation?.scene].some(link =>
        resolveSceneLink(scenes, link)?.id === scene.id));
      const pending = scene.end && !source.released.includes(scene.end.version);
      return <details className="scene-row" key={scene.id}>
        <summary><strong>{title}</strong> <small>{scene.end ? 'Completed' : 'Current'} · Turns {turn(scene.position)}–{end ? turn(end.position) : turn(scene.position)}</small></summary>
        <div className="actions">
          <button type="button" data-scene-jump={scene.id + '-start'} onClick={event => jump(scene.position, event.currentTarget)}>Start</button>
          {end && <button type="button" data-scene-jump={scene.id + '-end'} onClick={event => jump({
            ...end.position, at: end.position.at + end.text.trimEnd().length - 1,
          }, event.currentTarget)}>End</button>}
          <button type="button" disabled={session.readOnly} onClick={() => plan(scene.id)}>Let’s plan</button>
          {scene.id !== sceneRoot && <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark })}>Edit boundary</button>}
        </div>
        {ideas.length > 0 && <details><summary>Related ideas</summary><ul>{ideas.map(idea => <li key={idea.id}>{idea.text}</li>)}</ul></details>}
        {basis && <SceneSummaryEditor key={JSON.stringify([basis, summary.text, summary.stale])} session={session} scene={scene.id} basis={basis}
          state={pending && summary.state === 'Summary unavailable' ? 'Waiting for the next saved turn' : summary.state} text={summary.text ?? summary.stale} />}
      </details>;
    })}
    {scenes.unresolved.map(mark => <p key={mark.id}>
      <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark })}>Repair {mark.title || 'boundary'}</button>
      {' '}The passage changed.
    </p>)}
    {source.sceneSummaryEdits?.filter(item => !scenes.find(item.id) || !scenes.find(item.id)?.end).map(item => <article key={item.id}>
      <small>Summary from an earlier range</small><p>{item.text}</p>
      <button type="button" disabled={session.readOnly} onClick={() => void session.saveSceneSummary(item.id, undefined)}>Discard summary</button>
    </article>)}
  </details>;
}

function SceneSummaryEditor({ session, scene, basis, state, text }: {
  session: Session; scene: string; basis: NonNullable<ReturnType<typeof sceneBasis>>; state: string; text?: string;
}) {
  const [editing, setEditing] = useState(false);
  return <div>
    <small>{state}</small>
    {editing ? <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      const next = String(new FormData(event.currentTarget).get('scene-summary') ?? '');
      void session.saveSceneSummary(scene, next, basis).then(ok => { if (ok) setEditing(false); });
    }}>
      <label>Scene summary<textarea name="scene-summary" maxLength={1200} defaultValue={text} /></label>
      <button type="submit">Save summary</button><button type="button" onClick={() => setEditing(false)}>Cancel</button>
    </form> : <>
      {text && <p>{text}</p>}
      <button type="button" disabled={session.readOnly} onClick={() => setEditing(true)}>{text ? 'Edit summary' : 'Add summary'}</button>
      {text && <button type="button" disabled={session.readOnly} onClick={() => void session.saveSceneSummary(scene, '', basis)}>Remove summary</button>}
      {text && state === 'Summary needs review' && <button type="button" disabled={session.readOnly}
        onClick={() => void session.saveSceneSummary(scene, text, basis)}>Keep for this range</button>}
    </>}
  </div>;
}
