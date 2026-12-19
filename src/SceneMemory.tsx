import { Fragment, useState } from 'react';
import type { Source } from './domain';
import { resolveSceneLink } from './ideaTiming';
import { markForScene, type Panel } from './Panes';
import { pendingSceneGroups, resolveScenes, sceneBasis, sceneRoot, summaryForScene, type ScenePosition } from './scenes';
import type { Session } from './session';

export function SceneMemory({ source, session, open, jump, review }: {
  source: Source; session: Session; open: (panel: Panel) => void; jump: (position: ScenePosition, trigger: HTMLElement) => void; review: (group: string) => void;
}) {
  const { derived } = session.snapshot;
  const scenes = resolveScenes(source, derived);
  if (source.kind !== 'story') return null;
  const turn = (position: ScenePosition) => source.turns.findIndex(turn => turn.version === position.version) + 1;
  return <details className="card scene-list"><summary>Situations</summary>
    <p>A situation changes when the story moves far enough that the current writing direction may no longer fit. A change of place alone can still be part of the same situation.</p>
    {pendingSceneGroups(source, derived).map(group => <button type="button" key={group.id} onClick={() => review(group.id)}>
      Review situation changes · Turn {source.turns.findIndex(item => item.version === group.version) + 1}
    </button>)}
    {scenes.current && <h3>Current situation</h3>}
    {scenes.ranges.toReversed().map((scene, index) => {
      const title = scene.title || `Situation ${scenes.ranges.length - index}`;
      const end = scene.spans.findLast(span => span.text.trim());
      const summary = summaryForScene(source, derived, scene);
      const basis = sceneBasis(scene);
      const mark = markForScene(source, scene);
      const ideas = source.ideas.filter(idea => [idea.activation?.scene].some(link =>
        resolveSceneLink(scenes, link)?.id === scene.id));
      const pending = scene.end && !source.released.includes(scene.end.version);
      return <Fragment key={scene.id}>{index === 1 && <h3>Earlier situations</h3>}<details className="scene-row">
        <summary><strong>{title}</strong> <small>{scene.end ? 'Completed' : 'Current'} · Turns {turn(scene.position)}–{end ? turn(end.position) : turn(scene.position)}</small></summary>
        <div className="actions">
          <button type="button" data-scene-jump={scene.id + '-start'} onClick={event => jump(scene.position, event.currentTarget)}>Start</button>
          {end && <button type="button" data-scene-jump={scene.id + '-end'} onClick={event => jump({
            ...end.position, at: end.position.at + end.text.trimEnd().length - 1,
          }, event.currentTarget)}>End</button>}
          <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene-discussion', reference: scene })}>Discuss with Coauthor</button>
          <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark })}>{scene.id === sceneRoot ? 'Rename' : 'Edit situation'}</button>
          {scene.id !== sceneRoot && <>
            <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene', mark, remove: true })}>Remove change…</button>
            {(scene.plan || scenes.plans.length > 0) && <button type="button" disabled={session.readOnly}
              onClick={() => open({ kind: 'scene-link', reference: scene })}>{scene.plan ? 'Unlink planned situation…' : 'Link to planned situation…'}</button>}
          </>}
        </div>
        {scene.suggestedPlan && <p>Possible match · {scene.suggestedPlan.title}</p>}
        {ideas.length > 0 && <details><summary>Related ideas</summary><ul>{ideas.map(idea => <li key={idea.id}>{idea.text}</li>)}</ul></details>}
        {basis && <SceneSummaryEditor key={JSON.stringify([basis, summary.text, summary.stale])} session={session} scene={scene.id} basis={basis}
          state={pending && summary.state === 'Summary unavailable' ? 'Waiting for the next saved turn' : summary.state} text={summary.text ?? summary.stale} />}
      </details></Fragment>;
    })}
    {session.canUndoScene && <button type="button" disabled={session.readOnly} onClick={() => void session.undoScene()}>Undo situation edit</button>}
    <section className="planned-scenes" aria-label="Planned situations">
      <h3>Planned situations</h3>
      <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene-plan' })}>Add planned situation</button>
      {scenes.plans.map(plan => <div key={plan.id} className="scene-row">
        <strong>{plan.title}</strong>{plan.description && <p>{plan.description}</p>}
        <button type="button" disabled={session.readOnly} onClick={() => open({ kind: 'scene-plan', plan })}>Edit plan</button>
      </div>)}
    </section>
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
      <label>Situation summary<textarea name="scene-summary" maxLength={1200} defaultValue={text} /></label>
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
