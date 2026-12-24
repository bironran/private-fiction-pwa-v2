import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { acceptedBriefSourceStatus, backgroundBasis, newBackgroundPart } from '../src/background';
import { cardImportBytes, literalCardMacros, mapCardText, parseCharacterCard, readCharacterCards } from '../src/characterCardImport';
import {
  applyCharacterImport, cardAgreementProblem, cardMaterial, characterAgreement, characterImportMacros, characterImportParts, characterRoster, importPlanProblem,
  initialCardSelection, type CharacterImportPlan,
} from '../src/characterCardPlan';
import { automaticNotes, id, initialGlobals, newSource, type Activity, type Source, type Task } from '../src/domain';
import { type Prompt } from '../src/prompts';
import { activityKey, derivedKey, LocalDatabase, Repository } from '../src/repository';
import { Session } from '../src/session';
import { decodeTransfer, encodeTransfer, encodeBackup } from '../src/transfer';
import { clearCardOpening, suggestCardAgreement } from '../src/characterCardPrescan';
import { cardChunk, detailedCard, elara, marcus, png, pngChunk, ren, shortCard } from './fixtures/characterCards';

const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const elaraSelection = () => initialCardSelection(parseCharacterCard(bytes(elara)), 'elara.png');

test('parses V1, V2 and V3 and prefers usable V3 PNG metadata', () => {
  expect(parseCharacterCard(bytes(marcus))).toMatchObject({ version: 1, name: 'marcus vale' });
  const card = parseCharacterCard(png(cardChunk('chara', { ...elara, name: 'Ignored duplicate flat name' })));
  expect(card).toMatchObject({ version: 2, name: 'Elara Voss', fields: { description: elara.data.description },
    greetings: [elara.data.first_mes, ...elara.data.alternate_greetings] });
  expect(card.lore.map(entry => entry.enabled)).toEqual([true, false]);
  expect(parseCharacterCard(bytes(ren), 'en-GB')).toMatchObject({ version: 3, nickname: 'Réni', metadata: [{ label: 'Creator notes', text: 'Localized note' }] });
  expect(parseCharacterCard(png(cardChunk('chara', elara), cardChunk('ccv3', ren), cardChunk('ccv3', ren))).name).toBe('Ren Ilar');
  const fallback = parseCharacterCard(png(cardChunk('chara', elara), cardChunk('ccv3', ren, true)));
  expect(fallback.name).toBe('Elara Voss');
  expect(fallback.warnings[0]).toMatch(/chara fallback.*checksum/);
  expect(parseCharacterCard(png(cardChunk('chara', elara), pngChunk('iTXt', Buffer.from('ccv3\0unsupported')))).warnings[0])
    .toMatch(/chara fallback.*unsupported/);
  expect(parseCharacterCard(bytes({ ...elara, spec_version: '2.2' })).warnings[0]).toContain('2.2');
});

