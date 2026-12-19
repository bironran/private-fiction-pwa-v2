import { compatibleBatches, id, memoryPartOffset, memoryParts, same, type Derived, type Source, type Turn } from './domain';

export type ScenePosition = { turnId: string; version: string; field: 'input' | 'prose'; at: number };
export type PlannedScene = { id: string; revision: string; title: string; description?: string };
export type PlannedSceneLink = { plan: string; scene: string; position: ScenePosition };
export type LateSceneAnchor = { version: string; turnId: string; message?: string };
type PlanMatch = { id: string; revision: string };
export type SceneCut = { id: string; ref?: string; position: ScenePosition; title?: string; previousTitle?: string; planMatch?: PlanMatch; late?: LateSceneAnchor };
export type SceneMark = SceneCut & { revision: string; removed?: true; suppresses?: ScenePosition[]; preview?: string; group?: string; previousStart?: ScenePosition };
export type SceneAssessmentOutcome = 'not-applicable' | 'budget' | 'omitted' | 'invalid' | 'continues' | 'detected' | 'partial' | 'failed' | 'pending' | 'closed';
export type SceneCandidateEvidence = {
  ref?: string; title?: string; previousTitle?: string; cut?: string; reason?: string;
  result: 'valid' | 'rejected' | 'committed' | 'provisional';
};
export type SceneAssessment = { outcome: SceneAssessmentOutcome; cuts: SceneCut[]; invalid: number; evidence?: SceneCandidateEvidence[] };
export type SceneObservation = { id: string; version: string; predecessor?: string; cuts: SceneCut[];
  assessment?: Exclude<SceneAssessmentOutcome, 'not-applicable'>; proposals?: SceneCut[]; overflow?: true };
export const unresolvedSceneAssessment = (observation: SceneObservation) =>
  observation.assessment === 'omitted' || observation.assessment === 'invalid' || observation.assessment === 'budget' || observation.assessment === 'failed';
export type SceneRange = SceneCut & { end?: ScenePosition; closing?: string; aliases: string[]; spans: SceneSpan[]; automatic: boolean; baseTitle?: string; plan?: PlannedScene; suggestedPlan?: PlannedScene };
export type SceneReference = Pick<SceneRange, 'id' | 'title' | 'position' | 'end' | 'spans'>;
export function sceneExcerpt(reference: SceneReference) {
  const text = reference.spans.map(span => span.text).join('\n');
  return { retainedExcerpt: text.slice(-2500), omitted: text.length > 2500 };
}
export type SceneSpan = { position: ScenePosition; end: number; text: string };
export type SceneBasis = { start: ScenePosition; end: ScenePosition; versions: string[] };
export type SceneSummary = { id: string; basis: SceneBasis; text: string; title?: string };
export type ResolvedScenes = ReturnType<typeof resolveScenes>;
export const sceneRoot = '@root';

const positionKey = ({ turnId, version, field, at }: ScenePosition) => JSON.stringify([turnId, version, field, at]);
const surfaceKey = (position: ScenePosition) => positionKey({ ...position, at: 0 });
export const cleanSceneTitle = (value: unknown) => typeof value === 'string' && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value) &&
  value.trim().length <= 100 ? value.trim() || undefined : undefined;

function titleParts(title: string) {
  const match = /^(.*?)\s+part\s+([1-9]\d{0,8})$/iu.exec(title);
  const base = match?.[1] ?? title;
  return { key: base.trim().normalize('NFC').replace(/\s+/gu, ' ').toLowerCase(), part: match ? Number(match[2]) : undefined };
}

function numberTitles(ranges: SceneRange[]) {
  const used = new Map<string, Set<number>>();
  for (const range of ranges) {
    const { key, part } = titleParts(range.title!);
    const numbers = used.get(key) ?? new Set<number>();
    if (part !== undefined) numbers.add(part);
    used.set(key, numbers);
  }
  const seen = new Set<string>();
  for (const range of ranges) {
    const title = range.title!;
    const { key, part } = titleParts(title);
    if (part !== undefined) continue;
    if (!seen.has(key)) { seen.add(key); continue; }
    const numbers = used.get(key)!;
    let next = 2;
    while (numbers.has(next)) next++;
    numbers.add(next);
    const suffix = ` part ${next}`;
    range.title = title.slice(0, 100 - suffix.length).trimEnd() + suffix;
  }
}

