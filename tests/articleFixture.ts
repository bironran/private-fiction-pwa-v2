export const articles = [
  { slug: 'ai-roleplay', title: 'Private AI roleplay without a subscription', label: 'Private AI roleplay without a subscription', related: ['cost', 'character-agency'],
    body: 'One possibility is a forgery.', art: 'writing.webp', demo: 'writing' },
  { slug: 'story-memory', title: 'How does an AI story remember what happened?', label: 'How story memory works', related: ['story-builder', 'character-agency'],
    body: 'Someone might close the book again before the ticket falls out.', art: 'situations.webp' },
  { slug: 'character-agency', title: 'How to keep control of your character in AI roleplay', label: 'Keeping control of your character', related: ['ai-roleplay', 'story-memory'],
    body: 'Ivo has taken a risk.', art: 'writing.webp', demo: 'writing' },
  { slug: 'story-builder', title: 'Plan a story from one line and give its characters a history', label: 'Planning stories and creating characters', related: ['story-memory', 'models'],
    body: 'Mara knew who it was before she switched on the light.', art: 'story-builder.webp', demo: 'story-builder-premise' },
  { slug: 'cost', title: 'How much does AI writing cost?', label: 'How much does AI writing cost?', related: ['models', 'ai-roleplay'],
    body: 'the same twenty requests cost $0.68.', demo: 'writing' },
  { slug: 'models', title: 'Choosing an AI model for fiction and roleplay', label: 'Choosing an AI model', related: ['cost', 'privacy'],
    body: 'Does Ivo have a way of speaking you could recognize without a dialogue tag?', art: 'brainstorm.webp' },
  { slug: 'privacy', title: 'Where do my stories go when I use Private Fiction?', label: 'How your stories stay private', related: ['models', 'ai-roleplay'],
    body: 'The export has its own passphrase.' },
] as const satisfies ReadonlyArray<{
  slug: string; title: string; label: string; related: readonly string[]; body: string; art?: string; demo?: string;
}>;
