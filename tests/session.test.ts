import { discussionSpan } from '../src/planning';
import { admitSceneCuts, pendingSceneGroups, resolveScenes, sceneReviewBasis } from '../src/scenes';
import { ideaTimingStatus } from '../src/ideaTiming';
import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import type { Envelope } from '../src/crypto';
import { automaticNotes, compatibleBatches, coveredMemory, currentSummaryRevision, eligibleVersions, emptyDerived, id, ideaInScope, initialGlobals, memoryParts, newSource, type Activity, type Message, type Proposal, type Source, type Task, type Turn } from '../src/domain';
import { discussionSummary, showStorySetup, storySetupRevision } from '../src/preparationState';
import { activityKey, derivedKey, draftKey, LocalDatabase, Repository, sourceKey } from '../src/repository';
import { Session } from '../src/session';
import { CustomAuthorization } from '../src/customAuthorization';
import { createCompletion, wire, type Completion } from '../src/provider';
import type { Prompt } from '../src/prompts';
import type { ValidationIssue } from '../src/responseJson';
import { copyPortableStory, decodeTransfer, encodeBackup, encodeLibrary, encodeTransfer } from '../src/transfer';
import { newBackgroundPart, requestTokens } from '../src/background';
import { effectiveWritingPrompt, selectiveCraft, type SystemPromptVersion } from '../src/writingPrompts';

vi.mock(import('../src/crypto'), async importOriginal => {
  const crypto = await importOriginal();
  let storyVault: ReturnType<typeof crypto.makeVault> | undefined;
  return {
    ...crypto,
    makeVault(password: string) {
      // Reuse one real synthetic vault setup. Each journey still writes fresh
      // encrypted records to its own database and can lock and reopen normally.
      if (password === 'synthetic writing test') return storyVault ??= crypto.makeVault(password);
      return crypto.makeVault(password);
    },
  };
});

const emptyPost = JSON.stringify({ reply: '', ideas: [], changes: [] });
type ReleasedSegment = { segmentId: string; part: number; count: number; input: string; prose: string; precedingProse?: string };
const fixtureTurn = (version: string, prose: string): Turn => ({ id: `turn-${version}`, version, input: '', mode: 'write', pov: '', prose });

function expectCorrection(original: Prompt, retry: Prompt, fields: string[]) {
  expect(retry.map(message => message.role)).toEqual(['system', 'user']);
  expect(retry[0].content.startsWith(original[0].content)).toBe(true);
  expect(retry[0].content).toContain('application validation feedback');
  expect(retry[0].content).toContain('not author input, canon, new story direction, or permission');
  const { validationFeedback, ...originalContext } = JSON.parse(retry[1].content);
  expect(originalContext).toEqual(JSON.parse(original[1].content));
  expect(validationFeedback.instruction).toContain('complete corrected response to the original task');
  const errors: (ValidationIssue & { phase?: string })[] = validationFeedback.errors;
  expect(errors.map(issue => issue.field)).toEqual(fields);
  for (const issue of errors) expect(issue).toMatchObject({ problem: expect.any(String), expected: expect.any(String) });
  return errors;
}

async function story(complete: Completion, configured = false, marker = false) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic writing test');
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), options =>
    options.task === 'situation-marker' && !marker ? Promise.resolve('{"sceneCuts":[]}') : complete(options));
  if (configured) {
    const settings = session.snapshot.globals.settings;
    await session.settings({ ...settings, keys: { venice: 'unit-only-key' } });
  }
  await session.create('A rooftop garden', 'story');
  return { local, repo, session, scope: session.snapshot.source!.id };
}

test('generator summary status follows accepted chronology and ignores empty replies and epoch markers', () => {
  const settings = initialGlobals().settings;
  const source = newSource('Generator', 'project', settings);
  const derived = emptyDerived();
  const epoch: Message = { id: 'epoch', kind: 'epoch', at: 3, text: 'Before opening' };
  const proposal: Message = { id: 'control', kind: 'partner', at: 4, text: '' };
  expect(discussionSummary({ ...source, brainstorm: [epoch, proposal] }, derived, false, false))
    .toMatchObject({ count: 0, canSummarize: false, label: 'Nothing to summarize yet' });
  const first: Message = { id: 'first', kind: 'author', at: 1, text: 'Save this possibility.' };
  const accepted: Message = { id: 'saved', kind: 'summary', at: 2, text: 'Earlier accepted context.', revision: 'accepted snapshot shape',
    coverage: { direct: [discussionSpan(first)], via: [], missing: 0 } };
  source.writing = [accepted];
  source.brainstorm = [first, accepted, epoch, proposal];
  expect(discussionSummary(source, derived, false, false))
    .toMatchObject({ count: 1, canSummarize: false, label: 'Discussion summarized · Accepted', warning: undefined });
  const legacy = { ...accepted, coverage: undefined };
  expect(discussionSummary({ ...source, writing: [legacy], brainstorm: [first, legacy] }, derived, false, false))
    .toMatchObject({ count: 1, canSummarize: true, label: 'Earlier summary · coverage unknown', warning: 'Earlier summary coverage is unknown. Some discussion may not transfer.' });
  derived.summary = { id: 'pending', revision: currentSummaryRevision(source, derived), text: 'Candidate', anchor: { version: null, ordinal: 0, preview: '' } };
  source.brainstorm.push({ id: 'new', kind: 'author', at: 5, text: 'Choose a different opening.' });
  expect(discussionSummary(source, derived, false, false)).toMatchObject({
    current: false, canSummarize: true, warning: 'Newer discussion details may not transfer.', accepted: [accepted],
  });
  expect(showStorySetup({ ...settings, newStorySetupDismissedRevision: storySetupRevision - 1 })).toBe(true);
  expect(showStorySetup({ ...settings, newStorySetupDismissedRevision: storySetupRevision })).toBe(false);
});

