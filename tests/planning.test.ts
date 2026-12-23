import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { currentSummaryRevision, emptyDerived, id, initialGlobals, newSource, type Activity, type Message } from '../src/domain';
import { newBackgroundPart, requestTokens } from '../src/background';
import { packet } from '../src/prompts';
import { priorDraftMask, proposalReference, replaceDocument, summaryForDetailRecheck, uncoveredPlanning } from '../src/planning';
import { activityKey, LocalDatabase, Repository, sourceKey } from '../src/repository';
import { decodeObject, ResponseValidationError } from '../src/responseJson';
import { Session } from '../src/session';
import { discussionSummary } from '../src/preparationState';
import { copyPortableStory, decodeTransfer, encodeTransfer } from '../src/transfer';
import { backgroundInputBudget, wire, type Completion } from '../src/provider';

const row = (kind: Message['kind'], text: string, replyTo?: string): Message => ({ id: id(), kind, text, replyTo, at: Date.now() });
const note = 'The spare key is in the blue teapot. Take it out before Mum comes.';
const appointment = 'This Friday, 4 pm — inspection and first show.';
const oldOpening = 'Fog folded the ferry into a paper hat before the stranger arrived.';
const oldFoundation = 'The lighthouse was shuttered when the first official came to the pier.';
const nextOpening = 'Mara held his hat through the ticket window and waited for him to ask.';
const model = { provider: 'venice', id: 'google-gemma-4-31b-it' } as const;

async function generator(complete: Completion) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic setup only');
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  await session.settings({ ...session.snapshot.globals.settings, keys: { venice: 'mock-only-key' } });
  await session.create('Ferry plans', 'project');
  return { local, repo, session };
}

test.each(['2.1', '2.2', '2.3'] as const)('Planning %s supplies the whole referent, facts and accepted context on the wire', systemPromptVersion => {
  const source = newSource('Plans', 'project', initialGlobals().settings);
  const first = row('author', 'Only Mara knows the bell is cracked.');
  source.brainstorm = [first, row('partner', 'One version.'), ...Array.from({ length: 30 }, (_, index) => row('author', `Planning item ${index}`))];
  const ask = row('author', 'Invent specific calendar entries and notes.');
  const answer = row('partner', 'Possible version. '.repeat(160) + appointment + '\n' + note, ask.id);
  source.brainstorm.push(ask, answer);
  const summary = row('summary', 'Ferry discussion: ' + 'No motive yet. '.repeat(180) + 'Keep the brass rail.');
  source.brainstorm.push(summary);
  source.writing = [summary];
  source.facts = Array.from({ length: 51 }, (_, index) => ({ id: id(), text: `Established fact ${index}: ` + (index === 50 ? 'Long wording. '.repeat(90) + 'Long fact endpoint.' : 'Setting') }));
  const current = row('author', 'Keep the appointment and the note exactly.');
  const built = packet('brainstorm', source, emptyDerived(), undefined, current, undefined, { model, systemPromptVersion, backgroundBudget: 24_000 });
  const sent = JSON.stringify(wire(model, 'brainstorm', built.messages));
  for (const value of [note, appointment, first.text, 'Established fact 0:', 'Long fact endpoint.', 'Keep the brass rail.']) expect(sent).toContain(value);
  expect(sent.split('Keep the brass rail.')).toHaveLength(2);
  expect(built.messages[0].content).toContain('each requested attribute');
  const baseline = currentSummaryRevision(source, emptyDerived());
  first.text += ' The rope theory was rejected.';
  expect(currentSummaryRevision(source, emptyDerived())).not.toBe(baseline);
  const tight = packet('summary', source, emptyDerived(), undefined, undefined, undefined, { model, systemPromptVersion, backgroundBudget: 3400 });
  expect(requestTokens(JSON.stringify(tight.messages)) + 80).toBeLessThanOrEqual(3400);
  expect(tight.planning!.coverage.missing).toBeGreaterThan(0);
  expect(tight.omitted.join(' ')).toContain('left out');
});

test('selected details save atomically and transfer independently of the summary', async () => {
  const { local, repo, session } = await generator(async ({ task, messages }) => {
    if (task === 'foundation' || task === 'memory') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    if (task === 'summary') return JSON.stringify({ text: 'There is a tentative visit and an established note.',
      rememberedDetails: [{ text: appointment, from: [data.discussion.find((row: { alias?: string }) => row.alias?.startsWith('a')).alias] }] });
    if (!data.currentAuthor.startsWith('Keep')) return JSON.stringify({ reply: `${appointment}\n${note}` });
    const partner = data.workingDiscussion.find((row: { speaker: string }) => row.speaker === 'partner');
    return JSON.stringify({ reply: 'These are available for review.', rememberedDetails: [
      { text: note, from: ['a0', partner.alias] },
      { text: appointment, from: ['a0', partner.alias] },
      { text: 'Unsupported addition.', from: [partner.alias] },
      { text: note, from: ['a0', partner.alias] },
    ] });
  });
  try {
    await session.discuss('brainstorm', undefined, undefined, 'Invent a note and calendar entry.');
    await session.discuss('brainstorm', undefined, undefined, 'Keep the second note exactly and review the calendar.');
    const reply = session.snapshot.source!.brainstorm.at(-1)!;
    expect(reply.detailReview).toMatchObject({ partial: true, rows: [{ text: note }, { text: appointment }] });
    expect(session.snapshot.source!.facts).toEqual([]);
    const [kept, skipped] = reply.detailReview!.rows;
    expect(await session.dismissDetail(reply.id, reply.detailReview!, skipped.id)).toBe(true);
    const selected = [{ id: kept.id, text: kept.text }];
    expect(await session.saveDetailReview(reply.id, reply.detailReview!, selected)).toBe(true);
    expect(await session.saveDetailReview(reply.id, reply.detailReview!, selected)).toBe(true);
    expect((await repo.source(session.snapshot.source!.id)).facts.map(row => row.text)).toEqual([note]);
    await session.summarize();
    const candidate = session.snapshot.derived.summary!;
    const extra = candidate.detailReview!.rows[0];
    const update = repo.update.bind(repo);
    const failure = vi.spyOn(repo, 'update').mockImplementation((key, operations) =>
      key === sourceKey(session.snapshot.source!.id) ? Promise.reject(new DOMException('Synthetic write failure', 'QuotaExceededError')) : update(key, operations));
    session.editSummary({ id: candidate.id, text: 'Reviewed summary wording.' });
    expect(await session.acceptSummary([{ id: extra.id, text: appointment }])).toBe(false);
    expect(session.snapshot.source!.facts.map(fact => fact.text)).toEqual([note]);
    expect(session.snapshot.source!.writing).toEqual([]);
    expect(session.snapshot.drafts.summary?.text).toBe('Reviewed summary wording.');
    failure.mockRestore();
    expect(await session.saveDetailReview(candidate.id, candidate.detailReview!, [{ id: extra.id, text: appointment }])).toBe(true);
    expect(await session.acceptSummary()).toBe(true);
    const source = session.snapshot.source!;
    expect(source.writing.filter(row => row.kind === 'summary')).toHaveLength(1);
    expect(source.brainstorm.find(row => row.id === candidate.id)?.coverage?.missing).toBe(0);
    expect(uncoveredPlanning(source)).toEqual([]);
    const portable = copyPortableStory({ source, derived: session.snapshot.derived });
    const decoded = await decodeTransfer(new Blob([encodeTransfer({ source })]));
    expect(decoded[0].brainstorm.find(row => row.detailReview)?.detailReview?.rows).toHaveLength(2);
    expect(portable.facts.map(row => row.text)).toEqual([note, appointment]);
    expect(await local.get(sourceKey(source.id))).toMatchObject({ format: 3 });
    expect(await session.copy('Saved material', 'story', undefined, { ideas: false, opening: false, summaries: false }, source)).toBe(true);
    expect(session.snapshot.source!.facts.map(row => row.text)).toEqual([note, appointment]);
    expect(session.snapshot.source!.brainstorm).toEqual([]);
    expect(session.snapshot.source!.writing).toEqual([]);
  } finally { await session.lock(); local.db.close(); }
});

