export const storyTopics = {
  premise: ['Premise', 'the premise, mood or stakes'],
  main_characters: ['Main characters', 'one of the main characters'],
  relationships: ['Relationships', 'a relationship at the start of the story'],
  supporting_cast: ['Supporting cast', 'the supporting cast'],
  setting: ['Places & routines', 'a place or daily routine'],
  rules: ['Rules & limits', 'an important rule, cost or exception'],
  opening: ['Opening situation', 'the situation in the first scene'],
} as const;

export type StoryTopic = keyof typeof storyTopics;
export const topicOrder = Object.keys(storyTopics) as StoryTopic[];

export function readTopics(value: unknown): StoryTopic[] {
  if (!Array.isArray(value)) return [];
  return topicOrder.filter(topic => value.includes(topic));
}

export function topicMarks(source: {
  brainstorm: { topicsDiscussed?: StoryTopic[] }[];
  topicOverrides?: Partial<Record<StoryTopic, boolean>>;
}) {
  const discussed = new Set(source.brainstorm.flatMap(message => message.topicsDiscussed ?? []));
  return new Set(topicOrder.filter(topic => source.topicOverrides?.[topic] ?? discussed.has(topic)));
}
