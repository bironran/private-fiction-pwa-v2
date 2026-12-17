import { useState } from 'react';
import { id, ideaDurations, type Idea, type IdeaDuration, type Source } from './domain';
import { activeIdeas, readTimingChoice, sceneLink } from './ideaTiming';
import { IdeaTimingFields } from './IdeaTimingFields';
import type { Session } from './session';
import { resolveScenes } from './scenes';
import { Dialog } from './ui';

export function IdeaEditor({ session, source, idea, close }: { session: Session; source: Source; idea?: Idea; close: () => void }) {
  const [role, setRole] = useState(idea?.role ?? 'ordinary');
  const [state, setState] = useState(idea?.state ?? 'later');
  const [duration, setDuration] = useState(idea?.duration ?? 'permanent');
  const [saving, setSaving] = useState(false);
  const scenes = resolveScenes(source, session.snapshot.derived);
  const directors = activeIdeas(source, session.snapshot.derived).filter(item => item.role === 'director' && item.id !== idea?.id && item.revision);
  return <Dialog title={idea ? 'Edit idea' : 'Add idea'} close={close}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const data = new FormData(event.currentTarget);
      const field = (name: string) => String(data.get(name) ?? '');
      const start = field('idea-start');
      const choice = readTimingChoice(start, field('idea-occasion'), field('idea-permission') === 'automatic');
      const timing = choice && { ...choice, target: sceneLink(scenes.find(field('idea-scene'))) };
      const nextState = start === 'now' ? 'now' : state;
      const unchanged = timing && idea?.timing && timing.kind === idea.timing.kind &&
        Boolean(timing.automatic) === Boolean(idea.timing.automatic) && (timing.description?.trim() || undefined) === idea.timing.description && timing.target?.id === idea.timing.target?.id;
      const replace = directors.find(item => item.id === field('director-replace'));
      setSaving(true);
      const ok = await session.updateIdea({ ...idea, id: idea?.id ?? id(), text: field('idea'), state: nextState,
        duration, role: role === 'director' ? 'director' : undefined, updated: Date.now(),
        replaces: role === 'director' && replace?.revision ? { id: replace.id, expectedRevision: replace.revision } : undefined,
      }, false, start === 'now' ? null : state === 'done' || unchanged || (!timing && !idea?.timing) ? undefined : timing ?? null);
      setSaving(false);
      if (ok) close();
    }}>
      <label>Kind <select name="idea-kind" value={role} onChange={event => {
        const next = event.target.value === 'director' ? 'director' : 'ordinary';
        setRole(next);
        if (!idea && next === 'director') { setState(source.kind === 'story' ? 'now' : 'later'); setDuration('few-turns'); }
      }}><option value="ordinary">Idea</option><option value="director">Director instruction</option></select></label>
      <label>{role === 'director' ? 'Direction' : 'Idea'}<textarea autoFocus name="idea" defaultValue={idea?.text}
        maxLength={role === 'director' ? 2000 : 8000} required /></label>
      <label>Timing <select name="state" value={state} onChange={event => setState(event.target.value as Idea['state'])}>
        {(role !== 'director' || source.kind === 'story') && <option value="now">Now</option>}<option value="later">Later</option><option value="done">Done</option>
      </select></label>
      <label>Timeline <select name="duration" value={duration} onChange={event => setDuration(event.target.value as IdeaDuration)}>
        {Object.entries(ideaDurations).filter(([key]) => role !== 'director' || source.kind === 'story' || key !== 'scene')
          .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <IdeaTimingFields timing={idea?.timing} scenes={scenes.ranges} />
      {role === 'director' && source.kind === 'story' && (directors.length > 0 || idea?.replaces) &&
        <label>Replace when this starts <select aria-label="Replace when this starts" name="director-replace" defaultValue={idea?.replaces?.id ?? ''}>
          <option value="">Keep other instructions</option>
          {directors.map(item => <option key={item.id} value={item.id}>{item.text}</option>)}
        </select></label>}
      <div className="actions"><button type="submit" className="primary" disabled={session.readOnly || saving}>Save idea</button>
        {idea && <button type="button" disabled={session.readOnly} onClick={() =>
          void session.changeSource(value => {
            if (value.ideas.find(item => item.id === idea.id)?.revision !== idea.revision) throw new Error('This idea changed.');
            return { ...value, ideas: value.ideas.filter(item => item.id !== idea.id) };
          }).then(ok => { if (ok) close(); })}>Delete idea</button>}</div>
    </form>
  </Dialog>;
}
