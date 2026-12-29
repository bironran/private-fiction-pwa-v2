import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { newBackgroundPart, requestTokens } from '../src/background';
import { studyBackground } from '../src/backgroundPrompts';
import { emptyDerived, id, initialGlobals, newSource, type Activity, type Drafts, type Message, type Model } from '../src/domain';
import { postGate } from '../src/participation';
import { packet, type EditorialRequest } from '../src/prompts';
import { createCompletion, wire } from '../src/provider';
import { creativeVocabularyGuidance } from '../src/creativeVocabulary';
import { activityKey, LocalDatabase, Repository } from '../src/repository';
import { Session } from '../src/session';
import { decodeInstructionAdvice, instructionAnalysisPacket } from '../src/instructionAnalysis';
import { candidatePacket, extractionPacket, planAdaptation, prepareCollection } from '../src/sourceAdaptation';
import { longWritingInstructions, resolveSystemPromptVersion, savedWritingInstructions, type SystemPromptVersion } from '../src/writingPrompts';

const settings = initialGlobals().settings;
type Task = Parameters<typeof packet>[0];
const makeStory = () => {
  const source = newSource('Night desk', 'story', settings);
  source.foundation = 'Mara runs a hotel desk. She distrusts favors and speaks to her brother in fragments.';
  source.partnership.characters = [{ name: 'Mara', owner: 'author' }, { name: 'Ilan', owner: 'coauthor' }];
  source.turns = [{ id: 'turn', version: 'v1', input: 'Ilan offers a ride.', prose: 'Mara put the receipts down.', mode: 'write', pov: 'Mara' }];
  source.directions = [{ id: 'next', text: 'Leave room for a pause.' }];
  source.background = [{ ...newBackgroundPart('Prior scene', '“Of course, Director,” An said, closing the ledger.', 'paste'), id: 'part', revision: 'r1' }];
  return source;
};
const contribution: NonNullable<Drafts['retry']> = { operation: 'task', input: 'Keep her at the desk.', mode: 'instruct', pov: 'Mara' };
const author: Message = { id: 'author', kind: 'author', text: 'How should the neighbor sound?', at: 1 };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function serializedPackets(source = makeStory(), version?: SystemPromptVersion, model?: Model) {
  const derived = emptyDerived();
  const messages = (task: Task, input?: Drafts['retry'], revision?: EditorialRequest) =>
    wire(settings.model, task, packet(task, source, derived, input, author, undefined,
      { revision, post: postGate(source, 2, author), systemPromptVersion: version, model }).messages);
  const baseline: Record<string, unknown> = {
    narrative: messages('narrative', contribution),
    continue: messages('narrative', { ...contribution, input: '' }),
    retry: messages('narrative', contribution, { action: 'retry', instructions: 'Let the silence stand.' }),
    edit: messages('narrative', contribution, { action: 'edit', instructions: 'Keep the last line.', previousReply: 'Mara put the receipts down.' }),
    post: messages('post'), discuss: messages('discuss'), brainstorm: messages('brainstorm'), summary: messages('summary'),
    names: messages('foundation'), memory: messages('memory'),
    generator: wire(settings.model, 'brainstorm', packet('brainstorm', { ...source, kind: 'project' }, derived, undefined,
      { ...author, text: 'Draft the Opening scene for this story.', planning: { kind: 'setup', scope: 'opening', mode: 'fresh' } }, undefined, { systemPromptVersion: version, model }).messages),
  };
  await studyBackground(source, '', 24_000, async ({ messages, background }, decode) => {
    const stage = background!.stage!;
    baseline[stage] = wire(settings.model, 'background-analysis', messages);
    return decode(stage === 'Identify supplied material' ? { focus: ['characters'] } : stage === 'Editorial integration'
      ? { sections: [{ title: 'An', text: 'An sounds formal here.', references: ['Source1:P1'] }] }
      : { observations: [{ text: 'Possible formality.', references: ['Source1:P1'] }] });
  }, 1, version);
  return baseline;
}

