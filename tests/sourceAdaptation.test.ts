import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { backgroundPassages, newBackgroundPart } from '../src/background';
import type { Envelope } from '../src/crypto';
import { emptyDerived, id, initialGlobals, newSource, type Activity } from '../src/domain';
import { DriveFiles } from '../src/driveFiles';
import { DriveSync } from '../src/driveSync';
import { packet } from '../src/prompts';
import { wire, type Completion } from '../src/provider';
import { activityKey, LocalDatabase, Repository, sourceKey } from '../src/repository';
import { Session } from '../src/session';
import { adaptationModes, candidatePacket, corpusCoverage, defaultAdaptation, extractionPacket, isDistilledBackground,
  planAdaptation, prepareCollection, reductionPacket, type AdaptationMode, type AdaptationOptions, type AdaptationReview } from '../src/sourceAdaptation';
import { copyPortableStory, decodeTransfer, encodeBackup, encodeTransfer } from '../src/transfer';
import { DriveFixture } from './driveFixture';

const tail = 'RAW ONLY · THE IVORY ROPE OF CHAPTER ELEVEN';
const opening = 'Mara counted the lights twice. Ivo waited for her to ask.';
const fall = 'Mara trusts the warden in autumn and speaks in clipped questions. Ivo uses tactful qualifying clauses and keeps the chalk exception private.';
const future = 'Mara resigns at the winter hearing if the sealed inspection ledger is recovered.';
const direction = 'Start in autumn. The writer plays Mara. Ivo may keep the chalk exception private. Player decisions can redirect the hearing.';
const sourceParts = (paragraphs: number) => [
  newBackgroundPart('chapter-2.txt', `${fall}\n\n` + 'Signal notes and apprentice rounds. '.repeat(45).concat('\n\n').repeat(paragraphs), 'file'),
  newBackgroundPart('chapter-11.txt', `${future}\n\n` + 'Old permits and flood rules. '.repeat(46).concat('\n\n').repeat(paragraphs) + tail, 'file'),
];

type Finding = { id: string; text: string; time: string };
type Input = { stage?: string; primary?: { anchor: string; text: string }[]; findings?: Finding[]; guide?: Finding[]; observations?: Finding[];
  currentAuthor?: string; adaptationCandidate?: unknown; mode?: string; intent?: string; documents?: { source: string; opening: string; passages: number }[];
  answer?: string };
type Request = { task: string; input: Input; system: string };
const observation = (reference: string, later: boolean) => ({ subject: 'Mara and Ivo', kind: 'character', time: later ? 'winter' : 'autumn',
  status: 'observation', text: later ? future : fall, references: [reference] });

function reply(input: Input) {
  if (input.stage === 'source-reading') {
    const later = input.primary!.some(item => /winter hearing|flood rules/u.test(item.text));
    return { findings: [observation(input.primary![0].anchor, later)] };
  }
  if (input.stage === 'source-consolidation') return { findings: input.findings!.filter((finding, index, items) =>
    index === items.findIndex(item => item.time === finding.time)).map(finding => ({
    subject: 'Mara and Ivo', kind: 'character', time: finding.time, status: 'observation', text: finding.text, findingIds: [finding.id],
  })) };
  if (input.stage === 'source-adaptation') {
    const pool = [...input.guide!, ...input.observations!];
    const early = pool.find(item => item.time === 'autumn') ?? pool[0];
    const late = pool.find(item => item.time === 'winter') ?? pool[0];
    return { sections: [
      { title: 'Autumn voices and knowledge', text: fall, role: 'starting-state', evidenceIds: [early.id] },
      { title: 'Winter possibility', text: future, role: 'future-planning', evidenceIds: [late.id] },
    ], direction: { text: direction, conflicts: [] } };
  }
  return { reply: 'The discovery can wait until Mara has a reason to ask.', changes: [{ kind: 'fact', text: future }] };
}