test('reviewed generator copy rejects a changed selection and fences a concurrent saved revision at commit', async () => {
  const { local, repo, session } = await story(async () => { throw new Error('Story creation must stay local'); });
  await session.create('Generator', 'project', source => ({ ...source, foundation: 'The original charter.' }));
  const reviewed = session.snapshot.source!;
  const options = { ideas: true, summaries: true, opening: false, background: true };
  try {
    expect(await session.changeSource(source => ({ ...source, foundation: 'A changed charter.' }))).toBe(true);
    expect(await session.copy('First copy', 'story', undefined, options, reviewed)).toBe(false);
    const current = session.snapshot.source!;
    const createSource = repo.createSource.bind(repo);
    vi.spyOn(repo, 'createSource').mockImplementationOnce(async (...args) => {
      await repo.update(sourceKey(current.id), [{ apply: prior => ({ ...prior as Source, foundation: 'A concurrent revision.' }) }]);
      return createSource(...args);
    });
    expect(await session.copy('Second copy', 'story', undefined, options, current)).toBe(false);
    expect((await repo.globals()).entries.map(entry => entry.title)).toEqual(['A rooftop garden', 'Generator']);
    expect((await repo.source(current.id)).foundation).toBe('A concurrent revision.');
    await session.open(session.snapshot.globals.entries.find(entry => entry.id === current.id));
    expect(await session.copy('Reviewed copy', 'story', undefined, options, session.snapshot.source)).toBe(true);
    expect(session.snapshot.source).toMatchObject({ kind: 'story', title: 'Reviewed copy', foundation: 'A concurrent revision.' });
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('revision packets separate editorial intent from the original exchange and carry only retained material forward', async () => {
  const requests: { task: Task; data: Record<string, unknown> }[] = [];
  const { local, repo, session, scope } = await story(async ({ task, messages }) => {
    requests.push({ task, data: JSON.parse(messages[1].content) });
    if (task === 'memory') return '{"notes":[]}';
    return task === 'narrative' ? `A retained version ${requests.filter(item => item.task === 'narrative').length}.` : emptyPost;
  });
  const prefix = fixtureTurn('prefix', 'Surviving prefix.');
  const original: Turn = { ...fixtureTurn('original', 'Original reply sentinel.'), generated: true,
    mode: 'instruct', input: 'Hold the door closed.', pov: 'Mara', discussion: 'combined' };
  await session.changeSource(source => ({
    ...source, turns: [prefix, original], released: [prefix.version], facts: [{ id: 'fact', text: 'A durable author correction.' }],
    writing: [
      { id: 'combined', kind: 'author', text: 'Original discussion direction.', at: 1, anchor: { version: prefix.version, ordinal: 1, preview: prefix.prose } },
      { id: 'old-post', kind: 'partner', text: 'Superseded Post text.', at: 2, post: original.version },
      { id: 'old-talk', kind: 'author', text: 'Dependent discussion text.', at: 3, anchor: { version: original.version, ordinal: 2, preview: original.prose } },
      { id: 'old-reply', kind: 'partner', text: 'Dependent linked reply.', at: 4, replyTo: 'old-talk' },
    ],
  }));
  session.draft('story', 'Unsent forward draft.');
  session.draft('writing', 'Unsent Coauthor draft.');
  await session.mode('revise');
  for (const [action, line] of [['edit', ''], ['retry', ''], ['edit', 'Keep this wording.'], ['retry', 'Start with silence.']] as const) {
    const previous = session.snapshot.source!.turns.at(-1)!;
    session.draftRevision(line);
    await session.sendRevision(action);
    const saved = (await repo.source(scope)).turns.at(-1)!;
    expect(saved).toMatchObject({ id: original.id, input: original.input, mode: original.mode, pov: original.pov, discussion: 'combined' });
    expect(saved.version).not.toBe(previous.version);
    const narrative = requests.findLast(request => request.task === 'narrative')!.data;
    expect(narrative).toMatchObject({ currentAuthorContribution: original.input, mode: 'instruct', currentDiscussion: 'Original discussion direction.',
      recent: [{ prose: prefix.prose }], corrections: ['A durable author correction.'] });
    expect(narrative.revision).toEqual(action === 'edit' ? { action, instructions: line, previousReply: previous.prose } : { action, instructions: line });
    expect(JSON.stringify(narrative.recentCreativeDiscussion)).not.toMatch(/Dependent|Superseded|Unsent/);
    await vi.waitFor(() => expect(session.postStatus(saved)).toBe('admitted'));
    const post = requests.findLast(request => request.task === 'post')!.data;
    expect(post).not.toHaveProperty('revision');
    expect(post.recent).toEqual(expect.arrayContaining([expect.objectContaining({ version: saved.version, prose: saved.prose })]));
    expect(session.snapshot.drafts).toMatchObject({ revising: true, story: 'Unsent forward draft.', writing: 'Unsent Coauthor draft.' });
    expect(session.snapshot.drafts.revision).toBeUndefined();
  }
  expect(requests.map(request => request.task)).toEqual(['narrative', 'post', 'narrative', 'post', 'narrative', 'post', 'narrative', 'post']);
  const exported = encodeTransfer({ source: await repo.source(scope) });
  expect(exported).not.toMatch(/Keep this wording|Start with silence|Unsent|revising|revisionRetry/);
  const [imported] = await decodeTransfer(new Blob([exported]));
  expect(imported.writing.find(message => message.text === 'Dependent discussion text.')?.turnId).toBe(imported.turns.at(-1)?.id);
  expect(imported.turns.at(-1)?.id).not.toBe(original.id);

  const settings = session.snapshot.globals.settings;
  await session.settings({ ...settings, keys: { venice: 'unit-only-key' } });
  await session.mode('write');
  session.draft('writing', '');
  await session.sendNarrative();
  const forward = requests.findLast(request => request.task === 'narrative')!.data;
  expect(forward).not.toHaveProperty('revision');
  expect(JSON.stringify(forward)).not.toMatch(/Original reply sentinel|Superseded Post text|Dependent discussion text|Dependent linked reply|Start with silence/);
  expect(forward.recent).toEqual(expect.arrayContaining([expect.objectContaining({ prose: 'A retained version 4.' })]));
  const memory = () => JSON.stringify(requests.filter(request => request.task === 'memory').map(request => request.data));
  await vi.waitFor(() => expect(memory()).toContain('A retained version 4.'), { timeout: 4000 });
  expect(memory()).not.toMatch(/revision|Original reply sentinel|Start with silence/);
  await session.lock();
  local.db.close();
});

test.each(['2.1', '2.2'] as const)('Edit history is ordered, visible in session diagnostics, and ends on dispatch (%s)', async systemPromptVersion => {
  const requests: Record<string, unknown>[] = [];
  let reject = false;
  const { local, repo, session, scope } = await story(async ({ task, messages, onText }) => {
    if (task !== 'narrative') return emptyPost;
    requests.push(JSON.parse(messages[1].content));
    if (reject) {
      onText?.('REJECTED_FIRST_REPLY');
      throw new Error(messages[1].content);
    }
    return `Retained passage ${requests.length}.`;
  });
  try {
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion });
    await session.changeSource(source => ({ ...source, turns: [{ ...fixtureTurn('a', 'REJECTED_FIRST_REPLY'), generated: true }] }));
    await session.mode('revise');
    await session.sendRevision('edit');
    expect(requests[0].revision).toEqual({ action: 'edit', instructions: '', previousReply: 'REJECTED_FIRST_REPLY' });
    session.draftRevision('Leave the argument unresolved.');
    reject = true;
    await session.sendRevision('edit');
    const capture = (await repo.drafts(scope)).revisionRetry!;
    expect(capture.enriched).toBe(true);
    expect(session.snapshot.error).toBe('The provider could not complete this revision.');
    expect(JSON.stringify(await repo.drafts(scope))).not.toContain('REJECTED_FIRST_REPLY');
    expect(session.diagnostics.copy(capture.operation, true)).toContain('REJECTED_FIRST_REPLY');
    expect(session.diagnostics.copy(capture.operation, false)).not.toContain('REJECTED_FIRST_REPLY');
    expect(session.diagnostics.list().find(trace => trace.chain === capture.operation)?.response).toBe('REJECTED_FIRST_REPLY');
    expect(requests[1].revision).toEqual({
      action: 'edit', instructions: 'Leave the argument unresolved.', previousReply: 'Retained passage 1.',
      earlierAttempts: [{ reply: 'REJECTED_FIRST_REPLY', feedback: '' }],
    });
    reject = false;
    await session.sendRevision('edit');
    expect(requests[2]).toEqual(requests[1]);
    expect((await repo.source(scope)).turns[0].operation).toBe(capture.operation);
    await session.sendRevision('edit');
    expect(requests[3].revision).toMatchObject({ earlierAttempts: [
      { reply: 'REJECTED_FIRST_REPLY', feedback: '' },
      { reply: 'Retained passage 1.', feedback: 'Leave the argument unresolved.' },
    ] });
    reject = true;
    await session.sendRevision('retry');
    expect(requests[4].revision).toEqual({ action: 'retry', instructions: '' });
    reject = false;
    await session.sendRevision('edit');
    expect(requests[5].revision).toEqual({ action: 'edit', instructions: '', previousReply: 'Retained passage 4.' });
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('revision failures, cancellation and draft edits preserve the original reply and the separate combined retry', async () => {
  let next: 'fail' | 'hold' | 'save' = 'fail';
  let finish!: (reply: string) => void;
  const { local, repo, session, scope } = await story(async ({ task, onText, messages }) => {
    if (task !== 'narrative') return emptyPost;
    onText?.('An unfinished preview.');
    if (next === 'hold') return new Promise(resolve => { finish = resolve; });
    if (next === 'fail') throw new Error('Synthetic interruption');
    const data = JSON.parse(messages[1].content);
    expect(data.currentAuthorContribution).toBe('');
    expect(data.mode).toBe('write');
    return 'A complete reply.';
  });
  const original = { ...fixtureTurn('original', 'Saved original.'), operation: 'original-operation' };
  await session.changeSource(source => ({ ...source, turns: [original] }));
  session.draft('story', 'Forward input.');
  session.draft('writing', 'Send this combined direction.');
  await session.sendNarrative();
  const failedForward = session.snapshot.drafts.retry!;
  expect(failedForward.discussion).toBeTruthy();
  session.draft('writing', 'An unsent newer Coauthor message.');
  await session.mode('revise');
  session.draftRevision('Keep the conversation.');
  await session.sendRevision('edit');
  const failed = session.snapshot.drafts.revisionRetry!;
  expect(failed).toMatchObject({ action: 'edit', turnId: original.id, replace: original.version });
  expect((await repo.source(scope)).turns).toEqual([original]);
  expect(session.snapshot.drafts.revisionPartial).toBe('An unfinished preview.');
  const reopening = session.snapshot.globals.entries[0];
  await session.open();
  await session.open(reopening);
  expect(session.snapshot.drafts).toMatchObject({ revising: true, revision: { text: 'Keep the conversation.' }, retry: failedForward });

  next = 'hold';
  const cancelled = session.sendRevision('edit');
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect(session.snapshot.drafts.revisionRetry?.operation).toBe(failed.operation);
  session.cancel();
  finish('Late reply after cancellation.');
  await cancelled;
  expect((await repo.source(scope)).turns).toEqual([original]);

  const update = repo.update.bind(repo);
  let failSave = true;
  vi.spyOn(repo, 'update').mockImplementation((key, operations) => {
    if (failSave && key === sourceKey(scope)) {
      failSave = false;
      return Promise.reject(new Error('Synthetic source write failure'));
    }
    return update(key, operations);
  });
  next = 'save';
  await session.sendRevision('retry');
  const changed = session.snapshot.drafts.revisionRetry!;
  expect(changed.operation).not.toBe(failed.operation);
  expect((await repo.source(scope)).turns).toEqual([original]);
  expect(session.snapshot.drafts.revision?.text).toBe('Keep the conversation.');

  next = 'hold';
  finish = undefined!;
  const revision = session.sendRevision('retry');
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect(session.snapshot.drafts.revisionRetry?.operation).toBe(changed.operation);
  session.draftRevision('Keep the conversation. Add a pause.');
  finish('A complete revised reply.');
  await revision;
  const saved = await repo.source(scope);
  expect(saved.turns).toHaveLength(1);
  expect(saved.turns[0]).toMatchObject({ id: original.id, operation: changed.operation, input: '', prose: 'A complete revised reply.' });
  expect(saved.writing.map(message => message.id)).toEqual([failedForward.discussion]);
  expect(session.snapshot.drafts).toMatchObject({
    retry: failedForward, story: 'Forward input.', writing: 'An unsent newer Coauthor message.',
    revision: { text: 'Keep the conversation. Add a pause.', version: saved.turns[0].version },
  });
  expect(session.snapshot.drafts.revisionRetry).toBeUndefined();
  await session.mode('write');
  await session.sendNarrative(true);
  expect(session.snapshot.error).toContain('story changed since this attempt');
  expect((await repo.source(scope)).turns).toHaveLength(1);

  await session.mode('revise');
  finish = undefined!;
  const superseded = session.sendRevision('edit');
  await vi.waitFor(() => expect(finish).toBeDefined());
  await session.editTurn(saved.turns[0].version, '', 'An author edit during generation.');
  finish('The late result must stay out of the source.');
  await superseded;
  await session.sendRevision('edit');
  expect(session.snapshot.error).toContain('Review the saved instructions');
  expect((await repo.source(scope)).turns[0].prose).toBe('An author edit during generation.');
  expect(session.snapshot.drafts.revision?.text).toBe('Keep the conversation. Add a pause.');
  await session.lock();
  local.db.close();
});

test('Edit sends the complete candidate or gives a budget error before dispatch', async () => {
  const complete = vi.fn<Completion>().mockResolvedValue('A fresh alternative.');
  const { local, repo, scope, session } = await story(complete);
  const original = { ...fixtureTurn('original', 'An unusually long candidate. '.repeat(3200)), generated: true as const };
  await session.changeSource(source => ({ ...source, turns: [original] }));
  const settings = session.snapshot.globals.settings;
  await session.settings({ ...settings, model: { provider: 'venice', id: 'synthetic-model-with-fallback-budget' } });
  await session.mode('revise');
  session.draftRevision('Keep everything except the last line.');
  await session.sendRevision('edit');
  expect(complete).not.toHaveBeenCalled();
  expect(session.snapshot.error).toContain('The complete previous reply and story context exceed the request budget.');
  expect((await repo.source(scope)).turns[0]).toEqual(original);
  expect(session.snapshot.drafts.revision?.text).toBe('Keep everything except the last line.');
  await session.sendRevision('retry');
  expect(complete).toHaveBeenCalled();
  expect(JSON.parse(complete.mock.calls[0][0].messages[1].content).revision).toEqual({ action: 'retry', instructions: 'Keep everything except the last line.' });
  await session.lock();
  local.db.close();
});

test('remove and encrypted recovery use exact Writing links and preserve independent decisions', async () => {
  const complete = vi.fn<Completion>().mockResolvedValue(emptyPost);
  const { local, repo, session, scope } = await story(complete);
  const first: Turn = { ...fixtureTurn('first', 'Retained first passage.'), discussion: 'first-combined' };
  const old: Turn = { ...fixtureTurn('second-a', 'Earlier version of second passage.'), generated: true,
    discussion: 'second-combined', input: 'Saved second contribution.' };
  const anchor = (turn: Turn) => ({ version: turn.version, preview: turn.prose, ordinal: turn.id === first.id ? 1 : 2 });
  const proposal = { id: 'saved-fact', kind: 'fact', text: 'A durable accepted fact.' } satisfies Proposal;
  const scoped = { id: 'scoped-direction', kind: 'next', text: 'An unused scoped direction.' } satisfies Proposal;
  const writing: Message[] = [
    { id: 'first-combined', kind: 'author', text: 'A surviving combined message.', anchor: anchor(old), at: 1 },
    { id: 'second-combined', kind: 'author', text: 'Second combined message anchored to the first.', anchor: anchor(first), at: 2 },
    { id: 'old-post', kind: 'partner', text: 'Old automatic reaction.', post: old.version, at: 3 },
    { id: 'old-author', kind: 'author', text: 'Earlier exact discussion.', anchor: anchor(old), at: 4 },
    { id: 'independent', kind: 'author', text: 'Independent Writing discussion.', anchor: anchor(first), at: 5 },
    { id: 'old-reply', kind: 'partner', text: 'Explicitly linked earlier reply.', replyTo: 'old-author', at: 6, proposals: [
      proposal, scoped, { id: 'pending-idea', kind: 'idea', state: 'later', text: 'Pending idea.' },
    ] },
    { id: 'history', kind: 'partner', text: 'Historical row of unknown lineage.', at: 7, anchor: { ...anchor(old), version: 'unknown-history' } },
    { id: 'imported', kind: 'imported', text: 'Imported general conversation.', at: 8, anchor: anchor(old) },
    { id: 'summary', kind: 'summary', text: 'Accepted Brainstorm summary.', at: 9, anchor: anchor(old) },
  ];
  await session.changeSource(source => ({
    ...source, turns: [first, old], released: [first.version], writing,
    receipts: [
      { id: proposal.id, proposal, selection: 'accepted', object: 'fact', text: proposal.text },
      { id: scoped.id, proposal: scoped, selection: 'accepted', object: 'direction', text: scoped.text },
    ],
    ideas: [{ id: 'idea', text: 'An independent saved idea.', state: 'later', updated: 11 }],
    foundation: 'Author-owned Foundation.',
    facts: [{ id: 'fact', text: proposal.text }],
    directions: [{ id: 'direction', text: scoped.text }, { id: 'independent', text: 'Unrelated direction.' },
      { id: 'second-combined', text: 'Already used direction.', consumed: old.version }],
    brainstorm: [writing.at(-1)!],
  }));
  await session.editTurn(old.version, old.input, 'Manually revised second passage.');
  const target = session.snapshot.source!.turns.at(-1)!;
  expect(target.generated).toBe(true);
  await session.changeSource(source => ({
    ...source, writing: [...source.writing, { id: 'current-post', kind: 'partner', text: 'Current reaction.', at: 10, post: target.version },
      { id: 'current-author', kind: 'author', anchor: anchor(target), text: 'For the next reply, let it be quiet.', at: 11 }],
    directions: [...source.directions, { id: 'current-author', text: 'Let it be quiet.' }],
  }));
  const full = await repo.source(scope);
  await session.mode('revise');
  session.draftRevision('Local instructions for the removed turn.');
  const preview = session.removalPreview()!;
  const ids = (rows: { id: string }[]) => rows.map(item => item.id);
  expect(ids(session.earlierWritingReactions(session.snapshot.source!))).toEqual(['old-post']);
  expect(ids(preview.removal.writing.removed)).toEqual(['second-combined', 'old-author', 'old-reply', 'current-post', 'current-author']);
  expect(ids(preview.removal.directions.removed)).toEqual(['direction', 'current-author']);
  expect(await session.removeLatestTurn(preview)).toBe(true);
  const remaining = await repo.source(scope);
  expect(remaining.turns).toEqual([first]);
  expect(ids(remaining.writing)).toEqual(['first-combined', 'independent', 'history', 'imported', 'summary']);
  expect(ids(remaining.directions)).toEqual(['independent', 'second-combined']);
  expect(remaining.directions.at(-1)?.consumed).toBe(target.version);
  expect(eligibleVersions(remaining)).toEqual([]);
  expect(remaining).toMatchObject({ brainstorm: full.brainstorm, foundation: full.foundation, facts: full.facts, receipts: full.receipts, ideas: full.ideas });
  expect(encodeTransfer({ source: remaining })).not.toMatch(/Manually revised second passage|Earlier exact discussion|Local instructions for the removed turn/);
  expect((await repo.drafts(scope)).removed?.turn).toEqual(target);
  expect(session.earlierWritingReactions(session.snapshot.source!)).toEqual([]);

  await session.lock();
  const reader = await Repository.unlock(local, 'synthetic writing test');
  const { continuityKey } = await import('../src/continuity');
  // Simulate removal saved before the device draft cleanup committed.
  await reader.update(continuityKey, [{ apply: value => ({ ...value as object, drafts: { [scope]: {
    at: Date.now(), version: target.version, mode: 'write', slots: { write: 'Keep this independent draft.' },
    revision: { turnId: target.id, version: target.version, text: 'Instructions for the old removed reply.', stamp: id() },
  } } }) }]);
  const globals = await reader.globals();
  const reopened = new Session(reader, globals, await reader.read<Activity>(activityKey), complete);
  await reopened.open(globals.entries[0]);
  expect(reopened.removedTurnRecovery?.turn).toEqual(target);
  await reopened.restoreRemovedTurn();
  await reopened.restoreRemovedTurn();
  expect(await reader.source(scope)).toEqual(full);
  expect((await reader.drafts(scope)).removed).toBeUndefined();
  expect(complete).not.toHaveBeenCalled();
  expect(eligibleVersions(await reader.source(scope))).toEqual([first.version]);
  expect(reopened.snapshot.drafts.revision).toBeUndefined();
  expect((await reader.read<import('../src/continuity').DeviceContinuity>(continuityKey)).drafts?.[scope])
    .toMatchObject({ version: target.version, slots: { write: 'Keep this independent draft.' } });

  await reopened.removeLatestTurn(reopened.removalPreview()!);
  await reopened.undo(full.receipts.find(receipt => receipt.id === scoped.id)!);
  await reopened.restoreRemovedTurn();
  const undone = await reader.source(scope);
  expect(ids(undone.directions)).not.toContain('direction');
  expect(ids(undone.receipts)).not.toContain(scoped.id);
  expect(undone.writing.find(message => message.id === 'old-reply')?.proposals?.map(item => item.id)).not.toContain(scoped.id);

  await reopened.removeLatestTurn(reopened.removalPreview()!);
  await reopened.appendPassage('A different second turn.');
  await reopened.restoreRemovedTurn();
  expect(reopened.snapshot.error).toContain('timeline changed');
  expect(reopened.removedTurnRecovery?.turn).toEqual(target);
  expect((await reader.source(scope)).turns.at(-1)?.prose).toBe('A different second turn.');
  await reopened.lock();
  local.db.close();
});

test('remove rejects a changed preview and leaves a sole passage intact on either checkpoint or source failure', async () => {
  const complete = vi.fn<Completion>().mockResolvedValue(emptyPost);
  const { local, repo, session, scope } = await story(complete);
  await session.mode('instruct');
  await session.appendPassage('A manually pasted passage.');
  await session.mode('revise');
  await session.sendRevision('edit');
  expect(complete).not.toHaveBeenCalled();
  const stale = session.removalPreview()!;
  const version = stale.removal.turn.version;
  await session.changeSource(source => ({ ...source, writing: [{ id: 'new', kind: 'author', at: 1, text: 'New discussion.',
    anchor: { version, ordinal: 1, preview: '' } }] }));
  expect(await session.removeLatestTurn(stale)).toBe(false);
  const capture = session.removalPreview()!;
  const update = repo.update.bind(repo);
  let failKey: string | undefined;
  vi.spyOn(repo, 'update').mockImplementation((key, operations) => {
    if (failKey === key) {
      failKey = undefined;
      return Promise.reject(new Error('Synthetic write failure'));
    }
    return update(key, operations);
  });
  for (const key of [draftKey(scope), sourceKey(scope)]) {
    failKey = key;
    expect(await session.removeLatestTurn(capture)).toBe(false);
    expect((await repo.source(scope)).turns).toEqual([capture.removal.turn]);
    expect(session.removedTurnRecovery).toBeUndefined();
  }
  expect(await session.removeLatestTurn(capture)).toBe(true);
  expect(session.snapshot.drafts).toMatchObject({ mode: 'instruct', revising: undefined });
  expect((await repo.source(scope)).turns).toEqual([]);
  expect((await repo.source(scope)).writing).toEqual([]);
  await session.restoreRemovedTurn();
  expect((await repo.source(scope)).turns).toEqual([capture.removal.turn]);
  expect((await repo.source(scope)).writing.map(message => message.id)).toEqual(['new']);
  expect(complete).not.toHaveBeenCalled();
  await session.lock();
  local.db.close();
});

test('a recovered unshown Post survives a failed and cancelled narrative and is consumed only on durable admission', async () => {
  const observation = 'The cup between them is more revealing than either answer.';
  const requests: { task: Task; input: Record<string, unknown> }[] = [];
  let postCount = 0;
  let narrativeCount = 0;
  let finishPost!: (text: string) => void;
  let finishCancelled!: (text: string) => void;
  const { local, repo, scope, session } = await story(async ({ task, messages }) => {
    requests.push({ task, input: JSON.parse(messages[1].content) });
    if (task === 'post') return ++postCount === 1 ? new Promise(resolve => { finishPost = resolve; }) : '{"reply":""}';
    const call = ++narrativeCount;
    if (call === 2) throw new Error('Synthetic network failure');
    if (call === 3) return new Promise(resolve => { finishCancelled = resolve; });
    return `A different retained passage ${call}.`;
  });
  await session.changeSource(source => ({ ...source, partnership: { ...source.partnership, participation: { conversation: 'quiet', ideas: 'selective' } } }));
  await session.changeSource(source => ({ ...source, writing: [{ id: 'opening-talk', kind: 'partner', text: 'Keep the cup on the table.', at: Date.now(),
    anchor: { version: null, ordinal: 0, preview: '' } }] }));
  await session.sendNarrative();
  await vi.waitFor(() => expect(finishPost).toBeDefined());
  const first = session.snapshot.source!.turns[0];
  const trace = () => session.diagnostics.list().find(trace => trace.task === 'post' && trace.chain === first.operation)!;
  const revision = (await local.get<Envelope>(sourceKey(scope)))?.revision;
  finishPost(JSON.stringify({ reply: observation, importance: null }));
  await vi.waitFor(() => expect(session.postStatus(first)).toBe('admitted'));
  expect(trace().post).toMatchObject({ gate: { threshold: 'critical' }, observation: 'available',
    reply: { importance: 'interesting', provenance: 'defaulted/missing', route: 'unshown' } });
  expect((await local.get<Envelope>(sourceKey(scope)))?.revision).toBe(revision);
  expect(session.snapshot.source!.writing).toHaveLength(1);
  session.retryPost(first);
  expect(postCount).toBe(1);
  expect(session.diagnostics.copy(first.operation!, false)).not.toContain(observation);
  expect(session.diagnostics.copy(first.operation!, true)).toContain(observation);
  await session.sendNarrative();
  expect(session.snapshot.source!.turns).toHaveLength(1);
  const cancelled = session.sendNarrative(true);
  await vi.waitFor(() => expect(finishCancelled).toBeDefined());
  session.cancel();
  finishCancelled('Cancelled and never saved.');
  await cancelled;
  expect(trace().post?.observation).toBe('captured');
  await session.sendNarrative(true);
  expect(trace().post?.observation).toBe('consumed');
  await vi.waitFor(() => expect(postCount).toBe(2));
  await session.sendRevision('retry');
  await vi.waitFor(() => expect(postCount).toBe(3));
  expect(requests.filter(request => request.task === 'narrative').map(item => item.input.optionalCreativeObservation))
    .toEqual([undefined, observation, observation, observation, undefined]);
  expect(JSON.stringify(requests.filter(request => request.task !== 'narrative'))).not.toContain(observation);
  expect(encodeTransfer({ source: await repo.source(scope) })).not.toContain(observation);
  expect(JSON.stringify(await repo.drafts(scope))).not.toContain(observation);
  await session.lock();
  local.db.close();
});

test('an old Post cannot attach after narrative capture or publish against an obsolete mode', async () => {
  const posts: ((text: string) => void)[] = [];
  const inputs: Record<string, unknown>[] = [];
  const { local, session } = await story(async ({ task, messages }) => {
    if (task === 'post') return new Promise(resolve => posts.push(resolve));
    inputs.push(JSON.parse(messages[1].content));
    if (inputs.length === 2) throw new Error('A failed continuation.');
    return 'A retained exchange.';
  });
  await session.changeSource(source => ({ ...source, partnership: { ...source.partnership, participation: { conversation: 'quiet', ideas: 'selective' } } }));
  await session.sendNarrative();
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  await session.sendNarrative();
  posts[0]('{"reply":"A belated reaction.","importance":"worthwhile"}');
  await vi.waitFor(() => expect(session.busy('post')).toBe(false), { timeout: 3500 });
  expect(session.diagnostics.list().find(trace => trace.task === 'post')?.post).toMatchObject({ observation: 'expired',
    reply: { route: 'discarded', reason: 'next narrative already captured' } });
  await session.sendNarrative(true);
  expect(inputs[2].optionalCreativeObservation).toBeUndefined();
  await vi.waitFor(() => expect(posts).toHaveLength(2));
  await session.changeSource(source => ({ ...source, partnership: { ...source.partnership, participation: { conversation: 'chatty', ideas: 'inventive' } } }));
  posts[1]('{"reply":"A critical but obsolete response.","importance":"critical"}');
  await vi.waitFor(() => expect(session.busy('post')).toBe(false), { timeout: 3500 });
  expect(session.diagnostics.list().find(trace => trace.task === 'post')).toMatchObject({ outcome: 'cancelled or superseded', post: { gate: { threshold: 'interesting' } } });
  expect(session.snapshot.source?.writing).toEqual([]);
  await session.lock();
  local.db.close();
});

test('scoped settings survive creation, fork and encrypted reopen while an unshown reply expires', async () => {
  const requests: { task: Task; input: Record<string, unknown> }[] = [];
  const { local, session, scope } = await story(async ({ task, messages }) => {
    requests.push({ task, input: JSON.parse(messages[1].content) });
    return task === 'post' ? '{"reply":"An unshown reply for its original story.","importance":"worthwhile"}' : 'A retained passage.';
  });
  const defaults = { conversation: 'quiet', ideas: 'selective' } as const;
  expect(session.snapshot.source?.partnership.participation).toBeUndefined();
  await session.settings({ ...session.snapshot.globals.settings, participation: defaults });
  expect(session.snapshot.source?.partnership.participation).toBeUndefined();
  await session.create('A second story', 'story');
  expect(session.snapshot.source?.partnership.participation).toEqual(defaults);
  const original = session.snapshot.source!.id;
  await session.sendNarrative();
  await vi.waitFor(() => expect(session.diagnostics.list().find(trace => trace.task === 'post')?.post?.observation).toBe('available'));
  await session.copy('A fork', 'story');
  expect(session.snapshot.source?.id).not.toBe(original);
  expect(session.snapshot.source?.partnership.participation).toEqual(defaults);
  expect(session.diagnostics.list().find(trace => trace.task === 'post')?.post?.observation).toBe('expired');
  await session.open(session.snapshot.globals.entries.find(entry => entry.id === original));
  await session.sendNarrative();
  expect(requests.filter(request => request.task === 'narrative').at(-1)?.input.optionalCreativeObservation).toBeUndefined();
  await session.lock();
  const restored = await Repository.unlock(local, 'synthetic writing test');
  expect((await restored.globals()).settings.participation).toEqual(defaults);
  expect((await restored.source(scope)).partnership.participation).toBeUndefined();
  expect((await restored.source(original)).partnership.participation).toEqual(defaults);
  expect((await restored.source(original)).writing).toEqual([]);
  restored.clear();
  local.db.close();
});

test('direct conversation and ideas are ungated, and idea-only cards keep their independent authority', async () => {
  const requests: { task: Task; system: string; data: Record<string, unknown> }[] = [];
  let n = 0;
  const { local, session } = await story(async ({ task, messages }) => {
    requests.push({ task, system: messages[0].content, data: JSON.parse(messages[1].content) });
    if (task === 'narrative') return 'Nila moved the empty cup.';
    if (task === 'discuss') return '{"reply":"Here is my direct answer.","importance":"none"}';
    if (task === 'brainstorm') return '{"reply":"Here is a possibility.","importance":"trivial","ideas":[{"text":"She takes the cup home.","type":"texture"}]}';
    if (++n === 1) return '{"reply":"I would leave the cup there.","importance":"trivial","ideas":[{"text":"Touch the cup when nervous.","type":"texture","scope":"large","importance":"critical"}]}';
    return '{"reply":"Even a quiet idea helps.","importance":"trivial","ideas":[{"text":"Rain on the cup.","type":"small"}]}';
  });
  await session.changeSource(source => ({ ...source, partnership: { ...source.partnership, participation: { conversation: 'quiet', ideas: 'selective' } } }));
  session.draft('writing', 'I’d love your honest take on the pause. Could I get two options for the ending?');
  await session.sendNarrative();
  await vi.waitFor(() => expect(session.snapshot.source?.writing.at(-1)?.text).toBe('I would leave the cup there.'));
  expect(requests.map(request => request.task)).toEqual(['narrative', 'post']);
  expect(requests[1].system).toContain('the automatic conversation threshold is bypassed');
  expect(requests[1].system).toContain('The author directly requested ideas');
  const linked = session.snapshot.source!.writing[0].text;
  expect(requests[0].data.currentDiscussion).toBe(linked);
  expect(requests[1].data.currentAuthor).toBe(linked);
  expect(session.diagnostics.list().find(trace => trace.task === 'post')?.post).toMatchObject({
    gate: { solicitation: { conversation: true, ideas: true } }, reply: { route: 'visible' },
  });
  const first = session.snapshot.source!.writing.at(-1)!.proposals![0];
  expect(first).toMatchObject({ ideaType: 'texture' });
  expect(first).not.toHaveProperty('scope');
  await session.decide(first, 'accepted', 'later');
  expect(session.snapshot.source?.ideas[0]).toMatchObject({ state: 'later', ideaType: 'texture' });
  session.draft('writing', 'Can you keep him outside this turn?');
  await session.sendNarrative();
  await vi.waitFor(() => expect(session.snapshot.source?.writing.at(-1)?.proposals?.[0].text).toBe('Rain on the cup.'));
  expect(session.snapshot.source?.writing.at(-1)?.text).toBe('');
  expect(session.diagnostics.list().find(trace => trace.task === 'post')?.post).toMatchObject({
    gate: { threshold: 'critical', solicitation: { conversation: false, ideas: false } },
    reply: { route: 'discarded' }, ideas: [{ provenance: 'invalid', scope: 'unclassified' }],
  });
  await session.discuss('writing', undefined, undefined, 'Tell me how you would handle the cup.');
  expect(session.snapshot.source?.writing.at(-1)?.text).toBe('Here is my direct answer.');
  await session.discuss('brainstorm', undefined, undefined, 'Develop the cup motif.');
  expect(session.snapshot.source?.brainstorm.at(-1)?.text).toBe('Here is a possibility.');
  const brainstormIdea = session.snapshot.source?.ideas.at(-1);
  expect(brainstormIdea).toMatchObject({ text: 'She takes the cup home.', ideaType: 'texture', state: 'later' });
  await session.discuss('writing', brainstormIdea?.id, undefined, 'Let’s talk about the saved cup idea.');
  expect(requests.at(-1)?.data.selectedIdea).toMatchObject({ text: 'She takes the cup home.', state: 'later', eligibleNow: false });
  expect(JSON.stringify(requests.at(-1)?.data)).not.toMatch(/Develop the cup motif|Here is a possibility/);
  expect(requests.filter(request => request.task === 'discuss' || request.task === 'brainstorm').every(request => !request.system.includes('Automatic conversation:'))).toBe(true);
  await session.lock();
  local.db.close();
});

test('an idea-only Post can be edited in Later and discussed using its exact saved target', async () => {
  const text = 'She keeps the cup as a reminder.';
  const edited = 'She keeps the chipped cup in her desk.';
  const inputs: { task: Task; data: Record<string, unknown> }[] = [];
  let target = '';
  let proposalId = '';
  const { local, repo, scope, session } = await story(async ({ task, messages }) => {
    inputs.push({ task, data: JSON.parse(messages[1].content) });
    if (task === 'narrative') return 'The station clock ticked.';
    if (task === 'post') return target ? emptyPost : JSON.stringify({ reply: '', ideas: [{ text, type: 'emotional-glimmer' }] });
    return JSON.stringify({ reply: 'The chip might catch her attention.', ideas: [
      { target: proposalId, text: 'Attempt a revision using a proposal ID.' }, { target, text: 'She touches the chip.' },
    ] });
  });
  await session.changeSource(source => ({ ...source, partnership: { ...source.partnership, characters: [{ name: 'Lena', owner: 'author' }] } }));
  session.pov('Lena');
  expect((await repo.source(scope)).partnership.selectedViewpoint).toBeUndefined();
  await session.sendNarrative();
  expect((await repo.source(scope)).partnership.selectedViewpoint).toBe('Lena');
  await vi.waitFor(() => expect(session.snapshot.source?.writing.at(-1)).toMatchObject({ text: '', proposals: [{ text }] }));
  const presented = session.snapshot.source!.writing.at(-1)!.proposals![0];
  proposalId = presented.id;
  await session.decide(presented, 'accepted', 'later');
  const idea = session.snapshot.source!.ideas[0];
  target = idea.id;
  await session.updateIdea({ ...idea, text: edited });
  await session.pov('');
  await session.sendNarrative();
  await vi.waitFor(() => expect(inputs.filter(call => call.task === 'post')).toHaveLength(2));
  await session.discuss('writing', target, undefined, 'What should she notice about that cup?');
  const evidence = { proposalId, text, disposition: 'accepted', currentIdea: { id: target, text: edited, state: 'later', eligibleNow: false } };
  expect(inputs.filter(call => call.task === 'post').at(-1)?.data.recentPresentedIdeas).toMatchObject([evidence]);
  expect(inputs.at(-1)?.data).toMatchObject({ recentPresentedIdeas: [evidence], selectedIdea: { id: target, text: edited },
    currentAuthorViewpoint: expect.stringContaining('Narrator / No POV') });
  expect(inputs.filter(call => call.task === 'narrative').map(call => call.data.authorViewpoint)).toEqual([
    { selectedCharacter: 'Lena' }, expect.stringContaining('Narrator / No POV'),
  ]);
  expect(inputs.filter(call => call.task === 'narrative').at(-1)?.data).toMatchObject({ activeIdeas: [] });
  expect(JSON.stringify(inputs.filter(call => call.task === 'narrative'))).not.toContain(edited);
  expect(session.snapshot.source?.writing.at(-1)?.proposals).toMatchObject([{ target, text: 'She touches the chip.' }]);
  expect(session.snapshot.source?.ideas[0]).toMatchObject({ id: target, text: edited, state: 'later' });
  await session.lock();
  local.db.close();
});

test.each(['writing', 'brainstorm'] as const)('admits a direct idea-only answer in %s with its ordinary authority', async workspace => {
  const text = 'Ada returns the borrowed coat with the loose button sewn back on.';
  const author = 'How could Ada end the visit without saying anything sentimental?';
  const complete = vi.fn<Completion>(async () => JSON.stringify({ reply: '', ideas: [{ text, type: 'emotional-glimmer' }] }));
  const { local, scope, session } = await story(complete);
  await session.discuss(workspace, undefined, undefined, author);
  expect(complete).toHaveBeenCalledTimes(1);
  const sent = complete.mock.calls[0][0];
  expect(sent.task).toBe(workspace === 'writing' ? 'discuss' : 'brainstorm');
  expect(JSON.parse(sent.messages[1].content).currentAuthor).toBe(author);
  expect(sent.messages[0].content).toContain('may stand on its own with an empty reply string');
  expect(sent.messages[0].content).not.toContain('Automatic conversation:');
  await session.lock();
  const reopened = await Repository.unlock(local, 'synthetic writing test');
  const saved = await reopened.source(scope);
  expect(saved[workspace].at(-1)).toMatchObject({ kind: 'partner', text: '', proposals: [{
    kind: 'idea', text, state: 'later', ideaType: 'emotional-glimmer',
  }] });
  expect(saved.ideas).toEqual(workspace === 'brainstorm' ? [expect.objectContaining({ text, state: 'later', ideaType: 'emotional-glimmer' })] : []);
  expect(saved.facts).toEqual([]);
  expect(saved.directions).toEqual([]);
  reopened.clear();
  local.db.close();
});

test('a blank Discuss with an unusable idea still gets bounded corrective feedback', async () => {
  const complete = vi.fn<Completion>()
    .mockResolvedValueOnce(JSON.stringify({ reply: '', ideas: [{ target: 'not-a-saved-idea', text: 'Keep the coat.' }] }))
    .mockResolvedValueOnce(JSON.stringify({ reply: 'I would let her return it quietly.' }));
  const { local, session } = await story(complete);
  await session.discuss('writing', undefined, undefined, 'What would Ada do with the coat?');
  expect(complete).toHaveBeenCalledTimes(2);
  expectCorrection(complete.mock.calls[0][0].messages, complete.mock.calls[1][0].messages, ['reply']);
  expect(session.snapshot.source?.writing.at(-1)).toMatchObject({ text: 'I would let her return it quietly.', proposals: [] });
  await session.lock();
  local.db.close();
});

test('combined local failure leaves both drafts and dispatches zero requests', async () => {
  const complete: Completion = vi.fn(async () => 'A reply.');
  const { local, repo, session } = await story(complete);
  const commit = local.commit.bind(local);
  let blocked = true;
  vi.spyOn(local, 'commit').mockImplementation((records, expected, guard, remove) => {
    if (blocked && records.some(([key]) => key === sourceKey(session.snapshot.source!.id))) {
      blocked = false;
      return Promise.reject(new Error('Synthetic quota failure'));
    }
    return commit(records, expected, guard, remove);
  });
  session.draft('story', 'The rooftop door opened.');
  session.draft('writing', 'Leave the visitor unnamed.');
  await session.sendNarrative();
  expect(complete).not.toHaveBeenCalled();
  expect(session.snapshot.drafts).toMatchObject({ writing: 'Leave the visitor unnamed.', story: 'The rooftop door opened.' });
  expect((await repo.source(session.snapshot.source!.id)).writing).toEqual([]);
  await session.lock();
  local.db.close();
});

test('cancelled narrative cannot publish when provider ignores abort, newest draft survives', async () => {
  let first: ((reply: string) => void) | undefined;
  let second: ((reply: string) => void) | undefined;
  const pending: Completion = async ({ task, onText }) => {
    if (task === 'post') return emptyPost;
    onText?.('A partial line.');
    return new Promise(resolve => { if (!first) first = resolve; else second = resolve; });
  };
  const { local, session } = await story(pending);
  session.draft('story', 'The first line.');
  const one = session.sendNarrative();
  await vi.waitFor(() => expect(first).toBeDefined());
  session.cancel();
  session.draft('story', 'The second line.');
  const two = session.sendNarrative();
  await vi.waitFor(() => expect(second).toBeDefined());
  session.draft('story', 'The third line is still a draft.');
  first!('Cancelled text.');
  await one;
  expect(session.snapshot.stream?.text).toBe('A partial line.');
  second!('The retained replacement.');
  await two;
  expect(session.snapshot.source?.turns.map(turn => turn.prose)).toEqual(['The retained replacement.']);
  expect(session.snapshot.drafts.story).toBe('The third line is still a draft.');
  await session.lock();
  local.db.close();
});

test('memory release follows only a durable forward narrative and accepts no-op coverage', async () => {
  const tasks: Task[] = [];
  let allow = true;
  const complete: Completion = async ({ task }) => {
    tasks.push(task);
    if (task === 'post') return emptyPost;
    if (task === 'memory') return '{"notes":[]}';
    if (task === 'narrative' && !allow) throw new Error('Synthetic transport failure');
    return 'A ribbon of fog drifted down the hall.';
  };
  const { local, session } = await story(complete, true);
  await session.sendNarrative();
  const first = session.snapshot.source!.turns[0];
  expect(session.snapshot.source?.released).toEqual([]);
  allow = false;
  await session.sendNarrative();
  expect(session.snapshot.source?.turns).toHaveLength(1);
  expect(session.snapshot.source?.released).toEqual([]);
  expect(tasks).not.toContain('memory');
  allow = true;
  await session.sendNarrative(true);
  expect(session.snapshot.source?.turns).toHaveLength(2);
  expect(session.snapshot.source?.released).toEqual([first.version]);
  await vi.waitFor(() => expect(session.snapshot.derived.batches).toEqual([{ sources: [first.version], notes: [] }]), { timeout: 3500 });
  const second = session.snapshot.source!.turns[1];
  await session.sendRevision('retry');
  expect(session.snapshot.source?.turns[1].version).not.toBe(second.version);
  expect(session.snapshot.source?.released).toEqual([first.version]);
  await session.rollback(first.version);
  expect(session.rolledBackPassages?.length).toBe(1);
  expect(session.snapshot.source?.turns).toHaveLength(1);
  expect(session.snapshot.derived.batches[0].sources).toEqual([first.version]);
  await session.lock();
  local.db.close();
});

test('foundation cancellation and missing memory allow the newest raw foundation to reach writing', async () => {
  const prompts: string[] = [];
  const pending: ((reply: string) => void)[] = [];
  const complete: Completion = async ({ task, messages }) => {
    if (task === 'post') return emptyPost;
    if (task === 'foundation') return new Promise(resolve => pending.push(resolve));
    prompts.push(messages[1].content);
    return 'The lift arrived empty.';
  };
  const { local, session } = await story(complete, true);
  session.editMaterial('foundation', 'First foundation');
  await session.saveMaterial('foundation');
  await vi.waitFor(() => expect(pending).toHaveLength(1), { timeout: 3500 });
  session.editMaterial('foundation', 'An intermediate revision');
  session.editMaterial('foundation', 'A lift in the coal tower.');
  await session.saveMaterial('foundation');
  await new Promise(resolve => setTimeout(resolve, 1250));
  expect(pending).toHaveLength(1);
  await vi.waitFor(() => expect(pending).toHaveLength(2), { timeout: 3500 });
  pending[1]('{"characters":["Nila"]}');
  await vi.waitFor(() => expect(session.snapshot.derived.fields?.characters).toEqual(['Nila']), { timeout: 2500 });
  pending[0]('{"characters":["Old character"]}');
  await session.sendNarrative();
  expect(prompts[0]).toContain('A lift in the coal tower.');
  expect(prompts[0]).not.toContain('First foundation');
  expect(session.snapshot.derived.fields?.characters).toEqual(['Nila']);
  await session.lock();
  local.db.close();
});

test('corrupt derived bytes do not block source reopen or narration', async () => {
  const complete: Completion = async ({ task }) => task === 'post' ? emptyPost : 'An empty platform waited.';
  const { local, repo, scope, session } = await story(complete);
  await session.sendNarrative();
  const key = `2.2/${scope}`;
  await repo.update(key, [{ apply: () => ({ batches: [{ sources: [], notes: ['Synthetic note'] }] }) }]);
  const damaged = (await local.get<import('../src/crypto').Envelope>(key))!;
  new Uint8Array(damaged.data)[0] ^= 1;
  await local.commit([[key, damaged]], [[key, damaged.revision]]);
  await session.lock();
  const reader = await Repository.unlock(local, 'synthetic writing test');
  const globals = await reader.globals();
  const active = new Session(reader, globals, await reader.read<Activity>(activityKey), complete);
  await active.open(globals.entries[0]);
  await vi.waitFor(() => expect(active.snapshot.damaged).toBe(true));
  expect(active.snapshot.derived.batches).toEqual([]);
  await active.sendNarrative();
  expect((await reader.source(scope)).turns).toHaveLength(2);
  await active.lock();
  local.db.close();
});

test('reading positions stay in the session without scheduling writes or UI renders', async () => {
  const { local, repo, session } = await story(async () => 'Unused reply.');
  await session.flush();
  const update = vi.spyOn(repo, 'update');
  const render = vi.fn();
  const unsubscribe = session.subscribe(render);
  for (let index = 1; index <= 30; index++) session.setReadingPosition('story', index * 12);
  expect(session.readingPosition('story')).toBe(360);
  expect(session.snapshot.saving).toBe(false);
  expect(render).not.toHaveBeenCalled();
  await session.flush();
  expect(update).not.toHaveBeenCalled();
  expect(render).not.toHaveBeenCalled();
  unsubscribe();
  await session.lock();
  local.db.close();
});

test('idea timelines affect narrative requests while fixed viewpoint and tense stay explicit', async () => {
  const packets: { system: string; ideas: string[]; fixed: string }[] = [];
  const { local, repo, scope, session } = await story(async ({ task, messages }) => {
    const input = JSON.parse(messages[1].content);
    if (task === 'situation-marker') return JSON.stringify({ sceneCuts: input.previousEnding.startsWith('The bells')
      ? [{ ref: input.scenePositions[0].ref, title: 'On the roof' }] : [] });
    if (task === 'post') return emptyPost;
    if (task === 'memory') return '{"notes":[]}';
    packets.push({ system: input.narrativeAgreement.tense, ideas: input.activeIdeas, fixed: input.narrativeAgreement.fixedAIViewpoint });
    return 'The wind lowered across the roof.';
  }, true, true);
  await session.changeSource(source => ({ ...source, partnership: { ...source.partnership, voice: 'alternating-fixed', tense: 'past',
    fixedViewpoint: 'Mara', characters: [{ name: 'Mara', owner: 'coauthor' }] } }));
  await session.appendPassage('The bells rang across the empty plaza.');
  for (const [duration, text] of [['few-turns', 'For three turns'], ['scene', 'In the current scene'], ['permanent', 'Always']] as const) {
    await session.updateIdea({ id: id(), text, state: 'now', duration, updated: Date.now() });
  }
  await session.sendNarrative();
  const firstGenerated = session.snapshot.source!.turns[1];
  await vi.waitFor(() => expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).current?.title).toBe('On the roof'), { timeout: 3500 });
  const predecessor = session.snapshot.source!.turns[0];
  expect((await repo.derived(scope)).value.sceneObservations).toContainEqual(expect.objectContaining({
    version: firstGenerated.version, predecessor: predecessor.version,
  }));
  await session.sendNarrative();
  await session.sendNarrative();
  await session.sendNarrative();
  expect(packets.map(packet => packet.ideas)).toEqual([
    ['For three turns', 'In the current scene', 'Always'], ['For three turns', 'Always'], ['For three turns', 'Always'], ['Always'],
  ]);
  expect(packets[0].system).toContain('Narrate in past tense as the primary frame.');
  expect(packets[0].fixed).toBe('Mara');
  expect(session.snapshot.source?.ideas).toHaveLength(3);
  await session.editTurn(predecessor.version, '', 'The square was filled with dancers.');
  const { source, derived } = session.snapshot;
  const sceneIdea = source!.ideas.find(idea => idea.duration === 'scene')!;
  expect(sceneIdea).toMatchObject({ state: 'now', startsAfter: predecessor.id });
  expect(resolveScenes(source!, derived).ranges).toHaveLength(1);
  expect(ideaInScope(sceneIdea, source!, derived)).toBe(false);
  await session.lock();
  local.db.close();
});

test('buffers every queued device write until the stream ends', async () => {
  let finish!: (text: string) => void;
  const { local, repo, scope, session } = await story(async ({ task, onText }) => {
    if (task === 'post') return emptyPost;
    onText?.('A partial line.');
    return new Promise(resolve => { finish = resolve; });
  });
  session.draft('story', 'Open the hatch.');
  const writing = session.sendNarrative();
  await vi.waitFor(() => expect(finish).toBeDefined());
  const commits = vi.spyOn(local, 'commit');
  session.draft('story', 'Next draft during the stream.');
  const edit = session.changeSource(source => ({ ...source, facts: [{ id: id(), text: 'The hatch is brass.' }] }));
  const flush = session.flush();
  await new Promise(resolve => setTimeout(resolve, 625));
  expect(session.snapshot.stream?.text).toBe('A partial line.');
  expect(commits).not.toHaveBeenCalled();
  expect(session.snapshot.saving).toBe(false);
  expect((await repo.drafts(scope)).story).toBe('');
  expect((await repo.drafts(scope)).retry?.input).toBe('Open the hatch.');
  expect((await repo.drafts(scope)).partial).toBe('');
  finish('The hatch opened.');
  await Promise.all([writing, edit, flush]);
  expect((await repo.drafts(scope)).story).toBe('');
  expect(session.snapshot.drafts.story).toBe('Next draft during the stream.');
  expect((await repo.source(scope)).turns[0].prose).toBe('The hatch opened.');
  expect((await repo.source(scope)).facts[0].text).toBe('The hatch is brass.');
  await session.lock();
  local.db.close();
});

test('requested Brainstorm summary leaves the next draft in session memory', async () => {
  const { local, repo, scope, session } = await story(async ({ task }) => {
    expect(task).toBe('summary');
    expect((await repo.drafts(scope)).brainstorm).toBe('');
    return '{"text":"The key remains a possibility."}';
  }, true);
  session.draft('brainstorm', 'Could the key have another use?');
  await session.summarize();
  expect(session.snapshot.derived.summary?.text).toBe('The key remains a possibility.');
  expect((await repo.drafts(scope)).brainstorm).toBe('');
  expect(session.snapshot.drafts.brainstorm).toBe('Could the key have another use?');
  await session.lock();
  local.db.close();
});

test('rebuild resumes from durable coverage and preserves corrections and the newest generated exchange', async () => {
  const exchanges: string[] = [];
  let finishInterrupted: ((reply: string) => void) | undefined;
  const complete: Completion = async ({ task, messages }) => {
    if (task === 'post') return emptyPost;
    if (task === 'memory') {
      exchanges.push(...JSON.parse(messages[1].content).releasedExchanges.map((turn: { prose: string }) => turn.prose));
      return '{"notes":["The bridge crosses a canal."]}';
    }
    if (task === 'foundation' && !finishInterrupted) return new Promise(resolve => { finishInterrupted = resolve; });
    if (task === 'foundation') return '{"characters":["Mara"]}';
    return 'The watchman shut the lantern.';
  };
  const { local, repo, session, scope } = await story(complete, true);
  await session.sendNarrative();
  const generated = session.snapshot.source!.turns[0];
  await session.editTurn(generated.version, '', 'The watchman lowered the lantern.');
  const pasted = 'Mara stopped on the bridge across the canal. '.repeat(170) + 'The water covered both stairs.';
  await session.appendPassage(pasted);
  await session.changeSource(source => ({ ...source, foundation: 'Mara guards the bridge.', facts: [{ id: id(), text: 'The canal is tidal.' }] }));
  expect(session.snapshot.source?.released).toEqual([]);
  const oldVersion = session.snapshot.source!.turns[1].version;
  await repo.update(derivedKey(scope), [{ apply: () => ({ batches: [{ sources: [oldVersion], notes: ['Old extraction'] }] }) }]);
  const update = repo.update.bind(repo);
  let rejectReset = true;
  vi.spyOn(repo, 'update').mockImplementation((key, operations) => {
    if (key === derivedKey(scope) && rejectReset) {
      rejectReset = false;
      return Promise.reject(new Error('Synthetic reset failure'));
    }
    return update(key, operations);
  });
  await session.rebuild();
  const rebuildId = (await repo.read<Activity>(activityKey)).memoryRebuilds?.[scope];
  expect(rebuildId).toBeTruthy();
  await vi.waitFor(() => expect(session.rebuildCanResume).toBe(true), { timeout: 5000 });
  expect(exchanges).toEqual([]);
  session.resumeRebuild();
  await vi.waitFor(() => expect(finishInterrupted).toBeDefined(), { timeout: 6000 });
  expect(session.rebuilding).toBe(true);
  expect((await repo.derived(scope)).value).toMatchObject({ rebuildId, batches: [{ notes: ['The bridge crosses a canal.'] }] });
  await session.rename('A rebuilt garden');
  await session.lock();
  finishInterrupted!('{"characters":["Superseded result"]}');

  const reader = await Repository.unlock(local, 'synthetic writing test');
  const globals = await reader.globals();
  const activity = await reader.read<Activity>(activityKey);
  expect(activity.memoryRebuilds?.[scope]).toBe(rebuildId);
  const reopened = new Session(reader, globals, activity, complete);
  await reopened.open(globals.entries[0]);
  expect(reopened.rebuilding).toBe(true);
  await vi.waitFor(() => expect(reopened.rebuilding).toBe(false), { timeout: 6000 });
  expect(reopened.snapshot.derived).toMatchObject({
    batches: [{ notes: ['The bridge crosses a canal.'] }], fields: { characters: ['Mara'] },
  });
  expect((await reader.read<Activity>(activityKey)).memoryRebuilds?.[scope]).toBeUndefined();
  expect(exchanges).toEqual([pasted]);
  expect(reopened.snapshot.source?.facts[0].text).toBe('The canal is tidal.');
  await reopened.lock();
  local.db.close();
});

test('Coauthor repairs formatting and can get one fresh reply in the same diagnostic batch', async () => {
  const responses = [
    '{"reply":"Check the gate." "ideas":[]}',
    '{"reply":"Invented instruction.","ideas":[]}',
    '```json\n{"text":"It\'s the \'old\' gate."}```',
    "<|tool_call|>```json5\n{result:{reply:'Two lines.\nKeep both.',ideas:[],},}\n```<|eot_id|>",
    '{"reply":"Use the old route." "ideas":[]}',
    '{"reply":"Use the old route.","ideas":[]}',
  ];
  const complete = vi.fn<Completion>(async () => responses.shift()!);
  const { local, session } = await story(complete);
  session.draft('writing', 'What should we investigate?');
  await session.discuss('writing');
  const trace = session.diagnostics.list().slice().reverse();
  expect(new Set(trace.map(attempt => attempt.chain)).size).toBe(1);
  expect(trace.map(attempt => [attempt.attempt, attempt.outcome])).toEqual([
    [undefined, 'reply rejected'], ['format repair', 'reply rejected'], ['second chance', 'admitted'],
  ]);
  expect(trace[1].detail).toContain('changed the original content');
  const feedback = expectCorrection(complete.mock.calls[0][0].messages, complete.mock.calls[2][0].messages, ['response', 'response']);
  expect(feedback).toMatchObject([
    { phase: 'initial response', problem: expect.stringContaining('could not be parsed') },
    { phase: 'format repair', problem: expect.stringContaining('changed the original content') },
  ]);
  expect(complete.mock.calls[2][0].messages[1].content).not.toMatch(/Check the gate|Invented instruction/);
  expect(session.snapshot.source?.writing.map(message => message.text)).toEqual(['What should we investigate?', "It's the 'old' gate."]);
  session.draft('writing', 'Any other observations?');
  await session.discuss('writing');
  expect(complete).toHaveBeenCalledTimes(4);
  expect(session.snapshot.source?.writing.at(-1)?.text).toBe('Two lines.\nKeep both.');
  session.draft('writing', 'Which route?');
  await session.discuss('writing');
  expect(complete).toHaveBeenCalledTimes(6);
  expect(session.snapshot.source?.writing.at(-1)?.text).toBe('Use the old route.');
  expect(session.diagnostics.list()[0]).toMatchObject({ attempt: 'format repair', outcome: 'admitted' });
  await session.lock();
  local.db.close();
});

test.each(['venice', 'openrouter', 'huggingface'] as const)('%s sends a corrective Coauthor packet with all envelope errors', async provider => {
  const secret = 'synthetic-configured-provider-key';
  let attempts = 0;
  const fetcher = vi.fn<typeof fetch>(async () => {
    const content = ++attempts === 1
      ? `<think>Internal reasoning fixture</think>${JSON.stringify({ reply: ' ', ideas: secret, changes: [{}, {}, {}] })}`
      : JSON.stringify({ reply: 'Leave the gate closed for now.', ideas: [null], changes: [{ kind: 'fact', text: 'The gate has a latch.' }] });
    return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
  });
  const { local, session } = await story(createCompletion(fetcher));
  await session.settings({ ...session.snapshot.globals.settings, model: { provider, id: 'synthetic-model' }, keys: { [provider]: secret } });
  session.draft('writing', `What about the gate? ${secret}`);
  await session.discuss('writing');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const [original, retry] = fetcher.mock.calls.map(([, options]) => JSON.parse(options!.body as string) as ReturnType<typeof wire>);
  expect(retry).toEqual({ ...original, messages: retry.messages });
  expect(retry).toMatchObject({ model: 'synthetic-model', stream: false, max_tokens: 8192 });
  expectCorrection(original.messages, retry.messages, ['reply', 'ideas', 'changes']);
  expect(JSON.stringify(retry)).not.toMatch(/synthetic-configured-provider-key|Internal reasoning fixture/);
  const [admitted, rejected] = session.diagnostics.list();
  expect(admitted).toMatchObject({ attempt: 'second chance', outcome: 'admitted', chain: rejected.chain,
    request: retry });
  expect(rejected).toMatchObject({ outcome: 'reply rejected' });
  expect(rejected.detail?.split('\n').map(line => line.split(':')[0])).toEqual(['reply', 'ideas', 'changes']);
  expect(session.diagnostics.copy(rejected.chain, true)).not.toMatch(/synthetic-configured-provider-key|Internal reasoning fixture/);
  expect(session.snapshot.source?.writing.at(-1)).toMatchObject({ text: 'Leave the gate closed for now.', proposals: [{ kind: 'fact', text: 'The gate has a latch.' }] });
  expect(session.snapshot.source?.facts).toEqual([]);
  await session.lock();
  local.db.close();
});

test.each(['incomplete', 'transport failure', 'cancelled'] as const)('keeps response recovery bounded after %s', async failure => {
  let finish!: () => void;
  const fetcher = vi.fn<typeof fetch>(async () => {
    if (failure === 'transport failure') return new Response(null, { status: 503 });
    if (fetcher.mock.calls.length === 2) return Response.json({ choices: [{ message: { content: '{"reply":"Use the gate."}' }, finish_reason: 'stop' }] });
    if (failure === 'cancelled') await new Promise<void>(resolve => { finish = resolve; });
    return Response.json({ choices: [{ message: { content: '{"reply":"Use the gate."' }, finish_reason: 'length' }] });
  });
  const { local, session } = await story(createCompletion(fetcher), true);
  session.draft('writing', 'Which route?');
  const discussion = session.discuss('writing');
  if (failure === 'cancelled') {
    await vi.waitFor(() => expect(finish).toBeDefined());
    session.cancel('discuss');
    finish();
  }
  await discussion;
  expect(fetcher).toHaveBeenCalledTimes(failure === 'incomplete' ? 2 : 1);
  if (failure === 'incomplete') {
    const [original, retry] = fetcher.mock.calls.map(([, options]) => JSON.parse(options!.body as string) as ReturnType<typeof wire>);
    const feedback = expectCorrection(original.messages, retry.messages, ['response']);
    expect(feedback[0].problem).toBe('Provider response was incomplete.');
    expect(session.snapshot.source?.writing.map(message => message.text)).toEqual(['Which route?', 'Use the gate.']);
  } else {
    expect(session.diagnostics.list()[0].outcome).toBe(failure === 'cancelled' ? 'cancelled or superseded' : 'transport failure');
    expect(session.snapshot.source?.writing.map(message => message.text)).toEqual(['Which route?']);
  }
  await session.lock();
  local.db.close();
});

test('Foundation and Summary report the failing fields then save only the corrected candidate', async () => {
  const foundation = vi.fn(async () => foundation.mock.calls.length === 1
    ? JSON.stringify({ characters: ['', 'Mara', { name: 'Orla' }, 'x'.repeat(101)] }) : '{"characters":["Mara","Orla"]}');
  const summary = vi.fn(async () => summary.mock.calls.length === 1 ? '{"text":false}' : '{"text":"Consider the ferry at dawn."}');
  const complete = vi.fn<Completion>(async ({ task }) => task === 'foundation' ? foundation() : summary());
  const { local, session } = await story(complete, true);
  session.editMaterial('foundation', 'Mara and Orla share a boat.');
  await session.saveMaterial('foundation');
  await vi.waitFor(() => expect(session.diagnostics.list()[0]?.outcome).toBe('admitted'), { timeout: 4600 });
  expect(session.snapshot.derived.fields?.characters).toEqual(['Mara', 'Orla']);
  expect(complete.mock.calls.map(([call]) => call.task)).toEqual(['foundation', 'foundation']);
  expectCorrection(complete.mock.calls[0][0].messages, complete.mock.calls[1][0].messages, ['characters[0]', 'characters[2]', 'characters[3]']);
  await session.summarize();
  expect(complete.mock.calls.map(([call]) => call.task)).toEqual(['foundation', 'foundation', 'summary', 'summary']);
  expectCorrection(complete.mock.calls[2][0].messages, complete.mock.calls[3][0].messages, ['text']);
  expect(session.snapshot.derived.summary?.text).toBe('Consider the ferry at dawn.');
  expect(session.snapshot.source?.brainstorm).toEqual([]);
  await session.lock();
  local.db.close();
}, 7000);

test('a completed idea needs author acceptance even in Brainstorm and stays out of the next prompt', async () => {
  const idea = { id: id(), text: 'Bring Mara to the ferry.', state: 'now' as const, updated: Date.now() };
  const { local, session } = await story(async ({ task, messages }) => {
    if (task === 'narrative') {
      expect(JSON.parse(messages[1].content).activeIdeas).toEqual([]);
      return 'The ferry left the harbor.';
    }
    if (task === 'post') return emptyPost;
    return JSON.stringify({ text: 'Mara reached the ferry.', ideas: [{ target: idea.id, state: 'done' }] });
  });
  await session.updateIdea(idea);
  await session.discuss('brainstorm', undefined, undefined, 'Mara is aboard. What next?');
  const proposal = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
  expect(proposal).toMatchObject({ state: 'done', target: idea.id, text: idea.text });
  expect(session.snapshot.source!.ideas[0].state).toBe('now');
  await session.decide(proposal, 'accepted');
  expect(session.snapshot.source!.ideas[0].state).toBe('done');
  await session.sendNarrative();
  expect(session.snapshot.source!.turns).toHaveLength(1);
  await session.lock();
  local.db.close();
});

test('new Coauthor ideas default to a few turns and updates preserve the author’s timeline', async () => {
  const lasting = { id: id(), text: 'Keep Nila a surveyor.', state: 'later' as const, duration: 'permanent' as const, updated: Date.now() };
  const { local, session } = await story(async ({ task, messages }) => {
    const system = messages[0].content;
    for (const kind of ['foundation', 'fact', 'next']) expect(system).toContain(`"kind":"${kind}"`);
    expect(system).not.toContain('"kind":"opening"');
    if (task === 'discuss') return JSON.stringify({ reply: 'We can make the delay count.', ideas: [{ text: 'Miss the next ferry.' }],
      changes: [{ kind: 'next', text: 'Hold on the dock for the next reply.' }, { kind: 'opening', text: 'A new opening.' }] });
    return JSON.stringify({ reply: 'There’s an alternative route.', ideas: [
      { text: 'Check the south pier.', target: null }, { text: 'Keep Nila a working surveyor.', target: lasting.id },
    ] });
  });
  await session.updateIdea(lasting);
  await session.discuss('writing', undefined, undefined, 'How should we pace the crossing?');
  const proposals = session.snapshot.source!.writing.at(-1)!.proposals!;
  expect(proposals.map(proposal => proposal.kind)).toEqual(['idea', 'next']);
  await session.decide(proposals[0], 'accepted', 'now');
  await session.discuss('brainstorm', undefined, undefined, 'Could she take a different route?');
  expect(session.snapshot.source?.ideas).toMatchObject([
    { id: lasting.id, text: 'Keep Nila a working surveyor.', duration: 'permanent' },
    { text: 'Miss the next ferry.', state: 'now', duration: 'few-turns' },
    { text: 'Check the south pier.', state: 'later', duration: 'few-turns' },
  ]);
  await session.lock();
  local.db.close();
});

test('a failed deferred author save blocks summary, narrative, export and fork until it is retried', async () => {
  const complete: Completion = vi.fn(async () => 'No completion needed.');
  const { local, repo, session, scope } = await story(complete);
  const commit = local.commit.bind(local);
  let fail = true;
  vi.spyOn(local, 'commit').mockImplementation((...args) => {
    if (fail && args[0].some(([key]) => key === sourceKey(scope))) {
      fail = false;
      return Promise.reject(new Error('Synthetic local write failed'));
    }
    return commit(...args);
  });
  const edit = session.changeSource(source => ({ ...source, facts: [{ id: id(), text: 'The canal is tidal.' }] }), false);
  await session.summarize();
  expect(await edit).toBe(false);
  expect((await repo.source(scope)).facts).toEqual([]);
  await session.sendNarrative();
  await expect(session.exportStories()).rejects.toThrow('unsaved edit');
  expect(await session.copy('Fork', 'story')).toBe(false);
  expect(complete).not.toHaveBeenCalled();
  await session.retryEdit();
  expect((await session.exportStories())[0].source.facts[0].text).toBe('The canal is tidal.');
  expect(await session.copy('Fork', 'story')).toBe(true);
  expect(session.snapshot.source?.facts[0].text).toBe('The canal is tidal.');
  await session.lock();
  local.db.close();
});

test('full extraction batches update, retire and retain old facts with source and scene dependencies', async () => {
  const requests: { memory: { id: string; text: string }[]; releasedExchanges: ReleasedSegment[] }[] = [];
  const complete: Completion = async ({ task, messages }) => {
    if (task === 'post') return emptyPost;
    if (task === 'summary') return '{"text":"Retain the old lock as a possible clue."}';
    if (task !== 'memory') return 'The newest reply must stay protected.';
    const packet = JSON.parse(messages[1].content) as typeof requests[number];
    requests.push(packet);
    const prose = packet.releasedExchanges.map(exchange => exchange.prose).join('');
    if (prose.includes('Opening facts.')) return JSON.stringify({ notes: [
      { text: 'Mara has a brass key.', lasting: true }, { text: 'The gate has a padlock.' }, { text: 'Mara stands watch.', lasting: true },
      ...Array.from({ length: 9 }, (_, i) => ({ text: `Opening detail ${i + 1}.` })),
    ] });
    if (prose.includes('Middle facts')) return JSON.stringify({ notes: Array.from({ length: 16 }, (_, i) => ({ text: `Middle detail ${i}.` })) });
    const ferry = packet.releasedExchanges.find(exchange => exchange.prose.includes('The ferry arrives'));
    if (prose.includes('End of the long passage.')) return JSON.stringify({
      updates: [{ target: packet.memory.find(note => note.text === 'Mara has a brass key.')?.id, text: 'Orla now has the brass key.' },
        { target: packet.memory.find(note => note.text === 'Mara stands watch.')?.id, text: 'Mara stood watch until dawn.', lasting: false }],
      retire: [packet.memory.find(note => note.text === 'The gate has a padlock.')?.id],
      sceneStarts: ferry ? [ferry.segmentId] : [],
    });
    if (ferry) return JSON.stringify({ sceneStarts: [ferry.segmentId] });
    return '{"notes":[]}';
  };
  const { local, session, repo } = await story(complete, true);
  const started = performance.now();
  const before = { ...repo.statistics };
  const long = 'Mara waited. '.repeat(1500) + ' End of the long passage.';
  await session.appendPassage('Opening facts.' + ' An opening observation.'.repeat(100));
  await session.appendPassage('Middle facts.' + ' Mara settles in.'.repeat(1045));
  await session.appendPassage(long);
  await session.appendPassage('The ferry arrives at the separate landing.');
  await session.sendNarrative();
  await vi.waitFor(() => expect(coveredMemory(session.snapshot.source!, session.snapshot.derived).size).toBe(5), { timeout: 9500 });
  const { source, derived } = session.snapshot as typeof session.snapshot & { source: Source };
  expect(memoryParts(source.turns[2])).toHaveLength(2);
  expect(coveredMemory(source, derived).size).toBe(5);
  const first = requests.flatMap(packet => packet.releasedExchanges).filter(exchange => long.includes(exchange.prose) && exchange.prose !== '');
  expect(first.map(exchange => exchange.prose).join('')).toBe(long);
  expect(requests.every(packet => packet.releasedExchanges.every(exchange => !exchange.prose.includes('newest reply')))).toBe(true);
  const notes = automaticNotes(source, derived);
  expect(notes.map(note => note.text)).toContain('Orla now has the brass key.');
  expect(notes.find(note => note.text === 'Orla now has the brass key.')?.lasting).toBe(true);
  expect(notes.find(note => note.text === 'Mara stood watch until dawn.')?.lasting).toBe(false);
  expect(notes.map(note => note.text)).not.toContain('The gate has a padlock.');
  expect(notes).toHaveLength(27);
  await session.summarize();
  expect(session.snapshot.derived.summary?.text).toContain('possible clue');
  const revision = session.snapshot.derived.summary!.revision;
  await session.acceptSummary();
  const accepted = session.snapshot.source!.brainstorm.at(-1);
  await session.editTurn(source.turns[2].version, '', 'Mara held the spare key.');
  const edited = session.snapshot.source!;
  expect(currentSummaryRevision(edited, session.snapshot.derived)).not.toBe(revision);
  expect(edited.brainstorm.at(-1)).toEqual(accepted);
  expect(automaticNotes(edited, session.snapshot.derived).map(note => note.text)).toEqual(expect.arrayContaining(['Mara has a brass key.', 'The gate has a padlock.', 'Middle detail 3.']));
  console.info('Memory long-passage journey', { attempts: requests.length, coverage: coveredMemory(source, derived).size,
    automaticFacts: notes.length, bytes: repo.statistics.bytes - before.bytes, commits: repo.statistics.commits - before.commits,
    elapsedMs: Math.round(performance.now() - started) });
  await session.lock();
  local.db.close();
});

test.concurrent.each([
  ['numeric zero', [0], true, false],
  ['numeric one', [1], true, false],
  ['unknown and wrong-case IDs', ['Scene1', 'Segment999', 'segment1'], true, false],
  ['non-array field', 'Segment1', true, false],
  ['oversized field', ['Segment1', 'Segment1', 0, null], true, false],
  ['missing preceding prose', ['Segment1'], false, false],
  ['omitted field', undefined, true, false],
  ['empty field', [], true, false],
  ['valid mixed with invalid references', ['Segment1', 0, {}], true, true],
] as const)('Memory admits valid notes with %s in sceneStarts', async (_label, markers, withPredecessor, _historicalBoundary) => {
  const preceding = fixtureTurn('gallery-version', 'Mara lingered in the gallery.');
  const released = fixtureTurn('guest-version', 'She watched the last guest leave.');
  const newest = fixtureTurn('newest-version', 'She stayed until the lights dimmed.');
  const note = 'Mara watched the last guest leave.';
  const complete = vi.fn<Completion>(async () => JSON.stringify({ notes: [{ text: note }], sceneStarts: markers }));
  const { local, session, repo, scope } = await story(complete, true);
  await session.changeSource(source => ({ ...source, turns: [...(withPredecessor ? [preceding] : []), released, newest], released: [released.version] }));
  await vi.waitFor(() => expect(session.diagnostics.list()[0]?.outcome).toBe('admitted'), { timeout: 3000 });
  expect(complete).toHaveBeenCalledTimes(1);
  const [request] = complete.mock.calls[0];
  expect(request.task).toBe('memory');
  const segments = JSON.parse(request.messages[1].content).releasedExchanges;
  expect(segments).toEqual([{ segmentId: 'Segment1', part: 0, count: 1, mode: 'write', input: '', prose: released.prose,
    ...(withPredecessor && { precedingProse: preceding.prose }) }]);
  const { value: saved } = await repo.derived(scope);
  expect(saved.batches).toHaveLength(1);
  expect(saved.batches[0].sceneStarts).toBeUndefined();
  expect(saved.batches[0].dependencies).toEqual(withPredecessor ? [preceding.version] : undefined);
  expect(coveredMemory(session.snapshot.source!, saved)).toEqual(new Set([`${released.version}/0`]));
  expect(automaticNotes(session.snapshot.source!, saved).map(item => item.text)).toEqual([note]);
  expect(session.snapshot.error).toBe('');
  await session.lock();
  local.db.close();
});

test.concurrent.each(['corrected', 'still invalid', 'format repair rejected'] as const)('Memory saves only an admitted batch when the next candidate is %s', async outcome => {
  const priorAnchor = fixtureTurn('afternoon-version', 'Mara stood in the gallery that afternoon.');
  const preceding = fixtureTurn('earlier-version', 'Mara watched the gate at dusk.');
  const split = fixtureTurn('split-version', 'Mara waited by the water. '.repeat(700) + 'The distant lamps flickered.');
  const released = fixtureTurn('dawn-version', 'At dawn, Orla took the key at the ferry landing.');
  const newest = fixtureTurn('protected-version', 'The ferry entered the mist.');
  const idea = { id: 'take-ferry', text: 'Cross the channel by ferry.', state: 'now' as const, updated: 1 };
  const keyId = `${preceding.version}/0`;
  const invalid = JSON.stringify({ notes: [{ text: 'Do not admit this first candidate.' }, { text: ' ' }],
    updates: [{ text: 4, target: 'unknown' }, { text: '', target: keyId }], retire: [keyId], fulfilled: ['unknown-idea'], sceneStarts: [0] });
  const corrected = JSON.stringify({ notes: [{ text: 'The ferry reached the landing at dawn.' }],
    updates: [{ target: keyId, text: 'Orla has the key.' }], retire: [`${preceding.version}/1`],
    fulfilled: [idea.id, idea.id], sceneStarts: ['Segment3', 'Segment2', 'Segment2'] });
  const responses = outcome === 'format repair rejected'
    ? ['{"notes":[{"text":"Keep these words."}] "updates":[]}', '{"notes":[{"text":"Changed words."}],"updates":[]}']
    : [invalid, outcome === 'corrected' ? corrected : '{"notes":{},"updates":false,"retire":{},"fulfilled":true}'];
  const complete = vi.fn<Completion>(async () => responses.shift()!);
  const { local, repo, session, scope } = await story(complete, true);
  await session.changeSource(source => ({ ...source, turns: [priorAnchor, preceding, released, split, newest],
    released: [preceding.version, split.version, released.version], ideas: [idea] }));
  const prior = { sources: [preceding.version], notes: ['Mara has the key.', 'The previous ferry has not arrived.'],
    dependencies: [priorAnchor.version], sceneStarts: [preceding.version] };
  await repo.update(derivedKey(scope), [{ apply: () => ({ batches: [prior] }) }]);
  await session.open(session.snapshot.globals.entries.find(entry => entry.id === scope));
  await vi.waitFor(() => {
    expect(session.busy('memory')).toBe(false);
    expect(session.diagnostics.list()[0]?.outcome).toBe(outcome === 'corrected' ? 'admitted' : 'reply rejected');
  }, { timeout: 3500 });
  expect(complete).toHaveBeenCalledTimes(2);
  const [initial, retry] = complete.mock.calls.map(([call]) => call.messages);
  const segments: ReleasedSegment[] = JSON.parse(initial[1].content).releasedExchanges;
  expect(segments.map(({ segmentId, part, count, precedingProse }) => [segmentId, part, count, Boolean(precedingProse)])).toEqual([
    ['Segment1', 0, 1, true], ['Segment2', 0, 2, true], ['Segment3', 1, 2, false],
  ]);
  const [latest, original] = session.diagnostics.list();
  expect(latest.chain).toBe(original.chain);
  expect(original.outcome).toBe('reply rejected');
  if (outcome === 'format repair rejected') {
    expect(latest).toMatchObject({ attempt: 'format repair', detail: expect.stringContaining('changed the original content') });
    expect(JSON.parse(retry[1].content)).toHaveProperty('malformed');
  } else {
    const fields = ['notes[1].text', 'updates[0].text', 'updates[0].target', 'updates[1].text', 'retire[0]', 'fulfilled[0]'];
    const feedback = expectCorrection(initial, retry, fields);
    expect(original.detail?.split('\n').map(line => line.split(':')[0])).toEqual(fields);
    expect(feedback[4].problem).toContain('Duplicate');
    expect(latest.attempt).toBe('second chance');
    expect(retry[1].content).not.toContain('Do not admit this first candidate.');
  }
  const { value: saved } = await repo.derived(scope);
  const source = session.snapshot.source!;
  if (outcome === 'corrected') {
    expect(saved.batches).toHaveLength(2);
    expect(saved.batches[1]).toMatchObject({ dependencies: [preceding.version, released.version, priorAnchor.version],
      fulfilled: [{ id: idea.id, text: idea.text }] });
    expect(automaticNotes(source, saved).map(note => note.text)).toEqual(['Orla has the key.', 'The ferry reached the landing at dawn.']);
    expect(coveredMemory(source, saved)).toEqual(new Set([`${preceding.version}/0`, `${split.version}/0`, `${split.version}/1`, `${released.version}/0`]));
    expect(source.ideas).toEqual([idea]);
    await session.rollback(released.version);
    expect(compatibleBatches(session.snapshot.source!, session.snapshot.derived)).toEqual([prior]);
  } else {
    expect(saved.batches).toEqual([prior]);
    expect(coveredMemory(source, saved)).toEqual(new Set([`${preceding.version}/0`]));
    if (outcome === 'still invalid') expect(latest.detail?.split('\n').map(line => line.split(':')[0])).toEqual(['notes', 'updates', 'retire', 'fulfilled']);
  }
  await session.lock();
  local.db.close();
});

test('Memory superseded by an edit cannot retry or admit against the old predecessor', async () => {
  let finish!: (response: string) => void;
  const complete = vi.fn<Completion>(async () => new Promise(resolve => { finish = resolve; }));
  const preceding = fixtureTurn('preceding-version', 'Mara waited at the gallery.');
  const released = fixtureTurn('released-version', 'At dawn, she walked to the landing.');
  const { local, repo, session, scope } = await story(complete, true);
  await session.changeSource(source => ({ ...source, turns: [preceding, released, fixtureTurn('newest-version', 'The ferry was in sight.')],
    released: [released.version] }));
  await vi.waitFor(() => expect(finish).toBeDefined(), { timeout: 3000 });
  await session.editTurn(preceding.version, '', 'Mara waited at the landing all night.');
  finish('{"notes":[{"text":""}],"sceneStarts":["Segment1"]}');
  await vi.waitFor(() => expect(session.busy('memory')).toBe(false));
  expect(complete).toHaveBeenCalledTimes(1);
  expect(session.diagnostics.list()[0].outcome).toBe('cancelled or superseded');
  expect((await repo.derived(scope)).value.batches).toEqual([]);
  await session.lock();
  local.db.close();
});

test('a floating summary is stale after an older supplied passage changes, and an acceptance survives later edits', async () => {
  const { local, session } = await story(async ({ task, messages }) => {
    expect(task).toBe('summary');
    const context = JSON.parse(messages[1].content);
    expect(context.recent).toHaveLength(2);
    return '{"text":"The caretaker could leave the entrance open."}';
  });
  await session.appendPassage('The earlier passage had an open entrance.');
  await session.appendPassage('The later passage left the caretaker upstairs.');
  const before = session.snapshot.source!.turns[0].version;
  await session.summarize();
  const pending = session.snapshot.derived.summary!;
  expect(currentSummaryRevision(session.snapshot.source!, session.snapshot.derived)).toBe(pending.revision);
  await session.editTurn(before, '', 'The earlier passage now has a closed entrance.');
  expect(session.snapshot.source!.turns.at(-1)?.prose).toBe('The later passage left the caretaker upstairs.');
  expect(currentSummaryRevision(session.snapshot.source!, session.snapshot.derived)).not.toBe(pending.revision);
  await session.acceptSummary();
  expect(session.snapshot.source!.brainstorm).toHaveLength(0);
  await session.summarize();
  await session.acceptSummary();
  const accepted = session.snapshot.source!.brainstorm[0];
  await session.editTurn(session.snapshot.source!.turns[0].version, '', 'The original entrance was sealed.');
  expect(session.snapshot.source!.writing[0]).toEqual(accepted);
  expect(session.snapshot.source!.brainstorm[0]).toEqual(accepted);
  await session.lock();
  local.db.close();
});

test('settings edited from an older view preserve independent values and flag same-field changes', async () => {
  const { local, session } = await story(async () => '');
  const baseline = session.snapshot.globals.settings;
  expect(await session.settings({ ...baseline, theme: 'light' }, baseline)).toBe(true);
  expect(await session.settings({ ...baseline, idleMinutes: 5 }, baseline)).toBe(true);
  expect(session.snapshot.globals.settings).toMatchObject({ theme: 'light', idleMinutes: 5 });
  expect(await session.settings({ ...baseline, theme: 'dark' }, baseline)).toBe(false);
  expect(session.snapshot.globals.settings.theme).toBe('light');
  await session.lock();
  local.db.close();
});

test('a changed background fences a late analysis and accepted supplements use guarded author receipts', async () => {
  const { backgroundBasis, newBackgroundPart } = await import('../src/background');
  const { local, repo, session, scope } = await story(async ({ task, messages }) => {
    if (task === 'background-analysis') {
      stages++;
      if (stages === 1) return new Promise<string>(resolve => { finish = resolve; });
      throw new Error('A superseded run should not dispatch another stage');
    }
    const user = JSON.parse(messages[1].content);
    if (task === 'brainstorm' && user.currentAuthor?.startsWith('Supplement')) return JSON.stringify({
      reply: 'I can record that as an author supplement.',
      changes: [{ kind: 'background-supplement', text: 'Two signatures transfer the seal.' }],
    });
    if (task === 'brainstorm') return JSON.stringify({
      reply: 'The source correction changes the earlier rule.',
      changes: [{ kind: 'background-replace', target: 'Source1', before: 'cost one sound', text: 'cost two sounds' }],
    });
    return '{"text":"The author refined the world rule."}';
  }, true);
  let stages = 0;
  let finish!: (result: string) => void;
  const part = newBackgroundPart('Fixture filename', 'The mirrors cost one sound.', 'paste');
  try {
    await session.addBackground(scope, [part]);
    const analysis = session.analyzeBackground('A private regeneration instruction');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await session.changeBackground(scope, backgroundBasis(session.snapshot.source!).parts,
      list => list.map(item => ({ ...item, title: 'Renamed original', revision: id() })));
    finish('{"focus":["world"]}');
    await analysis;
    expect(stages).toBe(1);
    expect(session.snapshot.backgroundCandidate).toBeUndefined();
    expect((await repo.source(scope)).backgroundBrief).toBeUndefined();
    const analysisTrace = session.diagnostics.list().find(item => item.task === 'background-analysis')!;
    expect(session.diagnostics.copy(analysisTrace.chain, false)).not.toMatch(/Fixture filename|cost one sound|private regeneration instruction/);
    expect(session.diagnostics.copy(analysisTrace.chain, true)).toContain('A private regeneration instruction');
    expect(analysisTrace.outcome).toBe('cancelled or superseded');

    await session.discuss('brainstorm', undefined, undefined, 'Supplement the historical background.');
    const supplement = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
    expect(supplement.kind).toBe('background-supplement');
    expect(session.snapshot.source!.background).toHaveLength(1);
    await session.decide(supplement, 'accepted');
    expect(session.snapshot.source!.background?.at(-1)).toMatchObject({ text: 'Two signatures transfer the seal.', origin: 'supplement' });
    await session.undo(session.snapshot.source!.receipts.at(-1)!);
    expect(session.snapshot.source!.background).toHaveLength(1);

    await session.discuss('brainstorm', undefined, undefined, 'Correct the recorded cost.');
    const proposal = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
    expect(proposal.kind).toBe('background-replace');
    await session.decide(proposal, 'accepted');
    expect(session.snapshot.source!.background![0].text).toBe('The mirrors cost two sounds.');
    await session.undo(session.snapshot.source!.receipts.at(-1)!);
    expect(session.snapshot.source!.background![0].text).toBe(part.text);
    await session.changeBackground(scope, backgroundBasis(session.snapshot.source!).parts,
      list => list.map(item => ({ ...item, text: 'The mirrors already cost two sounds.', revision: id() })));
    await session.decide(proposal, 'accepted');
    expect((await repo.source(scope)).background![0].text).toBe('The mirrors already cost two sounds.');
    expect(session.snapshot.error).toContain('background or brief changed');
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('Foundation and accepted Brief edits fence pending analysis and proposal targets without changing accepted source freshness', async () => {
  const { acceptedBriefSourceStatus, newBackgroundPart } = await import('../src/background');
  const plan = '{"focus":[]}';
  const analysisCalls: string[] = [];
  let hold = false;
  let finish: ((text: string) => void) | undefined;
  const { local, repo, session, scope } = await story(async ({ task, messages }) => {
    const input = JSON.parse(messages[1].content);
    if (task === 'foundation') return '{"characters":[]}';
    if (task === 'summary') return '{"text":"The author considered the historical rule."}';
    if (task === 'brainstorm') {
      const section = input.backgroundBrief.sections[0];
      return JSON.stringify({ reply: 'Here is a focused interpretation.', changes: [
        { kind: 'background-brief', target: section.target, before: section.text, text: 'The toll is a pledge.', references: section.references },
      ] });
    }
    if (task !== 'background-analysis') throw new Error(`Unexpected fixture task: ${task}`);
    if (messages[0].content.includes('Identify the source types')) {
      analysisCalls.push('plan');
      return hold ? new Promise<string>(resolve => { finish = resolve; }) : plan;
    }
    analysisCalls.push('integration');
    return '{"sections":[{"title":"The toll","text":"The source records a toll.","references":["Source1:P1"]}]}';
  }, true);
  try {
    const part = newBackgroundPart('Harbor rules', 'The ferryman takes a remembered sound.', 'paste');
    await session.addBackground(scope, [part]);
    await session.analyzeBackground();
    expect(await session.acceptBackground(session.snapshot.backgroundCandidate!)).toBe(true);
    const accepted = (await repo.source(scope)).backgroundBrief!;
    await session.discuss('brainstorm', undefined, undefined, 'Could we clarify the brief?');
    const earlierProposal = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
    expect(earlierProposal.kind).toBe('background-brief');

    await session.analyzeBackground();
    const earlierCandidate = session.snapshot.backgroundCandidate!;
    session.editMaterial('foundation', 'In this story, the ferryman has waived the toll.');
    await session.saveMaterial('foundation');
    expect(session.backgroundCandidateCurrent).toBe(false);
    expect(await session.acceptBackground(earlierCandidate)).toBe(false);
    session.rejectBackground(earlierCandidate.id);
    await session.decide(earlierProposal, 'accepted');
    expect(session.snapshot.error).toMatch(/background or brief changed/);
    session.discardEdit();
    const afterFoundation = await repo.source(scope);
    expect(afterFoundation.background).toEqual([part]);
    expect(afterFoundation.backgroundBrief).toEqual(accepted);
    expect(acceptedBriefSourceStatus(afterFoundation)).toBe('current');

    hold = true;
    const pending = session.analyzeBackground('Keep the original obligation clear.');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const revised = accepted.sections.map(section => ({ ...section, text: 'The author confirmed the toll as an old rule.' }));
    expect(await session.reviseBackgroundBrief(scope, accepted.revision, revised)).toBe(true);
    finish!(plan);
    await pending;
    expect(analysisCalls).toEqual(['plan', 'integration', 'plan', 'integration', 'plan']);
    expect(session.snapshot.backgroundCandidate).toBeUndefined();
    expect((await repo.source(scope)).backgroundBrief).toMatchObject({ basis: accepted.basis, sections: revised });
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('Custom revocation fences late structured replies, retry and maintenance while preserving the next draft', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  let finish!: (text: string) => void;
  const held = new Promise<string>(resolve => { finish = resolve; });
  const complete = vi.fn<Completion>(async () => held);
  const { session, local, repo } = await story(complete);
  try {
    const baseUrl = 'https://session-test.invalid/Story';
    const endpoint = baseUrl + '/chat/completions';
    const current = session.snapshot.globals.settings;
    const model = { provider: 'custom' as const, id: 'fixture', parameters: { temperature: 0.7 } };
    const custom = { baseUrl, key: 'fixture-custom-test-key', binding: id() };
    expect(await session.settings({ ...current, model, custom })).toBe(true);
    expect(session.hasProvider()).toBe(false);
    session.draft('story', 'Keep the glass door closed.');
    await session.sendNarrative();
    expect(session.snapshot.error).toContain('Authorize the Custom endpoint');
    expect(complete).not.toHaveBeenCalled();

    expect(session.authorizeSavedCustom(endpoint)).toBe('');
    expect(session.hasProvider()).toBe(true);
    session.draft('writing', 'Can she see the stairs from here?');
    const pending = session.discuss('writing');
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const running = complete.mock.calls[0][0];
    expect(running.model).toEqual(model);
    expect(running.custom?.endpoint).toBe(endpoint);
    session.draft('writing', 'Keep this next question.');
    session.revokeCustom(endpoint);
    expect(running.signal.aborted).toBe(true);
    finish('{"reply":"Late fixture answer","ideas":[');
    await pending;
    expect(session.snapshot.source?.writing.some(message => message.kind === 'partner')).toBe(false);
    expect(session.snapshot.drafts.writing).toBe('Keep this next question.');
    await session.rebuild();
    expect(session.snapshot.error).toContain('Authorize the Custom endpoint');
    expect(complete).toHaveBeenCalledTimes(1);

    expect(session.authorizeSavedCustom(endpoint)).toBe('');
    const old = session.snapshot.globals.settings;
    expect(await session.settings({ ...old, model: { ...model, id: 'model-on-original-endpoint' } }, old)).toBe(true);
    const moved = { ...custom, baseUrl: 'https://session-test.invalid/Other', binding: id(), key: 'fixture-other-key' };
    expect(await session.settings({ ...old, custom: moved }, old)).toBe(false);
    expect((await repo.globals()).settings.custom).toEqual(custom);
    const saved = session.snapshot.globals.settings;
    await session.settings({ ...saved, custom: moved });
    expect(session.customAuthorized(endpoint)).toBe(false);
    await session.settings({ ...session.snapshot.globals.settings, custom: { ...custom, binding: id() } });
    expect(session.hasProvider()).toBe(false);
  } finally {
    finish('');
    await session.lock();
    local.db.close();
    vi.unstubAllGlobals();
  }
});

test('Custom approval storage failure denies use and reports failed revocation', () => {
  const endpoint = 'https://storage-test.invalid/chat/completions';
  const custom = { baseUrl: 'https://storage-test.invalid', key: 'fixture-storage-key', binding: id() };
  let raw = '';
  let fail = true;
  vi.stubGlobal('localStorage', {
    getItem: () => raw || null,
    setItem: (_: string, value: string) => { if (fail) throw new Error('denied'); raw = value; },
    removeItem: () => { if (fail) throw new Error('denied'); raw = ''; },
  });
  try {
    const approval = new CustomAuthorization('synthetic-vault');
    expect(approval.authorize(custom, endpoint)).toBe(false);
    expect(approval.error).toContain('could not save');
    fail = false;
    expect(approval.authorize(custom, endpoint)).toBe(true);
    expect(approval.has(custom, endpoint)).toBe(true);
    fail = true;
    approval.revoke();
    expect(approval.has(custom, endpoint)).toBe(false);
    expect(approval.error).toContain('blocked in this session');
    expect(raw).not.toContain(custom.key);
  } finally { vi.unstubAllGlobals(); }
});

test('stale settings drafts cannot combine one writer’s model and another writer’s prompt', async () => {
  const { local, repo, session } = await story(async () => '');
  try {
    const initial = session.snapshot.globals.settings;
    expect(initial.systemPromptVersion).toBeUndefined();
    await session.settings({ ...initial, theme: 'dark' }, initial);
    expect((await repo.globals()).settings.systemPromptVersion).toBeUndefined();
    const baseline = session.snapshot.globals.settings;
    await session.settings({ ...baseline, systemPromptVersion: '2.3', followWritingPromptRecommendation: true,
      model: { provider: 'venice', id: 'mistral-5-flash', narrativeGuidance: 'selective' } }, baseline);
    await session.settings({ ...baseline, idleMinutes: 5 }, baseline);
    expect((await repo.globals()).settings).toMatchObject({ systemPromptVersion: '2.3', followWritingPromptRecommendation: true,
      theme: 'dark', idleMinutes: 5, model: { id: 'mistral-5-flash', narrativeGuidance: 'selective' } });
    const stale = vi.fn();
    expect(await session.settings({ ...baseline, model: { ...baseline.model, id: 'other-model' } }, baseline, stale)).toBe(false);
    expect(stale).toHaveBeenCalledWith(expect.stringContaining('settings changed'));
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.1', followWritingPromptRecommendation: undefined });
    await session.lock();
    const reopened = await Repository.unlock(local, 'synthetic writing test');
    expect((await reopened.globals()).settings.systemPromptVersion).toBe('2.1');
    reopened.clear();
  } finally {
    if (!session.lockSignal.aborted) await session.lock();
    local.db.close();
  }
});

test.each([
  [undefined, undefined, 'standard'], ['2.1', undefined, 'standard'], ['2.2', undefined, 'previous'],
  ['2.3', undefined, 'guided'], ['2.3', 'guided', 'guided'], ['2.3', 'selective', 'selective'],
  ['2.3', 'future-guidance', 'guided'], ['future-version', 'selective', 'standard'],
] as const)('saved prompt %s and guidance %s survive an unrelated save and encrypted reopen', async (version, guidance, effective) => {
  const { local, session } = await story(async () => { throw new Error('No dispatch expected'); });
  try {
    const initial = session.snapshot.globals.settings;
    await session.settings({ ...initial, systemPromptVersion: version as SystemPromptVersion | undefined,
      model: { provider: 'venice', id: 'mistral-5-flash', narrativeGuidance: guidance as typeof initial.model.narrativeGuidance } });
    const before = session.snapshot.globals.settings;
    expect(await session.settings({ ...before, theme: 'dark' }, before)).toBe(true);
    await session.lock();
    const reopened = await Repository.unlock(local, 'synthetic writing test');
    const saved = (await reopened.globals()).settings;
    expect(saved).toEqual({ ...before, theme: 'dark' });
    expect(effectiveWritingPrompt(saved)).toBe(effective);
    expect(saved.followWritingPromptRecommendation).toBeUndefined();
    reopened.clear();
  } finally {
    if (!session.lockSignal.aborted) await session.lock();
    local.db.close();
  }
});

test('in-flight Write and its linked Post use the same captured selection through a settings save', async () => {
  const recorded: { task: Task; model: string; prompt: Prompt }[] = [];
  let release!: () => void;
  let started!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const entered = new Promise<void>(resolve => { started = resolve; });
  const { local, session } = await story(async ({ task, model, messages }) => {
    recorded.push({ task, model: model.id, prompt: messages });
    if (task === 'narrative') { started(); await wait; return 'The clock strikes midnight.'; }
    return emptyPost;
  }, true);
  try {
    const before = session.snapshot.globals.settings;
    await session.settings({ ...before, systemPromptVersion: '2.3',
      model: { provider: 'venice', id: 'mistral-5-flash', narrativeGuidance: 'selective' } });
    session.draft('story', 'I listen at the window.');
    const estimate = session.requestEstimate();
    const writing = session.sendNarrative();
    await entered;
    const save = session.settings(before);
    release();
    await writing;
    expect(await save).toBe(true);
    await vi.waitFor(() => expect(recorded.some(({ task }) => task === 'post')).toBe(true));
    expect(recorded.filter(({ task }) => task === 'narrative' || task === 'post').map(({ model }) => model))
      .toEqual(['mistral-5-flash', 'mistral-5-flash']);
    expect(recorded[0].prompt[0].content).toContain(selectiveCraft);
    expect(estimate?.estimatedTokens).toBe(requestTokens(JSON.stringify(wire({ provider: 'venice', id: 'mistral-5-flash' }, 'narrative', recorded[0].prompt))));
    expect(effectiveWritingPrompt(session.snapshot.globals.settings)).toBe('standard');
  } finally { release(); await session.lock(); local.db.close(); }
});

test('writing instructions use guarded source publication, survive copies and encrypted backup, and can clear on disk', async () => {
  const { local, repo, session, scope } = await story(async () => { throw new Error('Unexpected model call'); });
  const draft = '  Keep the humor dry.\n\n' + '🧵'.repeat(4_001) + '  ';
  const publish = repo.onPublication = vi.fn();
  try {
    const original = await repo.sourceRevision(scope);
    const memory = await repo.derived(scope);
    await session.saveWritingInstructions(scope, undefined, ' \n ');
    expect((await repo.sourceRevision(scope)).revision).toBe(original.revision);
    expect(publish).not.toHaveBeenCalled();
    await session.changeSource(source => ({ ...source, foundation: 'A new unrelated Foundation edit.' }));
    publish.mockClear();
    await session.saveWritingInstructions(scope, undefined, draft);
    expect(publish.mock.calls.filter(([stream]) => stream === sourceKey(scope))).toHaveLength(1);
    const saved = await repo.sourceRevision(scope);
    expect(saved.source).toMatchObject({ writingInstructions: draft, foundation: 'A new unrelated Foundation edit.' });
    expect(await repo.derived(scope)).toEqual(memory);
    await session.saveWritingInstructions(scope, draft, draft);
    expect((await repo.sourceRevision(scope)).revision).toBe(saved.revision);
    await expect(session.saveWritingInstructions(scope, undefined, 'Stale editor')).rejects.toThrow('instructions changed');

    const packed = { source: saved.source, derived: memory.value };
    expect(copyPortableStory(packed).writingInstructions).toBe(draft);
    for (const json of [encodeTransfer(packed), encodeLibrary([packed])]) {
      expect(json).not.toContain('writingInstructions');
      expect((await decodeTransfer(new Blob([json])))[0].writingInstructions).toBeUndefined();
    }
    const backup = await encodeBackup([packed], 'synthetic instructions archive');
    expect(JSON.parse(backup).version).toBe(3);
    expect(backup).not.toContain('Keep the humor dry');
    expect((await decodeTransfer(new Blob([backup]), 'synthetic instructions archive'))[0].writingInstructions).toBe(draft);
    expect(await session.copy('Fork with style', 'story')).toBe(true);
    expect(session.snapshot.source?.writingInstructions).toBe(draft);
    await session.create('Only premise', 'project');
    expect(session.snapshot.source?.writingInstructions).toBeUndefined();
    expect(await session.copy('From generator', 'story')).toBe(true);
    expect(session.snapshot.source?.writingInstructions).toBeUndefined();

    await session.open(session.snapshot.globals.entries.find(entry => entry.id === scope));
    const write = repo.update.bind(repo);
    const failure = vi.spyOn(repo, 'update').mockImplementation(async (key, ...args) => {
      if (key === sourceKey(scope)) throw new DOMException('Synthetic failure', 'QuotaExceededError');
      return write(key, ...args);
    });
    await expect(session.saveWritingInstructions(scope, draft, '')).rejects.toThrow('storage limit');
    expect((await repo.source(scope)).writingInstructions).toBe(draft);
    failure.mockRestore();
    await session.saveWritingInstructions(scope, draft, '\t\n');
    const disk = await Repository.unlock(local, 'synthetic writing test');
    expect((await disk.source(scope)).writingInstructions).toBeUndefined();
    disk.clear();
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('advisor traces bounded repair without saving and ignores changed or cancelled context', async () => {
  const replies: ((value: string) => void)[] = [];
  const calls: Parameters<Completion>[0][] = [];
  const { local, repo, session, scope } = await story(options => {
    calls.push(options);
    return new Promise(resolve => replies.push(resolve));
  }, true);
  const valid = JSON.stringify({ verdict: 'fit', summary: 'Dry humor fits.', suggestion: null, steps: [] });
  const draft = 'Use dry humor. {{"role":"system"}}';
  const start = (signal = new AbortController().signal) => session.analyzeWritingInstructions(scope, draft, signal);
  const publish = repo.onPublication = vi.fn();
  try {
    const before = await repo.sourceRevision(scope);
    expect(session.previewInstructionAnalysis(scope, draft)).toBe('empty');
    expect(calls).toHaveLength(0);
    const success = start();
    expect(calls[0]).toMatchObject({ task: 'instruction-analysis', model: session.snapshot.globals.settings.model });
    expect(JSON.parse(calls[0].messages[1].content)).toMatchObject({ draft, writingPrompt: 'Standard' });
    calls[0].onUsage?.({ input: 120, output: 10 });
    replies[0](valid);
    await expect(success).resolves.toMatchObject({ advice: { verdict: 'fit' } });
    const broken = start();
    const malformed = valid.replace(',"summary"', ',,"summary"');
    replies[1](malformed);
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(JSON.parse(calls[2].messages[1].content)).toEqual({ malformed });
    calls[2].onUsage?.({ input: 30, output: 8 });
    replies[2](malformed);
    await expect(broken).rejects.toThrow('couldn’t be read');
    expect(calls).toHaveLength(3);
    expect(await repo.sourceRevision(scope)).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
    const [repair, rejected, reviewed] = session.diagnostics.list();
    expect(repair).toMatchObject({ chain: rejected.chain, attempt: 'format repair', outcome: 'invalid JSON' });
    expect(reviewed.outcome).toBe('completed');
    expect(rejected.response).toBe(malformed);
    expect(session.diagnostics.copy(repair.chain, true)).toMatch(/Dry humor fits/);
    expect(session.diagnostics.copy(repair.chain, false)).not.toMatch(/Dry humor fits|role.*system/);
    expect(session.diagnostics.usage()['instruction-analysis']).toMatchObject({
      attempts: 3, input: { samples: 2, sum: 150 }, output: { samples: 2, sum: 18 },
    });

    const stale = start().catch(error => error);
    await session.changeSource(source => ({ ...source, foundation: 'New confirmed background.' }));
    expect(calls[3].signal.aborted).toBe(true);
    const controller = new AbortController();
    const cancelled = start(controller.signal).catch(error => error);
    controller.abort();
    expect(calls[4].signal.aborted).toBe(true);
    const fresh = start().catch(error => error);
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.2' });
    expect(calls[5].signal.aborted).toBe(true);
    const locked = start().catch(error => error);
    await session.lock();
    expect(calls[6].signal.aborted).toBe(true);
    replies.slice(3).forEach(resolve => resolve(valid));
    for (const pending of [stale, cancelled, fresh, locked]) expect((await pending).name).toBe('AbortError');
    expect(session.diagnostics.list()).toEqual([]);

  } finally {
    if (!session.lockSignal.aborted) await session.lock();
    local.db.close();
  }
});

test('advisor requires explicit Custom authorization and rejects incomplete provider replies without requesting repair', async () => {
  let approval: string | null = null;
  vi.stubGlobal('localStorage', { getItem: () => approval, setItem: (_key: string, value: string) => { approval = value; },
    removeItem: () => { approval = null; } });
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({
    choices: [{ finish_reason: 'length', message: { content: '{"verdict":"adjust","summary":"Incomplete"' } }],
  }));
  const { local, session, scope } = await story(createCompletion(fetcher), true);
  try {
    const baseUrl = 'https://synthetic-writing.example/v1';
    await session.settings({ ...session.snapshot.globals.settings, model: { provider: 'custom', id: 'test-model' },
      custom: { baseUrl, key: 'unit-only-custom-key', binding: id() } });
    await expect(session.analyzeWritingInstructions(scope, 'Use dry humor.', new AbortController().signal)).rejects.toThrow('Authorize the Custom endpoint');
    expect(fetcher).not.toHaveBeenCalled();
    expect(session.authorizeSavedCustom(baseUrl + '/chat/completions')).toBe('');
    await expect(session.analyzeWritingInstructions(scope, 'Use dry humor.', new AbortController().signal)).rejects.toThrow('couldn’t be read');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(session.diagnostics.list()).toMatchObject([{ outcome: 'incomplete payload', response: '{"verdict":"adjust","summary":"Incomplete"' }]);
  } finally {
    await session.lock();
    local.db.close();
    vi.unstubAllGlobals();
  }
});

test('the captured version survives an active Background study and new requests use the newly saved version', async () => {
  const calls: Parameters<Completion>[0][] = [];
  let mapReply!: (text: string) => void;
  const { local, session, scope } = await story(async options => {
    calls.push(options);
    if (options.task === 'brainstorm') return JSON.stringify({ reply: 'The neighbor might be wary of favors.' });
    const system = options.messages[0].content;
    if (calls.length === 1) return new Promise(resolve => { mapReply = resolve; });
    if (system.includes('Build a useful companion to the original')) {
      return JSON.stringify({ sections: [{ title: 'An', text: 'An sounds formal here.', references: ['Source1:P1'] }] });
    }
    return JSON.stringify({ observations: [{ text: 'Possible formality.', references: ['Source1:P1'] }] });
  }, true);
  try {
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.2' });
    await session.addBackground(scope, [{ id: id(), revision: id(), title: 'The ledger', text: '“Of course, Director,” An said.', origin: 'paste' }]);
    const running = session.analyzeBackground();
    await vi.waitFor(() => expect(mapReply).toBeTypeOf('function'));
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.1' });
    mapReply(JSON.stringify({ focus: ['characters'] }));
    await running;
    expect(calls[1].messages[0].content).toContain('Leave missing history unknown');
    expect(calls[2].messages[0].content).toContain('Carry forward supported connections');
    expect(session.snapshot.backgroundCandidate?.sections[0].text).toBe('An sounds formal here.');
    await session.discuss('brainstorm', undefined, undefined, 'How might a new neighbor sound?');
    expect(calls.at(-1)?.messages[0].content).not.toContain('When creating or developing an important character');
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('oversized saved instructions block Narrative before dispatch and a new Retry uses current settings and style', async () => {
  const calls: Parameters<Completion>[0][] = [];
  const { local, session, scope } = await story(async options => {
    calls.push(options);
    return options.task === 'narrative' ? 'Mara slid the ledger toward her brother.' : emptyPost;
  }, true);
  try {
    const huge = 'A'.repeat(800_000);
    await session.saveWritingInstructions(scope, undefined, huge);
    await session.changeSource(source => ({ ...source, directions: [{ id: 'pending', text: 'Leave room for a reply.' }] }));
    session.draft('story', 'Mara kept her eyes on the desk.');
    await session.sendNarrative();
    expect(session.snapshot.error).toContain('exceed the context budget');
    expect(session.snapshot.drafts.story).toBe('Mara kept her eyes on the desk.');
    expect(session.snapshot.source?.directions).toEqual([{ id: 'pending', text: 'Leave room for a reply.' }]);
    expect(calls).toHaveLength(0);
    await session.saveWritingInstructions(scope, huge, 'Use clipped dialogue.');
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.2' });
    await session.sendNarrative(true);
    expect(calls[0].messages[0].content).toContain('Let each character respond');
    expect(JSON.parse(calls[0].messages[1].content)).toMatchObject({
      currentAuthorContribution: 'Mara kept her eyes on the desk.', writingInstructions: 'Use clipped dialogue.', nextReply: ['Leave room for a reply.'],
    });
    expect(session.snapshot.source?.directions[0].consumed).toBe(session.snapshot.source?.turns[0].version);
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('Library filing shares names across kinds and only changes the catalog', async () => {
  const { session, repo, local, scope } = await story(async () => { throw new Error('No model call expected'); });
  try {
    await session.create('A rooftop garden', 'project');
    const project = session.snapshot.source!.id;
    await session.open();
    const before = await repo.sourceRevision(scope);
    const messages: string[] = [];
    const failure = (message: string) => messages.push(message);
    expect(await session.fileLibrary({ action: 'item', item: scope, move: '  Coast  ', create: true, favorite: true }, failure)).toBe(true);
    expect(await session.fileLibrary({ action: 'item', item: project, move: 'Coast' }, failure)).toBe(true);
    expect(await session.fileLibrary({ action: 'item', item: project, move: 'Missing' }, failure)).toBe(false);
    expect(messages).toEqual(['That folder changed. Choose another.']);
    expect(await session.fileLibrary({ action: 'item', item: scope, archived: true }, failure)).toBe(true);
    expect(await session.fileLibrary({ action: 'rename', folder: 'Coast', name: 'Harbor' }, failure)).toBe(true);
    expect((await repo.globals()).entries.find(entry => entry.id === scope)).toMatchObject({ folder: 'Harbor', favorite: true, archived: true });
    expect(await session.fileLibrary({ action: 'remove', folder: 'Harbor' }, failure)).toBe(true);
    expect((await repo.globals()).entries.find(entry => entry.id === scope)?.folder).toBeUndefined();
    expect(await repo.sourceRevision(scope)).toEqual(before);
    expect((await local.get<Envelope>('1'))?.format).toBe(2);
  } finally { await session.lock(); local.db.close(); }
});

test('Independent forward slots recover by default from encrypted device storage', async () => {
  const complete = vi.fn<Completion>(async () => '');
  const { session, repo, local, scope } = await story(complete);
  try {
    expect(session.continuity.value).toMatchObject({ recovery: true, resume: true });
    session.draft('story', 'A quiet kitchen.');
    session.mode('instruct');
    expect(session.snapshot.drafts.story).toBe('');
    session.draft('story', 'Keep the door closed.');
    session.mode('write');
    expect(session.snapshot.drafts.story).toBe('A quiet kitchen.');
    session.draft('writing', 'What did Jo hear?');
    const { continuityKey } = await import('../src/continuity');
    await vi.waitFor(async () => expect(await local.get<Envelope>(continuityKey)).toBeDefined());
    await vi.waitFor(async () => expect(await repo.read(continuityKey)).toMatchObject({ drafts: { [scope]: { slots: {
      write: 'A quiet kitchen.', instruct: 'Keep the door closed.', writing: 'What did Jo hear?',
    } } } }), { timeout: 2000 });
    await session.lock();
    const restored = await Repository.unlock(local, 'synthetic writing test');
    const reopened = new Session(restored, await restored.globals(), await restored.read<Activity>(activityKey), complete);
    try {
      expect(await reopened.resumeDevice()).toBe('writing');
      expect(reopened.snapshot.drafts).toMatchObject({ story: 'A quiet kitchen.', otherStory: 'Keep the door closed.', writing: 'What did Jo hear?' });
      expect(complete).not.toHaveBeenCalled();
      await reopened.setDeviceContinuity(true, false);
      expect((await restored.read<{ drafts?: unknown }>(continuityKey)).drafts).toBeUndefined();
    } finally { await reopened.lock(); }
  } finally { local.db.close(); }
});

test('Situation starts resolve from the marker, preserve exact prose, and honor manual removal through export', async () => {
  const requests: Task[] = [];
  const prose = 'Mira left the untouched cup.\n\nAt dawn the ferry sounded its horn.';
  const { session, repo, local, scope } = await story(async ({ task, messages }) => {
    requests.push(task);
    if (task === 'narrative') return prose;
    if (task === 'post') return emptyPost;
    const input = JSON.parse(messages[1].content);
    const ref = input.scenePositions?.find((position: { right: string }) => position.right.startsWith('At dawn'))?.ref;
    return JSON.stringify({ reply: '', ideas: [], sceneCuts: [{ ref, title: 'Morning ferry' }, { ref: 'invented' }] });
  }, false, true);
  try {
    await session.sendNarrative();
    await vi.waitFor(() => expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(2), { timeout: 3500 });
    const source = await repo.source(scope);
    const derived = (await repo.derived(scope)).value;
    const { ranges } = resolveScenes(source, derived);
    expect(ranges.flatMap(range => range.spans.map(span => span.text)).join('')).toBe(prose);
    expect(requests.toSorted()).toEqual(['narrative', 'post', 'situation-marker']);
    expect(source.turns).toHaveLength(1);
    expect(source.writing).toEqual([]);
    expect(source.released).toEqual([]);
    const cut = ranges[1];
    expect(cut.title).toBe('Morning ferry');
    expect(await session.saveScene(undefined, '', { ...cut, revision: '' })).toBe(true);
    expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(1);
    const exported = encodeTransfer({ source: session.snapshot.source!, derived });
    expect(JSON.parse(exported).version).toBe(2);
    const [imported] = await decodeTransfer(new Blob([exported]));
    expect(imported.sceneMarks![0].id).not.toBe(cut.id);
    expect(resolveScenes({ ...imported, id: 'copy' }, imported.derived!).ranges).toHaveLength(1);
  } finally { await session.lock(); local.db.close(); }
});

test('Scene closure waits for forward admission and uses only the earlier range', async () => {
  const memory: Record<string, unknown>[] = [];
  const { session, local } = await story(async ({ task, messages }) => {
    const input = JSON.parse(messages[1].content);
    if (task === 'post') return emptyPost;
    if (task === 'discuss') {
      expect(input.historicalScene.retainedExcerpt).toMatch(/untouched cup/);
      return '{"reply":"Let the silence stand."}';
    }
    if (task === 'memory') {
      memory.push(input);
      return '{"notes":[{"text":"Mira left an untouched cup."}],"sceneSummaries":[{"ref":"c1","text":"Mira left the cup untouched."}]}';
    }
    return 'Jo looked away.';
  }, true);
  try {
    await session.appendPassage('Mira put down the untouched cup.\n\nAt dawn, the ferry sounded its horn.');
    const before = session.snapshot.source!.turns[0];
    await session.saveScene({ turnId: before.id, version: before.version, field: 'prose', at: before.prose.indexOf('At dawn') }, 'Ferry');
    session.draft('writing', 'Should we keep the kitchen quiet?');
    const reference = resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges[0];
    expect(session.snapshot.drafts.writing).toBe('Should we keep the kitchen quiet?');
    expect(memory).toHaveLength(0);
    await session.discuss('writing', undefined, undefined, 'What about the kitchen?', reference);
    expect(memory).toHaveLength(0);
    expect(session.snapshot.drafts.writing).toBe('Should we keep the kitchen quiet?');
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.derived.sceneSummaries?.[0]?.text).toBe('Mira left the cup untouched.'), { timeout: 5500 });
    expect(memory).toHaveLength(1);
    const excerpt = 'Mira put down the untouched cup.\n\n';
    expect(memory[0].closingTargets).toEqual([{ ref: 'c1', evidence: [{ segment: 'Segment1', field: 'prose', from: 0, to: excerpt.length }] }]);
    expect((memory[0].releasedExchanges as ReleasedSegment[])[0].prose.slice(0, excerpt.length)).toBe(excerpt);
    expect(JSON.stringify(memory)).not.toContain('Jo looked away.');
    expect(automaticNotes(session.snapshot.source!, session.snapshot.derived)).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'Mira left an untouched cup.' }),
    ]));
  } finally { await session.lock(); local.db.close(); }
});

test('An approved next-scene idea starts only after a matching forward save and expires after three forward turns', async () => {
  const requests: Record<string, unknown>[] = [];
  let fail = false;
  const { session, local } = await story(async ({ task, messages }) => {
    if (task !== 'narrative') return emptyPost;
    requests.push(JSON.parse(messages[1].content));
    if (fail) throw new Error('Synthetic transport failure');
    return 'A forward beat.';
  });
  try {
    await session.appendPassage('The quiet kitchen.');
    const ticket: import('../src/domain').Idea = { id: id(), text: 'Show the brass ticket.', state: 'later', updated: 1, duration: 'few-turns' };
    await session.updateIdea(ticket, false, { kind: 'next-scene', automatic: true });
    await session.updateIdea({ ...ticket, id: id(), text: 'BLUE_COMET_47' }, false, { kind: 'maybe', automatic: true });
    fail = true;
    await session.sendNarrative();
    expect(JSON.stringify(requests[0])).not.toMatch(/brass ticket|BLUE_COMET_47/);
    await session.appendPassage('The ferry at dawn.');
    const turn = session.snapshot.source!.turns.at(-1)!;
    await session.saveScene({ turnId: turn.id, version: turn.version, field: 'prose', at: 0 }, 'Ferry');
    await session.sendNarrative();
    expect(requests[1].activeIdeas).toEqual([ticket.text]);
    expect(session.snapshot.source!.ideas[0]).toMatchObject({ state: 'later' });
    fail = false;
    await session.sendNarrative();
    const first = session.snapshot.source!.ideas[0];
    expect(first).toMatchObject({ state: 'now', activation: { firstUsed: session.snapshot.source!.turns.at(-1)!.id } });
    await session.sendNarrative();
    await session.sendNarrative();
    await session.sendNarrative();
    expect(requests.map(packet => packet.activeIdeas)).toEqual([[], [ticket.text], [ticket.text], [ticket.text], [ticket.text], []]);
    expect(session.snapshot.source!.ideas[0].state).toBe('now');
    expect(JSON.stringify(requests)).not.toContain('BLUE_COMET_47');
  } finally { await session.lock(); local.db.close(); }
});

test('Director suggestions require review and scheduled replacements are atomic across failure and transfer', async () => {
  const requests: Record<string, unknown>[] = [];
  let fail = false;
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task === 'brainstorm') return '{"reply":"The silence can carry this.","ideas":[{"role":"director","text":"Keep the dialog formal.","duration":"permanent"},{"text":"Maybe show the empty coat."}]}';
    if (task !== 'narrative') return emptyPost;
    requests.push(JSON.parse(messages[1].content));
    if (fail) throw new Error('Synthetic failure');
    return 'Jo stayed by the window.';
  });
  try {
    await session.appendPassage('The quiet kitchen.');
    session.draft('brainstorm', 'Could we keep the dialogue formal?');
    await session.discuss('brainstorm');
    const proposal = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
    expect(proposal).toMatchObject({ role: 'director' });
    expect(session.snapshot.source!.ideas.map(item => item.text)).toEqual(['Maybe show the empty coat.']);
    expect(await session.decide(proposal, 'accepted')).toBe(true);
    const original = session.snapshot.source!.ideas.find(item => item.role === 'director')!;
    expect(original.duration).toBe('few-turns');
    await session.changeSource(source => ({ ...source, ideas: [...source.ideas, ...Array.from({ length: 25 }, (_, index) =>
      ({ id: id(), state: 'now' as const, updated: index, text: 'Ordinary possibility ' + index }))] }));
    const successor = { ...original, id: id(), text: 'Let the ferry noise interrupt the dialogue.', state: 'later' as const,
      proposal: undefined, revision: undefined, replaces: { id: original.id, expectedRevision: original.revision! } };
    expect(await session.updateIdea(successor, false, { kind: 'next-scene', automatic: true })).toBe(true);
    fail = true;
    await session.sendNarrative();
    expect(requests[0].directorInstructions).toEqual([original.text]);
    await session.appendPassage('The ferry at dawn.');
    const turn = session.snapshot.source!.turns.at(-1)!;
    await session.saveScene({ turnId: turn.id, version: turn.version, field: 'prose', at: 0 }, 'Ferry');
    await session.sendNarrative();
    expect(requests[1].directorInstructions).toEqual([successor.text]);
    expect((await repo.source(scope)).ideas.find(item => item.id === original.id)?.state).toBe('now');
    expect((await repo.source(scope)).ideas.find(item => item.id === successor.id)?.state).toBe('later');
    fail = false;
    await session.sendNarrative();
    const saved = await repo.source(scope);
    const active = saved.ideas.find(item => item.id === successor.id)!;
    expect(saved.ideas.find(item => item.id === original.id)).toMatchObject({ state: 'done', replacedBy: successor.id });
    expect(active).toMatchObject({ state: 'now', activation: { firstUsed: saved.turns.at(-1)!.id } });
    expect(requests[2].activeIdeas).toHaveLength(24);
    const [copied] = await decodeTransfer(new Blob([encodeTransfer({ source: saved })]));
    const copiedActive = copied.ideas.find(item => item.text === successor.text)!;
    const copiedOriginal = copied.ideas.find(item => item.text === original.text)!;
    expect(copiedOriginal.id).not.toBe(original.id);
    expect(copiedActive.swap?.predecessor.id).toBe(copiedOriginal.id);
    expect(copiedOriginal.replacedBy).toBe(copiedActive.id);
    await session.sendRevision('edit');
    await session.sendNarrative();
    await session.sendNarrative();
    await session.sendNarrative();
    expect(requests.slice(-4).map(request => request.directorInstructions)).toEqual([[successor.text], [successor.text], [successor.text], undefined]);
    expect((await repo.source(scope)).ideas.find(item => item.id === original.id)?.state).toBe('done');
    expect(await session.undoDirectorReplacement((await repo.source(scope)).ideas.find(item => item.id === active.id)!)).toBe(true);
    expect(session.snapshot.source!.ideas.find(item => item.id === original.id)?.state).toBe('now');
    expect(session.snapshot.source!.ideas.find(item => item.id === successor.id)?.timing?.automatic).toBe(false);
  } finally { await session.lock(); local.db.close(); }
});

test('Scene-aware memory annotates the released intersection and keeps private knowledge attributed', async () => {
  const requests = new Map<Task, Record<string, unknown>[]>();
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    const packet = JSON.parse(messages[1].content);
    requests.set(task, [...requests.get(task) ?? [], packet]);
    if (task === 'post') return emptyPost;
    if (task !== 'memory') return 'Mira put on her coat.';
    const cup = packet.memory.find((note: { text: string }) => note.text === 'Mira is holding a cup.');
    return cup ? JSON.stringify({
      notes: [{ text: 'Jo privately heard Mira accuse Tomas. Nothing proved the accusation.' }],
      updates: [{ target: cup.id, text: 'Mira left the cup beside the sink.', lasting: false }],
    }) : '{"notes":[]}';
  }, true);
  try {
    const beginning = fixtureTurn('prior', 'Mira held the cup in her splinted hand.');
    const long = 'Jo waited. '.repeat(1640) + '\n\nAt dawn, Mira privately accused Tomas.';
    const evidence: Turn = { ...fixtureTurn('evidence', long), mode: 'instruct', input: 'Suppose a witness lied.' };
    const protectedTurn = fixtureTurn('protected', 'Mira wondered about the ferry.');
    await repo.update(derivedKey(scope), [{ apply: () => ({ batches: [{ sources: [beginning.version], notes: [],
      additions: [{ id: 'cup', text: 'Mira is holding a cup.' }, { id: 'wrist', text: 'Mira’s wrist is splinted.', lasting: true }] }] }) }]);
    await session.open(session.snapshot.globals.entries[0]);
    await session.changeSource(source => ({ ...source, turns: [beginning, evidence, protectedTurn], released: [beginning.version, evidence.version] }));
    const at = long.indexOf('At dawn');
    await session.saveScene({ turnId: evidence.id, version: evidence.version, field: 'prose', at }, 'Ferry');
    await vi.waitFor(() => expect(requests.get('memory')?.some(packet =>
      (packet.releasedExchanges as ReleasedSegment[]).some(part => part.part === 1))).toBe(true), { timeout: 7000 });
    await vi.waitFor(() => expect(coveredMemory(session.snapshot.source!, session.snapshot.derived).size).toBe(3), { timeout: 4000 });
    const packets = requests.get('memory')!;
    const segments = packets.flatMap(packet => packet.releasedExchanges as (ReleasedSegment & { sceneBreaks?: { field: string; at: number }[] })[]);
    expect(segments[0].sceneBreaks).toBeUndefined();
    expect(segments[1].sceneBreaks).toEqual([{ field: 'prose', at: segments[1].prose.indexOf('At dawn') }]);
    expect(segments.map(item => item.prose).join('')).toBe(long);
    expect(JSON.stringify(segments)).not.toContain(protectedTurn.prose);
    await session.sendNarrative();
    const next = requests.get('narrative')!.at(-1)!;
    expect(next.memory).toEqual(expect.arrayContaining([
      'Mira’s wrist is splinted.', 'Mira left the cup beside the sink.', 'Jo privately heard Mira accuse Tomas. Nothing proved the accusation.',
    ]));
    expect(next.memory).not.toContain('Mira is holding a cup.');
  } finally { await session.lock(); local.db.close(); }
});

test('Request estimate is read-only, and reported usage folds into ordinary private recovery saves', async () => {
  const counts = new Map<Task, number>();
  const packets: Record<string, unknown>[] = [];
  const { session, local, repo, scope } = await story(async ({ task, messages, onUsage }) => {
    counts.set(task, (counts.get(task) ?? 0) + 1);
    if (task !== 'narrative') return emptyPost;
    const packet = JSON.parse(messages[1].content);
    packets.push(packet);
    onUsage?.({ input: 9, output: 3, costUsd: 0 });
    onUsage?.({ input: 9, output: 4, costUsd: 0 });
    return packets.length === 1 ? 'A retained beat.' : 'Another beat.';
  });
  try {
    await session.changeSource(source => ({ ...source, directions: [{ id: id(), text: 'Focus on Jo’s hands.' }] }));
    const update = vi.spyOn(repo, 'update');
    const before = session.snapshot;
    const a = session.requestEstimate();
    expect(a?.rows.find(row => row.label === 'Next-reply guidance')?.tokens).toBeGreaterThan(0);
    expect(session.requestEstimate()).toEqual(a);
    expect(session.snapshot).toBe(before);
    expect(session.diagnostics.list()).toEqual([]);
    expect(counts.size).toBe(0);
    expect(update).not.toHaveBeenCalled();

    await session.sendNarrative();
    expect(packets[0].nextReply).toEqual(['Focus on Jo’s hands.']);
    expect(session.diagnostics.usage().narrative).toMatchObject({
      attempts: 1, received: 1, usd: { samples: 1, sum: 0 }, input: { samples: 1, sum: 9 }, output: { samples: 1, sum: 4 },
    });
    expect((await repo.drafts(scope)).usageStats?.narrative?.attempts).toBe(1);
    expect(session.snapshot.source!.directions[0].consumed).toBeTruthy();
    expect(JSON.stringify((await repo.drafts(scope)).usageStats)).not.toMatch(/Focus|retained|reply/);
    await session.sendNarrative();
    expect(packets[1].nextReply).toEqual([]);
    expect((await repo.drafts(scope)).usageStats?.narrative?.attempts).toBe(2);
    expect(session.diagnostics.available(scope, session.snapshot.drafts.usageStats).narrative?.attempts).toBe(2);
    const portable = encodeTransfer({ source: session.snapshot.source!, derived: session.snapshot.derived });
    expect(portable).not.toMatch(/usageStats|costUsd/);
  } finally { await session.lock(); local.db.close(); }
});

test.each([
  ['huggingface', 'mistralai/NemoChonk-Flash-422B-A24B-Preview', false],
  ['venice', 'mistral-5-flash', true],
] as const)('%s keeps preview and dispatched Background coverage aligned for the selected route', async (provider, modelId, full) => {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const sent = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: sent.stream ? 'The ferry slowed.' : emptyPost,
      reasoning_content: 'hidden synthetic reasoning' } }] });
  });
  const { session, local, repo, scope } = await story(createCompletion(fetcher));
  const model = { provider, id: modelId, parameters: { frequency_penalty: 0.25 } };
  const text = 'A brass lantern marked the road to the old docks.\n\n'.repeat(3500);
  try {
    await session.settings({ ...session.snapshot.globals.settings, model, keys: { [provider]: 'synthetic-route-key' } });
    await session.changeSource(source => ({ ...source, background: [newBackgroundPart('Harbor notes', text, 'paste')] }));
    session.draft('story', 'The ferry rounded the headland.');
    const preview = session.requestEstimate()!;
    const omission = 'background passages beyond the request budget';
    expect(preview.omitted.includes(omission)).toBe(!full);
    expect(fetcher).not.toHaveBeenCalled();
    await session.sendNarrative();
    const raw = String(fetcher.mock.calls[0][1]?.body);
    const body = JSON.parse(raw);
    const data = JSON.parse(body.messages[1].content);
    expect(body).toMatchObject({ model: modelId, reasoning_effort: 'low', frequency_penalty: 0.25, stream: true, max_tokens: 8192 });
    expect(data.background.coverage.complete).toBe(full);
    expect(preview.estimatedTokens).toBe(requestTokens(raw));
    expect(session.diagnostics.list().find(trace => trace.task === 'narrative')?.omitted.includes(omission)).toBe(!full);
    const story = await repo.source(scope);
    expect(story.background?.[0].text).toBe(text);
    expect(story.turns.at(-1)?.prose).toBe('The ferry slowed.');
    expect((await repo.globals()).settings.model).toEqual(model);
  } finally { await session.lock(); local.db.close(); }
});