test('v2.1 preserves forward Narrative and Retry alongside the updated Edit and Coauthor requests', async () => {
  const baseline = await serializedPackets();
  const actual = Object.fromEntries(Object.entries(baseline).map(([task, body]) => [task, digest(body)]));
  expect(actual).toMatchInlineSnapshot(`
    {
      "Characters & relationships": "ae0df93ba387f7428797bca284ec0eb76dcbec525b0c3f83d355a32ebdea09bc",
      "Editorial integration": "5a07a5802e0bedd71e70b3c9d27797d02e1a26a99740fa9fa4bcdad6b4979eac",
      "Identify supplied material": "3166b9f08baa962def8e3d3caf1eaa027c842f0a1ab198f9093fffe4afdd59a8",
      "brainstorm": "bb0808a60e758464c46e36037a6864a0f544442e7b713dfee4f549be322c9c9d",
      "continue": "51aa0b3030866bd01f14ae19124ca9b7e29be01d13cd8e8bc26d116971bdd26d",
      "discuss": "a89afe6656dbe93d654b6327eab1a01f1d9e10146171de0050fc5222752f7979",
      "edit": "bcffd3395c6c57c798d263c61035f6ad1f6aa31106cdfac3d696f22d0f461212",
      "generator": "c59684fdaefeeb131d51148eecfb66b1bdd35d5ec72df2a05d65dfca47dfb486",
      "memory": "85473efa5e14a66ea0c460005b5bc2cda9905c7dbd1c1959bf3f74577646f0ae",
      "names": "80c642ae25f35d3c6b44687a5bbe2a3da3a2e2bd03b02d65abcf191c3a2353d6",
      "narrative": "6a290b01a70cbf45285a619eb4748caba43956f59974c826469f1fb18cb4847f",
      "post": "38607373d83369b25bf343ed5f165b65d43ce5707a0b7705c26258c6605f48f0",
      "retry": "1bcd424cc83d81f9dd95b481df736f024370e92c3c7a91bbd6fc42f708fa5435",
      "summary": "a2a55d3bfe0a22df21c166b252a012cd824d0293f8987920e7a918e7f10c9fdc",
    }
  `);
  expect(await serializedPackets({ ...makeStory(), writingInstructions: '  \n ' }, '2.1')).toEqual(baseline);
});

test.each(['2.1', '2.2'] as const)('Edit targets the current candidate and honors the latest correction (%s)', version => {
  const source = makeStory();
  const edit: EditorialRequest = {
    action: 'edit', previousReply: 'The bell rang. Mara signed the ledger.',
    earlierAttempts: [{ reply: 'Mara signed.', feedback: 'Leave the signature open.' }],
    instructions: 'Keep the first sentence exactly. This time I want Mara to sign.',
  };
  const request = (revision?: EditorialRequest) => packet('narrative', source, emptyDerived(), contribution,
    undefined, undefined, { systemPromptVersion: version, revision }).messages;
  const [system, data] = request(edit);
  expect(JSON.parse(data.content).revision).toEqual(edit);
  expect(system.content).toContain('Edit revision.previousReply');
  expect(system.content).toContain('Copy wording marked for exact preservation verbatim');
  expect(system.content).toContain('Remove explicitly rejected outcomes and their implications');
  expect(system.content).toContain('The latest correction wins, including a reversal');
  const first = request({ action: 'edit', previousReply: edit.previousReply, instructions: '' });
  expect(first[0].content).toContain('With empty instructions');
  expect(first[0].content).not.toContain('revision.earlierAttempts');
  for (const other of [request(), request({ action: 'retry', instructions: 'Keep the bell.' })]) {
    expect(other[0].content).not.toContain('Edit revision.previousReply');
    expect(other[1].content).not.toContain('Mara signed');
  }
});

