import { expect, test } from 'vitest';
import { emptyDerived, ideaScopes, initialGlobals, newSource, type Message, type Proposal, type Source } from '../src/domain';
import { classifyIdea, importanceLabels, postGate, routeReply, type Threshold } from '../src/participation';
import { packet } from '../src/prompts';

const now = 2_000_000;
const reply = 'The empty cup is doing all the talking.';
function history(count: number) {
  const source = newSource('The empty cup', 'story', initialGlobals().settings);
  source.turns = Array.from({ length: count }, (_, index) => ({ id: `turn-${index}`, version: `v${index}`,
    input: `Author input ${index}`, prose: `Retained prose ${index}`, mode: index === 3 ? 'instruct' : 'write', pov: '', generated: true }));
  return source;
}
const post = (id: string, version: string, text = ''): Message => ({ id, kind: 'partner', post: version, text, at: now });

test('routes every reply label at the captured threshold, with quiet and metadata recovery', () => {
  const gate = postGate(history(1), now);
  for (const threshold of importanceLabels.slice(2) as Threshold[]) {
    for (const [index, importance] of importanceLabels.entries()) {
      expect(routeReply(reply, importance, { ...gate, threshold })).toMatchObject({ importance, label: importance,
        provenance: 'supplied', route: index < 2 ? 'discarded' : index < importanceLabels.indexOf(threshold) ? 'unshown' : 'visible' });
    }
  }
  for (const value of [undefined, null, ' \t']) {
    expect(routeReply(reply, value, { ...gate, threshold: 'important' })).toEqual({ importance: 'interesting', label: undefined,
      provenance: 'defaulted/missing', route: 'unshown' });
  }
  expect(routeReply(reply, '  CriTIcaL  ', gate)).toMatchObject({ importance: 'critical', route: 'visible', provenance: 'normalized' });
  expect(routeReply(reply, 'story text in place of a label', gate)).toMatchObject({ importance: 'interesting', provenance: 'defaulted/invalid' });
  expect(routeReply(' \n ', 'critical', gate).route).toBe('quiet');
});

test('a combined question or request for ideas bypasses conversation while ordinary one-turn direction stays automatic', () => {
  const source = history(1);
  const gate = (text: string) => postGate(source, now, { at: now, id: 'linked-author', kind: 'author', text });
  expect(gate('Let her finish. What do you think?').solicitation).toEqual({ conversation: true, ideas: false });
  expect(gate('Could you suggest a different ending?').solicitation).toEqual({ conversation: false, ideas: true });
  expect(gate('Any ideas?').solicitation.ideas).toBe(true);
  expect(gate('Can you keep him outside this turn?').solicitation).toEqual({ conversation: false, ideas: false });
  expect(gate('She asked him, “Are you coming?”').solicitation).toEqual({ conversation: false, ideas: false });
  expect(routeReply(reply, 'trivial', gate('What do you think?')).route).toBe('visible');
});

test.each([
  ['Also, please weigh in on the last line.', true, false],
  ['Please share your thoughts on her reaction.', true, false],
  ['Could you give me your opinion?', true, false],
  ['I’d love your honest take on the pause.', true, false],
  ['I’m curious what you think.', true, false],
  ['Does her reaction feel earned?', true, false],
  ['Would it be stronger if she waited?', true, false],
  ['Could I get two alternatives for the ending?', false, true],
  ['Can you share some suggestions for the opening?', false, true],
  ['Could you think of a better ending?', false, true],
  ['I’d love a few ideas for the opening.', false, true],
  ['Any suggestions', false, true],
  ['Any ideas for how to end this scene?', false, true],
  ['Keep the lines short. Also, I’d like your feedback. Could I hear a few ideas?', true, true],
  ['Can you give her two options and have her turn both down?', false, false],
  ['Could you offer him other options before she leaves?', false, false],
  ['I’d love to have her stay outside this turn.', false, false],
  ['Please keep him outside this turn.', false, false],
  ['For the next reply, slow down.', false, false],
  ['Can you suggest to her that he was wrong?', false, false],
  ['She asked, “Wait. Does her reaction feel earned?”', false, false],
  ["'What do you think?' she asked him.", false, false],
  ['> What do you think?\nLeave the question unanswered.', false, false],
])('recognizes explicit combined solicitation in %j', (text, conversation, ideas) => {
  const gate = postGate(history(1), now, { at: now, id: 'linked-author', kind: 'author', text });
  expect(gate.solicitation).toEqual({ conversation, ideas });
  expect(routeReply(reply, 'trivial', gate).route).toBe(conversation || ideas ? 'visible' : 'discarded');
});

