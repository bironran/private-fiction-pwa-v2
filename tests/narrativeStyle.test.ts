import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { backgroundBasis, newBackgroundPart, requestTokens } from '../src/background';
import { authoredOpening, emptyDerived, id, initialGlobals, newSource, type Activity, type Model } from '../src/domain';
import { effectiveNarrativeStyle, fixedVoiceHandoff, narrativeProfiles, narrativeStyleGuidance, narrativeStyleLabel,
  narrativeTechniques, normalizeNarrativeStyle } from '../src/narrativeStyle';
import { instructionAnalysisPacket } from '../src/instructionAnalysis';
import { packet, projectSuggestionRequest, type EditorialRequest, type Prompt } from '../src/prompts';
import { activityKey, LocalDatabase, Repository, sourceKey } from '../src/repository';
import type { Completion } from '../src/provider';
import { Session } from '../src/session';
import { decodeTransfer, encodeBackup, encodeLibrary, encodeTransfer } from '../src/transfer';
import { resolveSystemPromptVersion } from '../src/writingPrompts';

const model: Model = { provider: 'venice', id: 'google-gemma-4-31b-it' };
const natural = narrativeStyleGuidance();
const blend = { profiles: ['drama', 'dialogue', 'action'] };
const settings = initialGlobals().settings;
const tinyAction = { operation: 'example', input: 'I slide the drawer shut.', mode: 'write' as const, pov: 'Eli' };
const legacyFixedVoice = 'The author writes in first person from an author-controlled character. The AI writes in first person from fixedAIViewpoint throughout ordinary turns, independent of author POV selection.';
const fixedVoice = 'The author may use first person for their chosen viewpoint. With Narrator / No POV, follow the supplied text without assuming an author character. The AI writes in first person from fixedAIViewpoint throughout ordinary turns, independent of author POV selection.';

function expectFixedVoiceChange(messages: Prompt, parent: Prompt) {
  expect(parent[1].content).toContain(legacyFixedVoice);
  expect(messages[1]).toEqual({ ...parent[1], content: parent[1].content.replace(legacyFixedVoice, fixedVoice) });
}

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
  for (const systemPromptVersion of ['2.1', '2.2'] as const) {
    const unstylized = packet('narrative', { ...source, narrativeStyle: undefined }, derived, tinyAction, undefined, undefined,
      { systemPromptVersion, model });
    expect(build('narrative', systemPromptVersion).messages).toEqual(unstylized.messages);
    expect(unstylized.messages[0].content).not.toContain('These are craft suggestions');
  }
  for (const [input, mode] of [[tinyAction.input, 'write'], ['Keep it quiet.', 'instruct'], ['', 'write']] as const) {
    const request = { ...tinyAction, input, mode };
    const parent = packet('narrative', source, derived, request, undefined, undefined, { systemPromptVersion: '2.2', model });
    const { messages } = packet('narrative', source, derived, request, undefined, undefined, { systemPromptVersion: '2.3', model });
    expectFixedVoiceChange(messages, parent.messages);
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
    expectFixedVoiceChange(messages, build('narrative', '2.2', revision).messages);
    expect(messages[0].content).toContain(narrativeStyleGuidance(blend));
  }
  for (const task of ['discuss', 'post', 'brainstorm'] as const) {
    const { messages } = build(task, '2.3');
    const parent = build(task, '2.2').messages;
    expect(messages[0]).toEqual(parent[0]);
    expectFixedVoiceChange(messages, parent);
  }
  for (const task of ['summary', 'memory', 'foundation', 'situation-marker'] as const) {
    expect(build(task, '2.3').messages).toEqual(build(task, '2.2').messages);
  }
  const analysis = instructionAnalysisPacket(source, '2.3', 'Keep it outdoors.', model);
  expect(analysis.messages[0].content).not.toContain('These are craft suggestions');
  expect(JSON.parse(analysis.messages[1].content)).toMatchObject({
    destinations: { narrativeStyle: { label: 'Narrative style' } }, narrativeAgreement: { voice: fixedVoice },
  });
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

