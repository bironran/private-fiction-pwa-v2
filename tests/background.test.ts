import { readFile } from 'node:fs/promises';
import { zipSync } from 'fflate';
import { expect, test } from 'vitest';
import {
  acceptedBriefSourceStatus, backgroundBasis, backgroundPassages, newBackgroundPart, readingMaterial, resolveBackgroundReference, sourceTokens,
} from '../src/background';
import { naturalBackgroundOrder, previewBackgroundImport } from '../src/backgroundImport';
import { studyBackground } from '../src/backgroundPrompts';
import { characterBackground, emptyDerived, foundationFields, initialGlobals, newSource, remapSourceIds } from '../src/domain';
import { packet } from '../src/prompts';
import { backgroundInputBudget, fallbackBackgroundInputBudget, wire } from '../src/provider';
import { decodeTransfer, encodeBackup, encodeTransfer } from '../src/transfer';

const path = (name: string) => new URL(`./fixtures/background/${name}`, import.meta.url);
const ordered = ['previous-story/part-2.txt', 'previous-story/part-11.txt', 'style/01-voice.txt', 'style/02-author-note.txt', 'world/01-rules.txt'];
const bytes = (text: string) => new TextEncoder().encode(text);
const signal = () => new AbortController().signal;

test('previews the scrambled mixed ZIP, preserving exact decoded text and rejecting unsafe and corrupt archives', async () => {
  const scrambled = [
    'previous-story/part-11.txt',
    'world/01-rules.txt',
    'style/02-author-note.txt',
    'previous-story/part-2.txt',
    'style/01-voice.txt',
  ];
  const textEntries = await Promise.all(scrambled.map(async name => [
    name, new Uint8Array(await readFile(path(`mirror-gates/${name}`))),
  ] as const));
  const zipped = zipSync({
    ...Object.fromEntries(textEntries),
    '__MACOSX/._part-2.txt': bytes('ignored metadata fixture'),
    '.DS_Store': bytes('ignored metadata fixture'),
    'notes.bin': Uint8Array.of(0, 255, 1),
  });
  const preview = await previewBackgroundImport([new File([zipped], 'mirror-gates-mixed.zip')], signal());
  expect(preview.parts.map(item => item.path)).toEqual(ordered);
  expect(preview.ignored).toEqual(['__MACOSX/._part-2.txt', '.DS_Store', 'notes.bin']);
  expect(preview.parts.map(item => item.text)).toEqual(await Promise.all(ordered.map(name => readFile(path(`mirror-gates/${name}`), 'utf-8'))));
  const text = ' Café ☕\r\n\r\n   Élise\n';
  const decoded = await previewBackgroundImport([
    new File([bytes('\uFEFF' + text)], 'VOICE.MD'),
    new File([Uint8Array.of(0xff, 0xfe, 0x41, 0, 10, 0)], 'utf16.txt'),
    new File([Uint8Array.of(0x80, 0x81)], 'binary.txt'),
  ], signal());
  expect(decoded.parts.map(item => item.text)).toEqual(['A\n', text]);
  expect(decoded.unreadable).toEqual(['binary.txt']);
  expect(backgroundPassages(text).join('')).toBe(text);
  expect(backgroundPassages('x'.repeat(1899) + '☕' + '😀').join('')).toBe('x'.repeat(1899) + '☕' + '😀');
  expect(['p-002.txt', 'p-1000000000000000000000000000.txt', 'p-11.txt', 'p-2.txt', 'P-2.TXT', 'p-999999999999999999999999999.txt'].sort(naturalBackgroundOrder))
    .toEqual(['P-2.TXT', 'p-2.txt', 'p-002.txt', 'p-11.txt', 'p-999999999999999999999999999.txt', 'p-1000000000000000000000000000.txt']);
  await expect(previewBackgroundImport([new File([zipSync({ '../escape.txt': bytes('unsafe') })], 'bad.zip')], signal())).rejects.toThrow('unsafe file path');
  const symlink = zipSync({ 'link.txt': [bytes('elsewhere'), { os: 3, attrs: 0xa1ff0000 }] });
  await expect(previewBackgroundImport([new File([symlink], 'links.zip')], signal())).rejects.toThrow('invalid');
  await expect(previewBackgroundImport([new File([zipped.slice(0, -1)], 'bad.zip')], signal())).rejects.toThrow('invalid');
  const many = zipSync(Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`part-${i}.txt`, bytes('x')])));
  await expect(previewBackgroundImport([new File([many], 'too-many.zip')], signal())).rejects.toThrow('safety limit');
  await expect(previewBackgroundImport([new File([zipped], 'cancelled.zip')], AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
});

