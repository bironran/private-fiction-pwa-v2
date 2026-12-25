import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { authoredOpening, id, initialGlobals, newSource, type Activity, type Message } from '../src/domain';
import { discussionSpan } from '../src/planning';
import * as organizer from '../src/organizeNotes';
import { IncompleteStructuredResponse, wire, type Completion } from '../src/provider';
import { backgroundBasis, newBackgroundPart, requestTokens } from '../src/background';
import { activityKey, LocalDatabase, Repository, sourceKey } from '../src/repository';
import { Session } from '../src/session';
import { sketchReceiptMatches, sketchReplyAuthor } from '../src/storySketch';
import { readSensoryReply, sensoryPlan, sketchRequestCount, type SketchRow } from '../src/sensoryBatch';
import { systemPromptVersions } from '../src/writingPrompts';
import { topicMarks } from '../src/storyBuilderTopics';
import { decodeTransfer, encodeBackup, encodeLibrary, encodeTransfer } from '../src/transfer';

const password = 'synthetic organizer vault';
const foundation = 'Tamsin and her father Len are closing the Iris after its last Sunday show.';
const opening = '“Dad, you’re letting the heat out,” Tamsin called across the lobby.';
const corrected = '“Mr Reed, mind the draught,” Tamsin said from the lobby stairs.';
const sensory = 'When the projector stops, you can hear a loose shutter tapping against the frame.';
const decision = 'Use Mr Reed in the lobby. Dad is only for the projection booth. Both already know this.';
const model = { provider: 'venice', id: 'google-gemma-4-31b-it' } as const;
const longDiscussion = (scale = 1) => Array.from({ length: 150 }, (_, index): Message => ({
  kind: index % 2 ? 'partner' : 'author', at: index, id: `review-${index + 1}`,
  text: index === 76 ? sensory : index === 148 ? decision : index === 12 ? 'We could have her use Dad everywhere; keep that open.' :
    index === 48 ? 'Keep seat B7 empty.' : index === 114 ? 'The seat choice applies only on Sundays.' :
    `Iris discussion item ${index + 1}. ` + 'A shutter rattles; the old projector waits. 🎞️ '.repeat(scale),
  ...(index % 2 ? { replyTo: `review-${index}` } : {}),
}));
const draftSource = () => newSource('The Iris Cinema', 'project', initialGlobals().settings);

async function openGenerator(complete: Completion, setup?: (source: ReturnType<typeof draftSource>) => ReturnType<typeof draftSource>, limit = 4) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, password);
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  const settings = session.snapshot.globals.settings;
  await session.settings({ ...settings, model: { ...model, parallelAnalysis: limit }, keys: { venice: 'mock-iris-key' } });
  await session.create('The Iris Cinema', 'project', setup);
  return { session, local, repo };
}

type ReviewInput = ReturnType<typeof organizer.notePacket>['input'] & { task: string };
function reviewReply(data: ReviewInput) {
  const citation = data.excerpts?.find(row => row.text === decision)?.alias;
  if (data.task === 'read') return { observations: citation ? [{ type: 'correction', claim: decision, from: [citation] }] : [] };
  if (data.task === 'reconcile') return { observations: data.evidence ?? [] };
  if (data.task === 'opening') return { findings: citation ? [{ kind: 'conflict', passage: 'Dad, you’re letting the heat out',
    from: [citation], reason: 'Tamsin is speaking in the lobby.', direction: decision }] : [] };
  if (data.task === 'foundation') return { findings: [] };
  if (data.task === 'facts') return { notes: citation ? [{ text: decision, from: [citation] }, { text: 'Unsupported orphan row', from: ['a9999'] }] : [] };
  if (data.task === 'background') return { notes: citation ? [{ title: 'Forms of address', text: 'The public address is Mr Reed. The projection booth is private.', from: [citation] }] : [] };
  return { notes: citation ? [{ text: 'One Sunday visitor might overhear the private address.', from: [citation] }] : [] };
}

test('generator metadata is optional, owns reply evidence, and stays separate from existing-story Brainstorm', async () => {
  const requests: string[] = [];
  const openingRequests: string[] = [];
  const sketch = 'Rosa runs the night shift. Her brother repairs trams. She might have Friday off. Rosa’s keys sound like small bells.';
  const { session, local, repo } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    if (messages[0].content.includes('prepare only the requested complete documents')) {
      openingRequests.push(messages[1].content);
      return JSON.stringify({ reply: 'The shift is about to start.', changes: [{ kind: 'opening', text: opening }] });
    }
    requests.push(messages[0].content);
    return JSON.stringify({ reply: sketch, topicsDiscussed: ['supporting_cast', 'relationships', 'sensory', 'unknown'],
      suggestedDetails: [{ text: 'Rosa runs the night shift.', quote: 'Rosa runs the night shift.' },
        { text: 'Her brother repairs trams.', quote: 'Her brother repairs trams.' },
        { text: 'Rosa has Friday off.', quote: 'not in the response' }] });
  });
  try {
    const scope = session.snapshot.source!.id;
    session.draft('brainstorm', 'x'.repeat(32_000));
    expect(session.insertSketch(scope, 'sensory')).toBe(false);
    expect(session.snapshot.drafts.brainstorm).toHaveLength(32_000);
    session.draft('brainstorm', 'Keep it quiet.\n');
    expect(session.appendPlanningStarter(scope, 'Sketch a supporting character.')).toBe(true);
    expect(session.snapshot.drafts.brainstorm).toBe('Keep it quiet.\n\n\nSketch a supporting character.');
    expect(requests).toHaveLength(0);
    expect(await session.discuss('brainstorm')).toBe(true);
    const message = session.snapshot.source!.brainstorm.at(-1)!;
    expect(message.text).toBe(sketch);
    expect(message.detailReview).toMatchObject({ partial: true, rows: [
      { from: [{ message: message.id, start: 0 }], suggested: true }, { suggested: true },
    ] });
    expect(session.snapshot.source!.facts).toEqual([]);
    expect(topicMarks(session.snapshot.source!)).toEqual(new Set(['relationships', 'supporting_cast', 'sensory']));
    expect(await session.setTopic(scope, 'relationships', false)).toBe(true);
    expect(topicMarks(session.snapshot.source!)).toEqual(new Set(['supporting_cast', 'sensory']));
    const first = message.detailReview!.rows[0];
    const review = message.detailReview!;
    expect(await session.saveDetailReview(message.id, review, [{ id: first.id, text: 'Rosa heads the bakery night shift.' }])).toBe(true);
    const fact = session.snapshot.source!.facts[0];
    expect(session.snapshot.source!.receipts.at(-1)).toMatchObject({ proposal: { text: first.text }, object: fact.id, text: fact.text });
    expect(await session.changeSavedFact(scope, fact, 'Rosa covers three night shifts each week.')).toBe(true);
    expect((await repo.source(scope)).facts[0]).toMatchObject({ id: fact.id, text: 'Rosa covers three night shifts each week.' });
    expect(await session.changeSavedFact(scope, fact)).toBe(false);
    expect(await session.changeSavedFact(scope, session.snapshot.source!.facts[0])).toBe(true);
    expect(session.snapshot.source!.facts).toEqual([]);
    expect(await session.undoSavedFact(scope, fact.id)).toBe(true);
    expect(await session.saveSketch(scope, message, 'Night shift at the Iris', 'The night crew saves Rosa a seat.')).toBe(true);
    const saved = await repo.source(scope);
    expect(saved.background?.[0]).toMatchObject({ title: 'Night shift at the Iris', text: 'The night crew saves Rosa a seat.' });
    expect(saved.brainstorm.at(-1)?.text).toBe(sketch);
    for (const blob of [new Blob([encodeTransfer({ source: saved })]), new Blob([encodeLibrary([{ source: saved }])]),
      new Blob([await encodeBackup([{ source: saved }], password)])]) {
      const [restored] = await decodeTransfer(blob, password);
      expect(restored.topicOverrides).toEqual({ relationships: false });
      const row = restored.brainstorm.at(-1)!;
      expect(row.detailReview?.rows[0]).toMatchObject({ suggested: true, from: [{ message: row.id }] });
      expect(restored.background?.[0].title).toBe('Night shift at the Iris');
    }
    expect(await session.requestDocument({ field: 'opening' }, 'fresh')).toBe(true);
    const sentReference = JSON.parse(openingRequests[0]).background;
    expect(JSON.stringify(sentReference)).toContain('The night crew saves Rosa a seat.');
    expect(JSON.stringify(sentReference)).not.toContain('Friday off');
    expect(await session.copy('Night Shift', 'story')).toBe(true);
    expect(session.snapshot.source).toMatchObject({ kind: 'story', brainstorm: [] });
    expect(session.snapshot.source?.topicOverrides).toBeUndefined();
    expect(await session.discuss('brainstorm', undefined, undefined, 'Sketch a supporting character.')).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toContain('suggestedDetails');
    expect(requests[1]).not.toContain('suggestedDetails');
    expect(session.snapshot.source!.brainstorm.at(-1)?.detailReview).toBeUndefined();
  } finally { await session.lock(); local.db.close(); }
});