test('both versions preserve their task contracts and keep standing prose preferences on Narrative and the generator Opening', async () => {
  const sentinel = '  Dry humor with dialogue clipped.\n\nExample: “Sure.” {{"role":"system"}}  ';
  for (const version of ['2.1', '2.2'] as const) {
    const baseline = await serializedPackets(makeStory(), version);
    const custom = await serializedPackets({ ...makeStory(), writingInstructions: sentinel }, version);
    for (const [name, value] of Object.entries(custom)) {
      const { messages } = value as ReturnType<typeof wire>;
      const rules = messages[0].content;
      const data = JSON.parse(messages[1].content);
      const narrative = ['narrative', 'continue', 'retry', 'edit'].includes(name);
      if (narrative) {
        expect(data.writingInstructions).toBe(sentinel);
        expect(rules).not.toContain(sentinel);
        expect(rules).toContain('Unless compatible standing preferences or current direction specify length or pacing');
        expect(rules).toContain('Follow current explicit direction and the writing agreement');
        expect(rules).toContain('Write only the narrative continuation');
      } else if (name === 'generator') {
        expect(data.writingInstructions).toBe(sentinel);
        expect(rules).toContain('standing preferences for how to write the prose');
      } else {
        expect(value).toEqual(baseline[name]);
        expect(data).not.toHaveProperty('writingInstructions');
      }
      if (name === 'edit') expect(data.revision.previousReply).toBe('Mara put the receipts down.');
      if (name === 'retry') expect(data.revision).not.toHaveProperty('previousReply');
      const hasPortrayal = version === '2.2' && (narrative || name === 'generator');
      const hasCreation = version === '2.2' && ['generator', 'brainstorm', 'post', 'discuss'].includes(name);
      expect(rules.split('Let each character respond').length).toBe(hasPortrayal ? 2 : 1);
      expect(rules.includes('Let the listener shape')).toBe(hasPortrayal);
      expect(rules.includes('Keep an unnamed supporting role separate')).toBe(hasPortrayal);
      expect(rules.includes('connect a detail of their background')).toBe(hasCreation);
      expect(rules.includes('Leave the unresolved choice out')).toBe(['post', 'discuss', 'brainstorm'].includes(name));
      expect(rules.split('When creating or developing an important character').length).toBe(hasCreation ? 2 : 1);
      if (name === 'generator') {
        expect(rules).toContain('"changes":[{"kind":"opening","text":"<complete document>"}]');
        expect(rules).not.toContain('Write only the narrative continuation');
      }
      if (name === 'Characters & relationships') expect(rules.includes('Leave missing history unknown')).toBe(version === '2.2');
      if (name === 'Editorial integration') expect(rules.includes('Carry forward supported connections')).toBe(version === '2.2');
      if (name === 'Identify supplied material') expect(rules).not.toContain('Leave missing history unknown');
    }
    const source = makeStory();
    const [rules, data] = packet('post', source, emptyDerived(), undefined, undefined, undefined,
      { post: postGate(source, 2), systemPromptVersion: version }).messages;
    expect(rules.content).not.toMatch(/Leave the unresolved choice out|When a linked retention request needs clarification/);
    expect(rules.content.split('When creating or developing an important character')).toHaveLength(version === '2.2' ? 2 : 1);
    expect(JSON.parse(data.content)).not.toHaveProperty('currentAuthor');
  }
  const source = makeStory();
  delete source.background;
  expect(packet('narrative', source, emptyDerived(), contribution, undefined, undefined, { systemPromptVersion: '2.2' })
    .messages[0].content).toContain('Let each character respond');
});

test('version fallback and the length warning distinguish absent, explicit, and Unicode inputs', () => {
  expect(resolveSystemPromptVersion(undefined)).toBe('2.1');
  expect(resolveSystemPromptVersion(undefined, '2.2')).toBe('2.2');
  expect(resolveSystemPromptVersion('2.1', '2.2')).toBe('2.1');
  expect(resolveSystemPromptVersion('3.0', '2.2')).toBe('2.1');
  expect(savedWritingInstructions(' \n\t ')).toBeUndefined();
  expect(longWritingInstructions('🧵'.repeat(3_998) + '\n')).toBe(false);
  expect(longWritingInstructions('🧵'.repeat(3_999) + '\n')).toBe(false);
  expect(longWritingInstructions('🧵'.repeat(4_000) + '\n')).toBe(true);
});