test('gives Writing Coauthor idea-only proposals with their current disposition and keeps them out of narration', () => {
  const source = history(2);
  const proposal = (id: string, text: string): Proposal => ({ id, kind: 'idea', state: 'later', text });
  const saved = proposal('saved', 'Leave a lantern on the step.');
  const dismissed = proposal('dismissed', 'Have the lantern go out.');
  const removed = proposal('removed', 'Let there be thunder.');
  const revision = { ...proposal('revision', 'Make the lantern brighter.'), target: 'lantern', before: saved.text };
  source.writing.push({ ...post('idea-only', 'v0'), proposals: [saved, dismissed] },
    { ...post('superseded', 'replaced-v'), proposals: [proposal('stale', 'Start the fire.')] },
    { ...post('pending', 'v1'), proposals: [proposal('pending', 'Let the moth settle.'), removed, revision] });
  source.receipts.push({ id: saved.id, proposal: saved, selection: 'accepted', object: 'lantern' },
    { id: dismissed.id, proposal: dismissed, selection: 'rejected' },
    { id: removed.id, proposal: removed, selection: 'accepted', object: 'lost-id' });
  source.ideas.push({ id: 'lantern', text: 'Leave a dim lantern inside.', updated: now, state: 'later' });
  const prepared = (task: 'post' | 'discuss' | 'narrative') => packet(task, source, emptyDerived(), undefined,
    undefined, undefined, task === 'post' ? { post: postGate(source, now) } : undefined);
  for (const task of ['post', 'discuss'] as const) {
    const request = prepared(task);
    const input = JSON.parse(request.messages[1].content);
    expect(request.messages[0].content).toContain('Avoid pitching the same idea as new.');
    expect(input.writingDiscussion).toEqual([]);
    expect(input.activeIdeas).toEqual([]);
    expect(input.recentPresentedIdeas).toMatchObject([
      { proposalId: saved.id, text: saved.text, disposition: 'accepted', currentIdea: { id: 'lantern', state: 'later', text: 'Leave a dim lantern inside.', eligibleNow: false } },
      { proposalId: dismissed.id, text: dismissed.text, disposition: 'dismissed' },
      { proposalId: 'pending', text: 'Let the moth settle.', disposition: 'unreviewed' },
      { proposalId: removed.id, text: removed.text, disposition: 'removed' },
      { proposalId: revision.id, text: revision.text, disposition: 'stale', currentIdea: { id: 'lantern' } },
    ]);
    expect(input.recentPresentedIdeas[3]).not.toHaveProperty('currentIdea');
  }
  const narrative = prepared('narrative').messages[1].content;
  expect(JSON.parse(narrative).activeIdeas).toEqual([]);
  expect(narrative).not.toContain('lantern');
  expect(narrative).not.toContain('moth');
  const currentIdea = () => JSON.parse(prepared('post').messages[1].content).recentPresentedIdeas[0].currentIdea;
  source.ideas[0].state = 'now';
  expect(currentIdea()).toMatchObject({ state: 'now', eligibleNow: true });
  expect(JSON.parse(prepared('narrative').messages[1].content).activeIdeas).toEqual(['Leave a dim lantern inside.']);
  source.ideas[0].duration = 'few-turns';
  source.turns.push(history(3).turns[2]);
  expect(currentIdea()).toMatchObject({ state: 'now', eligibleNow: false });
  expect(JSON.parse(prepared('narrative').messages[1].content).activeIdeas).toEqual([]);
  source.ideas[0].state = 'done';
  expect(currentIdea()).toMatchObject({ state: 'done', eligibleNow: false });
});