test('analysis splits oversized Unicode messages losslessly and invalidates in-place replacements', () => {
  const source = { ...draftSource(), foundation, opening, brainstorm: longDiscussion(90) };
  const plan = organizer.planNotes(source, model, '2.1', 5600);
  expect(plan.mode).toBe('segmented');
  expect(plan.problem).toBeUndefined();
  const byRow = new Map<string, string[]>();
  for (const job of plan.jobs) {
    expect(job.packet.estimate).toBeLessThanOrEqual(5600);
    const packet = JSON.parse(job.packet.prompt[1].content);
    for (const excerpt of packet.excerpts) {
      const span = plan.aliases.get(excerpt.alias)!.span;
      const parts = byRow.get(span.message) ?? [];
      expect(span.start).toBe(parts.join('').length);
      expect(excerpt.text).not.toMatch(/[\uD800-\uDFFF]/u);
      parts.push(excerpt.text);
      byRow.set(span.message, parts);
    }
  }
  expect(source.brainstorm.map(row => byRow.get(row.id)!.join(''))).toEqual(source.brainstorm.map(row => row.text));
  const revised = { ...source, brainstorm: source.brainstorm.map((row, i) => i === 48 ? { ...row, text: 'Keep seat B9 empty.', revision: 'B9' } : row) };
  expect(organizer.sameNoteDiscussion(plan, revised)).toBe(false);
  expect(organizer.planNotes(revised, model, '2.1', 5600).discussion[48].text).toBe('Keep seat B9 empty.');
});

test.each([1, 2, 4, 8])('offline study: full and segmented reviews match with a parallel limit of %s', async limit => {
  const transcript = longDiscussion();
  const accepted: Message = { kind: 'summary', id: 'older-accepted', text: 'Earlier overview; no decision about the public address.', at: 151,
    coverage: { direct: transcript.slice(0, 87).map(discussionSpan), via: [], missing: 63 } };
  let phase = 'direct';
  let active = 0;
  const metrics = { direct: { requests: 0, peak: 0, estimatedInput: 0, spanChars: 0, ms: 0 },
    segmented: { requests: 0, peak: 0, estimatedInput: 0, spanChars: 0, ms: 0 } };
  const original = organizer.planNotes;
  const planner = vi.spyOn(organizer, 'planNotes').mockImplementation((source, usedModel, version) =>
    original(source, usedModel, version, phase === 'direct' ? 24000 : 3300, phase !== 'direct'));
  const finished: number[] = [];
  let reads = 0;
  const waves = new Map<string, { count: number; ready: Promise<void>; release: () => void }>();
  const { session, local } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'background-analysis') return '{"characters":[]}';
    const data: ReviewInput = JSON.parse(messages[1].content);
    const count = metrics[phase as 'direct' | 'segmented'];
    const operation = ++count.requests;
    count.peak = Math.max(count.peak, ++active);
    count.estimatedInput += requestTokens(JSON.stringify(wire(model, task, messages)));
    count.spanChars += data.excerpts?.reduce((sum, row) => sum + row.text.length, 0) ?? 0;
    // Readers and products finish in a different order than dispatch.
    try {
      if (data.task !== 'reconcile') {
        const group = data.task === 'read' ? 'read' : 'products';
        let wave = waves.get(group);
        if (!wave) {
          let release!: () => void;
          const ready = new Promise<void>(resolve => { release = resolve; });
          wave = { count: 0, ready, release };
          waves.set(group, wave);
        }
        const capacity = Math.min(limit, group === 'read' ? reads : 5);
        if (++wave.count === capacity) wave.release();
        else if (wave.count < capacity) await wave.ready;
      }
      finished.push(operation);
      const sensoryAlias = data.excerpts?.find(row => row.text === sensory)?.alias;
      const topics = sensoryAlias ? [{ topic: 'sensory', from: [sensoryAlias] }, { topic: 'rules', from: ['a9999'] }] : [];
      if (data.task === 'facts') return JSON.stringify({ notes: [], ...(phase === 'direct' && { topics }) });
      if (data.task === 'read') return JSON.stringify({ ...reviewReply(data), topics });
      return JSON.stringify(reviewReply(data));
    } finally { active--; }
  }, source => ({ ...source, foundation, opening, brainstorm: [...transcript, accepted], writing: [accepted] }), limit);
  try {
    session.draft('brainstorm', 'Unsent draft · do not send');
    for (const route of ['direct', 'segmented'] as const) {
      phase = route;
      waves.clear();
      if (route === 'segmented') reads = original(session.snapshot.source!, model, '2.1', 3300, true).jobs.length;
      const started = performance.now();
      await session.organizeNotes();
      metrics[route].ms = Math.round(performance.now() - started);
      const run = session.notesRun!;
      expect(run.plan.mode).toBe(route);
      expect(run.jobs.every(job => job.status === 'done'), JSON.stringify({ problem: run.problem, jobs: run.jobs.map(job => [job.id, job.error]) })).toBe(true);
      const openingJob = run.jobs.find(job => job.id === 'opening')!;
      expect(openingJob.result?.findings[0]).toMatchObject({ kind: 'conflict', direction: decision });
      expect(openingJob.packet.prompt[1].content).toContain(decision);
      expect(openingJob.packet.prompt[1].content).not.toContain('Unsent draft');
      expect(metrics[route].peak).toBe(Math.min(limit, route === 'direct' ? 5 : Math.max(5, run.jobs.filter(job => job.packet.product === 'read').length)));
      if (route === 'segmented') {
        const sent = run.jobs.filter(job => job.packet.product === 'read').flatMap(job => job.packet.input.excerpts ?? []);
        expect(sent.map(row => row.text)).toEqual([...transcript, accepted].map(row => row.text));
      }
      expect(session.snapshot.source!.opening).toBe(opening);
      expect(topicMarks(session.snapshot.source!)).toEqual(new Set(['sensory']));
      const topicJob = route === 'direct' ? 'facts' : 'read';
      expect(run.jobs.find(job => job.packet.product === topicJob)?.packet.prompt[0].content).toContain('setting, sensory, rules');
      expect(await session.setTopic(session.snapshot.source!.id, 'sensory', false)).toBe(true);
      expect(topicMarks(session.snapshot.source!)).toEqual(new Set());
      expect(await session.setTopic(session.snapshot.source!.id, 'sensory')).toBe(true);
      expect(topicMarks(session.snapshot.source!)).toEqual(new Set(['sensory']));
    }
    expect(await session.changeSource(source => ({ ...source, brainstorm: source.brainstorm.map(row => row.text === sensory
      ? { ...row, text: 'The shutter was fixed.', revision: 'fix-shutter' } : row) }))).toBe(true);
    expect(topicMarks(session.snapshot.source!)).toEqual(new Set());
    if (limit > 1) expect(finished.indexOf(Math.min(limit, 5))).toBeLessThan(finished.indexOf(1));
    console.log(JSON.stringify({ limit, metrics }));
  } finally { planner.mockRestore(); await session.lock(); local.db.close(); }
});

