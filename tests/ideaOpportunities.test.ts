import { expect, test } from 'vitest';
import { emptyDerived, initialGlobals, newSource, type Idea, type Source, type Turn } from '../src/domain';
import { decodeTimingChecks, savedOpportunity } from '../src/ideaOpportunities';
import { ideaTimingStatus, projectActivations } from '../src/ideaTiming';

const room: Idea = { id: 'room-idea', revision: 'r', state: 'later', text: 'Let Mara find the token.', updated: 1,
  timing: { kind: 'upcoming', description: 'When Mara enters the guest room.' } };
const letter = { ...room, id: 'letter-idea', text: 'Have the courier recognize the seal.' };
const open = { idea: 'W1', status: 'open', turn: 1, field: 'prose', reason: 'She entered and is still in the guest room.' };
const prose = (version: string, text: string): Turn => ({ id: version, version, prose: text, mode: 'write', input: '', pov: '' });
const atRoom = () => ({ ...newSource('Guest room', 'story', initialGlobals().settings), ideas: [room, letter], turns: [
  prose('arrival', 'Mara entered the guest room and sat on the bed.'), prose('quiet', 'The bedspread was rough under her fingers.'),
] });
const rows = (source: Source) => source.turns.map(({ input, prose, mode, version }, index) => ({ input, prose, mode, version, turn: index + 1 }));
const clean = (text: string) => text;

test('a bad timing row or duplicate reference never confers authority on its siblings', () => {
  const source = atRoom();
  const latest = { ...open, turn: 2, idea: 'W2' };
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
