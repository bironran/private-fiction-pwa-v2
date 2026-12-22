import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { newBackgroundPart, requestTokens } from '../src/background';
import { authoredOpening, emptyDerived, id, initialGlobals, newSource, type Activity, type Model } from '../src/domain';
import { effectiveNarrativeStyle, fixedVoiceHandoff, narrativeProfiles, narrativeStyleGuidance, narrativeTechniques, normalizeNarrativeStyle } from '../src/narrativeStyle';
import { instructionAnalysisPacket } from '../src/instructionAnalysis';
import { packet, projectSuggestionRequest, type EditorialRequest, type Prompt } from '../src/prompts';
import { activityKey, LocalDatabase, Repository } from '../src/repository';
import { Session } from '../src/session';
import { decodeTransfer, encodeBackup, encodeLibrary, encodeTransfer } from '../src/transfer';
import { resolveSystemPromptVersion } from '../src/writingPrompts';

const model: Model = { provider: 'venice', id: 'google-gemma-4-31b-it' };
const natural = narrativeStyleGuidance();
const blend = { profiles: ['drama', 'dialogue', 'action'] };
const settings = initialGlobals().settings;
const tinyAction = { operation: 'example', input: 'I slide the drawer shut.', mode: 'write' as const, pov: 'Eli' };

test('a technique is shared across profiles and an explicit external view suppresses private cues', () => {
  const all = narrativeProfiles.map(profile => profile.id);
  const full = normalizeNarrativeStyle({ profiles: all, suggest: ['visible-reactions'] });
  expect(normalizeNarrativeStyle({ profiles: all.slice().reverse().concat(all), suggest: ['visible-reactions', 'visible-reactions'] })).toEqual(full);
  const subtext = narrativeTechniques.find(cue => cue.id === 'subtext')!.cue;
  for (const profiles of [blend.profiles, ['dialogue'], ['drama']]) {
    const selection = { profiles };
    expect(narrativeStyleGuidance(selection).split(subtext)).toHaveLength(2);
    expect(narrativeStyleGuidance({ ...selection, omit: ['subtext'] })).not.toContain(subtext);
  }
  expect(natural).not.toContain(subtext);
  expect(normalizeNarrativeStyle({ profiles: [], suggest: [], omit: [] })).toBeUndefined();
  const { techniques } = effectiveNarrativeStyle(full);
  expect(techniques.find(cue => cue.id === 'visible-reactions')?.enabled).toBe(true);
  expect(techniques.filter(cue => ['inner-voice', 'mixed-feelings'].includes(cue.id)).every(cue => !cue.enabled)).toBe(true);
  expect(() => normalizeNarrativeStyle({ suggest: ['inner-voice', 'visible-reactions'] })).toThrow('compatible');
  expect(narrativeStyleGuidance({ suggest: ['write-an-injected-command'] })).toBe(natural);
});

test('only Narrative and generator setup get the style block, with the existing authority and content', () => {
  const source = newSource('Counter service', 'story', settings);
  source.foundation = 'At the last hardware counter in town, Mina counts the till by touch. Eli came to return a bent ruler. Mina knows where it bent and Eli does not.';
  source.writingInstructions = '  Keep the response outside their thoughts.\nKeep the tone easy.  ';
  source.partnership = { ...source.partnership, voice: 'alternating-fixed', fixedViewpoint: 'Mina', authorViewpoint: 'Eli',
    characters: [{ name: 'Eli', owner: 'author' }, { name: 'Mina', owner: 'coauthor' }] };
  source.turns = [authoredOpening('The drawer stuck just short of the latch.')];
  source.directions = [{ id: 'next', text: 'Leave the reason for the visit open.' }];
  source.narrativeStyle = blend;
  const derived = emptyDerived();
  const build = (task: Parameters<typeof packet>[0], version = resolveSystemPromptVersion(undefined), revision?: EditorialRequest) =>
    packet(task, source, derived, tinyAction, undefined, undefined, { systemPromptVersion: version, model, revision });
  expect(resolveSystemPromptVersion(undefined)).toBe('2.1');
  expect(resolveSystemPromptVersion('unrecognized')).toBe('2.1');
  expect(build('narrative', '2.1').messages[0].content).not.toContain('These are craft suggestions');
  expect(build('narrative', '2.2').messages[0].content).not.toContain('These are craft suggestions');
  for (const [input, mode] of [[tinyAction.input, 'write'], ['Keep it quiet.', 'instruct'], ['', 'write']] as const) {
    const request = { ...tinyAction, input, mode };
    const parent = packet('narrative', source, derived, request, undefined, undefined, { systemPromptVersion: '2.2', model });
    const { messages } = packet('narrative', source, derived, request, undefined, undefined, { systemPromptVersion: '2.3', model });
    expect(messages[1]).toEqual(parent.messages[1]);
    const guidance = [narrativeStyleGuidance(blend), mode === 'write' && input && fixedVoiceHandoff].filter(Boolean).join(' ');
    expect(messages[0].content.split(guidance)).toHaveLength(2);
    expect(messages[0].content.replace(guidance + ' ', '')).toBe(parent.messages[0].content);
    expect(JSON.parse(messages[1].content)).toMatchObject({ currentAuthorContribution: input, nextReply: [source.directions[0].text],
      mode: input ? mode : 'continue', writingInstructions: source.writingInstructions, narrativeAgreement: { fixedAIViewpoint: 'Mina' } });
  }
  for (const revision of [{ action: 'retry', instructions: 'A different reaction.' }, {
    action: 'edit', previousReply: 'The ruler lay crooked.', instructions: 'Keep that sentence exactly.',
    earlierAttempts: [{ reply: 'Mina snapped it.', feedback: 'Leave it whole.' }],
  }] satisfies EditorialRequest[]) {
    const { messages } = build('narrative', '2.3', revision);
    expect(messages[1]).toEqual(build('narrative', '2.2', revision).messages[1]);
    expect(messages[0].content).toContain(narrativeStyleGuidance(blend));
  }
  for (const task of ['discuss', 'post', 'brainstorm', 'summary', 'memory', 'foundation', 'situation-marker'] as const) {
    expect(build(task, '2.3').messages).toEqual(build(task, '2.2').messages);
  }
  const analysis = instructionAnalysisPacket(source, '2.3', 'Keep it outdoors.', model);
  expect(analysis.messages[0].content).not.toContain('These are craft suggestions');
  expect(JSON.parse(analysis.messages[1].content).destinations.narrativeStyle.label).toBe('Narrative style');
});