test('a bare setup pair reaches review in one call and keeps both drafts independent', async () => {
  const opening = '“Mark it },{ here,” she said.\nHe wrote "Dock [2]" instead.';
  const pair = [{ kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: opening }];
  const response = pair.map(entry => JSON.stringify(entry)).join(',\n ');
  const complete = vi.fn<Completion>(async () => response);
  const { local, repo, session } = await generator(complete);
  try {
    await session.changeSource(source => ({ ...source, opening: oldOpening }));
    expect(await session.suggestProject()).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(session.diagnostics.list()[0]).toMatchObject({ outcome: 'admitted', response, detail: expect.stringContaining('Recovered') });
    const saved = await repo.source(session.snapshot.source!.id);
    expect(saved).toMatchObject({ foundation: '', opening: oldOpening, ideas: [], receipts: [] });
    const reply = saved.brainstorm.at(-1)!;
    expect(reply).toMatchObject({ text: '', proposals: [
      { ...pair[0], before: '', whole: true }, { ...pair[1], before: oldOpening, whole: true },
    ] });
    for (const stale of [[{ ...pair[0], text: 'A different charter.' }, pair[1]], [pair[0], { ...pair[1], text: nextOpening }]]) {
      complete.mockResolvedValue(stale.map(entry => JSON.stringify(entry)).join(','));
      expect(await session.retryReply(saved.id, 'brainstorm', reply)).toBe(false);
      expect((await repo.source(saved.id)).brainstorm.at(-1)).toEqual(reply);
    }
    expect(await session.decide(reply.proposals![1], 'accepted')).toBe(true);
    expect(await repo.source(saved.id)).toMatchObject({ foundation: '', opening });
  } finally { await session.lock(); local.db.close(); }
});

test.each([false, true])('Brainstorm reviews both documents from a pair with brackets=%s', async brackets => {
  const pair = [{ kind: 'foundation', text: 'The ferry runs at dawn.' }, { kind: 'opening', text: 'Mara heard the bell.' }];
  const bare = pair.map(entry => JSON.stringify(entry)).join(',');
  const response = brackets ? `[${bare}]` : bare;
  const complete = vi.fn<Completion>(async () => response);
  const { local, repo, session } = await generator(complete);
  try {
    expect(await session.discuss('brainstorm', undefined, undefined, 'Suggest both documents.')).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(session.diagnostics.list()[0]).toMatchObject({ outcome: 'admitted', response });
    const saved = await repo.source(session.snapshot.source!.id);
    expect(saved).toMatchObject({ facts: [], ideas: [], receipts: [], foundation: '', opening: '' });
    const reply = saved.brainstorm.at(-1)!;
    expect(reply).toMatchObject({ text: '', proposals: pair });
    expect(await session.decide(reply.proposals![0], 'accepted')).toBe(true);
    expect(await repo.source(saved.id)).toMatchObject({ foundation: pair[0].text, opening: '' });
  } finally { await session.lock(); local.db.close(); }
});

test('pair recovery is opt-in and consumes the entire response with the bounded parser', () => {
  const first = '{"kind":"foundation","text":"A"}';
  const second = '{"kind":"opening","text":"B"}';
  const pair = first + ',' + second;
  expect(() => decodeObject(pair)).toThrow(ResponseValidationError);
  expect(() => decodeObject('[' + pair + ']', { strict: true, allowChangePair: true })).toThrow(ResponseValidationError);
  expect(decodeObject(JSON.stringify('```json\n[' + pair + ']\n```'), { allowChangePair: true }).changes).toHaveLength(2);
  for (const invalid of [first + second, pair + ' prose', pair + ',' + second, pair.slice(0, -1),
    first + ',null', first + ',{"kind":"opening","text":"B","text":"C"}', ' '.repeat(128_000) + pair]) {
    expect(() => decodeObject(invalid, { allowChangePair: true })).toThrow(ResponseValidationError);
  }
});

test('a bad sibling never admits a partial pair or replaces an existing Foundation without a target', async () => {
  const first = JSON.stringify({ kind: 'foundation', text: 'A different coast.' });
  const second = JSON.stringify({ kind: 'opening', text: nextOpening });
  let response = first + ',' + second;
  const { local, session } = await generator(async ({ task }) => task === 'brainstorm' ? response : '{"characters":[]}');
  try {
    await session.changeSource(source => ({ ...source, foundation: oldFoundation, opening: oldOpening }));
    expect(await session.discuss('brainstorm', undefined, undefined, 'Suggest changes to both.')).toBe(false);
    const targeted = JSON.stringify({ kind: 'foundation', before: 'shuttered', text: 'reopened' });
    response = targeted + ',' + JSON.stringify({ kind: 'opening', before: 'An old opening from another draft.', text: nextOpening });
    expect(await session.discuss('brainstorm', undefined, undefined, 'Suggest changes to both.')).toBe(false);
    response = first + ',' + second;
    expect(await session.suggestProject('opening')).toBe(false);
    for (response of [first + ',' + first, first + ',{"kind":"opening","text":" "}',
      first + ',{"kind":"idea","text":"The captain hides a letter."}',
      first + ',{"kind":"opening","text":"B","ideas":[{"text":"hidden"}]}',
      '{"reply":"","changes":[' + first + ',' + second + ']}']) {
      expect(await session.suggestProject()).toBe(false);
    }
    expect(session.snapshot.source!.brainstorm.some(row => row.kind === 'partner')).toBe(false);
    expect(session.snapshot.source).toMatchObject({ foundation: oldFoundation, opening: oldOpening, ideas: [], receipts: [] });
    response = targeted + ',' + second;
    expect(await session.discuss('brainstorm', undefined, undefined, 'Suggest both edits.')).toBe(true);
    const reply = session.snapshot.source!.brainstorm.at(-1)!;
    expect(await session.decide(reply.proposals![0], 'accepted')).toBe(true);
    expect(session.snapshot.source).toMatchObject({ foundation: oldFoundation.replace('shuttered', 'reopened'), opening: oldOpening });
  } finally { await session.lock(); local.db.close(); }
});

