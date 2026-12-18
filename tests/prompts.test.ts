import { expect, test } from 'vitest';
import { emptyDerived, initialGlobals, newSource, type Derived, type Drafts, type Message, type Partnership } from '../src/domain';
import { requestTokens } from '../src/background';
import { postGate } from '../src/participation';
import { packet, projectSuggestionRequest } from '../src/prompts';
import { wire } from '../src/provider';

type Task = Parameters<typeof packet>[0];

const settings = initialGlobals().settings;
const input: Drafts['retry'] = { operation: 'write', input: 'I set down the cup.', mode: 'write', pov: 'Lena' };

test('every story voice and setting has a meaning in actual Narrative and Coauthor packets', () => {
  const source = newSource('The empty cup', 'story', settings);
  source.partnership.characters = [{ name: 'Lena', owner: 'author' }, { name: 'Thom', owner: 'coauthor' }, { name: 'Mira', owner: 'author' }];
  source.partnership.authorViewpoint = 'Lena';
  source.partnership.fixedViewpoint = 'Thom';
  source.partnership.selectedViewpoint = 'Mira';
  source.turns.push({ id: 't1', version: 'v1', input: 'I saw the cup.', prose: 'I remembered when it was new.', mode: 'write', pov: 'Lena' });
  const request = (task: Task, draft = input) => {
    const { messages } = wire(settings.model, task, packet(task, source, emptyDerived(), draft).messages);
    return { rules: messages[0].content, data: JSON.parse(messages[1].content) };
  };
  const voices: Record<Partnership['voice'], string> = {
    third: 'third-person', first: 'first person from the selected viewpoint', second: 'focal character in second person',
    alternating: 'outside the author-controlled roster', 'partner-first': 'established Coauthor-controlled focal character',
    'alternating-fixed': 'fixedAIViewpoint throughout ordinary turns', 'alternating-first-second': 'focal character as “you.”',
    'shared-first': 'same configured author-controlled viewpoint',
  };
  for (const [voice, meaning] of Object.entries(voices) as [Partnership['voice'], string][]) {
    source.partnership.voice = voice;
    const narrative = request('narrative');
    const discuss = request('discuss');
    expect(narrative.data.narrativeAgreement.voice).toContain(meaning);
    expect(discuss.data.narrativeAgreement).toEqual(narrative.data.narrativeAgreement);
    expect(discuss.data).not.toHaveProperty('ownership');
    expect(discuss.rules).toContain('partnerProfile as the requested conversational style');
    expect(narrative.data).not.toHaveProperty('partnerProfile');
  }
  source.partnership.voice = 'shared-first';
  source.partnership.agency = 'broad';
  const shared = request('post');
  expect(shared.data.narrativeAgreement).toMatchObject({ configuredAuthorViewpoint: 'Lena', agency: expect.stringContaining('substantially co-write'),
    tense: expect.stringContaining('flashbacks'), viewpointKnowledge: expect.stringContaining('does not automatically become character knowledge'),
    characterOwnership: [{ name: 'Lena', control: expect.stringContaining('Author-controlled') }, { name: 'Thom', control: expect.stringContaining('Coauthor-controlled') },
      { name: 'Mira', control: expect.stringContaining('Author-controlled') }] });
  expect(shared.data.latestExchangeAuthorViewpoint).toEqual({ selectedCharacter: 'Lena' });
  expect(shared.data).not.toHaveProperty('currentAuthorViewpoint');
  expect(request('brainstorm').data).toMatchObject({ latestExchangeAuthorViewpoint: { selectedCharacter: 'Lena' }, currentAuthorViewpoint: { selectedCharacter: 'Mira' } });
  expect(request('narrative', { ...input, replace: 'v1', pov: '' }).data.authorViewpoint).toContain('Narrator / No POV');
  expect(request('narrative', { ...input, replace: 'v1' }).data.authorViewpoint).toEqual({ selectedCharacter: 'Lena' });

  source.partnership.voice = 'alternating-fixed';
  source.partnership.agency = 'minimal';
  source.partnership.limited = true;
  source.partnership.tense = 'past';
  expect(request('discuss').data.narrativeAgreement).toMatchObject({ fixedAIViewpoint: 'Thom', agency: expect.stringContaining('instead of inventing'),
    tense: expect.stringContaining('past tense'), viewpointKnowledge: expect.stringContaining('can know, perceive, recall or reasonably infer') });
  source.partnership.agency = 'shared';
  source.partnership.tense = 'present';
  expect(request('narrative').data.narrativeAgreement).toMatchObject({ agency: expect.stringContaining('medium-stakes'), tense: expect.stringContaining('present tense') });
  source.partnership.tense = 'text';
  source.partnership.selectedViewpoint = undefined;
  source.partnership.fixedViewpoint = undefined;
  source.partnership.characters = [];
  expect(request('discuss').data).toMatchObject({ currentAuthorViewpoint: expect.stringContaining('No selection recorded'),
    narrativeAgreement: { characterOwnership: [], fixedAIViewpoint: 'No fixed AI character recorded.', tense: expect.stringContaining('latest relevant retained story') } });
});

