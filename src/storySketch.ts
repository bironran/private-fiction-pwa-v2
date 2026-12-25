import { actionFor, detailKey, discussionSpan, eligiblePlanning, sameSpan, type DiscussionSpan } from './planning';
import type { Message, Receipt, Source } from './domain';
import type { StoryTopic } from './storyBuilderTopics';

const starters: Record<StoryTopic, (subject: string) => string> = {
  premise: subject => `Sketch the heart of this story${subject ? ` around ${subject}` : ''}. Who wants what, what changed this week, and what small decision will matter? Give me a specific pressure, an ordinary moment that shows why it matters, and a mood. Leave the outcome open.`,
  main_characters: subject => `Sketch ${subject || 'the main character we’re discussing'}. Give them a distinctive appearance, everyday clothes, a gesture, a way of speaking and a private ambition. Name the people who shape their days. Show what home and work or school feel like, and suggest a strength, a frustration, a possession and an upcoming commitment with story consequences.`,
  relationships: subject => `Sketch a starting relationship${subject ? ` involving ${subject}` : ''}. How did these two meet, what do they assume about each other, and what does each want? Give them a shared routine, different ways of speaking in public and private and one thing only one knows. Show a caring gesture or friction.`,
  supporting_cast: subject => `Suggest three people who would notice a change in ${subject ? `${subject}’s` : 'the lead’s'} routine. Give each a name, recognizable look or action, voice, connection and something they want. Where would we see them again? Connect two of them independently of the lead.`,
  setting: subject => `Sketch an ordinary day${subject ? ` for ${subject}` : ' in this world'}. Name the place and a route through it. Give me a sensory landmark, a familiar room, a regular encounter and an object. Suggest a recent event, a recurring activity and a future appointment. What trace of each could turn up in the scene?`,
  sensory: subject => `Sketch the physical and sensory details of ${subject || 'the important people, animals, places and objects in this story'}. Give concrete notes by subject. What makes each recognizable? Consider appearance, the sound of a voice, movement, light, sounds, smells, taste, texture, warmth, air, pressure or balance as they fit. What changes with activity or conditions? What might a regular barely notice until it changes or disappears? Choose a few telling details, including ordinary ones. Separate established details from new suggestions. Leave deliberate gaps open.`,
  rules: subject => `Sketch the everyday rules that shape what ${subject || 'people'} can do here. Give one clear limit, who enforces it, a price for breaking it, a narrow exception and a scene detail that reveals it. Who understands it and who is mistaken?`,
  opening: subject => `Sketch the instant before the story begins${subject ? ` around ${subject}` : ''}. Where and when are we, whose eyes are we using, who is there and what do they expect? Give me one sound or texture, an interruption, and a choice that stays with the writer. Describe the setup in notes.`,
};

const storyStarters = {
  main_characters: ['A character', subject => `Develop ${subject || 'the character we’re discussing'} as they are now. Give me a recognizable look, a gesture, the sound of their voice and a line in their own words. Connect something from their past to a belief or a choice. Keep any decisions that belong to me open.`],
  relationships: ['A relationship', subject => `Sketch ${subject || 'the relationship we’re discussing'} at this point in the story. What does each person expect of the other? Give me a familiar exchange, something that has changed and a small sign of trust or friction. Keep private knowledge separate.`],
  supporting_cast: ['Supporting characters', subject => `Sketch ${subject || 'the people around our lead'}. Give each an individual voice, a recognizable detail, a reason to be here and a connection or concern of their own. Use the existing cast where it fits.`],
  setting: ['A place or routine', subject => `Develop ${subject || 'a place or routine we keep returning to'}. Trace a familiar route or task. Give me a landmark, an object someone handles, a regular encounter and something that varies with the time or day.`],
  sensory: ['Sensory details', subject => `Sketch the physical and sensory details of ${subject || 'the people, animals, places and objects that matter in the current situation'} at this point in the story. Group short notes by subject. What makes each recognizable by sight, voice, movement, sound, smell, touch or taste? Consider light, temperature, airflow, pressure, weight and balance where useful. What would a regular take for granted until it changed? Ordinary details are welcome.`],
  rules: ['A world rule or limitation', subject => `Sketch ${subject || 'a rule that shapes this situation'} in everyday use. Explain the limit, cost or exception, who understands it and how we could see it at work. Respect established limits.`],
  opening: ['A forthcoming situation', subject => `Sketch ${subject || 'a possible next situation'} as a possibility. Give me the place, who could be there, what each would know and a choice I could face. Keep the outcome open. Give planning notes only and leave the story where it is.`],
} satisfies Partial<Record<StoryTopic, [string, (subject: string) => string]>>;