test('rejects damaged or unsupported inputs without discarding other selected cards', async () => {
  const encoded = (suffix: Buffer | string) => png(pngChunk('tEXt', Buffer.concat([Buffer.from('chara\0'), Buffer.from(suffix)])));
  const bad = [
    [png(), /no character card data/],
    [png(cardChunk('chara', elara, true)), /checksum/],
    [png(cardChunk('chara', elara), cardChunk('chara', ren)), /ambiguous/],
    [png(cardChunk('chara', elara)).subarray(0, -1), /truncated/],
    [png(pngChunk('iTXt', Buffer.from('ccv3\0other'))), /unsupported card metadata/],
    [encoded('%%%%'), /base64/],
    [encoded(Buffer.from([0xff]).toString('base64')), /UTF-8/],
    [encoded(Buffer.from('{wrong').toString('base64')), /valid JSON/],
    [bytes({ ...elara, spec: 'chara_card_v9' }), /unsupported/],
    [bytes({ name: 'A', personality: {} }), /personality must be text/],
    [bytes({ name: ' ', description: 'invalid' }), /needs a character name/],
    [bytes({ name: 'A', description: 'a'.repeat(2 * 1024 * 1024) }), /2 MiB/],
  ] as const;
  for (const [input, error] of bad) expect(() => parseCharacterCard(input)).toThrow(error);
  const usable = new File([new Uint8Array(bytes(ren))], 'incorrect-extension.png');
  const results = await readCharacterCards([new File([new Uint8Array(png())], 'ordinary.png'), usable], new AbortController().signal, 'en');
  expect(results).toMatchObject([{ filename: 'ordinary.png', error: expect.stringContaining('no character card data') }, { card: { name: 'Ren Ilar' } }]);
  const noRead = vi.fn();
  await expect(readCharacterCards([{ size: cardImportBytes + 1, arrayBuffer: noRead } as unknown as File], new AbortController().signal, 'en'))
    .rejects.toThrow('20 MiB');
  await expect(readCharacterCards(Array(33).fill(usable), new AbortController().signal, 'en')).rejects.toThrow('32 cards');
  const stop = new AbortController();
  stop.abort();
  await expect(readCharacterCards([usable], stop.signal, 'en')).rejects.toMatchObject({ name: 'AbortError' });
  expect(noRead).not.toHaveBeenCalled();
  const malformedOptional = parseCharacterCard(bytes({ ...elara, data: { ...elara.data,
    creator_notes: false, alternate_greetings: [3, 'Valid greeting'], character_book: { entries: [null] },
  } }));
  expect(malformedOptional.greetings).toEqual([elara.data.first_mes, 'Valid greeting']);
  for (const field of ['creator_notes', 'alternate greetings', 'lore entries']) expect(malformedOptional.warnings.join(' ')).toContain(field);
});

test('maps only selected fields and requires explicit collision decisions', () => {
  const adopted = { ...elaraSelection(), name: 'Elara Dain', user: 'Marcus Vale' };
  const material = cardMaterial(adopted, adopted.name, adopted.user);
  expect(material.foundation).toContain('Elara Dain distrusts strangers at the quay, even Marcus Vale.');
  expect(material.foundation).toContain('Voice examples (illustrative exchanges, not events in this story)');
  expect(literalCardMacros(material.foundation)).toEqual(['{{original}}']);
  expect(mapCardText('{{CHAR}}/{{user}}/<BOT>', '{{user}}', '$&')).toBe('{{user}}/$&/<BOT>');
  expect(JSON.stringify(material)).not.toMatch(/IGNORED|UNSELECTED|trigger-sentinel|ferry was intact|rang the bell/);
  expect(material.background).toMatchObject([{ title: 'Elara Dain · Lore · Night ferry', path: 'elara.png' }]);
  const existing = [{ name: 'Marcus Vale', owner: 'author' }] as const;
  const collision = initialCardSelection(parseCharacterCard(bytes(marcus)), 'marcus.json');
  expect(characterRoster([collision], [...existing]).error).toMatch(/existing name/);
  expect(characterRoster([{ ...collision, useExisting: true }], [...existing])).toMatchObject({
    resolved: [{ name: 'Marcus Vale' }], characters: existing, error: '',
  });
  expect(characterRoster([{ ...collision, name: 'Marcus Dain', owner: 'coauthor' }], [...existing]).characters)
    .toEqual([...existing, { name: 'Marcus Dain', owner: 'coauthor' }]);
  expect(characterRoster([collision, collision], []).error).toMatch(/More than one card/);
});