test('each wire task defines the supplied material and retains its authority boundary', () => {
  const source = newSource('The station', 'story', settings);
  source.foundation = 'Lena and Thom live at the station. Keep the prose restrained.';
  source.facts = [{ id: 'fact', text: 'The station has one working clock.' }, { id: 'legacy', text: 'Maybe an old timetable.', legacy: true }];
  source.turns = [
    { id: 't1', version: 'v1', input: input.input, prose: 'Thom slid the cup away.', mode: 'write', pov: 'Lena' },
    { id: 't2', version: 'v2', input: 'Keep the key hidden.', prose: 'Lena watched the clock.', mode: 'instruct', pov: '' },
  ];
  const author: Message = { id: 'author', text: 'Leave the silence unresolved. What do you think?', kind: 'author', at: 3, idea: 'later' };
  source.writing = [{ id: 's', text: 'Accepted summary: a later departure is possible.', kind: 'summary', at: 1 }, author];
  source.brainstorm = [{ id: 'b', text: 'Raw brainstorm: maybe there was an escape.', kind: 'author', at: 2, anchor: { version: 'removed', ordinal: 1, preview: '' } }];
  source.directions = [{ id: 'next', text: 'Use a short pause.' }];
  source.ideas = [
    { id: 'active', text: 'Use the silence.', state: 'now', updated: 1 },
    { id: 'expired', text: 'Ring the old bell.', state: 'now', duration: 'scene', startsAfter: 'removed', updated: 1 },
    { id: 'later', text: 'Explore the late train.', state: 'later', updated: 1 },
    { id: 'done', text: 'Check the doors.', state: 'done', updated: 1 },
  ];
  const derived: Derived = { batches: [{ sources: ['v1'], notes: [], additions: [{ id: 'auto', text: 'Thom moved the cup.', lasting: true }] }] };
  const segments = [{ segmentId: 'Segment1', part: 0, count: 1, mode: 'write', input: input.input, prose: source.turns[0].prose, precedingProse: 'It was dusk.' }];
  const request = (task: Task) => {
    const prepared = packet(task, source, derived, { ...input, input: 'Leave a pause.', mode: 'instruct', discussion: author.id }, author,
      segments, { post: postGate(source, 4, author), observation: 'Maybe a soft echo.', currentViewpoint: '' });
    const body = wire(settings.model, task, prepared.messages);
    expect(body).toMatchObject({ model: 'google-gemma-4-31b-it', reasoning: { enabled: false }, stream: task === 'narrative',
      max_tokens: ['memory', 'summary', 'foundation'].includes(task) ? 3072 : 8192 });
    return { system: body.messages[0].content, user: JSON.parse(body.messages[1].content) };
  };
  const narrative = request('narrative');
  expect(narrative.user).toMatchObject({ activeIdeas: ['Use the silence.'], currentDiscussion: author.text, nextReply: ['Use a short pause.'], mode: 'instruct',
    optionalCreativeObservation: 'Maybe a soft echo.', recentCreativeDiscussion: [{ speaker: 'summary' }] });
  expect(narrative.system).toContain('speculative inspiration for this one forward narrative');
  const continuous = packet('narrative', source, derived, { ...input, input: '', mode: 'instruct' });
  expect(JSON.parse(continuous.messages[1].content).mode).toBe('continue');
  for (const task of ['post', 'discuss'] as const) {
    const { system, user } = request(task);
    expect(system).toContain('corrections are explicit author facts');
    expect(user.currentAuthor).toBe(author.text);
    expect(user.activeIdeas.map(({ id }: { id: string }) => id)).toEqual(['active']);
    expect(user.selectedIdea).toMatchObject({ id: 'later', state: 'later', eligibleNow: false });
    expect(user.writingDiscussion).toMatchObject([{ speaker: 'summary' }]);
    expect(user).not.toHaveProperty('workingDiscussion');
    expect(user).not.toHaveProperty('optionalCreativeObservation');
    expect(user.recent).toMatchObject([{ mode: 'write', pov: 'Lena' }, { mode: 'instruct', pov: '' }]);
  }
  const brainstorm = request('brainstorm');
  expect(brainstorm.system).toContain('outside the immediate writing flow');
  expect(brainstorm.user.workingDiscussion[0]).toMatchObject({ anchor: expect.stringMatching(/^Deleted turn 1:/), historical: true });
  expect(brainstorm.user.savedIdeas).toMatchObject([{ id: 'expired', eligibleNow: false }, { id: 'done', state: 'done' }]);
  source.kind = 'project';
  source.opening = 'The clock struck twice.';
  author.text = projectSuggestionRequest;
  const project = request('brainstorm');
  expect(project.system).toMatch(/one complete Foundation proposal and one Opening proposal.*no ideas/);
  expect(project.system).not.toContain('An explicit request to remember');
  expect(project.user.openingDraft).toBe(source.opening);
  expect(request('summary').system).toContain('Acceptance is a separate author action');
  expect(request('summary').user.discussion[0].text).toContain('Raw brainstorm');
  expect(request('foundation').user).toEqual({ foundation: source.foundation });
  const memory = request('memory');
  expect(memory.system).toContain('cross-scene retrieval priority');
  expect(memory.system).toContain('Omission retains the previous priority');
  expect(memory.system).toContain('exact request-local segmentId such as Segment1');
  expect(memory.system).not.toContain('sceneStarts');
  expect(memory.user).toMatchObject({ memory: [{ id: 'auto', lasting: true }], releasedExchanges: segments });
  expect(JSON.stringify(memory.user)).not.toMatch(/Keep the key hidden|Raw brainstorm|soft echo|Use a short pause/);
});