const sampleModel = { label: 'Synthetic model', fingerprint: 'synthetic-v1', budget: 24_000 };
const project = newSource('Synthetic academy', 'project', initialGlobals().settings);
const settingsFor = (mode: AdaptationMode): AdaptationOptions => ({ ...defaultAdaptation, mode, strategy: 'comprehensive', intent: 'Mara and Ivo in autumn' });

test('comprehensive reading packs every original passage once, Quick reaches the tail, and different intents reuse structured evidence', () => {
  const parts = sourceParts(105);
  parts[0].text += '\n\n' + '🧭"\\\n'.repeat(2100);
  const { manifest } = prepareCollection('Academy', parts);
  const snapshot = { version: 1, manifest };
  const full = planAdaptation(project.id, snapshot, parts, project, sampleModel, settingsFor('replay'));
  const reads = full.steps.filter(step => step.kind === 'read');
  expect(reads.length).toBeGreaterThan(4);
  expect(full.steps.some(step => step.kind === 'merge' && step.id.startsWith('m1-'))).toBe(true);
  const originals = reads.flatMap(step => step.passages);
  expect(new Set(originals.map(item => item.anchor)).size).toBe(originals.length);
  expect(originals.map(item => item.text).join('')).toBe(parts.map(part => part.text).join(''));
  expect(full.expectedCoverage.count).toBe(full.expectedCoverage.total);
  expect(full.maxCalls).toBe(full.steps.length * 2);
  for (const step of reads) {
    const prepared = extractionPacket(step, manifest);
    expect(Buffer.byteLength(JSON.stringify(wire(initialGlobals().settings.model, 'background-analysis', prepared.messages))) / 3).toBeLessThan(12_000);
    expect(prepared.messages[0].content).toContain('synopsis');
    expect(prepared.messages[0].content).toContain('what each person knows');
    expect(prepared.messages[1].content).not.toContain(full.options.intent);
    expect(() => prepared.decode({ findings: [observation('Source99:P77', false)] })).toThrow(/invalid response/);
    expect(prepared.decode({ findings: [], coverage: 100 })).toEqual({ findings: [], gaps: [] });
  }
  const quick = planAdaptation(project.id, snapshot, parts, project, sampleModel, { ...full.options, strategy: 'quick' });
  expect(quick.strategy).toBe('Quick sampled');
  expect(quick.expectedCoverage.count).toBeLessThan(quick.expectedCoverage.total);
  expect(quick.steps.filter(step => step.kind === 'read').flatMap(step => step.passages).at(-1)?.text).toContain(tail);
  expect(quick.expectedCoverage.missing.length).toBeGreaterThan(0);
  const scoped = planAdaptation(project.id, snapshot, parts, project, sampleModel, { ...full.options, documents: [1] });
  expect(scoped.expectedCoverage.covered.every(range => range.document === 1)).toBe(true);
  expect(scoped.expectedCoverage.count).toBe(backgroundPassages(parts[1].text).length);

  const directParts = sourceParts(1);
  const directManifest = prepareCollection('Academy', directParts).manifest;
  const direct = { version: 1, manifest: directManifest };
  for (const mode of Object.keys(adaptationModes) as AdaptationMode[]) {
    const plan = planAdaptation(project.id, direct, directParts, project, sampleModel, settingsFor(mode));
    expect(plan.strategy).toBe('Comprehensive');
    const step = plan.steps[0];
    if (step.kind !== 'read') throw new Error('Expected one direct reading');
    const record = extractionPacket(step, directManifest).decode({ findings: [observation(step.passages[0].anchor, false)] });
    const prepared = candidatePacket(plan, directManifest, project, [record], [record]);
    expect(prepared.messages[0].content).toContain(adaptationModes[mode].instruction);
    expect(JSON.parse(prepared.messages[1].content)).toMatchObject({ mode, intent: 'Mara and Ivo in autumn', observations: [] });
  }
  const first = reads[0];
  const e = extractionPacket(first, manifest).decode({ findings: [observation(first.passages[0].anchor, false)] });
  const reducer = reductionPacket({ kind: 'merge', id: 'm0-0', children: [first.id] }, [e]);
  expect(() => reducer.decode({ findings: [{ ...observation('not allowed', false), findingIds: ['invented'] }] })).toThrow(/invalid response/);
});