test('recent presented-idea context is deduplicated and bounded by count and text', () => {
  const source = history(1);
  for (let index = 0; index < 10; index++) {
    const proposal: Proposal = { id: `idea-${index}`, kind: 'idea', state: 'later', text: `${index} ${'x'.repeat(1_000)}` };
    source.writing.push({ ...post(`message-${index}`, 'v0'), proposals: [proposal, proposal] });
  }
  const request = packet('post', source, emptyDerived());
  expect(request.omitted).toEqual(['part of presented idea', 'older presented ideas']);
  const { recentPresentedIdeas } = JSON.parse(request.messages[1].content);
  expect(recentPresentedIdeas.map((idea: { text: string }) => idea.text)).toEqual(
    Array.from({ length: 8 }, (_, index) => `${index + 2} ${'x'.repeat(498)}`));
});

test('counts retained conversation separately from idea exposure and bounds turn and time replenishment', () => {
  const source = history(3);
  const visible = post('direct', 'v0', reply);
  source.writing.push({ ...visible, post: undefined, anchor: { version: 'v0', ordinal: 1, preview: '' } });
  const idea = { id: 'plot1', kind: 'idea', state: 'later', text: 'She discovers a second station.', ideaType: 'plot' } as const;
  source.writing.push({ ...post('idea-only', 'v1'), proposals: [idea] });
  const decide = (conversation: 'quiet' | 'natural' | 'chatty', ideas: 'selective' | 'natural' | 'inventive', time = now) =>
    postGate({ ...source, partnership: { ...source.partnership, participation: { conversation, ideas } } }, time);
  expect(decide('quiet', 'selective')).toMatchObject({ threshold: 'critical', anchor: { index: 0, version: 'v0' },
    opportunities: { global: 'important', small: 'worthwhile', medium: 'interesting', large: 'important' } });
  expect(decide('natural', 'natural').threshold).toBe('interesting');
  expect(decide('chatty', 'inventive').threshold).toBe('worthwhile');
  const captured = packet('post', source, emptyDerived(), undefined, undefined, undefined, { post: decide('quiet', 'selective') });
  expect(captured.messages[0].content).toContain('only critical contributions will be shown');
  expect(captured.messages[0].content).toContain('small worthwhile, medium interesting, large important');
  expect(decide('quiet', 'selective', now - 90_000).threshold).toBe('critical');
  expect(decide('quiet', 'selective', now + 60_000_000).threshold).toBe('important');
  source.turns[1] = { ...source.turns[1], version: 'replacement' };
  expect(decide('quiet', 'selective').opportunities.global).toBe('worthwhile');
  source.turns = source.turns.slice(0, 2);
  expect(decide('natural', 'natural').threshold).toBe('important');
});

test('a run without ideas sends worthwhile opportunities alongside a strict conversation threshold', () => {
  const source = history(6);
  source.partnership.participation = { conversation: 'quiet', ideas: 'selective' };
  source.writing.push(post('recent conversation', 'v4', reply));
  const gate = postGate(source, now);
  expect(gate).toMatchObject({ threshold: 'critical', ideaFreeTurns: 5,
    opportunities: { global: 'worthwhile', small: 'worthwhile', medium: 'worthwhile', large: 'worthwhile' } });
  const prepared = packet('post', source, emptyDerived(), undefined, undefined, undefined, { post: gate });
  expect(prepared.messages[0].content).toContain('small worthwhile, medium worthwhile, large worthwhile');
  expect(prepared.messages[0].content).toContain('A worthwhile opportunity welcomes a useful detail at that scale.');
  expect(JSON.parse(prepared.messages[1].content)).not.toHaveProperty('recentPresentedIdeas');
});

