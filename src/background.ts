import { id, same, type Source } from './domain';

export type BackgroundPart = {
  id: string; revision: string; title: string; path?: string; text: string; origin: 'paste' | 'file' | 'supplement';
};
type PartRevision = Pick<BackgroundPart, 'id' | 'revision'>;
export type BackgroundReference = PartRevision & { passage: number };
export type BriefSection = { id: string; title: string; description: string; text: string; references: BackgroundReference[] };
export type BriefBasis = { parts: PartRevision[]; foundation: string };
export type BriefCorrection = { target: string; title: string; text: string };
type BriefCoverage = { complete: boolean; ranges: { source: PartRevision; first: number; last: number }[] };
export type BackgroundBrief = {
  revision: string; version: number; basis: BriefBasis; sections: BriefSection[]; corrections: BriefCorrection[]; coverage: BriefCoverage;
};
export type BriefCandidate = Pick<BackgroundBrief, 'basis' | 'sections' | 'coverage'> & {
  id: string; previous?: string; proposed: BriefSection[];
};
export type BackgroundProposal = { id: string; text: string; basis: BriefBasis } & (
  | { kind: 'background-brief'; target: string; before: string; brief: string; references: BackgroundReference[] }
  | { kind: 'background-supplement'; title?: string }
  | { kind: 'background-replace'; target: string; revision: string; before: string }
);

export const backgroundBasis = (source: Source): BriefBasis => ({
  parts: (source.background ?? []).map(({ id, revision }) => ({ id, revision })), foundation: source.foundation,
});

// The Foundation snapshot still fences analysis and review. Once accepted, the
// brief's source references depend on part identity and revision alone.
export function acceptedBriefSourceStatus(source: Source) {
  const brief = source.backgroundBrief;
  if (!brief) return undefined;
  if (!source.background?.length) return 'removed';
  const revisions = new Map(source.background.map(part => [part.id, part.revision]));
  if (brief.basis.parts.some(part => revisions.get(part.id) !== part.revision)) return 'changed';
  return revisions.size > brief.basis.parts.length ? 'added' : 'current';
}
export const newBackgroundPart = (title: string, text: string, origin: BackgroundPart['origin'], path?: string): BackgroundPart =>
  ({ id: id(), revision: id(), title, text, origin, ...(path && { path }) });
const encoder = new TextEncoder();
export const estimatedTokens = (text: string) => Math.ceil(encoder.encode(text).byteLength / 4);
export const requestTokens = (text: string) => Math.ceil(encoder.encode(text).byteLength / 3);
const byteCounts = new WeakMap<BackgroundPart, number>();
export const sourceBytes = (parts: BackgroundPart[]) => parts.reduce((sum, part) => {
  let bytes = byteCounts.get(part);
  if (bytes === undefined) { bytes = encoder.encode(part.text).byteLength; byteCounts.set(part, bytes); }
  return sum + bytes;
}, 0);
export const sourceTokens = (parts: BackgroundPart[]) => Math.ceil(sourceBytes(parts) / 4);
export const briefTokens = (sections: BriefSection[], corrections: BackgroundBrief['corrections'] = []) =>
  estimatedTokens(sections.map(section => [section.title, section.description, section.text].join('\n')).concat(corrections.map(item => item.text)).join('\n'));