test('packs the full source above the warning threshold and reports actual omitted ranges when over budget', () => {
  const source = newSource('Budget', 'story', initialGlobals().settings);
  source.background = [newBackgroundPart('One', 'x'.repeat(15999), 'paste'), newBackgroundPart('Two', 'y', 'paste')];
  expect(sourceTokens(source.background)).toBe(4000);
  source.background.push(newBackgroundPart('Later', ' retained paragraph'.repeat(500), 'paste'));
  expect(sourceTokens(source.background)).toBeGreaterThan(6000);
  const input = { operation: 'test', mode: 'instruct' as const, input: 'Leave the lookout waiting.', pov: 'Iria' };
  source.turns.push({ id: 'turn', version: 'one', input: '', mode: 'write', pov: '', prose: 'A light flickers over the water.' });
  const original = source.background[0];
  const second = source.background[1];
  const later = source.background[2];
  source.backgroundBrief = {
    revision: 'brief', version: 1, basis: backgroundBasis(source),
    sections: [{ id: 'later', title: 'Later interpretation', description: '', text: 'The later passage suggests a second lookout.',
      references: [readingMaterial(source).references.get('Source3:P1')!] }],
    corrections: [], coverage: { complete: true, ranges: [
      { source: { id: original.id, revision: original.revision }, first: 1, last: backgroundPassages(original.text).length },
      { source: { id: second.id, revision: second.revision }, first: 1, last: 1 },
      { source: { id: later.id, revision: later.revision }, first: 1, last: backgroundPassages(later.text).length },
    ] },
  };
  const full = packet('narrative', source, emptyDerived(), input);
  const read = JSON.parse(full.messages[1].content) as { background: { coverage: { complete: boolean }; parts: { passages: { text: string }[] }[] } };
  expect(read.background.coverage.complete).toBe(true);
  expect(read.background.parts.map(item => item.passages.map(item => item.text).join(''))).toEqual(source.background.map(item => item.text));
  const model = initialGlobals().settings.model;
  const limited = packet('narrative', source, emptyDerived(), input, undefined, undefined, { backgroundBudget: 5_000 });
  const limitedWire = JSON.parse(JSON.stringify(wire(model, 'narrative', limited.messages)));
  const limitedData = JSON.parse(limitedWire.messages[1].content);
  expect(limited.background).toMatchObject({ complete: false, omitted: expect.arrayContaining([`Source3:P1–Source3:P${backgroundPassages(later.text).length}`]),
    omittedBriefSections: 0, excludedBriefSections: 0 });
  expect(limited.omitted).toContain('background passages beyond the request budget');
  expect(limitedData.backgroundBrief).toMatchObject({ status: 'Accepted for current background.',
    sections: [{ title: 'Later interpretation', references: ['Source3:P1'] }] });
  expect(limitedData).toMatchObject({ currentAuthorContribution: input.input, recent: [{ prose: 'A light flickers over the water.' }] });
  expect(source.background).toHaveLength(3);
  source.background.push(newBackgroundPart('Long', 'later material\n\n'.repeat(6400), 'paste'));
  const reduced = packet('narrative', source, emptyDerived(), input);
  expect(reduced.background).toMatchObject({ complete: false, omitted: expect.arrayContaining([expect.stringContaining('Source4:')]) });
  expect(reduced.background!.estimatedInput!).toBeLessThanOrEqual(fallbackBackgroundInputBudget);
  expect(JSON.parse(reduced.messages[1].content)).toMatchObject({ recent: [{ prose: 'A light flickers over the water.' }] });
  expect(reduced.messages[1].content).toContain(input.input);
  const venice = backgroundInputBudget(initialGlobals().settings.model, 'narrative');
  const defaultModelPacket = packet('narrative', source, emptyDerived(), input, undefined, undefined, { backgroundBudget: venice });
  expect(defaultModelPacket.background?.complete).toBe(true);
});

