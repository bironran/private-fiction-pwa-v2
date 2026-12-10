import { useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { storyVoices, type Voice } from './domain';
import { Dialog } from './ui';

const legacyLabels = { first: 'Selected first person', second: 'Second person', 'partner-first': 'Coauthor first person' };
const voiceLabels = { ...storyVoices, ...legacyLabels };
const firstPerson = 'Mara · “I pushed the door open and looked inside.”';
const daniel = 'Daniel · “I looked up from my desk as Mara entered.”';

const examples: Record<Voice, { you: string; ai: string; explanation: string }> = {
  third: {
    you: 'Mara · “Mara pushed the door open and looked inside.”',
    ai: 'Narrator · “Daniel looked up from his desk as she entered.”',
    explanation: 'Both narrate in third person. Character ownership and viewpoint limits still apply.',
  },
  'shared-first': {
    you: firstPerson, ai: 'Mara · “From where I stood, I could see Daniel looking up from his desk.”',
    explanation: 'Both writers narrate from the same configured author-controlled viewpoint. Agency still governs what the AI may write for Mara.',
  },
  alternating: {
    you: firstPerson, ai: daniel,
    explanation: 'You narrate as your selected character. The AI narrates from a suitable character it controls. The AI viewpoint can vary with the story.',
  },
  'alternating-fixed': {
    you: firstPerson, ai: daniel,
    explanation: 'The AI consistently narrates as the configured fixed AI character, Daniel, even if you change to another author-controlled character.',
  },
  'alternating-first-second': {
    you: firstPerson, ai: 'Daniel · “I looked up from my desk as you entered.”',
    explanation: 'The AI narrates in first person and addresses your character in second person. This mode uses one author-controlled character. “You” refers to that fictional character.',
  },
  first: {
    you: 'Mara · “I opened the door.”', ai: 'Mara · “Daniel looked up.”',
    explanation: 'This saved preset follows the selected first-person perspective when one is supplied.',
  },
  second: {
    you: '“I opened the door.”', ai: '“You see Daniel at his desk.”',
    explanation: 'This saved preset addresses the focal character as “you”.',
  },
  'partner-first': {
    you: 'Mara · “I opened the door.”', ai: 'Daniel · “I looked up.”',
    explanation: 'This saved preset uses the established Coauthor-owned focal character for the AI’s viewpoint.',
  },
};

export function VoiceExampleLink({ voice, children }: { voice: Voice; children: ReactNode }) {
  const [selected, setSelected] = useState<Voice>();
  const panelId = useId();
  const close = () => setSelected(undefined);
  return <>
    <button type="button" className="guide-link" aria-haspopup="dialog" aria-expanded={selected !== undefined}
      aria-controls={selected === undefined ? undefined : panelId} onClick={() => setSelected(voice)}>{children}</button>
    {selected && createPortal(<Dialog id={panelId} title="Narrative voice examples" className="guide-dialog voice-dialog" close={close}>
      <div className="guide-content">
        <h3>{voiceLabels[selected]}</h3>
        <label>Example<select name="voice-example" value={selected} onChange={event => setSelected(event.target.value as Voice)}>
          {Object.entries(storyVoices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          {!(voice in storyVoices) && <option value={voice}>{voiceLabels[voice]} (saved preset)</option>}
        </select></label>
        <div className="voice-pair"><small>You</small><p>{examples[selected].you}</p></div>
        <div className="card voice-pair"><small>AI</small><p>{examples[selected].ai}</p></div>
        <p>{examples[selected].explanation}</p>
        <p className="guide-note"><strong>Voice is independent of agency.</strong> Sharing a viewpoint does not automatically give the AI control over your character.</p>
      </div>
      <footer className="guide-footer"><button type="button" className="primary" onClick={close}>Done</button></footer>
    </Dialog>, document.body)}
  </>;
}
