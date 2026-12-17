import { useState, type FormEvent } from 'react';
import type { Source } from './domain';
import { candidateOffsets, resolveScenes, type SceneMark } from './scenes';
import type { Session } from './session';
import { Dialog } from './ui';

export function SceneEditor({ session, source, mark, close }: { session: Session; source: Source; mark?: SceneMark; close: () => void }) {
  const scenes = resolveScenes(source, session.snapshot.derived);
  const [surface, setSurface] = useState(() => {
    const index = mark ? scenes.locate(mark.position) : undefined;
    return index ?? Math.max(0, scenes.surfaces.length - 1);
  });
  const text = scenes.surfaces[surface];
  const [offset, setOffset] = useState(() => mark && scenes.locate(mark.position) !== undefined ? mark.position.at : candidateOffsets(text?.text ?? '').at(-1) ?? 0);
  const [title, setTitle] = useState(mark?.title ?? '');
  const [removing, setRemoving] = useState(false);
  const [saving, setSaving] = useState(false);
  const candidate = text && { ...text.position, at: offset };
  const valid = candidate && scenes.valid(candidate);
  const options = text ? candidateOffsets(text.text).filter(offset => scenes.valid({ ...text.position, at: offset })) : [];
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || session.readOnly || (!valid && !removing)) return;
    setSaving(true);
    const ok = await session.saveScene(removing ? undefined : candidate, title, mark);
    setSaving(false);
    if (ok) close();
  }
  return <Dialog title={mark ? 'Edit scene boundary' : 'Mark scene'} close={close}>
    <form className="form-stack" onSubmit={save}>
      {mark && !scenes.valid(mark.position) && <p>The passage changed. Choose a new start. {mark.preview}</p>}
      {removing ? <p>Remove this boundary and join the adjacent scenes? The story text stays as saved.</p> : <>
        <label>Scene title <input name="scene-title" maxLength={100} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>Passage <select name="scene-passage" value={surface} onChange={event => {
          const index = Number(event.target.value);
          setSurface(index);
          setOffset(candidateOffsets(scenes.surfaces[index]?.text ?? '').find(offset =>
            scenes.valid({ ...scenes.surfaces[index].position, at: offset })) ?? 0);
        }}>
          {scenes.surfaces.map(({ position }, i) => <option key={i} value={i}>
            Turn {source.turns.findIndex(turn => turn.id === position.turnId) + 1} · {position.field === 'input' ? 'Contribution' : 'Passage'}
          </option>)}
        </select></label>
        <label>Start at <select name="scene-offset" value={options.includes(offset) ? offset : ''} onChange={event => setOffset(Number(event.target.value))}>
          {!options.includes(offset) && <option value="">Select a start in the passage</option>}
          {options.map(offset => <option key={offset} value={offset}>{text?.text.slice(offset, offset + 88).trim()}</option>)}
        </select></label>
        {text && <label>Or place the cursor at the first character of the new scene
          <textarea name="scene-position" readOnly value={text.text} onSelect={event => setOffset(event.currentTarget.selectionStart)} />
        </label>}
        {valid && <p className="scene-preview">{text.text.slice(Math.max(0, offset - 100), offset)}<strong> · Scene start · </strong>{text.text.slice(offset, offset + 100)}</p>}
      </>}
      <div className="actions">
        <button type="submit" className="primary" disabled={saving || session.readOnly || (!valid && !removing)}>{removing ? 'Remove boundary' : 'Save boundary'}</button>
        {mark && !removing && <button type="button" disabled={saving || session.readOnly} onClick={() => setRemoving(true)}>Remove boundary…</button>}
        {removing && <button type="button" onClick={() => setRemoving(false)}>Back</button>}
      </div>
    </form>
  </Dialog>;
}