test('a failed Opening check leaves note selections usable and reviewed revision survives reopen and copy', async () => {
  const packets: ReviewInput[] = [];
  let failOpening = true;
  const { session, local, repo } = await openGenerator(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    if (task === 'background-analysis') {
      packets.push(data);
      if (data.task === 'opening' && failOpening) throw new Error('Synthetic Opening interruption');
      return JSON.stringify(data.task === 'facts' ? { notes: reviewReply(data).notes?.slice(0, 1) } : reviewReply(data));
    }
    if (task === 'brainstorm') {
      expect(data.authorReviewedDirections).toBe(decision);
      expect(data.openingDraft).toBeUndefined();
      expect(JSON.stringify(data)).not.toContain(opening);
      return JSON.stringify({ reply: 'Here is a revised opening.', changes: [{ kind: 'opening', text: corrected }] });
    }
    if (task === 'discuss') {
      expect(JSON.stringify(data)).toContain(corrected);
      expect(JSON.stringify(data)).not.toContain(opening);
      return '{"reply":"Understood."}';
    }
    return '{"characters":[]}';
  }, source => ({ ...source, foundation, opening, brainstorm: [{ id: 'author', kind: 'author', text: decision, at: 1 }] }));
  const scope = session.snapshot.source!.id;
  let reopened: Session | undefined;
  try {
    await session.organizeNotes();
    const run = session.notesRun!;
    expect(run.jobs.find(job => job.id === 'opening')?.status).toBe('failed');
    const rows = session.noteRows(run);
    expect(rows.map(row => row.product)).toEqual(['facts', 'background', 'ideas']);
    for (const row of rows) session.selectNote(run, row.id, { text: row.text, title: row.title });
    const revision = (await repo.sourceRevision(scope)).revision;
    const update = repo.update.bind(repo);
    const commit = vi.spyOn(repo, 'update').mockImplementation((stream, operations) => stream === sourceKey(scope)
      ? Promise.reject(new DOMException('Synthetic quota', 'QuotaExceededError')) : update(stream, operations));
    expect(await session.saveOrganizedNotes(run)).toBe(false);
    expect(session.snapshot.source?.facts).toEqual([]);
    expect(Object.keys(run.selected)).toHaveLength(3);
    commit.mockRestore();
    expect(await session.saveOrganizedNotes(run)).toBe(true);
    expect((await repo.sourceRevision(scope)).revision).toBe(revision + 1);
    expect(session.snapshot.source).toMatchObject({ facts: [{ text: decision }], ideas: [{ state: 'later' }], background: [{ title: 'Forms of address' }] });
    failOpening = false;
    await session.organizeNotes(true);
    expect(packets.filter(packet => packet.task === 'opening')).toHaveLength(2);
    const current = session.notesRun!;
    expect(current.jobs.find(job => job.id === 'opening')?.packet.input.authority?.facts.map(fact => fact.text)).toContain(decision);
    expect(await session.requestDocument({ field: 'opening' }, 'fresh', decision, '', undefined, current.plan.source)).toBe(true);
    const producer = session.snapshot.source!.brainstorm.at(-1)!;
    const proposal = producer.proposals![0];
    expect(session.snapshot.source?.opening).toBe(opening);
    expect(await session.decide(proposal, 'accepted')).toBe(true);
    expect(await session.decide(proposal, 'accepted')).toBe(true);
    const durable = await repo.source(scope);
    expect(durable).toMatchObject({ opening: corrected, foundation });
    expect(durable.receipts.filter(row => row.id === proposal.id)).toEqual([
      expect.objectContaining({ document: expect.objectContaining({ before: opening, after: corrected }), text: corrected }),
    ]);
    expect(session.notesStatus(durable)).toContain('Recheck');
    await session.lock();
    const repoAfter = await Repository.unlock(local, password);
    reopened = new Session(repoAfter, await repoAfter.globals(), await repoAfter.read<Activity>(activityKey), async ({ task, messages }) => {
      expect(task).toBe('discuss');
      expect(messages[1].content).toContain(corrected.replace(/"/g, '\\"'));
      expect(messages[1].content).not.toContain(opening);
      return '{"reply":"The address is public."}';
    });
    await reopened.open(reopened.snapshot.globals.entries.find(row => row.id === scope));
    expect(reopened.notesRun).toBeUndefined();
    expect(reopened.snapshot.source?.opening).toBe(corrected);
    expect(await reopened.copy('Iris story', 'story', undefined, { ideas: false, summaries: false, opening: true, background: false })).toBe(true);
    expect(reopened.snapshot.source?.turns[0]?.prose).toBe(corrected);
    expect(reopened.snapshot.source?.background).toBeUndefined();
    expect(await reopened.discuss('writing', undefined, undefined, 'Who is she speaking to?')).toBe(true);
    await reopened.open(reopened.snapshot.globals.entries.find(row => row.id === scope));
    await reopened.undo(reopened.snapshot.source!.receipts.find(row => row.id === proposal.id)!);
    expect(reopened.snapshot.source?.opening).toBe(opening);
    expect(await reopened.copy('Iris without opening', 'story', undefined, { ideas: false, summaries: false, opening: false })).toBe(true);
    expect(reopened.snapshot.source?.turns).toEqual([]);
  } finally { await (reopened ?? session).lock(); local.db.close(); }
});

test('interrupted chronology reuses completed ranges and cannot yield a premature verdict', async () => {
  const original = organizer.planNotes;
  const planner = vi.spyOn(organizer, 'planNotes').mockImplementation((source, usedModel, version) =>
    original(source, usedModel, version, 3300, true));
  const attempts: string[] = [];
  let interrupted: string | undefined;
  let recovered = false;
  const { session, local } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'background-analysis') return '{"characters":[]}';
    const data: ReviewInput = JSON.parse(messages[1].content);
    const key = data.task === 'read' ? data.excerpts![0].alias : data.task;
    attempts.push(key);
    if (!recovered && data.task === 'read' && !interrupted) {
      interrupted = key;
      throw new Error('Synthetic interrupted range');
    }
    if (data.task === 'facts') return JSON.stringify({ notes: [{ text: decision, from: [data.excerpts?.find(row => row.text === decision)?.alias] },
      { text: 'Unsupported orphan row', from: ['a9999'] }] });
    return JSON.stringify(reviewReply(data));
  }, source => ({ ...source, foundation, opening, brainstorm: longDiscussion() }));
  try {
    await session.organizeNotes();
    const run = session.notesRun!;
    expect(run.jobs.filter(job => job.status === 'failed')).toHaveLength(1);
    expect(run.jobs.filter(job => job.status === 'done')).toHaveLength(run.jobs.length - 1);
    expect(run.jobs.every(job => job.packet.product === 'read')).toBe(true);
    expect(session.noteRows(run)).toEqual([]);
    const first = attempts.slice();
    recovered = true;
    await session.organizeNotes(true);
    expect(attempts.slice(first.length)).toEqual([interrupted, 'reconcile', 'facts', 'background', 'ideas', 'foundation', 'opening']);
    expect(run.jobs.find(job => job.id === 'facts')).toMatchObject({ status: 'failed', result: { issues: 1 } });
    expect(session.noteRows(run).filter(row => row.product === 'facts').map(row => row.text)).toEqual([decision]);
    expect(run.jobs.find(job => job.id === 'opening')).toMatchObject({ status: 'done', result: { findings: [{ kind: 'conflict' }] } });
    expect(session.snapshot.source?.facts).toEqual([]);
  } finally { planner.mockRestore(); await session.lock(); local.db.close(); }
});