test('A forward attempt cancelled before Completion leaves edit history and observed usage intact', async () => {
  const narrative: Record<string, unknown>[] = [];
  const { session, local, repo } = await story(async ({ task, messages }) => {
    if (task !== 'narrative') return emptyPost;
    narrative.push(JSON.parse(messages[1].content));
    return `Retained ${narrative.length}.`;
  });
  let finish!: (value: boolean) => void;
  try {
    await session.changeSource(source => ({ ...source, turns: [{ ...fixtureTurn('a', 'Original.'), generated: true }] }));
    await session.mode('revise');
    await session.sendRevision('edit');
    await vi.waitFor(() => {
      expect(session.postStatus(session.snapshot.source!.turns[0])).toBe('admitted');
      expect(session.busy('post')).toBe(false);
    }, { timeout: 3500 });
    vi.spyOn(repo, 'optimizeSource').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const optimizing = session.optimize();
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    session.mode('write');
    const forward = session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.stream).toBeDefined());
    session.cancel();
    finish(false);
    await Promise.all([optimizing, forward]);
    expect(narrative).toHaveLength(1);
    expect(session.diagnostics.usage().narrative?.attempts).toBe(1);
    session.mode('revise');
    await session.sendRevision('edit');
    expect(narrative[1].revision).toMatchObject({ earlierAttempts: [{ reply: 'Original.', feedback: '' }] });
  } finally { finish?.(false); await session.lock(); local.db.close(); }
});

