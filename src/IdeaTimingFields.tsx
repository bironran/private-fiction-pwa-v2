import { useState } from 'react';
import { timingOptions, type TimingChoice } from './ideaTiming';
import type { SceneRange } from './scenes';

export function IdeaTimingFields({ timing, scenes = [] }: { timing?: TimingChoice; scenes?: SceneRange[] }) {
  const [kind, setKind] = useState(timing?.kind ?? '');
  const [scene, setScene] = useState(timing?.target?.id ?? '');
  return <details className="card" open={timing?.kind ? true : undefined}>
    <summary>When…</summary>
    <label>Start <select aria-label="Start" name="idea-start" value={kind} onChange={event => setKind(event.target.value as typeof kind)}>
      <option value="">Use selected timing</option>
      <option value="now">Now</option>
      {Object.entries(timingOptions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    {kind === 'upcoming' && <>
      {scenes.length > 0 && <label>Scene <select name="idea-scene" value={scene} onChange={event => setScene(event.target.value)}>
        <option value="">Describe the occasion</option>
        {scenes.map((item, index) => <option value={item.id} key={item.id}>{item.title || `Scene ${index + 1}`}</option>)}
      </select></label>}
      {!scene && <label>Occasion <input name="idea-occasion" maxLength={300} defaultValue={timing?.description} /></label>}
    </>}
    {kind && kind !== 'maybe' && kind !== 'now' && <label>Permission <select aria-label="Permission" name="idea-permission" defaultValue={timing?.automatic ? 'automatic' : 'review'}>
      <option value="review">Ask me first</option>
      {(kind === 'next-scene' || (kind === 'upcoming' && scene)) && <option value="automatic">Start automatically</option>}
    </select></label>}
  </details>;
}