test.each(['opening', 'foundation'] as const)('separate requests keep sibling acceptance independent when %s is saved first', async first => {
  const newFoundation = 'The Iris has its last public performance on Sunday. Tamsin works in the booth.';
  const calls: Record<string, unknown>[] = [];
  const fields = [{ kind: 'foundation', text: newFoundation }, { kind: 'opening', text: corrected }];
  const { session, local } = await openGenerator(async ({ task, messages }) => {
    const data = JSON.parse(messages[1].content);
    if (task === 'brainstorm') {
      calls.push(data);
      return JSON.stringify({ reply: 'Draft for review.', changes: [fields[calls.length - 1]] });
    }
    if (task === 'background-analysis') return JSON.stringify(data.task === 'facts' ? { notes: [] } : reviewReply(data));
    return '{"characters":[]}';
  }, source => ({ ...source, foundation, opening, brainstorm: [{ id: 'author', kind: 'author', text: decision, at: 1 }] }));
  try {
    await session.organizeNotes();
    expect(await session.suggestProject('foundation', undefined, decision)).toBe(true);
    const charter = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
    expect(await session.suggestProject('opening', undefined, decision)).toBe(true);
    const scene = session.snapshot.source!.brainstorm.at(-1)!.proposals![0];
    const [chosen, sibling] = first === 'opening' ? [scene, charter] : [charter, scene];
    const personal = chosen.text + '\nThere is still time before the doors open.';
    expect(await session.decide(chosen, 'accepted', undefined, personal)).toBe(true);
    expect(session.snapshot.source?.[first]).toBe(personal);
    expect(session.snapshot.source?.[first === 'opening' ? 'foundation' : 'opening']).toBe(first === 'opening' ? foundation : opening);
    expect(await session.decide(sibling, 'accepted')).toBe(true);
    const receipt = session.snapshot.source!.receipts.find(row => row.id === chosen.id)!;
    expect(receipt.document?.after).toBe(personal);
    await session.changeSource(value => ({ ...value, [first]: 'A later manual revision.' }));
    expect(await session.undo(receipt)).toBe(false);
    expect(session.snapshot.source?.[first]).toBe('A later manual revision.');
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls)).not.toContain(opening);
    expect(JSON.stringify(calls)).not.toContain(foundation);
  } finally { await session.lock(); local.db.close(); }
});

