import { anchorText, currentSummaryRevision, latest, replaceUnique, type Derived, type Fact, type Message, type Proposal, type Source } from './domain';
import { requestTokens } from './background';

export const projectSuggestionRequest = 'Suggest story foundations and opening.';
export type DocumentField = 'foundation' | 'opening';
export type SetupScope = DocumentField | 'both';
export type SavedDocumentReference = { field: DocumentField; revision?: string; witness: string };
export type DocumentFocus = { field: DocumentField; origin?: ProposalReference; saved?: SavedDocumentReference };
export const documentLabel = (field: DocumentField) => field === 'foundation' ? 'Foundation' : 'Opening';
export type ProposalReference = { message: string; revision?: string; proposal: string };
export type PlanningAction =
  | { kind: 'ordinary' }
  | { kind: 'setup'; scope: SetupScope; origin?: ProposalReference; saved?: SavedDocumentReference; mode?: 'fresh' | 'edit'; retryOf?: string; directions?: string; keepWords?: string; reviewAuthority?: string }
  | { kind: 'proposal-discussion'; origin?: ProposalReference; saved?: SavedDocumentReference; directions?: string };
export type DiscussionSpan = { message: string; revision?: string; witness: string; start?: number; end?: number };
export type ReviewRange = { first: string; last: string; start?: number; end?: number };
export type Coverage = { direct: DiscussionSpan[]; via: string[]; missing: number; copied?: true };
export type Detail = { id: string; text: string; from: DiscussionSpan[]; compare?: string; wordingCheck?: true; suggested?: true };
export const detailReviewLimit = 16;
export type DetailInput = { text: string; selected: boolean; wordingApproved?: true; compared?: true; replaces?: Fact };
export type DetailReview = { basis: string; rows: Detail[]; partial?: true; reviewSummaryEdit?: true };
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

export function savedDocumentReference(source: Source, field: DocumentField): SavedDocumentReference {
  return { field, revision: source.setupRevisions?.[field], witness: planningWitness(source[field]) };
}

export function resolveDocument(source: Source, ref: { origin?: ProposalReference; saved?: SavedDocumentReference }) {
  if (ref.origin && ref.saved) return;
  if (ref.origin) {
    const found = resolveProposal(source, ref.origin);
    if (found) return { field: found.proposal.kind, text: found.proposal.text };
  } else if (ref.saved) {
    const { field, revision, witness } = ref.saved;
    if (source[field] && source.setupRevisions?.[field] === revision && planningWitness(source[field]) === witness) {
      return { field, text: source[field] };
    }
  }
}

function setupProposals(source: Source) {
  return [...source.brainstorm.flatMap(row => row.proposals ?? []), ...source.receipts.map(receipt => receipt.proposal)]
    .filter((proposal): proposal is Extract<Proposal, { kind: 'opening' | 'foundation' }> =>
      proposal.kind === 'opening' || proposal.kind === 'foundation');
}

export function priorSetupDocuments(source: Source, field: 'foundation' | 'opening') {
  return new Set([source[field],
    ...setupProposals(source).filter(item => item.kind === field && (item.whole || field === 'opening')).flatMap(item => [item.text, item.before]),
    ...source.receipts.filter(receipt => receipt.proposal.kind === field)
      .flatMap(receipt => receipt.document ? [receipt.document.before, receipt.document.after] :
        receipt.text && (field === 'opening' || 'whole' in receipt.proposal && receipt.proposal.whole) ? [receipt.text] : [])].map(detailKey));
}