test('prescans mixed material, maps names in every selected field and respects explicit routing', () => {
  const detailed = { ...initialCardSelection(parseCharacterCard(bytes(detailedCard)), 'rich.json', 'Finn $& Reed'), name: 'Arin Vale' };
  const short = initialCardSelection(parseCharacterCard(bytes(shortCard)), 'short.json', 'vis');
  const existing = [{ name: 'Vis', owner: 'coauthor' }] as const;
  const roster = characterRoster([detailed, short], [...existing]);
  expect(roster.characters).toEqual([...existing, { name: 'Arin Vale', owner: 'coauthor' },
    { name: 'Finn $& Reed', owner: 'author' }, { name: 'Mira Quill', owner: 'coauthor' }]);
  expect(roster.resolved[1]?.user).toBe('Vis');
  const rich = cardMaterial(detailed, detailed.name, detailed.user);
  expect(rich.destination).toBe('analyze');
  expect(rich.foundation).toContain('Arin Vale is an adopted character');
  expect(rich.foundation).not.toMatch(/map conservator|speaks precisely|tide gates/);
  expect(rich.background.map(part => part.title)).toEqual([
    'Adopted character reference — Arin Vale', 'Arin Vale · Lore · Arin Vale and Finn $& Reed — tide gate reference',
  ]);
  expect(rich.background[0].text).toContain('Finn $& Reed: What are you looking for?');
  expect(JSON.stringify(rich)).not.toMatch(/\{\{(?:char|user)\}\}|IGNORED|UNSELECTED/i);
  expect(characterImportMacros(rich)).toEqual({ supported: [], other: ['{{original}}'] });
  expect(characterImportMacros({ ...rich, opening: '{{USER}} looked up.' }).supported).toEqual(['{{USER}}']);
  expect(cardMaterial(short, short.name, 'Vis').destination).toBe('foundation');
  expect(cardMaterial(short, short.name, 'Vis', 'x'.repeat(15_990)).destination).toBe('analyze');
  expect(cardMaterial(short, short.name, 'Vis', '', true)).toMatchObject({ scenarioOmitted: true });
  expect(cardMaterial({ ...detailed, destination: 'foundation' }, detailed.name, detailed.user).foundation).toContain('map conservator');
  const reference = { ...detailed, use: 'reference' as const };
  expect(cardMaterial(reference, reference.name, reference.user)).toMatchObject({ destination: 'background', foundation: '' });
  expect(characterRoster([reference], [...existing]).characters).toEqual(existing);
  expect(characterRoster([{ ...short, user: '{{char}}' }], []).error).toMatch(/placeholder/);
  expect(characterRoster([{ ...short, user: short.name }], []).error).toMatch(/Choose one owner/);
  expect(cardMaterial(initialCardSelection(parseCharacterCard(png(cardChunk('chara', detailedCard))), 'rich.png'),
    detailed.name, detailed.user).background.map(part => part.text)).toEqual(rich.background.map(part => part.text));
});

test('infers individual agreement settings only from identifiable prose or explicit cues', () => {
  const base = newSource('Story', 'story', initialGlobals().settings).partnership;
  function suggest(greeting: string, overrides: Partial<typeof shortCard> = {}, alternate_greetings: string[] = []) {
    const card = initialCardSelection(parseCharacterCard(bytes({ ...shortCard, first_mes: greeting, mes_example: '', ...overrides, alternate_greetings })), 'card.json', 'Finn');
    const { characters, resolved } = characterRoster([card], []);
    return suggestCardAgreement({ ...base, characters }, [card], resolved);
  }
  expect(suggest(shortCard.first_mes, shortCard).changes).toMatchObject({ voice: 'third', tense: 'past' });
  expect(suggest('"I wait by the door."', { mes_example: '{{char}}: I waited for you.' }).changes).toEqual({});
  expect(suggest('I waited by the door.', {}, ['{{char}} waits by the window.']).changes).toEqual({});
  expect(suggest('I waited by the door.').changes).toMatchObject({ voice: 'alternating-fixed', fixedViewpoint: 'Mira Quill', tense: 'past' });
  expect(suggest('I wait next to you.').changes).toMatchObject({ voice: 'alternating-first-second', authorViewpoint: 'Finn', tense: 'present' });
  expect(suggest('I wait by the door.', { mes_example: '{{user}}: *I look up.*' }).changes).toMatchObject({ voice: 'alternating' });
  expect(suggest('"Hello."', { personality: "Both writers narrate from {{user}}'s first-person viewpoint. Never write dialogue for {{user}}. Limit narration to what the focal character knows." })
    .changes).toMatchObject({ voice: 'shared-first', authorViewpoint: 'Finn', agency: 'minimal', limited: true });
  const nicknamed = initialCardSelection(parseCharacterCard(bytes(ren)), 'ren.json');
  expect(cardMaterial(nicknamed, 'Ren Ilar', '').foundation).toContain('Ren Ilar keeps maps');
  const unresolved = initialCardSelection(parseCharacterCard(bytes(shortCard)), 'short.json');
  expect(clearCardOpening([unresolved], characterRoster([unresolved], []).resolved)).toBeUndefined();
});