test('ordinary Brainstorm Retry keeps the prior cards when only one member of a pair survives deduplication', async () => {
  const pair = [{ kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: oldOpening }];
  let response = JSON.stringify(pair);
  const { local, repo, session } = await generator(async () => response);
  try {
    expect(await session.discuss('brainstorm', undefined, undefined, 'Suggest both documents.')).toBe(true);
    const saved = await repo.source(session.snapshot.source!.id);
    const reply = saved.brainstorm.at(-1)!;
    response = JSON.stringify({ reply: 'Here is the note for review.', changes: [{ kind: 'fact', text: note }] });
    expect(await session.discuss('brainstorm', undefined, undefined, 'Record the note.')).toBe(true);
    response = JSON.stringify([{ ...pair[0], text: 'The port keeps a public ledger.' }, { kind: 'fact', text: note }]);
    expect(await session.retryReply(saved.id, 'brainstorm', reply)).toBe(false);
    expect((await repo.source(saved.id)).brainstorm.find(row => row.id === reply.id)).toEqual(reply);
  } finally { await session.lock(); local.db.close(); }
});

test('a formatter cannot admit a truncated Brainstorm pair by supplying the final delimiter', async () => {
  const complete = '{"kind":"foundation","text":"The ferry runs at dawn."},{"kind":"opening","text":"Mara heard the bell."}';
  const truncated = complete.slice(0, -1);
  const { local, session } = await generator(async ({ messages }) =>
    'malformed' in JSON.parse(messages[1].content) ? complete : truncated);
  try {
    expect(await session.discuss('brainstorm', undefined, undefined, 'Suggest both documents.')).toBe(false);
    expect(session.diagnostics.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ response: truncated, outcome: 'reply rejected' }),
    ]));
    expect(session.snapshot.source!.brainstorm.some(row => row.kind === 'partner')).toBe(false);
  } finally { await session.lock(); local.db.close(); }
});

test('attached feedback cannot approve a proposal and a scoped rewrite omits earlier prose on Retry', async () => {
  const sent: Array<Record<string, unknown>> = [];
  let scoped = 0;
  let pairInDiscussion = true;
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    sent.push(data);
    if (data.attachedProposal) return pairInDiscussion
      ? JSON.stringify([{ kind: 'fact', text: note }, { kind: 'next', text: 'Introduce a stranger.' }])
      : JSON.stringify({ reply: 'She should recognize him first.', directions: 'Mara recognizes him alone. His purpose stays open.',
        ideas: [{ text: 'Intrusive action' }], changes: [{ kind: 'fact', text: 'Intrusive fact' }] });
    if (data.authorReviewedDirections) return JSON.stringify({ reply: 'A new version.',
      changes: [{ kind: 'opening', text: nextOpening + (++scoped === 1 ? '' : ' He set down the ticket.') }] });
    return JSON.stringify({ reply: 'A pair.', changes: [{ kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: oldOpening }] });
  });
  try {
    expect(await session.suggestProject()).toBe(true);
    const first = session.snapshot.source!.brainstorm.at(-1)!;
    const opening = first.proposals!.find(row => row.kind === 'opening')!;
    const foundation = first.proposals!.find(row => row.kind === 'foundation')!;
    const ref = proposalReference(first, opening);
    session.draft('brainstorm', 'Private ordinary composer draft');
    expect(session.discussProposal(ref)).toBe(true);
    session.editProposalDiscussion('Accept that foundation change. Why did he recognize her?');
    expect(await session.discuss('brainstorm')).toBe(false);
    expect(session.snapshot.source!.brainstorm.filter(row => row.kind === 'partner')).toEqual([first]);
    pairInDiscussion = false;
    session.editProposalDiscussion('Why did he recognize her?');
    expect(await session.discuss('brainstorm')).toBe(true);
    expect(sent.at(-1)?.attachedProposal).toMatchObject({ text: oldOpening });
    expect(session.snapshot.drafts.brainstorm).toBe('Private ordinary composer draft');
    expect(session.snapshot.source!.ideas).toEqual([]);
    expect(session.snapshot.source!.facts).toEqual([]);
    expect(session.snapshot.source!.foundation).toBe('');
    const directions = session.directionsFor(ref).directions;
    expect(await session.suggestProject('opening', ref, directions, 'ticket window')).toBe(true);
    let newer = session.snapshot.source!.brainstorm.at(-1)!;
    expect(newer.proposals).toHaveLength(1);
    expect(await session.retryReply(session.snapshot.source!.id, 'brainstorm', newer)).toBe(true);
    newer = session.snapshot.source!.brainstorm.at(-1)!;
    expect(newer.proposals![0].text).toContain('He set down the ticket.');
    for (const data of sent.slice(-2)) {
      expect(data).toMatchObject({ authorReviewedDirections: directions, keepTheseExactWords: 'ticket window' });
      expect(JSON.stringify(data)).not.toMatch(/paper hat|shuttered|Why did he recognize|Private ordinary composer/);
    }
    expect(await session.decide(foundation, 'accepted')).toBe(true);
    expect(await session.decide(newer.proposals![0], 'accepted')).toBe(true);
    if (opening.kind !== 'opening') throw new Error('Expected Opening');
    expect(replaceDocument('A prefix ' + opening.before, opening)).toBeUndefined();
  } finally { await session.lock(); local.db.close(); }
});