// Reconstruct the draft evidence available to the author before this request.
// The full source still supplies the separate quotation and output filters.
export function setupDirectionSource(prefix: Source, full: Source): Source {
  if (prefix === full) return full;
  const retained = new Set(prefix.brainstorm.map(message => message.id));
  const later = new Set(full.brainstorm.filter(message => !retained.has(message.id))
    .flatMap(message => (message.proposals ?? []).map(proposal => proposal.id)));
  const historicalDocument = (kind: 'foundation' | 'opening') => full.receipts.reduceRight((text, receipt) =>
    later.has(receipt.id) && receipt.proposal.kind === kind && receipt.document?.after === text
      ? receipt.document.before : text, full[kind]);
  return { ...prefix, foundation: historicalDocument('foundation'), opening: historicalDocument('opening'),
    receipts: prefix.receipts.filter(receipt => !later.has(receipt.id)) };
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
  const matched = spans.filter(span => sameSpan(span, message) &&
    (span.start ?? 0) >= 0 && (span.end ?? message.text.length) <= message.text.length &&
    (span.start ?? 0) < (span.end ?? message.text.length)).sort((left, right) => (left.start ?? 0) - (right.start ?? 0));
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

export function priorDraftMask(source: Source, origin?: ProposalReference) {
  const documents = [source.foundation, source.opening];
  const attached = origin && resolveProposal(source, origin);
  if (attached) documents.push(attached.proposal.text, attached.proposal.before);
  for (const receipt of source.receipts.toReversed()) {
    if (receipt.proposal.kind === 'opening' || receipt.proposal.kind === 'foundation') {
      documents.push(receipt.text ?? '', receipt.document?.after ?? '', receipt.document?.before ?? '');
    }
  }
  for (const item of setupProposals(source).reverse()) documents.push(item.text, item.before);
  const word = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  const words = (text: string) => [...text.matchAll(word)];
  const window = 9;
  const windows = new Set<string>();
  const key = (tokens: RegExpMatchArray[], start: number) =>
    tokens.slice(start, start + window).map(token => token[0]).join(' ');
  let indexed = 0;
  // Index complete bounded documents so an excerpt can begin anywhere in a sentence.
  const samples = [...new Set(documents.filter(Boolean))];
  for (const document of samples) {
    if (indexed + document.length > 500_000) continue;
    indexed += document.length;
    const tokens = words(document);
    for (let index = 0; index + window <= tokens.length; index++) {
      const value = key(tokens, index);
      if (value.length >= 44) windows.add(value);
    }
  }
  const matches = new Set(samples.slice(0, 32).flatMap(document => document.split(/(?<=[.!?])\s+|\n+/u))
    .flatMap(text => [text, text.replace(/^[^:]{1,32}:\s+/u, '')])
    .map(text => text.trim().replace(/\s+/gu, ' ')).filter(text => text.length >= 28 && text.length <= 512));
  const patterns = [...matches].sort((left, right) => right.length - left.length).slice(0, 512)
    .map(text => text.split(' ').map(word => word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('\\s+'));
  const pattern = patterns.length ? new RegExp(patterns.join('|'), 'gu') : undefined;
  const marker = '[Earlier draft wording omitted]';
  return (text: string) => {
    const tokens = windows.size ? words(text) : [];
    const matches: { start: number; end: number }[] = [];
    for (let index = 0; index + window <= tokens.length; index++) {
      if (!windows.has(key(tokens, index))) continue;
      const start = tokens[index].index!;
      const last = tokens[index + window - 1];
      const end = last.index! + last[0].length;
      const previous = matches.at(-1);
      if (previous && start < previous.end) previous.end = end;
      else matches.push({ start, end });
    }
    if (pattern) for (const match of text.matchAll(pattern)) matches.push({ start: match.index!, end: match.index! + match[0].length });
    let cursor = 0;
    let result = '';
    for (const { start, end } of matches.sort((left, right) => left.start - right.start)) {
      if (start >= cursor) result += text.slice(cursor, start) + marker;
      cursor = Math.max(cursor, end);
    }
    return result + text.slice(cursor);
  };
}

type WireRow = { speaker: Message['kind']; text: string; anchor?: string; historical?: boolean; alias?: string; span?: string; context?: string };
type Selection = {
  source: Source; task: 'brainstorm' | 'summary' | 'narrative' | 'discuss' | 'post'; current?: Message;
  mask: (text: string, message: Message) => string; range?: ReviewRange; cite: boolean; facts: Fact[]; budget: number; retainFacts?: boolean;
};

export function selectPlanning({ source, task, current, mask, range, cite, facts, budget, retainFacts }: Selection) {
  const labels = new Map<string, DiscussionSpan>();
  const comparisons = new Map<string, string>();
  const coverage: Coverage = { direct: [], via: [], missing: 0 };
  const row = (message: Message): WireRow => ({
    speaker: message.kind, text: mask(message.text, message),
    ...(message.anchor && { anchor: anchorText(message.anchor, source), historical: (latest(source.turns)?.version ?? null) !== message.anchor.version }),
  });
  const cost = (value: unknown) => requestTokens(JSON.stringify(JSON.stringify(value))) + 4;
  let remaining = budget;
  const take = (value: unknown, required = false) => {
    const needed = cost(value);
    if (!required && needed > remaining) return false;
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
  const include = (item: typeof candidates[number], span = item.span, wire = item.wire, review = true) => {
    chosenRows.push({ index: item.index, wire });
    selected.add(item.index);
    if (wire.alias) labels.set(wire.alias, span);
    if (review && (item.message.kind === 'author' || item.message.kind === 'partner')) coverage.direct.push(span);
  };
  const includeTail = (item: typeof candidates[number]) => {
    if (remaining <= 300 || item.wire.text !== item.message.text.slice(item.span.start, item.span.end)) return;
    const end = item.span.end ?? item.message.text.length;
    let start = Math.max(item.span.start ?? 0, end - Math.floor((remaining - 120) * 1.5));
    if (/^[\uDC00-\uDFFF]/u.test(item.message.text.slice(start))) start++;
    const wire = { ...item.wire, text: item.message.text.slice(start, end), span: `Characters ${start + 1}–${end} of ${item.message.text.length}` };
    if (start < end && take(wire)) include(item, { ...item.span, start, end }, wire);
  };
  // Keep the last exchange together when possible. Current author input is already in the packet.
  const lastTalk = candidates.findLastIndex(({ message }) => message.kind === 'author' || message.kind === 'partner');
  const lastAuthor = candidates.findLastIndex(({ message }, index) => index <= lastTalk && message.kind === 'author');
  if (task === 'brainstorm' && lastTalk >= 0) {
    const recent = candidates.slice(lastAuthor < 0 ? lastTalk : lastAuthor, lastTalk + 1);
    if (take(recent.map(item => item.wire))) recent.forEach(item => include(item));
    else {
      for (const item of recent.toReversed()) {
        if (take(item.wire)) include(item);
        else includeTail(item);
      }
    }
  }
  const detailFacts: Record<string, string> = {};
  const selectedFacts = new Set<number>();
  const orderedFacts = [...facts.entries()].reverse();
  const suppresses = ([, fact]: [number, Fact]) => Boolean(fact.suppresses || fact.suppressesId);
  for (const [index, fact] of [...orderedFacts.filter(suppresses), ...orderedFacts.filter(entry => !suppresses(entry))]) {
    const alias = `f${index + 1}`;
    if (!take(cite ? { [alias]: fact.text } : fact.text, retainFacts)) continue;
    selectedFacts.add(index);
    if (cite) {
      comparisons.set(alias, fact.id);
      detailFacts[alias] = fact.text;
    }
  }
  const corrections = facts.filter((_, index) => selectedFacts.has(index)).map(fact => fact.text);
  const selectedSummaries = summaries.toReversed().flatMap(message => {
    const wire = row(message);
    if (!take(wire)) return [];
    coverage.via.unshift(message.id);
    return [wire];
  }).reverse();

  const result = () => ({
    coverage, aliases: labels, facts: comparisons,
    rows: chosenRows.sort((left, right) => left.index - right.index).map(item => item.wire),
    acceptedSummaries: selectedSummaries, corrections: cite ? Object.fromEntries(Object.entries(detailFacts).sort(([left], [right]) => Number(left.slice(1)) - Number(right.slice(1)))) : corrections,
    missingFacts: facts.length - selectedFacts.size,
    missingSummaries: summaries.length - selectedSummaries.length,
  });
  const finish = (available: number) => {
    remaining = available;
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
    if (range) for (const item of candidates.slice(last + 1).reverse()) {
      const wire = { ...item.wire, context: 'Later discussion for corrections only' };
      if (take(wire)) include(item, item.span, wire, false);
    }
    const supplied = spansByMessage([...earlierSpans, ...coverage.direct]);
    coverage.missing = candidates.filter(({ message }) => (message.kind === 'author' || message.kind === 'partner') &&
      firstUncovered(message, supplied.get(message.id) ?? [])).length;
    const order = new Map(candidates.map(({ message, index }) => [message.id, index]));
    coverage.direct.sort((left, right) => order.get(left.message)! - order.get(right.message)!);
    if (cite && current) labels.set('a0', discussionSpan(source.brainstorm.find(row => row.id === current.id) ?? current));
    return result();
  };
  return { priority: result(), finish };
}

export function detailReviewMatches(source: Source, derived: Derived, owner: string, review: DetailReview) {
  const message = source.brainstorm.find(row => row.id === owner);
  return !review.reviewSummaryEdit && (detailReviewBasis(source, derived, owner, message) === review.basis ||
    source.kind === 'project' && Boolean(message?.detailReview) &&
      !acceptedPlanning(source).some(summary => summary.at >= message!.at && (summary.summaryEdited || summary.detailReview?.reviewSummaryEdit)) &&
      review.rows.some(row => detailEvidenceCurrent(source, row)));
}

export function detailReviewBasis(source: Source, derived: Derived, owner: string, message = source.brainstorm.find(row => row.id === owner)) {
  return currentSummaryRevision(source, derived, owner, message?.planning?.kind === 'setup');
}

export function detailEvidenceCurrent(source: Source, row: Detail) {
  return row.from.every(ref => source.brainstorm.some(message => sameSpan(ref, message)));
}

export function summaryForDetailRecheck(source: Source, derived: Derived, owner: string, review: DetailReview) {
  const latest = acceptedPlanning(source).at(-1);
  if (!latest || detailReviewMatches(source, derived, owner, review)) return;
  if (review.reviewSummaryEdit) {
    if (latest.id === owner && detailReviewBasis(source, derived, owner) === review.basis) return latest;
    return;
  }
  const before = { ...source, brainstorm: source.brainstorm.filter(row => row.id !== latest.id),
    writing: source.writing.filter(row => row.id !== latest.id) };
  if (detailReviewMatches(before, derived, owner, review)) return latest;
}

export function relatedDetailEvidence(left: DiscussionSpan[], right: DiscussionSpan[]) {
  return left.some(span => right.some(ref => span.message === ref.message && span.revision === ref.revision &&
    span.witness === ref.witness && (span.start ?? 0) < (ref.end ?? Infinity) && (ref.start ?? 0) < (span.end ?? Infinity)));
}

export function dismissedDetail(source: Source, key: string, evidence: DiscussionSpan[]) {
  return source.receipts.some(receipt => receipt.selection === 'rejected' && receipt.proposal.kind === 'fact' &&
    detailKey(receipt.proposal.text) === key && (!receipt.reviewFrom || relatedDetailEvidence(evidence, receipt.reviewFrom)));
}

export function supersededDetail(source: Source, key: string) {
  for (const receipt of source.receipts) {
    if (receipt.selection !== 'accepted' || receipt.proposal.kind !== 'fact' ||
        ![receipt.proposal.text, receipt.text, receipt.factBefore?.text].some(text => text !== undefined && detailKey(text) === key)) continue;
    const fact = source.facts.find(fact => fact.id === receipt.object);
    if (!fact || !fact.legacy && detailKey(fact.text) !== key) return { fact, evidence: receipt.reviewFrom };
  }
}

export function detailSupersession(source: Source, key: string, evidence: DiscussionSpan[]) {
  const retired = supersededDetail(source, key);
  if (!retired) return;
  if (!retired.evidence || !evidence.length || relatedDetailEvidence(evidence, retired.evidence)) return retired;
  const positions = new Map(source.brainstorm.map((row, index) => [row.id, index]));
  const latest = (refs: DiscussionSpan[]) => Math.max(-1, ...refs.map(ref => positions.get(ref.message) ?? -1));
  if (latest(evidence) <= latest(retired.evidence)) return retired;
}

export function decodeDetails(value: unknown, projection: PlanningProjection | undefined, generation: string,
  source: Source, derived: Derived, issue: (index: number | undefined, reason: string) => void, replacing?: string): Detail[] {
  if (value === undefined || !projection?.aliases.size) return [];
  if (!Array.isArray(value)) {
    issue(undefined, 'Expected a list of detail rows');
    return [];
  }
  if (value.length > detailReviewLimit) issue(undefined, 'Additional rows exceeded the review limit');
  const result: Detail[] = [];
  const seen = new Set(source.facts.filter(fact => !fact.legacy).map(fact => detailKey(fact.text)));
  const decided = new Set(source.receipts.map(receipt => receipt.id));
  for (const reply of [...source.brainstorm, ...source.writing]) if (reply.id !== replacing &&
      (!reply.post || source.turns.some(turn => turn.version === reply.post))) {
    for (const proposal of reply.proposals ?? []) {
      if (proposal.kind === 'fact' && !decided.has(proposal.id)) seen.add(detailKey(proposal.text));
    }
    if (reply.detailReview?.rows.some(item => !decided.has(item.id)) && detailReviewMatches(source, derived, reply.id, reply.detailReview)) {
      for (const item of reply.detailReview.rows) {
        if (!decided.has(item.id) && detailEvidenceCurrent(source, item)) seen.add(detailKey(item.text));
      }
    }
  }
  for (const [index, item] of value.slice(0, detailReviewLimit).entries()) {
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
    const superseded = supersededDetail(source, key);
    if (superseded && (!superseded.evidence || refs.some(span => superseded.evidence?.some(ref =>
      ref.message === span.message && ref.revision === span.revision && ref.witness === span.witness)))) continue;
    const dismissed = source.receipts.some(receipt => receipt.selection === 'rejected' && receipt.reviewFrom &&
      detailKey(receipt.proposal.text) === key && receipt.reviewFrom.length === refs.length &&
      refs.every(span => receipt.reviewFrom?.some(ref => ref.message === span.message && ref.revision === span.revision &&
        ref.witness === span.witness && ref.start === span.start && ref.end === span.end)));
    if (dismissed) continue;
    seen.add(key);
    const wordingCheck = verbatim === true && !refs.some(ref => source.brainstorm.find(message => message.id === ref.message)
      ?.text.slice(ref.start, ref.end).includes(text));
    if (wordingCheck) issue(index, 'Verbatim wording needs comparison against its source');
    result.push({ id: `${generation}/detail/${index}`, text, from: refs, compare: superseded?.fact?.id ?? projection.facts.get(compare),
      wordingCheck: wordingCheck ? true : undefined });
  }
  return result;
}

// Suggested details cite a real span in the reply being admitted, never an author alias.
export function decodeSuggestedDetails(value: unknown, message: Message, source: Source, accepted: Detail[],
  issue: (index: number | undefined, reason: string) => void, replacing?: string): Detail[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issue(undefined, 'Expected a list of suggested details');
    return [];
  }
  const decided = new Set(source.receipts.map(receipt => receipt.id));
  const known = new Set([...accepted.map(row => detailKey(row.text)), ...source.facts.map(fact => detailKey(fact.text)),
    ...source.receipts.filter(receipt => receipt.proposal.kind === 'fact').map(receipt => detailKey(receipt.proposal.text)),
    ...source.brainstorm.filter(row => row.id !== replacing).flatMap(row => [
      ...(row.proposals ?? []).filter(item => item.kind === 'fact' && !decided.has(item.id)).map(item => detailKey(item.text)),
      ...(row.detailReview?.rows ?? []).filter(item => !decided.has(item.id) && detailEvidenceCurrent(source, item)).map(item => detailKey(item.text)),
    ])]);
  const result: Detail[] = [];
  for (const [index, candidate] of value.entries()) {
    if (accepted.length + result.length === detailReviewLimit) {
      issue(undefined, 'Additional rows exceeded the review limit');
      break;
    }
    const { text, quote } = candidate && typeof candidate === 'object' ? candidate : {};
    const start = typeof quote === 'string' && quote.trim() ? message.text.indexOf(quote) : -1;
    if (typeof text !== 'string' || !text.trim() || text.length > 1200 || start < 0 ||
        message.text.lastIndexOf(quote) !== start) {
      issue(index, 'Suggested detail needs an unambiguous quotation from this reply');
      continue;
    }
    const key = detailKey(text);
    if (known.has(key)) continue;
    known.add(key);
    result.push({ id: `${message.operation ?? message.id}/suggested/${index}`, text, suggested: true,
      from: [{ ...discussionSpan(message), start, end: start + quote.length }] });
  }
  return result;
}