const firstContent = (text: string) => text.search(/\S/u);
const at = (position: ScenePosition, offset: number): ScenePosition => ({ ...position, at: offset });
const opening = (turn: Turn, field: ScenePosition['field']): ScenePosition => ({ turnId: turn.id, version: turn.version, field, at: 0 });
export const sceneElementId = (position: ScenePosition) => `scene-${encodeURIComponent(positionKey(position))}`;

export function retainedProse(source: Source): SceneSpan[] {
  return source.turns.flatMap(turn => (['input', 'prose'] as const).flatMap(field => {
    const text = turn[field];
    return (field === 'input' && turn.mode !== 'write') || !text ? [] : [{ position: opening(turn, field), text, end: text.length }];
  }));
}

function characterBoundary(text: string, offset: number) {
  if (offset === 0) return true;
  if (typeof Intl.Segmenter === 'function') return new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text).containing(offset)?.index === offset;
  return !/^[\uDC00-\uDFFF\p{M}\u200d]/u.test(text.slice(offset)) && text[offset - 1] !== '\u200d';
}

export function candidateOffsets(text: string) {
  const paragraphs = [...text.matchAll(/(^|\n)[\t ]*([^\s])/gu)].map(match => match.index + match[0].length - match[2].length);
  const sentences = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)].flatMap(item => {
      const first = firstContent(item.segment);
      return first < 0 ? [] : [item.index + first];
    }) : [...text.matchAll(/[.!?]\s+(?=\S)/gu)].map(item => item.index + item[0].length);
  return [...new Set([...paragraphs, ...sentences])].sort((a, b) => a - b);
}

const sceneViews = new WeakMap<Source, { derived: Derived; view: ReturnType<typeof buildScenes> }>();
export function resolveScenes(source: Source, derived: Derived) {
  const cached = sceneViews.get(source);
  if (cached?.derived === derived) return cached.view;
  const view = buildScenes(source, derived);
  sceneViews.set(source, { derived, view });
  return view;
}

