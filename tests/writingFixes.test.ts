import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { initialGlobals, newSource, emptyDerived, type Source } from '../src/domain';
import { catalogEntries, catalogForStorage, fileLibrary, libraryFolders } from '../src/library';
import { directorSample, projectActivations, readSchedule } from '../src/ideaTiming';
import { postSceneReferences, readSceneCuts, resolveScenes } from '../src/scenes';

test('production AI transport has only the traced Session dispatch routes', () => {
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src).filter(name => /\.tsx?$/u.test(name));
  const calls = (pattern: RegExp) => files.filter(name => pattern.test(readFileSync(new URL(name, src), 'utf8')));
  expect(calls(/\b(?:requestCompletion|testAIConnection|createCompletion)\s*\(/u)).toEqual(['provider.ts', 'session.ts']);
  expect(calls(/this\.complete\s*\(/u)).toEqual(['session.ts']);
  expect(calls(/\/chat\/completions/u).sort()).toEqual(['provider.ts', 'providerConfig.ts']);
  const session = readFileSync(new URL('session.ts', src), 'utf8');
  expect([...session.matchAll(/this\.complete\(\{[\s\S]*?onDispatch: (attempt|observation)\.begin/gu)].map(match => match[1]))
    .toEqual(['attempt', 'observation']);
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
  expect(readSchedule({ kind: 'upcoming', duration: 'scene', selection: 'occasion', description: '  After the storm ' }, true))
    .toEqual({ kind: 'upcoming', description: 'After the storm' });
  expect(readSchedule({ kind: 'now', duration: 'few-turns' }, true)).toBeNull();
  expect(() => readSchedule({ kind: 'upcoming', duration: 'scene', selection: 'occasion', description: ' ' }, true)).toThrow();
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
  const cuts = readSceneCuts([
    { ref: fourth.ref, title: 'the crossing' },
    { ref: second.ref, title: 'The  crossing' },
    { ref: third.ref, title: 'The crossing part 2', previousTitle: 'Invalid\nTitle' },
  ], refs)!;
  const view = resolveScenes(source, { batches: [], sceneObservations: [{ id: 'first', version: 'v', cuts }, { id: 'replay', version: 'v', cuts }] });
  expect(view.ranges.map(scene => scene.title)).toEqual(['The crossing', 'The  crossing part 3', 'The crossing part 2', 'the crossing part 4']);
  expect(view.ranges.flatMap(scene => scene.spans.map(span => span.text)).join('')).toBe(turn.prose);
  expect(view.valid({ ...second.position, at: second.position.at + 1 })).toBe(false);
});