test('large plans stop at finite batches, and a single huge document keeps exact Unicode text', () => {
  const part = newBackgroundPart('Long text', '🧭 rules under pressure. '.repeat(51_000), 'paste');
  const { manifest, records } = prepareCollection('Long text', [part]);
  expect(records.map(([, segment]) => segment).join('')).toBe(part.text);
  expect(records.length).toBeGreaterThan(4);
  const plan = planAdaptation(project.id, { version: 1, manifest }, [part], project, sampleModel, settingsFor('continue'));
  expect(plan.steps).toHaveLength(32);
  expect(plan.steps.every(step => step.kind === 'read')).toBe(true);
  expect(plan.remaining).toBeGreaterThan(0);
  expect(plan.maxCalls).toBe(64);
  expect(plan.expectedCoverage.count).toBeLessThan(plan.expectedCoverage.total);
});

async function generator(complete: Completion, parallelAnalysis = 1) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic corpus test');
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  const settings = session.snapshot.globals.settings;
  await session.settings({ ...settings, keys: { venice: 'synthetic-fixture-key' }, model: { ...settings.model, parallelAnalysis } });
  await session.create('Lantern readings', 'project', source => ({ ...source, opening, background: [newBackgroundPart('Author notes', 'Keep the signal private.', 'paste')] }));
  return { local, repo, session, scope: session.snapshot.source!.id, entry: session.snapshot.globals.entries[0] };
}

function reviewFor(candidate: NonNullable<NonNullable<Session['snapshot']['sourceCollection']>['manifest']['candidate']>): AdaptationReview {
  return { sections: candidate.sections.map(({ title, text }, index) => ({ index, title, text })),
    replace: [], direction: candidate.direction, referenceOnly: false, acknowledgeCoverage: true, resolvedConflicts: false };
}