export type StorySketch = keyof typeof storyStarters;
export const storySketchChoices = Object.keys(storyStarters) as StorySketch[];
export const storySketchLabel = (topic: StorySketch) => storyStarters[topic][0];

export function sketchStarter(topic: StoryTopic, name = '', kind: Source['kind'] = 'project') {
  const subject = name.trim();
  if (kind === 'story') {
    if (topic === 'premise') return '';
    return storyStarters[topic][1](subject) + ' Use what the retained story establishes. Separate the known details from new suggestions. Leave unresolved questions open.';
  }
  return starters[topic](subject) + (topic === 'sensory' ? '' : ' Build on what we’ve decided. Give concrete suggestions for the gaps and leave open choices open.');
}

export function sketchReplyAuthor(source: Source, reply: Message) {
  const author = source.brainstorm.find(row => row.id === reply.replyTo && row.kind === 'author');
  if (!author || reply.kind !== 'partner' || !reply.text.trim() || reply.post) return;
  const ordinary = (message: Message) => {
    const action = actionFor(source, message) ?? message.planning;
    return !message.discussionSource && !message.idea && (!action || action.kind === 'ordinary');
  };
  if (ordinary(reply) && ordinary(author)) return author;
}

export function retainedSketchReply(source: Source, reviewed: Message, author?: Message) {
  const reply = source.brainstorm.find(row => row.id === reviewed.id);
  if (!reply || !author || !sameSpan(discussionSpan(reviewed), reply)) return;
  const currentAuthor = sketchReplyAuthor(source, reply);
  if (currentAuthor && sameSpan(discussionSpan(author), currentAuthor)) return reply;
}

export function sketchReceiptMatches(receipt: Receipt, reply: Message) {
  return receipt.source === reply.id && receipt.proposal.kind === 'background-supplement' && receipt.selection === 'accepted' &&
    (receipt.reviewFrom ? receipt.reviewFrom.some(span => sameSpan(span, reply)) : !reply.revision && receipt.proposal.text === reply.text);
}

export type CharacterMention = { name: string; from: DiscussionSpan };
export type CharacterSuggestion = { name: string; label: string; quote?: string };

export function readCharacterMentions(value: unknown, resolve: (alias: string) => { message: Message; span?: DiscussionSpan } | undefined) {
  if (!Array.isArray(value)) return [];
  const result: CharacterMention[] = [];
  for (const row of value.slice(0, 8)) {
    if (!row || typeof row.name !== 'string' || typeof row.quote !== 'string' || typeof row.source !== 'string') continue;
    const name = row.name.trim(), quote = row.quote.trim();
    if (!name || name.length > 100 || /[\r\n]/u.test(name) || !quote || quote.length > 240 || !quote.includes(name)) continue;
    const cited = resolve(row.source);
    if (!cited) continue;
    const start = cited.span?.start ?? 0;
    const text = cited.message.text.slice(start, cited.span?.end);
    const at = text.indexOf(quote);
    if (at < 0 || at !== text.lastIndexOf(quote)) continue;
    const from = { ...discussionSpan(cited.message), start: start + at, end: start + at + quote.length };
    if (!result.some(item => item.name === name && item.from.message === from.message && item.from.start === from.start)) result.push({ name, from });
  }
  return result;
}

export function discussionCharacterSuggestions(source: Source, additional: CharacterMention[] = []) {
  const eligible = new Map(eligiblePlanning(source).map(message => [message.id, message]));
  return [...source.brainstorm.flatMap(message => message.characterMentions ?? []), ...additional].flatMap(({ name, from }) => {
    const message = eligible.get(from.message);
    if (!message || !sameSpan(from, message) || (message.kind !== 'author' && message.kind !== 'partner')) return [];
    const quote = message.text.slice(from.start, from.end);
    return quote.includes(name) ? [{ name, quote, label: message.kind === 'author' ? 'Your message' : 'Coauthor suggestion' }] : [];
  }).filter((item, index, all) => all.findIndex(prior => detailKey(prior.name) === detailKey(item.name) && prior.label === item.label) === index);
}
