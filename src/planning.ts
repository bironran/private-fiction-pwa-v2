import { anchorText, latest, replaceUnique, type Fact, type Message, type Proposal, type Source } from './domain';
import { requestTokens } from './background';

export const projectSuggestionRequest = 'Suggest story foundations and opening.';
export type SetupScope = 'foundation' | 'opening' | 'both';
export type ProposalReference = { message: string; revision?: string; proposal: string };
export type PlanningAction =
  | { kind: 'ordinary' }
  | { kind: 'setup'; scope: SetupScope; origin?: ProposalReference; directions?: string; keepWords?: string }
  | { kind: 'proposal-discussion'; origin: ProposalReference };
export type DiscussionSpan = { message: string; revision?: string; witness: string; start?: number; end?: number };
export type ReviewRange = { first: string; last: string; start?: number; end?: number };
export type Coverage = { direct: DiscussionSpan[]; via: string[]; missing: number; copied?: true };
export type Detail = { id: string; text: string; from: DiscussionSpan[]; compare?: string; wordingCheck?: true };
export type DetailReview = { basis: string; rows: Detail[]; partial?: true };
export type PlanningProjection = { coverage: Coverage; aliases: Map<string, DiscussionSpan>; facts: Map<string, string> };

export const setupFields = (scope: SetupScope): ('foundation' | 'opening')[] => scope === 'both' ? ['foundation', 'opening'] : [scope];
export const detailKey = (text: string) => text.normalize('NFC').replace(/\r\n?/gu, '\n').trim();

export function actionFor(source: Pick<Source, 'kind'>, message?: Message): PlanningAction | undefined {
  if (source.kind !== 'project' || !message) return;
  return message.planning ?? (message.kind === 'author' && message.text === projectSuggestionRequest
    ? { kind: 'setup', scope: 'both' } : undefined);
}

export function eligiblePlanning(source: Pick<Source, 'kind' | 'brainstorm'>, current?: string) {
  const special = new Set(source.brainstorm.filter(message => {
    const action = actionFor(source, message);
    return message.discussionSource || action && action.kind !== 'ordinary';
  }).map(message => message.id));
  return source.brainstorm.filter(message => message.id !== current && message.kind !== 'summary' &&
    !special.has(message.id) && (!message.replyTo || !special.has(message.replyTo)));
}

export function proposalReference(message: Message, proposal: Proposal): ProposalReference {
  return { message: message.id, revision: message.revision, proposal: proposal.id };
}

export function resolveProposal(source: Pick<Source, 'brainstorm'>, ref: ProposalReference) {
  const message = source.brainstorm.find(row => row.id === ref.message && row.revision === ref.revision);
  const proposal = message?.proposals?.find(item => item.id === ref.proposal);
  if (message && proposal && (proposal.kind === 'foundation' || proposal.kind === 'opening')) return { message, proposal };
}

export function replaceDocument(value: string, proposal: Extract<Proposal, { kind: 'foundation' | 'opening' }>, edited = proposal.text) {
  if (proposal.whole || proposal.kind === 'opening') return value === proposal.before ? edited : undefined;
  return replaceUnique(value, proposal.before, edited);
}

// A compact change witness for review freshness and portable coverage. It is
// not used as a permission, signature or substitute for checking exact saved text.
export function planningWitness(value: unknown) {
  const text = JSON.stringify(value);
  let low = 0x811c9dc5, high = 0x1505;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    low = Math.imul(low ^ unit, 0x01000193);
    high = Math.imul(high, 33) ^ unit;
  }
  return [text.length, low >>> 0, high >>> 0].join('.');
}

export const discussionSpan = (row: Message): DiscussionSpan => ({
  message: row.id, ...(row.revision && { revision: row.revision }), witness: planningWitness([row.kind, row.text, row.anchor?.ordinal, row.anchor?.preview]),
});

export function sameSpan(span: DiscussionSpan, row: Message) {
  const current = discussionSpan(row);
  return span.message === current.message && span.revision === current.revision && span.witness === current.witness;
}

export function acceptedPlanning(source: Pick<Source, 'brainstorm' | 'writing'>) {
  return [...new Map([...source.brainstorm, ...source.writing].filter(row => row.kind === 'summary')
    .map(row => [row.id, row])).values()].sort((left, right) => left.at - right.at);
}

function spansByMessage(spans: DiscussionSpan[]) {
  const result = new Map<string, DiscussionSpan[]>();
  for (const span of spans) {
    const rows = result.get(span.message);
    if (rows) rows.push(span);
    else result.set(span.message, [span]);
  }
  return result;
}