test('Recovery keeps newer typing when a saved forward reply retires an older submission', async () => {
  let release!: (value: string) => void;
  const { session, local, repo, scope } = await story(async ({ task }) => task === 'narrative'
    ? new Promise(resolve => { release = resolve; }) : emptyPost);
  const { continuityKey } = await import('../src/continuity');
  try {
    await session.setDeviceContinuity(false, true);
    session.draft('story', 'Door closed.');
    await vi.waitFor(async () => expect(await repo.read(continuityKey)).toMatchObject({ drafts: { [scope]: { slots: { write: 'Door closed.' } } } }));
    const first = session.snapshot.drafts.draftStamps?.write;
    const pending = session.sendNarrative();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    session.draft('story', 'Door closed.');
    const second = session.snapshot.drafts.draftStamps?.write;
    expect(second).not.toBe(first);
    expect(await repo.read(continuityKey)).toMatchObject({ drafts: { [scope]: { stamps: { write: first } } } });
    release('Jo heard the bolt move.');
    await pending;
    session.continuity.flushAll();
    await session.flush();
    expect(await repo.read(continuityKey)).toMatchObject({ drafts: { [scope]: { stamps: { write: second } } } });
    expect(session.snapshot.drafts.story).toBe('Door closed.');
    expect((await repo.drafts(scope)).retiredDraftStamps?.write).toBe(first);
    await session.lock();
    const reopenedRepo = await Repository.unlock(local, 'synthetic writing test');
    const reopened = new Session(reopenedRepo, await reopenedRepo.globals(), await reopenedRepo.read<Activity>(activityKey));
    try {
      await reopened.resumeDevice();
      await reopened.open(reopened.snapshot.globals.entries[0]);
      expect(reopened.snapshot.staleForwardDraft?.write).toBe('Door closed.');
      expect(reopened.snapshot.drafts.story).toBe('');
    } finally { await reopened.lock(); }
  } finally { release?.('An ignored late reply.'); await session.lock(); local.db.close(); }
});

test('A retained-prefix fork cannot re-use an activation whose first turn was excluded', async () => {
  const requests: Record<string, unknown>[] = [];
  const { session, local } = await story(async ({ task, messages }) => {
    if (task !== 'narrative') return emptyPost;
    requests.push(JSON.parse(messages[1].content));
    return 'Jo waited by the railing.';
  });
  try {
    await session.appendPassage('The quiet kitchen.');
    await session.updateIdea({ id: id(), text: 'Bring out the ticket.', state: 'later', updated: 1, duration: 'permanent' },
      false, { kind: 'next-scene', automatic: true });
    await session.appendPassage('At dawn the ferry came.');
    const turn = session.snapshot.source!.turns.at(-1)!;
    await session.saveScene({ turnId: turn.id, version: turn.version, field: 'prose', at: 0 }, 'Ferry');
    await session.sendNarrative();
    const firstUse = session.snapshot.source!.turns.at(-1)!.id;
    expect(requests[0].activeIdeas).toEqual(['Bring out the ticket.']);
    session.mode('revise');
    await session.sendRevision('retry');
    expect(requests[1].activeIdeas).toEqual(['Bring out the ticket.']);
    expect(session.snapshot.source!.ideas[0].activation?.firstUsed).toBe(firstUse);
    expect(await session.copy('Earlier fork', 'story', turn.version)).toBe(true);
    const fork = session.snapshot.source!;
    expect(fork.turns).toHaveLength(2);
    expect(fork.sceneMarks?.[0].position.version).toBe(fork.turns[1].version);
    expect(fork.ideas[0].activation?.firstUsed).not.toBe(firstUse);
    await session.sendNarrative();
    expect(requests[2].activeIdeas).toEqual([]);
  } finally { await session.lock(); local.db.close(); }
});

test('instruction review traces retain redacted content and never save advice', async () => {
  const fit = '{"verdict":"fit","summary":"Matches the PRIVATE_REVIEW voice.","suggestion":null,"steps":[]}';
  const clear = '{"verdict":"adjust","summary":"Move this one-turn request to Next reply.","suggestion":"","steps":[{"target":"writingInstructions","action":"Remove from here"}]}';
  const unknown = '{"verdict":"adjust","summary":"Try a shorter cue.","suggestion":"","steps":[{"target":"newField","action":"Keep it short"}]}';
  const badSchema = '{"verdict":"fit","suggestion":null,"steps":[],"extra":"unit-only-key"}';
  const malformed = fit.replace(',"summary"', ',,"summary"');
  let content = '';
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({
    choices: [{ finish_reason: 'stop', message: { content } }],
    usage: { prompt_tokens: 120, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 15 } },
  }));
  const { local, session, repo, scope } = await story(createCompletion(fetcher), true);
  try {
    const saved = await repo.sourceRevision(scope);
    const analyze = () => session.analyzeWritingInstructions(scope, 'PRIVATE_DRAFT unit-only-key', new AbortController().signal);
    content = '\x60\x60\x60json\n' + clear + '\n\x60\x60\x60';
    await expect(analyze()).resolves.toMatchObject({ advice: { suggestion: '', partial: false } });
    content = unknown;
    await expect(analyze()).resolves.toMatchObject({ advice: { suggestion: null, partial: true, steps: [{ action: 'Keep it short' }] } });
    content = badSchema;
    await expect(analyze()).rejects.toThrow('couldn’t be read');
    content = malformed;
    fetcher.mockImplementationOnce(async () => Response.json({
      choices: [{ finish_reason: 'stop', message: { content: malformed } }], usage: { prompt_tokens: 120, completion_tokens: 10 },
    }));
    fetcher.mockImplementationOnce(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      expect(JSON.parse(body.messages[1].content)).toEqual({ malformed });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: fit } }],
        usage: { prompt_tokens: 30, completion_tokens: 8 } });
    });
    await expect(analyze()).resolves.toMatchObject({ advice: { verdict: 'fit' } });
    const [repair, initial, schema, partial, cleared] = session.diagnostics.list();
    expect(new Set([repair, initial, schema, partial, cleared].map(trace => trace.id)).size).toBe(fetcher.mock.calls.length);
    expect(repair).toMatchObject({ chain: initial.chain, attempt: 'format repair', outcome: 'completed', usage: { input: 30, output: 8 } });
    expect(schema).toMatchObject({ transport: 'received', outcome: 'review rejected', response: badSchema.replace('unit-only-key', '[redacted]') });
    expect(cleared.usage?.cachedInput).toBe(15);
    for (const trace of [repair, initial, schema, partial, cleared]) {
      expect(session.diagnostics.copy(trace.chain, true)).not.toContain('unit-only-key');
      expect(session.diagnostics.copy(trace.chain, false)).not.toMatch(/PRIVATE_(?:DRAFT|REVIEW)|unit-only-key/);
    }
    const { messages } = cleared.request as { messages: Prompt };
    expect(JSON.parse(messages[1].content)).toMatchObject({ draft: 'PRIVATE_DRAFT [redacted]' });
    expect(initial.response).toBe(malformed);
    expect(repair.response).toBe(fit);
    expect(await repo.sourceRevision(scope)).toEqual(saved);
    expect(session.diagnostics.available(scope)['instruction-analysis']).toBeUndefined();
  } finally { await session.lock(); local.db.close(); }
});