test('a future style is kept intact and v2.3 uses Natural until the entire style is supported', async () => {
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, 'synthetic future style');
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async () => {
    throw new Error('No model calls expected');
  });
  try {
    const style = { profiles: ['drama', 'future-profile'], omit: ['inner-voice', 'future-technique'] };
    await session.create('Story with a future style', 'story', source => ({ ...source, narrativeStyle: style }));
    const scope = session.snapshot.source!.id;
    expect(narrativeStyleLabel(style)).toBe('Requires a newer app');
    expect(narrativeStyleGuidance(style)).toBe(natural);
    await expect(session.saveNarrativeStyle(scope, style, { profiles: ['drama'] })).rejects.toThrow('newer version');
    await session.saveWritingInstructions(scope, undefined, 'Keep this standing preference.');
    const saved = await repo.source(scope);
    expect(saved.narrativeStyle).toEqual(style);
    expect(narrativeStyleGuidance(saved.narrativeStyle)).toBe(natural);
    expect(await session.copy('Copy with the future style', 'story')).toBe(true);
    expect(session.snapshot.source?.narrativeStyle).toEqual(style);
    const archive = await encodeBackup([{ source: saved }], 'synthetic future archive');
    const [{ derived, ...restored }] = await decodeTransfer(new Blob([archive]), 'synthetic future archive');
    expect(await session.create(restored.title, restored.kind, fresh => ({ ...restored, id: fresh.id }), { derived })).toBe(true);
    expect((await repo.source(session.snapshot.source!.id)).narrativeStyle).toEqual(style);
  } finally {
    await session.lock();
    db.db.close();
  }
});

test.each(['style', 'instructions', 'Foundation'] as const)('%s saves the pending viewpoint only with a changed source', async field => {
  const password = 'synthetic viewpoint save';
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, password);
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async () => {
    throw new Error('No model calls expected');
  });
  try {
    await session.create('Workshop', 'story', source => ({ ...source, partnership: {
      ...source.partnership, characters: [{ name: 'Pat', owner: 'author' }, { name: 'Jo', owner: 'author' }], selectedViewpoint: 'Pat',
    } }));
    const scope = session.snapshot.source!.id;
    const change = (clear = false) => {
      const source = session.snapshot.source!;
      if (field === 'style') return session.saveNarrativeStyle(scope, source.narrativeStyle, clear ? undefined : blend);
      if (field === 'instructions') return session.saveWritingInstructions(scope, source.writingInstructions, clear ? '' : 'Keep sentences short.');
      return session.changeSource(current => ({ ...current, foundation: clear ? '' : 'Jo can close the shop.' }));
    };
    const original = await repo.sourceRevision(scope);
    session.pov('Jo');
    await change(true);
    expect(await repo.sourceRevision(scope)).toEqual(original);
    expect(session.currentViewpoint).toBe('Jo');

    if (field !== 'Foundation') {
      const write = repo.update.bind(repo);
      const failure = vi.spyOn(repo, 'update').mockImplementation(async (key, ...args) => {
        if (key === sourceKey(scope)) throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
        return write(key, ...args);
      });
      await expect(change()).rejects.toThrow();
      expect(await repo.sourceRevision(scope)).toEqual(original);
      expect(session.currentViewpoint).toBe('Jo');
      failure.mockRestore();
    }
    await change();
    expect((await repo.source(scope)).partnership.selectedViewpoint).toBe('Jo');
    session.pov('');
    await change(true);
    expect((await repo.source(scope)).partnership.selectedViewpoint).toBe('');
    expect(session.snapshot.drafts.recent).toContain('Jo');
    await session.lock();
    const reopened = await Repository.unlock(db, password);
    const restored = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), async () => {
      throw new Error('No model calls expected');
    });
    try {
      await restored.open(restored.snapshot.globals.entries.find(entry => entry.id === scope));
      expect(restored.snapshot.source?.partnership.selectedViewpoint).toBe('');
      expect(restored.currentViewpoint).toBe('');
      expect(restored.snapshot.drafts.recent).toEqual([]);
    } finally { await restored.lock(); }
  } finally {
    await session.lock();
    db.db.close();
  }
});