test('bounded oversized analysis exposes partial coverage and checks output anchors against actual requests', async () => {
  const source = newSource('Rules', 'project', initialGlobals().settings);
  source.background = [newBackgroundPart('World', 'The mirrors cost one sound.\n\n'.repeat(4500), 'paste')];
  const stages: string[] = [];
  const candidate = await studyBackground(source, '', 10_000, async (prompt, decode) => {
    const stage = prompt.background!.stage!;
    stages.push(stage);
    expect(prompt.background!.complete).toBe(false);
    const sent = JSON.parse(prompt.messages[1].content).background.parts;
    const anchor = sent[0].passages[0].anchor;
    if (stage === 'Identify supplied material') {
      const end = sent[0].passages.at(-1).anchor;
      const next = Number(end.split(':P')[1]) + 1;
      const material = { source: `${anchor}–P${next}`, types: ['world-rules'] };
      const plan = decode({ focus: ['world'], materials: [{ ...material, source: `${anchor}–${end}` }] });
      expect(() => decode({ focus: ['world'], materials: [material] })).toThrow(expect.objectContaining({
        issues: [expect.objectContaining({ field: 'materials[0].source' })],
      }));
      return plan;
    }
    if (stage === 'Continuity & world') return decode({ observations: [{ text: 'One sound is the cost.', references: [anchor] }] });
    expect(() => decode({ sections: [{ title: 'Costs', text: 'Unsent claim.', references: ['Source2:P1'] }] })).toThrow('unusable');
    expect(() => decode({ sections: [{ title: 'Costs', text: 'A range is a planning locator.', references: ['Source1:P1–Source1:P2'] }] })).toThrow('unusable');
    return decode({ sections: [{ title: 'Costs', text: 'One sound is the cost.', references: [anchor] }] });
  });
  expect(stages).toHaveLength(7);
  expect(candidate.coverage.complete).toBe(false);
  expect(candidate.coverage.ranges.every(range => range.source.id === source.background![0].id)).toBe(true);
  expect(candidate.coverage.ranges.at(-1)!.last).toBeLessThan(backgroundPassages(source.background[0].text).length);
  source.backgroundBrief = { ...candidate, revision: 'accepted', version: 1, corrections: [] };
  source.foundation = 'An unrelated Foundation change.';
  const reading = JSON.parse(packet('brainstorm', source, emptyDerived()).messages[1].content);
  expect(reading.backgroundBrief.status).toMatch(/partial analysis/);
  expect(reading.backgroundBrief.analyzedRanges).toEqual(candidate.coverage.ranges.map(range => range.first === range.last
    ? `Source1:P${range.first}` : `Source1:P${range.first}–Source1:P${range.last}`));
});

test('portable copies keep exact text, remap current and stale links, and preserve author guidance', async () => {
  const source = newSource('Voices', 'story', initialGlobals().settings);
  source.background = [newBackgroundPart('Dialogue', await readFile(path('character-voices.txt'), 'utf8'), 'file', 'style/dialogue.txt')];
  const ref = readingMaterial(source).references.get('Source1:P1')!;
  source.backgroundBrief = {
    version: 1, revision: 'brief-revision', basis: backgroundBasis(source),
    sections: [
      { id: 'section', title: 'Voices', description: 'Spoken contrast', text: 'Iria compressed her objections; Oran qualified his ask.', references: [ref] },
      { id: 'theme', title: 'Possible tension', description: '', text: 'Their different approaches could put trust under strain.', references: [] },
    ],
    corrections: [{ target: 'section', title: 'Voices', text: 'Iria is more direct in private.' }],
    coverage: { complete: true, ranges: [{ source: { id: ref.id, revision: ref.revision }, first: 1, last: backgroundPassages(source.background[0].text).length }] },
  };
  source.foundation = 'In this story Iria works alone. Keep the narration close and direct.';
  expect(acceptedBriefSourceStatus(source)).toBe('current');
  for (const task of ['narrative', 'post', 'discuss', 'brainstorm'] as const) {
    const data = JSON.parse(packet(task, source, emptyDerived()).messages[1].content);
    expect(data.foundation).toBe(source.foundation);
    expect(data.backgroundBrief.sections.map((section: { title: string }) => section.title)).toEqual(['Voices', 'Possible tension']);
  }
  const memory = JSON.parse(packet('memory', source, emptyDerived()).messages[1].content);
  expect(memory.historicalBackgroundGuide.interpretation).toEqual(source.backgroundBrief.sections.map(section => section.text));
  const derived = { ...emptyDerived(), fields: { foundation: source.foundation, characters: ['Iria', 'Oran'], background: characterBackground(source) } };
  const json = encodeTransfer({ source, derived });
  for (const data of [new Blob([json]), new Blob([await encodeBackup([{ source, derived }], 'synthetic-test-password')])]) {
    const [restored] = await decodeTransfer(data, 'synthetic-test-password');
    const copy = { ...restored, id: 'fresh' };
    expect(copy.background![0]).toMatchObject({ path: 'style/dialogue.txt', text: source.background[0].text });
    expect(copy.background![0].id).not.toBe(source.background[0].id);
    expect(copy.backgroundBrief!.basis.foundation).toBe('');
    expect(copy.backgroundBrief!.corrections[0].target).toBe(copy.backgroundBrief!.sections[0].id);
    expect(resolveBackgroundReference(copy, copy.backgroundBrief!.sections[0].references[0])?.text).toBe(resolveBackgroundReference(source, ref)?.text);
    expect(acceptedBriefSourceStatus(copy)).toBe('current');
    expect(foundationFields(copy, copy.derived!)?.characters).toEqual(['Iria', 'Oran']);
    expect(foundationFields({ ...copy, background: [] }, copy.derived!)).toBeUndefined();
  }
  const original = source.background[0];
  const stale = { ...remapSourceIds({ ...source, background: [{ ...original, revision: 'new', text: 'New evidence.' }] }), id: 'stale-copy' };
  expect(acceptedBriefSourceStatus(stale)).toBe('changed');
  expect(resolveBackgroundReference(stale, stale.backgroundBrief!.sections[0].references[0])).toBeUndefined();
  expect(JSON.parse(packet('narrative', stale, emptyDerived()).messages[1].content).backgroundBrief).toMatchObject({
    sections: [], authorCorrections: [{ text: 'Iria is more direct in private.' }],
  });
  const replacement = newBackgroundPart('Other source', 'Another passage has different history.', 'paste');
  const appended = { ...source, background: [replacement, original] };
  expect(acceptedBriefSourceStatus(appended)).toBe('added');
  const data = JSON.parse(packet('discuss', appended, emptyDerived()).messages[1].content);
  expect(data.backgroundBrief).toMatchObject({ status: expect.stringMatching(/has not been analyzed/),
    analyzedRanges: [expect.stringMatching(/^Source2:P1/)], sections: [
      { title: 'Voices', references: ['Source2:P1'] }, { title: 'Possible tension', references: [] },
    ] });
  const reordered = { ...appended, backgroundBrief: { ...source.backgroundBrief,
    basis: backgroundBasis({ ...source, background: [original, replacement] }),
    coverage: { complete: true, ranges: [...source.backgroundBrief.coverage.ranges,
      { source: { id: replacement.id, revision: replacement.revision }, first: 1, last: 1 }] },
  } };
  expect(acceptedBriefSourceStatus(reordered)).toBe('current');
  expect(resolveBackgroundReference(reordered, ref)?.part.id).toBe(original.id);
  const removed = { ...appended, background: [] };
  expect(acceptedBriefSourceStatus(removed)).toBe('removed');
  expect(JSON.parse(packet('narrative', removed, emptyDerived()).messages[1].content).backgroundBrief).toBeUndefined();
});