async function app(completion: ConstructorParameters<typeof Session>[3] = vi.fn()) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic character card test');
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), completion);
  return { local, repo, session };
}

test('admits an existing import atomically, fences stale fields, and preserves other author data and Memory', async () => {
  const completion = vi.fn();
  const { local, repo, session } = await app(completion);
  await session.create('Waiting harbour', 'story', source => {
    const first = newBackgroundPart('Saved history', 'The old harbor swayed in the wind.', 'paste');
    const initial: Source = { ...source, foundation: 'A promise to meet at the quay.', background: [first],
      turns: [{ id: 'turn', version: 'version', mode: 'write', pov: 'Marcus Vale', input: '', prose: 'The blue key remained intact.' }],
      partnership: { ...source.partnership, voice: 'alternating-fixed', fixedViewpoint: 'Elara Voss', selectedViewpoint: 'Marcus Vale',
        characters: [{ name: 'Elara Voss', owner: 'coauthor' }, { name: 'Marcus Vale', owner: 'author' }] },
    };
    initial.backgroundBrief = { revision: id(), version: 1, basis: backgroundBasis(initial), sections: [], corrections: [],
      coverage: { complete: true, ranges: [] } };
    return initial;
  });
  const original = session.snapshot.source!;
  const batch = { sources: ['version'], notes: ['The key is intact.'] };
  await repo.update(derivedKey(original.id), [{ apply: () => ({ fields: { foundation: original.foundation, characters: ['Elara Voss'] }, batches: [batch] }) }]);
  const adaptation = cardMaterial({ ...elaraSelection(), lore: [0] }, 'Elara Voss', 'Marcus Vale');
  const agreement = { ...characterAgreement(original.partnership),
    characters: [...original.partnership.characters, { name: 'Ren Ilar', owner: 'author' as const }] };
  const plan = { foundation: adaptation.foundation, background: adaptation.background, agreement };
  expect(cardAgreementProblem({ ...agreement, voice: 'alternating-first-second' })).toContain('one author-controlled');
  expect(importPlanProblem(original, { ...plan, foundation: 'x'.repeat(32_000) })).toContain('32,000');
  session.editMaterial('foundation', 'Unsaved author draft');
  expect(await session.saveCharacterImport(original, plan)).toContain('Foundation edits');
  expect(session.materialInput('foundation')).toBe('Unsaved author draft');
  session.editMaterial('foundation', original.foundation);
  const update = repo.update.bind(repo);
  const failed = vi.spyOn(repo, 'update').mockImplementation((key, operations) =>
    key === `2.1/${original.id}` ? Promise.reject(new DOMException('synthetic quota', 'QuotaExceededError')) : update(key, operations));
  expect(await session.saveCharacterImport(original, plan)).toContain('storage limit');
  failed.mockRestore();
  expect(await repo.source(original.id)).toEqual(original);
  await session.changeSource(source => ({ ...source, facts: [{ id: 'author-fact', text: 'The promise still stands.' }] }));
  expect(await session.saveCharacterImport(original, plan)).toBeUndefined();
  const saved = await repo.source(original.id);
  expect(saved.turns).toEqual(original.turns);
  expect(saved.facts).toEqual([{ id: 'author-fact', text: 'The promise still stands.' }]);
  expect(saved.foundation).toBe(original.foundation + '\n\n' + adaptation.foundation);
  expect(saved.partnership).toMatchObject(agreement);
  expect(saved.backgroundBrief).toEqual(original.backgroundBrief);
  expect(acceptedBriefSourceStatus(saved)).toBe('added');
  expect(await session.saveCharacterImport(original, plan)).toContain('changed');
  expect(await session.saveCharacterImport(saved, { foundation: '', background: [], opening: 'Old turn must remain' })).toContain('Writing');
  const derived = (await repo.derived(saved.id)).value;
  expect(derived.batches).toEqual([batch]);
  const portable = encodeTransfer({ source: saved, derived });
  const [restored] = await decodeTransfer(new Blob([portable]));
  expect(restored).toMatchObject({ foundation: saved.foundation, partnership: saved.partnership });
  expect(JSON.stringify(restored)).not.toMatch(/IGNORED|UNSELECTED|Unsaved author draft/);
  const [backup] = await decodeTransfer(new Blob([await encodeBackup([{ source: saved, derived }], 'test backup')]), 'test backup');
  expect(backup.background?.map(part => part.text)).toEqual(saved.background?.map(part => part.text));
  expect(completion).not.toHaveBeenCalled();
  await session.open();
  expect(await session.saveCharacterImport(saved, plan)).toContain('Reopen the story');
  await session.lock();
  local.db.close();
});