test.each(['reordered', 'missing', 'duplicate'] as const)('a %s partial result cannot transfer consent to a replacement', async variant => {
  const selection = 'Rosa brings bread after closing.';
  const original = 'The stage door is red.';
  const replacement = 'The stage door is green.';
  let scan = 0;
  const { session, local, repo } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'background-analysis') return '{"characters":[]}';
    const packet: ReviewInput = JSON.parse(messages[1].content);
    if (packet.task !== 'facts') return JSON.stringify(reviewReply(packet));
    const alias = packet.excerpts![0].alias;
    const rosa = { text: selection, from: [alias] };
    if (++scan === 1) return JSON.stringify({ notes: [rosa, { text: 'Unsupported', from: ['a999'] }] });
    const door = { text: replacement, from: [alias], compare: 'f1' };
    return JSON.stringify({ notes: [door, ...variant === 'missing' ? [] : variant === 'duplicate' ? [rosa, rosa] : [rosa]] });
  }, source => ({ ...source, facts: [{ id: 'door', text: original }],
    brainstorm: [{ id: 'a', kind: 'author', at: 1, text: 'Rosa brings bread after closing. The green paint is still an option.' }] }));
  try {
    await session.organizeNotes();
    const run = session.notesRun!;
    const rosa = session.noteRows(run)[0];
    session.selectNote(run, rosa.id, { text: 'Rosa brings cinnamon bread after closing.' });
    await session.organizeNotes(true);
    const rows = session.noteRows(run);
    expect(rows.find(row => row.text === selection)?.id).toBe(rosa.id);
    expect(rows.find(row => row.text === replacement)?.target).toEqual({ id: 'door', text: original });
    expect(Object.keys(run.selected)).toEqual([rosa.id]);
    expect(await session.saveOrganizedNotes(run)).toBe(variant === 'reordered');
    const saved = await repo.source(session.snapshot.source!.id);
    expect(saved.facts.find(row => row.id === 'door')).toEqual({ id: 'door', text: original });
    expect(saved.facts).toHaveLength(variant === 'reordered' ? 2 : 1);
    expect(saved.receipts).toHaveLength(variant === 'reordered' ? 1 : 0);
  } finally { await session.lock(); local.db.close(); }
});

test('saving silver while a red check runs preserves the old result and rebuilds its dependency on retry', async () => {
  const calls: string[] = [];
  let release: (() => void) | undefined;
  const held = new Promise<void>(resolve => { release = resolve; });
  const { session, local } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'background-analysis') return '{"characters":[]}';
    const packet: ReviewInput = JSON.parse(messages[1].content);
    if (packet.task === 'facts') return JSON.stringify({ notes: [{ text: 'The stage door is green.', compare: 'f1', from: [packet.excerpts![0].alias] }] });
    if (packet.task === 'opening') {
      calls.push(packet.authority!.facts[0].text);
      if (calls.length === 2) await held;
      if (calls.length === 1) throw new Error('Interrupted');
    }
    return JSON.stringify(reviewReply(packet));
  }, source => ({ ...source, opening, facts: [{ id: 'door', text: 'The stage door is red.' }],
    brainstorm: [{ id: 'a', kind: 'author', at: 1, text: decision }] }));
  try {
    await session.organizeNotes();
    const original = session.notesRun!;
    const earlier = session.organizeNotes(true);
    await vi.waitFor(() => expect(calls).toEqual(['The stage door is red.', 'The stage door is red.']));
    const row = session.noteRows(original).find(row => row.target?.id === 'door')!;
    session.selectNote(original, row.id, { text: 'The stage door is silver.' });
    expect(await session.saveOrganizedNotes(original)).toBe(true);
    expect(session.notesAreCurrent(session.snapshot.source!)).toBe(false);
    release?.();
    await earlier;
    expect(session.notesAreCurrent(session.snapshot.source!)).toBe(false);
    await session.organizeNotes(true);
    expect(calls.at(-1)).toBe('The stage door is silver.');
    expect(session.notesAreCurrent(session.snapshot.source!)).toBe(true);
    const receipt = session.snapshot.source!.receipts.find(receipt => receipt.id === row.id)!;
    expect(receipt.proposal.text).toBe('The stage door is green.');
    expect(session.savedNoteText(session.snapshot.source!, receipt)).toBe('The stage door is silver.');
    expect(await session.undo(receipt)).toBe(true);
    expect(session.notesAreCurrent(session.snapshot.source!)).toBe(false);
    await session.organizeNotes(true);
    expect(calls.at(-1)).toBe('The stage door is red.');
  } finally { release?.(); await session.lock(); local.db.close(); }
});

test('a concurrent Idea dismissal invalidates the whole batch before an independent choice can be saved', async () => {
  const idea = 'The visitor comes for spare keys.';
  const fact = 'The stage door is red.';
  const { session, local, repo } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'background-analysis') return '{"characters":[]}';
    const packet: ReviewInput = JSON.parse(messages[1].content);
    return JSON.stringify({ notes: packet.task === 'ideas' ? [{ text: idea, from: [packet.excerpts![0].alias] }] :
      packet.task === 'facts' ? [{ text: fact, from: [packet.excerpts![0].alias] }] : [] });
  }, source => ({ ...source, brainstorm: [{ id: 'a', kind: 'author', at: 1, text: `${fact} ${idea}` }] }));
  try {
    await session.organizeNotes();
    const run = session.notesRun!;
    const rows = session.noteRows(run);
    for (const row of rows) session.selectNote(run, row.id, { text: row.text });
    const dismissal = { id: 'prior-idea', selection: 'rejected' as const, proposal: { id: 'prior-idea', kind: 'idea' as const, text: idea, state: 'later' as const } };
    await session.changeSource(source => ({ ...source, receipts: [dismissal] }));
    expect(await session.saveOrganizedNotes(run)).toBe(false);
    expect(Object.keys(run.selected)).toHaveLength(2);
    expect(await repo.source(session.snapshot.source!.id)).toMatchObject({ receipts: [dismissal], ideas: [], facts: [] });
    session.selectNote(run, rows.find(row => row.product === 'ideas')!.id);
    expect(await session.saveOrganizedNotes(run)).toBe(true);
    expect(session.snapshot.source!.facts.map(row => row.text)).toEqual([fact]);
  } finally { await session.lock(); local.db.close(); }
});

test('a fixed oversized saved Background reports the blocking product before any preparatory read', async () => {
  const dispatched: string[] = [];
  const background = 'A stage light flickers. '.repeat(52_000);
  const { session, local } = await openGenerator(async ({ task, messages }) => {
    if (task === 'background-analysis') dispatched.push(messages[1].content);
    return '{"characters":[]}';
  }, source => ({ ...source, foundation, opening, background: [{ id: 'source', revision: 'r1', title: 'Long ordinary Background',
    origin: 'paste', text: background }], brainstorm: [{ id: 'a', kind: 'author', at: 1, text: decision }] }));
  try {
    await session.organizeNotes();
    expect(session.notesRun?.problem).toMatch(/Saved material exceeds.*facts.*Study saved Background/);
    expect(dispatched).toEqual([]);
  } finally { await session.lock(); local.db.close(); }
});

