export type NarrativeStyle = { profiles?: string[]; suggest?: string[]; omit?: string[] };

export const narrativeTechniques = [
  { id: "habit-of-attention", name: "Habit of attention", cue: "Notice what this person’s history and present concern make hard to ignore." },
  { id: "inner-voice", name: "Inner voice", cue: "Where viewpoint and ownership allow, slip a private thought or association into the narration in that character’s own idiom." },
  { id: "visible-reactions", name: "Visible reactions", cue: "Keep feeling perceptible through words, movement and choices. Leave private thoughts off the page." },
  { id: "life-around-the-scene", name: "Life around the scene", cue: "Keep the surroundings alive through nearby work, sound or movement that touches the moment." },
  { id: "blocking", name: "Blocking", cue: "Use reach, distance or position to show who can do what." },
  { id: "subtext", name: "Subtext", cue: "Let a practical remark carry an unstated personal stake." },
  { id: "status", name: "Status", cue: "Notice who sets the pace or gives ground when that changes." },
  { id: "speaking-voice", name: "Speaking voice", cue: "Let each speaker’s syntax and evasions depend on the listener." },
  { id: "linger", name: "Linger", cue: "Give a telling instant room to register before moving on." },
  { id: "compress", name: "Compress", cue: "Pass quickly over routine motion while preserving decisions and costs." },
  { id: "cadence", name: "Cadence", cue: "Let changes of attention shape sentence rhythm." },
  { id: "aftermath", name: "Aftermath", cue: "Give a consequence space in an ordinary task or pause." },
  { id: "care-in-action", name: "Care in action", cue: "Let a small kindness or withheld habit reveal familiarity." },
  { id: "changed-repetition", name: "Changed repetition", cue: "Let an established detail recur with a changed meaning when it fits." },
  { id: "omission", name: "Omission", cue: "Trust the reader with implications once the evidence is clear." },
  { id: "mixed-feelings", name: "Mixed feelings", cue: "Allow a small, awkward or unexpected feeling alongside the obvious one where the agreement permits." },
  { id: "fair-clues", name: "Fair clues", cue: "Let an existing discrepancy be seen. Keep suspicion distinct from proof." },
  { id: "pressure", name: "Pressure", cue: "Show how an established risk narrows the available choices." },
  { id: "world-in-use", name: "World in use", cue: "Show an established custom in everyday use." },
  { id: "wonder", name: "Wonder", cue: "Give the unfamiliar a familiar measure, then let its scale surprise." },
  { id: "dry-wit", name: "Dry wit", cue: "Let the mismatch between serious priorities supply the humor." },
  { id: "recurring-imagery", name: "Recurring imagery", cue: "Draw a spare image from this world and let it carry feeling." },
  { id: "independent-initiative", name: "Independent initiative", cue: "Let a Coauthor character act on a small want of their own when there is room." },
  { id: "room-to-reply", name: "Room to reply", cue: "Give the other writer a natural opening when a response matters." },
] as const;

export const narrativeProfiles = [
  { id: "close", name: "Close narration",
    description: "Experience a difficult moment from inside one mind.", techniques: ["habit-of-attention", "inner-voice", "life-around-the-scene", "linger"] },
  { id: "stage", name: "Theatrical tension",
    description: "Make public composure and private intention pull apart.", techniques: ["inner-voice", "blocking", "subtext", "status"] },
  { id: "action", name: "Action",
    description: "Keep the route and the changing risk easy to follow.", techniques: ["blocking", "compress", "cadence", "pressure"] },
  { id: "slow", name: "Slow burn",
    description: "Let a relationship change through small, deniable acts.", techniques: ["subtext", "care-in-action", "changed-repetition", "mixed-feelings"] },
  { id: "suspense", name: "Suspense",
    description: "Give the reader enough evidence to anticipate trouble.", techniques: ["life-around-the-scene", "omission", "fair-clues", "pressure"] },
  { id: "discovery", name: "Discovery",
    description: "Make a place feel inhabited before explaining it.", techniques: ["habit-of-attention", "life-around-the-scene", "world-in-use", "wonder"] },
  { id: "aftermath", name: "Quiet aftermath",
    description: "Allow the consequences of an event to register.", techniques: ["linger", "aftermath", "care-in-action", "omission"] },
  { id: "wit", name: "Dry comedy",
    description: "Find humor in a character’s serious priorities.", techniques: ["status", "speaking-voice", "cadence", "dry-wit"] },
  { id: "lyric", name: "Lyrical prose",
    description: "Let rhythm and recurring images carry feeling.", techniques: ["life-around-the-scene", "cadence", "changed-repetition", "recurring-imagery"] },
  { id: "exchange", name: "Quick exchange",
    description: "Keep turns responsive with a clear opportunity to act.", techniques: ["blocking", "speaking-voice", "independent-initiative", "room-to-reply"] },
  { id: "drama", name: "Drama",
    description: "Let small changes in feeling and what remains unsaid take time.", techniques: ["inner-voice", "subtext", "linger", "mixed-feelings"] },
  { id: "dialogue", name: "Dialogue",
    description: "Give each speaker a purpose, a voice and a way to change the exchange.", techniques: ["subtext", "status", "speaking-voice", "independent-initiative"] },
] as const;

const naturalTechniques = ["habit-of-attention", "inner-voice", "life-around-the-scene", "mixed-feelings"];