test('a later viewpoint stays pending across queued preference saves and a stale editor', async () => {
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, 'synthetic queued viewpoint');
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async () => {
    throw new Error('No model calls expected');
  });
  let started!: () => void;
  let release!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const pause = new Promise<void>(resolve => { release = resolve; });
  try {
    await session.create('Workshop', 'story', source => ({ ...source, partnership: {
      ...source.partnership, characters: [{ name: 'Pat', owner: 'author' }, { name: 'Jo', owner: 'author' }], selectedViewpoint: 'Pat',
    } }));
    const scope = session.snapshot.source!.id;
    const update = repo.update.bind(repo);
    const delay = vi.spyOn(repo, 'update').mockImplementation(async (key, ...args) => {
      if (key === sourceKey(scope)) { started(); await pause; }
      return update(key, ...args);
    });
    session.pov('Jo');
    const saving = session.saveNarrativeStyle(scope, undefined, blend);
    await writing;
    session.pov('');
    release();
    await saving;
    delay.mockRestore();
    expect((await repo.source(scope)).partnership.selectedViewpoint).toBe('Jo');
    expect(session.currentViewpoint).toBe('');
    await expect(session.saveNarrativeStyle(scope, undefined, { profiles: ['wit'] })).rejects.toThrow('changed');
    await session.saveWritingInstructions(scope, undefined, 'Keep the exchanges brief.');
    expect(await repo.source(scope)).toMatchObject({
      partnership: { selectedViewpoint: '' }, writingInstructions: 'Keep the exchanges brief.',
      narrativeStyle: normalizeNarrativeStyle(blend),
    });
    session.pov('Jo');
    await session.changeSource(source => ({ ...source, partnership: {
      ...source.partnership, characters: source.partnership.characters.filter(character => character.name !== 'Jo'),
    } }));
    await session.saveNarrativeStyle(scope, session.snapshot.source?.narrativeStyle, undefined);
    expect((await repo.source(scope)).partnership.selectedViewpoint).toBe('');
  } finally {
    release();
    await session.lock();
    db.db.close();
  }
});

test('fixed first-person Write preserves named attribution and leaves unresolved speakers open', () => {
  const source = newSource('Workshop', 'story', settings);
  source.partnership = { ...source.partnership, voice: 'alternating-fixed', fixedViewpoint: 'Mina',
    characters: [{ name: 'Eli', owner: 'author' }, { name: 'Mina', owner: 'coauthor' }] };
  for (const [input, pov, agency] of [
    ['I slide the drawer shut.', 'Eli', 'minimal'],
    ['“Which latch did you see?”', 'Eli', 'minimal'],
    ['“I saw it,” Mina said.', 'Eli', 'minimal'],
    ['The bell rang. “Back!” Mina called.', '', 'minimal'],
    ['“Did you see the latch?”', '', 'shared'],
    ['“Did you see the latch?”', '', 'broad'],
  ] as const) {
    const partner = { ...source.partnership, agency, characters: pov ? source.partnership.characters : [{ name: 'Mina', owner: 'coauthor' as const }] };
    const request = packet('narrative', { ...source, partnership: partner }, emptyDerived(), { ...tinyAction, input, pov },
      undefined, undefined, { systemPromptVersion: '2.3', model });
    const [rules, user] = request.messages;
    expect(rules.content).toContain('Keep the speakers and actors of the literal Write contribution as supplied, including explicit names and dialogue tags.');
    expect(rules.content).toContain('With no clear source, leave the attribution open.');
    expect(rules.content).toContain('Quoted speakers keep their own voices. Follow the agreed agency');
    const data = JSON.parse(user.content);
    expect(data.currentAuthorContribution).toBe(input);
    expect(data.narrativeAgreement).toMatchObject({ voice: fixedVoice, fixedAIViewpoint: 'Mina' });
    for (const systemPromptVersion of ['2.1', '2.2'] as const) {
      const parent = packet('narrative', { ...source, partnership: partner }, emptyDerived(), { ...tinyAction, input, pov },
        undefined, undefined, { systemPromptVersion, model });
      expectFixedVoiceChange(request.messages, parent.messages);
    }
    if (pov) expect(data.authorViewpoint).toEqual({ selectedCharacter: pov });
    else {
      expect(data.authorViewpoint).toMatch(/^Narrator \/ No POV/);
      expect(data.narrativeAgreement.characterOwnership).toEqual([{ name: 'Mina', control: 'Coauthor-controlled within the narrative agreement.' }]);
    }
  }
  for (const voice of ['shared-first', 'third'] as const) {
    const request = packet('narrative', { ...source, partnership: { ...source.partnership, voice } }, emptyDerived(), tinyAction,
      undefined, undefined, { systemPromptVersion: '2.3', model });
    expect(request.messages[0].content).not.toContain(fixedVoiceHandoff);
  }
  const whitespace = packet('narrative', source, emptyDerived(), { ...tinyAction, input: ' \n ' },
    undefined, undefined, { systemPromptVersion: '2.3', model });
  expect(whitespace.messages[0].content).not.toContain(fixedVoiceHandoff);
});

