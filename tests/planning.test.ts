import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { currentSummaryRevision, emptyDerived, id, initialGlobals, newSource, type Activity, type Message } from '../src/domain';
import { requestTokens } from '../src/background';
import { packet } from '../src/prompts';
import { proposalReference, replaceDocument, uncoveredPlanning } from '../src/planning';
import { activityKey, LocalDatabase, Repository, sourceKey } from '../src/repository';
import { Session } from '../src/session';
import { copyPortableStory, decodeTransfer, encodeTransfer } from '../src/transfer';
import { wire, type Completion } from '../src/provider';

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

test('attached feedback cannot approve a proposal and a scoped rewrite omits earlier prose on Retry', async () => {
  const sent: Array<Record<string, unknown>> = [];
  let scoped = 0;
  const { local, session } = await generator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const data = JSON.parse(messages[1].content);
    sent.push(data);
    if (data.attachedProposal) return JSON.stringify({ reply: 'She should recognize him first.', directions: 'Mara recognizes him alone. His purpose stays open.',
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