test('confirmed preparation checkpoints before dispatch, resumes without rereading, and admits portable author material once', async () => {
  const requests: Request[] = [];
  let release!: () => void;
  let held = true;
  const complete: Completion = async ({ task, messages }) => {
    const input = JSON.parse(messages[1].content) as Input;
    requests.push({ task, input, system: messages[0].content });
    if (task === 'foundation') return '{"characters":[]}';
    if (task === 'background-analysis' && requests.filter(request => request.input.stage === 'source-reading').length === 2 && held) {
      await new Promise<void>(resolve => { release = resolve; });
    }
    return JSON.stringify(reply(input));
  };
  const { local, repo, session, scope, entry } = await generator(complete);
  await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.3' });
  const server = new DriveFixture();
  const sync = await DriveSync.open(repo, new DriveFiles(() => 'fixture-source-drive', server.fetch), true);
  expect(await sync.flush()).toEqual([]);
  const prior = session.snapshot.source!;
  const outbox = await local.syncState();
  const parts = sourceParts(60);
  await session.saveCollection(scope, 'Autumn into winter', parts);
  expect(requests).toHaveLength(0);
  expect(await repo.source(scope)).toEqual(prior);
  expect(await local.syncState()).toEqual(outbox);
  const options = settingsFor('replay');
  session.setAdaptationDraft(options);
  const first = await session.prepareAdaptation(scope, options);
  expect(requests).toHaveLength(0);
  const active = session.runAdaptation(first);
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  const checkpoint = (await repo.sourceCollection(scope))!.manifest;
  expect(checkpoint.job).toMatchObject({ attempted: 2, pending: 1, completed: 1 });
  expect(Object.keys(checkpoint.evidence!.readings)).toHaveLength(1);
  session.pauseAdaptation();
  release();
  await active;
  expect((await repo.sourceCollection(scope))!.manifest).toEqual(checkpoint);
  const traces = JSON.parse(session.diagnostics.copy(checkpoint.job!.id, true)) as { request: unknown; response: string }[];
  expect(JSON.stringify(traces[0].request).includes(fall)).toBe(true);
  expect(JSON.parse(traces[0].response)).toHaveProperty('findings');
  expect(session.diagnostics.copy(checkpoint.job!.id, false)).not.toContain(fall);
  const sent = requests.length;
  await session.lock();
  sync.close();
  const reopened = await Repository.unlock(local, 'synthetic corpus test');
  const resumed = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), complete);
  await resumed.open(entry);
  expect(requests).toHaveLength(sent);
  const plan = await resumed.prepareAdaptation(scope, options);
  expect(plan.readings).toBe(first.readings - 1);
  held = false;
  await resumed.runAdaptation(plan);
  const manifest = resumed.snapshot.sourceCollection!.manifest;
  expect(corpusCoverage(manifest)).toMatchObject({ count: first.expectedCoverage.total, missing: [] });
  expect(manifest.candidate?.coverage.count).toBe(first.expectedCoverage.total);
  expect((await reopened.source(scope)).background).toEqual(prior.background);

  const candidate = manifest.candidate!;
  resumed.discussAdaptationCandidate(candidate.id, reviewFor(candidate).sections);
  await resumed.discuss('brainstorm');
  expect(requests.at(-1)?.input.adaptationCandidate).toBeDefined();
  expect(JSON.stringify(requests.at(-1)?.input)).not.toContain(tail);
  expect(resumed.snapshot.source?.brainstorm.at(-1)?.proposals).toEqual([]);
  expect(requests.at(-1)?.system).not.toContain('In open exploration,');
  const discussed = resumed.snapshot.source!.brainstorm.at(-1)!;
  resumed.discussAdaptationCandidate(candidate.id, reviewFor(candidate).sections);
  resumed.draft('brainstorm', '');
  expect(resumed.planningStarter).toBeUndefined();
  const accepted = reviewFor(candidate);
  await resumed.acceptAdaptation(scope, candidate.id, accepted);
  expect(resumed.planningStarter).toBeDefined();
  expect(resumed.retryReplyProblem(scope, 'brainstorm', discussed)).toContain('attachment');
  expect(await resumed.askWhatStandsOut(scope)).toBe(true);
  expect(requests.at(-1)?.input.adaptationCandidate).toBeUndefined();
  expect(requests.at(-1)?.system).toContain('In open exploration,');
  await expect(resumed.acceptAdaptation(scope, candidate.id, accepted)).rejects.toThrow(/changed/);
  const prepared = await reopened.source(scope);
  expect(prepared.opening).toBe(opening);
  expect(prepared.facts).toEqual([]);
  expect(prepared.backgroundBrief).toBeUndefined();
  expect(prepared.background?.filter(isDistilledBackground)).toHaveLength(2);
  expect(prepared.background?.[0]).toEqual(prior.background?.[0]);
  expect(prepared.background?.at(-1)?.text).toContain('events remain conditional');
  expect(prepared.foundation).toContain(direction);
  expect(await resumed.copy('First independent story', 'story')).toBe(true);
  const firstStory = resumed.snapshot.source!;
  expect(await reopened.sourceCollection(firstStory.id)).toBeUndefined();
  expect(firstStory.background?.[1].id).not.toEqual(prepared.background?.[1].id);

  await resumed.open(entry);
  const changed = { ...settingsFor('characters-new-plot'), useSaved: true };
  resumed.setAdaptationDraft(changed);
  const reuse = await resumed.prepareAdaptation(scope, changed);
  expect(reuse.steps.map(step => step.kind)).toEqual(['adapt']);
  await resumed.runAdaptation(reuse);
  let next = resumed.snapshot.sourceCollection!.manifest.candidate!;
  resumed.discussAdaptationCandidate(next.id, reviewFor(next).sections);
  resumed.draft('brainstorm', '');
  expect(resumed.planningStarter).toBeUndefined();
  await resumed.rejectAdaptation(scope, next.id);
  expect(resumed.planningStarter).toBeDefined();
  await resumed.runAdaptation(await resumed.prepareAdaptation(scope, changed));
  next = resumed.snapshot.sourceCollection!.manifest.candidate!;
  await resumed.acceptAdaptation(scope, next.id, { ...reviewFor(next), replace: prepared.background!.filter(isDistilledBackground).map(part => part.id),
    replaceDirection: prepared.foundation });
  expect(resumed.snapshot.source?.foundation).toContain('Same characters, new plot');
  expect(resumed.snapshot.source?.foundation).not.toContain('Replay the original story');
  expect(await resumed.copy('Second independent story', 'story')).toBe(true);
  expect((await reopened.source(firstStory.id)).foundation).toBe(firstStory.foundation);
  expect(await reopened.sourceCollection(resumed.snapshot.source!.id)).toBeUndefined();

  const input = { operation: 'fixture', input: 'I tell the wardens and leave the floodgate shut.', mode: 'write' as const, pov: '' };
  for (const task of ['narrative', 'post', 'discuss', 'brainstorm'] as const) {
    const actual = packet(task, firstStory, emptyDerived(), input, { id: 'fixture', kind: 'author', text: input.input, at: 1 });
    expect(actual.messages[0].content).toContain('Future source beats are conditional');
    expect(actual.messages[1].content).not.toContain(tail);
    expect(actual.messages[1].content).toContain('winter hearing');
  }
  const memory = packet('memory', firstStory, emptyDerived(), undefined, undefined, [{ prose: input.input }]);
  expect(memory.messages[1].content).toContain(input.input);
  expect(memory.messages[1].content).not.toContain(future);

  await resumed.open(entry);
  const corpus = resumed.snapshot.sourceCollection!.manifest;
  const texts = await resumed.inspectCollection(scope, corpus);
  expect(texts).toEqual(parts);
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const request = local.db.transaction('records').objectStore('records').getAllKeys(IDBKeyRange.bound('source-preparation/', 'source-preparation/\uffff'));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  expect(keys.length).toBeGreaterThan(3);
  const records = await local.many<Envelope>(keys.map(String));
  expect(JSON.stringify(records)).not.toMatch(/Autumn into winter|apprentice rounds|winter hearing|IVORY ROPE/);
  expect(JSON.stringify(await local.syncState())).not.toContain('source-preparation');

  const data = { source: await reopened.source(scope) };
  const portable = encodeTransfer(data);
  const backup = await encodeBackup([data], 'synthetic backup');
  for (const transferred of [
    (await decodeTransfer(new Blob([portable])))[0],
    (await decodeTransfer(new Blob([backup]), 'synthetic backup'))[0],
    copyPortableStory(data),
  ]) {
    expect(transferred.background?.filter(isDistilledBackground)).toHaveLength(2);
    expect(JSON.stringify(transferred)).not.toContain(tail);
  }
  const files = new DriveFiles(() => 'fixture-source-drive', server.fetch);
  const upload = await DriveSync.open(reopened, files, true);
  expect(await upload.flush()).toEqual([]);
  const other = await LocalDatabase.open(id());
  const [header] = await files.list('header');
  const restored = await DriveSync.restore(other, 'synthetic corpus test', files, header);
  await restored.sync.refresh(sourceKey(scope));
  expect(await restored.repo.source(scope)).toEqual(data.source);
  expect(await restored.repo.sourceCollection(scope)).toBeUndefined();
  restored.sync.close();
  restored.repo.clear();
  other.db.close();
  upload.close();
  await resumed.removeCollection(scope, corpus.revision);
  expect(await reopened.sourceCollection(scope)).toBeUndefined();
  expect(await reopened.source(scope)).toEqual(data.source);
  expect(await local.get(sourceKey(scope))).toBeDefined();
  await resumed.lock();
  local.db.close();
}, 30_000);

