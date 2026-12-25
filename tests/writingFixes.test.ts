import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { initialGlobals, newSource, emptyDerived, type Source } from '../src/domain';
import { catalogEntries, catalogForStorage, fileLibrary, libraryFolders } from '../src/library';
import { directorSample, projectActivations, readSchedule } from '../src/ideaTiming';
import { postSceneReferences, assessSceneCuts, resolveScenes } from '../src/scenes';

test('production AI transport has only the traced Session dispatch routes', () => {
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src).filter(name => /\.tsx?$/u.test(name));
  const calls = (pattern: RegExp) => files.filter(name => pattern.test(readFileSync(new URL(name, src), 'utf8')));
  expect(calls(/\b(?:requestCompletion|testAIConnection|createCompletion)\s*\(/u)).toEqual(['provider.ts', 'session.ts']);
  expect(calls(/this\.complete\s*\(/u)).toEqual(['session.ts']);
  expect(calls(/\/chat\/completions/u).sort()).toEqual(['provider.ts', 'providerConfig.ts']);
  const session = readFileSync(new URL('session.ts', src), 'utf8');
  expect(session.match(/this\.complete\(\{/gu)).toHaveLength(2);
  expect([...session.matchAll(/this\.complete\(\{[\s\S]*?onDispatch: (attempt\.begin|begin),/gu)].map(match => match[1]))
    .toEqual(['attempt.begin', 'begin']);
  expect(session).toContain('const begin = () => { observation.begin(); onProviderDispatch?.(); };');
});

test('normalized folders share active filters and retain archived members without a registry', () => {
  const globals = catalogForStorage({ ...initialGlobals(), folders: [{ id: 'unused' }], entries: [
    { id: 'a', title: 'Signal House', kind: 'story', updated: 1, folder: ' Coast ', favorite: true },
    { id: 'b', title: 'Fogbound', kind: 'project', updated: 2, folder: 'Coast' },
    { id: 'c', title: 'Orchard', kind: 'story', updated: 3, folderId: 'beta-only' },
    { id: 'd', title: 'Cove', kind: 'story', updated: 4, folder: 'Archive only', archived: true },
  ] } as Parameters<typeof catalogForStorage>[0]);
  expect(libraryFolders(globals.entries)).toEqual(['Coast']);
  expect(globals).not.toHaveProperty('folders');
  expect(globals.entries[2]).not.toHaveProperty('folderId');
  expect(catalogEntries(globals.entries, 'story', { kind: 'unfiled' }, item => item.updated).map(item => item.id)).toEqual(['c']);
  expect(catalogEntries(globals.entries, 'story', { kind: 'all' }, item => item.updated).map(item => item.id)).toEqual(['a', 'c']);
  const archived = fileLibrary(globals, { action: 'item', item: 'b', archived: true });
  const renamed = fileLibrary(archived, { action: 'rename', folder: 'Coast', name: 'Cafe\u0301' });
  expect(renamed.entries[1]).toMatchObject({ folder: 'Café', archived: true, updated: 2 });
  expect(fileLibrary(renamed, { action: 'remove', folder: 'Café' }).entries[1].folder).toBeUndefined();
  expect(libraryFolders(fileLibrary(renamed, { action: 'item', item: 'd', archived: false }).entries)).toEqual(['Archive only', 'Café']);
  expect(() => fileLibrary(renamed, { action: 'item', item: 'c', create: true, move: 'Bad\nname' })).toThrow();
});

test('the current scheduling branch alone grants permission and ambiguous Directors cannot dispatch', () => {
  expect(readSchedule({ kind: 'next-scene', duration: 'few-turns', automatic: true }, false)).toEqual({ kind: 'next-scene', automatic: false });
  expect(readSchedule({ kind: 'upcoming', duration: 'scene', selection: 'condition', description: '  After the storm ', conditionAuto: false }, true))
    .toEqual({ kind: 'upcoming', description: 'After the storm' });
  expect(readSchedule({ kind: 'now', duration: 'few-turns' }, true)).toBeNull();
  expect(() => readSchedule({ kind: 'upcoming', duration: 'scene', selection: 'condition', description: ' ', conditionAuto: true }, true))
    .toThrow('Describe when Coauthor should suggest this in 300 characters or fewer.');
  const source: Source = { ...newSource('Signal', 'story', initialGlobals().settings), ideas: [
    { id: 'a', role: 'director', updated: 1, text: 'Keep the sentences short.', state: 'now' },
    { id: 'b', role: 'director', updated: 2, text: 'Use long sentences.', state: 'now' },
  ] };
  expect(directorSample(source.ideas)).toEqual([]);
  expect(projectActivations(source, emptyDerived()).selected).toEqual([]);
});

test('scene positions deduplicate, preserve emoji offsets and reserve explicit part numbers', () => {
  const source = newSource('The ferry', 'story', initialGlobals().settings);
  const turn = { id: 't', version: 'v', mode: 'write' as const, pov: '', input: '',
    prose: 'The ferry arrived.\n\n🛟 They tied it up.\n\nAt dawn, it left.\n\nThe ferry returned.' };
  source.turns = [turn];
  source.rootSceneTitle = 'The crossing';
  const refs = postSceneReferences(source, emptyDerived(), turn);
  const second = refs.find(item => item.right.startsWith('🛟'))!;
  const third = refs.find(item => item.right.startsWith('At dawn'))!;
  const fourth = refs.find(item => item.right.startsWith('The ferry returned'))!;
  const { cuts } = assessSceneCuts([
    { ref: fourth.ref, title: 'the crossing' },
    { ref: second.ref, title: 'The  crossing' },
    { ref: third.ref, title: 'The crossing part 2', previousTitle: 'Invalid\nTitle' },
  ], refs);
  const [first, ...remaining] = cuts;
  const observation = { id: 'first', version: 'v', cuts: [first] };
  const replay = { ...observation, id: 'replay' };
  const conflict = resolveScenes(source, { batches: [], sceneObservations: [observation, { ...replay, cuts: remaining }] });
  expect(conflict.ranges).toHaveLength(1);
  const manual = { ...source, sceneMarks: remaining.map(cut => ({ ...cut, revision: cut.id })) };
  const view = resolveScenes(manual, { batches: [], sceneObservations: [observation, replay] });
  expect(view.ranges.map(scene => scene.title)).toEqual(['The crossing', 'The  crossing part 3', 'The crossing part 2', 'the crossing part 4']);
  expect(view.ranges.flatMap(scene => scene.spans.map(span => span.text)).join('')).toBe(turn.prose);
  expect(view.valid({ ...second.position, at: second.position.at + 1 })).toBe(false);
});

test('proposal timing recovers a single exact tag without granting permission', async () => {
  const { normalizeProposalTiming, proposalBasis, proposalPresentation } = await import('../src/ideaTiming');
  expect(normalizeProposalTiming('next-scene: Hide the chalk.', undefined, '')).toEqual({
    text: 'Hide the chalk.', timing: { kind: 'next-scene', automatic: false }, code: 'recovered',
  });
  expect(normalizeProposalTiming('next-scene: Hide the chalk.', 'later-story', '')).toMatchObject({
    text: 'Hide the chalk.', timing: { kind: 'later-story' }, timingReview: true, code: 'conflict',
  });
  for (const text of ['“next-scene: hold it,” Ada read.', 'Yesterday she wrote next-scene: here.', '**next-scene:** move it.']) {
    expect(normalizeProposalTiming(text, undefined, '')).toEqual({ text });
  }
  expect(normalizeProposalTiming('next-scene: maybe: Hide it.', undefined, '')).toMatchObject({ timingReview: true });
  expect(normalizeProposalTiming('Hide it.', 'upcoming', '')).toEqual({ text: 'Hide it.', timing: { kind: 'later-story' }, code: 'incomplete' });
  expect(normalizeProposalTiming('upcoming: Hide it.', undefined, '')).toEqual({ text: 'Hide it.', timing: { kind: 'later-story' }, code: 'incomplete' });
  expect(normalizeProposalTiming('next-scene: Hide it.', 'upcoming', '')).toEqual({ text: 'Hide it.',
    timing: { kind: 'later-story' }, timingReview: true, code: 'conflict' });
  expect(normalizeProposalTiming('Keep it.', 'tomorrow', '')).toMatchObject({ timingReview: true, code: 'unsupported' });
  expect(normalizeProposalTiming('next-scene:', undefined, '')).toEqual({ text: '' });

  const current = newSource('A chalk mark', 'story', initialGlobals().settings);
  current.turns = [{ id: 't', version: 'v', input: '', prose: 'The clerk put the chalk down.', pov: '', mode: 'write' }];
  const derived = emptyDerived();
  const proposal = { id: 'p', kind: 'idea', text: 'Hide the chalk.', state: 'later',
    timing: { kind: 'next-scene' }, basis: proposalBasis(current, derived) } as const;
  expect(proposalPresentation(proposal, current, derived)).toMatchObject({ label: 'Schedule for the next change', durationLabel: '3 turns',
    command: { action: 'save', state: 'later', timing: { kind: 'next-scene', automatic: true } } });
  expect(proposalPresentation({ ...proposal, basis: undefined }, current, derived).command).toEqual({ action: 'review' });
  expect(proposalPresentation(proposal, { ...current, kind: 'project' }, derived).command).toEqual({ action: 'review' });
  for (const [kind, label] of [['this-scene', 'Save for this situation'], ['upcoming', 'Save for when this happens'],
    ['later-story', 'Save for later'], ['maybe', 'Save for someday']] as const) {
    expect(proposalPresentation({ ...proposal, timing: { kind, description: 'When the clerk returns' } }, current, derived))
      .toMatchObject({ label, command: { action: 'save', state: 'later', timing: { automatic: false } } });
  }
});

test('an applied targeted plan keeps its author schedule and a different or revised plan remains reviewable', async () => {
  const { alreadyAppliedIdeaEdit } = await import('../src/ideaTiming');
  const source = newSource('The crossing', 'story', initialGlobals().settings);
  const derived = emptyDerived();
  source.plannedScenes = [
    { id: 'station', revision: 'station-v2', title: 'At the station' },
    { id: 'pier', revision: 'pier-v1', title: 'At the pier' },
  ];
  const target = { id: 'guidance', text: 'Put the receipt in view.', role: 'director', state: 'later',
    updated: 1, duration: 'few-turns', timing: { kind: 'upcoming', planId: 'station', automatic: true } } as const;
  source.ideas = [target];
  const proposal = { kind: 'idea', id: 'offer', target: target.id, text: target.text, state: target.state, role: target.role,
    planRevision: 'station-v2', timing: { kind: 'upcoming', planId: 'station' } } as const;
  expect(alreadyAppliedIdeaEdit(proposal, target, source, derived)).toBe(true);
  expect(alreadyAppliedIdeaEdit({ ...proposal, planRevision: 'station-v1' }, target, source, derived)).toBe(false);
  expect(alreadyAppliedIdeaEdit({ ...proposal, timing: { kind: 'upcoming', planId: 'pier' }, planRevision: 'pier-v1' }, target, source, derived)).toBe(false);
  expect(alreadyAppliedIdeaEdit({ ...proposal, role: undefined }, target, source, derived)).toBe(false);
});

test('the first retained start survives dense Post candidates and optional assessment failures stay distinguishable', () => {
  const source = newSource('The axle', 'story', initialGlobals().settings);
  const prior = { id: 'a', version: 'a', input: '', prose: 'The axle snapped.', mode: 'write', pov: '' } as const;
  const turn = { ...prior, id: 'b', version: 'b', input: '  Her feet touched the platform.', prose: Array.from({ length: 20 }, () =>
    'At dawn the station bell rang.').join('\n\n') };
  source.turns = [prior, turn];
  const refs = postSceneReferences(source, emptyDerived(), turn);
  expect(refs).toHaveLength(14);
  expect(refs[0].position).toMatchObject({ field: 'input', at: 2 });
  expect(assessSceneCuts(undefined, refs).outcome).toBe('omitted');
  expect(assessSceneCuts([], refs).outcome).toBe('continues');
  expect(assessSceneCuts([{ ref: 'p1' }, { ref: 'p1' }], refs)).toMatchObject({ outcome: 'invalid', invalid: 2, cuts: [] });
  expect(assessSceneCuts([{ ref: 'p1', title: 'Good\nBad' }, { ref: 'p2', automatic: true }], refs)).toMatchObject({
    outcome: 'partial', invalid: 1, cuts: [{ position: refs[0].position, title: undefined }],
  });
});

test('a retroactive boundary applies only to consent and scene duration witnessed on the correct side', async () => {
  const { authorTiming, ideaTimingStatus, manualIdea, proposalBasis, proposalPresentation, sceneLink } = await import('../src/ideaTiming');
  const { ideaInScope } = await import('../src/domain');
  const source = newSource('Signal log', 'story', initialGlobals().settings);
  const a = { id: 'a', version: 'va', input: '', prose: 'The keeper bolted the door.', pov: '', mode: 'write' } as const;
  const b = { ...a, id: 'b', version: 'vb', prose: 'The next morning a clerk opened the roof hatch.' };
  const c = { ...a, id: 'c', version: 'vc', prose: 'The clerk climbed through.' };
  const d = { ...a, id: 'd', version: 'vd', prose: 'In winter a survey began across town.' };
  const initial = { ...source, turns: [a] };
  const firstUse = { ...source, turns: [a, b, c] };
  const empty = emptyDerived();
  const before = authorTiming(initial, empty, { kind: 'next-scene', automatic: true });
  const after = authorTiming(firstUse, empty, { kind: 'next-scene', automatic: true });
  const range = (turn: typeof b) => ({ field: 'prose' as const, turnId: turn.id, version: turn.version, at: 0 });
  const late = { id: 'old-cut', position: range(b), late: { version: c.version, turnId: c.id } };
  const derived = { batches: [], sceneObservations: [{ id: 'old', version: b.version, predecessor: a.version, cuts: [late] }] };
  const waiting = { id: 'wait', state: 'later', text: 'Find a thumbprint.', updated: 1 } as const;
  expect(ideaTimingStatus({ ...waiting, timing: before }, firstUse, derived).state).toBe('eligible');
  expect(ideaTimingStatus({ ...waiting, timing: after }, firstUse, derived).state).toBe('wait');
  const pending = { ...waiting, kind: 'idea', timing: { kind: 'next-scene' }, basis: proposalBasis(firstUse, empty) } as const;
  expect(proposalPresentation(pending, firstUse, derived)).toMatchObject({
    label: 'Review timing', needsStart: true, reviewState: 'later',
  });
  const original = sceneLink(resolveScenes(firstUse, empty).current);
  const active = { ...waiting, duration: 'scene', state: 'now' } as const;
  expect(ideaInScope({ ...active, activation: { scene: original, usedAt: range(a), firstUsed: b.id } }, firstUse, derived)).toBe(false);
  expect(ideaInScope({ ...active, activation: { scene: original, usedAt: range(b), firstUsed: c.id } }, firstUse, derived)).toBe(true);
  const later = { ...firstUse, turns: [a, b, c, d] };
  const both = { ...derived, sceneObservations: [...derived.sceneObservations,
    { id: 'later', version: d.version, predecessor: c.version, cuts: [{ id: 'new-cut', position: range(d), late: { version: d.version, turnId: d.id } }] }] };
  expect(ideaTimingStatus({ ...waiting, timing: before }, later, both).state).toBe('review');
  expect(ideaTimingStatus({ ...waiting, timing: after }, later, both).state).toBe('eligible');
  const previous = { ...waiting, timing: before };
  expect(manualIdea(firstUse, derived, { ...previous, text: 'A clear thumbprint.' }, previous, false).ideas[0]?.timing).toEqual(before);
});

test('pending starts defer only the Director whose first successor is ambiguous', async () => {
  const { authorTiming, ideaTimingStatus, projectActivations } = await import('../src/ideaTiming');
  const { newSource, initialGlobals, emptyDerived } = await import('../src/domain');
  const start = newSource('The waiting room', 'story', initialGlobals().settings);
  const a = { id: 'a', version: 'av', input: '', mode: 'write' as const, pov: '', prose: 'The hearing ended.' };
  const b = { ...a, id: 'b', version: 'bv', prose: 'The cab turned up the avenue.\n\nThe gate was already shut.' };
  const c = { ...a, id: 'c', version: 'cv', prose: 'At sunrise Ada unlocked the office.' };
  const position = (turn: typeof a, at: number) => ({ turnId: turn.id, version: turn.version, field: 'prose' as const, at });
  const proposals = [{ id: 'cab', position: position(b, 0) }, { id: 'gate', position: position(b, b.prose.indexOf('The gate')) }];
  const incumbent = { id: 'incumbent', text: 'Stay at a distance.', revision: 'first', role: 'director' as const,
    duration: 'few-turns' as const, state: 'now' as const, updated: 1 };
  const successor = { id: 'successor', text: 'Close the distance.', revision: 'second', role: 'director' as const,
    state: 'later' as const, updated: 2, replaces: { id: incumbent.id, expectedRevision: incumbent.revision },
    timing: authorTiming({ ...start, turns: [a] }, emptyDerived(), { kind: 'next-scene', automatic: true }) };
  const unrelated = { id: 'later', text: 'Mention the filing cabinet.', state: 'later' as const, updated: 2,
    timing: authorTiming({ ...start, turns: [a, b] }, emptyDerived(), { kind: 'next-scene', automatic: true }) };
  const ask = { ...unrelated, id: 'ask', timing: { ...unrelated.timing, automatic: false } };
  const source = { ...start, turns: [a, b, c], ideas: [incumbent, successor, unrelated, ask] };
  const derived = { ...emptyDerived(), sceneObservations: [
    { id: 'group', version: b.version, predecessor: a.version, assessment: 'pending' as const, cuts: [], proposals },
    { id: 'later-confirmed', version: c.version, predecessor: b.version, assessment: 'detected' as const,
      cuts: [{ id: 'office', position: position(c, 0) }] },
  ] };
  expect(resolveScenes(source, derived).ranges.map(range => range.id)).toEqual(['@root', 'office']);
  expect(ideaTimingStatus(successor, source, derived)).toMatchObject({
    state: 'wait', reason: 'Review the earlier changes to see when this idea starts.',
  });
  expect(projectActivations(source, derived).selected.map(item => item.waiting.id)).toEqual([unrelated.id]);
  expect(ideaTimingStatus(ask, source, derived).state).toBe('suggest');
  const retained = { ...source, sceneMarks: proposals.map(cut => ({ ...cut, group: 'group', revision: cut.id })) };
  expect(ideaTimingStatus(successor, retained, derived).state).toBe('review');
  expect(ideaTimingStatus(unrelated, retained, derived)).toMatchObject({ state: 'eligible', scene: { id: 'office' } });
  const dismissed = { ...retained, sceneMarks: retained.sceneMarks.map(mark => ({ ...mark, removed: true as const })) };
  expect(projectActivations(dismissed, derived).selected.map(item => item.waiting.id)).toEqual([successor.id, unrelated.id]);
});