function buildScenes(source: Source, derived: Derived) {
  const surfaces = retainedProse(source);
  const index = new Map(surfaces.map((item, order) => [surfaceKey(item.position), order]));
  const locate = (position: ScenePosition) => index.get(surfaceKey(position));
  const first = surfaces.findIndex(item => firstContent(item.text) >= 0);
  const start = first < 0 ? undefined : at(surfaces[first].position, firstContent(surfaces[first].text));
  const compare = (a: ScenePosition, b: ScenePosition) => (locate(a) ?? -1) - (locate(b) ?? -1) || a.at - b.at;
  const valid = (position: ScenePosition) => {
    const surface = surfaces[locate(position) ?? -1];
    return Boolean(start && surface && Number.isInteger(position.at) && position.at >= 0 && position.at < surface.end &&
      /\S/u.test(surface.text[position.at]) && compare(start, position) < 0 && characterBoundary(surface.text, position.at));
  };
  const marks = source.sceneMarks ?? [];
  const suppressed = new Set(marks.flatMap(mark => [
    ...(mark.removed ? [positionKey(mark.position)] : []),
    ...(mark.suppresses ?? []).map(positionKey),
  ]));
  const automatic = new Map<string, SceneCut[]>();
  const reviewed = new Set(marks.flatMap(mark => mark.group ? [mark.group] : []));
  const turns = new Map(source.turns.map((turn, index) => [turn.version, index]));
  for (const result of derived.sceneObservations ?? []) {
    const i = turns.get(result.version);
    if (result.assessment === 'pending' || i === undefined || result.predecessor !== source.turns[i - 1]?.version ||
        reviewed.has(result.id) || reviewed.has(result.version)) continue;
    if (result.cuts.length) automatic.set(result.version, [...automatic.get(result.version) ?? [],
      ...result.cuts.filter(cut => cut.position.version === result.version)]);
  }
  for (const version of legacySceneStarts(source, derived)) {
    const surface = surfaces.find(item => item.position.version === version && firstContent(item.text) >= 0);
    if (surface && !reviewed.has(version)) automatic.set(version, [{ id: `legacy:${version}`, position: at(surface.position, firstContent(surface.text)) }]);
  }
  const sorted = new Map<string, { cut: SceneCut; aliases: string[]; automatic: boolean; detection?: SceneCut }>();
  const insert = (cut: SceneCut, automatic: boolean) => {
    if (!valid(cut.position)) return;
    const key = positionKey(cut.position);
    const exists = sorted.get(key);
    if (exists) {
      if (automatic) { exists.automatic = true; exists.detection ??= cut; }
      if (exists.cut.id !== cut.id && !exists.aliases.includes(cut.id)) exists.aliases.push(cut.id);
    } else sorted.set(key, { cut, aliases: [], automatic, detection: automatic ? cut : undefined });
  };
  for (const mark of marks) if (!mark.removed) insert(mark, false);
  // Conflicting results for one turn have no authority to choose a boundary.
  for (const [cut, ...others] of automatic.values()) {
    if (!cut || others.some(other => !same(cut.position, other.position))) continue;
    if (marks.some(mark => mark.id === cut.id && (mark.removed || !same(mark.position, cut.position)))) continue;
    if (!suppressed.has(positionKey(cut.position))) insert(cut, true);
  }
  const cuts = [...sorted.values()].sort((a, b) => compare(a.cut.position, b.cut.position));
  if (start) cuts.unshift({ cut: { id: sceneRoot, position: start }, aliases: [], automatic: false });
  const plans = source.plannedScenes ?? [];
  const usedPlans = new Set<string>();
  const ranges = cuts.map(({ cut, aliases, automatic, detection }, i): SceneRange => {
    const next = cuts[i + 1]?.cut;
    const from = i === 0 ? 0 : locate(cut.position)!;
    const to = next ? locate(next.position)! : surfaces.length - 1;
    const spans = surfaces.slice(from, to + 1).flatMap(({ position, text }, index) => {
      // Preserve leading whitespace on the implicit root and place separators in the earlier interval.
      const start = index === 0 && i > 0 ? cut.position.at : 0;
      const end = next && index + from === to ? next.position.at : text.length;
      return end > start ? [{ position: at(position, start), end, text: text.slice(start, end) }] : [];
    });
    const range: SceneRange = { ...cut, late: detection?.late ?? cut.late, aliases, automatic, end: next?.position, closing: next?.id, spans };
    const link = source.plannedSceneLinks?.find(item =>
      (item.scene === cut.id || aliases.includes(item.scene)) && same(item.position, cut.position));
    const plan = plans.find(item => item.id === link?.plan && !usedPlans.has(item.id));
    if (plan) usedPlans.add(plan.id);
    const match = (detection ?? cut).planMatch;
    const suggestedPlan = plans.find(item => item.id === match?.id && item.revision === match.revision);
    const basis = sceneBasis(range);
    const closing = basis && derived.sceneSummaries?.find(item => (item.id === cut.id || aliases.includes(item.id)) && same(item.basis, basis));
    const text = spans.find(span => /\S/u.test(span.text))?.text.trim();
    const fallback = text?.split(/(?<=[.!?])\s/u, 1)[0]?.replace(/\s+/gu, ' ').slice(0, 48).trim();
    const manual = marks.find(mark => mark.id === cut.id && !mark.removed);
    const baseTitle = cleanSceneTitle(i === 0 ? source.rootSceneTitle : manual?.title) ?? plan?.title ??
      cleanSceneTitle(detection?.title) ?? cleanSceneTitle(cuts[i + 1]?.detection?.previousTitle ??
        marks.find(mark => !mark.removed && mark.id === cuts[i + 1]?.cut.id && same(mark.previousStart, cut.position))?.previousTitle) ?? cleanSceneTitle(closing?.title) ?? (automatic || manual?.group ? undefined : fallback);
    return { ...range, title: baseTitle || `Situation ${i + 1}`, baseTitle, plan, suggestedPlan };

  });
  const matches = new Map<string, number>();
  for (const range of ranges) if (range.suggestedPlan) matches.set(range.suggestedPlan.id, (matches.get(range.suggestedPlan.id) ?? 0) + 1);
  for (const range of ranges) if (range.suggestedPlan && (range.plan || usedPlans.has(range.suggestedPlan.id) || matches.get(range.suggestedPlan.id) !== 1)) {
    range.suggestedPlan = undefined;
  }
  numberTitles(ranges);
  return { ranges, plans: plans.filter(plan => !usedPlans.has(plan.id)), current: ranges.at(-1), unresolved: marks.filter(mark => !mark.removed && !valid(mark.position)),
    find: (id: string) => ranges.find(range => range.id === id || range.aliases.includes(id)),
    locate, compare, valid, surfaces };
}