test('material recovery preserves an empty edit, fences a changed field and leaves shared source intact when a local save fails', async () => {
  const { local, repo, session } = await generator(async () => { throw new Error('Material edits and recovery stay local.'); });
  let active = session;
  const scope = session.snapshot.source!.id;
  const key = sourceKey(scope);
  const unusedModel = { ...session.snapshot.globals.settings, keys: {} };
  try {
    await session.settings(unusedModel);
    await session.changeSource(source => ({ ...source, foundation: 'Saved foundation', opening: oldOpening }));
    session.editMaterial('opening', '');
    session.draft('brainstorm', 'Unsubmitted discussion remains local.');
    session.editMaterial('foundation', 'Replacement foundation');
    session.checkpoint();
    await session.flush();
    expect(await repo.source(scope)).toMatchObject({ foundation: 'Saved foundation', opening: oldOpening });
    await session.lock();
    const unlocked = await Repository.unlock(local, 'synthetic setup only');
    await unlocked.update(key, [{ apply: value => ({ ...(value as object), opening: nextOpening }) }]);
    active = new Session(unlocked, await unlocked.globals(), await unlocked.read<Activity>(activityKey),
      async () => { throw new Error('No model call expected.'); });
    await active.open(active.snapshot.globals.entries.find(entry => entry.id === scope));
    expect(active.materialDraft('opening')).toMatchObject({ text: '', base: oldOpening, recovered: true });
    expect(active.materialDraft('foundation')).toMatchObject({ text: 'Replacement foundation', recovered: true });
    expect(active.snapshot.drafts.brainstorm).toBe('Unsubmitted discussion remains local.');
    expect(await active.saveMaterial('opening')).toBe(false);
    expect((await unlocked.source(scope)).opening).toBe(nextOpening);
    const originalUpdate = unlocked.update.bind(unlocked);
    const error = vi.spyOn(unlocked, 'update').mockImplementation((stream, ops) =>
      stream === key ? Promise.reject(new DOMException('Synthetic local failure', 'QuotaExceededError')) : originalUpdate(stream, ops));
    expect(await active.saveMaterial('foundation')).toBe(false);
    expect(active.materialInput('foundation')).toBe('Replacement foundation');
    expect((await unlocked.source(scope)).foundation).toBe('Saved foundation');
    error.mockRestore();
    expect(await active.saveMaterial('foundation')).toBe(true);
    expect(active.materialDraft('foundation')).toBeUndefined();
    expect(active.materialDraft('opening')?.text).toBe('');
    active.discardMaterial('opening');
    await active.flush();
    expect(active.materialDraft('opening')).toBeUndefined();
    expect((await unlocked.source(scope)).opening).toBe(nextOpening);
  } finally { await active.lock(); local.db.close(); }
});

test('an earlier range fills only its selected missing span and keeps later corrections visible', () => {
  const source = newSource('Signal plan', 'project', initialGlobals().settings);
  const text = '😀 The first bell stays quiet. ' + 'Distant conversation with the station clerk. '.repeat(610) + 'The signal stays unresolved.';
  const first = row('author', text);
  source.brainstorm = [first];
  const partial = packet('summary', source, emptyDerived(), undefined, undefined, undefined, { backgroundBudget: 3800 });
  const span = partial.planning!.coverage.direct[0];
  expect(span).toMatchObject({ message: first.id, start: expect.any(Number) });
  expect(partial.planning!.coverage.missing).toBe(1);
  const reviewed = { ...row('summary', 'The signal is unresolved.'), coverage: partial.planning!.coverage };
  const latest = row('author', 'Correction: discard the signal possibility.');
  source.brainstorm.push(reviewed, latest);
  source.writing.push(reviewed);
  const earlier = packet('summary', source, emptyDerived(), undefined, undefined, undefined, { backgroundBudget: 3800,
    summaryRange: { first: first.id, last: first.id, start: 0, end: span.start } });
  const earlierSpan = earlier.planning!.coverage.direct.find(item => item.message === first.id)!;
  expect(earlierSpan.end).toBe(span.start);
  expect(earlierSpan.start).toBeLessThan(span.start!);
  expect(earlier.messages[1].content).toContain(latest.text);
  expect(earlier.planning!.coverage.direct.some(span => span.message === latest.id)).toBe(false);
  const supplied = JSON.parse(earlier.messages[1].content).discussion[0].text as string;
  expect(/^[\uDC00-\uDFFF]/u.test(supplied)).toBe(false);
});

test('an incomplete setup retry cannot replace the previous pair or save its optional actions', async () => {
  let retry = false;
  const { local, session } = await generator(async ({ task }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    return JSON.stringify({ reply: 'Setup response.', changes: [
      { kind: 'foundation', text: retry ? 'A different idea for the charter.' : oldFoundation },
      ...(!retry ? [{ kind: 'opening', text: oldOpening }] : []),
    ], rememberedDetails: [{ text: 'An unsolicited detail.', from: ['a0'] }] });
  });
  try {
    await session.suggestProject();
    const pair = session.snapshot.source!.brainstorm.at(-1)!;
    expect(pair.proposals).toHaveLength(2);
    retry = true;
    expect(await session.retryReply(session.snapshot.source!.id, 'brainstorm', pair)).toBe(false);
    expect(session.snapshot.source!.brainstorm.at(-1)).toEqual(pair);
    expect(session.snapshot.source!.facts).toEqual([]);
  } finally { await session.lock(); local.db.close(); }
});

test('Background pressure preserves complete author facts and one complete accepted summary', () => {
  const source = newSource('North gate', 'story', initialGlobals().settings);
  const background = 'A very long history on the bay. '.repeat(25000);
  const facts = Array.from({ length: 36 }, (_, index) => index === 0
    ? 'Silas alone thinks the north gate is safe. Mara saw the order to close it and knows it is barred.'
    : 'At crossing ' + index + ' the conductor has to send the porter a signed manifest when all the passengers have gone through the turnstile.');
  const summary = row('summary', 'Decisions for the morning trip. ' + 'The porter is to be warned about their arrival. '.repeat(24));
  source.background = [newBackgroundPart('Bay history', background, 'paste')];
  source.facts = facts.map(text => ({ id: id(), text }));
  source.brainstorm = [summary];
  source.writing = [summary];
  const author = row('author', 'How can they get in?');
  const setupAuthor = { ...author, planning: { kind: 'setup', scope: 'both' } as const };
  for (const task of ['narrative', 'discuss', 'brainstorm', 'post', 'summary', 'setup'] as const) {
    const stage = task === 'setup' ? 'brainstorm' : task;
    const scoped = task === 'setup' ? { ...source, kind: 'project' as const } : source;
    const budget = backgroundInputBudget(model, stage);
    const built = packet(stage, scoped, emptyDerived(), { mode: 'write', input: 'They look for a way in.', operation: 'probe', pov: '' },
      task === 'setup' ? setupAuthor : stage === 'narrative' || stage === 'summary' ? undefined : author, undefined,
      { model, systemPromptVersion: '2.3', backgroundBudget: budget });
    const body = wire(model, stage, built.messages);
    const data = JSON.parse(body.messages[1].content);
    expect(data.corrections, task).toEqual(facts);
    expect(data.acceptedSummaries?.map((entry: { text: string }) => entry.text), task).toEqual([summary.text]);
    if (stage !== 'summary') expect(built.background?.supplied, task).toBeGreaterThanOrEqual(2);
    expect(requestTokens(JSON.stringify(body)), task).toBeLessThanOrEqual(budget);
  }
});

test('tight packets account for escaping and report whole fact omissions', () => {
  const source = newSource('Tight packet', 'story', initialGlobals().settings);
  const common = 'Mara sees the blue signal.';
  const long = String.raw`"quoted" \\ "next"`.repeat(1200);
  source.facts = [{ id: id(), text: common }, { id: id(), text: long }];
  const settings = { model, systemPromptVersion: '2.3' as const, backgroundBudget: 4400 };
  const input = { mode: 'write' as const, input: 'A keeper says, “Go.”', operation: 'probe', pov: '' };
  const tight = packet('narrative', source, emptyDerived(), input, undefined, undefined, settings);
  expect(JSON.parse(tight.messages[1].content).corrections).toEqual([common]);
  expect(tight.omitted).toContain('1 author facts beyond the request budget');
  expect(requestTokens(JSON.stringify(wire(model, 'narrative', tight.messages)))).toBeLessThanOrEqual(settings.backgroundBudget);
  expect(() => packet('narrative', source, emptyDerived(), { ...input, input: long }, undefined, undefined, settings))
    .toThrow(/exceeds the model’s context budget/);
});