test('maps each idea locally and adapts slowly to deduplicated retained Writing receipts', () => {
  expect(ideaScopes).toEqual({ 'emotional-glimmer': 'small', playful: 'small', texture: 'small', 'world-enrichment': 'small',
    scene: 'medium', atmosphere: 'medium', 'world-background': 'medium', 'character-development': 'large',
    'relationship-development': 'large', plot: 'large', 'world-rules': 'large' });
  for (const [type, scope] of Object.entries(ideaScopes)) expect(classifyIdea(type)).toEqual({ type, scope, provenance: 'supplied' });
  expect(classifyIdea(' large ')).toMatchObject({ scope: 'unclassified', provenance: 'invalid' });
  expect(classifyIdea(undefined)).toMatchObject({ scope: 'unclassified', provenance: 'missing' });
  const source = history(3);
  source.partnership.participation = { conversation: 'quiet', ideas: 'selective' };
  const idea = { id: 'p1', kind: 'idea', state: 'later', text: 'A nervous habit.', ideaType: 'texture' } as const;
  const second = { ...idea, id: 'p2', text: 'A light joke.', ideaType: 'playful' } as const;
  source.writing.push({ ...post('idea-only', 'v1'), proposals: [idea, second] });
  source.brainstorm.push({ ...post('brainstorm', 'v2'), proposals: [{ ...idea, id: 'other', ideaType: 'plot' }] });
  source.receipts.push({ id: idea.id, proposal: idea, selection: 'rejected' });
  expect(postGate(source, now).opportunities.small).toBe('important');
  source.writing.push({ ...post('repeated-card', 'v1'), proposals: [idea] });
  expect(postGate(source, now).opportunities.small).toBe('important');
  source.receipts.push({ id: second.id, proposal: second, selection: 'rejected' });
  expect(postGate(source, now).opportunities.small).toBe('critical');
  source.writing.push({ ...post('legacy', 'v2'), proposals: [{ ...idea, id: 'legacy', ideaType: undefined }] });
  expect(postGate(source, now).opportunities.large).toBe('interesting');
});

test('supplies the exact retained Post span and reports exceptional omissions within the budget', () => {
  const source: Source = history(15);
  source.writing.push(post('surviving', 'v2', reply), post('superseded', 'deleted-v', 'A replaced reaction.'),
    { id: 'historical', kind: 'author', at: now, text: 'Keep the mood playful.', anchor: { version: 'deleted-v', ordinal: 8, preview: 'Deleted story material.' } },
    { ...post('idea-only', 'v10'), proposals: [{ id: 'idea', kind: 'idea', state: 'later', text: 'A playful option.', ideaType: 'playful' }] });
  const gate = postGate(source, now);
  expect(gate.anchor).toEqual({ index: 2, version: 'v2' });
  const prepared = packet('post', source, emptyDerived(), undefined, undefined, undefined, { post: gate });
  const input = JSON.parse(prepared.messages[1].content);
  expect(input.recent.map((turn: { version: string }) => turn.version)).toEqual(source.turns.slice(2).map(turn => turn.version));
  expect(input.recent.slice(0, 2)).toMatchObject([{ historical: true }, { input: 'Author input 3', mode: 'instruct' }]);
  expect(input.writingDiscussion).toEqual([{ speaker: 'partner', text: reply },
    { speaker: 'author', text: 'Keep the mood playful.', anchor: 'Deleted turn 8', historical: true }]);
  expect(prepared.postContext?.omitted).toEqual([]);
  for (const turn of source.turns) turn.prose += ' x'.repeat(5000);
  const oversized = packet('post', source, emptyDerived(), undefined, undefined, undefined, { post: gate });
  expect(oversized.postContext?.covered[0].firstVersion).toBe('v2');
  expect(oversized.postContext?.covered.at(-1)?.lastVersion).toBe('v14');
  expect(oversized.postContext?.omitted.length).toBeGreaterThan(0);
  expect(oversized.postContext?.truncated).toContain(3);
  expect(JSON.stringify(JSON.parse(oversized.messages[1].content).recent).length).toBeLessThanOrEqual(52_001);
});