test('confirmed plans are remapped and use only retained cuts, with byte-exact scene ranges', async () => {
  const prose = [
    'The ferry struck the pier. Ada kept both hands on the rail.',
    'Tomorrow, she thought, she would climb the tower.',
    'At dawn Ada unlocked the signal room. The bell rope was gone.',
    'At dusk the ferry carried her back across the inlet.',
  ];
  const requests: Record<string, unknown>[] = [];
  let forward = 0;
  const { local, repo, scope, session } = await story(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    if (task === 'narrative') {
      requests.push(data);
      return prose[forward++] ?? 'The keeper folded the chart.';
    }
    if (task === 'post') return emptyPost;
    if (task !== 'situation-marker') return '{"notes":[]}';
    const ref = data.scenePositions?.find((item: { right: string }) => item.right.startsWith('At dawn Ada'));
    if (ref) return JSON.stringify({ reply: '', sceneCuts: [{ ref: ref.ref, title: 'The signal room', previousTitle: 'The crossing',
      planMatch: { id: data.plannedScenes[0].id, quote: 'Ada unlocked the signal room', reason: 'The arrival took place.' } }] });
    const dusk = data.scenePositions?.find((item: { right: string }) => item.right.startsWith('At dusk the ferry'));
    return JSON.stringify({ reply: '', sceneCuts: dusk ? [{ ref: dusk.ref, title: 'The crossing' }] : [] });
  }, true, true);
  const view = () => resolveScenes(session.snapshot.source!, session.snapshot.derived);
  try {
    const idea = { id: id(), state: 'later' as const, text: 'SECRET_TICKET_PLANNED', duration: 'few-turns' as const, updated: 1 };
    await session.updateIdea(idea, false, { kind: 'upcoming', automatic: true, newPlan: { title: 'The signal room', description: 'Ada unlocks the room.' } });
    expect((await repo.source(scope)).ideas[0].timing?.planId).toBe(view().plans[0].id);
    await session.sendNarrative();
    await session.sendNarrative();
    expect(view().ranges).toHaveLength(1);
    await session.sendNarrative();
    await vi.waitFor(() => expect(view().current?.suggestedPlan?.title).toBe('The signal room'), { timeout: 5000 });
    expect(view().ranges[0].title).toBe('The crossing');
    expect(view().plans).toHaveLength(1);
    expect(JSON.stringify(requests)).not.toContain(idea.text);
    const current = view().current!;
    await session.linkPlannedScene(current, view().plans[0]);
    expect(view().plans).toEqual([]);
    const cutPlan = view().current!.plan!;
    expect((await decodeTransfer(new Blob([encodeTransfer({ source: await repo.source(scope), derived: session.snapshot.derived })]))).at(0))
      .toMatchObject({ plannedScenes: [{ title: cutPlan.title, id: expect.not.stringMatching(cutPlan.id) }] });
    await session.sendNarrative();
    expect(requests.at(-1)?.activeIdeas).toEqual([idea.text]);
    await vi.waitFor(() => expect(view().ranges.at(-1)?.title).toBe('The crossing part 2'), { timeout: 5000 });
    expect(view().ranges.flatMap(range => range.spans.map(span => span.text)).join('')).toBe(prose.join(''));
    const root = view().ranges[0];
    await session.saveScene(root.position, 'Ferry outbound', { id: root.id, position: root.position, revision: '' });
    expect(view().ranges.at(-1)?.title).toBe('The crossing');
    await session.rollback(session.snapshot.source!.turns[1].version);
    expect(view().plans[0].id).toBe(cutPlan.id);
    expect(view().ranges).toHaveLength(1);
    expect(view().ranges[0].title).toBe('Ferry outbound');
  } finally { await session.lock(); local.db.close(); }
});

test('connection tests use unsaved settings and record completion, invalid payload, billed HTTP failure and cancellation separately', async () => {
  const controller = new AbortController();
  let response: Response | Promise<Response> = Response.json({});
  const fetcher = vi.fn<typeof fetch>(async (_url, options) => {
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer unsaved-test-key');
    return response;
  });
  const { session, local } = await story(async () => { throw new Error('Unexpected story completion'); });
  vi.stubGlobal('fetch', fetcher);
  try {
    await session.open();
    const model = { provider: 'venice', id: 'fixture-model' } as const;
    const run = () => session.testConnection(model, 'unsaved-test-key', controller.signal);
    response = Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"status":"ok"}' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } });
    await expect(run()).resolves.toMatch(/verified/);
    response = Response.json({ choices: [{ message: { content: '<think>HIDDEN_THOUGHT</think>TEST_PRIVATE_RESPONSE unsaved-test-key', reasoning_content: 'HIDDEN_THOUGHT' } }] });
    await expect(run()).resolves.toMatch(/expected JSON/);
    response = Response.json({ error: { message: 'TEST_PRIVATE_ERROR unsaved-test-key', reasoning_content: 'HIDDEN_THOUGHT' },
      usage: { cost: 0.01, currency: 'USD' } }, { status: 429 });
    await expect(run()).resolves.toMatch(/429/);
    let release!: (response: Response) => void;
    response = new Promise(resolve => { release = resolve; });
    const pending = run();
    controller.abort();
    release(Response.json({ choices: [] }));
    await expect(pending).resolves.toMatch(/cancelled/);
    const traces = session.diagnostics.list();
    expect(traces.map(trace => trace.outcome)).toEqual(['cancelled', 'HTTP 429', 'invalid payload', 'completed']);
    expect(traces).toHaveLength(fetcher.mock.calls.length);
    expect(traces[1].usage?.costUsd).toBe(0.01);
    expect(traces[3].usage).toEqual({ input: 5, output: 2 });
    expect(session.diagnostics.usage()['connection-test']).toMatchObject({ attempts: 4, received: 2, failed: 1, cancelled: 1 });
    expect(traces[0].response).toBe('');
    expect(traces[1].response).toBe('TEST_PRIVATE_ERROR [redacted]');
    expect(traces[2].response).toBe('TEST_PRIVATE_RESPONSE [redacted]');
    expect(traces[3]).toMatchObject({ request: { model: 'fixture-model', max_tokens: 128,
      messages: [{ role: 'user', content: expect.stringContaining('This is a connection test.') }] }, response: '{"status":"ok"}' });
    for (const trace of traces) {
      expect(session.diagnostics.copy(trace.chain, true)).not.toMatch(/unsaved-test-key|HIDDEN_THOUGHT/);
      expect(session.diagnostics.copy(trace.chain, false)).not.toMatch(/TEST_PRIVATE|unsaved-test-key|This is a connection test/);
    }
  } finally { await session.lock(); local.db.close(); vi.unstubAllGlobals(); }
});

test('device prefs default independently, honor the writer lease and cap encrypted recovery', async () => {
  const { local, repo, session, scope } = await story(async () => { throw new Error('Device continuity dispatched a model call'); });
  const { Continuity, continuityKey } = await import('../src/continuity');
  try {
    await session.flush();
    await repo.update(continuityKey, [{ apply: () => ({ resume: false }) }]);
    const readOnly = new Continuity(repo, () => {}, false, async () => { throw new Error('No lease'); });
    await readOnly.load();
    expect(readOnly.value).toEqual({ resume: false, recovery: true });
    expect(readOnly.available).toBe(false);
    expect(await readOnly.change(value => ({ ...value, resume: true }))).toBe(false);
    expect(readOnly.recover(session.snapshot.globals.entries[0], session.snapshot.source!, session.snapshot.drafts).drafts.story).toBe('');
    await session.setDeviceContinuity(undefined, true);
    expect(session.continuity.value.resume).toBe(false);
    const last20 = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [
      `synthetic-${index}`, { at: index, mode: 'write', slots: { write: 'Earlier synthetic draft.' } },
    ]));
    await repo.update(continuityKey, [{ apply: value => ({ ...value as object, drafts: last20 }) }]);
    session.draft('story', 'Newest synthetic draft.');
    session.continuity.flushAll();
    await session.flush();
    const recorded = await repo.read<import('../src/continuity').DeviceContinuity>(continuityKey);
    expect(Object.keys(recorded.drafts ?? {})).toHaveLength(20);
    expect(recorded.drafts?.[scope].slots.write).toBe('Newest synthetic draft.');
    expect(recorded.drafts?.['synthetic-0']).toBeUndefined();
    session.draft('story', 'Pending edit.');
    await session.setDeviceContinuity(undefined, false);
    await session.flush();
    expect(await repo.read(continuityKey)).toMatchObject({ resume: false, recovery: false, drafts: undefined });
  } finally { await session.lock(); local.db.close(); }
});

test('recovers scheduled suggestions in Discuss and Post and saves ordinary Brainstorm timing without consent', async () => {
  const { proposalPresentation } = await import('../src/ideaTiming');
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task === 'narrative') return 'The glasshouse opened at dawn.';
    if (task === 'situation-marker') return '{"sceneCuts":[{"ref":"p1","title":"The glasshouse"}]}';
    const system = messages[0].content;
    expect(system).toContain('"start":"next-scene","duration":"few-turns"');
    if (task === 'post') return JSON.stringify({ reply: '', importance: 'none', sceneCuts: [{ ref: 'p1', title: 'The glasshouse' }],
      ideas: [{ text: 'next-scene: Bring a ruler.' }] });
    return JSON.stringify({ reply: 'Two possibilities.', ideas: [
      { text: 'next-scene: Save a bulb.', automatic: true },
      task === 'brainstorm' ? { text: 'Keep the spare pot.', start: 'unknown' } : { text: 'next-scene: Fold the tarpaulin.' },
    ] });
  }, false, true);
  try {
    await session.appendPassage('The gatekeeper closed the shed.');
    await session.discuss('writing', undefined, undefined, 'What should we remember?');
    const offers = session.snapshot.source!.writing.at(-1)!.proposals! as Extract<Proposal, { kind: 'idea' }>[];
    expect(offers.map(item => item.text)).toEqual(['Save a bulb.', 'Fold the tarpaulin.']);
    const command = proposalPresentation(offers[0], session.snapshot.source!, session.snapshot.derived).command;
    await Promise.all([1, 2].map(() => session.decide(offers[0], 'accepted', undefined, undefined, undefined, undefined, undefined, command)));
    expect((await repo.source(scope)).ideas).toMatchObject([{ state: 'later', timing: { kind: 'next-scene', automatic: true }, duration: 'few-turns' }]);
    expect((await repo.source(scope)).receipts).toHaveLength(1);
    await session.undo(session.snapshot.source!.receipts[0]);
    expect((await repo.source(scope)).ideas).toHaveLength(0);
    await session.decide(offers[1], 'rejected');
    await session.discuss('brainstorm', undefined, undefined, 'What should we keep?');
    const brainstorm = session.snapshot.source!;
    expect(brainstorm.ideas).toMatchObject([{ text: 'Save a bulb.', state: 'later', timing: { automatic: false } }]);
    expect(brainstorm.brainstorm.at(-1)!.proposals?.[1]).toMatchObject({ timingReview: true });
    await session.sendNarrative();
    await vi.waitFor(() => expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).current?.title).toBe('The glasshouse'), { timeout: 4000 });
    await vi.waitFor(() => expect(session.postStatus(session.snapshot.source!.turns.at(-1)!)).toBe('admitted'));
    const post = session.snapshot.source!.writing.at(-1)!.proposals![0] as typeof offers[number];
    expect(post.text).toBe('Bring a ruler.');
    expect(proposalPresentation(post, session.snapshot.source!, session.snapshot.derived).label).toBe('Review timing');
    expect(proposalPresentation(offers[0], session.snapshot.source!, session.snapshot.derived).label).toBe('Review timing');
    const trace = session.diagnostics.list().find(item => item.task === 'post')!;
    expect(trace.timingNormalization).toEqual([{ index: 0, code: 'recovered' }]);
    expect(trace.scenes).toBeUndefined();
    expect(session.diagnostics.list().find(item => item.task === 'situation-marker')?.scenes)
      .toMatchObject([{ stage: 'marker', outcome: 'detected', committed: 1 }]);
  } finally { await session.lock(); local.db.close(); }
});

test('Brainstorm saves freeform conditions in the existing timing field and keeps incomplete proposals dormant', async () => {
  const condition = 'When the inspector begins examining the shipment records.';
  const cases = [
    { text: 'Find the missing seal.', type: 'plot', start: 'upcoming', activateWhen: `  ${condition}  ` },
    { text: 'Reveal their childhood friendship.', type: 'plot', start: 'later-story' },
    { text: 'Bring back the ferryman.', start: 'upcoming' },
    { text: 'Send a second letter.', start: 'upcoming', activateWhen: ' \t ' },
    { text: 'Let the witness hesitate.', start: 'upcoming', activateWhen: { event: 'When the witness arrives.' } },
    { text: 'Open the second crate.', start: 'upcoming', activateWhen: 'x'.repeat(301) },
  ];
  let call = 0;
  const { session, local, repo, scope } = await story(async ({ task }) => {
    expect(task).toBe('brainstorm');
    const start = call++ * 2;
    return JSON.stringify({ reply: '', ideas: cases.slice(start, start + 2) });
  });
  try {
    for (const request of ['Keep these possibilities.', 'Save two more.', 'Remember these as well.']) {
      expect(await session.discuss('brainstorm', undefined, undefined, request)).toBe(true);
    }
    expect(call).toBe(3);
    const { ideas } = await repo.source(scope);
    expect(ideas.map(({ text, state, timing }) => ({ text, state, timing }))).toEqual(cases.map(({ text }, index) => ({
      text, state: 'later', timing: index === 0 ? { kind: 'upcoming', description: condition } : { kind: 'later-story' },
    })));
    expect(session.diagnostics.list().filter(item => item.task === 'brainstorm').map(item => item.timingNormalization))
      .toEqual([[{ index: 0, code: 'incomplete' }, { index: 1, code: 'incomplete' }],
        [{ index: 0, code: 'incomplete' }, { index: 1, code: 'incomplete' }], []]);
  } finally { await session.lock(); local.db.close(); }
});

test('the marker sends freeform activation conditions and a retained match stays a suggestion', async () => {
  const condition = 'When the inspector begins examining the shipment records.';
  const idea = { id: 'seal', text: 'Have the inspector discover the missing seal.', state: 'later' as const, updated: 1 };
  const later = { id: 'friendship', text: 'Reveal that they were childhood friends.', state: 'later' as const, updated: 2 };
  const prose = ['The inspector opened the first shipment record and checked its entries.',
    'She turned the page.', 'The inspector set down her pencil.', 'She moved the harbor log closer.'];
  const observation = 'The silence might signal a second agenda.';
  const reason = 'The inspector opened the first shipment record and began checking its entries.';
  const requests: { task: Task; data: Record<string, unknown> }[] = [];
  let forward = 0;
  const complete: Completion = async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    requests.push({ task, data });
    if (task === 'narrative') return prose[forward++];
    if (task === 'post') return forward === 1 ? JSON.stringify({ reply: observation, importance: 'worthwhile' }) : emptyPost;
    if (task !== 'situation-marker') return '{"notes":[]}';
    if (forward !== 2) return '{"sceneCuts":[]}';
    return JSON.stringify({ sceneCuts: [], timingChecks: [
      { idea: 'W1', status: 'waiting' }, { idea: 'W2', status: 'open', turn: 1, field: 'prose', quote: prose[0], reason },
    ] });
  };
  const { session, local, repo, scope } = await story(complete, true, true);
  let reopened: Session | undefined;
  try {
    await session.changeSource(source => ({ ...source, partnership: { ...source.partnership,
      participation: { conversation: 'quiet', ideas: 'selective' } } }));
    await session.updateIdea(idea, false, { kind: 'upcoming', description: condition });
    await session.updateIdea(later, false, { kind: 'later-story' });
    const saved = () => session.snapshot.source!.ideas.find(item => item.id === idea.id)!;
    const timing = () => ideaTimingStatus(saved(), session.snapshot.source!, session.snapshot.derived);
    const version = () => session.snapshot.source!.turns.at(-1)!;
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.postStatus(version())).toBe('admitted'));
    expect(timing().state).toBe('wait');
    expect(session.diagnostics.list().find(trace => trace.task === 'post')?.post).toMatchObject({ observation: 'available' });
    await session.sendNarrative();
    expect(requests.filter(({ task }) => task === 'narrative')[1]?.data.optionalCreativeObservation).toBe(observation);
    await vi.waitFor(() => expect(session.postStatus(version())).toBe('admitted'));
    expect(requests.filter(({ task }) => task === 'situation-marker').at(-1)?.data).toMatchObject({
      recent: [{ prose: prose[0] }, { prose: prose[1] }],
    });
    expect(requests.filter(({ task }) => task === 'situation-marker').at(-1)?.data.waitingIdeas).toEqual([
      { idea: 'W1', text: later.text, start: 'later-story' },
      { idea: 'W2', text: idea.text, start: 'upcoming', activateWhen: condition },
    ]);
    await vi.waitFor(() => expect(timing()).toMatchObject({ state: 'suggest', reason }), { timeout: 5000 });
    const match = session.snapshot.derived.ideaOpportunities?.[0];
    expect(match).toMatchObject({ id: idea.id, revision: saved().revision, discovered: version().version, reason,
      basis: { versions: session.snapshot.source!.turns.map(turn => turn.version) } });
    expect(ideaTimingStatus({ ...saved(), revision: 'edited' }, session.snapshot.source!, session.snapshot.derived).state).toBe('wait');
    const persisted = await repo.source(scope);
    expect(persisted.writing).toEqual([]);
    expect(persisted.ideas[0]).toMatchObject({ state: 'later', timing: { kind: 'upcoming', description: condition } });
    expect(persisted.ideas[0].activation).toBeUndefined();
    await session.sendNarrative();
    expect(requests.filter(({ task }) => task === 'narrative').at(-1)?.data.activeIdeas).toEqual([]);
    await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false), { timeout: 5000 });
    expect(timing()).toMatchObject({ state: 'suggest', match });
    expect(requests.filter(({ task }) => task === 'situation-marker').slice(0, 3).every(({ data }) => JSON.stringify(data.waitingIdeas).includes(condition))).toBe(true);
    expect(requests.filter(({ task }) => task !== 'situation-marker').every(({ data }) => !('waitingIdeas' in data))).toBe(true);
    await session.lock();
    const reader = await Repository.unlock(local, 'synthetic writing test');
    const globals = await reader.globals();
    reopened = new Session(reader, globals, await reader.read<Activity>(activityKey), complete);
    await reopened.open(globals.entries.find(entry => entry.id === scope));
    await vi.waitFor(() => expect(ideaTimingStatus(savedFrom(reopened!), reopened!.snapshot.source!, reopened!.snapshot.derived))
      .toMatchObject({ state: 'suggest', match: JSON.parse(JSON.stringify(match)) }), { timeout: 5000 });
    await reopened.rebuild();
    await vi.waitFor(async () => {
      expect((await reader.derived(scope)).value.rebuildId).toBeTruthy();
      expect(ideaTimingStatus(savedFrom(reopened!), reopened!.snapshot.source!, reopened!.snapshot.derived).state).toBe('suggest');
    }, { timeout: 5000 });
    expect(await reopened.decideOpportunity(scope, savedFrom(reopened), 'use', match)).toBeUndefined();
    expect(await reopened.decideOpportunity(scope, savedFrom(reopened), 'use', match)).toBeTruthy();
    await reopened.sendNarrative();
    expect(requests.filter(({ task }) => task === 'narrative').at(-1)?.data.activeIdeas).toEqual([idea.text]);
    expect((await reader.source(scope)).turns.map(turn => turn.prose)).toEqual(prose);
  } finally { await (reopened ?? session).lock(); local.db.close(); }

  function savedFrom(open: Session) { return open.snapshot.source!.ideas.find(item => item.id === idea.id)!; }
});

test('a skipped occurrence needs a witnessed end and a new opening, and dismissal Undo is revision guarded', async () => {
  const idea = { id: 'guest-room', text: 'Let Mara find the brass token under the bed.', state: 'later' as const, updated: 1 };
  const condition = 'When Mara arrives in the guest room.';
  const passages = ['Mara entered the guest room.', 'She sat on the bed.', 'Mara left and locked the door.',
    'A maid unlocked the guest room and Mara stepped back inside.', 'Mara opened the curtains.'];
  let forward = 0;
  let checks = 0;
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task === 'narrative') {
      expect(JSON.parse(messages[1].content).activeIdeas).toEqual([]);
      return passages[forward++];
    }
    if (task === 'post') return emptyPost;
    if (task !== 'situation-marker') return '{"notes":[]}';
    checks++;
    const turn = [1, 1, 3, 4, 4][checks - 1];
    return JSON.stringify({ sceneCuts: [], timingChecks: [{ idea: 'W1', status: checks === 3 ? 'closed' : 'open', turn,
      field: 'prose', quote: passages[turn - 1], reason: 'A synthetic observation of Mara’s position.' }] });
  }, true, true);
  const current = () => session.snapshot.source!.ideas[0];
  const match = () => session.snapshot.derived.ideaOpportunities?.find(item => item.revision === current().revision);
  const status = () => ideaTimingStatus(current(), session.snapshot.source!, session.snapshot.derived).state;
  async function write() {
    await session.sendNarrative();
    await vi.waitFor(() => {
      expect(checks).toBe(forward);
      expect(session.busy('situation-marker')).toBe(false);
    }, { timeout: 5000 });
  }
  try {
    await session.updateIdea(idea, false, { kind: 'upcoming', description: condition });
    await write();
    expect(status()).toBe('suggest');
    const old = current();
    const first = match()!;
    expect(await session.decideOpportunity(scope, old, 'defer', first)).toBeUndefined();
    expect((await repo.source(scope)).ideas[0].conditionDecision).toMatchObject({ mode: 'defer', version: first.discovered });
    expect(status()).toBe('deferred');
    const [imported] = await decodeTransfer(new Blob([encodeTransfer({ source: await repo.source(scope), derived: session.snapshot.derived })]));
    expect(imported.ideas[0].conditionDecision).toEqual({ mode: 'defer', revision: imported.ideas[0].revision, version: imported.turns[0].version });
    expect(imported.derived?.ideaOpportunities).toBeUndefined();
    await write();
    expect(status()).toBe('deferred');
    expect(match()).toBeUndefined();
    await write();
    expect(match()?.status).toBe('closed');
    expect(status()).toBe('deferred');
    await write();
    expect(status()).toBe('suggest');
    expect(match()?.rearmedBy?.versions).toEqual([session.snapshot.source!.turns[2].version]);
    expect(await session.decideOpportunity(scope, old, 'use', first)).toBeTruthy();
    expect(await session.decideOpportunity(scope, current(), 'dismiss', match())).toBeUndefined();
    expect(current()).toMatchObject({ text: idea.text, state: 'later', timing: { kind: 'maybe' } });
    expect(await session.decideOpportunity(scope, current(), 'undo')).toBeUndefined();
    expect(current()).toMatchObject({ state: 'later', timing: { kind: 'upcoming', description: condition } });
    expect(current().conditionDecision).toBeUndefined();
    await write();
    expect(await session.decideOpportunity(scope, current(), 'dismiss', match())).toBeUndefined();
    const dismissed = current();
    await session.updateIdea({ ...dismissed, text: 'Use a wooden token instead.' });
    expect(await session.decideOpportunity(scope, dismissed, 'undo')).toBeTruthy();
    expect(current().timing?.kind).toBe('maybe');
  } finally { await session.lock(); local.db.close(); }
});

test('a fresh opted-in opportunity survives cancel and save failure and is spent only by a retained forward use', async () => {
  const clue = { id: 'a', text: 'The inspector spots a brass star.', state: 'later' as const, duration: 'few-turns' as const, updated: 1 };
  const timing = { kind: 'upcoming' as const, description: 'When the inspector opens the log.' };
  const active: string[][] = [];
  let checks = 0;
  let hold = false;
  const { session, local, repo, scope } = await story(async ({ task, messages, signal }) => {
    const data = JSON.parse(messages[1].content);
    if (task === 'narrative') {
      active.push(data.activeIdeas);
      if (hold) await new Promise<void>((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }));
      return active.length === 1 ? 'The inspector opened the log.' : `She looked at page ${active.length}.`;
    }
    if (task === 'post') return emptyPost;
    if (task !== 'situation-marker') return '{"notes":[]}';
    checks++;
    return checks === 1 ? JSON.stringify({ sceneCuts: [], timingChecks: [{ idea: 'W1', status: 'open', turn: 1, field: 'prose',
      quote: 'The inspector opened the log.', reason: 'The open log is in front of her.', automatic: true }] }) : '{"sceneCuts":[]}';
  }, true, true);
  const saved = async () => (await repo.source(scope)).ideas[0];
  try {
    await session.updateIdea(clue, false, { ...timing, conditionAuto: true });
    await session.sendNarrative();
    await vi.waitFor(() => expect(ideaTimingStatus(session.snapshot.source!.ideas[0], session.snapshot.source!, session.snapshot.derived).state).toBe('eligible'), { timeout: 5000 });
    const source = await repo.source(scope);
    const stored = await repo.derived(scope);
    expect(source.ideas[0].conditionDecision).toEqual({ mode: 'auto', revision: source.ideas[0].revision });
    expect(copyPortableStory({ source, derived: stored.value }).ideas[0]).toMatchObject({ state: 'later', timing });
    expect(copyPortableStory({ source, derived: stored.value }).ideas[0].conditionDecision).toBeUndefined();
    const backup = await encodeBackup([{ source, derived: stored.value }], 'synthetic backup');
    const [imported] = await decodeTransfer(new Blob([backup]), 'synthetic backup');
    expect(imported.ideas[0].conditionDecision).toBeUndefined();
    expect(imported.derived?.ideaOpportunities).toBeUndefined();
    const preview = session.requestEstimate();
    expect(preview?.rows.find(row => row.label === 'Active ideas')?.tokens).toBeGreaterThan(0);
    expect((await saved()).activation).toBeUndefined();
    hold = true;
    const pending = session.sendNarrative();
    await vi.waitFor(() => expect(active).toEqual([[], [clue.text]]), { timeout: 5000 });
    expect(session.includedOpportunity(await saved())).toBe(true);
    expect(await session.decideOpportunity(scope, await saved(), 'defer', stored.value.ideaOpportunities![0])).toBeTruthy();
    session.cancel('narrative');
    await pending;
    hold = false;
    expect((await saved()).state).toBe('later');
    const update = repo.update.bind(repo);
    const failed = vi.spyOn(repo, 'update').mockImplementation((...args) => args[0] === sourceKey(scope)
      ? Promise.reject(new Error('Synthetic forward save failure')) : update(...args));
    await session.sendNarrative();
    failed.mockRestore();
    expect(active[2]).toEqual([clue.text]);
    expect((await saved()).activation).toBeUndefined();
    await session.sendNarrative();
    const admitted = await repo.source(scope);
    expect(admitted.ideas[0]).toMatchObject({ state: 'now', activation: { usedTurns: [admitted.turns.at(-1)!.id] } });
    expect(admitted.ideas[0].conditionDecision).toBeUndefined();
    await session.sendRevision('edit');
    expect((await saved()).activation?.usedTurns).toEqual([admitted.turns.at(-1)!.id]);
    for (let i = 0; i < 3; i++) await session.sendNarrative();
    expect(active.slice(-3)).toEqual([[clue.text], [clue.text], []]);
  } finally { await session.lock(); local.db.close(); }
});

test.each([['2.1', 'writing'], ['2.1', 'brainstorm'], ['2.2', 'writing'], ['2.2', 'brainstorm']] as const)(
  'Director %s in %s can answer alone, with malformed siblings discarded and only reviewed guidance sent', async (version, workspace) => {
  const captures: { task: Task; data: Record<string, unknown> }[] = [];
  const direction = 'Let pauses register through small gestures before each answer.';
  let calls = 0;
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    captures.push({ task, data: JSON.parse(messages[1].content) });
    if (task === 'narrative') return 'The clerk set down his pencil.';
    if (task !== 'discuss' && task !== 'brainstorm') return emptyPost;
    return JSON.stringify(++calls === 1 ? { reply: '', ideas: [{ role: 'director', text: direction, duration: 'few-turns' },
      { type: 'director', text: 'MISPLACED_DIRECTOR_TEXT' }] } : { reply: 'We can stage both.',
      directorInstructions: ['MISPLACED_TOP_LEVEL'], ideas: [{ role: 'Director', text: 'MISPLACED_ROLE' }, { text: 'The courier knocks.', type: 'plot' }],
      changes: [{ kind: 'director', text: 'MISPLACED_CHANGE' }] });
  });
  try {
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: version });
    expect(await session.discuss(workspace, undefined, undefined, 'Let the pauses do the work for a few turns.')).toBe(true);
    const response = (await repo.source(scope))[workspace].at(-1)!;
    expect(response).toMatchObject({ text: '', proposals: [{ kind: 'idea', role: 'director', duration: 'few-turns', text: direction }] });
    expect((await repo.source(scope)).ideas).toEqual([]);
    expect(await session.discuss('brainstorm', undefined, undefined, 'Consider a courier knocking and another technique.')).toBe(true);
    expect((await repo.source(scope)).ideas).toMatchObject([{ state: 'later', text: 'The courier knocks.' }]);
    const diagnostics = session.diagnostics.list();
    const discuss = diagnostics.find(trace => trace.proposalIssues?.some(issue => issue.path === 'ideas' && issue.code === 'misplaced Director'))!;
    expect(discuss.proposalIssues).toEqual([{ path: 'ideas', index: 1, code: 'misplaced Director' }]);
    expect(session.diagnostics.copy(discuss.chain, false)).not.toContain('MISPLACED_DIRECTOR_TEXT');
    expect(session.diagnostics.copy(discuss.chain, true)).toContain('MISPLACED_DIRECTOR_TEXT');
    expect(diagnostics.find(trace => trace.task === 'brainstorm')?.proposalIssues).toMatchObject([
      { path: 'directorInstructions', code: 'misplaced Director' }, { path: 'ideas', index: 0, code: 'invalid role' },
      { path: 'changes', index: 0, code: 'misplaced Director' },
    ]);
    await session.sendNarrative();
    expect(captures.filter(call => call.task === 'narrative').at(-1)?.data.directorInstructions).toBeUndefined();
    expect(await session.decide(response.proposals![0], 'accepted', 'now', undefined, 'few-turns', null, [])).toBe(true);
    await session.sendNarrative();
    const request = captures.filter(call => call.task === 'narrative').at(-1)?.data;
    expect(request?.directorInstructions).toEqual([direction]);
    expect(request?.activeIdeas).toEqual([]);
    expect((await repo.source(scope)).facts).toEqual([]);
    expect(calls).toBe(2);
  } finally { await session.lock(); local.db.close(); }
});

test('the marker rotates after parsed current batches while a retry of Post leaves timing alone', async () => {
  const supplied: string[][] = [];
  const prose = 'The ferry docked and the courier stepped onto the pier.';
  const active: string[][] = [];
  let releaseOld!: () => void;
  const wait = new Promise<void>(resolve => { releaseOld = resolve; });
  let posts = 0;
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task === 'narrative') {
      active.push(JSON.parse(messages[1].content).activeIdeas);
      return prose;
    }
    if (task === 'post') {
      if (++posts === 1) throw new Error('Synthetic Post transport failure');
      return emptyPost;
    }
    if (task !== 'situation-marker') return '{"notes":[]}';
    const { waitingIdeas } = JSON.parse(messages[1].content);
    supplied.push(waitingIdeas.map((row: { text: string }) => row.text));
    if (supplied.length === 1) throw new Error('Synthetic marker transport failure');
    if (supplied.length === 2) {
      await wait;
      return JSON.stringify({ sceneCuts: [], timingChecks: [{ idea: 'W1', status: 'open', turn: 2, field: 'prose',
        quote: prose, reason: 'The courier is on the pier.' }] });
    }
    return '{"sceneCuts":[]}';
  }, true, true);
  try {
    for (const text of ['G', 'F', 'E', 'D', 'C', 'B', 'A']) await session.updateIdea({ id: text, text, state: 'later', updated: 1 }, false,
      { kind: 'upcoming', description: 'When the ferry docks.', conditionAuto: text === 'A' });
    await session.sendNarrative();
    const first = session.snapshot.source!.turns[0];
    await vi.waitFor(() => {
      expect(session.postStatus(first)).toBe('failed');
      expect(session.busy('situation-marker')).toBe(false);
    });
    expect((await repo.derived(scope)).value.opportunityCursor).toBeUndefined();
    session.retryPost(first);
    await vi.waitFor(() => expect(session.postStatus(first)).toBe('admitted'));
    expect(supplied).toEqual([['A', 'B', 'C']]);

    await session.sendNarrative();
    await vi.waitFor(() => expect(supplied).toHaveLength(2));
    const superseded = session.snapshot.source!.turns[1];
    await session.sendNarrative();
    releaseOld();
    expect(supplied[2]).toEqual(['A', 'B', 'C']);
    await vi.waitFor(async () => expect((await repo.derived(scope)).value.opportunityCursor).toBe('C'), { timeout: 5000 });
    await vi.waitFor(() => expect(session.diagnostics.list().find(trace => trace.task === 'situation-marker' &&
      trace.chain === superseded.operation)).toMatchObject({ timing: { save: 'stale' }, scenes: [{ outcome: 'continues' }] }), { timeout: 5000 });
    expect((await repo.derived(scope)).value.ideaOpportunities).toBeUndefined();
    await session.sendNarrative();
    await vi.waitFor(async () => expect((await repo.derived(scope)).value.opportunityCursor).toBe('F'), { timeout: 5000 });
    await session.sendNarrative();
    await vi.waitFor(async () => expect((await repo.derived(scope)).value.opportunityCursor).toBe('B'), { timeout: 5000 });
    expect(supplied.slice(3)).toEqual([['D', 'E', 'F'], ['G', 'A', 'B']]);
    expect(active).toEqual([[], [], [], [], []]);
  } finally { releaseOld(); await session.lock(); local.db.close(); }
});

test('a failed timing save preserves an admitted visible Post and the redacted diagnostic reports only fixed outcomes', async () => {
  const idea = { id: 'PRIVATE_IDEA_KEY', text: 'DORMANT_WRITING_SAMPLE', state: 'later' as const, updated: 1 };
  let posts = 0;
  const { session, local, repo, scope } = await story(async ({ task }) => {
    if (task === 'narrative') return 'The inspector opened the gate.';
    if (task === 'situation-marker') return JSON.stringify({ sceneCuts: [], timingChecks: [
      { idea: 'W1', status: 'open', turn: 1, field: 'prose', quote: 'The inspector opened the gate.', reason: 'PRIVATE_TIMING_REASON unit-only-key' },
    ] });
    if (task !== 'post') return '{"notes":[]}';
    posts++;
    return JSON.stringify({ reply: 'The hinge can give her away.', importance: 'important', ideas: [{ text: idea.text },
      { text: 'Let a loose screw roll off the ledge.', type: 'texture' }],
      timingChecks: [{ idea: 'W1', status: 'closed' }], sceneCuts: [{ ref: 'p1', title: 'Ignore this' }] });
  }, true, true);
  const update = repo.update.bind(repo);
  try {
    await session.updateIdea(idea, false, { kind: 'upcoming', description: 'PRIVATE_CONDITION_SAMPLE' });
    const failTiming = vi.spyOn(repo, 'update').mockImplementation((...args) => {
      if (args[0] !== derivedKey(scope)) return update(...args);
      return update(args[0], args[1].map(mutation => ({ ...mutation, apply: value => {
        const next = mutation.apply(value) as { ideaOpportunities?: unknown[] };
        if (next.ideaOpportunities?.length) throw new Error('Synthetic timing save failure');
        return next;
      } })));
    });
    await session.sendNarrative();
    const marker = () => session.diagnostics.list().find(trace => trace.task === 'situation-marker');
    await vi.waitFor(() => {
      expect(marker()?.timing?.save).toBe('save failed');
      expect(session.postStatus(session.snapshot.source!.turns[0])).toBe('admitted');
    }, { timeout: 5000 });
    failTiming.mockRestore();
    expect(posts).toBe(1);
    expect((await repo.source(scope)).writing[0]).toMatchObject({ text: 'The hinge can give her away.',
      proposals: [{ text: 'Let a loose screw roll off the ledge.' }] });
    expect((await repo.derived(scope)).value.ideaOpportunities).toBeUndefined();
    expect(marker()?.timing).toMatchObject({ checks: ['open'], timingOnly: true });
    const redacted = session.diagnostics.copy(marker()!.chain, false);
    const content = session.diagnostics.copy(marker()!.chain, true);
    for (const secret of [idea.text, idea.id, 'PRIVATE_CONDITION_SAMPLE', 'PRIVATE_TIMING_REASON', 'unit-only-key']) expect(redacted).not.toContain(secret);
    expect(content).toContain('PRIVATE_TIMING_REASON');
    expect(content).toContain('PRIVATE_CONDITION_SAMPLE');
    expect(content).not.toContain('unit-only-key');
  } finally { await session.lock(); local.db.close(); }
});