test('a structural retry stays inside the plan and stale or partial review cannot write author data', async () => {
  let readingAttempts = 0;
  const { local, repo, session, scope, entry } = await generator(async ({ task, messages }) => {
    const input = JSON.parse(messages[1].content) as Input;
    if (task === 'foundation') return '{"characters":[]}';
    if (input.stage === 'source-reading' && !readingAttempts++) {
      return JSON.stringify({ findings: [observation('Source99:P99', false)] });
    }
    return JSON.stringify(reply(input));
  });
  const parts = [newBackgroundPart('Private notebook', [fall, 'Only wardens can assign rounds.', 'A wax seal sticks.', future, tail].join('\n\n'), 'paste')];
  await session.saveCollection(scope, 'Synthetic notebook', parts);
  const collection = session.snapshot.sourceCollection!.manifest;
  const options = { ...settingsFor('reference'), strategy: 'quick' as const };
  session.setAdaptationDraft(options);
  const plan = await session.prepareAdaptation(scope, options);
  await session.runAdaptation(plan);
  expect(readingAttempts).toBe(2);
  const saved = session.snapshot.sourceCollection!.manifest;
  expect(saved.job).toMatchObject({ attempted: 3, pending: 0, completed: 2 });
  expect(saved.job!.input).toBeLessThan(plan.input);
  expect(saved.job!.output).toBeLessThan(plan.output);
  const candidate = saved.candidate!;
  expect(candidate.coverage.count).toBe(3);
  await expect(session.acceptAdaptation(scope, candidate.id, { ...reviewFor(candidate), acknowledgeCoverage: false })).rejects.toThrow(/Acknowledge/);
  await session.changeSource(source => ({ ...source, facts: [{ id: id(), text: 'Author changed the current source.' }] }));
  await expect(session.acceptAdaptation(scope, candidate.id, reviewFor(candidate))).rejects.toThrow(/author material changed/);
  const original = await repo.sourceCollection(scope);
  const quota = vi.spyOn(local, 'commit').mockRejectedValueOnce(new DOMException('Synthetic quota exceeded', 'QuotaExceededError'));
  await expect(session.saveCollection(scope, 'Replacement', [newBackgroundPart('A new edition', 'Replacement text.', 'paste')], collection.revision))
    .rejects.toMatchObject({ name: 'QuotaExceededError' });
  quota.mockRestore();
  expect(await repo.sourceCollection(scope)).toEqual(original);
  expect(await session.inspectCollection(scope, collection)).toEqual(parts);
  await session.saveCollection(scope, 'New edition', [newBackgroundPart('A new edition', 'Replacement text.', 'paste')], collection.revision);
  expect(session.snapshot.sourceCollection?.manifest.evidence).toBeUndefined();
  await expect(session.inspectSourcePassage(scope, collection, 'Source1:P1')).rejects.toThrow(/earlier local collection/);
  await session.lock();
  const reopened = await Repository.unlock(local, 'synthetic corpus test');
  const readOnly = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), undefined, true);
  await readOnly.open(entry);
  const revision = readOnly.snapshot.sourceCollection!.manifest;
  expect(await readOnly.inspectSourcePassage(scope, revision, 'Source1:P1')).toBe('Replacement text.');
  await expect(readOnly.prepareAdaptation(scope, options)).rejects.toThrow(/unavailable/);
  await expect(readOnly.removeCollection(scope, revision.revision)).rejects.toThrow();
  const vault = reopened.vaultId;
  await readOnly.lock();
  expect(await local.deleteVault(vault)).toBe(true);
  expect(await local.get(`source-preparation/${scope}`)).toBeUndefined();
  local.db.close();
});