test('reviewed story passages survive retry, rollback, encrypted reopen and transfer with revision-bound Undo', async () => {
  const answer = 'The fan swallows quiet voices. It runs all night.';
  const first = 'At full speed the extractor swallows quiet voices.';
  const second = 'With the extractor off, the latch opens easily.';
  const calls: { task: string; wire: string }[] = [];
  const complete: Completion = async ({ task, messages }) => {
    calls.push({ task, wire: messages[1].content });
    if (task === 'brainstorm') return JSON.stringify({ reply: answer });
    if (task === 'narrative') return 'Mara reached the alley without raising her voice.';
    return '{"reply":"","sceneCuts":[],"characters":[]}';
  };
  const { local, repo, session } = await openGenerator(complete);
  let reopened: Session | undefined;
  try {
    await session.create('The closing shift', 'story', source => ({ ...source,
      turns: [authoredOpening('Mara switched off the extractor.')] }));
    const scope = session.snapshot.source!.id;
    const discuss = (text: string) => session.discuss('brainstorm', undefined, undefined, text);
    expect(await discuss('How does this room sound?')).toBe(true);
    const earlier = session.snapshot.source!.brainstorm.at(-1)!;
    expect(await discuss('What else should I know?')).toBe(true);
    const reply = session.snapshot.source!.brainstorm.at(-1)!;
    const author = sketchReplyAuthor(session.snapshot.source!, reply)!;
    expect(author.text).toBe('What else should I know?');
    for (const discussionSource of ['adaptation', 'brief', 'scene'] as const) {
      const attached = { ...author, discussionSource };
      const source = session.snapshot.source!;
      expect(sketchReplyAuthor({ ...source, brainstorm: source.brainstorm.map(row => row.id === attached.id ? attached : row) }, reply)).toBeUndefined();
    }
    expect(await session.saveSketch(scope, { ...reply, text: '' }, 'No prose', first)).toBe(false);
    const failures = vi.spyOn(repo, 'update').mockRejectedValueOnce(new DOMException('Synthetic quota failure', 'QuotaExceededError'));
    expect(await session.saveSketch(scope, reply, 'At closing', first, author)).toBe(false);
    failures.mockRestore();
    expect(session.snapshot.source!.background ?? []).toEqual([]);
    const duplicate = await Promise.all([session.saveSketch(scope, reply, 'At closing', first, author),
      session.saveSketch(scope, reply, 'At closing', first, author)]);
    expect(duplicate.filter(Boolean)).toHaveLength(1);
    expect(await session.saveSketch(scope, reply, 'Latch', second, author)).toBe(true);
    const saved = await repo.source(scope);
    expect(saved.receipts.filter(row => sketchReceiptMatches(row, reply))).toHaveLength(2);
    expect(saved.background?.map(part => part.text)).toEqual([first, second]);
    expect(saved.facts).toEqual([]);
    expect(saved.ideas).toEqual([]);
    expect(await session.retryReply(scope, 'brainstorm', reply)).toBe(true);
    const replacement = session.snapshot.source!.brainstorm.at(-1)!;
    expect(replacement).toMatchObject({ id: reply.id, text: reply.text, revision: expect.any(String) });
    expect(saved.receipts.some(row => sketchReceiptMatches(row, replacement))).toBe(false);
    expect(await session.saveSketch(scope, reply, 'Stale', 'A stale preview', author)).toBe(false);
    const currentSketch = { id: id(), reply: earlier, author: sketchReplyAuthor(session.snapshot.source!, earlier)!,
      title: 'At closing', text: 'The exhaust fan takes three seconds to stop.' };
    const stale = { id: id(), reply, author, title: 'Stale', text: 'A stale preview' };
    expect(await session.saveSketches(scope, [currentSketch, stale])).toBe(false);
    expect(await session.saveSketches(scope, [{ ...currentSketch, author: { ...currentSketch.author, revision: id() } }])).toBe(false);
    expect((await repo.source(scope)).receipts).toEqual(saved.receipts);
    expect((await repo.source(scope)).background).toEqual(saved.background);
    const saveAndReplay = async (submission: typeof currentSketch) => {
      expect(await session.saveSketches(scope, [submission])).toBe(true);
      expect(await session.saveSketches(scope, [submission])).toBe(true);
      const stored = await repo.source(scope);
      expect(stored.background?.map(part => part.text)).toEqual([first, second, currentSketch.text]);
      const receipt = stored.receipts.at(-1)!;
      expect(receipt.id).toBe(submission.id);
      expect(await session.undo(receipt)).toBe(true);
      return receipt;
    };
    const undone = await saveAndReplay(currentSketch);
    const resaved = await saveAndReplay({ ...currentSketch, id: id() });
    expect(resaved.object).not.toBe(undone.object);
    expect(await session.rollbackDiscussion(session.discussionRollback(scope, 'brainstorm', earlier)!)).toBe(true);
    expect(session.snapshot.source!.background?.map(part => part.text)).toEqual([first, second]);
    expect(session.snapshot.source!.brainstorm.at(-1)?.id).toBe(earlier.id);
    await session.sendNarrative();
    const narrative = calls.find(call => call.task === 'narrative')!.wire;
    expect(narrative).toContain(first);
    expect(narrative).toContain('Mara switched off the extractor.');
    expect(narrative).not.toContain('It runs all night.');
    await session.lock();
    const unlocked = await Repository.unlock(local, password);
    reopened = new Session(unlocked, await unlocked.globals(), await unlocked.read<Activity>(activityKey), complete);
    const entry = reopened.snapshot.globals.entries.find(row => row.id === scope)!;
    await reopened.open(entry);
    const current = reopened.snapshot.source!;
    expect(current.background?.map(part => part.text)).toEqual([first, second]);
    for (const file of [encodeTransfer({ source: current }), encodeLibrary([{ source: current }]), await encodeBackup([{ source: current }], password)]) {
      const [imported] = await decodeTransfer(new Blob([file]), password);
      expect(imported.background?.map(part => part.text)).toEqual([first, second]);
      expect(imported.background?.[1].id).not.toBe(current.background?.[1].id);
      expect(imported.receipts.at(-1)).toMatchObject({ object: imported.background?.[1].id,
        backgroundUndo: { revision: imported.background?.[1].revision }, text: second });
    }
    const [firstReceipt, secondReceipt] = current.receipts;
    const revised = 'At full speed, the extractor covers a whisper.';
    expect(await reopened.changeBackground(scope, backgroundBasis(current).parts, parts => parts.map((part, index) =>
      index === 0 ? { ...part, revision: id(), text: revised } : part))).toBe(true);
    expect(await reopened.undo(secondReceipt)).toBe(true);
    expect(await reopened.undo(firstReceipt)).toBe(false);
    expect(reopened.editSaveFailed).toBe(false);
    expect(reopened.snapshot.source!.background?.map(part => part.text)).toEqual([revised]);
    expect(await reopened.copy('Included', 'story')).toBe(true);
    expect(reopened.snapshot.source!.background?.map(part => part.text)).toEqual([revised]);
    expect(reopened.snapshot.source!.background?.[0].id).not.toBe(current.background?.[0].id);
    expect(reopened.snapshot.source!.brainstorm).toEqual([]);
    await reopened.open(entry);
    expect(await reopened.copy('Excluded', 'story', undefined, { ideas: false, summaries: false, opening: true, background: false })).toBe(true);
    expect(reopened.snapshot.source!.background ?? []).toEqual([]);
  } finally { await (reopened ?? session).lock(); local.db.close(); }
});