test.each(['Post first', 'marker first', 'bad sibling', 'changed sibling'] as const)(
  'literal Write opens eligible ideas on a continuous exchange with %s', async order => {
  const entry = 'They stepped into the bedroom.';
  const lamp = 'Tess raised the lamp.';
  const passages = ['They argued in the hall about going inside.', lamp, 'The argument resumed in a whisper.'];
  const capture: string[][] = [];
  const requests: { task: Task; data: Record<string, any> }[] = [];
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    requests.push({ task, data });
    if (task === 'narrative') {
      capture.push(data.activeIdeas);
      return passages[capture.length - 1];
    }
    if (task === 'post') {
      if (data.currentAuthor) {
        if (order === 'marker first') await hold;
        return JSON.stringify({ reply: '', changes: [{ kind: 'fact', text: 'Tess is left-handed.' }] });
      }
      return emptyPost;
    }
    if (task !== 'situation-marker') return '{"notes":[]}';
    if (data.currentPassage.includes(entry)) {
      if (order !== 'marker first') await hold;
      return JSON.stringify({ sceneCuts: order === 'bad sibling' ? {} : [],
        facts: [{ text: 'An unreviewed marker guess.' }], timingChecks: [
          { idea: 'W1', status: 'open', turn: 2, field: 'input', quote: entry, reason: 'They are in the room.' },
          { idea: 'W2', status: 'open', turn: 2, field: 'prose', quote: order === 'bad sibling' ? 'Tess raised the curtain.' : lamp,
            reason: 'Tess has light.' },
        ] });
    }
    return '{"sceneCuts":[],"timingChecks":[{"idea":"W1","status":"waiting"},{"idea":"W2","status":"waiting"}]}';
  }, true, true);
  const room = { id: 'a', state: 'later' as const, text: 'A loose floorboard could creak.', updated: 1 };
  const second = { ...room, id: 'b', text: 'Light could catch on the hidden latch.' };
  try {
    await session.updateIdea(room, false, { kind: 'upcoming', description: 'When they enter the bedroom.', conditionAuto: true });
    await session.updateIdea(second, false, { kind: 'upcoming', description: 'When Tess raises the lamp.', conditionAuto: true });
    session.mode('instruct');
    session.draft('story', 'Have them enter the bedroom.');
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false), { timeout: 5000 });
    const firstMarker = requests.find(item => item.task === 'situation-marker')!.data;
    expect(firstMarker.recent).toEqual([{ turn: 1, prose: passages[0] }]);
    expect(JSON.stringify(firstMarker)).not.toContain('Have them enter the bedroom');
    expect((await repo.derived(scope)).value.ideaOpportunities).toBeUndefined();

    session.mode('write');
    session.draft('story', entry);
    session.draft('writing', 'Remember that Tess is left-handed.');
    await session.sendNarrative();
    const turn = session.snapshot.source!.turns[1];
    const timing = () => session.diagnostics.list().find(trace => trace.task === 'situation-marker' && trace.chain === turn.operation)?.timing;
    if (order === 'marker first') {
      await vi.waitFor(() => expect(timing()?.save).toBe('saved'), { timeout: 5000 });
      expect(session.busy('post')).toBe(true);
    } else {
      await vi.waitFor(() => expect(session.postStatus(turn)).toBe('admitted'), { timeout: 5000 });
      expect(timing()?.save).toBeUndefined();
      if (order === 'changed sibling') {
        const saved = session.snapshot.source!.ideas.find(idea => idea.id === second.id)!;
        expect(await session.updateIdea({ ...saved, text: 'Light could reveal the scratches.' })).toBe(true);
      }
    }
    release();
    await vi.waitFor(() => {
      expect(timing()?.save).toBe('saved');
      expect(session.postStatus(turn)).toBe('admitted');
    }, { timeout: 5000 });
    expect(timing()?.checks).toEqual(['open', order === 'bad sibling' ? 'bad evidence' : order === 'changed sibling' ? 'stale' : 'open']);
    const post = requests.find(item => item.task === 'post' && item.data.currentAuthor)?.data;
    expect(post).toMatchObject({ currentAuthor: 'Remember that Tess is left-handed.' });
    expect(post?.waitingIdeas).toBeUndefined();
    const saved = await repo.source(scope);
    expect(saved.facts).toEqual([]);
    expect(saved.writing.at(-1)?.proposals).toMatchObject([{ kind: 'fact', text: 'Tess is left-handed.' }]);
    expect(saved.ideas.map(idea => idea.activation)).toEqual([undefined, undefined]);
    await session.sendNarrative();
    const expected = order === 'bad sibling' || order === 'changed sibling' ? [room.text] : [room.text, second.text];
    expect(capture).toEqual([[], [], expected]);
    expect((await repo.source(scope)).ideas.filter(idea => idea.activation).map(idea => idea.text)).toEqual(expected);
  } finally { release(); await session.lock(); local.db.close(); }
});

test('a real next Narrative packet withholds stale timing when the original opening fell outside the marker suffix', async () => {
  const entry = 'Ivo stepped into the guest room.';
  const confirming = 'Ivo nudged a stand with his elbow.';
  const passages = [entry, '界'.repeat(17_000), confirming, 'The stand held steady.'];
  const active: string[][] = [];
  let finishOpening!: () => void;
  const opening = new Promise<void>(resolve => { finishOpening = resolve; });
  let finishSecond!: () => void;
  const second = new Promise<void>(resolve => { finishSecond = resolve; });
  const idea = { id: 'room', state: 'later' as const, text: 'Let the floorboard creak.', updated: 1 };
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    if (task === 'narrative') {
      const index = active.length;
      active.push(data.activeIdeas);
      if (index === 1) await second;
      return passages[index];
    }
    if (task === 'post') return emptyPost;
    if (task !== 'situation-marker') return '{"notes":[]}';
    if (active.length === 1 || active.length === 3) {
      const turn = active.length;
      if (turn === 1) await opening;
      if (turn === 3) {
        expect(data.earlierOmitted).toBe(true);
        expect(data.recent).toEqual([{ turn: 3, prose: confirming }]);
        expect(data.waitingIdeas[0].previous).toEqual({ status: 'open', citedTurn: 1, checkedThrough: 1 });
      }
      return JSON.stringify({ sceneCuts: [], timingChecks: [{ idea: 'W1', status: 'open', turn, field: 'prose',
        quote: passages[turn - 1], reason: 'He is still in the room.' }] });
    }
    return '{"sceneCuts":[]}';
  }, true, true);
  try {
    await session.updateIdea(idea, false, { kind: 'upcoming', description: 'When Ivo enters the guest room.', conditionAuto: true });
    await session.sendNarrative();
    const pending = session.sendNarrative();
    await vi.waitFor(() => expect(active).toEqual([[], []]));
    finishOpening();
    await vi.waitFor(() => expect(session.diagnostics.list().find(trace => trace.task === 'situation-marker')?.timing?.sent).toBe(1));
    finishSecond();
    await pending;
    expect((await repo.derived(scope)).value.ideaOpportunities?.[0].status).toBe('open');
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false), { timeout: 5000 });
    const stored = (await repo.derived(scope)).value.ideaOpportunities?.[0];
    expect(stored?.basis.versions).toEqual([session.snapshot.source!.turns[0].version]);
    expect(session.diagnostics.list().find(trace => trace.task === 'situation-marker')?.timing)
      .toMatchObject({ checks: ['review only'], save: 'no change', earlierOmitted: true });
    await session.sendNarrative();
    expect(active).toEqual([[], [], [], []]);
  } finally { finishOpening(); finishSecond(); await session.lock(); local.db.close(); }
});

test.concurrent.each([
  ['omitted', {}, true], ['continues', { sceneCuts: [] }, false],
  ['null', { sceneCuts: null }, true], ['wrong shape', { sceneCuts: {} }, true],
  ['invalid', { sceneCuts: [{ ref: 'missing' }] }, true],
  ['oversized', { sceneCuts: Array.from({ length: 15 }, () => ({ ref: 'p1' })) }, true],
  ['partial', { sceneCuts: [{ ref: 'p1', title: 'The roof' }, { ref: 'missing' }] }, false],
] as const)('ordinary Memory after %s marker admits independent notes and only checks unresolved passages', async (name, scene, fallback) => {
  const calls: { task: Task; data: Record<string, any> }[] = [];
  let forward = 0;
  const continuous = name === 'continues';
  const previous = continuous ? 'The clerk argued with the operator as they reached the doorway.' : 'The operator closed the signal room and went home.';
  const crossing = continuous ? 'They walked through it, still arguing over the same page.' : 'At noon a clerk arrived on the roof to audit the signal log.';
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    calls.push({ task, data });
    if (task === 'narrative') return ++forward === 1 ? crossing : 'The protected passage has a blue kite.';
    if (task === 'situation-marker') return JSON.stringify(forward === 1 ? scene : { sceneCuts: [] });
    if (task === 'post') return JSON.stringify(forward === 1
      ? { reply: 'Let her turn the page slowly.', importance: 'critical', ideas: [{ text: 'Let the bell interrupt.' }] }
      : { reply: '', importance: 'none', sceneCuts: [] });
    const expected = data.releasedExchanges.find((item: ReleasedSegment) => item.prose === crossing);
    const check = data.sceneChecks?.find((item: { segmentId: string }) => item.segmentId === expected?.segmentId);
    return JSON.stringify({ notes: expected ? [{ text: 'The clerk handled the signal log.', lasting: true }] : [],
      ...(check && { sceneAssessments: name === 'wrong shape' ? { ignored: true } : [{ segmentId: check.segmentId,
        sceneCuts: [{ ref: check.positions[0].ref, title: 'The roof', previousTitle: 'The signal room' }] }] }) });
  }, true, true);
  try {
    await session.appendPassage(previous);
    await session.sendNarrative();
    const releasedLater = session.snapshot.source!.turns.at(-1)!;
    await vi.waitFor(() => expect(calls.filter(call => call.task === 'memory')).toHaveLength(1), { timeout: 4600 });
    expect(calls[0].task).toBe('narrative');
    expect(calls.find(call => call.task === 'situation-marker')?.data).toMatchObject({ previousEnding: previous, currentPassage: crossing,
      scenePositions: [{ right: crossing }] });
    expect(calls.find(call => call.task === 'post')?.data).not.toHaveProperty('scenePositions');
    expect(session.snapshot.source!.writing.at(-1)?.proposals).toHaveLength(1);
    const firstMemory = calls.find(call => call.task === 'memory')!;
    expect(firstMemory.data).not.toHaveProperty('sceneChecks');
    expect(JSON.stringify(firstMemory.data)).not.toContain(crossing);
    await session.sendNarrative();
    await vi.waitFor(() => expect(coveredMemory(session.snapshot.source!, session.snapshot.derived).has(releasedLater.version + '/0')).toBe(true), { timeout: 4600 });
    const memories = calls.filter(call => call.task === 'memory');
    expect(memories).toHaveLength(2);
    expect(calls.map(call => call.task).sort()).toEqual(['memory', 'memory', 'narrative', 'narrative', 'post', 'post', 'situation-marker', 'situation-marker']);
    expect(memories[1].data.releasedExchanges[0].precedingProse).toBe(previous);
    expect(JSON.stringify(memories[1].data)).not.toContain('protected passage');
    expect(Boolean(memories[1].data.sceneChecks)).toBe(fallback);
    const saved = resolveScenes(session.snapshot.source!, session.snapshot.derived);
    if (fallback && name !== 'wrong shape') {
      expect(saved.ranges[1]).toMatchObject({ title: 'The roof', position: { version: releasedLater.version, at: 0 },
        late: { version: session.snapshot.source!.turns.at(-1)!.version } });
    } else if (continuous) expect(saved.ranges).toHaveLength(1);
    else expect(saved.ranges[1]?.late).toBeUndefined();
    expect((await repo.source(scope)).writing.filter(item => item.post === releasedLater.version).map(item => item.text))
      .toEqual(['Let her turn the page slowly.']);
    const late = session.diagnostics.list().find(trace => trace.task === 'memory')!;
    const exported = session.diagnostics.copy(late.chain, false);
    expect(exported).not.toMatch(/clerk|signal room|protected passage/i);
    expect(automaticNotes(session.snapshot.source!, session.snapshot.derived)).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'The clerk handled the signal log.' })]));
    expect((await repo.read<import('../src/domain').Derived>(derivedKey(scope))).sceneObservations?.find(item => item.version === releasedLater.version)?.assessment)
      .toBe(fallback ? 'closed' : name);
    const id = saved.ranges[1]?.id;
    await session.open(session.snapshot.globals.entries[0]);
    await vi.waitFor(() => expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges[1]?.id).toBe(id));
  } finally { await session.lock(); local.db.close(); }
}, 12_000);

test.each([false, true])('Marker reviews both full-field cuts with constrained Background: %s', async constrained => {
  const previous = 'The chair closed the hearing. ' + 'The staff put away the minutes. '.repeat(20);
  const opening = 'She walked out beside Iona. ';
  const middle = 'In her cabin she set down the papers and ' + 'watched the lights fade over the water and '.repeat(18) + 'waited.';
  const later = 'At dawn the night clerk unlocked the archive.';
  const passage = opening + middle + '\n\n' + later;
  const calls: Task[] = [];
  let sent: Prompt | undefined;
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    calls.push(task);
    if (task === 'narrative') return passage;
    if (task === 'post') return emptyPost;
    if (task !== 'situation-marker') return '{"notes":[]}';
    sent = messages;
    return JSON.stringify({ reply: '', sceneCuts: [{ ref: 'p3', title: 'The archive' }, { ref: 'p2', title: 'The cabin' }] });
  }, false, true);
  try {
    await session.appendPassage(previous);
    if (constrained) {
      const settings = session.snapshot.globals.settings;
      await session.settings({ ...settings, model: { ...settings.model, id: 'synthetic-model' } });
      await session.changeSource(source => ({ ...source,
        background: [newBackgroundPart('Harbor reference', ('The tide leaves shells on the lower steps. '.repeat(4) + '\n\n').repeat(500), 'paste')],
      }));
    }
    await session.sendNarrative();
    await vi.waitFor(() => expect(sent).toBeDefined(), { timeout: 4000 });
    const data = JSON.parse(sent![1].content);
    expect(data.scenePositions).toMatchObject([{ ref: 'p1', field: 'prose', right: expect.stringContaining(opening) },
      { ref: 'p2', field: 'prose', right: expect.stringContaining('In her cabin') }, { ref: 'p3', field: 'prose', right: later }]);
    await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false), { timeout: 4000 });
    const trace = session.diagnostics.list().find(record => record.task === 'situation-marker')!;
    expect(trace.outcome).toBe('pending review');
    expect(trace.scenes).toMatchObject([{ stage: 'marker', outcome: 'pending', candidates: 3, sent: 3, committed: 0, provisional: 2 }]);
    expect(trace.request).toMatchObject({ max_tokens: 1024, stream: false, messages: sent });
    expect(trace.response).toBe(JSON.stringify({ reply: '', sceneCuts: [{ ref: 'p3', title: 'The archive' }, { ref: 'p2', title: 'The cabin' }] }));
    expect(trace.estimatedInput).toBe(requestTokens(JSON.stringify(wire(session.snapshot.globals.settings.model, 'situation-marker', sent!))));
    expect(data).toMatchObject({ previousEnding: previous.trimEnd(), currentPassage: passage });
    expect(data).not.toHaveProperty('background');
    expect(passage.indexOf(later)).toBeGreaterThan(650);
    await vi.waitFor(() => expect(calls.toSorted()).toEqual(['narrative', 'post', 'situation-marker']));
    const { source: retained, derived } = session.snapshot;
    const [group] = pendingSceneGroups(retained!, derived);
    expect(group.cuts).toEqual([]);
    expect(resolveScenes(retained!, derived).ranges).toHaveLength(1);
    expect(await session.reviewSceneGroup(group, sceneReviewBasis(retained!, derived, group), group.proposals![0])).toBeUndefined();
    const source = await repo.source(scope);
    const [, turn] = source.turns;
    const saved = resolveScenes(source, session.snapshot.derived);
    expect(saved.ranges.slice(1).map(range => [range.title, range.position])).toEqual([
      ['The cabin', { field: 'prose', at: opening.length, turnId: turn.id, version: turn.version }],
    ]);
    expect(saved.ranges.flatMap(range => range.spans).filter(span => span.position.version === turn.version)
      .map(span => span.text).join('')).toBe(passage);
    expect(turn.prose).toBe(passage);
  } finally { await session.lock(); local.db.close(); }
});

test.each(['removed', 'replaced'])('a held marker cut cannot publish after the assessed turn is %s', async change => {
  const held: { finish?: (response: string) => void } = {};
  let returned = false;
  const previous = 'The hearing ended without a verdict.';
  const passage = 'She took the night ferry alone.';
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task === 'post') return emptyPost;
    if (task !== 'situation-marker') return task === 'narrative' ? passage : '{"notes":[]}';
    expect(JSON.parse(messages[1].content)).toMatchObject({ previousEnding: previous, currentPassage: passage });
    const response = await new Promise<string>(resolve => { held.finish = resolve; });
    returned = true;
    return response;
  }, false, true);
  const stale = JSON.stringify({ reply: 'Let the silence linger.', importance: 'critical', sceneCuts: [{ ref: 'p1', title: 'Night crossing' }] });
  try {
    await session.appendPassage(previous);
    await session.sendNarrative();
    await vi.waitFor(() => expect(held.finish).toBeDefined());
    const obsolete = session.snapshot.source!.turns.at(-1)!;
    if (change === 'removed') expect(await session.removeLatestTurn(session.removalPreview()!)).toBe(true);
    else await session.editTurn(obsolete.version, '', 'She stayed in the hearing room.');
    held.finish!(stale);
    await vi.waitFor(() => expect(returned).toBe(true));
    expect(session.diagnostics.list().find(trace => trace.task === 'situation-marker')?.outcome).toBe('cancelled or superseded');
    const source = await repo.source(scope);
    expect(resolveScenes(source, session.snapshot.derived).ranges).toHaveLength(1);
    expect(source.writing).toEqual([]);
    expect(source.turns.map(turn => turn.prose)).toEqual(change === 'removed' ? [previous] : [previous, 'She stayed in the hearing room.']);
    expect(session.snapshot.derived.sceneObservations ?? []).toEqual([]);
  } finally { held.finish?.(stale); await session.lock(); local.db.close(); }
});

test.each(['manual precedence', 'review group'])('split Memory keeps exact positions across segments (%s)', async scenario => {
  const calls: Record<string, any>[] = [];
  const problems: unknown[] = [];
  let unlockResponse!: () => void;
  const held = new Promise<void>(resolve => { unlockResponse = resolve; });
  const opening = fixtureTurn('arrival', 'Iona signed off at the signal desk.');
  const long = 'Iona waited quietly. '.repeat(820) + 'A lantern flickered. '.repeat(90) +
    '\n\n🧭 At noon the surveyor opened the observatory. Iona followed the surveyor. ' + 'They waited. '.repeat(100);
  const changing = { ...fixtureTurn('long-passage', long), input: 'Keep the instructions offstage.', mode: 'instruct' as const };
  const protectedTurn = fixtureTurn('latest-passage', 'The next untouched passage mentions a salt cellar.');
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task !== 'memory') throw new Error('Unexpected mock task');
    try {
      const data = JSON.parse(messages[1].content);
      calls.push(data);
      const part = (data.releasedExchanges as ReleasedSegment[])[0];
      const check = data.sceneChecks?.[0];
      expect(check.segmentId).toBe(part.segmentId);
      expect(check.positions.every((position: { field: string }) => position.field === 'prose')).toBe(true);
      if (part.part === 0) return JSON.stringify({ notes: [{ text: 'The signal was quiet.' }],
        sceneAssessments: [{ segmentId: check.segmentId, sceneCuts: scenario === 'review group'
          ? [{ ref: check.positions[0].ref, title: 'The signal desk' }] : [] }] });
      await held;
      const candidate = check.positions.find((item: { right: string }) => item.right.startsWith('🧭'));
      expect(part.prose.indexOf('🧭')).toBe(candidate.at);
      expect(JSON.stringify(data)).not.toContain(protectedTurn.prose);
      return JSON.stringify({ notes: [{ text: 'The surveyor opened the observatory.' }], sceneAssessments: [
        { segmentId: 'Segment9', sceneCuts: [{ ref: candidate.ref }] },
        { segmentId: 'Segment9', sceneCuts: [] },
        { segmentId: 'Segment8', sceneCuts: [] },
        { segmentId: check.segmentId, sceneCuts: [{ ref: candidate.ref, title: 'The observatory' }] },
      ] });
    } catch (error) { problems.push(error); throw error; }
  }, true);
  try {
    await repo.update(derivedKey(scope), [{ apply: () => ({ batches: [{ sources: [opening.version], notes: [] }],
      sceneObservations: [{ id: 'omission', version: changing.version, predecessor: opening.version, cuts: [], assessment: 'omitted' }] }) }]);
    await session.open(session.snapshot.globals.entries[0]);
    await session.changeSource(value => ({ ...value, turns: [opening, changing, protectedTurn], released: [opening.version, changing.version] }));
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 6500 });
    expect(session.snapshot.derived.sceneObservations?.[0].assessment).toBe('omitted');
    // Save a manual boundary in a different part while the second segment is in flight.
    const earlier = long.indexOf('A lantern');
    if (scenario === 'manual precedence') {
      expect(await session.saveScene({ field: 'prose', turnId: changing.id, version: changing.version, at: earlier }, 'The lantern')).toBe(true);
    } else {
      expect(session.snapshot.derived.sceneObservations?.[0].proposals).toHaveLength(1);
      expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(1);
    }
    unlockResponse();
    await vi.waitFor(() => expect(session.snapshot.derived.sceneObservations?.[0].assessment).toBe(scenario === 'review group' ? 'pending' : 'closed'), { timeout: 4500 });
    expect(problems).toEqual([]);
    const source = session.snapshot.source!;
    const scenes = resolveScenes(source, session.snapshot.derived);
    if (scenario === 'review group') {
      expect(scenes.ranges).toHaveLength(1);
      const [group] = pendingSceneGroups(source, session.snapshot.derived);
      expect(group.proposals?.map(cut => cut.position.at)).toEqual([0, long.indexOf('🧭')]);
      expect(group.proposals?.every(cut => cut.late?.version === protectedTurn.version)).toBe(true);
      expect(await session.reviewSceneGroup(group, sceneReviewBasis(source, session.snapshot.derived, group), group.proposals![1])).toBeUndefined();
      expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges.slice(1).map(range => range.position.at))
        .toEqual([long.indexOf('🧭')]);
      expect(await session.undoScene()).toBe(true);
      const basis = sceneReviewBasis(session.snapshot.source!, session.snapshot.derived, group);
      await session.editTurn(changing.version, changing.input, 'Iona stayed at the signal desk.');
      expect(await session.reviewSceneGroup(group, basis, group.proposals![1])).toMatch(/passage changed/);
      expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(1);
      return;
    }
    expect(scenes.ranges.slice(1).map(range => [range.title, range.position.at])).toEqual([
      ['The lantern', earlier], ['The observatory', long.indexOf('🧭')],
    ]);
    expect(automaticNotes(source, session.snapshot.derived).map(item => item.text)).toEqual(['The signal was quiet.', 'The surveyor opened the observatory.']);
    expect(coveredMemory(source, session.snapshot.derived)).toEqual(new Set([opening.version + '/0', changing.version + '/0', changing.version + '/1']));
    for (const portable of [
      await decodeTransfer(new Blob([encodeTransfer({ source, derived: session.snapshot.derived })])),
      await decodeTransfer(new Blob([await encodeBackup([{ source, derived: session.snapshot.derived }], 'synthetic backup')]), 'synthetic backup'),
    ]) {
      const copied = portable[0];
      const result = resolveScenes({ ...copied, id: 'copy' }, copied.derived!).ranges.at(-1)!;
      expect(result.late?.version).toBe(copied.turns.at(-1)!.version);
      expect(result.position.at).toBe(long.indexOf('🧭'));
    }
  } finally { unlockResponse(); await session.lock(); local.db.close(); }
}, 12_000);

test('an author mark made in the checked region wins while ordinary Memory still saves coverage', async () => {
  const prior = fixtureTurn('before-race', 'The meeting broke up with the files still sealed.');
  const missed = fixtureTurn('during-race', 'Iona crossed the chamber. She opened a new file.');
  const newest = fixtureTurn('after-race', 'Iona read the first page.');
  let packetWithCheck: Record<string, any> | undefined;
  let resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  const { session, repo, local, scope } = await story(async ({ task, messages }) => {
    if (task !== 'memory') throw new Error('Unexpected mock task');
    const packet = JSON.parse(messages[1].content);
    const check = packet.sceneChecks?.[0];
    if (!check) return '{"notes":[]}';
    packetWithCheck = packet;
    await held;
    return JSON.stringify({ notes: [{ text: 'Iona opened a file.' }],
      sceneAssessments: [{ segmentId: check.segmentId, sceneCuts: [{ ref: check.positions[0].ref, title: 'Wrong cut' }] }] });
  }, true);
  try {
    await repo.update(derivedKey(scope), [{ apply: () => ({
      batches: [{ sources: [prior.version], notes: [] }],
      sceneObservations: [{ id: 'unresolved', version: missed.version, predecessor: prior.version, assessment: 'invalid', cuts: [] }],
    }) }]);
    await session.open(session.snapshot.globals.entries[0]);
    await session.changeSource(value => ({ ...value, turns: [prior, missed, newest], released: [prior.version, missed.version] }));
    await vi.waitFor(() => expect(packetWithCheck).toBeDefined(), { timeout: 5000 });
    const position = { field: 'prose' as const, turnId: missed.id, version: missed.version, at: missed.prose.indexOf('She opened') };
    expect(await session.saveScene(position, 'The new file')).toBe(true);
    const mark = session.snapshot.source!.sceneMarks![0];
    expect(await session.saveScene(undefined, '', mark)).toBe(true);
    resume();
    await vi.waitFor(() => expect(session.snapshot.derived.sceneObservations?.[0].assessment).toBe('closed'), { timeout: 4600 });
    expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(1);
    expect(automaticNotes(session.snapshot.source!, session.snapshot.derived)).toMatchObject([{ text: 'Iona opened a file.' }]);
    expect(session.diagnostics.list().find(trace => trace.task === 'memory')?.scenes).toMatchObject([{ committed: 0, skip: 'author decision' }]);
  } finally { resume(); await session.lock(); local.db.close(); }
}, 12_000);

test.each(['marker first', 'Post first', 'failed Post', 'failed marker', 'truncated marker', 'malformed marker'] as const)(
  'Situation marker and Post have independent lifecycles (%s)', async order => {
    const gate = new Map<Task, { resolve: (text: string) => void; reject: (error: Error) => void }>();
    const calls: Task[] = [];
    let retry = false;
    const { session, local, repo, scope } = await story(async ({ task, messages, onUsage }) => {
      calls.push(task);
      if (task === 'narrative') return 'The ferry was halfway across the bay. Ada put down her badge.';
      if (task === 'memory') return '{"notes":[]}';
      if (task === 'post' && retry) return emptyPost;
      if (task === 'situation-marker') {
        expect(JSON.parse(messages[1].content).previousEnding).toBe('The gallery stood as the hearing ended.');
        onUsage?.({ input: 150, output: 20, costUsd: 0.001 });
      }
      return new Promise((resolve, reject) => gate.set(task, { resolve, reject }));
    }, false, true);
    try {
      await session.appendPassage('The gallery stood as the hearing ended.');
      await session.sendNarrative();
      const turn = session.snapshot.source!.turns.at(-1)!;
      await vi.waitFor(() => expect(gate.size).toBe(2));
      expect((await repo.source(scope)).turns.at(-1)).toEqual(turn);
      const marker = gate.get('situation-marker')!;
      const post = gate.get('post')!;
      const result = '{"sceneCuts":[{"ref":"p1","title":"The crossing","previousTitle":"The hearing"}]}';
      if (order === 'Post first' || order.endsWith('marker')) {
        post.resolve(emptyPost);
        await vi.waitFor(() => expect(session.postStatus(turn)).toBe('admitted'));
        expect(session.snapshot.derived.sceneObservations).toBeUndefined();
        if (order === 'failed marker') marker.reject(new Error('Synthetic transport failure'));
        else if (order === 'truncated marker') marker.reject(new (await import('../src/provider')).IncompleteStructuredResponse());
        else marker.resolve(order === 'malformed marker' ? '{"sceneCuts":[' : result);
      } else {
        marker.resolve(result);
        await vi.waitFor(() => expect(session.snapshot.derived.sceneObservations?.[0]?.assessment).toBe('detected'), { timeout: 3500 });
        expect(session.postStatus(turn)).toBe('unknown');
        if (order === 'failed Post') post.reject(new Error('Synthetic Post failure'));
        else post.resolve('{"reply":"Keep the badge in view.","importance":"critical","sceneCuts":[{"ref":"p2"}]}');
      }
      await vi.waitFor(() => expect(session.busy('situation-marker') || session.busy('post')).toBe(false), { timeout: 4500 });
      const failedMarker = order.endsWith('marker');
      const observation = session.snapshot.derived.sceneObservations![0];
      expect(observation.assessment).toBe(order === 'malformed marker' ? 'invalid' : failedMarker ? 'failed' : 'detected');
      expect(observation.cuts).toHaveLength(failedMarker ? 0 : 1);
      if (order === 'failed Post') {
        expect(session.postStatus(turn)).toBe('failed');
        retry = true;
        session.retryPost(turn);
        await vi.waitFor(() => expect(session.postStatus(turn)).toBe('admitted'), { timeout: 3500 });
      } else if (order === 'marker first') {
        expect(session.snapshot.source!.writing.at(-1)?.text).toBe('Keep the badge in view.');
      }
      await session.flush();
      const traces = session.diagnostics.list().filter(trace => trace.chain === turn.operation);
      expect(new Set(traces.map(trace => trace.id)).size).toBe(traces.length);
      if (order === 'malformed marker') {
        expect(traces.find(trace => trace.task === 'situation-marker')).toMatchObject({
          outcome: 'parse failure', response: '{"sceneCuts":[', detail: expect.any(String),
        });
        expect(JSON.parse(session.diagnostics.copy(turn.operation!, true))).toContainEqual(expect.objectContaining({
          action: 'situation-marker', providerCall: true, request: expect.objectContaining({ messages: expect.any(Array) }),
          response: '{"sceneCuts":[',
        }));
      }
      expect(session.diagnostics.usage()['situation-marker']).toMatchObject({ attempts: 1, usd: { sum: 0.001 } });
      expect(calls.filter(task => task === 'situation-marker')).toHaveLength(1);
      expect(calls.filter(task => task === 'post')).toHaveLength(order === 'failed Post' ? 2 : 1);
      await session.open(session.snapshot.globals.entries.find(entry => entry.id === scope));
      expect(session.postStatus(turn)).toBe('admitted');
      expect(calls.filter(task => task === 'situation-marker')).toHaveLength(1);
    } finally {
      for (const item of gate.values()) item.resolve(emptyPost);
      await session.lock();
      local.db.close();
    }
  });

test('two retained marker calls resolve in reverse order and only affect subsequent Narrative captures', async () => {
  const passages = ['The cab took Ada over the bridge.', 'At sunrise Ada took the witness stand.', 'She pressed a hand flat against the rail.'];
  const marker = new Map<string, (value: string) => void>();
  const packets: Record<string, unknown>[] = [];
  const { session, local } = await story(async ({ task, messages }) => {
    if (task === 'post') return emptyPost;
    const packet = JSON.parse(messages[1].content);
    if (task === 'situation-marker' && passages.slice(0, 2).includes(packet.currentPassage)) {
      return new Promise(resolve => marker.set(packet.currentPassage, resolve));
    }
    if (task === 'situation-marker') return '{"sceneCuts":[]}';
    packets.push(packet);
    return passages[packets.length - 1];
  }, false, true);
  try {
    await session.appendPassage('The last photograph was taken.');
    await session.sendNarrative();
    await session.sendNarrative();
    await vi.waitFor(() => expect(marker.size).toBe(2));
    marker.get(passages[1])!('{"sceneCuts":[{"ref":"p1","title":"The hearing"}]}');
    await vi.waitFor(() => expect(session.snapshot.derived.sceneObservations?.length).toBe(1), { timeout: 3500 });
    marker.get(passages[0])!('{"sceneCuts":[{"ref":"p1","title":"The cab"}]}');
    await vi.waitFor(() => expect(session.snapshot.derived.sceneObservations?.length).toBe(2), { timeout: 3500 });
    const { source, derived } = session.snapshot;
    expect(resolveScenes(source!, derived).ranges.slice(1).map(range => [range.title, Boolean(range.late)])).toEqual([
      ['The cab', true], ['The hearing', false],
    ]);
    expect(JSON.stringify(packets[1])).not.toContain('\"The cab\"');
    expect(derived.postReceipts).toContainEqual({ version: source!.turns[2].version, predecessor: source!.turns[1].version });
  } finally {
    marker.forEach(resolve => resolve('{"sceneCuts":[]}'));
    await session.lock();
    local.db.close();
  }
});

