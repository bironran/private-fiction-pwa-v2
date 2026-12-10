import { zipSync, strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import { anchorOf, automaticNotes, coveredMemory, currentSummaryRevision, id, ideaInScope, initialGlobals, newSource, type Derived, type Message, type Source } from '../src/domain';
import { BackupPassphraseRequired, decodeTransfer, encodeBackup, encodeLibrary, encodeTransfer } from '../src/transfer';
import { makeVault, VaultCipher } from '../src/crypto';
import { encodeHeader, encodeRecord } from '../src/recordWire';

test('v2 transfer retains author data with independent linked identities', async () => {
  const source = newSource('Three islands', 'story', initialGlobals().settings);
  const turn = { id: id(), version: id(), input: 'I arrived.', prose: 'An empty pier.', mode: 'write' as const, pov: '', operation: 'private-session-trace' };
  const summary: Message = { id: id(), kind: 'summary', text: 'Leave the pier quiet.', at: 0, anchor: { version: turn.version, ordinal: 1, preview: turn.prose } };
  source.turns.push(turn);
  source.writing.push(summary);
  source.brainstorm.push(summary);
  source.partnership.voice = 'alternating-fixed';
  source.partnership.tense = 'present';
  source.partnership.fixedViewpoint = 'Nell';
  source.partnership.participation = { conversation: 'quiet', ideas: 'natural' };
  source.partnership.characters.push({ name: 'Nell', owner: 'coauthor' });
  const proposal = { kind: 'idea', id: id(), state: 'later', text: 'Keep the pier quiet.', ideaType: 'atmosphere' } as const;
  source.writing.push({ id: id(), kind: 'partner', text: '', post: turn.version, at: 1, proposals: [proposal] });
  source.ideas.push({ id: id(), state: 'now', duration: 'scene', startsAfter: turn.id, text: proposal.text, updated: 0, ideaType: proposal.ideaType, proposal: proposal.id });
  source.foundation = 'A remote island.';
  const saved = encodeTransfer({ source });
  expect(saved).not.toContain('private-session-trace');
  const [restored] = await decodeTransfer(new Blob([saved]));
  expect(restored.title).toBe(source.title);
  expect(restored.turns[0].id).not.toBe(source.turns[0].id);
  expect(restored.turns[0].version).not.toBe(source.turns[0].version);
  expect(restored.writing[0].id).toBe(restored.brainstorm[0].id);
  expect(restored.writing[0].anchor?.version).toBe(restored.turns[0].version);
  expect(restored.partnership).toMatchObject({ voice: 'alternating-fixed', tense: 'present', fixedViewpoint: 'Nell', participation: source.partnership.participation });
  expect(restored.ideas[0]).toMatchObject({ duration: 'scene', startsAfter: restored.turns[0].id, ideaType: 'atmosphere', proposal: restored.writing[1].proposals![0].id });
  expect(restored.writing[1].proposals![0]).toMatchObject({ ideaType: 'atmosphere' });
});

async function v1Archive(alter = false) {
  const path = 'stories/fiction-synthetic';
  const format = (value: unknown) => strToU8(JSON.stringify(value));
  const files = {
    [`${path}/story-config.json`]: format({
      schemaVersion: 1, sourceStoryId: 'fiction-synthetic', title: 'The bridge',
      storyConfiguration: { premise: 'A tollkeeper goes home.', styleInstructions: ['Keep the rhythm slow.'],
        turnPov: { mode: 'alternating_first_fixed_ai', tense: 'past', userFocal: { name: 'Nell' }, aiFocal: { name: 'Mara' }, playerCharacters: [{ name: 'Nell' }] } },
      contextV3: { level1: { source: 'The lower bridge is old.' }, level2: { source: 'The toll is waived.' } },
      futureBoard: { ideas: [{ status: 'activated_by_user', currentVersionId: 'one', versions: [{ versionId: 'one', title: 'The bag', direction: 'Leave the bag behind.' }] }] },
      coauthorContext: { entries: [{ text: 'No surprise rescue.', disposition: 'agreed', authorConfirmed: true }] },
    }),
    [`${path}/records.jsonl`]: format({ kind: 'story_entry', position: 0, data: { authorship: 'user', text: 'The gate was open.' } }),
    [`${path}/meta-chat.jsonl`]: format({ kind: 'meta_message', position: 0, data: { role: 'assistant', text: 'Wait for the evening ferry.' } }),
  };
  const listed = await Promise.all(Object.entries(files).map(async ([path, contents]) => {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(contents)));
    return { path, bytes: contents.length, sha256Hex: Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') };
  }));
  if (alter) files[`${path}/records.jsonl`][0] ^= 1;
  return new Blob([new Uint8Array(zipSync({ ...files, 'manifest.json': format({
    format: 'private-fiction-archive', version: 2, encryption: 'plaintext', storyIds: ['fiction-synthetic'], files: listed,
  }) }))]);
}

