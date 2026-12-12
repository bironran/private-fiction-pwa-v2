import { storyVoices, type Partnership } from './domain';
import { VoiceExampleLink } from './VoiceExamples';

type Props = { value: Partnership; setValue: (value: Partnership) => void; disabled?: boolean };

export function NarrationFields({ value, setValue, disabled }: Props) {
  return (
    <fieldset><legend>Narration and control</legend>
      <label>Narrative voice<select name="narrative-voice" disabled={disabled} value={value.voice} onChange={event => setValue({ ...value, voice: event.target.value as Partnership['voice'] })}>
        {Object.entries(storyVoices).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        {!(value.voice in storyVoices) && <option value={value.voice}>{value.voice === 'first' ? 'Selected first person' : value.voice === 'second' ? 'Second person' : 'Coauthor first person'} (saved preset)</option>}
      </select></label>
      <VoiceExampleLink voice={value.voice}>Narrative voice examples</VoiceExampleLink>
      <label>Tense<select name="tense" disabled={disabled} value={value.tense ?? 'text'} onChange={event => setValue({ ...value, tense: event.target.value as Partnership['tense'] })}>
        <option value="text">Use text</option><option value="past">Past</option><option value="present">Present</option>
      </select></label>
      <label>Coauthor agency over your characters<select name="coauthor-agency" disabled={disabled} value={value.agency} onChange={event => setValue({ ...value, agency: event.target.value as Partnership['agency'] })}>
        <option value="minimal">Minimal · you write meaningful choices</option><option value="shared">Shared · ordinary actions and dialogue</option>
        <option value="broad">Broad · substantial co-writing</option>
      </select></label>
      <label className="check"><input name="limited-viewpoint" type="checkbox" disabled={disabled} checked={value.limited} onChange={event => setValue({ ...value, limited: event.target.checked })} /> Limit narration to viewpoint knowledge</label>
    </fieldset>
  );
}

export function FocalCharacterFields({ value, setValue, disabled }: Props) {
  return <>
      {value.voice === 'alternating-fixed' && <label>Fixed AI character<select name="fixed-viewpoint" disabled={disabled} value={value.fixedViewpoint ?? ''} onChange={event => setValue({ ...value, fixedViewpoint: event.target.value })}>
        <option value="">Choose a Coauthor-controlled character</option>
        {value.characters.filter(item => item.owner === 'coauthor' && item.name.trim()).map((item, index) => <option key={index} value={item.name.trim()}>{item.name.trim()}</option>)}
      </select></label>}
      {value.voice === 'shared-first' && <label>Shared character<select name="shared-viewpoint" disabled={disabled} value={value.authorViewpoint ?? ''} onChange={event => setValue({ ...value, authorViewpoint: event.target.value })}>
        <option value="">Choose an author-controlled character</option>
        {value.characters.filter(item => item.owner === 'author' && item.name.trim()).map((item, index) => <option key={index} value={item.name.trim()}>{item.name.trim()}</option>)}
      </select></label>}
  </>;
}