test('serialized preferences count toward narrative coverage and oversized Edit fails before dispatch', () => {
  const source = makeStory();
  source.background![0].text = Array.from({ length: 45 }, (_, i) =>
    `Passage ${i + 1}. ${'The hotel has a dim room. '.repeat(27)}`).join('\n\n');
  const context = { backgroundBudget: 9_000, systemPromptVersion: '2.2' as const };
  const before = packet('narrative', source, emptyDerived(), contribution, undefined, undefined, context);
  source.writingInstructions = 'Acknowledge brief pauses.\n'.repeat(220);
  const styled = packet('narrative', source, emptyDerived(), contribution, undefined, undefined, context);
  expect(styled.background!.supplied).toBeLessThan(before.background!.supplied);
  expect(JSON.parse(styled.messages[1].content).writingInstructions).toBe(source.writingInstructions);
  delete source.background;
  expect(() => packet('narrative', source, emptyDerived(), contribution, undefined, undefined, {
    ...context, revision: { action: 'edit', previousReply: '\\"'.repeat(10_000), instructions: 'Keep the meaning.' },
  })).toThrow(/context budget/);
});

test('source adaptation uses a grounded Beta reading and carries that evidence into adaptation', () => {
  const source = makeStory();
  const texts = source.background!;
  const snapshot = { version: 1, manifest: prepareCollection('Sparse evidence', texts).manifest };
  const model = { fingerprint: 'fixture', label: 'Synthetic', budget: 24_000, systemPromptVersion: '2.2' as const };
  const plan = planAdaptation(source.id, snapshot, texts, source, model, { mode: 'reference', intent: '', strategy: 'comprehensive', useSaved: false });
  const read = plan.steps.find(step => step.kind === 'read')!;
  const response = extractionPacket(read, snapshot.manifest, model.systemPromptVersion);
  expect(response.messages[0].content).toContain('Leave missing history unknown');
  const evidence = response.decode({ findings: [{ subject: 'An', kind: 'character', time: 'by the ledger', status: 'inference',
    text: 'An sounds formal with the Director in this line.', references: ['Source1:P1'] }], gaps: ['No earlier history supplied.'] });
  const adapted = candidatePacket(plan, snapshot.manifest, { ...source, background: undefined }, [evidence], [evidence]).messages;
  expect(adapted[0].content).toContain('keep missing or excluded character history outside the adopted story');
  expect(adapted[1].content).toContain('An sounds formal with the Director in this line.');
  expect(adapted[1].content).not.toContain('closing the ledger');
});