function firstUncovered(message: Message, spans: DiscussionSpan[]) {
  const matched = spans.filter(span => sameSpan(span, message)).sort((left, right) => (left.start ?? 0) - (right.start ?? 0));
  let cursor = 0;
  for (const span of matched) {
    if ((span.start ?? 0) > cursor) return { start: cursor, end: span.start! };
    cursor = Math.max(cursor, span.end ?? message.text.length);
  }
  return cursor < message.text.length ? { start: cursor, end: message.text.length } : undefined;
}

export function uncoveredPlanning(source: Pick<Source, 'kind' | 'brainstorm' | 'writing'>) {
  const spans = spansByMessage(acceptedPlanning(source).flatMap(row => row.coverage?.direct ?? []));
  return eligiblePlanning(source).filter(row => (row.kind === 'author' || row.kind === 'partner') &&
    firstUncovered(row, spans.get(row.id) ?? []));
}

export function omittedReviewRange(source: Source, uncovered: Message[]): ReviewRange | undefined {
  const first = uncovered[0];
  if (!first) return;
  const spans = acceptedPlanning(source).flatMap(row => row.coverage?.direct ?? []).filter(span => span.message === first.id);
  const gap = firstUncovered(first, spans);
  if (gap && (gap.start > 0 || gap.end < first.text.length)) return { first: first.id, last: first.id, ...gap };
  return { first: first.id, last: uncovered[Math.min(11, uncovered.length - 1)].id };
}

export function coverageLabel(coverage: Coverage | undefined) {
  if (!coverage) return 'Earlier summary · coverage unknown';
  if (coverage.missing) return `Partial review · ${coverage.missing} discussion messages left out or incomplete`;
  if (coverage.copied) return 'Reviewed in the generator';
  const count = coverage.direct.length;
  return coverage.via.length ? `Earlier accepted summary plus ${count} reviewed messages` : `Reviewed ${count} messages`;
}