test('v1 (previous experimental version, private) plaintext archive preview preserves exact prose, explicit decisions and uncertain material', async () => {
  const [story] = await decodeTransfer(await v1Archive());
  expect(story.title).toBe('The bridge');
  expect(story.turns[0].prose).toBe('The gate was open.');
  expect(story.foundation).toContain('The lower bridge is old.');
  expect(story.partnership).toMatchObject({ voice: 'alternating-fixed', tense: 'past', authorViewpoint: 'Nell', fixedViewpoint: 'Mara' });
  expect(story.ideas[0]).toMatchObject({ state: 'now', text: 'The bag\nLeave the bag behind.' });
  expect(story.facts.map(fact => ({ text: fact.text, legacy: Boolean(fact.legacy) }))).toEqual([
    { text: 'The toll is waived.', legacy: true }, { text: 'No surprise rescue.', legacy: false },
  ]);
  expect(story.writing[0]).toMatchObject({ kind: 'imported', text: 'Coauthor\nWait for the evening ferry.' });
  await expect(decodeTransfer(await v1Archive(true))).rejects.toThrow('integrity check');
});

test('encrypted portable backup authenticates its content and restores independent author copies', async () => {
  const source = newSource('The barred gate', 'story', initialGlobals().settings);
  source.foundation = 'Keep Irina’s promise.';
  source.facts.push({ id: id(), text: 'The key is brass.' });
  source.turns.push({ id: id(), version: id(), input: '', prose: 'Irina pushed a chair against the gate.', mode: 'write', pov: '' });
  const password = 'b';
  const first = await encodeBackup([{ source }], password);
  const second = await encodeBackup([{ source }], password);
  expect(first).not.toBe(second);
  expect(first).not.toContain(source.title);
  const file = new Blob([first]);
  await expect(decodeTransfer(file)).rejects.toBeInstanceOf(BackupPassphraseRequired);
  await expect(decodeTransfer(file, 'different password')).rejects.toThrow('Unable to unlock');
  const [copy] = await decodeTransfer(file, password);
  expect(copy.foundation).toBe(source.foundation);
  expect(copy.facts[0].text).toBe('The key is brass.');
  expect(copy.turns[0].prose).toBe(source.turns[0].prose);
  expect(copy.turns[0].id).not.toBe(source.turns[0].id);
  const corrupted = JSON.parse(first);
  corrupted.body.data = (corrupted.body.data[0] === 'A' ? 'B' : 'A') + corrupted.body.data.slice(1);
  await expect(decodeTransfer(new Blob([JSON.stringify(corrupted)]), password)).rejects.toThrow('damaged');
});

