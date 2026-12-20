import { expect, test } from 'vitest';
import { emptyDerived, initialGlobals, newSource, type Idea, type Source, type Turn } from '../src/domain';
import { decodeTimingChecks, savedOpportunity } from '../src/ideaOpportunities';
import { ideaTimingStatus, projectActivations } from '../src/ideaTiming';

const room: Idea = { id: 'room-idea', revision: 'r', state: 'later', text: 'Let Mara find the token.', updated: 1,
  timing: { kind: 'upcoming', description: 'When Mara enters the guest room.' } };
const letter = { ...room, id: 'letter-idea', text: 'Have the courier recognize the seal.' };
const open = { idea: 'W1', status: 'open', turn: 1, field: 'prose', quote: 'sat on the bed.', reason: 'She entered and is still in the guest room.' };
const prose = (version: string, text: string): Turn => ({ id: version, version, prose: text, mode: 'write', input: '', pov: '' });
const atRoom = () => ({ ...newSource('Guest room', 'story', initialGlobals().settings), ideas: [room, letter], turns: [
  prose('arrival', 'Mara entered the guest room and sat on the bed.'), prose('quiet', 'The bedspread was rough under her fingers.'),
] });
const rows = (source: Source) => source.turns.map(({ input, prose, mode, version }, index) => ({ input, prose, mode, version, turn: index + 1 }));
const clean = (text: string) => text;

test('a bad timing row or duplicate reference never confers authority on its siblings', () => {
  const source = atRoom();
  const latest = { ...open, turn: 2, idea: 'W2', quote: 'The bedspread was rough' };
  const check = (timingChecks: unknown) => decodeTimingChecks({ timingChecks }, source.ideas, rows(source), source, emptyDerived(), clean);
  const partial = check([{ ...open, turn: 999 }, latest]);
  expect(partial.report).toEqual({ checks: ['bad evidence', 'open'], invalid: 0 });
  expect(partial.observations.map(item => item.id)).toEqual([letter.id]);
  expect(check([open, open]).report.checks).toEqual(['duplicate', 'missing']);
  expect(check([open, { idea: 'room-idea', status: 'open' }]).report).toEqual({ checks: ['open', 'missing'], invalid: 1 });
  expect(check([open, latest, { idea: 'W3', status: 'waiting' }]).report.checks).toEqual(['malformed', 'malformed']);
  expect(check(null).report.checks).toEqual(['malformed', 'malformed']);
  expect(check([{ idea: 'W1', status: 'waiting' }, { idea: 'W2', status: 'uncertain' }]).report.checks).toEqual(['waiting', 'uncertain']);
  expect(check([{ ...open, reason: 'x'.repeat(301) }]).report.checks).toEqual(['bad evidence', 'missing']);
});

test('sent fiction evidence must be contiguous, and truncated evidence can support review only', () => {
  const source = atRoom();
  source.ideas = [{ ...room, conditionDecision: { mode: 'auto', revision: 'r' } }];
  source.turns.push(prose('continuation', 'Mara reached for her shoe.'));
  source.turns[0] = { ...source.turns[0], mode: 'instruct', input: 'Have her reach the guest room.' };
  const derive = (evidence: ReturnType<typeof rows>, candidate = open) =>
    decodeTimingChecks({ timingChecks: [candidate] }, source.ideas, evidence, source, emptyDerived(), clean);
  const sent = rows(source);
  expect(derive(sent, { ...open, field: 'write' }).report.checks).toEqual(['bad evidence']);
  expect(derive(sent.filter(row => row.turn !== 2)).report.checks).toEqual(['bad evidence']);
  expect(derive(sent.map(row => row.turn === 2 ? { ...row, version: 'not-retained' } : row)).report.checks).toEqual(['bad evidence']);
  const truncated = derive(sent.map(row => row.turn === 1 ? { ...row, prose: 'sat on the bed.' } : row));
  expect(truncated.report.checks).toEqual(['review only']);
  const derived = { ...emptyDerived(), ideaOpportunities: truncated.observations };
  expect(ideaTimingStatus(source.ideas[0], source, derived).state).toBe('suggest');
  expect(projectActivations(source, derived).selected).toEqual([]);
  const supported = derive(sent).observations;
  expect(projectActivations(source, { ...derived, ideaOpportunities: supported }).selected.map(item => item.waiting.id)).toEqual([room.id]);
  const edited = { ...source, turns: source.turns.map((turn, index) => index === 1 ? { ...turn, version: 'changed' } : turn) };
  expect(savedOpportunity(edited.ideas[0], edited, { ...derived, ideaOpportunities: supported })).toBeUndefined();
});

test('an exact quote belongs to its cited field, and input is an alias only for literal Write', () => {
  const source = atRoom();
  source.turns[0] = { ...source.turns[0], input: 'Mara pushed open the guest room door.' };
  const check = (update: Partial<typeof open>) => decodeTimingChecks({ timingChecks: [{ ...open, ...update }] },
    source.ideas, rows(source), source, emptyDerived(), clean);
  expect(check({ field: 'input', quote: '  pushed open the guest room door.  ' }).observations[0]?.field).toBe('input');
  for (const update of [{ field: 'prose', quote: 'pushed open' }, { field: 'input' }, { field: 'other' },
    { quote: 'SAT on the bed.' }, { quote: '' }, { quote: 'a'.repeat(201) }, { reason: ' ' }]) {
    expect(check(update).report.checks[0]).toBe('bad evidence');
  }
  source.turns[0].mode = 'instruct';
  expect(check({ field: 'input', quote: source.turns[0].input }).report.checks[0]).toBe('bad evidence');
});

