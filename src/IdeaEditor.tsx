import { useState } from 'react';
import { id, same, type Idea, type Proposal, type Source } from './domain';
import { directorConsent, proposalPresentation, readSchedule, sceneLink, scheduleForm } from './ideaTiming';
import { IdeaTimingFields } from './IdeaTimingFields';
import type { Session } from './session';
import type { IdeaOpportunity } from './ideaOpportunities';
import { resolveScenes } from './scenes';
import { Dialog } from './ui';

export function IdeaEditor({ session, source, idea, proposal, role, reactivate, opportunity, close }: {
  session: Session; source: Source; idea?: Idea; proposal?: Extract<Proposal, { kind: 'idea' }>; role?: 'director'; reactivate?: boolean;
  opportunity?: IdeaOpportunity; close: () => void;
}) {
  const director = Boolean(idea?.role || role || proposal?.role);
  const project = source.kind === 'project';
  const target = proposal?.target ? source.ideas.find(item => item.id === proposal.target) : undefined;
  const [baseline] = useState(target);
  const { derived } = session.snapshot;
  const presentation = proposal && proposalPresentation(proposal, source, derived);
  const [chooseStart, setChooseStart] = useState(Boolean(presentation?.needsStart));
  const [initial] = useState(() => {
    const duration = idea?.duration ?? presentation?.duration ?? (director ? 'few-turns' : 'permanent');
    const state = reactivate || !project && director && !idea && !proposal ? 'now' : idea?.state ?? (proposal && !proposal.timing && !proposal.timingReview && target ? target.state : presentation?.reviewState) ?? 'later';
    const choice = proposal ? presentation?.reviewTiming : idea?.timing;
    return scheduleForm(project && director && state === 'now' ? 'later' : state,
      director && project && duration === 'scene' ? 'few-turns' : duration, proposal && choice ? { ...choice, automatic: false } : choice,
      !project && !proposal && !reactivate && idea?.conditionDecision?.mode === 'auto' && idea.conditionDecision.revision === idea.revision &&
        (!director || same(directorConsent(source, derived, idea.id)[0] ?? null, idea.replaces)));
  });
  const [schedule, setSchedule] = useState(initial);
  const [scheduleChanged, setScheduleChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const scenes = resolveScenes(source, derived);
  const scene = sceneLink(scenes.current);
  const plan = schedule.kind === 'upcoming' && schedule.selection === 'plan' ? scenes.plans.find(plan => plan.id === schedule.planId) : undefined;
  const [reviewed, setReviewed] = useState(() => ({ scene, planRevision: plan?.revision }));
  const keepSchedule = !reactivate && !chooseStart && !scheduleChanged && Boolean(idea || baseline && !proposal?.timing && !proposal?.timingReview);
  const requireChoice = !keepSchedule && ((schedule.kind === 'this-scene' || schedule.kind === 'next-scene') && !same(scene, reviewed.scene) ||
    schedule.kind === 'upcoming' && schedule.selection === 'plan' && (!plan || plan.revision !== reviewed.planRevision));
  function change(next: typeof schedule) {
    const choiceChanged = chooseStart || !same(
      { ...next, duration: schedule.duration }, schedule);
    if (choiceChanged) {
      setScheduleChanged(true);
      setReviewed({ scene, planRevision: next.kind === 'upcoming' && next.selection === 'plan'
        ? scenes.plans.find(item => item.id === next.planId)?.revision : undefined });
    }
    setSchedule(next);
  }
  const [consent] = useState(() => directorConsent(source, derived, idea?.id ?? target?.id));
  const [excerpts] = useState(() => consent.flatMap(binding => source.ideas.find(item => item.id === binding.id)?.text.slice(0, 160) ?? []));
  const done = idea?.state === 'done' && !reactivate;
  const noun = director ? 'Director instructions' : 'idea';
  const heading = proposal || opportunity ? `Review ${noun}` : reactivate ? `Reactivate ${noun}` : idea ? `Edit ${noun}` : `Add ${noun}`;
  return <Dialog title={heading} close={close}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (saving || chooseStart || requireChoice || presentation?.replacementChanged) return;
      const text = String(new FormData(event.currentTarget).get('idea') ?? '');
      let timing;
      try {
        timing = done || keepSchedule ? undefined : readSchedule(schedule, Boolean(scenes.current));
        if (timing) timing = { ...timing, reviewed };
      }
      catch (error) { setError((error as Error).message); return; }
      const state = done ? 'done' : schedule.kind === 'now' ? 'now' : 'later';
      setSaving(true);
      setError('');
      try {
        const reviewed = proposal && baseline && !director ? { ...proposal, before: baseline.text, beforeState: baseline.state, beforeRevision: baseline.revision } : proposal;
        const ok = reviewed
          ? await session.decide(reviewed, 'accepted', state, text, schedule.duration, timing, director ? consent : undefined)
          : await session.updateIdea({ ...idea, id: idea?.id ?? id(), text, state, duration: schedule.duration,
            role: director ? 'director' : undefined, updated: Date.now() }, reactivate, timing, director ? consent : undefined, opportunity);
        if (ok) close();
        else setError('The change could not be saved. Review the current idea or timing and try again.');
      } finally { setSaving(false); }
    }}>
      {director && <p className="muted">Guide how Coauthor writes the next few turns. Put lasting rules in Foundation.</p>}
      {baseline && <div className="card"><small>Current wording</small><p>{baseline.text}</p></div>}
      {!done && director && !project && excerpts.length > 0 && <>
        <p>{excerpts.length > 1 ? 'These instructions will replace the conflicting Director instructions.' :
          'These instructions will replace the current Director instructions when activated.'}</p>
        {excerpts.map((text, index) => <blockquote key={index}>{text}</blockquote>)}
      </>}
      {requireChoice && <p className="muted">The situation or plan changed. Choose the start again.</p>}
      {presentation?.command.action === 'review' && presentation.explanation && <p className="muted">{presentation.explanation}</p>}
      <IdeaTimingFields value={schedule} change={change} chooseStart={chooseStart || requireChoice} choose={() => {
        if (chooseStart || requireChoice) {
          setScheduleChanged(true);
          setReviewed({ scene, planRevision: undefined });
        }
        setChooseStart(false);
      }} plans={scenes.plans} director={director} project={project} done={done}
        retainedPlan={source.plannedScenes?.find(plan => schedule.kind === 'upcoming' && schedule.selection === 'plan' && plan.id === schedule.planId)}
        hasOrigin={Boolean(scenes.current)} />
      <label>{director ? 'Instructions' : 'Idea'}<textarea data-dialog-focus name="idea" defaultValue={proposal?.text ?? idea?.text}
        onChange={() => {
          if (schedule.kind === 'upcoming' && schedule.selection === 'condition' && schedule.conditionAuto) change({ ...schedule, conditionAuto: false });
        }}
        maxLength={director ? 2000 : 8000} required /></label>
      {done && <p className="muted">Done. Use Reactivate from Ideas to start again.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="actions"><button type="submit" className="primary" disabled={session.readOnly || saving || chooseStart || requireChoice || presentation?.replacementChanged}>
        {proposal ? `Accept ${noun}` : opportunity ? `Use ${noun}` : reactivate ? `Activate ${noun}` : `Save ${noun}`}</button>
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
        {idea && !reactivate && <button type="button" disabled={session.readOnly || saving} onClick={() =>
          void session.changeSource(value => {
            if (value.ideas.find(item => item.id === idea.id)?.revision !== idea.revision) throw new Error('This idea changed.');
            return { ...value, ideas: value.ideas.filter(item => item.id !== idea.id) };
          }).then(ok => { if (ok) close(); })}>Delete {noun}</button>}</div>
    </form>
  </Dialog>;
}