test('a group stays provisional when its source save fails, keeps source decisions through transfer, and supports guarded Undo', async () => {
  const passage = 'At the stairs, Ada smiled for the last camera.\n\nAlone in the cab, she folded the speech into quarters.\n\nThe driver took the bridge.';
  const { session, local, repo, scope } = await story(async ({ task, messages }) => {
    if (task === 'narrative') return passage;
    if (task === 'situation-marker') {
      const refs = JSON.parse(messages[1].content).scenePositions;
      const starts = ['At the stairs', 'Alone in the cab', 'The driver'];
      return JSON.stringify({ sceneCuts: starts.map((start, index) => ({
        ref: refs.find((ref: { right: string }) => ref.right.startsWith(start)).ref,
        title: ['The stairs', 'The private ride', 'The bridge'][index],
        ...(index === 1 && { previousTitle: 'The stairs' }),
      })) });
    }
    return emptyPost;
  }, false, true);
  try {
    await session.appendPassage('The guests wanted one more photograph.');
    await session.sendNarrative();
    await vi.waitFor(() => expect(pendingSceneGroups(session.snapshot.source!, session.snapshot.derived)).toHaveLength(1), { timeout: 3500 });
    const { source, derived } = session.snapshot;
    const [group] = pendingSceneGroups(source!, derived);
    const basis = sceneReviewBasis(source!, derived, group);
    const choice = { ...group.proposals![1], title: 'Ride over the bridge' };
    const copy = copyPortableStory({ source: source!, derived });
    expect(pendingSceneGroups({ ...copy, id: 'pending-copy' }, copy.derived!)[0].proposals?.map(item => item.position.at))
      .toEqual(group.proposals?.map(item => item.position.at));
    const update = repo.update.bind(repo);
    const storage = vi.spyOn(repo, 'update').mockImplementationOnce((...args) =>
      args[0] === sourceKey(scope) ? Promise.reject(new Error('Synthetic save failure')) : update(...args));
    expect(await session.reviewSceneGroup(group, basis, choice)).toBe('Couldn’t save the review. Try again.');
    storage.mockRestore();
    expect(pendingSceneGroups(session.snapshot.source!, session.snapshot.derived)).toEqual([group]);
    expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(1);
    expect(await session.reviewSceneGroup(group, basis, choice)).toBeUndefined();
    const decided = session.snapshot.source!;
    expect(decided.sceneMarks?.filter(mark => mark.removed)).toHaveLength(2);
    const view = resolveScenes(decided, derived);
    expect(view.ranges[0].baseTitle).not.toBe('The stairs');
    expect(view.current?.baseTitle).toBe(choice.title);
    expect(view.ranges.flatMap(range => range.spans).filter(span => span.position.version === group.version).map(span => span.text).join(''))
      .toBe(passage);
    const [restored] = await decodeTransfer(new Blob([encodeTransfer({ source: decided, derived })]));
    expect(pendingSceneGroups({ ...restored, id: 'decided-copy' }, restored.derived!)).toHaveLength(0);
    expect(await session.undoScene()).toBe(true);
    expect(pendingSceneGroups(session.snapshot.source!, derived)).toEqual([group]);
    const handPlaced = group.proposals![0].position;
    expect(await session.saveScene(handPlaced, 'Manual stairs')).toBe(true);
    expect(await session.reviewSceneGroup(group, basis, choice)).toBe('This passage changed. Reopen the suggestions to review them.');
    const refreshed = sceneReviewBasis(session.snapshot.source!, derived, group);
    expect(await session.reviewSceneGroup(group, refreshed)).toBeUndefined();
    expect(resolveScenes(session.snapshot.source!, derived).current?.title).toBe('Manual stairs');
    expect(session.canUndoSceneGroup(group.id)).toBe(true);
    expect(await session.saveScene(group.proposals![2].position, 'Manual bridge')).toBe(true);
    expect(resolveScenes(session.snapshot.source!, derived).ranges.slice(1).map(range => range.title)).toEqual(['Manual stairs', 'Manual bridge']);
    await session.appendPassage('Ada drew a breath.');
    expect(await session.undoScene()).toBe(false);
    expect(pendingSceneGroups(session.snapshot.source!, derived)).toHaveLength(0);
  } finally {
    await session.lock();
    local.db.close();
  }
});

test('one exchange-wide review preserves the first successor and permits another change on the next turn', async () => {
  const previous = 'The briefing ended with three unsigned orders.';
  const input = 'Outside the briefing room, Jo packed the orders away.';
  const replies = [
    'In the private transport, Jo handed the case to Mae.\n\nDuring the elevator descent, they checked the lock.',
    'In the office, Mae greeted the director.',
    'They spoke quietly about the case.',
    'Jo confirmed the address.',
  ];
  const idea = { id: id(), text: 'Ask about the sealed case.', state: 'later' as const, updated: 1, duration: 'scene' as const };
  const markerRequests: Prompt[] = [];
  const narrativeRequests: { activeIdeas: string[] }[] = [];
  let firstResponse = '';
  const fetcher: typeof fetch = async (_url, init) => {
    const { stream, max_tokens, messages } = JSON.parse(String(init?.body));
    let content = emptyPost;
    if (stream) {
      narrativeRequests.push(JSON.parse(messages[1].content));
      content = replies[narrativeRequests.length - 1];
    } else if (max_tokens === 1024) {
      markerRequests.push(messages);
      const { currentPassage, scenePositions } = JSON.parse(messages[1].content);
      if (currentPassage.startsWith(input)) {
        firstResponse = '  ' + JSON.stringify({ sceneCuts: [
          { ref: scenePositions.find((item: { field: string }) => item.field === 'input').ref, title: 'Leaving the briefing room' },
          { ref: scenePositions.find((item: { right: string }) => item.right.startsWith('In the private transport')).ref, title: 'The private transport' },
          { ref: scenePositions.find((item: { right: string }) => item.right.startsWith('During the elevator descent')).ref, title: 'The elevator descent' },
          { ref: 'unlisted', title: 'unit-only-key' },
        ] }) + '\n';
        content = '<think>PRIVATE_REASONING</think>' + firstResponse;
      } else content = JSON.stringify({ sceneCuts: currentPassage === replies[1] ? [{ ref: scenePositions[0].ref, title: 'The office' }] : [] });
    } else if (messages[0].content.startsWith('Interpret the supplied')) content = '{"notes":[]}';
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content, reasoning_content: 'PRIVATE_REASONING' } }],
      ...(max_tokens === 1024 && { usage: { prompt_tokens: 150, completion_tokens: 20 }, cost: { usd: 0.001 } }) });
  };
  const { session, local, repo, scope } = await story(createCompletion(fetcher), true, true);
  const status = () => {
    const { source, derived } = session.snapshot;
    return ideaTimingStatus(source!.ideas[0], source!, derived).state;
  };
  const ranges = () => resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges.slice(1).map(range => range.title);
  const finishMarker = () => vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false), { timeout: 4500 });
  try {
    await session.appendPassage(previous);
    await session.updateIdea(idea, false, { kind: 'next-scene', automatic: true });
    session.draft('story', input);
    await session.sendNarrative();
    await finishMarker();
    const { source, derived } = session.snapshot;
    const [group] = pendingSceneGroups(source!, derived);
    const [departure, transport, elevator] = group.proposals!;
    expect(group.proposals?.map(cut => [cut.title, cut.position.field])).toEqual([
      ['Leaving the briefing room', 'input'], ['The private transport', 'prose'], ['The elevator descent', 'prose'],
    ]);
    expect(status()).toBe('wait');
    expect(ranges()).toEqual([]);
    const basis = sceneReviewBasis(source!, derived, group);
    expect(await session.reviewSceneGroup(group, basis, transport)).toBeUndefined();
    expect(ranges()).toEqual(['The private transport']);
    expect(status()).toBe('eligible');
    expect(narrativeRequests[0].activeIdeas).toEqual([]);
    const saved = await repo.source(scope);
    expect(saved.sceneMarks?.filter(mark => mark.removed).map(mark => mark.id)).toEqual([departure.id, elevator.id]);
    expect(admitSceneCuts(saved, derived, group, [{ ...departure, id: id(), position: { ...elevator.position, at: elevator.position.at + 1 } }]).cuts).toEqual([]);
    const chain = source!.turns.at(-1)!.operation!;
    const sourceTrace = session.diagnostics.list().find(trace => trace.task === 'situation-marker' && trace.model)!;
    expect(sourceTrace).toMatchObject({ request: { messages: markerRequests[0] }, response: firstResponse.replace('unit-only-key', '[redacted]'),
      transport: 'received', usage: { input: 150, output: 20, costUsd: 0.001 },
      scenes: [{ committed: 0, provisional: 3, evidence: [
        { ref: departure.ref, title: departure.title, result: 'provisional' },
        { ref: transport.ref, title: transport.title, result: 'provisional' },
        { ref: elevator.ref, title: elevator.title, result: 'provisional' },
        { ref: 'unlisted', result: 'rejected', reason: 'Position reference was not supplied' },
      ] }],
    });
    expect(JSON.parse(markerRequests[0][1].content)).toMatchObject({
      previousEnding: previous, currentPassage: input + '\n\n' + replies[0], scenePositions: expect.any(Array),
    });
    const fullExport = session.diagnostics.copy(chain, true);
    expect(fullExport).not.toMatch(/unit-only-key|PRIVATE_REASONING|authorization/i);
    expect(JSON.parse(fullExport)).toContainEqual(expect.objectContaining({ providerCall: false, stage: 'Author review', outcome: 'confirmed',
      scenes: [expect.objectContaining({ disposition: 'confirmed', review: expect.objectContaining({
        selected: expect.objectContaining({ ref: transport.ref }),
        accepted: [expect.objectContaining({ ref: transport.ref })],
        rejected: [expect.objectContaining({ ref: departure.ref }), expect.objectContaining({ ref: elevator.ref })],
      }) })],
    }));
    expect(JSON.parse(fullExport).find((trace: { stage?: string }) => trace.stage === 'Author review')).not.toHaveProperty('request');
    expect(JSON.parse(fullExport).find((trace: { stage?: string }) => trace.stage === 'Author review')).not.toHaveProperty('response');
    expect(session.diagnostics.copy(chain, false)).not.toMatch(/private transport|briefing room|elevator descent|Position reference was not supplied/);
    expect(session.diagnostics.usage()['situation-marker']?.attempts).toBe(1);
    await session.sendNarrative();
    await finishMarker();
    expect(ranges()).toEqual(['The private transport', 'The office']);
    expect(narrativeRequests[1].activeIdeas).toEqual([idea.text]);
    expect(session.snapshot.source!.ideas[0].activation?.firstUsed).toBe(session.snapshot.source!.turns.at(-1)!.id);
    for (let index = 2; index < replies.length; index++) {
      await session.sendNarrative();
      await finishMarker();
      expect(ranges()).toEqual(['The private transport', 'The office']);
      expect(narrativeRequests[index].activeIdeas).toEqual([]);
    }
  } finally { await session.lock(); local.db.close(); }
}, 20_000);

test.each(['provider switch', 'source navigation', 'lock', 'stop marker', 'predecessor edit'] as const)(
  'a retained marker cannot publish after %s', async action => {
    let settle!: (value: string) => void;
    let signal: AbortSignal | undefined;
    const { session, local, repo, scope } = await story(async options => {
      if (options.task === 'narrative') return 'At dawn Ada unlocked the archives.';
      if (options.task !== 'situation-marker') return emptyPost;
      signal = options.signal;
      return new Promise(resolve => { settle = resolve; });
    }, false, true);
    try {
      await session.appendPassage('Ada signed the log and went home.');
      const old = session.snapshot.source!.turns[0];
      await session.sendNarrative();
      await vi.waitFor(() => expect(signal).toBeDefined());
      if (action === 'provider switch') {
        const settings = session.snapshot.globals.settings;
        await session.settings({ ...settings, model: { provider: 'openrouter', id: 'new-fixture' } });
      } else if (action === 'source navigation') await session.open();
      else if (action === 'lock') await session.lock();
      else if (action === 'stop marker') session.cancel('situation-marker');
      else await session.editTurn(old.version, '', 'Ada never signed the log.');
      expect(signal!.aborted).toBe(true);
      settle('{"sceneCuts":[{"ref":"p1","title":"Obsolete archives"}]}');
      await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false));
      if (action !== 'lock') expect((await repo.derived(scope)).value.sceneObservations ?? []).toEqual([]);
    } finally {
      settle?.('{"sceneCuts":[]}');
      await session.lock();
      local.db.close();
    }
  });

test('a marker save failure leaves Narrative and visible Post intact and reports no committed cut', async () => {
  let release!: (value: string) => void;
  const { session, local, repo, scope } = await story(async ({ task }) => {
    if (task === 'narrative') return 'The ferry was halfway across.';
    if (task === 'situation-marker') return new Promise(resolve => { release = resolve; });
    return '{"reply":"I would keep the crossing quiet.","importance":"critical"}';
  }, false, true);
  try {
    await session.appendPassage('The hearing ended.');
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.source?.writing.at(-1)?.text).toBe('I would keep the crossing quiet.'));
    const update = repo.update.bind(repo);
    const failed = vi.spyOn(repo, 'update').mockImplementation((...args) => args[0] === derivedKey(scope)
      ? Promise.reject(new Error('Synthetic derived save failure')) : update(...args));
    release('{"sceneCuts":[{"ref":"p1","title":"The crossing"}]}');
    await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false), { timeout: 3500 });
    failed.mockRestore();
    expect(session.snapshot.error).toBe('');
    expect(session.snapshot.source?.turns.at(-1)?.prose).toBe('The ferry was halfway across.');
    expect(session.postStatus(session.snapshot.source!.turns.at(-1)!)).toBe('admitted');
    expect(resolveScenes(session.snapshot.source!, session.snapshot.derived).ranges).toHaveLength(1);
    expect(session.diagnostics.list().find(trace => trace.task === 'situation-marker')).toMatchObject({
      outcome: 'local save failed', scenes: [{ sent: 1, committed: 0, skip: 'save failed' }],
    });
  } finally {
    release?.('{"sceneCuts":[]}');
    await session.lock();
    local.db.close();
  }
});

test('the retained marker uses the authorized Custom wire settings and revocation cancels its response', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic custom marker');
  const endpoint = 'https://marker-test.invalid/story/chat/completions';
  const requests: { url: string; init?: RequestInit; body: ReturnType<typeof wire> }[] = [];
  let resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  const complete = createCompletion(async (participating, init) => {
    const body = JSON.parse(String(init?.body)) as ReturnType<typeof wire>;
    requests.push({ url: String(participating), init, body });
    if (body.max_tokens === 1024) await held;
    const content = body.stream ? 'At dawn Ada opened the archive.' : body.max_tokens === 1024 ? '{"sceneCuts":[{"ref":"p1"}]}' : emptyPost;
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  try {
    await session.create('The archive', 'story');
    await session.appendPassage('Ada closed the ledger and went home.');
    const settings = session.snapshot.globals.settings;
    await session.settings({ ...settings, model: { provider: 'custom', id: 'chosen-marker-model',
      parameters: { temperature: 0.4, reasoning: { enabled: false } } },
      custom: { baseUrl: 'https://marker-test.invalid/story', key: 'fixture-custom-marker-key', binding: id() } });
    await session.sendNarrative();
    expect(requests).toHaveLength(0);
    expect(session.authorizeSavedCustom(endpoint)).toBe('');
    await session.sendNarrative();
    await vi.waitFor(() => expect(requests).toHaveLength(3));
    const marker = requests.find(request => request.body.max_tokens === 1024)!;
    expect(marker.url).toBe(endpoint);
    expect(marker.body).toMatchObject({ model: 'chosen-marker-model', stream: false, temperature: 0.4, reasoning: { enabled: false } });
    expect(new Headers(marker.init?.headers).get('authorization')).toBe('Bearer fixture-custom-marker-key');
    session.revokeCustom(endpoint);
    expect(marker.init?.signal?.aborted).toBe(true);
    resume();
    await vi.waitFor(() => expect(session.busy('situation-marker')).toBe(false));
    expect(session.snapshot.derived.sceneObservations).toBeUndefined();
    expect(requests).toHaveLength(3);
  } finally {
    resume();
    await session.lock();
    local.db.close();
    vi.unstubAllGlobals();
  }
});

test('retry replaces an older reply in place, keeps subsequent exchanges and invalidates a floating summary', async () => {
  const packets: string[] = [];
  let answer = '';
  const { local, repo, session, scope } = await story(async ({ task, messages }) => {
    if (task === 'summary') return '{"text":"Floating summary of the two replies."}';
    if (task !== 'brainstorm') throw new Error('Only Brainstorm is expected');
    packets.push(messages[1].content);
    return answer;
  });
  try {
    const send = async (text: string, response: object) => {
      answer = JSON.stringify(response);
      expect(await session.discuss('brainstorm', undefined, undefined, text)).toBe(true);
      return session.snapshot.source!.brainstorm.at(-1)!;
    };
    const old = await send('Find a new use for the bell.', { reply: '', ideas: [{ text: 'Signal incoming tide.' }] });
    const saved = session.snapshot.source!.ideas[0];
    await session.updateIdea({ ...saved, text: 'Signal the spring tide.' });
    const later = await send('Retain the map on the wall.', { reply: 'Later reply sentinel.', changes: [{ kind: 'next', text: 'Keep the window open.' }] });
    await session.decide(later.proposals![0], 'accepted');
    await session.summarize();
    const previous = session.snapshot.derived.summary!;
    expect(previous.revision).toBe(currentSummaryRevision(session.snapshot.source!, session.snapshot.derived));
    session.draft('brainstorm', 'Unsent independent draft.');
    answer = JSON.stringify({ reply: '', ideas: [{ text: 'Signal incoming tide.' }, { text: 'Ring when a visitor arrives.' }] });
    expect(await session.retryReply(scope, 'brainstorm', old)).toBe(true);
    const current = await repo.source(scope);
    const fresh = current.brainstorm.find(row => row.id === old.id)!;
    expect(fresh).toMatchObject({ id: old.id, replyTo: old.replyTo, at: old.at, text: '', revision: expect.any(String) });
    expect(fresh.operation).not.toBe(old.operation);
    expect(current.brainstorm.at(-1)).toEqual(later);
    expect(JSON.parse(packets.at(-1)!).currentAuthor).toBe('Find a new use for the bell.');
    expect(packets.at(-1)).not.toMatch(/Later reply sentinel|Retain the map|Unsent independent/);
    expect(current.ideas.map(idea => idea.text)).toEqual(['Signal the spring tide.', 'Ring when a visitor arrives.']);
    expect(current.directions.at(-1)?.text).toBe('Keep the window open.');
    expect(await session.acceptSummary()).toBe(false);
    expect(session.snapshot.error).toMatch(/current discussion/);
    expect(session.snapshot.drafts.brainstorm).toBe('Unsent independent draft.');
    expect(session.diagnostics.list().some(trace => trace.chain === old.operation)).toBe(true);
    expect(session.diagnostics.list().some(trace => trace.chain === fresh.operation)).toBe(true);
  } finally { await session.lock(); local.db.close(); }
});

test('retry leaves the latest reply intact on transport failure, cancellation, obsolete authority and failed save', async () => {
  const pending: ((response: string) => void)[] = [];
  let mode: 'original' | 'failure' | 'wait' | 'replacement' = 'original';
  const { local, repo, session, scope } = await story(async ({ task }) => {
    if (task === 'foundation') return '{"characters":[]}';
    if (mode === 'failure') throw new Error('Synthetic offline provider failure');
    if (mode === 'wait') return new Promise(resolve => pending.push(resolve));
    return mode === 'original' ? '{"reply":"Original reply stays."}' : '{"reply":"Only this replacement persists."}';
  });
  try {
    await session.discuss('writing', undefined, undefined, 'How should we open?');
    const reply = session.snapshot.source!.writing.at(-1)!;
    const original = async () => expect((await repo.source(scope)).writing.at(-1)).toEqual(reply);
    mode = 'failure';
    expect(await session.retryReply(scope, 'writing', reply)).toBe(false);
    await original();
    mode = 'wait';
    const cancelled = session.retryReply(scope, 'writing', reply);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(await session.retryReply(scope, 'writing', reply)).toBe(false);
    session.cancel('discuss');
    pending[0]('{"reply":"Late cancelled reply."}');
    expect(await cancelled).toBe(false);
    await original();
    const stale = session.retryReply(scope, 'writing', reply);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    await session.changeSource(source => ({ ...source, facts: [{ id: 'new-fact', text: 'The kettle is brass.' }] }));
    pending[1]('{"reply":"Outdated reply."}');
    expect(await stale).toBe(false);
    await original();
    mode = 'replacement';
    const commit = local.commit.bind(local);
    const fail = vi.spyOn(local, 'commit').mockImplementation(async (...args) => {
      if (args[0].some(([key]) => key === sourceKey(scope))) throw new DOMException('Synthetic save failure', 'QuotaExceededError');
      return commit(...args);
    });
    expect(await session.retryReply(scope, 'writing', reply)).toBe(false);
    await original();
    fail.mockRestore();
    session.draft('writing', 'Unsent reply typed independently.');
    expect(await session.retryReply(scope, 'writing', reply)).toBe(true);
    expect((await repo.source(scope)).writing.at(-1)).toMatchObject({ id: reply.id, text: 'Only this replacement persists.' });
    expect(session.snapshot.drafts.writing).toBe('Unsent reply typed independently.');
  } finally { await session.lock(); local.db.close(); }
});

test('retry does not repeat an automatic idea save the author undid, including after reopen', async () => {
  let attempt = 0;
  const complete: Completion = async () => JSON.stringify({
    reply: ++attempt === 1 ? 'A possible idea.' : 'A fresh answer to the question.',
    ideas: [{ text: 'Ring a bell at low tide.' }, ...(attempt > 2 ? [{ text: 'Hide the clapper.' }] : [])],
  });
  const { local, session, scope } = await story(complete);
  let reopened: Session | undefined;
  try {
    await session.discuss('brainstorm', undefined, undefined, 'What belongs at the harbor?');
    await session.undo(session.snapshot.source!.receipts[0]);
    const original = session.snapshot.source!.brainstorm.at(-1)!;
    expect(session.snapshot.source!.ideas).toEqual([]);
    expect(await session.retryReply(scope, 'brainstorm', original)).toBe(true);
    expect(session.snapshot.source!.brainstorm.at(-1)).toMatchObject({ text: 'A fresh answer to the question.', proposals: [] });
    expect(session.snapshot.source!.ideas).toEqual([]);
    expect(session.snapshot.source!.receipts).toEqual([]);

    const [portable] = await session.exportStories(scope);
    const [restored] = await decodeTransfer(new Blob([encodeTransfer(portable)]));
    await session.lock();
    const repo = await Repository.unlock(local, 'synthetic writing test');
    reopened = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
    await reopened.open((await repo.globals()).entries[0]);
    const replacement = reopened.snapshot.source!.brainstorm.at(-1)!;
    expect(await reopened.retryReply(scope, 'brainstorm', replacement)).toBe(true);
    expect((await repo.source(scope)).ideas.map(idea => idea.text)).toEqual(['Hide the clapper.']);
    expect((await repo.source(scope)).receipts).toHaveLength(1);

    const { derived: _derived, ...importedSource } = restored;
    const imported = await reopened.create('Imported undo', 'story', fresh => ({ ...importedSource, id: fresh.id }));
    expect(imported).toBeTruthy();
    const restoredReply = reopened.snapshot.source!.brainstorm.at(-1)!;
    expect(await reopened.retryReply(reopened.snapshot.source!.id, 'brainstorm', restoredReply)).toBe(true);
    expect(reopened.snapshot.source!.ideas.map(idea => idea.text)).toEqual(['Hide the clapper.']);
    await reopened.discuss('brainstorm', undefined, undefined, 'Ask independently about the harbor bell.');
    expect(reopened.snapshot.source!.ideas.some(idea => idea.text === 'Ring a bell at low tide.')).toBe(true);
  } finally { await reopened?.lock(); await session.lock(); local.db.close(); }
});

for (const surface of ['brainstorm', 'project'] as const) test(`R03 Undo holds across changed schedules in ${surface}`, async () => {
  const text = 'Ring a bell at low tide.';
  const originalIdea = { text, start: 'later-story' };
  const changed = { text, start: surface === 'project' ? 'maybe' : 'next-scene' };
  const longer = { ...originalIdea, duration: 'scene' };
  const responses = [[originalIdea], [changed, { text: 'Hide the clapper.' }], [longer], [originalIdea, longer], [originalIdea]];
  let attempt = 0;
  const complete: Completion = async () => JSON.stringify({ reply: `New reply ${attempt + 1}.`, ideas: responses[attempt++] });
  const { local, session } = await story(complete);
  let reopened: Session | undefined;
  const reply = (active: Session) => active.snapshot.source!.brainstorm.at(-1)!;
  try {
    if (surface === 'project') await session.create('Harbor Story Builder', 'project');
    else await session.appendPassage('They reached the harbor.');
    const scope = session.snapshot.source!.id;
    await session.discuss('brainstorm', undefined, undefined, 'What belongs at the harbor?');
    expect(session.snapshot.source!.ideas.map(idea => idea.text)).toEqual([text]);
    await session.undo(session.snapshot.source!.receipts[0]);
    expect(await session.retryReply(scope, 'brainstorm', reply(session))).toBe(true);
    expect(session.snapshot.source!.ideas.map(idea => idea.text)).toEqual(['Hide the clapper.']);
    expect(reply(session).proposals).toContainEqual(expect.objectContaining({ text, timing: expect.objectContaining({ kind: changed.start }) }));

    await session.lock();
    const repo = await Repository.unlock(local, 'synthetic writing test');
    reopened = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
    await reopened.open((await repo.globals()).entries.find(entry => entry.id === scope)!);
    expect(await reopened.retryReply(scope, 'brainstorm', reply(reopened))).toBe(true);
    expect((await repo.source(scope)).ideas.map(idea => idea.text)).toEqual(['Hide the clapper.']);
    expect(reply(reopened).proposals).toContainEqual(expect.objectContaining({ text, duration: 'scene', timing: { kind: 'later-story' } }));

    const [portable] = await reopened.exportStories(scope);
    const encoded = surface === 'project' ? await encodeBackup([portable], 'synthetic undo backup') : encodeTransfer(portable);
    const [restored] = await decodeTransfer(new Blob([encoded]), 'synthetic undo backup');
    const { derived: _derived, ...source } = restored;
    await reopened.create('Imported harbor', source.kind, fresh => ({ ...source, id: fresh.id }));
    expect(await reopened.retryReply(reopened.snapshot.source!.id, 'brainstorm', reply(reopened))).toBe(true);
    expect(reply(reopened).proposals?.filter(item => item.text === text)).toEqual([
      expect.objectContaining({ duration: 'scene', timing: { kind: 'later-story' } }),
    ]);
    expect(reopened.snapshot.source!.ideas.map(idea => idea.text)).toEqual(['Hide the clapper.']);
    if (surface === 'brainstorm') {
      await reopened.discuss('brainstorm', undefined, undefined, 'Ask independently about the bell.');
      expect(reopened.snapshot.source!.ideas.map(idea => idea.text)).toEqual(['Hide the clapper.', text]);
    } else {
      const option = reply(reopened).proposals!.find(item => item.text === text)!;
      expect(await reopened.decide(option, 'accepted')).toBe(true);
      expect(reopened.snapshot.source!.ideas).toContainEqual(expect.objectContaining({ text, duration: 'scene' }));
    }
  } finally { await reopened?.lock(); await session.lock(); local.db.close(); }
});

test('R03 Retry preserves the receipt and omits an already applied targeted update', async () => {
  const text = 'Ring a bell at low tide.';
  const request = 'When should we use the linked idea?';
  let result: Record<string, unknown> | undefined;
  let attempt = 0;
  const { local, repo, session, scope } = await story(async () => JSON.stringify({
    reply: `A fresh reply ${++attempt}.`, ideas: result ? [{ target: 'bell', text, ...result }] : [],
  }));
  const reply = () => session.snapshot.source!.writing.at(-1)!;
  const retry = () => session.retryReply(scope, 'writing', reply());
  const pending = () => reply().proposals?.filter(item => !session.snapshot.source!.receipts.some(receipt => receipt.id === item.id)) ?? [];
  try {
    await session.changeSource(source => ({ ...source, ideas: [{ id: 'bell', text, state: 'later', timing: { kind: 'later-story' },
      updated: 1, revision: 'initial-revision' }] }));
    await session.discuss('writing', 'bell', undefined, request);
    result = { start: 'maybe' };
    expect(await retry()).toBe(true);
    expect(pending()).toHaveLength(1);
    const [first] = pending();
    expect(await session.decide(first, 'accepted', 'later', undefined, 'permanent', { kind: 'maybe' })).toBe(true);
    const applied = await repo.source(scope);
    expect(applied.ideas[0]).toMatchObject({ timing: { kind: 'maybe' }, duration: 'permanent' });
    expect(await retry()).toBe(true);
    expect(reply()).toMatchObject({ text: 'A fresh reply 3.', proposals: [first] });
    expect((await repo.source(scope)).ideas).toEqual(applied.ideas);
    expect((await repo.source(scope)).receipts).toEqual(applied.receipts);

    result = { text: 'Ring it twice at low tide.', duration: 'few-turns' };
    expect(await retry()).toBe(true);
    const [stale] = pending();
    expect(stale).toMatchObject({ text: result.text, duration: 'few-turns' });
    await session.updateIdea({ ...session.snapshot.source!.ideas[0], text: 'Ring it only once.' });
    expect(await session.decide(stale, 'accepted')).toBe(false);
    session.discardEdit();
    expect(await retry()).toBe(true);
    expect(pending()[0].id).not.toBe(stale.id);
    expect(await session.decide(pending()[0], 'accepted')).toBe(true);
    expect((await repo.source(scope)).ideas[0]).toMatchObject({ text: result.text, duration: 'few-turns', timing: { kind: 'maybe' } });
    expect(await retry()).toBe(true);
    expect(pending()).toEqual([]);

    result = { text: 'Ring it twice at low tide.', start: 'next-scene' };
    await session.appendPassage('They crossed to the pier.');
    expect(await retry()).toBe(true);
    expect(await session.decide(pending()[0], 'accepted', 'later', undefined, undefined,
      { kind: 'next-scene', automatic: true })).toBe(true);
    const scheduled = (await repo.source(scope)).ideas[0];
    expect(await retry()).toBe(true);
    expect(pending()).toEqual([]);
    expect((await repo.source(scope)).ideas[0]).toEqual(scheduled);
    await session.appendPassage('They entered the boathouse.');
    const turn = session.snapshot.source!.turns.at(-1)!;
    await session.saveScene({ turnId: turn.id, version: turn.version, field: 'prose', at: 0 }, 'Inside the boathouse');
    expect(await retry()).toBe(true);
    expect(pending()[0]).toMatchObject({ timing: { kind: 'next-scene' } });

    await session.updateIdea({ ...session.snapshot.source!.ideas[0], state: 'now' });
    result = { text: 'Ring it twice at low tide.' };
    const active = (await repo.source(scope)).ideas[0];
    expect(await retry()).toBe(true);
    expect(pending()).toEqual([]);
    expect((await repo.source(scope)).ideas[0]).toEqual(active);
    result = { state: 'done' };
    expect(await retry()).toBe(true);
    expect(pending()[0]).toMatchObject({ target: 'bell', state: 'done' });
    expect(await session.decide(pending()[0], 'accepted')).toBe(true);
    expect((await repo.source(scope)).ideas[0].state).toBe('done');
  } finally { await session.lock(); local.db.close(); }
});

for (const scenario of ['done', 'timing', 'pending'] as const) test(`retry preserves a distinct ${scenario} proposal for author review`, async () => {
  let attempt = 0;
  const text = 'Ring a bell at low tide.';
  const proposal = scenario === 'done' ? { target: 'existing', state: 'done' }
    : scenario === 'timing' ? { target: 'existing', text, start: 'maybe' } : { text };
  const { local, repo, session, scope } = await story(async () => JSON.stringify({
    reply: ++attempt === 1 ? 'The first thought.' : 'A fresh answer.',
    ideas: attempt > 1 || scenario === 'pending' ? [proposal] : [],
    changes: [{ kind: 'fact', text: 'The bell is brass.' }],
  }));
  try {
    if (scenario !== 'pending') await session.changeSource(source => ({ ...source, ideas: [{
      id: 'existing', text, state: scenario === 'done' ? 'now' : 'later', updated: 1, revision: 'existing-revision',
      ...(scenario === 'timing' && { timing: { kind: 'later-story' as const } }),
    }] }));
    await session.discuss('writing', undefined, undefined, 'What should happen at the bell?');
    const original = session.snapshot.source!.writing.at(-1)!;
    await session.decide(original.proposals!.find(item => item.kind === 'fact')!, 'accepted');
    const before = await repo.source(scope);
    expect(await session.retryReply(scope, 'writing', original)).toBe(true);
    const saved = await repo.source(scope);
    expect(saved.receipts).toEqual(before.receipts);
    expect(saved.facts).toEqual(before.facts);
    expect(saved.ideas).toEqual(before.ideas);
    const offers = saved.writing.flatMap(row => row.proposals ?? []).filter(item => item.kind === 'idea');
    expect(offers).toHaveLength(1);
    expect(offers[0].id).not.toBe(original.proposals?.find(item => item.kind === 'idea')?.id);
    expect(offers[0]).toMatchObject(scenario === 'done' ? { target: 'existing', text, state: 'done' }
      : scenario === 'timing' ? { target: 'existing', text, timing: { kind: 'maybe' } } : { text });
    await session.decide(offers[0], 'accepted');
    const applied = await repo.source(scope);
    expect(applied.ideas).toHaveLength(1);
    if (scenario === 'done') expect(applied.ideas[0].state).toBe('done');
    if (scenario === 'timing') expect(applied.ideas[0].timing?.kind).toBe('maybe');
    expect(applied.receipts).toHaveLength(2);
  } finally { await session.lock(); local.db.close(); }
});

test('retry expires only the replaced hidden Post observation after its replacement saves', async () => {
  let mode: 'original' | 'older' | 'failure' | 'hold' | 'replace' = 'original';
  const narratives: Prompt[] = [];
  let finish: ((response: string) => void) | undefined;
  const { local, repo, scope, session } = await story(async ({ task, messages }) => {
    if (task === 'narrative') { narratives.push(messages); return 'The guests arrive at the hall.'; }
    if (task !== 'post') return emptyPost;
    if (mode === 'failure') throw new Error('Synthetic offline Post');
    if (mode === 'hold') return new Promise(resolve => { finish = resolve; });
    if (mode === 'older') return '{"reply":"A fresh look at the older passage."}';
    if (mode === 'replace') return '{"reply":"Make it a wedding.","importance":"trivial"}';
    return '{"reply":"Make it a funeral.","importance":"worthwhile","ideas":[{"text":"Leave the lantern at the gate."}]}';
  });
  try {
    const older = fixtureTurn('older', 'An older retained passage.');
    const oldPost: Message = { id: 'old', kind: 'partner', text: 'Old visible reaction.', post: older.version, at: 1 };
    await session.changeSource(source => ({ ...source, turns: [older], writing: [oldPost],
      partnership: { ...source.partnership, participation: { conversation: 'quiet', ideas: 'selective' } } }));
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.source!.writing).toHaveLength(2));
    const original = session.snapshot.source!.writing.at(-1)!;
    const observation = () => session.diagnostics.list().find(trace => trace.chain === original.operation && trace.task === 'post')?.post?.observation;
    await vi.waitFor(() => expect(observation()).toBe('available'));
    mode = 'older';
    expect(await session.retryReply(scope, 'writing', oldPost)).toBe(true);
    expect(observation()).toBe('available');
    mode = 'failure';
    expect(await session.retryReply(scope, 'writing', original)).toBe(false);
    expect(observation()).toBe('available');
    mode = 'hold';
    const cancelled = session.retryReply(scope, 'writing', original);
    await vi.waitFor(() => expect(finish).toBeDefined());
    session.cancel('post');
    finish!('{"reply":"Make it a wedding."}');
    expect(await cancelled).toBe(false);
    expect(observation()).toBe('available');
    mode = 'replace';
    const commit = local.commit.bind(local);
    const failedSave = vi.spyOn(local, 'commit').mockImplementation(async (...args) => {
      if (args[0].some(([key]) => key === sourceKey(scope))) throw new DOMException('Synthetic save failure', 'QuotaExceededError');
      return commit(...args);
    });
    expect(await session.retryReply(scope, 'writing', original)).toBe(false);
    failedSave.mockRestore();
    expect(observation()).toBe('available');
    expect((await repo.source(scope)).writing.at(-1)).toEqual(original);
    expect(await session.retryReply(scope, 'writing', original)).toBe(true);
    await session.sendNarrative();
    expect(narratives).toHaveLength(2);
    expect(JSON.stringify(narratives[1])).toContain('Make it a wedding.');
    expect(JSON.stringify(narratives[1])).not.toContain('Make it a funeral.');
    expect(observation()).toBe('expired');
  } finally { await session.lock(); local.db.close(); }
});

test('automatic reply retry uses the original retained passage and discussion without generating narrative', async () => {
  const requests: { task: Task; data: Record<string, unknown> }[] = [];
  const { local, repo, session, scope } = await story(async ({ task, messages }) => {
    requests.push({ task, data: JSON.parse(messages[1].content) });
    return '{"reply":"A direct reading of that exchange.","importance":"trivial"}';
  });
  try {
    const first = { ...fixtureTurn('old', 'The lantern was replaced.'), discussion: 'combined' };
    const take: Message = { id: 'take', post: first.version, kind: 'partner', at: 2, text: 'Original reaction.', operation: 'old-post' };
    await session.changeSource(source => ({ ...source, turns: [first, fixtureTurn('later', 'They left the harbor afterward.')],
      writing: [
        { id: 'combined', kind: 'author', at: 1, text: 'Could the lantern be a clue?' },
        take,
        { id: 'later-discussion', kind: 'author', at: 3, text: 'Do not include this later message.' },
      ] }));
    expect(await session.retryReply(scope, 'writing', take)).toBe(true);
    expect(requests.map(item => item.task)).toEqual(['post']);
    expect(requests[0].data.currentAuthor).toBe('Could the lantern be a clue?');
    expect(JSON.stringify(requests[0].data)).toContain(first.prose);
    expect(JSON.stringify(requests[0].data)).not.toMatch(/Original reaction|left the harbor|later message/);
    expect((await repo.source(scope)).writing[1]).toMatchObject({ id: 'take', post: 'old', text: 'A direct reading of that exchange.' });
    expect(session.diagnostics.list()[0].post?.reply?.route).toBe('visible');
  } finally { await session.lock(); local.db.close(); }
});