test.each(['encrypted backup', 'story JSON', 'library JSON'])('%s compacts automatic memory and preserves its links and author corrections', async format => {
  const source = newSource('The lantern', 'story', initialGlobals().settings);
  source.foundation = 'Nell is the keeper.';
  source.turns = ['The lamp was unlit.', 'Nell went inside.', 'A visitor knocked.'].map(prose => ({ id: id(), version: id(), input: '', prose, pov: '', mode: 'write' }));
  const [first, second] = source.turns;
  const [a, b] = [first.version, second.version];
  source.released = [a, b];
  source.ideas = [{ id: id(), text: 'Keep the visitor out.', state: 'now', duration: 'scene', startsAfter: first.id, updated: 0 }];
  source.facts = [{ id: id(), text: 'Nell carries a brass pin.', suppresses: 'Nell carries a copper pin.', suppressesId: `${a}/1` }];
  const baseline = { sources: [a], notes: ['The lamp is unlit.', 'Nell carries a copper pin.', 'The visitor is expected.'] };
  const derived: Derived = { rebuilding: true, rebuildId: id(), fields: { foundation: source.foundation, characters: ['Nell'] }, batches: [baseline, {
    sources: [b], operation: id(), notes: [], dependencies: [a], sceneStarts: [b], parts: [{ version: b, part: 0 }],
    changes: [
      { target: `${a}/0`, previous: JSON.stringify([[a], null]), text: 'The lamp is burning.', lasting: true },
      { target: `${a}/2`, previous: JSON.stringify([[a], null]) },
    ],
    fulfilled: [{ id: source.ideas[0].id, text: source.ideas[0].text }],
  }, { sources: [id()], notes: ['Superseded passage detail'] }] };
  derived.summary = { id: id(), revision: currentSummaryRevision(source, derived), text: 'The visitor waits for Nell.', anchor: anchorOf(source) };
  const secret = 'synthetic-key-to-remove';
  source.legacy = [secret];

  const story = { source, derived };
  const password = format === 'encrypted backup' ? 'b' : undefined;
  const archive = password ? await encodeBackup([story], password, [secret]) : format === 'story JSON' ? encodeTransfer(story, [secret]) : encodeLibrary([story], [secret]);
  expect(archive).not.toContain(secret);
  const [transfer] = await decodeTransfer(new Blob([archive]), password);
  const { derived: memory, ...copy } = transfer;
  const restored: Source = { ...copy, id: id() };
  expect(memory?.batches).toHaveLength(2);
  expect(memory?.rebuildId).toBeUndefined();
  expect(memory?.rebuilding).toBeUndefined();
  expect(restored.legacy).toEqual(['[redacted]']);
  expect(memory?.fields).toEqual(derived.fields);
  expect(automaticNotes(restored, memory!)).toMatchObject([{ text: 'The lamp is burning.', lasting: true }]);
  expect(restored.facts[0].suppressesId).toBe(memory!.batches[0].additions![1].id);
  expect(memory!.batches[1].fulfilled![0].id).toBe(restored.ideas[0].id);
  expect(ideaInScope(restored.ideas[0], restored, memory!)).toBe(false);
  expect([...coveredMemory(restored, memory!)]).toEqual(restored.released.map(version => `${version}/0`));
  expect(memory?.summary).toMatchObject({ anchor: anchorOf(restored), revision: currentSummaryRevision(restored, memory!) });
  expect(automaticNotes({ ...restored, turns: restored.turns.slice(0, 1) }, memory!).map(note => note.text)).toEqual([
    'The lamp is unlit.', 'The visitor is expected.',
  ]);
});

test('version 1 encrypted backups remain readable', async () => {
  const source = newSource('An older backup', 'story', initialGlobals().settings);
  const password = 'an earlier synthetic passphrase';
  const { header, root } = await makeVault(password);
  const cipher = new VaultCipher(header.vault, root);
  const format = 'private-fiction-v2-encrypted-backup';
  const body = await cipher.seal(format, 1, JSON.parse(encodeLibrary([{ source }])));
  cipher.clear();
  const file = new Blob([JSON.stringify({ format, version: 1, header: encodeHeader(header), body: encodeRecord(body) })]);
  const [copy] = await decodeTransfer(file, password);
  expect(copy.title).toBe(source.title);
  expect(copy.derived).toBeUndefined();
});