test('analysis can plan by section of a mixed paste and keep synopsis-based voice suggestions tentative', async () => {
  const source = newSource('Synopsis', 'project', initialGlobals().settings);
  source.background = [
    newBackgroundPart('Plot and world notes', 'Iria inspected the mirror and Oran asked her to reconsider.\n\nThey parted on bad terms.\n\nThe mirror costs one sound to use.', 'paste'),
    newBackgroundPart('Opening possibilities', 'They might meet again at the council.', 'paste'),
  ];
  const evidence = 'Suggestion for author review: Iria could speak more directly than Oran. No sample speech is supplied.';
  const stages: string[] = [];
  const candidate = await studyBackground(source, '', fallbackBackgroundInputBudget, async (prompt, decode) => {
    const stage = prompt.background!.stage!;
    stages.push(stage);
    const system = prompt.messages[0].content;
    if (stage === 'Identify supplied material') {
      expect(system).toContain('Synopsis-only material cannot establish actual speech');
      const materials = [
        { source: 'Source1:P1–P2', types: ['synopsis-history'] },
        { source: 'Source1:P3', types: ['world-rules'] },
        { source: 'Source2', types: ['opening-proposal'] },
      ];
      const plan = decode({ focus: ['characters'], materials });
      for (const source of ['Source1:P2–P1', 'Source1:P1–Source2:P1', 'Source3']) {
        expect(() => decode({ focus: ['characters'], materials: [{ source, types: ['synopsis-history'] }] })).toThrow(expect.objectContaining({
          issues: [expect.objectContaining({ field: 'materials[0].source' })],
        }));
      }
      return plan;
    }
    if (stage === 'Characters & relationships') {
      expect(system).toContain('Distinguish observed speech and private thoughts from explicit author guidance and tentative suggestions');
      expect(JSON.parse(prompt.messages[1].content).readingPlan.materials).toEqual([
        { source: 'Source1:P1–Source1:P2', types: ['synopsis-history'] },
        { source: 'Source1:P3', types: ['world-rules'] },
        { source: 'Source2', types: ['opening-proposal'] },
      ]);
      return decode({ observations: [{ text: evidence, references: ['Source1:P1'] }] });
    }
    expect(system).toMatch(/author guidance, interpretation, uncertainty and suggested directions/iu);
    return decode({ sections: [{ title: 'Possible character voices', text: evidence, references: ['Source1:P1'] }] });
  });
  expect(stages).toEqual(['Identify supplied material', 'Characters & relationships', 'Editorial integration']);
  expect(candidate.sections[0].text).toBe(evidence);
});
