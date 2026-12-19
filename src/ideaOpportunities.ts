import type { Derived, Idea, Source } from './domain';
import type { ScenePosition } from './scenes';

type Witness = { predecessor?: string; versions: string[] };
export type IdeaOpportunity = {
  id: string;
  revision: string;
  status: 'open' | 'closed';
  basis: Witness;
  field: ScenePosition['field'];
  reason: string;
  discovered: string;
  reviewOnly?: true;
  rearmedBy?: Witness;
};
export type TimingOutcome = 'open' | 'closed' | 'waiting' | 'uncertain' | 'missing' | 'malformed' |
  'duplicate' | 'bad evidence' | 'review only' | 'stale';
export type TimingReport = {
  eligible: number;
  sent: number;
  budgetSkipped: number;
  invalid: number;
  earlierOmitted: boolean;
  timingOnly: boolean;
  checks: TimingOutcome[];
  save?: 'saved' | 'no change' | 'save failed' | 'stale';
};

export const describedCondition = (idea: Idea) => idea.timing?.kind === 'upcoming' && !idea.timing.planId &&
  idea.timing.description?.trim() && idea.timing.description.length <= 300 ? idea.timing.description.trim() : undefined;

export function retainedWitness(source: Source, basis: Witness) {
  const first = source.turns.findIndex(turn => turn.version === basis.versions[0]);
  return first >= 0 && source.turns[first - 1]?.version === basis.predecessor &&
    basis.versions.every((version, index) => source.turns[first + index]?.version === version);
}

export function savedOpportunity(idea: Idea, source: Source, derived: Derived) {
  return derived.ideaOpportunities?.find(item => item.id === idea.id && item.revision === idea.revision &&
    retainedWitness(source, item.basis) && (!item.rearmedBy || retainedWitness(source, item.rearmedBy)));
}

export function waitingRow(idea: Idea, index: number) {
  return { idea: `W${index + 1}`, text: idea.text.slice(0, 1000), clipped: idea.text.length > 1000 ? true : undefined,
    start: idea.timing?.kind, activateWhen: describedCondition(idea) };
}

export type SentExchange = { turn: number; version: string; mode: string; prose: string; input: string };

export function decodeTimingChecks(response: Record<string, unknown>, sent: (Idea | undefined)[], recent: SentExchange[], source: Source,
  derived: Derived, clean: (text: string) => string) {
  const received = response.timingChecks;
  const report: Pick<TimingReport, 'checks' | 'invalid'> = { checks: [], invalid: 0 };
  const observations: IdeaOpportunity[] = [];
  const rows: unknown[] = Array.isArray(received) && received.length <= sent.length ? received : [];
  const malformed = received !== undefined && rows !== received;
  const byRef = new Map<string, Record<string, unknown>[]>();
  for (const item of rows) {
    const row = item as Record<string, unknown> | null;
    if (typeof row?.idea !== 'string' || !sent.some((_, index) => row.idea === `W${index + 1}`)) { report.invalid++; continue; }
    byRef.set(row.idea, [...byRef.get(row.idea) ?? [], row]);
  }
  if (malformed) report.invalid++;
  const head = source.turns.length;
  const version = source.turns.at(-1)?.version;
  const available = new Map(recent.map(row => [row.turn, row]));
  const exchangeMatches = (sent: SentExchange, retained: Source['turns'][number]) =>
    sent.prose === retained.prose && (retained.mode !== 'write' || sent.input === retained.input);
  function assess(idea: Idea | undefined, index: number): TimingOutcome {
    if (!idea) return 'stale';
    const entries = byRef.get(`W${index + 1}`);
    if (!entries) return malformed ? 'malformed' : 'missing';
    if (entries.length !== 1) return 'duplicate';
    const { status, turn, field, reason, quote } = entries[0];
    if (status === 'waiting' || status === 'uncertain') return status;
    if (status !== 'open' && status !== 'closed') return 'malformed';
    if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 1 || turn > head || !version ||
        typeof reason !== 'string' || !reason.trim() || reason.trim().length > 300) return 'bad evidence';
    const freeform = Boolean(describedCondition(idea));
    if (!freeform && (turn !== head || status !== 'open')) return 'bad evidence';
    const cited = available.get(turn);
    const literal = cited?.mode === 'write' && cited.input.trim() ? cited.input : undefined;
    const surface = field === 'prose' ? cited?.prose : field === 'write' || field === 'input' ? literal : undefined;
    const exact = typeof quote === 'string' ? quote.trim() : '';
    if (!exact || exact.length > 200 || !surface?.includes(exact)) return 'bad evidence';
    const span = source.turns.slice(turn - 1);
    let clipped = idea.text.length > 1000;
    for (const [offset, retained] of span.entries()) {
      const sentTurn = available.get(turn + offset);
      if (sentTurn?.version !== retained.version || sentTurn.mode !== retained.mode) return 'bad evidence';
      if (!exchangeMatches(sentTurn, retained)) clipped = true;
    }
    const prior = savedOpportunity(idea, source, derived);
    const order = (key?: string) => source.turns.findIndex(item => item.version === key) + 1;
    const decision = idea.conditionDecision?.revision === idea.revision ? idea.conditionDecision : undefined;
    const deferred = decision?.mode === 'defer';
    const skipped = deferred ? order(decision.version) : 0;
    if (deferred && !skipped) return 'stale';
    if (prior && head <= order(prior.basis.versions.at(-1))) return 'stale';
    if (status === 'closed') {
      if (clipped) return 'review only';
      if (turn <= skipped || prior && turn <= order(prior.basis.versions[0])) return 'stale';
    } else {
      if (prior?.status === 'closed' && (clipped || turn <= order(prior.basis.versions.at(-1)))) return 'stale';
      if (prior?.rearmedBy && (clipped || turn <= order(prior.rearmedBy.versions.at(-1)))) return 'stale';
      if (deferred && (!prior || prior.status === 'open' && !prior.rearmedBy)) return 'stale';
    }
    let basis: Witness = { predecessor: source.turns[turn - 2]?.version, versions: span.map(item => item.version) };
    let openingField = field === 'prose' ? 'prose' as const : 'input' as const;
    if (freeform && status === 'open' && prior?.status === 'open') {
      // A later confirming quote can extend the witness, but cannot move its opening.
      const opening = order(prior.basis.versions[0]);
      const originalSpan = source.turns.slice(opening - 1);
      if (clipped || !originalSpan.every((retained, offset) => {
        const sent = available.get(opening + offset);
        return sent?.version === retained.version && sent.mode === retained.mode && exchangeMatches(sent, retained);
      })) return 'review only';
      basis = { predecessor: prior.basis.predecessor, versions: originalSpan.map(item => item.version) };
      openingField = prior.field;
    }
    // The model proposes a semantic reading. Only native, contiguous sent story
    // evidence can carry it into a later request or author action.
    observations.push({ id: idea.id, revision: idea.revision!, status,
      field: openingField, reason: clean(reason.trim()).slice(0, 300), basis,
      discovered: status === 'open' && prior?.status === 'open' ? prior.discovered : version,
      reviewOnly: clipped ? true : undefined,
      rearmedBy: status === 'open' && deferred ? prior?.status === 'closed' ? prior.basis : prior?.rearmedBy : undefined });
    return clipped ? 'review only' : status;
  }
  report.checks = sent.map(assess);
  return { observations, report };
}
