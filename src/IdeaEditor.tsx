import { useState } from 'react';
import { id, proposalIdeaDuration, same, type Idea, type Proposal, type Source } from './domain';
import { directorConsent, readSchedule, scheduleForm } from './ideaTiming';
import { IdeaTimingFields } from './IdeaTimingFields';
import type { Session } from './session';
import { resolveScenes } from './scenes';
import { Dialog } from './ui';

export function IdeaEditor({ session, source, idea, proposal, role, reactivate, close }: {
  session: Session; source: Source; idea?: Idea; proposal?: Extract<Proposal, { kind: 'idea' }>; role?: 'director'; reactivate?: boolean; close: () => void;
}) {
  const director = Boolean(idea?.role || role || proposal?.role);
  const project = source.kind === 'project';
  const target = proposal?.target ? source.ideas.find(item => item.id === proposal.target) : undefined;
  const [baseline] = useState(target);
  const [initial] = useState(() => {
    const duration = idea?.duration ?? (director ? target?.duration ?? 'few-turns' : proposal ? proposal.duration ?? proposalIdeaDuration(target) : 'permanent');
    const state = reactivate || !project && director && !idea && !proposal?.timing ? 'now' :
      idea?.state ?? (proposal?.timing ? 'later' : proposal ? 'now' : 'later');
    return scheduleForm(project && director && state === 'now' ? 'later' : state,
      director && project && duration === 'scene' ? 'few-turns' : duration, proposal?.timing ?? idea?.timing);
  });
  const [schedule, change] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { derived } = session.snapshot;
  const scenes = resolveScenes(source, derived);
  const [consent] = useState(() => directorConsent(source, derived, idea?.id ?? target?.id));
  const [excerpts] = useState(() => consent.flatMap(binding => source.ideas.find(item => item.id === binding.id)?.text.slice(0, 160) ?? []));
  const done = idea?.state === 'done' && !reactivate;
  const noun = director ? 'Director instructions' : 'idea';
  const heading = proposal ? `Review ${noun}` : reactivate ? `Reactivate ${noun}` : idea ? `Edit ${noun}` : `Add ${noun}`;
  return <Dialog title={heading} close={close}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const text = String(new FormData(event.currentTarget).get('idea') ?? '');
      let timing;
      try { timing = done || (idea && !reactivate && same(initial, { ...schedule, duration: initial.duration })) ?
        undefined : readSchedule(schedule, Boolean(scenes.current)); }
      catch (error) { setError((error as Error).message); return; }
      const state = done ? 'done' : schedule.kind === 'now' ? 'now' : 'later';
      setSaving(true);
      setError('');
      try {
        const reviewed = proposal && baseline ? { ...proposal, before: baseline.text, beforeState: baseline.state, beforeRevision: baseline.revision } : proposal;
        const ok = reviewed
          ? await session.decide(reviewed, 'accepted', state, text, schedule.duration, timing, director ? consent : undefined)
          : await session.updateIdea({ ...idea, id: idea?.id ?? id(), text, state, duration: schedule.duration,
            role: director ? 'director' : undefined, updated: Date.now() }, reactivate, timing, director ? consent : undefined);
        if (ok) close();
        else setError('The change could not be saved. Review the current idea or timing and try again.');
      } finally { setSaving(false); }
    }}>
      {director && <p className="muted">Guide how Coauthor writes the next few turns. Put lasting rules in Foundation.</p>}
      {baseline && <div className="card"><small>Current wording</small><p>{baseline.text}</p></div>}
      <label>{director ? 'Instructions' : 'Idea'}<textarea data-dialog-focus name="idea" defaultValue={proposal?.text ?? idea?.text}
        maxLength={director ? 2000 : 8000} required /></label>
      {!done && director && !project && excerpts.length > 0 && <>
        <p>{excerpts.length > 1 ? 'These instructions will replace the conflicting Director instructions.' :
          'These instructions will replace the current Director instructions when activated.'}</p>
        {excerpts.map((text, index) => <blockquote key={index}>{text}</blockquote>)}
      </>}
      <IdeaTimingFields value={schedule} change={change} plans={scenes.plans} director={director} project={project} done={done}
        retainedPlan={source.plannedScenes?.find(plan => schedule.kind === 'upcoming' && schedule.selection === 'plan' && plan.id === schedule.planId)}
        hasOrigin={Boolean(scenes.current)} />
      {done && <p className="muted">Done. Use Reactivate from Ideas to start again.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="actions"><button type="submit" className="primary" disabled={session.readOnly || saving}>
        {proposal ? `Accept ${noun}` : reactivate ? `Activate ${noun}` : `Save ${noun}`}</button>
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
        {idea && !reactivate && <button type="button" disabled={session.readOnly || saving} onClick={() =>
          void session.changeSource(value => {
            if (value.ideas.find(item => item.id === idea.id)?.revision !== idea.revision) throw new Error('This idea changed.');
            return { ...value, ideas: value.ideas.filter(item => item.id !== idea.id) };
          }).then(ok => { if (ok) close(); })}>Delete {noun}</button>}</div>
    </form>
  </Dialog>;
}