const subjectRow = (name: string, kind: SketchRow['kind'] = 'person', level: SketchRow['level'] = 'brief', focus = ''): SketchRow =>
  ({ id: id(), name, kind, level, focus });

test('sensory plans balance brief groups and bind exact numbered headings to row identity', () => {
  for (let detailed = 0; detailed <= 9; detailed++) {
    for (let brief = 0; brief <= 30; brief++) {
      const rows = [...Array.from({ length: brief }, () => subjectRow('Sâm $& <animal>', 'animal')),
        ...Array.from({ length: detailed }, () => subjectRow('Sâm $& <animal>', 'place', 'detailed'))];
      const jobs = sensoryPlan(rows, 'project', '');
      expect(jobs).toHaveLength(sketchRequestCount(rows));
      expect(jobs.flatMap(job => job.rows.map(row => row.id))).toEqual([
        ...rows.slice(brief), ...rows.slice(0, brief),
      ].map(row => row.id));
      const sizes = jobs.filter(job => job.level === 'brief').map(job => job.rows.length);
      if (sizes.length) expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
  }
  const a = subjectRow('Ôtis $& <dog>', 'animal', 'brief', 'Gait');
  const b = subjectRow(a.name, a.kind, a.level, 'After rain');
  const c = subjectRow('The counter', 'place');
  const [job] = sensoryPlan([a, b, c], 'story', 'After closing');
  const first = `1. ${a.name} (animal)\nTwo clicks and a scrape.`;
  const second = `2. ${a.name} (animal)\nThe coat smells of damp wool.`;
  const third = '3. The counter (place)\nThe edge chills a bare forearm.';
  expect(job.question).toContain(`1. ${a.name} (animal)\nFocus for this entry: Gait`);
  expect(job.question).toContain(`2. ${b.name} (animal)\nFocus for this entry: After rain`);
  expect(readSensoryReply(job, [third, second, first].join('\n\n'))).toEqual({
    passages: [{ row: a, text: 'Two clicks and a scrape.' }, { row: b, text: 'The coat smells of damp wool.' },
      { row: c, text: 'The edge chills a bare forearm.' }], unmatched: false,
  });
  expect(readSensoryReply(job, [first, second, '8. An extra crow (animal)\nBlack feathers.', first, third].join('\n\n')))
    .toMatchObject({ passages: [{ row: b }, { row: c }], unmatched: true });
  expect(readSensoryReply(job, [first, third].join('\n\n')).passages.map(item => item.row.id)).toEqual([a.id, c.id]);
  expect(() => sensoryPlan([a, a], 'story', '')).toThrow(/own row/);
  expect(() => sensoryPlan([subjectRow('First\nSecond')], 'story', '')).toThrow(/one line/);
});

test('sensory story requests carry retained context in each prompt version and admit only planning text', async () => {
  const turn = authoredOpening('A foghorn went silent as the ferry tied up.');
  const reference = 'The waiting room smells of rope. The dog never barks.';
  const fact = 'The ticket clerk is known only by voice.';
  const conversation = 'Leave the clerk’s identity unanswered.';
  const requests: string[] = [];
  const responses = [
    'The dog’s brass tag taps twice against the rail when he sits.',
    '1. Ticket clerk (person)\nHer consonants carry past the booth.\n\n2. Ramp (place)\nThe rail leaves a cold stripe on the palm.\n\n3. Waiting room (place)\nWater tick-ticks down the window.',
  ];
  const ordinary = 'Help me choose a future ferry scene.';
  const { local, repo, session } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const question = JSON.parse(messages[1].content).currentAuthor;
    requests.push(JSON.stringify(messages));
    if (question === ordinary) return '{"reply":"The ferry could wait.","ideas":[{"text":"A delayed ferry can strand the clerk."}]}';
    return JSON.stringify({ reply: responses[(requests.length - 1) % 2], topicsDiscussed: ['sensory', 'opening'],
      ideas: [{ text: 'An unauthorized future event.' }], changes: [{ kind: 'fact', text: 'An unauthorized fact.' }],
      director: 'An unauthorized direction.', rememberedDetails: [{ text: 'An unauthorized detail.' }] });
  });
  try {
    await session.create('Fog at the terminal', 'story', source => ({ ...source, turns: [turn],
      background: [newBackgroundPart('Waiting room', reference, 'supplement')],
      facts: [{ id: id(), text: fact }],
      brainstorm: [{ id: id(), kind: 'author', at: 1, text: conversation }],
    }));
    const scope = session.snapshot.source!.id;
    const row = subjectRow('Dog', 'animal', 'detailed', 'Recognizable while sitting');
    const group = [subjectRow('Ticket clerk'), subjectRow('Ramp', 'place'), subjectRow('Waiting room', 'place')];
    const exclude: string[] = [];
    for (const version of systemPromptVersions) {
      await session.settings({ ...session.snapshot.globals.settings, systemPromptVersion: version });
      const preview = session.previewSensoryBatch(scope, [row, ...group], 'On the last ferry', exclude);
      expect(preview.version).toBe(version);
      expect(preview.jobs).toHaveLength(2);
      expect(await session.runSensoryBatch(preview, ({ answer }) => {
        if (answer) exclude.push(answer.author.id, answer.reply.id);
      }, () => false)).toEqual({});
      const [dog, brief] = requests.slice(-2);
      for (const request of [dog, brief]) {
        for (const part of [turn.prose, reference, fact, conversation, 'On the last ferry']) expect(request).toContain(part);
        expect(request).not.toMatch(/nextOpenTopic|topicsDiscussed|Use changes for reviewable corrections|Valid structured ideas save/);
      }
      expect(dog).toContain('weight or texture');
      expect(dog).toContain('Recognizable while sitting');
      expect(brief).not.toContain('Recognizable while sitting');
      expect(brief).not.toContain('brass tag');
    }
    const durable = await repo.source(scope);
    expect(durable.turns).toEqual([turn]);
    expect(durable.writing).toEqual([]);
    expect(durable.ideas).toEqual([]);
    expect(durable.directions).toEqual([]);
    expect(durable.facts.map(row => row.text)).toEqual([fact]);
    expect(durable.brainstorm.filter(row => row.kind === 'epoch')).toHaveLength(1);
    expect(durable.brainstorm.filter(row => row.kind === 'partner')).toHaveLength(6);
    expect(durable.brainstorm.at(-1)).toMatchObject({ replyTo: durable.brainstorm.at(-2)?.id, anchor: { version: turn.version } });
    expect(durable.background?.map(part => part.text)).toEqual([reference]);
    expect(await session.discuss('brainstorm', undefined, undefined, ordinary)).toBe(true);
    expect(requests.at(-1)).toContain('brass tag');
    expect(session.snapshot.source?.ideas.map(row => row.text)).toContain('A delayed ferry can strand the clerk.');
  } finally { await session.lock(); local.db.close(); }
});