const discovery = 'She unwrapped the parcel and found a signed copy of *The Last Crossing* inside.';
const courierWaits = 'The courier waited by the door for her to sign the receipt.';
const delivery = `${discovery} ${courierWaits}`;

test.each([
  ['a meaningful excerpt shorter than 20 characters', 'found a signed copy', 'closed'],
  ['a short excerpt within the preferred range', 'unwrapped the parcel and found a signed copy', 'closed'],
  ['an excerpt with the original Markdown', 'found a signed copy of *The Last Crossing* inside.', 'closed'],
  ['an excerpt longer than 80 characters', delivery, 'closed'],
  ['an excerpt with Markdown removed', 'found a signed copy of The Last Crossing inside.', 'bad evidence'],
])('closure evidence with %s', (_label, quote, outcome) => {
  const source = atRoom();
  source.ideas = [
    { ...room, text: 'Let Mara find a signed copy of The Last Crossing.' },
    { ...letter, text: 'Have Mara sign the receipt.', timing: { kind: 'upcoming', description: 'When the courier waits for her signature.' } },
  ];
  source.turns.push(prose('delivery', delivery));
  const reason = 'Mara already found the signed book.';
  const closure = { ...open, status: 'closed', turn: 3, quote, reason };
  const sibling = { ...open, idea: 'W2', turn: 3, quote: courierWaits, reason: 'The courier is still waiting for a signature.' };
  const result = decodeTimingChecks({ timingChecks: [closure, sibling] }, source.ideas, rows(source), source, emptyDerived(), clean);
  expect(result.report).toEqual({ checks: [outcome, 'open'], invalid: 0 });
  expect(result.observations).toMatchObject(outcome === 'closed' ? [
    { id: room.id, status: 'closed', field: 'prose', reason, basis: { predecessor: 'quiet', versions: ['delivery'] } },
    { id: letter.id, status: 'open' },
  ] : [{ id: letter.id, status: 'open' }]);
});

test('renewal preserves the original opening and closure permits a self-contained new witness', () => {
  const source = atRoom();
  source.ideas = [{ ...room, conditionDecision: { mode: 'auto', revision: 'r' } }];
  const derived = { ...emptyDerived(), ideaOpportunities: decodeTimingChecks({ timingChecks: [open] },
    source.ideas, rows(source), source, emptyDerived(), clean).observations };
  const original = structuredClone(derived.ideaOpportunities[0]);
  source.turns.push(prose('stand', 'Mara nudged the stand with her elbow.'));
  const confirming = { ...open, turn: 3, quote: 'nudged the stand' };
  const check = (candidate: typeof open, evidence = rows(source)) =>
    decodeTimingChecks({ timingChecks: [candidate] }, source.ideas, evidence, source, derived, clean);
  for (const incomplete of [rows(source).slice(1), rows(source).filter(row => row.turn !== 2)]) {
    const result = check(confirming, incomplete);
    expect(result.report.checks).toEqual(['review only']);
    expect(result.observations).toEqual([]);
    expect(derived.ideaOpportunities[0]).toEqual(original);
    expect(ideaTimingStatus(source.ideas[0], source, derived).state).toBe('suggest');
  }
  const renewed = check(confirming).observations;
  expect(renewed[0]).toMatchObject({ discovered: original.discovered, field: original.field,
    basis: { versions: ['arrival', 'quiet', 'stand'] } });
  expect(projectActivations(source, { ...derived, ideaOpportunities: renewed }).selected).toHaveLength(1);
  const edited = { ...source, turns: source.turns.map((turn, index) => index === 1 ? { ...turn, version: 'edited' } : turn) };
  expect(savedOpportunity(source.ideas[0], edited, { ...derived, ideaOpportunities: renewed })).toBeUndefined();

  source.turns.push(prose('exit', 'Mara left the guest room.'));
  const closure = check({ ...open, status: 'closed', turn: 4, quote: 'left the guest room' }, rows(source).slice(3)).observations;
  expect(closure[0]?.status).toBe('closed');
  const closed = { ...derived, ideaOpportunities: closure };
  source.turns.push(prose('hallway', 'Mara adjusted her sleeve in the hallway.'));
  const stale = decodeTimingChecks({ timingChecks: [open] }, source.ideas, rows(source), source, closed, clean);
  expect(stale.report.checks).toEqual(['stale']);
  expect(stale.observations).toEqual([]);
  expect(projectActivations(source, closed).selected).toEqual([]);
  source.turns.push(prose('reentry', 'Mara came back inside.'));
  const reopened = decodeTimingChecks({ timingChecks: [{ ...open, turn: 6, quote: 'came back inside' }] },
    source.ideas, rows(source).slice(-1), source, closed, clean);
  expect(reopened.observations[0]).toMatchObject({ status: 'open', basis: { predecessor: 'hallway', versions: ['reentry'] } });
});