test('a stale remembered detail can be cited again, saved once and carried without a summary', async () => {
  const fact = 'Only Mara knows the bell is cracked.';
  let carried: string[] = [];
  const { local, repo, session } = await generator(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    if (task === 'summary') return JSON.stringify({ text: 'Mara has private knowledge.',
      rememberedDetails: [{ text: fact, from: [data.discussion.find((item: { text: string }) => item.text === fact).alias] }] });
    if (task === 'discuss') { carried = data.corrections; return '{"reply":"Keep that private."}'; }
    if (task !== 'brainstorm') return '{"characters":[]}';
    return data.currentAuthor === fact ? JSON.stringify({ reply: 'A private fact.',
      rememberedDetails: [{ text: fact, from: ['a0'] }] }) : '{"reply":"Let’s discuss the tram."}';
  });
  try {
    expect(await session.discuss('brainstorm', undefined, undefined, fact)).toBe(true);
    const old = session.snapshot.source!.brainstorm.at(-1)!;
    expect(await session.discuss('brainstorm', undefined, undefined, 'How often does the tram run?')).toBe(true);
    expect(session.detailReviewCurrent(old.id, old.detailReview!)).toBe(false);
    expect(await session.saveDetailReview(old.id, old.detailReview!, old.detailReview!.rows)).toBe(false);
    await session.summarize();
    const fresh = session.snapshot.derived.summary!;
    expect(fresh.detailReview?.rows.map(row => row.text)).toEqual([fact]);
    expect(await session.saveDetailReview(fresh.id, fresh.detailReview!, fresh.detailReview!.rows)).toBe(true);
    expect(await session.saveDetailReview(fresh.id, fresh.detailReview!, fresh.detailReview!.rows)).toBe(true);
    const stored = await repo.source(session.snapshot.source!.id);
    expect(stored.facts.map(row => row.text)).toEqual([fact]);
    expect(stored.receipts.filter(row => row.proposal.text === fact)).toHaveLength(1);
    expect(await session.copy('Ferry story', 'story', undefined, { ideas: false, opening: false, summaries: false }, stored)).toBe(true);
    expect(await session.discuss('writing', undefined, undefined, 'Who knows about the bell?')).toBe(true);
    expect(carried).toEqual([fact]);
  } finally { await session.lock(); local.db.close(); }
});

const earlierTicket = 'At twelve minutes to three, Mara held a paper ticket between her two fingers until the bell had finished ringing and the clerk folded his ledger like a wing.';
const ticketExcerpt = 'a paper ticket between her two fingers until the bell had finished ringing';

test('fresh setup removes distinctive interior excerpts from ordinary criticism and accepted summaries', () => {
  const source = newSource('Ticket plan', 'project', initialGlobals().settings);
  const author = { ...row('author', 'Suggest story foundations and opening.'), planning: { kind: 'setup', scope: 'both' } as const };
  const draft: Message = { ...row('partner', 'Here are two versions.', author.id),
    proposals: [{ kind: 'opening' as const, id: id(), before: '', text: earlierTicket, whole: true }] };
  const quotation = ticketExcerpt.replace('until the', '\n until   the');
  const feedback = row('author', 'Keep the public meeting. “' + quotation + '” Move it outside.');
  const summary = row('summary', 'Nobody boards. ' + ticketExcerpt + ' Keep her motive open.');
  source.brainstorm = [author, draft, feedback, summary];
  source.writing = [summary];
  const request = { ...author, id: id() };
  const built = packet('brainstorm', source, emptyDerived(), undefined, request);
  const data = JSON.parse(built.messages[1].content);
  expect(data.workingDiscussion[0].text).toContain('Keep the public meeting.');
  expect(data.workingDiscussion[0].text).not.toContain(quotation);
  expect(data.acceptedSummaries[0].text).toContain('Keep her motive open.');
  expect(data.acceptedSummaries[0].text).not.toContain(ticketExcerpt);
  expect(priorDraftMask(source)('Mara: ' + quotation + ' No one boards.')).not.toContain(quotation);
  expect(built.omitted).toContain('prior draft wording in discussion or summary');
  const manual = { ...source, opening: earlierTicket, brainstorm: [feedback, summary, request] };
  const manualPacket = packet('brainstorm', manual, emptyDerived(), undefined, request);
  expect(JSON.parse(manualPacket.messages[1].content).workingDiscussion[0].text).not.toContain(quotation);
  source.brainstorm = [author, feedback, summary];
  source.receipts = [{ id: id(), selection: 'rejected', proposal: draft.proposals![0],
    document: { before: '', after: 'A different draft begins. ' + earlierTicket.replace(ticketExcerpt,
      'the polished ticket between her nervous fingers as the bell rang its final call') } }];
  const fromReceipt = priorDraftMask(source);
  expect(fromReceipt('She disliked the polished ticket between her nervous fingers as the bell rang its final call.')).toContain('omitted');
  expect(fromReceipt('Mara held a ticket. It belongs to the keeper.')).toBe('Mara held a ticket. It belongs to the keeper.');
});

test('directed regeneration rejects the originating unchanged Opening for both attempts', async () => {
  const noon = 'At noon, the inspector was still selling tickets on the last ferry to the islands.';
  const midnight = 'At midnight, Mara waited alone on the quay, listening to ropes slap against the pilings.';
  const sent: Record<string, unknown>[] = [];
  let repeat = true;
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    if (!data.authorReviewedDirections) return JSON.stringify({ reply: 'At noon.', changes: [
      { kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: noon },
    ] });
    sent.push(data);
    return JSON.stringify({ reply: 'A different framing.', changes: [
      ...(data.currentAuthor === 'Regenerate foundation and opening.' ? [{ kind: 'foundation', text: 'A new charter for the ferry.' }] : []),
      { kind: 'opening', text: repeat ? noon : midnight },
    ] });
  });
  try {
    expect(await session.suggestProject()).toBe(true);
    const original = session.snapshot.source!.brainstorm.at(-1)!;
    const ref = proposalReference(original, original.proposals![1]);
    expect(await session.suggestProject('opening', ref, 'Set the encounter at midnight.')).toBe(false);
    expect(sent).toHaveLength(2);
    expect(sent[1].validationFeedback).toBeTruthy();
    expect(JSON.stringify(sent)).not.toContain(noon);
    expect(session.snapshot.source!.brainstorm.find(row => row.id === original.id)).toEqual(original);
    expect(session.snapshot.source!.opening).toBe('');
    expect(await session.suggestProject('both', ref, 'Set the encounter at midnight.')).toBe(false);
    expect(session.snapshot.source!.foundation).toBe('');
    expect(session.snapshot.source!.brainstorm.filter(row => row.proposals?.length)).toEqual([original]);
    repeat = false;
    expect(await session.suggestProject('opening', ref, 'Set the encounter at midnight.', 'At midnight')).toBe(true);
    expect(session.snapshot.source!.brainstorm.at(-1)?.proposals?.[0].text).toBe(midnight);
    expect(sent.at(-1)?.keepTheseExactWords).toBe('At midnight');
    expect(await session.decide(original.proposals![0], 'accepted')).toBe(true);
  } finally { await session.lock(); local.db.close(); }
});

