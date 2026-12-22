import { useState, type FormEvent } from 'react';
import { same, type Source } from './domain';
import { effectiveNarrativeStyle, featuredNarrativeProfiles, narrativeProfiles, narrativeStyleGuidance,
  narrativeTechniqueGroups, normalizeNarrativeStyle, supportsNarrativeStyle, type NarrativeStyle } from './narrativeStyle';
import type { Session } from './session';
import { Dialog } from './ui';
import { narrativeStyleVersion } from './writingPrompts';

type TechniqueChoice = 'auto' | 'suggest' | 'omit';

export function NarrativeStyleDialog({ session, source, close, settings, saved }: {
  session: Session; source: Source; close: () => void; settings: () => void; saved?: (value?: NarrativeStyle) => void;
}) {
  const [baseline] = useState(source.narrativeStyle);
  const [draft, setDraft] = useState<NarrativeStyle | undefined>(baseline);
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState<'close' | 'settings'>();
  const [error, setError] = useState('');
  const supported = supportsNarrativeStyle(baseline);
  const dirty = !same(baseline, draft);
  const active = session.systemPromptVersion === narrativeStyleVersion;
  const { techniques } = effectiveNarrativeStyle(draft);
  const guidance = narrativeStyleGuidance(draft);

  const leave = (destination: 'close' | 'settings' = 'close') => {
    if (saving) return;
    if (dirty) setDiscard(destination);
    else if (destination === 'settings') settings();
    else close();
  };

  function update(value?: NarrativeStyle) {
    setDraft(normalizeNarrativeStyle(value));
    setError('');
  }

  function changeTechnique(id: string, choice: TechniqueChoice) {
    const suggest = (draft?.suggest ?? []).filter(value => value !== id);
    const omit = (draft?.omit ?? []).filter(value => value !== id);
    if (choice === 'suggest') suggest.push(id);
    if (choice === 'omit') omit.push(id);
    update({ ...draft, suggest, omit });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || saving || session.readOnly || !supported) return;
    setSaving(true);
    try {
      await session.saveNarrativeStyle(source.id, baseline, draft);
      if (!session.lockSignal.aborted) {
        saved?.(draft);
        close();
      }
    } catch (failure) {
      if (!session.lockSignal.aborted) setError((failure as Error).message);
    } finally { setSaving(false); }
  }

  const profileControl = (profile: typeof narrativeProfiles[number]) => {
    const selected = draft?.profiles?.includes(profile.id) ?? false;
    const alternate = { ...draft, profiles: selected
      ? draft?.profiles?.filter(id => id !== profile.id) : [...draft?.profiles ?? [], profile.id] };
    const redundant = guidance === narrativeStyleGuidance(alternate);
    const shared = techniques.some(technique => technique.enabled && (profile.techniques as readonly string[]).includes(technique.id));
    const nameId = `profile-${profile.id}-name`;
    const descriptionId = `profile-${profile.id}-description`;
    const hintId = `profile-${profile.id}-overlap`;
    return <label className="check narrative-profile" key={profile.id}>
      <input type="checkbox" checked={selected} onChange={() => update(alternate)}
        aria-labelledby={nameId} aria-describedby={redundant ? `${descriptionId} ${hintId}` : descriptionId} />
      <span><strong id={nameId}>{profile.name}</strong><small id={descriptionId}>{profile.description}</small>
        {redundant && <small id={hintId}>{shared
          ? 'Already covered by your current choices.' : 'No extra guidance with these technique settings.'}</small>}</span>
    </label>;
  };

  return <>
    <Dialog title="Narrative style" className="writing-instructions-dialog" close={() => leave()}>
      <form onSubmit={event => void save(event)}>
        <div className="writing-instructions-content">
          <p>Natural gives the place, the people and what they notice room in the prose. Choose extra styles you enjoy. The narrator can draw on them as the scene unfolds.</p>
          <p className="muted">{active ? 'The saved prompt version is v2.3 (Beta).' : <>
            Style applies with v2.3 (Beta). Save that prompt version in Settings to use it.{' '}
            <button type="button" className="preparation-link" onClick={() => leave('settings')}>System prompt settings</button>
          </>}</p>
          {!supported && <p role="status">This saved style requires a newer app to edit. v2.3 uses Natural until the app can read it.</p>}
          {supported && <>
            <fieldset className="narrative-style-controls" disabled={saving || session.readOnly}>
              <legend>Profiles</legend>
              {featuredNarrativeProfiles.map(id => profileControl(narrativeProfiles.find(profile => profile.id === id)!))}
              <details><summary>More profiles</summary>
                {narrativeProfiles.filter(profile => !featuredNarrativeProfiles.includes(profile.id)).map(profileControl)}
              </details>
              <details><summary>Techniques</summary>
                <p className="muted">Auto follows Natural and your profiles. Suggest makes the technique available. Leave out removes its cue. Visible reactions keeps private thoughts off the page when the writing agreement and directions allow.</p>
                {narrativeTechniqueGroups.map(group => <section key={group.label}>
                  <h3>{group.label}</h3>
                  {techniques.filter(technique => group.ids.includes(technique.id)).map(technique => {
                    const id = technique.id;
                    const suggest = draft?.suggest ?? [];
                    const choice = suggest.includes(id) ? 'suggest' : draft?.omit?.includes(id) ? 'omit' : 'auto';
                    const privateThought = id === 'inner-voice' || id === 'mixed-feelings';
                    const incompatible = privateThought ? suggest.includes('visible-reactions') :
                      id === 'visible-reactions' && (suggest.includes('inner-voice') || suggest.includes('mixed-feelings'));
                    const origins = [...(technique.natural ? ['Natural'] : []), ...technique.from.map(profile => profile.name)];
                    return <label className="settings-row" key={id}>
                      <span><strong>{technique.name}</strong><small>
                        {technique.enabled ? 'Available' : 'Cue absent'}{origins.length > 0 && ` · From ${origins.join(' + ')}`}
                      </small>{incompatible && <small>Set the conflicting choice to Auto before suggesting this.</small>}</span>
                      <select aria-label={technique.name} value={choice}
                        onChange={event => changeTechnique(id, event.target.value as TechniqueChoice)}>
                        <option value="auto">Auto</option>
                        <option value="suggest" disabled={incompatible}>Suggest</option>
                        <option value="omit">Leave out</option>
                      </select>
                    </label>;
                  })}
                </section>)}
              </details>
              <div className="actions">
                <button type="button" disabled={!draft?.profiles?.length} onClick={() => update({ ...draft, profiles: undefined })}>Clear profiles</button>
                <button type="button" disabled={!draft} onClick={() => update()}>Reset to Natural</button>
              </div>
              <small className="muted">Clear profiles keeps your technique choices. Reset clears both.</small>
            </fieldset>
          </>}
          <details><summary>Preview guidance</summary>
            {dirty && <p className="muted">Preview of your unsaved choices.</p>}
            <p className="narrative-style-preview">{guidance}</p>
          </details>
          {source.kind === 'story' && <p className="muted">For a temporary change in how a scene is told, use Director instructions.</p>}
          {error && <p role="alert" className="warning">{error}</p>}
        </div>
        <div className="actions writing-instructions-save">
          <button type="button" disabled={saving} onClick={() => leave()}>Cancel</button>
          <button type="submit" className="primary" disabled={!dirty || saving || session.readOnly || !supported}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
    {discard && <Dialog title="Discard narrative style draft?" close={() => setDiscard(undefined)}>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={() => setDiscard(undefined)}>Keep editing</button>
        <button type="button" onClick={discard === 'settings' ? settings : close}>Discard draft</button>
      </div>
    </Dialog>}
  </>;
}
