import { detailKey, discussionSpan, eligiblePlanning, sameSpan, type DiscussionSpan } from './planning';
import type { Message, Source } from './domain';
import type { StoryTopic } from './storyBuilderTopics';

const starters: Record<StoryTopic, (subject: string) => string> = {
  premise: subject => `Sketch the heart of this story${subject ? ` around ${subject}` : ''}. Who wants what, what changed this week, and what small decision will matter? Give me a specific pressure, an ordinary moment that shows why it matters, and a mood. Leave the outcome open.`,
  main_characters: subject => `Sketch ${subject || 'the main character we’re discussing'}. Give them a distinctive appearance, everyday clothes, a gesture, a way of speaking and a private ambition. Name the people who shape their days. Show what home and work or school feel like, and suggest a strength, a frustration, a possession and an upcoming commitment with story consequences.`,
  relationships: subject => `Sketch a starting relationship${subject ? ` involving ${subject}` : ''}. How did these two meet, what do they assume about each other, and what does each want? Give them a shared routine, different ways of speaking in public and private and one thing only one knows. Show a caring gesture or friction.`,
  supporting_cast: subject => `Suggest three people who would notice a change in ${subject ? `${subject}’s` : 'the lead’s'} routine. Give each a name, recognizable look or action, voice, connection and something they want. Where would we see them again? Connect two of them independently of the lead.`,
  setting: subject => `Sketch an ordinary day${subject ? ` for ${subject}` : ' in this world'}. Name the place and a route through it. Give me a sensory landmark, a familiar room, a regular encounter and an object. Suggest a recent event, a recurring activity and a future appointment. What trace of each could turn up in the scene?`,
  rules: subject => `Sketch the everyday rules that shape what ${subject || 'people'} can do here. Give one clear limit, who enforces it, a price for breaking it, a narrow exception and a scene detail that reveals it. Who understands it and who is mistaken?`,
  opening: subject => `Sketch the instant before the story begins${subject ? ` around ${subject}` : ''}. Where and when are we, whose eyes are we using, who is there and what do they expect? Give me one sound or texture, an interruption, and a choice that stays with the writer. Describe the setup in notes.`,
};

export function sketchStarter(topic: StoryTopic, name = '') {
  return starters[topic](name.trim()) + ' Build on what we’ve decided. Give concrete suggestions for the gaps and leave open choices open.';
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