test('automatic reading samples every opening, then uses reviewable per-document depths', async () => {
  const requests: Input[] = [];
  const { local, session, scope } = await generator(async ({ messages }) => {
    const input = JSON.parse(messages[1].content) as Input;
    requests.push(input);
    return JSON.stringify(input.stage === 'source-survey' ? { recommendations: input.documents!.map(({ source }, index) =>
      ({ source, through: index === 0 ? 1 : 0, reason: index === 0 ? 'Establishes the setting.' : 'A separate plot.' })) } : reply(input));
  });
  const parts = sourceParts(6);
  await session.saveCollection(scope, 'Two chapters', parts);
  const options = { ...defaultAdaptation, mode: 'world-new-story' as const };
  session.setAdaptationDraft(options);
  const survey = await session.prepareAdaptation(scope, options);
  expect(survey.strategy).toBe('Opening excerpts');
  expect(requests).toHaveLength(0);
  await session.runAdaptation(survey);
  expect(requests.map(input => input.stage)).toEqual(['source-survey']);
  expect(requests[0].documents?.map(item => item.source)).toEqual(['Source1', 'Source2']);
  expect(requests[0].documents?.[0].opening).toContain(fall);
  expect(JSON.stringify(requests)).not.toContain(tail);
  expect(corpusCoverage(session.snapshot.sourceCollection!.manifest).count).toBe(0);
  const suggested = await session.prepareAdaptation(scope, options);
  expect(suggested.strategy).toBe('Recommended reading');
  expect(suggested.expectedCoverage.covered).toEqual([{ document: 0, first: 1, last: 1 }]);
  const approved = { ...options, readingOverrides: { 1: 2 } };
  session.setAdaptationDraft(approved);
  const plan = await session.prepareAdaptation(scope, approved);
  await session.runAdaptation(plan);
  expect(requests.filter(input => input.stage === 'source-reading').flatMap(item => item.primary!.map(passage => passage.anchor)))
    .toEqual(['Source1:P1', 'Source2:P1', 'Source2:P2']);
  expect(session.snapshot.sourceCollection?.manifest.candidate?.coverage.count).toBe(3);
  expect((await session.prepareAdaptation(scope, { ...options, mode: 'continue' })).steps.every(step => step.kind !== 'survey')).toBe(true);
  await session.lock();
  local.db.close();
});