for (const surface of ['writing', 'brainstorm', 'project'] as const) test(`discussion rollback preserves accepted effects in ${surface}`, async () => {
  let last = '';
  const { local, repo, session } = await story(async ({ task, messages }) => {
    if (task === 'summary') return '{"text":"The summary preserves an accepted decision."}';
    if (task === 'foundation') return '{"characters":[]}';
    last = messages[1].content;
    return '{"reply":"A considered response.","ideas":[{"text":"The lock had a previous owner."}],"changes":[{"kind":"fact","text":"The lock is brass."}]}';
  });
  try {
    if (surface === 'project') await session.create('Synthetic setup project', 'project');
    const workspace = surface === 'writing' ? surface : 'brainstorm';
    const scope = session.snapshot.source!.id;
    if (surface !== 'project') await session.appendPassage('A retained passage.');
    const independent = workspace === 'writing' ? 'brainstorm' : 'writing';
    await session.discuss(independent, undefined, undefined, 'Independent workspace message.');
    await session.discuss(workspace, undefined, undefined, 'The starting question.');
    const keep = session.snapshot.source![workspace].at(-1)!;
    await session.discuss(workspace, undefined, undefined, 'Discard this later question.');
    if (workspace === 'brainstorm') {
      await session.summarize();
      await session.acceptSummary();
    }
    const terminal = session.snapshot.source![workspace].findLast(row => row.kind === 'partner')!;
    await session.decide(terminal.proposals!.find(proposal => proposal.kind === 'fact')!, 'accepted');
    session.draft(workspace, 'Keep this draft.');
    const prior = session.snapshot.source!;
    const traces = session.diagnostics.list();
    const preview = session.discussionRollback(scope, workspace, keep)!;
    expect(preview.removed).toHaveLength(2);
    expect(await session.rollbackDiscussion(preview)).toBe(true);
    expect(await session.rollbackDiscussion(preview)).toBe(false);
    expect(session.discussionRollback(scope, workspace, keep)).toBeUndefined();
    const saved = await repo.source(scope);
    expect(saved[workspace].filter(row => row.kind === 'summary')).toEqual(prior[workspace].filter(row => row.kind === 'summary'));
    expect(saved[workspace].some(row => row.id === terminal.id || row.text === 'Discard this later question.')).toBe(false);
    for (const key of ['ideas', 'receipts', 'facts', 'directions', 'turns'] as const) expect(saved[key]).toEqual(prior[key]);
    expect(saved[independent]).toEqual(prior[independent]);
    expect(session.snapshot.drafts[workspace]).toBe('Keep this draft.');
    expect(session.diagnostics.list()).toEqual(traces);
    await session.discuss(workspace, undefined, undefined, 'A new question after rollback.');
    expect(last).not.toContain('Discard this later question.');
  } finally { await session.lock(); local.db.close(); }
});

test('fresh document Retry keeps the earlier review and excludes discussion after the original request', async () => {
  const packets: Prompt[] = [];
  let setupCount = 0;
  const { local, session } = await story(async ({ task, messages }) => {
    if (task === 'foundation') return '{"characters":[]}';
    packets.push(messages);
    if (!messages[0].content.includes('For this setup request')) return '{"reply":"A later exchange."}';
    const number = ++setupCount;
    return JSON.stringify({ reply: 'Opening proposal ' + number, changes: [{ kind: 'opening', text: 'Opening ' + number }] });
  });
  try {
    await session.create('Lantern generator', 'project', source => ({ ...source, foundation: 'A saved charter.' }));
    await session.discuss('brainstorm', undefined, undefined, 'A premise before setup.');
    expect(await session.suggestProject('opening')).toBe(true);
    const original = session.snapshot.source!.brainstorm.at(-1)!;
    const initial = session.snapshot.source!.brainstorm.find(row => row.id === original.replyTo)!;
    await session.decide(original.proposals![0], 'accepted');
    await session.discuss('brainstorm', undefined, undefined, 'A private later message.');
    expect(await session.requestDocument({ field: 'opening' }, 'fresh', '', '', initial)).toBe(true);
    const latest = session.snapshot.source!;
    expect(latest).toMatchObject({ foundation: 'A saved charter.', opening: 'Opening 1' });
    expect(latest.brainstorm.find(row => row.id === original.id)).toEqual(original);
    expect(latest.brainstorm.at(-1)?.proposals?.map(offer => offer.text)).toEqual(['Opening 2']);
    expect(packets.at(-1)?.[0].content).toContain('Write the document afresh');
    expect(packets.at(-1)?.[1].content).toContain('A premise before setup.');
    expect(packets.at(-1)?.[1].content).not.toMatch(/Opening proposal 1|A private later message|A saved charter|Opening 1/);
  } finally { await session.lock(); local.db.close(); }
});

test('rollback passages and superseded Posts are recoverable only in the unlocked Session', async () => {
  const { local, repo, session, scope } = await story(async () => '{"reply":""}');
  const prefix = fixtureTurn('prefix-rollback', 'Keep this story passage.');
  const end = fixtureTurn('end-rollback', 'Discarded passage marker.');
  const old: Message = { id: 'discarded-reaction', kind: 'partner', at: 4, text: 'Discarded Post marker.', post: end.version };
  const independent: Message = { id: 'independent', kind: 'author', at: 5, text: 'Independent author note.',
    anchor: { version: end.version, ordinal: 2, preview: 'Historical turn' } };
  const entry = session.snapshot.globals.entries[0];
  try {
    await session.changeSource(source => ({ ...source, turns: [prefix, end], released: [prefix.version],
      writing: [{ ...old, id: 'retained-reaction', text: 'Retained Post.', post: prefix.version }, old, independent] }));
    await session.rollback(prefix.version);
    expect(session.rolledBackPassages).toEqual([end]);
    expect(session.earlierWritingReactions(session.snapshot.source!)).toEqual([old]);
    expect((await repo.drafts(scope)).alternate).toBeUndefined();
    expect((await repo.source(scope)).writing.map(row => row.id)).toEqual(['retained-reaction', independent.id]);
    await session.open();
    await session.open(entry);
    expect(session.rolledBackPassages).toEqual([end]);
    await session.restore();
    expect((await repo.source(scope)).writing.map(row => row.id)).toEqual(['retained-reaction', old.id, independent.id]);
    expect((await repo.source(scope)).turns).toEqual([prefix, end]);

    await session.editTurn(end.version, '', 'Replacement passage stays.');
    expect(session.earlierWritingReactions(session.snapshot.source!)).toMatchObject([old]);
    await session.rollback(prefix.version);
    const [portable] = await session.exportStories(scope);
    expect(encodeTransfer(portable)).not.toMatch(/Discarded Post marker|Discarded passage marker|Replacement passage stays/);
    const backup = await encodeBackup([portable], 'synthetic backup check');
    const [restored] = await decodeTransfer(new Blob([backup]), 'synthetic backup check');
    expect(restored.writing.map(row => row.text)).toEqual(['Retained Post.', independent.text]);
    expect(restored.turns.map(row => row.prose)).toEqual([prefix.prose]);
    await session.lock();
    const unlocked = await Repository.unlock(local, 'synthetic writing test');
    const reopened = new Session(unlocked, await unlocked.globals(), await unlocked.read<Activity>(activityKey), async () => '{"reply":""}');
    await reopened.open(entry);
    expect(reopened.rolledBackPassages).toBeUndefined();
    expect(reopened.earlierWritingReactions(reopened.snapshot.source!)).toEqual([]);
    expect(reopened.snapshot.source!.writing.map(row => row.id)).toEqual(['retained-reaction', independent.id]);
    await reopened.lock();
  } finally { await session.lock(); local.db.close(); }
});

for (const sequence of ['recover', 'revise'] as const) test(`discussion retirement survives ${sequence} of a combined passage`, async () => {
  const requests: { task: Task; messages: Prompt }[] = [];
  const retiredAuthor = 'Should we set the clock to midnight?';
  const retiredPost = 'I would set the clock to midnight.';
  const newPost = 'There is time before the tide turns.';
  let posts = 0;
  const complete: Completion = async ({ task, messages }) => {
    requests.push({ task, messages });
    if (task === 'narrative') return JSON.parse(messages[1].content).revision ? 'The lantern stayed lit.' : 'She pulled the rope.';
    if (task === 'post') return JSON.stringify({ reply: ++posts === 1 ? retiredPost : newPost, importance: 'critical',
      ...(posts === 1 && { changes: [{ kind: 'foundation', before: 'two towers', text: 'three towers' },
        { kind: 'next', text: 'Let the lamp flicker once.' }] }) });
    return '{"reply":"Keep the lighthouse visible."}';
  };
  const { local, repo, scope, session } = await story(complete);
  let reopened: Session | undefined;
  const expectNoRetired = (value: unknown) => {
    expect(JSON.stringify(value)).not.toContain(retiredAuthor);
    expect(JSON.stringify(value)).not.toContain(retiredPost);
  };
  try {
    const prefix = fixtureTurn('retained-prefix', 'The fog lifted.');
    const unrelated: Message = { id: 'prefix-post', post: prefix.version, kind: 'partner', text: 'Retain this reaction.', at: 1 };
    const summary: Message = { id: 'saved-summary', kind: 'summary', text: 'An accepted summary of their plans.', at: 2 };
    const keep: Message = { id: 'keep-reply', kind: 'partner', text: 'A reply before the combined message.', at: 3 };
    await session.changeSource(source => ({ ...source, turns: [prefix], writing: [unrelated, summary, keep],
      brainstorm: [{ id: 'other', kind: 'author', text: 'An independent Brainstorm exchange.', at: 4 }],
      foundation: 'The harbor has two towers.',
      facts: [{ id: 'fact', text: 'One lamp is brass.' }],
      ideas: [{ id: 'idea', state: 'later', text: 'Track the seal on the door.', updated: 1 }],
    }));
    session.draft('story', 'I take hold of the rope.');
    session.draft('writing', retiredAuthor);
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.source!.writing.at(-1)?.text).toBe(retiredPost));
    const combined = session.snapshot.source!.turns.at(-1)!;
    const author = session.snapshot.source!.writing.find(row => row.id === combined.discussion)!;
    const reaction = session.snapshot.source!.writing.at(-1)!;
    expect(JSON.stringify(requests.find(item => item.task === 'narrative'))).toContain(retiredAuthor);
    expect(JSON.stringify(requests.find(item => item.task === 'post'))).toContain(retiredAuthor);
    await vi.waitFor(() => expect(session.busy('post')).toBe(false));
    for (const proposal of reaction.proposals!) await session.decide(proposal, 'accepted');
    const effects = session.snapshot.source!;
    expect(effects.foundation).toBe('The harbor has three towers.');
    expect(effects.receipts).toHaveLength(2);
    session.draft('writing', 'Independent Coauthor draft.');
    session.draft('brainstorm', 'Independent Brainstorm draft.');
    if (sequence === 'recover') {
      await session.rollback(prefix.version);
      expect(session.earlierWritingReactions(session.snapshot.source!)).toContainEqual(reaction);
    }
    expect(await session.rollbackDiscussion(session.discussionRollback(scope, 'writing', keep)!)).toBe(true);
    if (sequence === 'recover') {
      await session.restore();
      const recovered = await repo.source(scope);
      expect(recovered.turns).toEqual([prefix, combined]);
      expect(recovered.writing).toEqual([unrelated, summary, keep]);
      expect(session.postStatus(combined)).toBe('admitted');
      session.retryPost(combined);
      expect(posts).toBe(1);
    } else {
      await session.sendRevision('retry');
      await vi.waitFor(() => expect(session.snapshot.source!.writing.at(-1)?.text).toBe(newPost));
      expect(session.snapshot.source!.turns.at(-1)).toMatchObject({ id: combined.id, input: combined.input, prose: 'The lantern stayed lit.' });
      expect(session.snapshot.source!.turns.at(-1)?.discussion).toBeUndefined();
    }
    expect(session.earlierWritingReactions(session.snapshot.source!)).toEqual([]);
    const saved = await repo.source(scope);
    for (const key of ['ideas', 'facts', 'receipts', 'foundation', 'brainstorm'] as const) expect(saved[key]).toEqual(effects[key]);
    expect(saved.directions).toMatchObject(effects.directions);
    expect(saved.directions).toHaveLength(1);
    expect(saved.writing.slice(0, 3)).toEqual([unrelated, summary, keep]);
    expect(saved.discussionRetirements?.messages).toContain(author.id);
    expect(saved.discussionRetirements?.posts).toContain(combined.version);
    expect(session.snapshot.drafts).toMatchObject({ writing: 'Independent Coauthor draft.', brainstorm: 'Independent Brainstorm draft.' });
    expectNoRetired(saved);
    for (const encoded of [encodeTransfer({ source: saved }), await encodeBackup([{ source: saved }], 'synthetic rollback backup')]) {
      const [portable] = await decodeTransfer(new Blob([encoded]), 'synthetic rollback backup');
      expectNoRetired(portable);
      expect(portable.turns.map(row => row.prose)).toEqual(saved.turns.map(row => row.prose));
      expect(portable.writing.map(row => row.text)).toEqual(saved.writing.map(row => row.text));
    }

    await session.lock();
    const unlocked = await Repository.unlock(local, 'synthetic writing test');
    reopened = new Session(unlocked, await unlocked.globals(), await unlocked.read<Activity>(activityKey), complete);
    await reopened.open((await unlocked.globals()).entries[0]);
    expect(reopened.rolledBackPassages).toBeUndefined();
    expect(reopened.earlierWritingReactions(reopened.snapshot.source!)).toEqual([]);
    expectNoRetired(reopened.snapshot.source);
    if (sequence === 'revise') {
      const replacement = reopened.snapshot.source!.writing.at(-1)!;
      expect(await reopened.retryReply(scope, 'writing', replacement)).toBe(true);
      expect(requests.at(-1)?.task).toBe('post');
    } else {
      expect(reopened.postStatus(reopened.snapshot.source!.turns.at(-1)!)).toBe('admitted');
      await reopened.sendNarrative();
      expect(requests.filter(item => item.task === 'narrative')).toHaveLength(2);
    }
    expectNoRetired(requests.filter(item => item.task === 'narrative').slice(1));
    expectNoRetired(requests.filter(item => item.task === 'post').slice(1));
  } finally { await reopened?.lock(); await session.lock(); local.db.close(); }
});

for (const action of ['edit', 'retry'] as const) test(`R03 discussion rollback retires historical reactions after ${action}`, async () => {
  const authorText = 'Could the bell call a ferry?';
  const originalText = 'The ferry might already be listening.';
  const revisedText = 'The ferry could arrive without warning.';
  const unrelatedText = 'An unrelated earlier reaction.';
  const requests: { task: Task; messages: Prompt }[] = [];
  let posts = 0;
  const { local, repo, session, scope } = await story(async ({ task, messages }) => {
    requests.push({ task, messages });
    if (task === 'narrative') return `A synthetic passage ${requests.length}.`;
    if (task === 'post') {
      const reply = [unrelatedText, 'A retained reaction.', originalText, revisedText][posts++] ?? 'A new reaction.';
      return JSON.stringify({ reply, importance: 'critical', ...(reply === originalText && { changes: [{ kind: 'fact', text: 'The bell is cast iron.' }] }) });
    }
    return '{"reply":"Keep the harbor in view."}';
  });
  const idlePost = () => vi.waitFor(() => expect(session.busy('post')).toBe(false));
  const earlier = () => session.earlierWritingReactions(session.snapshot.source!).map(row => row.text);
  const excludeRetired = (value: unknown) => {
    for (const text of [authorText, originalText, revisedText]) expect(JSON.stringify(value)).not.toContain(text);
  };
  try {
    session.draft('story', 'They walked down to the harbor.');
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.source!.writing.at(-1)?.text).toBe(unrelatedText));
    await idlePost();
    await session.sendRevision('retry');
    await vi.waitFor(() => expect(session.snapshot.source!.writing.at(-1)?.text).toBe('A retained reaction.'));
    await idlePost();
    const prefix = session.snapshot.source!.turns.at(-1)!;
    await session.discuss('writing', undefined, undefined, 'What should remain in sight?');
    const keep = session.snapshot.source!.writing.at(-1)!;
    session.draft('story', 'She reached for the bell rope.');
    session.draft('writing', authorText);
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.snapshot.source!.writing.at(-1)?.text).toBe(originalText));
    await idlePost();
    const combined = session.snapshot.source!.turns.at(-1)!;
    const first = session.snapshot.source!.writing.at(-1)!;
    expect(first).toMatchObject({ post: combined.version, text: originalText });
    await session.decide(first.proposals![0], 'accepted');
    if (action === 'edit') session.draftRevision('Leave the bell silent.');
    await session.sendRevision(action);
    await vi.waitFor(() => expect(session.snapshot.source!.writing.at(-1)?.text).toBe(revisedText));
    await idlePost();
    const revised = session.snapshot.source!.turns.at(-1)!;
    expect(revised).toMatchObject({ id: combined.id, discussion: combined.discussion });
    expect(revised.version).not.toBe(combined.version);
    expect(earlier()).toEqual([unrelatedText, originalText]);
    if (action === 'retry') {
      await session.rollback(prefix.version);
      expect(earlier()).toEqual([unrelatedText, originalText, revisedText]);
    }
    session.draft('writing', 'An independent Writing draft.');
    session.draft('brainstorm', 'An independent Brainstorm draft.');
    const before = await repo.source(scope);
    const preview = session.discussionRollback(scope, 'writing', keep)!;
    const priorReactions = earlier();
    // Leaving the preview unconfirmed preserves both conversation and reactions.
    expect(await repo.source(scope)).toEqual(before);
    expect(earlier()).toEqual(priorReactions);
    const commit = local.commit.bind(local);
    const fail = vi.spyOn(local, 'commit').mockImplementation(async (...args) => {
      if (args[0].some(([key]) => key === sourceKey(scope))) throw new DOMException('Synthetic rollback failure', 'QuotaExceededError');
      return commit(...args);
    });
    expect(await session.rollbackDiscussion(preview)).toBe(false);
    fail.mockRestore();
    expect(await repo.source(scope)).toEqual(before);
    expect(earlier()).toEqual(priorReactions);

    expect(await session.rollbackDiscussion(preview)).toBe(true);
    expect(earlier()).toEqual([unrelatedText]);
    if (action === 'retry') {
      const count = requests.length;
      await session.restore();
      expect(requests).toHaveLength(count);
      expect(session.snapshot.source!.turns.at(-1)).toEqual(revised);
      expect(session.postStatus(revised)).toBe('admitted');
      expect(earlier()).toEqual([unrelatedText]);
    }
    const saved = await repo.source(scope);
    expect(saved.discussionRetirements?.posts).toEqual(expect.arrayContaining([combined.version, revised.version]));
    expect(saved.facts).toEqual(before.facts);
    expect(saved.receipts).toEqual(before.receipts);
    expect(saved.writing.map(row => row.text)).toEqual(['A retained reaction.', 'What should remain in sight?', keep.text]);
    expect(session.snapshot.drafts).toMatchObject({ writing: 'An independent Writing draft.', brainstorm: 'An independent Brainstorm draft.' });
    excludeRetired(saved);
    const [portable] = await session.exportStories(scope);
    for (const encoded of [encodeTransfer(portable), await encodeBackup([portable], 'synthetic reaction backup')]) {
      const [restored] = await decodeTransfer(new Blob([encoded]), 'synthetic reaction backup');
      excludeRetired(restored);
    }
    const count = requests.length;
    await session.discuss('writing', undefined, undefined, 'What can we hear from the pier?');
    await session.discuss('brainstorm', undefined, undefined, 'Give us another direction.');
    session.draft('writing', '');
    await session.sendNarrative();
    await idlePost();
    excludeRetired(requests.slice(count));
  } finally { await session.lock(); local.db.close(); }
});

test('a saved reaction to a pre-repair revision is retryable after its old discussion was retired', async () => {
  const requests: Prompt[] = [];
  const { local, repo, scope, session } = await story(async ({ messages }) => {
    requests.push(messages);
    return '{"reply":"A fresh reaction to the revision."}';
  });
  try {
    const turn = { ...fixtureTurn('revision', 'Retained revised passage.'), generated: true as const, discussion: 'retired-author' };
    const reply: Message = { id: 'revision-post', kind: 'partner', post: turn.version, text: 'Reaction after revision.', at: 2 };
    await session.changeSource(source => ({ ...source, turns: [turn], writing: [reply],
      discussionRetirements: { messages: ['retired-author'], posts: ['pre-revision'] } }));
    expect(await session.retryReply(scope, 'writing', reply)).toBe(true);
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0][1].content)).not.toHaveProperty('currentAuthor');
    expect(JSON.stringify(requests[0])).toContain(turn.prose);
    expect((await repo.source(scope)).writing[0].text).toBe('A fresh reaction to the revision.');
  } finally { await session.lock(); local.db.close(); }
});

test('a retired linked Post stays completed after encrypted backup and restored discussion omits its request', async () => {
  const { local, repo, session, scope } = await story(async () => '{"reply":""}');
  const keep: Message = { id: 'keep-reply', kind: 'partner', at: 1, text: 'Keep this reply.' };
  const author: Message = { id: 'retire-author', kind: 'author', at: 2, text: 'Remove this combined request.' };
  const turn = { ...fixtureTurn('linked-turn', 'Passage was saved.'), discussion: author.id };
  const post: Message = { id: 'retire-post', kind: 'partner', at: 3, text: 'Remove this Post.', post: turn.version };
  try {
    await session.changeSource(source => ({ ...source, turns: [turn], writing: [keep, author, post] }));
    const preview = session.discussionRollback(scope, 'writing', keep)!;
    expect(await session.rollbackDiscussion(preview)).toBe(true);
    const saved = await repo.source(scope);
    expect(saved.turns).toEqual([turn]);
    expect(saved.writing).toEqual([keep]);
    expect(session.postStatus(turn)).toBe('admitted');
    expect(saved.discussionRetirements).toEqual({ messages: [author.id, post.id], posts: [turn.version] });
    expect(encodeTransfer({ source: saved })).not.toMatch(/Remove this/);
    const encoded = await encodeBackup([{ source: saved }], 'synthetic rollback backup');
    expect(JSON.parse(encoded).version).toBe(6);
    const [restored] = await decodeTransfer(new Blob([encoded]), 'synthetic rollback backup');
    expect(restored.writing.map(message => message.text)).toEqual([keep.text]);
    expect(restored.discussionRetirements?.posts).toEqual([restored.turns[0].version]);
    expect(restored.discussionRetirements?.messages).toContain(restored.turns[0].discussion);
  } finally { await session.lock(); local.db.close(); }
});

test('a pending Brief stops affecting the starter and ordinary craft after reject, acceptance, replacement or a stale basis', async () => {
  const packets: Prompt[] = [];
  const { backgroundBasis } = await import('../src/background');
  const { local, session, scope } = await story(async ({ task, messages }) => {
    if (task === 'foundation') return '{"characters":[]}';
    if (task === 'background-analysis') return messages[0].content.includes('Identify the source types') ? '{"focus":[]}'
      : '{"sections":[{"title":"Toll","text":"An earlier toll applied.","references":["Source1:P1"]}]}';
    packets.push(messages);
    return '{"reply":"A planning reply."}';
  }, true);
  try {
    await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: '2.3' });
    await session.addBackground(scope, [newBackgroundPart('Toll', 'A toll once applied.', 'paste')]);
    const pending = async () => {
      await session.analyzeBackground();
      const candidate = session.snapshot.backgroundCandidate!;
      session.discussBackground(candidate.id);
      session.draft('brainstorm', '');
      expect(session.planningStarter).toBeUndefined();
      return candidate;
    };
    await pending();
    session.draft('brainstorm', 'Talk through this candidate.');
    await session.discuss('brainstorm');
    expect(JSON.parse(packets.at(-1)![1].content).backgroundBriefCandidate).toBeDefined();
    expect(packets.at(-1)![0].content).not.toContain('In open exploration,');
    expect(session.planningStarter).toBeDefined();
    session.rejectBackground((await pending()).id);
    expect(session.planningStarter).toBeDefined();
    expect(await session.acceptBackground(await pending())).toBe(true);
    expect(session.planningStarter).toBeDefined();
    await pending();
    await session.analyzeBackground();
    expect(session.planningStarter).toBeDefined();
    await pending();
    await session.changeBackground(scope, backgroundBasis(session.snapshot.source!).parts,
      parts => parts.map(part => ({ ...part, text: 'The tax was repealed.', revision: id() })));
    expect(session.planningStarter).toBeDefined();
    expect(await session.askWhatStandsOut(scope)).toBe(true);
    expect(packets.at(-1)![0].content).toContain('In open exploration,');
    expect(JSON.parse(packets.at(-1)![1].content)).not.toHaveProperty('backgroundBriefCandidate');
  } finally { await session.lock(); local.db.close(); }
});

test('Hypercove retains its selected key through reopen and counts a streamed attempt with a separate cost tail once', async () => {
  const model = { provider: 'hypercove', id: 'hypercove-pro-3.5', parameters: { reasoning_effort: 'low' } } as const;
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(init!.body as string);
    if (!body.stream) return Response.json({ choices: [{ message: { content: emptyPost }, finish_reason: 'stop' }] });
    const events = [
      { choices: [{ delta: { role: 'assistant', reasoning_content: 'private reasoning canary' } }] },
      { choices: [{ delta: { content: 'The caretaker turned the handle.' }, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 40, completion_tokens: 9, prompt_tokens_details: { cached_tokens: 4 } } },
      { choices: [], usage: { cost: { total_cost: 0.0004 } } },
    ];
    return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const complete = createCompletion(fetcher);
  const { session, local } = await story(complete);
  const original = session.snapshot.globals.settings;
  try {
    await session.settings({ ...original, model, keys: { venice: 'separate-venice-key' } });
    session.draft('story', 'The caretaker reached the greenhouse.');
    await session.sendNarrative();
    expect(fetcher).not.toHaveBeenCalled();
    expect(session.snapshot.source!.turns).toHaveLength(0);
    const earlierAttempts = session.diagnostics.usage().narrative?.attempts ?? 0;
    const latest = session.snapshot.globals.settings;
    await session.settings({ ...latest, keys: { ...latest.keys, hypercove: 'separate-hypercove-key' } });
    await session.sendNarrative();
    expect(session.snapshot.source!.turns.at(-1)?.prose).toBe('The caretaker turned the handle.');
    const trace = session.diagnostics.list().find(item => item.task === 'narrative' && item.usage)!;
    expect(trace.usage).toEqual({ input: 40, output: 9, cachedInput: 4, costUsd: 0.0004 });
    expect(session.diagnostics.usage().narrative).toMatchObject({ attempts: earlierAttempts + 1 });
    expect(session.diagnostics.copy(trace.chain, true)).not.toMatch(/reasoning canary|separate-.*-key/);
    for (const [url, init] of fetcher.mock.calls) {
      expect(url).toBe('https://api.deepshi.ai/v1/chat/completions');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer separate-hypercove-key');
      expect(JSON.parse(init!.body as string)).toMatchObject({ model: model.id, reasoning_effort: 'low' });
    }
    await session.lock();
    const reopened = await Repository.unlock(local, 'synthetic writing test');
    expect((await reopened.globals()).settings).toMatchObject({
      model, keys: { hypercove: 'separate-hypercove-key', venice: 'separate-venice-key' },
    });
    const reopenedSession = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), complete);
    await reopenedSession.lock();
  } finally { await session.lock(); local.db.close(); }
});

test.each([
  ['write', 'I closed the shutter.', 'write'],
  ['instruct', 'Hold the scene in the attic.', 'instruct'],
  ['write', '', 'continue'],
] as const)('combined %s saves the Next reply receipt before Narrative (%s)', async (mode, input, effectiveMode) => {
  const calls: Parameters<Completion>[0][] = [];
  const { local, session } = await story(async options => {
    calls.push(options);
    return options.task === 'narrative' ? 'A floorboard creaked.' : emptyPost;
  }, true);
  const discussion = 'For the next turn only: Leave the landing empty. Let her call “Wait.”';
  const direction = 'Leave the landing empty. Let her call “Wait.”';
  try {
    await session.appendPassage('A moth settled on the sill.');
    session.mode(mode);
    session.draft('story', input);
    session.draft('writing', discussion);
    expect(session.requestEstimate()?.rows.some(row => row.label === 'Next-reply guidance')).toBe(true);
    await session.sendNarrative();
    expect(calls.filter(call => call.task === 'discuss')).toHaveLength(0);
    const [first] = calls.filter(call => call.task === 'narrative');
    expect(JSON.parse(first.messages[1].content)).toMatchObject({
      currentAuthorContribution: input, mode: effectiveMode, currentDiscussion: discussion, nextReply: [direction],
    });
    const saved = session.snapshot.source!;
    const author = saved.writing.find(row => row.kind === 'author');
    const turn = saved.turns.at(-1);
    expect(author?.text).toBe(discussion);
    expect(turn?.discussion).toBe(author?.id);
    expect(saved.directions).toEqual([{ id: author?.id, text: direction, consumed: turn?.version }]);
    await session.sendNarrative();
    const packets = calls.filter(call => call.task === 'narrative').map(call => JSON.parse(call.messages[1].content));
    expect(packets.map(packet => packet.nextReply)).toEqual([[direction], []]);
  } finally { await session.lock(); local.db.close(); }
});

test('a standalone Next reply direction survives cancellation, failed publication and reopening', async () => {
  const discussion = 'For the next reply only — wait at the landing.';
  const direction = 'wait at the landing.';
  const packets: string[][] = [];
  let failure: 'reject' | 'cancel' | 'save' | undefined;
  let cancel: () => void;
  const complete: Completion = async ({ task, messages, onText }) => {
    if (task === 'situation-marker') return '{"sceneCuts":[]}';
    if (task !== 'narrative') return emptyPost;
    packets.push(JSON.parse(messages[1].content).nextReply);
    if (failure === 'reject') throw new Error('Rejected before publication');
    if (failure === 'cancel') {
      onText?.('An interrupted fragment.');
      cancel();
    }
    return 'The light swung on its chain.';
  };
  const { session, local, repo, scope } = await story(complete, true);
  let active = session;
  async function reopen() {
    await active.lock();
    const reopened = await Repository.unlock(local, 'synthetic writing test');
    active = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), complete);
    await active.open(active.snapshot.globals.entries.find(entry => entry.id === scope));
  }
  try {
    await session.appendPassage('The corridor was empty.');
    await session.discuss('writing', undefined, undefined, discussion);
    const pending = session.snapshot.source!.directions[0];
    expect(pending).toMatchObject({ text: direction });
    expect(pending.consumed).toBeUndefined();
    expect(session.snapshot.source!.writing.find(row => row.id === pending.id)?.text).toBe(discussion);
    await reopen();
    expect(active.snapshot.source!.directions).toEqual([pending]);

    await active.create('A different story', 'story');
    await active.sendNarrative();
    await active.open(active.snapshot.globals.entries.find(entry => entry.id === scope));
    expect(active.snapshot.source!.directions).toEqual([pending]);
    cancel = () => active.cancel();
    for (const fail of ['reject', 'cancel', 'save'] as const) {
      failure = fail;
      const commit = local.commit.bind(local);
      const spy = fail !== 'save' ? undefined : vi.spyOn(local, 'commit').mockImplementation(async (...args) => {
        if (args[0].some(([key]) => key === sourceKey(scope))) throw new DOMException('Synthetic save failure', 'QuotaExceededError');
        return commit(...args);
      });
      try { await active.sendNarrative(); }
      finally { spy?.mockRestore(); }
      expect(active.snapshot.source!.turns).toHaveLength(1);
      expect(active.snapshot.source!.directions).toEqual([pending]);
    }
    failure = undefined;
    await active.sendNarrative();
    const used = active.snapshot.source!.turns.at(-1)!;
    expect(active.snapshot.source!.directions[0].consumed).toBe(used.version);
    await reopen();
    expect(active.snapshot.source!.directions[0].consumed).toBe(used.version);
    active.mode('revise');
    active.draftRevision('Keep the light on.');
    await active.sendRevision('edit');
    active.draftRevision('');
    await active.sendRevision('retry');
    expect(active.snapshot.source!.turns.at(-1)?.id).toBe(used.id);
    expect(active.snapshot.source!.directions[0].consumed).toBe(active.snapshot.source!.turns.at(-1)?.version);
    active.mode('write');
    await active.sendNarrative();
    expect(packets).toEqual([[], [direction], [direction], [direction], [direction], [direction], [direction], []]);
    expect(active.snapshot.source!.foundation).toBe('');
    expect(active.snapshot.source!.ideas).toEqual([]);
  } finally { await active.lock(); repo.clear(); local.db.close(); }
});

test('Remove and recover preserve an unused Next reply while Director expires on its own schedule', async () => {
  const packets: Record<string, unknown>[] = [];
  const { local, session } = await story(async ({ task, messages }) => {
    if (task === 'discuss') return '{"reply":"I can work with that.","ideas":[],"changes":[]}';
    if (task !== 'narrative') return emptyPost;
    packets.push(JSON.parse(messages[1].content));
    return 'The handbell rang.';
  }, true);
  try {
    await session.appendPassage('The dock was still.');
    const stale = session.removalPreview()!;
    await session.discuss('writing', undefined, undefined, 'For the next reply only, let go of the rope.');
    expect(await session.removeLatestTurn(stale)).toBe(false);
    const unused = session.snapshot.source!.directions[0];
    expect(await session.removeLatestTurn(session.removalPreview()!)).toBe(true);
    expect(session.snapshot.source!.directions).toEqual([]);
    await session.restoreRemovedTurn();
    expect(session.snapshot.source!.directions).toEqual([unused]);
    expect(await session.removeLatestTurn(session.removalPreview()!)).toBe(true);
    expect(session.snapshot.source!.directions).toEqual([]);
    expect(packets).toEqual([]);
    await session.appendPassage('The dock was quiet.');

    const director = 'Let the pauses do the work.';
    await session.updateIdea({ id: id(), text: director, role: 'director', state: 'now', duration: 'few-turns', updated: Date.now() });
    await session.discuss('writing', undefined, undefined, 'For the next reply only, keep the boat moored.');
    for (let turn = 0; turn < 4; turn++) await session.sendNarrative();
    expect(packets.map(p => p.nextReply)).toEqual([['keep the boat moored.'], [], [], []]);
    expect(packets.map(p => p.directorInstructions)).toEqual([[director], [director], [director], undefined]);
  } finally { await session.lock(); local.db.close(); }
});

test('an irreducible Post leaves the saved narrative and independent Memory intact', async () => {
  const calls: Task[] = [];
  const reply = '“舟靠岸了。”\n'.repeat(4500);
  const { local, repo, session, scope } = await story(async ({ task }) => {
    calls.push(task);
    if (task === 'narrative') return reply;
    if (task === 'memory') return '{"notes":["The guard waited on the dock."]}';
    return emptyPost;
  }, true);
  try {
    const settings = session.snapshot.globals.settings;
    await session.settings({ ...settings, model: { provider: 'venice', id: 'synthetic-unlisted-route' } });
    await session.appendPassage('The guard waited on the dock.');
    session.draft('story', 'I waited for the boat.');
    await session.sendNarrative();
    await vi.waitFor(() => expect(session.diagnostics.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ task: 'post', outcome: 'context budget exceeded' }),
      expect.objectContaining({ task: 'memory', outcome: 'admitted' }),
    ])), { timeout: 8000 });
    const saved = (await repo.source(scope)).turns.at(-1)!;
    expect(saved).toMatchObject({ input: 'I waited for the boat.', prose: reply.trim() });
    expect(session.postStatus(saved)).toBe('failed');
    expect(calls).not.toContain('post');
    expect(session.diagnostics.list().find(trace => trace.task === 'post')?.request).toBeUndefined();
  } finally { await session.lock(); local.db.close(); }
});