export const scenePositionLimit = 14;
export type SceneCandidate = { position: ScenePosition; ref: string; left: string; right: string };

type SceneSegment = Pick<ReturnType<typeof memoryParts>[number], 'part' | 'input' | 'prose'> & { segmentId: string; precedingProse?: string };
export type SceneCheck = { segmentId: string; positions: { ref: string; field: ScenePosition['field']; at: number; left?: string; right: string }[];
  precedingSceneNamed: boolean };

function sceneCandidates(source: Source, derived: Derived, turn: Turn, segment?: SceneSegment) {
  const scenes = resolveScenes(source, derived);
  const positions = scenes.surfaces.filter(item => item.position.version === turn.version).flatMap(({ position, text }) =>
    candidateOffsets(text).flatMap(offset => {
      const candidate = at(position, offset);
      if (!scenes.valid(candidate)) return [];
      const base = segment ? memoryPartOffset(turn, segment.part, candidate.field) : 0;
      const end = segment ? base + segment[candidate.field].length : text.length;
      if (offset < base || offset >= end) return [];
      // A split segment has no new opening at its seam. A real sentence or paragraph
      // later in the segment can qualify with local prose on both sides.
      const left = text.slice(Math.max(base, offset - 64), offset);
      if (segment && ((base > 0 && !left.trim()) ||
          (offset === firstContent(text) && !segment.precedingProse?.trim() &&
            (candidate.field !== 'prose' || turn.mode !== 'write' || !segment.input.trim())))) return [];
      const right = text.slice(offset, Math.min(end, offset + 96));
      if (segment && end < text.length && right.trim().length < 12) return [];
      const priority = /^(?:(?:at dawn|later|the next|the following|by morning|meanwhile)\b)/iu.test(right) ? 2 :
        !left.trim() || /\n\s*$/u.test(left) ? 1 : 0;
      return [{ position: candidate, left, right, priority }];
    }));
  const first = positions.shift();
  positions.sort((a, b) => b.priority - a.priority).splice(scenePositionLimit - 1);
  if (first) positions.unshift(first);
  positions.sort((a, b) => scenes.compare(a.position, b.position));
  const prefix = segment ? `s${segment.segmentId.slice('Segment'.length)}p` : 'p';
  return positions.map(({ priority: _priority, ...candidate }, index) => ({ ...candidate, ref: `${prefix}${index + 1}` }));
}

export function postSceneReferences(source: Source, derived: Derived, turn: Turn) {
  return sceneCandidates(source, derived, turn);
}

export function segmentSceneMarks(source: Source, turn: Turn, segment: SceneSegment) {
  const inside = (position: ScenePosition) => {
    const start = memoryPartOffset(turn, segment.part, position.field);
    return position.version === turn.version && position.at >= start && position.at < start + segment[position.field].length;
  };
  return (source.sceneMarks ?? []).filter(mark => inside(mark.position) || mark.suppresses?.some(inside));
}

export function memorySceneCheck(source: Source, derived: Derived, turn: Turn, segment: SceneSegment) {
  const scenes = resolveScenes(source, derived);
  const references = sceneCandidates(source, derived, turn, segment).filter(({ position }) =>
    scenePositionAvailable(source, scenes, position));
  const packet: SceneCheck = { segmentId: segment.segmentId, positions: references.map(({ ref, position, left, right }) =>
    ({ ref, field: position.field, at: position.at - memoryPartOffset(turn, segment.part, position.field), left: left || undefined, right })),
    precedingSceneNamed: precedingSceneNamed(source, scenes, references[0]?.position) };
  return { references, packet };
}

export function precedingSceneNamed(source: Source, scenes: ResolvedScenes, position?: ScenePosition) {
  const preceding = position && scenes.ranges.findLast(scene => scenes.compare(scene.position, position) < 0);
  return Boolean(preceding?.plan || preceding?.baseTitle && (preceding.automatic ||
    (preceding.id === sceneRoot ? source.rootSceneTitle : source.sceneMarks?.find(mark => mark.id === preceding.id)?.title)));
}