test('parallel readings serialize reservations and recover both malformed and oversized results', async () => {
  const started: string[] = [];
  let releaseFirst!: () => void;
  const firstCanFinish = new Promise<void>(resolve => { releaseFirst = resolve; });
  let active = 0, peak = 0;
  let recovery: Input | undefined;
  const { local, session, scope } = await generator(async ({ messages }) => {
    const input = JSON.parse(messages[1].content) as Input;
    if (input.answer) {
      recovery = input;
      const answer = JSON.parse(input.answer);
      return JSON.stringify({ ...answer, gaps: answer.gaps.slice(0, 8) });
    }
    if (input.stage !== 'source-reading') return JSON.stringify(reply(input));
    active++;
    peak = Math.max(peak, active);
    const index = started.push(input.primary![0].anchor);
    if (index === 2) releaseFirst();
    if (index === 1) await firstCanFinish;
    active--;
    const answer = reply(input);
    if (index === 1) return JSON.stringify(answer).slice(0, -1);
    if (index === 2) return JSON.stringify({ ...answer, gaps: Array.from({ length: 9 }, (_, item) => `Gap ${item + 1}`) });
    return JSON.stringify(answer);
  }, 2);
  await session.saveCollection(scope, 'Several readings', sourceParts(35));
  const options = settingsFor('continue');
  const plan = await session.prepareAdaptation(scope, options);
  await session.runAdaptation(plan);
  const saved = session.snapshot.sourceCollection!.manifest;
  expect(peak).toBe(2);
  expect(started).toHaveLength(plan.readings);
  expect(recovery).toBeDefined();
  expect(saved.job).toMatchObject({ attempted: plan.steps.length + 1, pending: 0, completed: plan.steps.length, finished: true });
  expect(saved.candidate?.coverage).toMatchObject({ count: plan.expectedCoverage.total, missing: [] });
  const trace = session.diagnostics.copy(saved.job!.id, true);
  expect(trace).toContain('Recovered missing final JSON delimiters locally');
  expect(trace).toContain('gaps: Missing, invalid or over the allowed size.');
  await session.lock();
  local.db.close();
}, 15_000);

