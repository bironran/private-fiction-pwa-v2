import { effectiveNarrativeStyle, narrativeStyleGuidance, supportsNarrativeStyle, type NarrativeStyle, type narrativeTechniques } from './narrativeStyle';

// Situations worth exploring in conversation. Leave sentence-level choices to the writer.
const angles: Partial<Record<(typeof narrativeTechniques)[number]['id'], string>> = {
  'habit-of-attention': 'what they notice first or would notice had changed',
  'inner-voice': 'a private association if allowed',
  'life-around-the-scene': 'nearby activity or a physical detail that changes what someone can hear or do',
  blocking: 'who is within earshot or reach',
  subtext: 'a line with two meanings',
  status: 'who gets a say',
  'speaking-voice': 'how a voice sounds and how its wording changes with its listener',
  aftermath: 'a changed routine',
  'care-in-action': 'a small act of care',
  'changed-repetition': 'a gesture used differently',
  'mixed-feelings': 'two feelings at once',
  'fair-clues': 'ambiguous evidence',
  pressure: 'a real constraint',
  'world-in-use': 'a custom someone relies on',
  wonder: 'what would surprise a local',
  'dry-wit': 'two earnest priorities at odds',
  'recurring-imagery': 'a recurring image',
  'independent-initiative': 'someone else’s goal',
};

function inspiration(style?: NarrativeStyle) {
  const explicit = supportsNarrativeStyle(style) ? style?.suggest : undefined;
  const enabled = effectiveNarrativeStyle(style).techniques.filter(item => item.enabled);
  const available = enabled.flatMap(({ id, from }) => {
    const words = angles[id];
    return words ? [{ words, emphasized: from.length > 0 || !!explicit?.includes(id) }] : [];
  });
  const preferred = available.filter(item => item.emphasized);
  const choices = preferred.length ? preferred : available;
  return [
    choices.length ? 'Possible angles include ' + choices.map(item => item.words).join(', ') + '.' : '',
    enabled.some(item => item.id === 'visible-reactions') ? 'Keep illustrations to observable reactions.' : '',
  ].filter(Boolean).join(' ');
}

const focus = {
  discuss: 'Stay with the latest exchange. A single example may be enough. Leave the author’s next move open.',
  project: 'Connect a premise detail to what it could change. With no starting point, invite a person, place or image instead.',
  brainstorm: 'Find what could matter now. Check the latest action and who knows what before suggesting a consequence.',
};

export function conversationCraft(surface: keyof typeof focus, style?: NarrativeStyle) {
  return [
    'Answer the request first. In open exploration, show how one story detail could matter in a line, gesture or choice.',
    focus[surface], inspiration(style),
    'Keep passing thoughts in reply. Respect ownership and refusals. Offer first. Ask one question only if it would change the suggestion. Let a complete answer stand.',
  ].filter(Boolean).join(' ');
}

export function compareStyleGuidance(current?: NarrativeStyle, alternate?: NarrativeStyle) {
  return {
    prose: narrativeStyleGuidance(current) !== narrativeStyleGuidance(alternate),
    conversation: conversationCraft('discuss', current) !== conversationCraft('discuss', alternate),
  };
}