// Split after paragraph separators while retaining every character, including whitespace.
export function backgroundPassages(text: string) {
  const passages: string[] = [];
  let start = 0;
  function add(boundary: number) {
    while (start < boundary) {
      let end = Math.min(boundary, start + 1900);
      const next = text.charCodeAt(end);
      if (end < boundary && next >= 0xdc00 && next <= 0xdfff && /[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
      passages.push(text.slice(start, end));
      start = end;
    }
  }
  for (const separator of text.matchAll(/\r?\n[\t ]*\r?\n/gu)) add(separator.index + separator[0].length);
  add(text.length);
  return passages;
}
const passageCache = new WeakMap<BackgroundPart, string[]>();
function partPassages(part: BackgroundPart) {
  let passages = passageCache.get(part);
  if (!passages) { passages = backgroundPassages(part.text); passageCache.set(part, passages); }
  return passages;
}

export function resolveBackgroundReference(source: Source, ref: BackgroundReference) {
  const part = source.background?.find(item => item.id === ref.id && item.revision === ref.revision);
  const text = part && partPassages(part)[ref.passage - 1];
  return part && text !== undefined ? { part, text } : undefined;
}

export function compatibleBriefSections(source: Source, status: ReturnType<typeof acceptedBriefSourceStatus>) {
  const brief = source.backgroundBrief;
  if (!brief || status === 'removed') return [];
  if (status !== 'changed') return brief.sections;
  const corrected = new Set(brief.corrections.map(item => item.target));
  return brief.sections.filter(section => section.references.length
    ? section.references.every(ref => resolveBackgroundReference(source, ref))
    : corrected.has(section.id));
}

export type ReadingPart = { source: string; origin: BackgroundPart['origin']; passages: { anchor: string; text: string }[] };
export function readingMaterial(source: Source) {
  const references = new Map<string, BackgroundReference>();
  const parts: ReadingPart[] = (source.background ?? []).map((part, index) => {
    const label = `Source${index + 1}`;
    return { source: label, origin: part.origin, passages: partPassages(part).map((text, index) => {
      const anchor = `${label}:P${index + 1}`;
      references.set(anchor, { id: part.id, revision: part.revision, passage: index + 1 });
      return { anchor, text };
    }) };
  });
  return { parts, references };
}
export function referenceLabels(references: Map<string, BackgroundReference>) {
  return new Map([...references].map(([label, ref]) => [`${ref.id}/${ref.revision}/${ref.passage}`, label]));
}
export function toAnchor(labels: ReturnType<typeof referenceLabels>, ref: BackgroundReference) {
  return labels.get(`${ref.id}/${ref.revision}/${ref.passage}`);
}

export function clipReading(parts: ReadingPart[], budget: number, maxGroups = 1) {
  const groups: ReadingPart[][] = [[]];
  let remaining = budget;
  for (const part of parts) {
    for (const passage of part.passages) {
      const group = groups.at(-1)!;
      const last = group.at(-1);
      const cost = requestTokens(JSON.stringify(passage)) + (last?.source === part.source ? 2 : 65);
      if (cost > remaining) {
        if (cost > budget || groups.length === maxGroups) return groups.filter(group => group.length);
        groups.push([{ ...part, passages: [passage] }]);
        remaining = budget - cost;
      } else {
        if (last?.source === part.source) last.passages.push(passage);
        else group.push({ ...part, passages: [passage] });
        remaining -= cost;
      }
    }
  }
  return groups.filter(group => group.length);
}
export function readingRanges(parts: ReadingPart[]) {
  const bySource = new Map<string, [string, string]>();
  for (const part of parts) {
    const first = part.passages[0].anchor;
    const last = part.passages.at(-1)!.anchor;
    bySource.set(part.source, [bySource.get(part.source)?.[0] ?? first, last]);
  }
  return [...bySource.values()].map(([first, last]) => first === last ? first : `${first}–${last}`);
}
export const passageCount = (parts: ReadingPart[]) => parts.reduce((count, part) => count + part.passages.length, 0);
export function coverageFor(all: ReadingPart[], selected: ReadingPart[]) {
  const supplied = passageCount(selected);
  const total = passageCount(all);
  return { complete: supplied === total, supplied, total, ranges: readingRanges(selected) };
}
export function omittedReading(all: ReadingPart[], selected: ReadingPart[]) {
  const supplied = new Set(selected.flatMap(part => part.passages.map(passage => passage.anchor)));
  return all.map(part => ({ ...part, passages: part.passages.filter(passage => !supplied.has(passage.anchor)) }))
    .filter(part => part.passages.length);
}

export function readReferences(value: unknown, available: Map<string, BackgroundReference>) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 32 || value.some(key => typeof key !== 'string' || !available.has(key))) return undefined;
  return [...new Set<string>(value)].map(key => available.get(key)!);
}
export function reviseCorrections(prior: BackgroundBrief['corrections'], before: BriefSection[], after: BriefSection[]) {
  const active = new Map(prior.map(item => [item.target, item]));
  for (const section of after) {
    const previous = before.find(item => item.id === section.id);
    if (!same(previous, section)) active.set(section.id, { target: section.id, title: section.title, text: section.text });
  }
  for (const section of before) {
    if (!after.some(item => item.id === section.id)) active.set(section.id, { target: section.id, title: section.title, text: '' });
  }
  return [...active.values()];
}

export function remapBackground(source: Omit<Source, 'id'>, assign: (key: string) => string) {
  const stamp = <T extends { id: string; revision: string }>(item: T): T => ({ ...item, id: assign(item.id), revision: assign(item.revision) });
  const basis = (item: BriefBasis): BriefBasis => ({ ...item, parts: item.parts.map(stamp) });
  const brief = source.backgroundBrief;
  return {
    ...(source.background && { background: source.background.map(stamp) }),
    ...(brief && { backgroundBrief: {
      ...brief, revision: assign(brief.revision), basis: basis(brief.basis),
      sections: brief.sections.map(section => ({ ...section, id: assign(section.id), references: section.references.map(stamp) })),
      corrections: brief.corrections.map(item => ({ ...item, target: assign(item.target) })),
      coverage: { ...brief.coverage, ranges: brief.coverage.ranges.map(range => ({ ...range, source: stamp(range.source) })) },
    } }),
  };
}

export function remapBackgroundProposal(proposal: BackgroundProposal, assign: (key: string) => string): BackgroundProposal {
  const stamp = <T extends { id: string; revision: string }>(item: T): T => ({ ...item, id: assign(item.id), revision: assign(item.revision) });
  const shared = { ...proposal, id: assign(proposal.id), basis: { ...proposal.basis, parts: proposal.basis.parts.map(stamp) } };
  if (shared.kind === 'background-brief') return { ...shared, target: assign(shared.target), brief: assign(shared.brief), references: shared.references.map(stamp) };
  if (shared.kind === 'background-replace') return { ...shared, target: assign(shared.target), revision: assign(shared.revision) };
  return shared;
}

export function backgroundProposalCurrent(source: Source, proposal: BackgroundProposal) {
  if (!same(backgroundBasis(source), proposal.basis)) return false;
  if (proposal.kind === 'background-supplement') return true;
  if (proposal.kind === 'background-replace') {
    const part = source.background?.find(item => item.id === proposal.target && item.revision === proposal.revision);
    return !!part && !!proposal.before && part.text.includes(proposal.before) && part.text.indexOf(proposal.before) === part.text.lastIndexOf(proposal.before);
  }
  const brief = source.backgroundBrief;
  return brief?.revision === proposal.brief && brief.sections.some(section => section.id === proposal.target && section.text === proposal.before) &&
    proposal.references.every(ref => resolveBackgroundReference(source, ref));
}