export function assessSceneCuts(value: unknown, references: SceneCandidate[], previous?: SceneObservation,
  plans: PlannedScene[] = []): SceneAssessment {
  if (value === undefined) return { outcome: 'omitted', cuts: [], invalid: 0 };
  if (!Array.isArray(value) || value.length > scenePositionLimit) {
    return { outcome: 'invalid', cuts: [], invalid: Array.isArray(value) ? scenePositionLimit : 1 };
  }
  if (!value.length) return { outcome: 'continues', cuts: [], invalid: 0 };
  const counts = new Map<string, number>();
  for (const item of value) if (typeof item?.ref === 'string') counts.set(item.ref, (counts.get(item.ref) ?? 0) + 1);
  const byRef = new Map(references.map(ref => [ref.ref, ref]));
  const accepted = new Map<string, SceneCut>();
  const evidence = value.map((item): SceneCandidateEvidence => {
    const ref = typeof item?.ref === 'string' ? byRef.get(item.ref) : undefined;
    const details = {
      ref: typeof item?.ref === 'string' ? item.ref.slice(0, 100) : undefined,
      title: cleanSceneTitle(item?.title), previousTitle: cleanSceneTitle(item?.previousTitle),
    };
    const reason = typeof item?.ref !== 'string' ? 'Missing position reference' : !ref ? 'Position reference was not supplied' :
      counts.get(item.ref)! > 1 ? 'Duplicate position reference' :
      Object.keys(item).some(key => !['ref', 'title', 'previousTitle', 'planMatch'].includes(key)) ? 'Unexpected candidate fields' : undefined;
    if (reason || !ref) return { ...details, result: 'rejected', reason };
    const plan = plans.find(plan => plan.id === item.planMatch?.id);
    const quote = item.planMatch?.quote;
    const grounded = plan && typeof quote === 'string' && quote.trim().length >= 12 && ref.right.includes(quote.trim()) &&
      typeof item.planMatch?.reason === 'string' && item.planMatch.reason.trim().length > 0 && item.planMatch.reason.length <= 300;
    const cut = { id: previous?.cuts.find(cut => same(cut.position, ref.position))?.id ?? id(), ref: ref.ref,
      position: ref.position, title: details.title, previousTitle: details.previousTitle,
      ...(grounded && { planMatch: { id: plan.id, revision: plan.revision } }) };
    accepted.set(ref.ref, cut);
    return { ...details, cut: cut.id, result: 'valid', reason: item.planMatch != null && !grounded ? 'Planned match lacked supplied grounding' : undefined };
  });
  const cuts = references.flatMap(({ ref }) => accepted.get(ref) ?? []);
  const invalid = value.length - cuts.length;
  return { outcome: cuts.length ? invalid ? 'partial' : 'detected' : 'invalid', cuts, invalid, evidence };
}

export function scenePositionAvailable(source: Source, scenes: ResolvedScenes, position: ScenePosition) {
  return scenes.valid(position) && !source.sceneMarks?.some(mark => same(mark.position, position) ||
    mark.suppresses?.some(suppressed => same(suppressed, position))) && !scenes.ranges.some(range => same(range.position, position));
}