test('a saved blended style reaches a combined Write and revisions keep its original viewpoint', async () => {
  const db = await LocalDatabase.open(id());
  const password = 'synthetic fixed voice';
  const repo = await Repository.create(db, password);
  const requests: Prompt[] = [];
  const complete: Completion = async options => {
    if (options.task !== 'narrative') return '{"reply":"","sceneCuts":[]}';
    requests.push(options.messages);
    return requests.length === 1 ? 'I heard the bell. The hall was quiet.' : 'I heard the bell. I stayed by the door.';
  };
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  try {
    await session.settings({ ...settings, model, systemPromptVersion: '2.3', keys: { venice: 'synthetic-fixed-voice-key' } });
    const opening = authoredOpening('The lamp by the door went out.');
    await session.create('The hall', 'story', source => ({ ...source, turns: [opening], partnership: {
      ...source.partnership, selectedViewpoint: 'Pat', voice: 'alternating-fixed', fixedViewpoint: 'Mina',
      characters: [{ name: 'Pat', owner: 'author' }, { name: 'Eli', owner: 'author' }, { name: 'Mina', owner: 'coauthor' }],
    } }));
    session.pov('Eli');
    const scope = session.snapshot.source!.id;
    const style = { profiles: ['drama', 'dialogue', 'stage'] };
    await session.saveNarrativeStyle(scope, undefined, style);
    await session.lock();
    const reopened = await Repository.unlock(db, password);
    const restored = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), complete);
    try {
      await restored.open(restored.snapshot.globals.entries.find(entry => entry.id === scope));
      expect(restored.currentViewpoint).toBe('Eli');
      restored.draft('story', '“I heard it too,” Mina said.');
      restored.draft('writing', 'Let the hall stay quiet.');
      await restored.sendNarrative();
      const wrote = (await reopened.source(scope)).turns.at(-1)!;
      restored.pov('Pat');
      restored.draftRevision('Keep “I heard the bell.” verbatim.');
      await restored.sendRevision('edit');
      await restored.sendRevision('retry');
      expect(requests).toHaveLength(3);
      for (const [rules, user] of requests) {
        expect(rules.content).toContain(narrativeStyleGuidance(style));
        expect(rules.content).toContain(fixedVoiceHandoff);
        expect(JSON.parse(user.content)).toMatchObject({ authorViewpoint: { selectedCharacter: 'Eli' },
          currentAuthorContribution: '“I heard it too,” Mina said.', currentDiscussion: 'Let the hall stay quiet.', recent: [{ prose: opening.prose }] });
      }
      expect(JSON.parse(requests[1][1].content).revision).toMatchObject({ action: 'edit',
        instructions: 'Keep “I heard the bell.” verbatim.', previousReply: wrote.prose });
      expect(requests[1][0].content).toContain('Copy wording marked for exact preservation verbatim.');
      expect(JSON.parse(requests[2][1].content).revision).toEqual({ action: 'retry', instructions: '' });
      expect((await reopened.source(scope)).turns).toMatchObject([opening, { id: wrote.id, pov: 'Eli', prose: 'I heard the bell. I stayed by the door.' }]);
    } finally { await restored.lock(); }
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
    await session.create('Generator', 'project', source => ({ ...source, opening: 'An authored opening.', partnership: {
      ...source.partnership, voice: 'alternating-fixed', fixedViewpoint: 'Mina', selectedViewpoint: '',
      characters: [{ name: 'Mina', owner: 'coauthor' }],
    } }));
    const original = session.snapshot.source!;
    await session.saveNarrativeStyle(original.id, undefined, blend);
    const review = session.snapshot.source!;
    expect(await session.suggestProject()).toBe(true);
    const [system, data] = requests.at(-1)!;
    expect(system.content).toContain('only to the proposed Opening prose. ' + narrativeStyleGuidance(blend));
    expect(JSON.parse(data.content)).toMatchObject({ currentAuthor: projectSuggestionRequest,
      narrativeAgreement: { voice: fixedVoice, fixedAIViewpoint: 'Mina' } });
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
  source.partnership = { ...source.partnership, voice: 'alternating-fixed', fixedViewpoint: 'Mina',
    characters: [{ name: 'Mina', owner: 'coauthor' }] };
  source.directions = [{ id: 'next', text: 'Leave the shutters closed.' }];
  const quoted = 'The old ledger read, "nextReply": ["Open both shutters now."].';
  const part = newBackgroundPart('Work ledgers', quoted + '\n\n' + 'A drawer was closed during the last shift. '.repeat(2500), 'paste');
  source.background = [part];
  const reference = { id: part.id, revision: part.revision };
  const note = 'The ledger is archival reading.';
  source.backgroundBrief = { revision: 'brief', version: 1, basis: backgroundBasis(source), corrections: [],
    sections: [{ id: 'ledger', title: 'Ledger', description: '', text: note, references: [{ ...reference, passage: 1 }] }],
    coverage: { complete: false, ranges: [{ source: reference, first: 1, last: 1 }] } };
  const build = (backgroundBudget: number) => packet('narrative', source, emptyDerived(), { ...tinyAction, pov: '' }, undefined, undefined,
    { systemPromptVersion: '2.3', model, backgroundBudget });
  const result = build(4800);
  expect(result.messages[0].content).toContain(narrativeStyleGuidance(source.narrativeStyle));
  expect(result.messages[0].content).not.toContain(quoted);
  const data = JSON.parse(result.messages[1].content);
  expect(data).toMatchObject({
    narrativeAgreement: { voice: fixedVoice }, nextReply: ['Leave the shutters closed.'],
    backgroundBrief: { sections: [{ text: note, references: ['Source1:P1'] }] },
  });
  expect(data.background.parts[0].passages[0].text).toBe(quoted + '\n\n');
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

test('the planning starter preserves drafts and retries one visible author message after cancellation', async () => {
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, 'synthetic planning starter');
  const sent: Prompt[] = [];
  let started!: () => void;
  let respond!: (value: string) => void;
  const dispatched = new Promise<void>(resolve => { started = resolve; });
  const pending = new Promise<string>(resolve => { respond = resolve; });
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async options => {
    if (options.task === 'foundation') return '{"characters":[]}';
    expect(options.task).toBe('brainstorm');
    sent.push(options.messages);
    if (sent.length === 1) {
      started();
      return pending;
    }
    return JSON.stringify({ reply: 'One village could keep a ledger of borrowed saucers.' });
  });
  try {
    await session.settings({ ...settings, model, systemPromptVersion: '2.2', keys: { venice: 'synthetic-planning-key' } });
    await session.create('The post boat', 'story');
    const scope = session.snapshot.source!.id;
    expect(session.planningStarter).toBeUndefined();
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.3' });
    const text = session.planningStarter;
    expect(text).toBe('Find something in this story worth developing. Show me one way it could matter.');
    session.draft('story', 'Do not send this prose.');
    session.draft('writing', 'Do not send this discussion.');
    session.draft('brainstorm', ' ');
    expect(session.planningStarter).toBeUndefined();
    expect(await session.askWhatStandsOut(scope)).toBeFalsy();
    session.draft('brainstorm', '');
    expect(await session.askWhatStandsOut('stale')).toBeFalsy();
    session.discussBackground('synthetic-brief-candidate');
    session.draft('brainstorm', '');
    expect(session.planningStarter).toBeUndefined();
    expect(await session.askWhatStandsOut(scope)).toBeFalsy();
    session.leaveBackground();
    expect(sent).toHaveLength(0);
    const first = session.askWhatStandsOut(scope);
    const duplicate = session.askWhatStandsOut(scope);
    session.draft('brainstorm', 'A new draft');
    expect(await duplicate).toBeFalsy();
    await dispatched;
    session.cancel('brainstorm');
    respond('{"reply":"This response arrived after cancellation."}');
    expect(await first).toBeFalsy();
    const interrupted = (await repo.source(scope)).brainstorm;
    expect(interrupted.filter(message => message.kind === 'partner')).toHaveLength(0);
    expect(await session.discuss('brainstorm', undefined, interrupted.find(message => message.kind === 'author')!)).toBe(true);
    expect(sent).toHaveLength(2);
    expect(JSON.parse(sent[0][1].content).currentAuthor).toBe(text);
    expect(JSON.stringify(sent[0])).not.toMatch(/Do not send|A new draft/);
    const saved = await repo.source(scope);
    const authors = saved.brainstorm.filter(message => message.kind === 'author');
    expect(authors.map(message => message.text)).toEqual([text]);
    expect(saved.brainstorm.filter(message => message.replyTo === authors[0].id)).toHaveLength(1);
    expect(saved.ideas).toHaveLength(0);
    expect(saved.turns).toHaveLength(0);
    expect(saved.writing).toHaveLength(0);
    expect(saved.foundation).toBe('');
    expect(session.snapshot.drafts).toMatchObject({
      story: 'Do not send this prose.', writing: 'Do not send this discussion.', brainstorm: 'A new draft',
    });
  } finally {
    respond('');
    await session.lock();
    db.db.close();
  }
});

