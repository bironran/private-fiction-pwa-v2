import { ideaDurations, type IdeaDuration } from './domain';
import { scheduleForm, timingOptions, type ScheduleForm } from './ideaTiming';
import type { PlannedScene } from './scenes';

export function IdeaTimingFields({ value, change, plans, retainedPlan, hasOrigin, director, project, done, chooseStart, choose }: {
  value: ScheduleForm; change: (value: ScheduleForm) => void; plans: PlannedScene[]; retainedPlan?: PlannedScene;
  chooseStart?: boolean; choose?: () => void;
  hasOrigin: boolean; director: boolean; project: boolean; done: boolean;
}) {
  const freeform = value.kind === 'upcoming' && value.selection === 'condition';
  const automatic = value.kind === 'next-scene' ? hasOrigin : value.kind === 'upcoming' && !freeform;
  const noun = director ? 'direction' : 'idea';
  return <>
    {!done && <label>Activate <select aria-label="Activate" name="idea-start" value={chooseStart ? "" : value.kind} onChange={event => {
      const kind = event.target.value as ScheduleForm['kind'];
      choose?.();
      change(scheduleForm(kind === 'now' ? 'now' : 'later', value.duration,
        kind === 'now' || kind === 'unscheduled' ? undefined : { kind }));
    }}>
      {chooseStart && <option value="" disabled>Choose a start</option>}
      {(!director || !project) && <option value="now">Now</option>}
      {(chooseStart || value.kind === 'unscheduled') && <option value="unscheduled">Later · No schedule</option>}
      {Object.entries(timingOptions).filter(([kind]) => !project || kind === value.kind || !['this-scene', 'next-scene', 'upcoming'].includes(kind))
        .map(([kind, label]) => <option key={kind} value={kind} disabled={project && kind === 'upcoming'}>{label}{kind === 'upcoming' ? '…' : ''}</option>)}
    </select></label>}
    {!done && value.kind === 'upcoming' && <>
      <label>Upcoming situation <select aria-label="Upcoming situation" name="idea-scene" disabled={project} value={value.selection === 'plan' ? 'plan:' + value.planId : value.selection} onChange={event => {
        const selected = event.target.value;
        const base = { kind: 'upcoming' as const, duration: value.duration };
        change(selected === 'new' ? { ...base, selection: 'new', title: '', description: '', automatic: false } :
          selected === 'condition' ? { ...base, selection: 'condition', description: '', conditionAuto: false } :
            { ...base, selection: 'plan', planId: selected.slice(5), automatic: false });
      }}>
        <option value="condition">Describe when</option>
        {plans.map(plan => <option key={plan.id} value={'plan:' + plan.id}>{plan.title}</option>)}
        {value.selection === 'plan' && !plans.some(plan => plan.id === value.planId) && <option value={'plan:' + value.planId} disabled>
          {retainedPlan?.title ?? 'Unavailable plan'}
        </option>}
        <option value="new">New planned situation…</option>
      </select></label>
      {freeform && <label>When should Coauthor suggest this?
        <input required name="idea-condition" maxLength={300} value={value.description}
          placeholder="When the inspector begins examining the shipment records…"
          aria-describedby="idea-condition-help" onChange={event => change({ ...value, description: event.target.value, conditionAuto: false })} />
      </label>}
      {value.selection === 'new' && <>
        <label>Planned situation name <input required name="plan-name" maxLength={100} value={value.title}
          onChange={event => change({ ...value, title: event.target.value })} /></label>
        <label>Plan description (optional) <input name="plan-description" maxLength={500} value={value.description}
          onChange={event => change({ ...value, description: event.target.value })} /></label>
      </>}
    </>}
    <label>Active for <select aria-label="Active for" name="duration" value={value.duration} onChange={event => change({ ...value,
      ...(freeform && { conditionAuto: false }), duration: event.target.value as IdeaDuration })}>
      {Object.entries(ideaDurations).filter(([duration]) => !project || !director || duration !== 'scene')
        .map(([duration, label]) => <option value={duration} key={duration}>{label}</option>)}
    </select></label>
    {!done && value.kind !== 'now' && <>
      {automatic && 'automatic' in value && <label className="check"><input type="checkbox" name="idea-automatic" checked={value.automatic}
        onChange={event => change({ ...value, automatic: event.target.checked })} /> Activate automatically when the situation begins</label>}
      {freeform ? <>
        <p id="idea-condition-help"><small>Describe what should happen in the story first.</small></p>
        {!project && <label className="check"><input type="checkbox" name="condition-automatic" checked={value.conditionAuto}
          aria-describedby="idea-automatic-help" onChange={event => change({ ...value, conditionAuto: event.target.checked })} />
          Activate automatically when this condition is met</label>}
        <p id="idea-automatic-help" className="muted">{value.conditionAuto ? 'Coauthor checks after saved replies. If the timing fits, this can guide a future reply. You can keep waiting instead.' :
          'Ask me first. Coauthor will suggest this before it can guide a reply.'}</p>
      </> :
        value.kind === 'maybe' || value.kind === 'unscheduled' ? <p className="muted">Only you can activate this {noun}.</p> :
        !(automatic && 'automatic' in value && value.automatic) && <p className="muted">{value.kind === 'next-scene' ? 'Ask me when the situation changes' : `Coauthor will ask before activating this ${noun}.`}</p>}
    </>}
  </>;
}