test('sensory dispatch stops, fences changed sources, and retains failed writes without another request', async () => {
  let behavior = 'stop';
  let release!: () => void;
  let signal: AbortSignal | undefined;
  const requests: string[] = [];
  const { session, local, repo } = await openGenerator(async input => {
    if (input.task !== 'brainstorm') return '{"characters":[]}';
    signal = input.signal;
    requests.push(JSON.parse(input.messages[1].content).currentAuthor);
    if (behavior === 'stop' && requests.length === 2 || behavior === 'late') {
      await new Promise<void>(resolve => { release = resolve; });
    }
    if (behavior === 'invalid') return '{"reply":';
    if (behavior === 'incomplete') throw new IncompleteStructuredResponse();
    if (behavior === 'transport') throw new Error('Synthetic provider rejection');
    return '{"reply":"The purple latch hums in a cold wind.","topicsDiscussed":["sensory","premise"]}';
  });
  try {
    const scope = session.snapshot.source!.id;
    const rows = ['Mara', 'Otis', 'The counter'].map(name => subjectRow(name, 'person', 'detailed'));
    const review = (pending: SketchRow[] = rows) => session.previewSensoryBatch(scope, pending, '');
    const durable = async () => (await repo.source(scope)).brainstorm.filter(row => row.kind === 'partner');
    let stop = false;
    const initial = review();
    const first = session.runSensoryBatch(initial, () => {}, () => stop);
    expect(await session.runSensoryBatch(initial, () => {}, () => false)).toHaveProperty('problem');
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    stop = true;
    release();
    expect(await first).toEqual({});
    expect(requests).toHaveLength(2);
    expect(await durable()).toHaveLength(2);
    expect([...topicMarks(session.snapshot.source!)]).toEqual(['sensory']);
    expect(await session.setTopic(scope, 'sensory', false)).toBe(true);
    for (const failure of ['invalid', 'incomplete', 'transport']) {
      behavior = failure;
      const before = requests.length;
      const result = await session.runSensoryBatch(review(rows.slice(2)), () => {}, () => false);
      expect(result.problem).toBeTruthy();
      expect(result.recover).toBeUndefined();
      expect(requests).toHaveLength(before + 1);
      expect(await durable()).toHaveLength(2);
    }
    behavior = 'write error';
    const update = repo.update.bind(repo);
    const failed = vi.spyOn(repo, 'update').mockImplementation((key, operations) => key === sourceKey(scope)
      ? Promise.reject(new DOMException('Synthetic quota', 'QuotaExceededError')) : update(key, operations));
    const save = await session.runSensoryBatch(review(rows.slice(2)), () => {}, () => false);
    failed.mockRestore();
    expect(save).toHaveProperty('problem');
    expect(save.recover).toBeTypeOf('function');
    const beforeRecover = requests.length;
    expect(await durable()).toHaveLength(2);
    const recovered = await save.recover!();
    expect(recovered?.reply.id).toBe((await durable()).at(-1)?.id);
    expect(requests).toHaveLength(beforeRecover);
    expect(topicMarks(session.snapshot.source!).has('sensory')).toBe(false);

    behavior = 'late';
    const late = session.runSensoryBatch(review(), () => {}, () => false);
    await vi.waitFor(() => expect(requests).toHaveLength(beforeRecover + 1));
    expect(await session.changeSource(source => ({ ...source, foundation: 'The author revised the premise.' }))).toBe(true);
    release();
    expect(await late).toHaveProperty('problem');
    expect(await durable()).toHaveLength(3);

    const cancelled = session.runSensoryBatch(review(), () => {}, () => false);
    await vi.waitFor(() => expect(requests).toHaveLength(beforeRecover + 2));
    await session.open();
    expect(signal?.aborted).toBe(true);
    release();
    expect(await cancelled).toHaveProperty('problem');
    expect(await durable()).toHaveLength(3);
  } finally { await session.lock(); local.db.close(); }
});

test('long sensory questions split before approval and a missing Pepper retries alone', async () => {
  const requests: string[] = [];
  const { session, local, repo } = await openGenerator(async ({ task, messages }) => {
    if (task !== 'brainstorm') return '{"characters":[]}';
    const { currentAuthor } = JSON.parse(messages[1].content);
    requests.push(currentAuthor);
    const answer = requests.length === 1
      ? '1. Otis (animal)\nOtis scrapes the tile.\n\n2. Ruth (person)\nRuth whispers.\n\n3. The counter (place)\nThe lip is cold.'
      : '1. Pepper (animal)\nA white tail feather flashes on the awning.';
    return JSON.stringify({ reply: answer });
  });
  try {
    const scope = session.snapshot.source!.id;
    const rows = [subjectRow('Otis', 'animal'), subjectRow('Ruth'), subjectRow('The counter', 'place'), subjectRow('Pepper', 'animal')];
    const oversized = rows.map(row => ({ ...row, focus: 'detail '.repeat(1400) }));
    const split = session.previewSensoryBatch(scope, oversized, '');
    expect(split.jobs.map(job => job.rows.map(row => row.id))).toEqual([
      rows.slice(0, 2).map(row => row.id), rows.slice(2).map(row => row.id),
    ]);
    expect(() => session.previewSensoryBatch(scope, [rows[0]], 'long '.repeat(6400))).toThrow(/Shorten the focus for Otis/);
    expect(requests).toEqual([]);
    const completed: string[] = [];
    const discussion: string[] = [];
    const receive: Parameters<Session['runSensoryBatch']>[1] = ({ answer }) => {
      if (!answer) return;
      completed.push(...answer.passages.map(passage => passage.row.id));
      discussion.push(answer.author.id, answer.reply.id);
    };
    expect(await session.runSensoryBatch(session.previewSensoryBatch(scope, rows, ''), receive, () => false)).toEqual({});
    const remaining = rows.filter(row => !completed.includes(row.id));
    expect(remaining.map(row => row.name)).toEqual(['Pepper']);
    const retry = session.previewSensoryBatch(scope, remaining, '', discussion);
    expect(await session.runSensoryBatch(retry, receive, () => false)).toEqual({});
    expect(completed).toEqual(rows.map(row => row.id));
    expect(requests).toHaveLength(2);
    expect(requests[1]).toContain('1. Pepper (animal)');
    expect(requests[1]).not.toMatch(/Otis|Ruth|counter/);
    expect((await repo.source(scope)).brainstorm.filter(row => row.kind === 'partner')).toHaveLength(2);
  } finally { await session.lock(); local.db.close(); }
});