const profileIds = narrativeProfiles.map(profile => profile.id);
const techniqueIds = narrativeTechniques.map(technique => technique.id);
export const featuredNarrativeProfiles = ['drama', 'dialogue', 'action'];
const ordered = (allowed: readonly string[], values?: string[]) => allowed.filter(value => values?.includes(value));
const nonempty = (values: string[]) => values.length ? values : undefined;
const interiority = ['inner-voice', 'mixed-feelings'];
const conflictingChoices = (suggest?: string[], omit?: string[]) => Boolean(suggest?.some(id => omit?.includes(id)) ||
  (suggest?.includes('visible-reactions') && suggest.some(id => interiority.includes(id))));

export function supportsNarrativeStyle(style?: NarrativeStyle) {
  if (style === undefined) return true;
  if (!style || typeof style !== 'object' || Array.isArray(style) ||
      Object.keys(style).some(key => !['profiles', 'suggest', 'omit'].includes(key))) return false;
  const known = (ids: unknown, allowed: readonly string[]) => ids === undefined ||
    (Array.isArray(ids) && ids.every(id => allowed.includes(id)));
  return known(style.profiles, profileIds) && known(style.suggest, techniqueIds) && known(style.omit, techniqueIds) &&
    !conflictingChoices(style.suggest, style.omit);
}

export function normalizeNarrativeStyle(style?: NarrativeStyle): NarrativeStyle | undefined {
  const profiles = nonempty(ordered(profileIds, style?.profiles));
  const omit = nonempty(ordered(techniqueIds, style?.omit));
  const suggest = nonempty(ordered(techniqueIds, style?.suggest));
  if (conflictingChoices(suggest, omit)) {
    throw new Error('Choose compatible technique options before saving.');
  }
  return profiles || suggest || omit ? { profiles, suggest, omit } : undefined;
}

export function effectiveNarrativeStyle(style?: NarrativeStyle) {
  const supported = supportsNarrativeStyle(style) ? style : undefined;
  const profiles = narrativeProfiles.filter(profile => supported?.profiles?.includes(profile.id));
  const suggested = supported?.suggest ?? [];
  const omitted = supported?.omit ?? [];
  const allowed = (id: string) => !omitted.includes(id) &&
    (!suggested.includes('visible-reactions') || omitted.includes('visible-reactions') || !interiority.includes(id));
  const techniques = narrativeTechniques.map(technique => {
    const natural = naturalTechniques.includes(technique.id);
    const from = profiles.filter(profile => (profile.techniques as readonly string[]).includes(technique.id));
    const enabled = allowed(technique.id) && (natural || from.length > 0 || suggested.includes(technique.id));
    return { ...technique, natural, from, enabled };
  });
  return { profiles, techniques };
}

export function narrativeStyleLabel(style?: NarrativeStyle) {
  if (!supportsNarrativeStyle(style)) return 'Requires a newer app';
  const { profiles } = effectiveNarrativeStyle(style);
  if (profiles.length > 3) return `${profiles.length} profiles`;
  if (profiles.length) {
    const order = [...featuredNarrativeProfiles, ...profileIds.filter(id => !featuredNarrativeProfiles.includes(id))];
    return order.flatMap(id => profiles.filter(profile => profile.id === id).map(profile => profile.name)).join(' + ');
  }
  return style?.suggest?.length || style?.omit?.length ? 'Custom techniques' : 'Natural';
}

const styleAuthority = 'These are craft suggestions. Follow the writing agreement, established story, current directions, active Director and compatible writingInstructions first. Keep reserved choices and inner lives with their owners.';
const naturalStance = 'Let the author’s contribution matter. A short contribution can invite developed prose. Let the moment set the balance of action, talk, description and reflection. A quiet exchange can be complete.';
const optionalEmphases = 'Use the following possibilities only where the moment invites them. Blend them as attention changes. Keep the established voice. They never require an event, a mood shift or a list of beats.';
export const fixedVoiceHandoff = 'Keep the speakers and actors of the literal Write contribution as supplied, including explicit names and dialogue tags. Use the captured author selection and established context to resolve an untagged “I” or line only when they support it. With no clear source, leave the attribution open. In your continuation, narrate in first person as fixedAIViewpoint. Quoted speakers keep their own voices. Follow the agreed agency for any further words or choices.';

export const narrativeTechniqueGroups = [
  { label: 'Perception', ids: naturalTechniques },
  { label: 'Emotional distance', when: 'For emotional distance', ids: ['visible-reactions', 'linger', 'aftermath', 'care-in-action', 'changed-repetition', 'omission'] },
  { label: 'Interaction', when: 'When people interact', ids: ['subtext', 'status', 'speaking-voice', 'independent-initiative', 'room-to-reply'] },
  { label: 'Movement and pace', when: 'For movement and pace', ids: ['blocking', 'compress', 'cadence', 'pressure'] },
  { label: 'Setting and clues', when: 'When interpreting a place or a clue', ids: ['fair-clues', 'world-in-use', 'wonder'] },
  { label: 'Tone', when: 'When the tone allows', ids: ['dry-wit', 'recurring-imagery'] },
];

export function narrativeStyleGuidance(style?: NarrativeStyle) {
  const { techniques } = effectiveNarrativeStyle(style);
  const enabled = techniques.filter(technique => technique.enabled);
  const natural = enabled.filter(technique => technique.natural).map(technique => technique.cue).join(' ');
  const extras = narrativeTechniqueGroups.flatMap(({ when, ids }) => {
    if (!when) return [];
    const cues = enabled.filter(technique => ids.includes(technique.id)).map(technique => technique.cue);
    return cues.length ? [when + ' — ' + cues.join(' ')] : [];
  });
  const common = [styleAuthority, naturalStance, natural].filter(Boolean);
  return extras.length ? [...common, optionalEmphases, ...extras].join('\n') : common.join(' ');
}