export function priorDraftMask(source: Source) {
  const documents = [source.foundation, source.opening];
  for (const item of [...source.brainstorm.flatMap(row => row.proposals ?? []), ...source.receipts.map(receipt => receipt.proposal)]) {
    if (item.kind === 'opening' || item.kind === 'foundation') documents.push(item.text, item.before);
  }
  const matches = new Set(documents.flatMap(document => document.split(/(?<=[.!?])\s+|\n+/u))
    .flatMap(text => [text, text.replace(/^[^:]{1,32}:\s+/u, '')])
    .map(text => text.trim().replace(/\s+/gu, ' ')).filter(text => text.length >= 28));
  const patterns = [...matches].sort((left, right) => right.length - left.length).slice(0, 512)
    .map(text => text.split(' ').map(word => word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('\\s+'));
  const pattern = patterns.length ? new RegExp(patterns.join('|'), 'gu') : undefined;
  return (text: string) => pattern ? text.replace(pattern, '[Earlier draft wording omitted]') : text;
}

type WireRow = { speaker: Message['kind']; text: string; anchor?: string; historical?: boolean; alias?: string; span?: string };
type Selection = {
  source: Source; task: 'brainstorm' | 'summary' | 'narrative' | 'discuss' | 'post'; current?: Message;
  setup?: boolean; mask: (text: string, message: Message) => string; range?: ReviewRange; cite: boolean; facts: Fact[]; budget: number;
};

export function selectPlanning({ source, task, current, setup, mask, range, cite, facts, budget }: Selection) {
  const labels = new Map<string, DiscussionSpan>();
  const comparisons = new Map<string, string>();
  const coverage: Coverage = { direct: [], via: [], missing: 0 };
  const row = (message: Message): WireRow => ({
    speaker: message.kind, text: mask(message.text, message),
    ...(message.anchor && { anchor: anchorText(message.anchor, source), historical: (latest(source.turns)?.version ?? null) !== message.anchor.version }),
  });
  const cost = (value: unknown) => requestTokens(JSON.stringify(JSON.stringify(value))) + 4;
  let remaining = budget;
  const take = (value: unknown) => {
    const needed = cost(value);
    if (needed > remaining) return false;
    remaining -= needed;
    return true;
  };
  const summaries = acceptedPlanning(source).filter(message => task === 'brainstorm' || task === 'summary' ||
    !message.anchor?.version || source.turns.some(turn => turn.version === message.anchor?.version));
  const planning = task === 'brainstorm' || task === 'summary';
  const eligible = planning ? eligiblePlanning(source, current?.id) : [];
  const first = range ? eligible.findIndex(message => message.id === range.first) : 0;
  const last = range ? eligible.findIndex(message => message.id === range.last) : eligible.length - 1;
  if (range && (first < 0 || last < first)) throw new Error('That discussion range changed. Review the current range.');
  const candidates = eligible.map((message, index) => {
    const span = discussionSpan(message);
    const wire: WireRow = { ...row(message), ...(cite && (message.kind === 'author' || message.kind === 'partner') &&
      { alias: (message.kind === 'author' ? 'a' : 'p') + (index + 1) }) };
    if (range && range.first === range.last && message.id === range.first && (range.start !== undefined || range.end !== undefined)) {
      let start = range.start ?? 0;
      let end = range.end ?? message.text.length;
      if (start >= end || end > message.text.length) throw new Error('That passage changed. Review the current range.');
      if (/^[\uDC00-\uDFFF]/u.test(wire.text.slice(start))) start++;
      if (/^[\uDC00-\uDFFF]/u.test(wire.text.slice(end))) end--;
      wire.text = wire.text.slice(start, end);
      wire.span = `Characters ${start + 1}–${end} of ${message.text.length}`;
      return { message, index, wire, span: { ...span, start, end } };
    }
    return { message, index, wire, span };
  });
  const selected = new Set<number>();
  const chosenRows: { index: number; wire: WireRow }[] = [];
  const include = (item: typeof candidates[number], span = item.span, wire = item.wire) => {
    chosenRows.push({ index: item.index, wire });
    selected.add(item.index);
    if (wire.alias) labels.set(wire.alias, span);
    if (item.message.kind === 'author' || item.message.kind === 'partner') coverage.direct.push(span);
  };
  const includeTail = (item: typeof candidates[number]) => {
    if (remaining <= 300 || item.wire.text !== item.message.text.slice(item.span.start, item.span.end)) return;
    const end = item.span.end ?? item.message.text.length;
    let start = Math.max(item.span.start ?? 0, end - Math.floor((remaining - 120) * 1.5));
    if (/^[\uDC00-\uDFFF]/u.test(item.message.text.slice(start))) start++;
    const wire = { ...item.wire, text: item.message.text.slice(start, end), span: `Characters ${start + 1}–${end} of ${item.message.text.length}` };
    if (start < end && take(wire)) include(item, { ...item.span, start, end }, wire);
  };
  // In ordinary planning the last question and answer are a single reference unit.
  const lastTalk = candidates.findLastIndex(({ message }) => message.kind === 'author' || message.kind === 'partner');
  const lastAuthor = candidates.findLastIndex(({ message }, index) => index <= lastTalk && message.kind === 'author');
  if (task === 'brainstorm' && !setup && lastTalk >= 0) {
    const recent = candidates.slice(lastAuthor < 0 ? lastTalk : lastAuthor, lastTalk + 1);
    if (take(recent.map(item => item.wire))) recent.forEach(item => include(item));
    else {
      for (const item of recent.toReversed()) {
        if (take(item.wire)) include(item);
        else includeTail(item);
      }
    }
  }
  const corrections: string[] = [];
  const detailFacts: Record<string, string> = {};
  for (const [index, fact] of [...facts.entries()].reverse()) {
    const alias = `f${index + 1}`;
    if (!take(cite ? { [alias]: fact.text } : fact.text)) continue;
    if (cite) {
      comparisons.set(alias, fact.id);
      detailFacts[alias] = fact.text;
    } else corrections.unshift(fact.text);
  }
  const selectedSummaries = summaries.toReversed().flatMap(message => {
    const wire = row(message);
    if (!take(wire)) return [];
    coverage.via.unshift(message.id);
    return [wire];
  }).reverse();

  const earlierSpans = summaries.filter(summary => coverage.via.includes(summary.id)).flatMap(summary => summary.coverage?.direct ?? []);
  const reviewed = spansByMessage(earlierSpans);
  const direct = candidates.filter(({ index }) => index >= first && index <= last);
  const remainder = direct.filter(({ index }) => !selected.has(index));
  if (take(remainder.map(item => item.wire))) remainder.forEach(item => include(item));
  else for (let index = direct.length - 1; index >= 0; index--) {
    const item = direct[index];
    if (selected.has(item.index) || (!range && !firstUncovered(item.message, reviewed.get(item.message.id) ?? []))) continue;
    const previous = direct[index - 1];
    if (previous && item.message.replyTo === previous.message.id && !selected.has(previous.index) &&
      firstUncovered(previous.message, reviewed.get(previous.message.id) ?? [])) {
      if (take([previous.wire, item.wire])) {
        include(previous);
        include(item);
      } else if (index === direct.length - 1) {
        includeTail(item);
      }
      index--;
    } else if (take(item.wire)) include(item);
    else if (index === direct.length - 1) includeTail(item);
  }
  // Earlier range reviews still give later decisions precedence when they fit.
  if (range) for (const item of candidates.slice(last + 1).reverse()) if (take(item.wire)) include(item);
  const supplied = spansByMessage([...earlierSpans, ...coverage.direct]);
  coverage.missing = candidates.filter(({ message }) => (message.kind === 'author' || message.kind === 'partner') &&
    firstUncovered(message, supplied.get(message.id) ?? [])).length;
  const order = new Map(candidates.map(({ message, index }) => [message.id, index]));
  coverage.direct.sort((left, right) => order.get(left.message)! - order.get(right.message)!);
  if (cite && current) labels.set('a0', discussionSpan(source.brainstorm.find(row => row.id === current.id) ?? current));
  return {
    coverage, aliases: labels, facts: comparisons,
    rows: chosenRows.sort((left, right) => left.index - right.index).map(item => item.wire),
    acceptedSummaries: selectedSummaries, corrections: cite ? Object.fromEntries(Object.entries(detailFacts).sort(([left], [right]) => Number(left.slice(1)) - Number(right.slice(1)))) : corrections,
    missingFacts: facts.length - (cite ? comparisons.size : corrections.length),
    missingSummaries: summaries.length - selectedSummaries.length,
  };
}

export function decodeDetails(value: unknown, projection: PlanningProjection | undefined, generation: string,
  source: Source, issue: (index: number | undefined, reason: string) => void, replacing?: string): Detail[] {
  if (value === undefined || !projection?.aliases.size) return [];
  if (!Array.isArray(value)) {
    issue(undefined, 'Expected a list of detail rows');
    return [];
  }
  if (value.length > 16) issue(undefined, 'Additional rows exceeded the review limit');
  const result: Detail[] = [];
  const seen = new Set(source.facts.filter(fact => !fact.legacy).map(fact => detailKey(fact.text)));
  const decided = new Set(source.receipts.map(receipt => receipt.id));
  for (const reply of source.brainstorm) if (reply.id !== replacing) {
    for (const proposal of reply.proposals ?? []) {
      if (proposal.kind === 'fact' && !decided.has(proposal.id)) seen.add(detailKey(proposal.text));
    }
    for (const item of reply.detailReview?.rows ?? []) {
      if (!decided.has(item.id)) seen.add(detailKey(item.text));
    }
  }
  for (const [index, item] of value.slice(0, 16).entries()) {
    const { text, from, compare, verbatim } = item && typeof item === 'object' ? item : {};
    if (typeof text !== 'string' || !text.trim() || text.length > 1200 || !Array.isArray(from) ||
        !from.length || from.length > 4 || !from.some(alias => typeof alias === 'string' && alias.startsWith('a')) ||
        from.some(alias => typeof alias !== 'string' || !projection.aliases.has(alias)) ||
        (compare !== undefined && (typeof compare !== 'string' || !projection.facts.has(compare)))) {
      issue(index, 'Invalid text, author citation or comparison');
      continue;
    }
    const refs = [...new Set<string>(from)].map(alias => projection.aliases.get(alias)!);
    const key = detailKey(text);
    if (seen.has(key)) continue;
    const dismissed = source.receipts.some(receipt => receipt.selection === 'rejected' && receipt.reviewFrom &&
      detailKey(receipt.proposal.text) === key && receipt.reviewFrom.length === refs.length &&
      refs.every(span => receipt.reviewFrom?.some(ref => ref.message === span.message && ref.witness === span.witness)));
    if (dismissed) continue;
    seen.add(key);
    const wordingCheck = verbatim === true && !refs.some(ref => source.brainstorm.find(message => message.id === ref.message)
      ?.text.slice(ref.start, ref.end).includes(text));
    if (wordingCheck) issue(index, 'Verbatim wording needs comparison against its source');
    result.push({ id: `${generation}/detail/${index}`, text, from: refs, compare: projection.facts.get(compare),
      wordingCheck: wordingCheck ? true : undefined });
  }
  return result;
}