test('ordinary assembled packets keep card examples, reference reading and released facts in scope', async () => {
  const requests: { task: Task; messages: Prompt }[] = [];
  const { local, repo, session } = await app(async ({ task, messages }) => {
    requests.push({ task, messages });
    if (task === 'narrative') return 'I handed Marcus the intact blue key. He kept his promise, and I trusted him.';
    if (task === 'memory') return '{"notes":[{"text":"Elara began to trust Marcus; the blue key remained intact.","lasting":true}]}';
    if (task === 'background-analysis') return messages[0].content.includes('Identify the source types')
      ? '{"focus":[],"materials":[]}'
      : '{"sections":[{"title":"Ferry lore","text":"A copper token is relevant.","references":["Source1:P1"]}]}';
    if (task === 'foundation') return '{"characters":["Elara Voss","Marcus Vale"]}';
    return task === 'post' ? '{"reply":"","changes":[]}' : '{"reply":"A short pause can make the trust feel earned."}';
  });
  const material = cardMaterial({ ...elaraSelection(), lore: [0] }, 'Elara Voss', 'Marcus Vale');
  const plan: CharacterImportPlan = { ...material, opening: elara.data.first_mes };
  await session.create('The quay', 'story', source => applyCharacterImport(source, { ...plan, agreement:
    { ...characterAgreement(source.partnership), voice: 'alternating-fixed', fixedViewpoint: 'Elara Voss', limited: true,
      selectedViewpoint: 'Marcus Vale', characters: [{ name: 'Elara Voss', owner: 'coauthor' }, { name: 'Marcus Vale', owner: 'author' }, { name: 'Ren Ilar', owner: 'author' }] },
  }, characterImportParts(plan)));
  expect(requests).toEqual([]);
  const scope = session.snapshot.source!.id;
  const opening = session.snapshot.source!.turns[0];
  expect(opening).toMatchObject({ input: '', mode: 'write', pov: '', prose: elara.data.first_mes });
  expect(opening.operation).toBeUndefined();
  expect(session.snapshot.source!.writing).toEqual([]);
  await session.settings({ ...session.snapshot.globals.settings, keys: { venice: 'synthetic-card-key' } });
  await session.discuss('writing', undefined, undefined, 'Can the trust develop here?');
  await session.discuss('brainstorm', undefined, undefined, 'Explore the later ferry crossing.');
  await session.sendNarrative();
  await vi.waitFor(() => expect(session.postStatus(session.snapshot.source!.turns.at(-1)!)).toBe('admitted'));
  await session.pov('Ren Ilar');
  await session.sendNarrative();
  await vi.waitFor(() => expect(automaticNotes(session.snapshot.source!, session.snapshot.derived).map(note => note.text).join()).toContain('remained intact'), { timeout: 6000 });
  await session.sendNarrative();
  const narrative = requests.filter(request => request.task === 'narrative');
  const first = JSON.parse(narrative[0].messages[1].content);
  const second = JSON.parse(narrative[1].messages[1].content);
  const last = JSON.parse(narrative.at(-1)!.messages[1].content);
  expect(first.narrativeAgreement.fixedAIViewpoint).toBe('Elara Voss');
  expect(second.narrativeAgreement.fixedAIViewpoint).toBe('Elara Voss');
  expect(first.authorViewpoint).toMatchObject({ selectedCharacter: 'Marcus Vale' });
  expect(second.authorViewpoint).toMatchObject({ selectedCharacter: 'Ren Ilar' });
  expect(first.foundation).toContain('destroyed the blue key');
  expect(JSON.stringify(first.recent)).not.toContain('destroyed');
  expect(JSON.stringify(last.memory)).toContain('the blue key remained intact');
  expect(JSON.stringify(first.background)).toContain('copper token');
  for (const request of requests) {
    expect(request.messages.map(message => message.role)).toEqual(['system', 'user']);
    expect(JSON.stringify(request.messages)).not.toMatch(/IGNORED|UNSELECTED|trigger-sentinel|rang the bell/);
    expect(request.messages[0].content).not.toContain('Elara Voss');
    if (request.task === 'memory') expect(JSON.stringify(JSON.parse(request.messages[1].content).releasedExchanges)).not.toContain('destroyed');
  }
  await session.analyzeBackground();
  const analysis = requests.filter(request => request.task === 'background-analysis');
  expect(analysis.length).toBeGreaterThan(0);
  expect(JSON.stringify(analysis)).toContain('copper token');
  expect(JSON.stringify(analysis)).not.toMatch(/UNSELECTED|IGNORED/);

  for (const action of ['edit', 'retry'] as const) {
    await vi.waitFor(() => expect(session.postStatus(session.snapshot.source!.turns.at(-1)!)).toBe('admitted'));
    await session.mode('revise');
    session.draftRevision('Keep the key intact.');
    await session.sendRevision(action);
    const user = JSON.parse(requests.findLast(request => request.task === 'narrative')!.messages[1].content);
    expect(user.foundation).toContain('Starting characterization');
    expect(user.revision).toMatchObject({ action, instructions: 'Keep the key intact.' });
    expect(Object.hasOwn(user.revision, 'previousReply')).toBe(action === 'edit');
    expect(user.authorViewpoint).toEqual({ selectedCharacter: 'Ren Ilar' });
  }
  expect((await repo.source(scope)).turns[0]).toEqual(opening);

  await session.create('A ferry project', 'project', fresh => applyCharacterImport(fresh, plan, characterImportParts(plan)));
  expect(session.snapshot.source!.turns).toEqual([]);
  await session.suggestProject('opening');
  const setup = JSON.parse(requests.findLast(request => request.task === 'brainstorm')!.messages[1].content);
  expect(setup).toMatchObject({ recent: [] });
  expect(setup).not.toHaveProperty('foundation');
  expect(setup).not.toHaveProperty('openingDraft');
  expect(session.snapshot.source!.opening).toBe(opening.prose);
  await session.lock();
  local.db.close();
});