test('style saves reject stale edits, survive encrypted reopen and copy, and stay out of plain exports', async () => {
  const password = 'synthetic style vault';
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, password);
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async () => { throw new Error('No model calls expected'); });
  try {
    await session.create('Original story', 'story', source => ({ ...source, turns: [authoredOpening('A drawer closed.')], writingInstructions: 'Retain this exact text. ' }));
    const original = session.snapshot.source!;
    const before = (await repo.sourceRevision(original.id)).revision;
    await session.saveNarrativeStyle(original.id, undefined, {});
    expect((await repo.sourceRevision(original.id)).revision).toBe(before);
    await session.saveNarrativeStyle(original.id, undefined, blend);
    await session.changeSource(source => ({ ...source, foundation: 'An unrelated saved revision.' }));
    const saved = await repo.source(original.id);
    await expect(session.saveNarrativeStyle(original.id, undefined, { profiles: ['wit'] })).rejects.toThrow('changed');
    expect(await repo.source(original.id)).toEqual(saved);
    expect(saved.turns).toEqual(original.turns);
    expect(saved.writingInstructions).toBe(original.writingInstructions);
    expect(saved.foundation).toBe('An unrelated saved revision.');
    expect(JSON.parse(encodeTransfer({ source: saved })).story).not.toHaveProperty('narrativeStyle');
    expect(JSON.parse(encodeLibrary([{ source: saved }])).stories[0]).not.toHaveProperty('narrativeStyle');
    const backup = await encodeBackup([{ source: saved }], 'portable test');
    expect(JSON.parse(backup).version).toBe(5);
    const [restored] = await decodeTransfer(new Blob([backup]), 'portable test');
    expect(restored.narrativeStyle).toEqual(normalizeNarrativeStyle(blend));
    expect(await session.copy('Forked story', 'story', saved.turns[0].version)).toBe(true);
    const copy = session.snapshot.source!;
    expect(copy.narrativeStyle).toEqual(saved.narrativeStyle);
    await session.saveNarrativeStyle(copy.id, copy.narrativeStyle, undefined);
    await expect(session.saveNarrativeStyle(original.id, saved.narrativeStyle, undefined)).rejects.toThrow('changed');
    await session.lock();
    const reopened = await Repository.unlock(db, password);
    try {
      expect((await reopened.source(original.id)).narrativeStyle).toEqual(saved.narrativeStyle);
      expect((await reopened.source(copy.id)).narrativeStyle).toBeUndefined();
    } finally { reopened.clear(); }
  } finally {
    await session.lock();
    db.db.close();
  }
});