test('retrying an unanswered attached request uses its original prefix and preserves newer directions', async () => {
  const firstRequest = 'Reveal his name before he takes the money.';
  const reversal = 'Actually, never reveal the captain’s name.';
  const sent: Record<string, unknown>[] = [];
  let fail = true;
  let hold = false;
  let respond: ((text: string) => void) | undefined;
  const complete: Completion = async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    sent.push(data);
    if (data.currentAuthor === 'Suggest story foundations and opening.') return JSON.stringify({ reply: 'At noon.', changes: [
      { kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: oldOpening },
    ] });
    if (data.currentAuthor === firstRequest && fail) throw new Error('Synthetic transport failure');
    if (data.currentAuthor === firstRequest && hold) return new Promise<string>(resolve => { respond = resolve; });
    return JSON.stringify({ reply: 'A point for review.',
      ...(data.attachedProposal && { directions: data.currentAuthor === reversal ? reversal : 'Reveal the name only after payment.' }) });
  };
  const { local, session } = await generator(complete);
  let active = session;
  try {
    await session.suggestProject();
    const pair = session.snapshot.source!.brainstorm.at(-1)!;
    const ref = proposalReference(pair, pair.proposals![1]);
    session.discussProposal(ref);
    session.editRewriteDirections(ref, 'Keep the ticket price unclear.', '');
    session.editProposalDiscussion(firstRequest);
    expect(await session.discuss('brainstorm')).toBe(false);
    const original = session.snapshot.source!.brainstorm.find(row => row.text === firstRequest)!;
    session.editProposalDiscussion(reversal);
    expect(await session.discuss('brainstorm')).toBe(true);
    session.detachProposal();
    await session.discuss('brainstorm', undefined, undefined, 'Unrelated tram schedule');
    const scope = session.snapshot.source!.id;
    await session.lock();
    const unlocked = await Repository.unlock(local, 'synthetic setup only');
    active = new Session(unlocked, await unlocked.globals(), await unlocked.read<Activity>(activityKey), complete);
    await active.open(active.snapshot.globals.entries.find(entry => entry.id === scope));
    active.draft('brainstorm', 'Unsubmitted ordinary draft');
    active.editRewriteDirections(ref, 'Newer manual directions.', '');
    fail = false;
    hold = true;
    const cancelled = active.discuss('brainstorm', undefined, original);
    await vi.waitFor(() => expect(respond).toBeDefined());
    active.cancel('brainstorm');
    respond!('{"reply":"Arrived after cancellation."}');
    expect(await cancelled).toBe(false);
    expect(active.snapshot.source!.brainstorm.some(row => row.replyTo === original.id)).toBe(false);
    hold = false;
    expect(await active.discuss('brainstorm', undefined, original)).toBe(true);
    const retried = sent.at(-1)!;
    expect(retried.currentAuthor).toBe(firstRequest);
    expect(retried.attachedProposal).toMatchObject({ text: oldOpening, currentDirections: 'Keep the ticket price unclear.' });
    expect(JSON.stringify(retried)).not.toMatch(/never reveal|Unrelated tram|Unsubmitted ordinary draft|Newer manual/);
    expect(active.directionsFor(ref).directions).toBe('Newer manual directions.');
    expect(active.snapshot.drafts.brainstorm).toBe('Unsubmitted ordinary draft');
    expect(active.snapshot.source!.brainstorm.filter(row => row.text === firstRequest)).toHaveLength(1);
    const portable = await decodeTransfer(new Blob([encodeTransfer({ source: active.snapshot.source! })]));
    expect(portable[0].brainstorm.find(row => row.text === firstRequest)?.planning).toMatchObject({
      kind: 'proposal-discussion', directions: 'Keep the ticket price unclear.',
    });
    expect(await active.rollbackDiscussion(active.discussionRollback(scope, 'brainstorm', pair)!)).toBe(true);
    expect(await active.discuss('brainstorm', undefined, original)).toBe(false);
    expect(active.directionsFor(ref).directions).toBe('Newer manual directions.');
  } finally { await active.lock(); local.db.close(); }
});

test('replacing a reply in place leaves an accepted snapshot but opens a summary coverage gap', async () => {
  let route = 'Take the green ferry.';
  const sent: Record<string, unknown>[] = [];
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task === 'summary') {
      sent.push(JSON.parse(messages[1].content));
      return JSON.stringify({ text: route });
    }
    return task === 'brainstorm' ? JSON.stringify({ reply: route }) : '{"characters":[]}';
  });
  try {
    await session.discuss('brainstorm', undefined, undefined, 'How should we cross?');
    const original = session.snapshot.source!.brainstorm.at(-1)!;
    await session.summarize();
    expect(await session.acceptSummary()).toBe(true);
    const accepted = session.snapshot.source!.writing[0];
    route = 'Take the blue tram.';
    expect(await session.retryReply(session.snapshot.source!.id, 'brainstorm', original)).toBe(true);
    const status = () => discussionSummary(session.snapshot.source!, session.snapshot.derived, false, false);
    expect(status().warning).toBeTruthy();
    expect(status().canSummarize).toBe(true);
    expect(status().uncovered.map(row => row.text)).toEqual([route]);
    expect(session.snapshot.source!.writing[0]).toEqual(accepted);
    await session.summarize();
    expect(sent.at(-1)?.discussion).toEqual(expect.arrayContaining([expect.objectContaining({ text: route })]));
    expect(await session.acceptSummary()).toBe(true);
    expect(status().warning).toBeUndefined();
    expect(status().canSummarize).toBe(false);
    expect(session.snapshot.source!.writing[0]).toEqual(accepted);
  } finally { await session.lock(); local.db.close(); }
});

const bellClaim = 'Only Mara knows the bell is cracked.';
const repeatedClaim: Completion = async ({ task, messages }) => {
  if (task === 'brainstorm') {
    const data = JSON.parse(messages[1].content);
    return JSON.stringify(data.currentAuthor === bellClaim
      ? { reply: 'Her secret.', rememberedDetails: [{ text: bellClaim, from: ['a0'] }] }
      : { reply: 'At six.' });
  }
  if (task === 'summary') {
    const data = JSON.parse(messages[1].content);
    const author = data.discussion.find((r: { text: string }) => r.text === bellClaim);
    return JSON.stringify({ text: 'Keep the bell a private matter.',
      rememberedDetails: [{ text: bellClaim, from: [author.alias] }] });
  }
  return '{"characters":[]}';
};