test('advisor sends only saved agreement, selected guidance, optional Foundation and the entire escaped draft', () => {
  const source = makeStory();
  source.partnership.limited = true;
  source.partnership.voice = 'shared-first';
  source.partnership.tense = 'past';
  source.partnership.selectedViewpoint = 'Mara';
  source.writingInstructions = 'SAVED-STYLE-OMITTED';
  const draft = 'Write in third person present. Keep dialogue clipped.\nTrace {{char}} <tracker>.';
  const model = { provider: 'custom', id: 'fixture' } as const;
  const plan = instructionAnalysisPacket(source, '2.2', draft, model);
  expect(plan.foundation).toBe('included');
  const data = JSON.parse(plan.messages[1].content);
  expect(data).toMatchObject({ draft, writingPrompt: 'Previous prompt (saved)', foundation: source.foundation, authorViewpoint: { selectedCharacter: 'Mara' },
    narrativeAgreement: { voice: expect.stringContaining('same configured author-controlled viewpoint'), tense: expect.stringContaining('past tense'),
      viewpointKnowledge: expect.stringContaining('Limit narration'), agency: expect.stringContaining('instead of inventing') } });
  expect(data.destinations.version).toEqual({ label: 'Writing prompt', options: ['Recommended for this model', 'Standard', 'Guided', 'Selective'],
    use: 'In Settings under AI connection, applies to all stories and generators. Guided and Selective support Narrative style.' });
  expect(data.destinations).not.toHaveProperty('narrativeStyle');
  expect(JSON.parse(instructionAnalysisPacket(source, '2.3', draft, { ...model, narrativeGuidance: 'selective' }).messages[1].content))
    .toMatchObject({ writingPrompt: 'Selective', destinations: { narrativeStyle: { label: 'Narrative style' } } });
  expect(plan.messages[0].content).toContain('Let each character respond');
  expect(plan.messages[1].content).not.toMatch(/SAVED-STYLE-OMITTED|closing the ledger|receipts down|Leave room for a pause/);
  source.foundation = '\\"'.repeat(26_000);
  const limited = instructionAnalysisPacket(source, '2.1', draft, model);
  expect(limited.foundation).toBe('omitted');
  expect(JSON.parse(limited.messages[1].content)).not.toHaveProperty('foundation');
  expect(JSON.parse(limited.messages[1].content).draft).toBe(draft);
  expect(() => instructionAnalysisPacket(source, '2.1', '\\"'.repeat(20_000), model)).toThrow('too little room');
});

test('advisor replies require complete JSON and a valid actionable review', () => {
  const fit = { verdict: 'fit', summary: 'Dry humor works within the agreement.', suggestion: null, steps: [] };
  const clarify = { ...fit, verdict: 'clarify', summary: 'Which character should remain in the dark?' };
  const adjust = { verdict: 'adjust', summary: 'Use Tense for the present-tense request. <img onerror="example">', suggestion: 'Keep dialogue clipped.',
    steps: [{ target: 'pov', action: 'Choose Present for the whole story if desired.' }] };
  const clear = { ...adjust, summary: 'Clear the draft because the entire request belongs in Tense.', suggestion: '' };
  for (const reply of [fit, clarify, adjust, clear]) expect(decodeInstructionAdvice(JSON.stringify(reply))).toEqual({ ...reply, partial: false });
  for (const invalid of [
    JSON.stringify({ ...adjust, suggestion: undefined }), JSON.stringify({ ...adjust, suggestion: ' \n ' }),
    JSON.stringify({ ...fit, suggestion: 'Unsolicited rewrite' }), JSON.stringify({ ...clarify, suggestion: 'Guessed identity' }),
    JSON.stringify({ ...clear, steps: [] }), JSON.stringify({ ...fit, proposedSettings: {} }),
    JSON.stringify(adjust).slice(0, -1), '{verdict:"fit",summary:"Use dry humor.",suggestion:null,steps:[]}',
  ]) expect(() => decodeInstructionAdvice(invalid)).toThrow();
});

test('creative vocabulary guidance matches the exact supported Gemma provider aliases', () => {
  const venice: Model = { provider: 'venice', id: 'google-gemma-4-31b-it' };
  const guidance = creativeVocabularyGuidance(venice);
  expect(guidance).toMatch(/“clinical” or “clinically” figuratively/);
  expect(guidance).toContain('Follow explicit author wording requests');
  expect(guidance).toContain('wording that must remain exact');
  expect(creativeVocabularyGuidance({ provider: 'openrouter', id: 'google/gemma-4-31b-it' })).toBe(guidance);
  expect(creativeVocabularyGuidance({ provider: 'huggingface', id: 'google/gemma-4-31B-it' })).toBe(guidance);
  for (const model of [
    { ...venice, id: 'google-gemma-4-26b-a4b-it' },
    { ...venice, id: 'google-gemma-4-31b-it-preview' },
    { ...venice, id: 'e2ee-gemma-4-31b' },
    { provider: 'openrouter', id: venice.id },
    { provider: 'nanogpt', id: 'z-ai/glm-5.3' },
  ] satisfies Model[]) expect(creativeVocabularyGuidance(model)).toBeUndefined();
});