test('generator setup gets prose guidance for Opening and reviewed copies can omit it independently', async () => {
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, 'synthetic generator');
  const requests: Prompt[] = [];
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async options => {
    if (options.task === 'foundation') return '{"characters":[]}';
    expect(options.task).toBe('brainstorm');
    requests.push(options.messages);
    return JSON.stringify({ reply: 'Ready to review.', changes: [{ kind: 'foundation', text: 'Two neighbors use the shared workbench.' },
      { kind: 'opening', text: 'The bench still smelled of cedar.' }] });
  });
  try {
    await session.settings({ ...settings, model, systemPromptVersion: '2.3', keys: { venice: 'synthetic-generator-key' } });
    await session.create('Generator', 'project', source => ({ ...source, opening: 'An authored opening.' }));
    const original = session.snapshot.source!;
    await session.saveNarrativeStyle(original.id, undefined, blend);
    const review = session.snapshot.source!;
    expect(await session.suggestProject()).toBe(true);
    const [system, data] = requests.at(-1)!;
    expect(system.content).toContain('only to the proposed Opening prose. ' + narrativeStyleGuidance(blend));
    expect(JSON.parse(data.content).currentAuthor).toBe(projectSuggestionRequest);
    expect(JSON.parse(data.content)).not.toHaveProperty('writingInstructions');
    await session.discuss('brainstorm', undefined, undefined, 'Who uses the bench?');
    expect(requests.at(-1)?.[0].content).not.toContain('These are craft suggestions');
    const options = { ideas: false, summaries: false, opening: false };
    expect(await session.copy('Stale copy', 'story', undefined, options, original)).toBe(false);
    expect(await session.copy('Styled story', 'story', undefined, options, review)).toBe(true);
    expect(session.snapshot.source?.narrativeStyle).toEqual(review.narrativeStyle);
    expect(session.snapshot.source?.turns).toEqual([]);
    await session.open(session.snapshot.globals.entries.find(entry => entry.id === original.id));
    expect(await session.copy('Natural story', 'story', undefined, { ...options, opening: true, narrativeStyle: false }, review)).toBe(true);
    expect(session.snapshot.source?.narrativeStyle).toBeUndefined();
    expect(session.snapshot.source?.turns[0].prose).toBe(original.opening);
  } finally {
    await session.lock();
    db.db.close();
  }
});

test('the largest profile block counts before reference allocation and overflow', () => {
  const source = newSource('The workshop', 'story', settings);
  source.narrativeStyle = { profiles: narrativeProfiles.map(profile => profile.id), suggest: ['visible-reactions'] };
  source.background = [newBackgroundPart('Work ledgers', 'A drawer was closed during the last shift. '.repeat(2500), 'paste')];
  const build = (backgroundBudget: number) => packet('narrative', source, emptyDerived(), tinyAction, undefined, undefined,
    { systemPromptVersion: '2.3', model, backgroundBudget });
  const result = build(4800);
  expect(result.messages[0].content).toContain(narrativeStyleGuidance(source.narrativeStyle));
  expect(requestTokens(JSON.stringify(result.messages))).toBeLessThanOrEqual(4800);
  expect(result.omitted.length).toBeGreaterThan(0);
  expect(() => build(1600)).toThrow(/context budget|request budget/);
});

test('an in-flight request keeps its captured style and a cancelled reply leaves the draft intact', async () => {
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, 'synthetic request capture');
  const sent: Prompt[] = [];
  let started!: () => void;
  let respond!: (value: string) => void;
  const dispatched = new Promise<void>(resolve => { started = resolve; });
  const pending = new Promise<string>(resolve => { respond = resolve; });
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async options => {
    if (options.task !== 'narrative') return '{"reply":"","sceneCuts":[],"characters":[]}';
    sent.push(options.messages);
    if (sent.length === 1) {
      started();
      return pending;
    }
    return 'The desk drawer rattled once.';
  });
  try {
    await session.settings({ ...settings, model, systemPromptVersion: '2.3', keys: { venice: 'synthetic-capture-key' } });
    await session.create('The desk', 'story');
    const scope = session.snapshot.source!.id;
    await session.saveNarrativeStyle(scope, undefined, blend);
    session.draft('story', tinyAction.input);
    const sending = session.sendNarrative();
    await dispatched;
    const switched = session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.2' });
    session.cancel();
    respond('The cancelled response arrived late.');
    await sending;
    await switched;
    expect(sent[0][0].content).toContain(narrativeStyleGuidance(blend));
    expect((await repo.source(scope)).turns).toHaveLength(0);
    expect(session.snapshot.drafts.story).toBe(tinyAction.input);
    await session.sendNarrative(true);
    expect(sent).toHaveLength(2);
    expect(sent[1][0].content).not.toContain('These are craft suggestions');
    expect((await repo.source(scope)).turns[0]).toMatchObject({ input: tinyAction.input, prose: 'The desk drawer rattled once.' });
    expect((await repo.source(scope)).narrativeStyle).toEqual(normalizeNarrativeStyle(blend));
  } finally {
    respond('');
    await session.lock();
    db.db.close();
  }
});