test('accepting a summary leaves one supported review of a pending fact after unlock', async () => {
  const { local, session } = await generator(repeatedClaim);
  let active = session;
  try {
    expect(await session.discuss('brainstorm', undefined, undefined, bellClaim)).toBe(true);
    const first = session.snapshot.source!.brainstorm.at(-1)!;
    expect(session.detailReviewCurrent(first.id, first.detailReview!)).toBe(true);
    await session.summarize();
    expect(await session.acceptSummary()).toBe(true);
    const scope = session.snapshot.source!.id;
    await session.lock();
    const repo = await Repository.unlock(local, 'synthetic setup only');
    active = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), repeatedClaim);
    await active.open(active.snapshot.globals.entries.find(e => e.id === scope));
    const saved = active.snapshot.source!;
    expect(saved.facts).toHaveLength(0);
    expect(saved.writing.filter(r => r.kind === 'summary')).toHaveLength(1);
    const ready = saved.brainstorm.flatMap(m => {
      const review = m.detailReview;
      if (!review || !active.detailReviewCurrent(m.id, review)) return [];
      return review.rows.filter(r => r.text === bellClaim && !saved.receipts.some(d => d.id === r.id))
        .map(item => ({ owner: m.id, review, item }));
    });
    expect(ready).toHaveLength(1);
    const { owner, review, item } = ready[0];
    expect(await active.saveDetailReview(owner, review, [item])).toBe(true);
    expect(await active.saveDetailReview(owner, review, [item])).toBe(true);
    const stored = await repo.source(scope);
    expect(stored.facts.map(r => r.text)).toEqual([bellClaim]);
    expect(stored.receipts.filter(d => d.id === item.id)).toHaveLength(1);
  } finally { await active.lock(); local.db.close(); }
});

test('accepting a summary with no matching group keeps current setup details reviewable', async () => {
  const { local, session } = await generator(async request => {
    if (request.task === 'summary') return '{"text":"The bell stays private."}';
    if (request.task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(request.messages[1].content);
    if (data.currentAuthor === bellClaim) return '{"reply":"That stays private."}';
    const prior = data.workingDiscussion.find((row: { text: string }) => row.text === bellClaim);
    return JSON.stringify({ reply: 'Two drafts for review.',
      changes: [{ kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: oldOpening }],
      rememberedDetails: [{ text: bellClaim, from: [prior.alias] }],
    });
  });
  try {
    await session.discuss('brainstorm', undefined, undefined, bellClaim);
    expect(await session.suggestProject()).toBe(true);
    const setup = session.snapshot.source!.brainstorm.at(-1)!;
    expect(setup.planning?.kind).toBe('setup');
    const item = setup.detailReview!.rows[0];
    session.editDetailInputs(setup.id, { [item.id]: { selected: true, text: 'Only Silas knows the bell is cracked.' } });
    await session.summarize();
    expect(await session.acceptSummary()).toBe(true);
    const saved = session.snapshot.source!.brainstorm.find(row => row.id === setup.id)!;
    expect(session.detailReviewCurrent(saved.id, saved.detailReview!)).toBe(true);
    expect(session.detailInputs(saved.id)[item.id]).toEqual({ selected: true, text: 'Only Silas knows the bell is cracked.' });
    expect(session.snapshot.source!.facts).toEqual([]);
  } finally { await session.lock(); local.db.close(); }
});

test('an edited group preserves the correction against the original unchanged citation', async () => {
  const corrected = 'Only Silas knows the bell is cracked.';
  let nextDiscuss: Record<string, unknown> | undefined;
  const complete: Completion = request => {
    if (request.task === 'discuss') {
      nextDiscuss = JSON.parse(request.messages[1].content);
      return Promise.resolve('{"reply":"Silas alone knows."}');
    }
    return repeatedClaim(request);
  };
  const { local, session, repo } = await generator(complete);
  let active = session;
  try {
    expect(await session.discuss('brainstorm', undefined, undefined, bellClaim)).toBe(true);
    const reply = session.snapshot.source!.brainstorm.at(-1)!;
    const review = reply.detailReview!;
    const item = review.rows[0];
    session.editDetailInputs(reply.id, { [item.id]: { text: corrected, selected: true } });
    expect(await session.saveDetailReview(reply.id, review, [{ id: item.id, text: corrected }])).toBe(true);
    const stored = await repo.source(session.snapshot.source!.id);
    expect(stored.facts.map(f => f.text)).toEqual([corrected]);
    const receipt = stored.receipts.find(r => r.id === item.id)!;
    expect(receipt).toMatchObject({
      proposal: { id: item.id, kind: 'fact', text: bellClaim }, text: corrected,
      source: reply.id, object: stored.facts[0].id, reviewFrom: item.from,
    });
    const isolated = copyPortableStory({ source: stored });
    expect(isolated.receipts[0]).toMatchObject({ object: isolated.facts[0].id,
      reviewFrom: [{ message: isolated.brainstorm.find(message => message.text === bellClaim)!.id }] });
    await session.lock();
    const unlocked = await Repository.unlock(local, 'synthetic setup only');
    active = new Session(unlocked, await unlocked.globals(), await unlocked.read<Activity>(activityKey), complete);
    await active.open(active.snapshot.globals.entries.find(entry => entry.id === stored.id));
    expect(await active.discuss('brainstorm', undefined, undefined, 'When is the tram?')).toBe(true);
    await active.summarize();
    const candidate = active.snapshot.derived.summary!;
    expect(candidate.text).toBe('Keep the bell a private matter.');
    expect(candidate.detailReview?.rows.some(r => r.text === bellClaim && !r.compare) ?? false).toBe(false);
    expect(await active.acceptSummary()).toBe(true);
    expect(await active.copy('Ferry story', 'story', undefined, { summaries: false, ideas: false, opening: false })).toBe(true);
    expect(await active.discuss('writing', undefined, undefined, 'Who knows about the bell?')).toBe(true);
    expect(nextDiscuss?.corrections).toEqual([corrected]);
    expect(JSON.stringify(nextDiscuss)).not.toContain(bellClaim);
  } finally { await active.lock(); local.db.close(); }
});

test('an edited snapshot requires re-review before saving a pending detail', async () => {
  const { local, session } = await generator(repeatedClaim);
  try {
    await session.discuss('brainstorm', undefined, undefined, bellClaim);
    const reply = session.snapshot.source!.brainstorm.at(-1)!;
    const review = reply.detailReview!;
    const item = review.rows[0];
    session.editDetailInputs(reply.id, { [item.id]: { text: item.text, selected: true } });
    await session.summarize();
    session.editSummary({ id: session.snapshot.derived.summary!.id, text: 'Only Silas knows the bell is cracked.' });
    expect(await session.acceptSummary()).toBe(true);
    expect(await session.saveDetailReview(reply.id, review, [item])).toBe(false);
    const accepted = summaryForDetailRecheck(session.snapshot.source!, session.snapshot.derived, reply.id, review)!;
    expect(accepted.text).toBe('Only Silas knows the bell is cracked.');
    expect(await session.recheckDetailReview(reply.id, review, accepted)).toBe(true);
    expect(session.snapshot.source!.facts).toEqual([]);
    expect(session.detailInputs(reply.id)[item.id]?.selected).toBe(true);
    const refreshed = session.snapshot.source!.brainstorm.find(row => row.id === reply.id)!.detailReview!;
    expect(session.detailReviewCurrent(reply.id, refreshed)).toBe(true);
    expect(await session.dismissDetail(reply.id, refreshed, item.id)).toBe(true);
    expect(await session.saveDetailReview(reply.id, refreshed, [item])).toBe(false);
    expect(session.snapshot.source!.facts).toEqual([]);
  } finally { await session.lock(); local.db.close(); }
});

test('a summary saves the chosen row, keeps the remainder pending, and supports Undo', async () => {
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task !== 'summary') return '{"reply":"I follow."}';
    const data = JSON.parse(messages[1].content);
    const cite = data.discussion.find((row: { speaker: string }) => row.speaker === 'author').alias;
    return JSON.stringify({ text: 'The bell and tram both matter.', rememberedDetails: [
      { text: bellClaim, from: [cite] }, { text: 'The tram runs at six.', from: [cite] },
    ] });
  });
  try {
    await session.discuss('brainstorm', undefined, undefined, bellClaim + ' The tram runs at six.');
    await session.summarize();
    const candidate = session.snapshot.derived.summary!;
    const [chosen, remainder] = candidate.detailReview!.rows;
    expect(await session.acceptSummary([chosen])).toBe(true);
    const accepted = session.snapshot.source!.brainstorm.find(row => row.id === candidate.id)!;
    expect(session.snapshot.source!.facts.map(fact => fact.text)).toEqual([bellClaim]);
    expect(session.detailReviewCurrent(accepted.id, accepted.detailReview!)).toBe(true);
    expect(await session.saveDetailReview(accepted.id, accepted.detailReview!, [remainder])).toBe(true);
    await session.undo(session.snapshot.source!.receipts.find(receipt => receipt.id === chosen.id)!);
    expect(session.snapshot.source!.facts.map(fact => fact.text)).toEqual([remainder.text]);
    expect(session.snapshot.source!.writing.filter(row => row.kind === 'summary')).toHaveLength(1);
  } finally { await session.lock(); local.db.close(); }
});