test('automatic memory keeps lasting, early and recent notes within the existing retrieval budget', () => {
  const source = newSource('The long journey', 'story', settings);
  const note = (i: number) => ({ id: `n${i}`, text: `${i} ${'x'.repeat(800)}`, lasting: i === 22 || i === 23 });
  const derived: Derived = { batches: [{ sources: [], notes: [], additions: Array.from({ length: 55 }, (_, i) => note(i)) }] };
  const prepared = packet('memory', source, derived, undefined, undefined, []);
  const { memory } = JSON.parse(prepared.messages[1].content) as { memory: { id: string; text: string }[] };
  expect(prepared.omitted).toContain('older automatic memory beyond the context budget');
  expect(memory.reduce((sum, note) => sum + note.text.length + 72, 0)).toBeLessThanOrEqual(28_000);
  expect(memory.map(note => note.id)).toEqual([...Array.from({ length: 12 }, (_, i) => `n${i}`), 'n22', 'n23', ...Array.from({ length: 18 }, (_, i) => `n${i + 37}`)]);
  derived.batches[0].additions = Array.from({ length: 55 }, (_, i) => ({ ...note(i), lasting: i < 35 }));
  const saturated = JSON.parse(packet('memory', source, derived, undefined, undefined, []).messages[1].content);
  expect(saturated.memory.map(({ id }: { id: string }) => id)).toEqual(Array.from({ length: 32 }, (_, i) => `n${i}`));
});

test('scene assessment is requested only with retained positions and fits after Memory material', () => {
  const source = newSource('The signal desk', 'story', settings);
  source.turns = [
    { id: 'a', version: 'a', input: '', mode: 'write', pov: '', prose: 'They argued all the way through the doorway.' },
    { id: 'b', version: 'b', input: '', mode: 'instruct', pov: '', prose: 'The following winter a panel in another city reviewed his case.' },
  ];
  const options = { scenePositions: [{ ref: 'p1', field: 'prose', left: '', right: source.turns[1].prose }] };
  for (const systemPromptVersion of ['2.1', '2.2'] as const) {
    const context = { post: postGate(source, Date.now()), systemPromptVersion };
    const post = packet('post', source, emptyDerived(), undefined, undefined, options, context);
    const rules = post.messages[0].content;
    expect(rules).toContain('always include sceneCuts');
    expect(rules).toContain('continuous exchange together through doorways');
    expect(rules).toContain('a public hearing giving way to a private reckoning');
    expect(rules).toContain('{"sceneCuts":[],"importance":"none","reply":"","ideas":[]}');
    expect(JSON.parse(post.messages[1].content).recent).toMatchObject([{ historical: true }, { historical: false }]);
    const base = packet('post', source, emptyDerived(), undefined, undefined, undefined, context);
    const small = packet('post', source, emptyDerived(), undefined, undefined, options,
      { ...context, backgroundBudget: requestTokens(JSON.stringify(base.messages)) + 120 });
    expect(small.messages[0].content).not.toContain('sceneCuts');
    expect(JSON.parse(small.messages[1].content)).not.toHaveProperty('scenePositions');
  }
  const extra = { exchanges: [{ segmentId: 'Segment1', mode: 'instruct', prose: source.turns[1].prose, input: 'Story guidance.' }],
    sceneChecks: [{ segmentId: 'Segment1', precedingSceneNamed: false, positions: [{ ref: 's1p1', field: 'prose', at: 0, right: source.turns[1].prose }] }] };
  const withCheck = packet('memory', source, emptyDerived(), undefined, undefined, extra);
  const normal = packet('memory', source, emptyDerived(), undefined, undefined, { exchanges: extra.exchanges });
  const limited = packet('memory', source, emptyDerived(), undefined, undefined, extra,
    { backgroundBudget: requestTokens(JSON.stringify(normal.messages)) + 120 });
  expect(withCheck.messages[0].content).toContain('sceneAssessments');
  expect(JSON.parse(withCheck.messages[1].content).sceneChecks).toEqual(extra.sceneChecks);
  expect(limited.messages).toEqual(normal.messages);
  expect(limited.omitted).toContain('scene assessment beyond the Memory request budget');
  expect(wire(settings.model, 'memory', withCheck.messages).max_tokens).toBe(wire(settings.model, 'memory', normal.messages).max_tokens);
});