test('the conversational hint counts before Background allocation and overflow', () => {
  const source = newSource('Island ferry', 'story', settings);
  source.narrativeStyle = { profiles: narrativeProfiles.map(profile => profile.id) };
  const question = { id: 'ask', text: 'What can we do with the ferry?', kind: 'author' as const, at: 2 };
  const build = (backgroundBudget: number) => packet('brainstorm', source, emptyDerived(), undefined, question, undefined,
    { systemPromptVersion: '2.3', model, backgroundBudget });
  const size = requestTokens(JSON.stringify(build(40_000).messages));
  expect(() => build(size + 79)).toThrow(/context budget|request budget/);
  source.background = [newBackgroundPart('Timetable', 'Two boats berth after dark. '.repeat(3000), 'paste')];
  const result = build(size + 3000);
  expect(result.messages[0].content).toContain('In open exploration,');
  expect(JSON.parse(result.messages[1].content).currentAuthor).toBe(question.text);
  expect(requestTokens(JSON.stringify(result.messages))).toBeLessThanOrEqual(size + 3000);
  expect(result.omitted.length).toBeGreaterThan(0);
});

test('planning stays separate and standalone Discuss reaches Writing by its existing transcript only', async () => {
  const db = await LocalDatabase.open(id());
  const repo = await Repository.create(db, 'synthetic conversation boundaries');
  const calls: { task: string; messages: Prompt }[] = [];
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), async options => {
    if (options.task === 'foundation') return '{"characters":[]}';
    calls.push({ task: options.task, messages: options.messages });
    if (options.task === 'brainstorm') return JSON.stringify({ reply: 'Perhaps the baker collects saucers.',
      ideas: [{ text: 'A visit to the baker.', type: 'scene', target: null }] });
    if (options.task === 'discuss') return JSON.stringify({ reply: 'The empty hook could be a good place to start.',
      ideas: [{ text: 'The boat returns in fog.', type: 'scene', target: null }] });
    return '{"reply":"","characters":[]}';
  });
  try {
    await session.settings({ ...settings, model, systemPromptVersion: '2.3', keys: { venice: 'synthetic-conversation-key' } });
    await session.create('Island post', 'story');
    const scope = session.snapshot.source!.id;
    session.draft('brainstorm', 'What might go on in this village?');
    expect(await session.discuss('brainstorm')).toBe(true);
    const planned = await repo.source(scope);
    expect(planned.ideas).toMatchObject([{ text: 'A visit to the baker.', state: 'later' }]);
    session.draft('story', 'I tie up the boat.');
    session.draft('writing', 'Where could we begin?');
    expect(await session.discuss('writing')).toBe(true);
    expect(session.snapshot.drafts.story).toBe('I tie up the boat.');
    expect(calls.map(call => call.task)).toEqual(['brainstorm', 'discuss']);
    expect(calls[1].messages[0].content).toContain('In open exploration,');
    expect(calls[1].messages[1].content).not.toContain('collects saucers');
    const saved = await repo.source(scope);
    expect(saved.ideas).toEqual(planned.ideas);
    expect(saved.writing.at(-1)?.proposals).toMatchObject([{ kind: 'idea', text: 'The boat returns in fog.' }]);
    expect(saved.turns).toEqual([]);
    const [system, user] = packet('narrative', saved, session.snapshot.derived, { ...tinyAction, input: session.snapshot.drafts.story, pov: '' },
      undefined, undefined, { systemPromptVersion: '2.3', model }).messages;
    expect(system.content).not.toContain('In open exploration,');
    expect(JSON.parse(user.content).recentCreativeDiscussion.at(-1).text).toContain('empty hook');
    expect(user.content).not.toMatch(/collects saucers|returns in fog/);
  } finally {
    await session.lock();
    db.db.close();
  }
});