test('superseded wording can be restored by correcting the saved detail', async () => {
  const corrected = 'Only Silas knows the bell is cracked.';
  const other = 'The tram runs at six.';
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    return JSON.stringify({ reply: 'Details for review.', rememberedDetails: [
      { text: bellClaim, from: ['a0'] }, { text: other, from: ['a0'] },
    ] });
  });
  try {
    await session.discuss('brainstorm', undefined, undefined, bellClaim);
    const reply = session.snapshot.source!.brainstorm.at(-1)!;
    const review = reply.detailReview!;
    const [original, additional] = review.rows;
    expect(await session.saveDetailReview(reply.id, review, [{ id: original.id, text: corrected }])).toBe(true);
    expect(await session.saveDetailReview(reply.id, review, [{ id: additional.id, text: bellClaim }])).toBe(false);
    expect(await session.saveDetailReview(reply.id, review, [additional])).toBe(true);
    const { facts, receipts } = session.snapshot.source!;
    await session.undo(receipts.find(receipt => receipt.id === additional.id)!);
    const target = facts.find(fact => fact.text === corrected)!;
    await session.changeSource(value => ({ ...value, facts: value.facts.map(fact => fact.id === target.id ? { ...fact, text: bellClaim } : fact) }));
    expect(session.snapshot.source!.facts).toEqual([{ ...target, text: bellClaim }]);
    expect(session.snapshot.source!.receipts.find(receipt => receipt.id === original.id)?.text).toBe(corrected);
    await session.changeSource(value => ({ ...value, facts: value.facts.filter(fact => fact.id !== target.id) }));
    await session.discuss('brainstorm', undefined, undefined, bellClaim);
    const fresh = session.snapshot.source!.brainstorm.at(-1)!;
    const selected = fresh.detailReview!.rows.find(row => row.text === bellClaim)!;
    expect(await session.saveDetailReview(fresh.id, fresh.detailReview!, [selected])).toBe(true);
    expect(session.snapshot.source!.facts.map(fact => fact.text)).toEqual([bellClaim]);
  } finally { await session.lock(); local.db.close(); }
});

test.each(['foundation', 'opening', 'both'] as const)('retry of %s accepts original directions copied by its first rewrite', async scope => {
  const direction = 'Only Mara knows that the keeper is actually her father.';
  const first = direction + ' The pier belongs to a family trust.';
  const second = 'The family owns the pier. Mara alone knows who her father is.';
  const words = 'one small harbor';
  const attempts: { authorReviewedDirections: string; keepTheseExactWords: string }[] = [];
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    if (!data.authorReviewedDirections) return JSON.stringify({ reply: 'First pair.', changes: [
      { kind: 'foundation', text: oldFoundation }, { kind: 'opening', text: oldOpening },
    ] });
    attempts.push(data);
    const revised = attempts.length < 3 ? first : second;
    return JSON.stringify({ reply: 'Revised.', changes:
      (scope === 'both' ? ['foundation', 'opening'] : [scope]).map(kind =>
        ({ kind, text: kind === 'opening' && scope === 'both' ? 'The deckhand sat alone. ' + revised : revised })),
    });
  });
  try {
    expect(await session.suggestProject()).toBe(true);
    const pair = session.snapshot.source!.brainstorm.at(-1)!;
    const origin = proposalReference(pair, pair.proposals!.find(p => p.kind === 'foundation')!);
    expect(await session.suggestProject(scope, origin, direction, words)).toBe(true);
    const previous = session.snapshot.source!.brainstorm.at(-1)!;
    expect(previous.proposals?.[0].text).toBe(first);
    const ok = await session.retryReply(session.snapshot.source!.id, 'brainstorm', previous);
    expect(ok, session.snapshot.error).toBe(true);
    expect(attempts.map(a => a.authorReviewedDirections)).toEqual([direction, direction, direction]);
    expect(attempts.map(a => a.keepTheseExactWords)).toEqual([words, words, words]);
    expect(JSON.stringify(attempts[1])).not.toContain('The pier belongs to a family trust.');
    expect(session.snapshot.source!.brainstorm.find(r => r.id === previous.id)?.proposals?.[0].text).toBe(second);
    expect(session.snapshot.source!.brainstorm.find(r => r.id === pair.id)?.proposals).toEqual(pair.proposals);
    expect(session.snapshot.source!.foundation).toBe('');
  } finally { await session.lock(); local.db.close(); }
});
