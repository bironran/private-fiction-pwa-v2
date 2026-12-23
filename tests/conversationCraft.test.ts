import { expect, test } from 'vitest';
import { authoredOpening, emptyDerived, initialGlobals, newSource, type Message, type Model } from '../src/domain';
import { effectiveNarrativeStyle, narrativeProfiles, narrativeStyleGuidance, narrativeTechniques } from '../src/narrativeStyle';
import { packet, projectSuggestionRequest } from '../src/prompts';
import { conversationCraft } from '../src/conversationCraft';

const settings = initialGlobals().settings;
const model: Model = { provider: 'venice', id: 'google-gemma-4-31b-it' };
const author: Message = { id: 'm', text: 'Where could we take this?', at: 1, kind: 'author' };
const style = { profiles: ['stage', 'dialogue', 'drama'] };

test('ordinary planning gets one short cue with the saved effective choices', () => {
  for (const kind of ['project', 'story'] as const) {
    const source = newSource('River post', kind, settings);
    source.narrativeStyle = style;
    if (kind === 'story') {
      source.writingInstructions = 'CUSTOM_ONLY';
      source.turns = [authoredOpening('The post boat is tied up for winter.')];
    }
    source.brainstorm = [{ ...author, id: 'earlier', text: 'Keep this a comedy.' }, author];
    const [system, user] = packet('brainstorm', source, emptyDerived(), undefined, author, undefined,
      { systemPromptVersion: '2.3', model }).messages;
    const cue = conversationCraft(kind === 'project' ? 'project' : 'brainstorm', style);
    expect(system.content.split(cue)).toHaveLength(2);
    expect(system.content).not.toContain(narrativeStyleGuidance(style));
    expect(JSON.stringify([system, user])).not.toContain('CUSTOM_ONLY');
    expect(user.content).toContain('Keep this a comedy.');
    expect(Object.keys(JSON.parse(user.content)).at(-1)).toBe('currentAuthor');
    expect(JSON.parse(user.content).currentAuthor).toBe(author.text);
    expect(user.content).not.toContain(cue);
    expect(user.content).not.toContain('"profiles"');
  }
});

test('one interpretation of overrides, visible reactions and shared techniques', () => {
  const plan = (s?: Parameters<typeof effectiveNarrativeStyle>[0]) => conversationCraft('brainstorm', s);
  expect(plan()).toContain('what they notice first');
  expect(plan({ profiles: ['unknown-profile'] })).toBe(plan());
  expect(plan({ suggest: ['cadence', 'compress', 'linger', 'omission', 'room-to-reply'] })).toBe(plan());
  expect(plan(style).split('a line with two meanings')).toHaveLength(2);
  expect(plan({ profiles: [...style.profiles].reverse() })).toBe(plan(style));
  const outside = plan({ ...style, suggest: ['visible-reactions', 'dry-wit'], omit: ['subtext'] });
  expect(outside).toContain('observable reactions');
  expect(outside).toContain('earnest priorities');
  expect(outside).not.toMatch(/two meanings|two feelings|private association/);
  expect(plan({ omit: narrativeTechniques.map(t => t.id) })).not.toContain('Possible angles');
  for (const { id, name } of narrativeProfiles) {
    const cue = plan({ profiles: [id] });
    expect(cue).not.toBe(plan());
    expect(cue).not.toContain(name);
  }
});

test('dedicated tasks and earlier versions stay outside ordinary planning', () => {
  const story = newSource('Jetty', 'story', settings);
  const project = newSource('Summer', 'project', settings);
  story.narrativeStyle = project.narrativeStyle = style;
  const beta = { systemPromptVersion: '2.3' as const, model };
  const planning = packet('brainstorm', story, emptyDerived(), undefined, author, undefined, beta).messages[0].content;
  const marker = 'In open exploration,';
  expect(planning).toContain(marker);
  for (const other of [
    packet('brainstorm', story, emptyDerived(), undefined, { ...author, idea: 'linked' }, undefined, beta),
    packet('brainstorm', project, emptyDerived(), undefined, author, undefined, {
      ...beta, adaptationDiscussion: { coverage: 'excerpt', sections: [{ title: 'Port', text: 'Only a draft.' }] },
    }),
    packet('brainstorm', story, emptyDerived(), undefined, undefined, undefined, beta),
    packet('brainstorm', story, emptyDerived(), undefined, author, undefined, { ...beta, systemPromptVersion: '2.1' }),
    packet('brainstorm', project, emptyDerived(), undefined, author, undefined, { ...beta, systemPromptVersion: '2.2' }),
    packet('discuss', story, emptyDerived(), undefined, author, { title: 'An earlier scene' }, beta),
    packet('post', story, emptyDerived(), undefined, author, undefined, beta),
    packet('narrative', story, emptyDerived(), undefined, undefined, undefined, beta),
    packet('summary', story, emptyDerived(), undefined, undefined, undefined, beta),
  ]) expect(JSON.stringify(other.messages)).not.toContain(marker);
  const setup = packet('brainstorm', project, emptyDerived(), undefined, { ...author, text: projectSuggestionRequest }, undefined, beta);
  expect(setup.messages[0].content).not.toContain(marker);
  expect(setup.messages[0].content).toContain(narrativeStyleGuidance(style));
});

test('standalone Discuss uses the live exchange and preserves Writing boundaries', () => {
  const story = newSource('The last letter', 'story', settings);
  story.narrativeStyle = style;
  story.writingInstructions = 'CUSTOM_ONLY';
  story.turns = [authoredOpening('The boat had left an hour ago.')];
  story.writing = [{ ...author, id: 'w0', text: 'WRITING_HISTORY' }, author];
  story.brainstorm = [{ ...author, id: 'b0', text: 'UNACCEPTED_BRAINSTORM' }];
  const build = (version: '2.1' | '2.2' | '2.3', message = author) =>
    packet('discuss', story, emptyDerived(), undefined, message, undefined, { systemPromptVersion: version, model }).messages;
  const [system, user] = build('2.3');
  expect(system.content.split(conversationCraft('discuss', style))).toHaveLength(2);
  expect(system.content).not.toContain(narrativeStyleGuidance(style));
  expect(user.content).toContain('WRITING_HISTORY');
  expect(user.content).toContain('an hour ago');
  expect(JSON.stringify([system, user])).not.toMatch(/CUSTOM_ONLY|UNACCEPTED_BRAINSTORM/);
  expect(JSON.parse(user.content).currentAuthor).toBe(author.text);
  for (const other of [build('2.1'), build('2.2'), build('2.3', { ...author, idea: 'linked' })]) {
    expect(other[0].content).not.toContain('In open exploration,');
  }
});