test('Custom requires explicit intent, persists before reading and exports only reviewed author material', async () => {
  const calls: Input[] = [];
  const complete: Completion = async ({ task, messages }) => {
    if (task !== 'background-analysis') return '{"characters":[]}';
    const input = JSON.parse(messages[1].content) as Input;
    calls.push(input);
    return JSON.stringify(reply(input));
  };
  const { local, repo, session, scope, entry } = await generator(complete);
  const blank = { ...settingsFor('custom'), intent: ' \n ' };
  const parts = sourceParts(2);
  await expect(session.saveCollection(scope, 'Invalid', parts, undefined, blank)).rejects.toThrow(/describe/i);
  const intent = 'Keep the apprentice’s vocabulary.\n\nUse the ferry rules for an unrelated comedy.';
  const options = { ...settingsFor('custom'), intent };
  await session.saveCollection(scope, 'Lantern archive', parts, undefined, { ...options, intent: `  ${intent}\n` });
  expect(await repo.sourceCollection(scope)).toMatchObject({ manifest: { initialOptions: options } });
  await session.lock();
  const reopened = await Repository.unlock(local, 'synthetic corpus test');
  const resumed = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), complete);
  await resumed.open(entry);
  expect(resumed.snapshot.adaptationDraft).toEqual(options);
  await expect(resumed.prepareAdaptation(scope, blank)).rejects.toThrow(/describe/i);
  await expect(resumed.prepareAdaptation(scope, { ...options, mode: 'unknown' as AdaptationMode })).rejects.toThrow(/supported/);
  const plan = await resumed.prepareAdaptation(scope, options);
  expect(calls).toHaveLength(0);
  await resumed.runAdaptation(plan);
  expect(calls.at(-1)).toMatchObject({ mode: 'custom', intent });
  const candidate = resumed.snapshot.sourceCollection!.manifest.candidate!;
  await expect(resumed.acceptAdaptation(scope, candidate.id, { ...reviewFor(candidate), direction: '' })).rejects.toThrow(/review/i);
  await resumed.acceptAdaptation(scope, candidate.id, { ...reviewFor(candidate), referenceOnly: true });
  const reference = resumed.snapshot.source!;
  expect(reference.foundation).toBe('');
  expect(reference.background?.at(-1)?.text).toContain('Analyze as reference');
  const reuse = { ...options, useSaved: true };
  resumed.setAdaptationDraft(reuse);
  await resumed.runAdaptation(await resumed.prepareAdaptation(scope, reuse));
  const next = resumed.snapshot.sourceCollection!.manifest.candidate!;
  await resumed.acceptAdaptation(scope, next.id, reviewFor(next));
  const accepted = resumed.snapshot.source!;
  const portable = { source: accepted, derived: emptyDerived() };
  const copy = copyPortableStory(portable);
  const [json] = await decodeTransfer(new Blob([encodeTransfer(portable)]));
  const [backup] = await decodeTransfer(new Blob([await encodeBackup([portable], 'synthetic backup')]), 'synthetic backup');
  for (const data of [copy, json, backup]) {
    expect(data.foundation).toBe(`Story adaptation · Custom story direction\n${direction}`);
    expect(data.background?.at(-1)?.text).toContain('Custom story direction');
    expect(JSON.stringify(data)).not.toContain(tail);
  }
  expect(calls.filter(item => item.stage === 'source-adaptation')).toHaveLength(2);
  await resumed.lock();
  local.db.close();
});
