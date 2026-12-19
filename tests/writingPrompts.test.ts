import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { newBackgroundPart } from '../src/background';
import { studyBackground } from '../src/backgroundPrompts';
import { emptyDerived, initialGlobals, newSource, type Drafts, type Message } from '../src/domain';
import { postGate } from '../src/participation';
import { packet, projectSuggestionRequest, type EditorialRequest } from '../src/prompts';
import { wire } from '../src/provider';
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

async function serializedPackets(source = makeStory(), version?: SystemPromptVersion) {
  const derived = emptyDerived();
  const messages = (task: Task, input?: Drafts['retry'], revision?: EditorialRequest) =>
    wire(settings.model, task, packet(task, source, derived, input, author, undefined,
      { revision, post: postGate(source, 2, author), systemPromptVersion: version }).messages);
  const baseline: Record<string, unknown> = {
    narrative: messages('narrative', contribution),
    continue: messages('narrative', { ...contribution, input: '' }),
    retry: messages('narrative', contribution, { action: 'retry', instructions: 'Let the silence stand.' }),
    edit: messages('narrative', contribution, { action: 'edit', instructions: 'Keep the last line.', previousReply: 'Mara put the receipts down.' }),
    post: messages('post'), discuss: messages('discuss'), brainstorm: messages('brainstorm'), summary: messages('summary'),
    names: messages('foundation'), memory: messages('memory'),
    generator: wire(settings.model, 'brainstorm', packet('brainstorm', { ...source, kind: 'project' }, derived, undefined,
      { ...author, text: projectSuggestionRequest }, undefined, { systemPromptVersion: version }).messages),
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
      "brainstorm": "1bd096e0ac2afed804b9f5fe2f6d080b4593c58d5fddae7b4c99a1b15d901f74",
      "continue": "042d720c9395fc019bb4c4fb22bc65bef6b3570d5808c811982a003b16c47cdb",
      "discuss": "84f01d02039d1fcace7bb31c4027a91f4f85a9b7d43ce7db0b43f45c8db91699",
      "edit": "50ff3b64ea8ed2c0251a0eeb3c6d81a505bc26c19582b2f50ab1113f1949b972",
      "generator": "341ad921f3f3f1850f2b32fa1cfa8ac33c5857efa024bfb1a32d30c8a7ef8d0f",
      "memory": "85473efa5e14a66ea0c460005b5bc2cda9905c7dbd1c1959bf3f74577646f0ae",
      "names": "80c642ae25f35d3c6b44687a5bbe2a3da3a2e2bd03b02d65abcf191c3a2353d6",
      "narrative": "5c64584ed457666fe9c9871cb4a98d69fecfabeeb95bdaba35554302be538e3d",
      "post": "1914507d9f8c5196977f12f1f5b9e5723e718b2680339e1eafd6f83faf17b5c0",
      "retry": "7f321c0bedddfbd335523e66b88dc483d3059ef8bbcfd0d5609d8112722ff2eb",
      "summary": "da6c63ab8be4640f254169fd3be6452c0420fa7e5fba0205a6d25a27857217e2",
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

test('both versions preserve their task contracts and keep standing prose preferences on Narrative only', async () => {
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
        expect(rules).toContain('one complete Foundation proposal and one Opening proposal');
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
  expect(data).toMatchObject({ draft, version: '2.2', foundation: source.foundation, authorViewpoint: { selectedCharacter: 'Mara' },
    narrativeAgreement: { voice: expect.stringContaining('same configured author-controlled viewpoint'), tense: expect.stringContaining('past tense'),
      viewpointKnowledge: expect.stringContaining('Limit narration'), agency: expect.stringContaining('instead of inventing') } });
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