export function availableSceneCuts(source: Source, derived: Derived, cuts: SceneCut[]) {
  const scenes = resolveScenes(source, derived);
  const seen = new Set<string>();
  return cuts.filter(cut => {
    const key = positionKey(cut.position);
    if (seen.has(key) || !scenePositionAvailable(source, scenes, cut.position)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => scenes.compare(a.position, b.position)).map(cut =>
    cut.planMatch && !scenes.plans.some(plan => plan.id === cut.planMatch?.id && plan.revision === cut.planMatch.revision)
      ? { ...cut, planMatch: undefined } : cut);
}

function legacySceneStarts(source: Source, derived: Derived) {
  return new Set(compatibleBatches(source, derived).flatMap(batch => batch.dependencies ? batch.sceneStarts ?? [] : []));
}

function sceneInferenceDecided(source: Source, derived: Derived, observation: SceneObservation) {
  return source.sceneMarks?.some(mark => mark.group && (mark.group === observation.id || mark.group === observation.version)) ||
    legacySceneStarts(source, derived).has(observation.version) ||
    derived.sceneObservations?.some(other => other.id !== observation.id && other.version === observation.version &&
      other.predecessor === observation.predecessor && (other.cuts.length || other.assessment === 'pending'));
}

export function admitSceneCuts(source: Source, derived: Derived, observation: SceneObservation, cuts: SceneCut[], late?: LateSceneAnchor) {
  const available = retainedSceneObservation(source, observation) && !sceneInferenceDecided(source, derived, observation)
    ? availableSceneCuts(source, derived, cuts.filter(cut => cut.position.version === observation.version)).map(cut => ({ ...cut, late })) : [];
  return { ...observation,
    assessment: available.length > 1 ? 'pending' as const : observation.assessment,
    cuts: available.length === 1 ? available : [],
    proposals: available.length > 1 ? available : undefined,
    overflow: undefined,
  };
}

export function retainedSceneObservation(source: Source, item: Pick<SceneObservation, 'version' | 'predecessor'>) {
  const index = source.turns.findIndex(turn => turn.version === item.version);
  return index >= 0 && source.turns[index - 1]?.version === item.predecessor;
}

export function pendingSceneGroups(source: Source, derived: Derived) {
  return (derived.sceneObservations ?? []).filter(item => item.assessment === 'pending' && item.proposals?.length &&
    retainedSceneObservation(source, item) && !sceneInferenceDecided(source, derived, item));
}

export type SceneSelection = { id: string; position: ScenePosition; title?: string };

export function sceneReviewBasis(source: Source, derived: Derived, group: SceneObservation) {
  const scenes = resolveScenes(source, derived);
  const proposals = group.proposals ?? [];
  const first = proposals[0]?.position;
  const last = proposals.at(-1)?.position;
  if (!first || !last) return undefined;
  const inside = (position: ScenePosition) => position.version === group.version;
  const ranges = scenes.ranges;
  const before = ranges.findLast(range => scenes.compare(range.position, first) < 0);
  const after = ranges.find(range => scenes.compare(range.position, last) > 0);
  return {
    before: before && { id: before.id, position: before.position }, after: after && { id: after.id, position: after.position },
    boundaries: ranges.filter(range => inside(range.position)).map(range => ({ id: range.id, position: range.position })),
    marks: source.sceneMarks?.filter(mark => inside(mark.position) || mark.suppresses?.some(inside)) ?? [],
  };
}

export function sceneReviewProblem(source: Source, derived: Derived, group: SceneObservation, choice?: SceneSelection) {
  if (!choice) return;
  const scenes = resolveScenes(source, derived);
  const cut = group.proposals?.find(cut => cut.id === choice.id);
  if (!cut || !scenePositionAvailable(source, scenes, cut.position)) return 'This passage changed. Reopen the suggestions to review them.';
  const crossed = scenes.ranges.some(range => scenes.compare(range.position, cut.position) * scenes.compare(range.position, choice.position) <= 0);
  if (choice.position.version !== group.version || crossed || !scenePositionAvailable(source, scenes, choice.position)) {
    return 'Choose a start in this turn between the surrounding situation changes.';
  }
  if (choice.title?.trim() && !cleanSceneTitle(choice.title)) return 'Enter a single-line title of up to 100 characters.';
}

export function sceneBasis(range: SceneRange): SceneBasis | undefined {
  if (range.end) return { start: range.position, end: range.end, versions: [...new Set(range.spans.map(span => span.position.version))] };
}

export const remapPosition = (position: ScenePosition, assign: (key: string) => string): ScenePosition =>
  ({ ...position, turnId: assign(position.turnId), version: assign(position.version) });
export const remapSceneId = (key: string, assign: (key: string) => string) =>
  key === sceneRoot ? key : key.startsWith('legacy:') ? `legacy:${assign(key.slice(7))}` : assign(key);
const remapSceneCut = <T extends SceneCut>(cut: T, assign: (key: string) => string): T => ({
  ...cut, id: remapSceneId(cut.id, assign), position: remapPosition(cut.position, assign),
  late: cut.late && { version: assign(cut.late.version), turnId: assign(cut.late.turnId),
    message: cut.late.message && assign(cut.late.message) },
  planMatch: cut.planMatch && { id: assign(cut.planMatch.id), revision: assign(cut.planMatch.revision) },
});
export const remapSceneObservation = (observation: SceneObservation, assign: (key: string) => string): SceneObservation => ({
  ...observation, id: assign(observation.id), version: assign(observation.version), predecessor: observation.predecessor && assign(observation.predecessor),
  cuts: observation.cuts.map(cut => remapSceneCut(cut, assign)),
  proposals: observation.proposals?.map(cut => remapSceneCut(cut, assign)),
});
export const remapPlannedScene = (plan: PlannedScene, assign: (key: string) => string): PlannedScene =>
  ({ ...plan, id: assign(plan.id), revision: assign(plan.revision) });
export const remapPlannedSceneLink = (link: PlannedSceneLink, assign: (key: string) => string): PlannedSceneLink =>
  ({ plan: assign(link.plan), scene: remapSceneId(link.scene, assign), position: remapPosition(link.position, assign) });

export const remapSceneMark = (mark: SceneMark, assign: (key: string) => string): SceneMark => ({
  ...remapSceneCut(mark, assign), revision: assign(mark.revision), group: mark.group && assign(mark.group),
  previousStart: mark.previousStart && remapPosition(mark.previousStart, assign),
  suppresses: mark.suppresses?.map(position => remapPosition(position, assign)),
});

export function remapSceneSummary(summary: SceneSummary, assign: (key: string) => string): SceneSummary {
  return { ...summary, id: remapSceneId(summary.id, assign), basis: {
    start: remapPosition(summary.basis.start, assign), end: remapPosition(summary.basis.end, assign),
    versions: summary.basis.versions.map(assign),
  } };
}

export function summaryForScene(source: Source, derived: Derived, range: SceneRange) {
  const basis = sceneBasis(range);
  const edited = source.sceneSummaryEdits?.find(item => item.id === range.id || range.aliases.includes(item.id));
  const generated = derived.sceneSummaries?.find(item => item.id === range.id || range.aliases.includes(item.id));
  if (edited) return same(edited.basis, basis) ? { text: edited.text, state: edited.text ? 'Edited by you' : 'Summary removed' } :
    { state: 'Summary needs review', stale: edited.text };
  if (generated?.text) return same(generated.basis, basis) ? { text: generated.text, state: 'From the story' } :
    { state: 'Summary needs review', stale: generated.text };
  return { state: range.end ? 'Summary unavailable' : 'Current situation' };
}

type SegmentRef = { version: string; part: number; segmentId: string };
export type ClosingEvidence = { segment: string; field: ScenePosition['field']; from: number; to: number } | { earlier: string };

export function closingScene(source: Source, derived: Derived, eligible: Set<string>, exchanges: SegmentRef[],
  covered: Set<string>, attempted: ReadonlySet<string>) {
  const collecting = new Set(exchanges.map(exchange => exchange.version));
  const segments = new Map(exchanges.map(exchange => [`${exchange.version}/${exchange.part}`, exchange.segmentId]));
  const turns = new Map(source.turns.map(turn => [turn.version, turn]));
  const inBatch = (range: SceneRange) => Boolean(range.end && (collecting.has(range.end.version) ||
    range.spans.some(span => collecting.has(span.position.version))));
  const ranges = resolveScenes(source, derived).ranges.slice().sort((a, b) => Number(inBatch(b)) - Number(inBatch(a)));
  for (const range of ranges) {
    const basis = sceneBasis(range);
    if (!basis || !eligible.has(basis.end.version) || basis.versions.some(version => !eligible.has(version))) continue;
    const key = JSON.stringify([range.id, basis]);
    if (attempted.has(key)) continue;
    const needTitle = !source.rootSceneTitle && range.id === sceneRoot || range.id !== sceneRoot && !source.sceneMarks?.some(mark => mark.id === range.id && mark.title);
    const editableSummary = !source.sceneSummaryEdits?.some(item => item.id === range.id && same(item.basis, basis));
    if (!needTitle && !editableSummary) continue;
    if (derived.sceneSummaries?.some(item => item.id === range.id && same(item.basis, basis))) continue;
    const evidence: ClosingEvidence[] = [];
    let earlier = 0;
    let complete = true;
    for (const span of range.spans) {
      const { version, field, at } = span.position;
      const turn = turns.get(version)!;
      for (const part of memoryParts(turn)) {
        const base = memoryPartOffset(turn, part.part, field);
        const from = Math.max(0, at - base);
        const to = Math.min(part[field].length, span.end - base);
        if (from >= to) continue;
        const segment = segments.get(part.key);
        if (segment) evidence.push({ segment, field, from, to });
        else if (covered.has(part.key) && earlier + to - from <= 1200) {
          earlier += to - from;
          evidence.push({ earlier: part[field].slice(from, to) });
        } else complete = false;
      }
    }
    if (complete && evidence.length && evidence.length <= 16) return { id: range.id, basis, evidence, key };
  }
}