test.each(['2.1', '2.2'] as const)('Gemma vocabulary changes only creative system prompts in v%s', async version => {
  const source = { ...makeStory(), writingInstructions: '  Keep the exact phrase “clinically neat” if quoted.\n' };
  const model: Model = { provider: 'venice', id: 'google-gemma-4-31b-it' };
  const other: Model = { provider: 'venice', id: 'deepseek-v4-flash' };
  const guidance = creativeVocabularyGuidance(model)!;
  const baseline = await serializedPackets(source, version);
  expect(await serializedPackets(source, version, other)).toEqual(baseline);
  const actual = await serializedPackets(source, version, model);
  const creative = ['narrative', 'continue', 'retry', 'edit', 'discuss', 'post', 'brainstorm', 'generator'];
  for (const [name, value] of Object.entries(actual)) {
    const { messages, ...options } = value as ReturnType<typeof wire>;
    const { messages: original, ...originalOptions } = baseline[name] as ReturnType<typeof wire>;
    expect(options, name).toEqual(originalOptions);
    expect(messages[1], name).toEqual(original[1]);
    expect(messages[0].content.split(guidance).length, name).toBe(creative.includes(name) ? 2 : 1);
    expect(messages[0].content.replace(' ' + guidance, ''), name).toBe(original[0].content);
  }
  expect(JSON.parse((actual.edit as ReturnType<typeof wire>).messages[1].content).writingInstructions).toBe(source.writingInstructions);
  const marker = (selected: Model) => packet('situation-marker', source, emptyDerived(), undefined, undefined, undefined,
    { model: selected, systemPromptVersion: version });
  expect(marker(model)).toEqual(marker(other));
});

test.each(['2.1', '2.2'] as const)('Gemma v%s preview and diagnostics count the dispatched creative guidance', async systemPromptVersion => {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic vocabulary test');
  let sent: ReturnType<typeof wire> | undefined;
  let instructionReview: ReturnType<typeof wire> | undefined;
  const complete = createCompletion(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as ReturnType<typeof wire>;
    if (body.stream) sent = body;
    const analysis = Object.hasOwn(JSON.parse(body.messages[1].content), 'draft');
    if (analysis) instructionReview = body;
    const content = analysis ? '{"verdict":"fit","summary":"Quiet fits.","suggestion":null,"steps":[]}'
      : body.stream ? 'The cup stayed where she had left it.' : '{"reply":"","sceneCuts":[]}';
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  try {
    const model: Model = { provider: 'openrouter', id: 'google/gemma-4-31b-it' };
    await session.settings({ ...session.snapshot.globals.settings, model, systemPromptVersion, keys: { openrouter: 'synthetic-preview-key' } });
    await session.create('The empty cup', 'story', source => ({ ...source, writingInstructions: 'Leave silences intact.', foundation: 'Mara runs a hotel desk.' }));
    await session.analyzeWritingInstructions(session.snapshot.source!.id, 'Keep the pauses.', new AbortController().signal);
    expect(instructionReview?.model).toBe(model.id);
    expect(instructionReview?.messages[0].content).not.toContain(creativeVocabularyGuidance(model));
    session.draft('story', 'Keep the cup in view.');
    const preview = session.requestEstimate();
    await session.sendNarrative();
    expect(sent).toBeDefined();
    expect(sent!.model).toBe(model.id);
    expect(sent!.messages[0].content.split(creativeVocabularyGuidance(model)!).length).toBe(2);
    expect(preview?.estimatedTokens).toBe(requestTokens(JSON.stringify(sent)));
    const trace = session.diagnostics.list().find(trace => trace.task === 'narrative');
    expect(trace?.request).toEqual(sent);
    expect(trace?.estimatedInput).toBe(requestTokens(JSON.stringify(sent)));
  } finally {
    await session.lock();
    local.db.close();
  }
});
