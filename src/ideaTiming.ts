import { id, ideaInScope, latest, same, type Derived, type Idea, type IdeaDuration, type Source } from './domain';
import { remapPosition, remapSceneId, resolveScenes, sceneRoot, type ResolvedScenes, type ScenePosition, type SceneRange } from './scenes';

export const timingOptions = {
  'this-scene': 'Later this scene',
  'next-scene': 'Next scene',
  'upcoming': 'Upcoming scene',
  'later-story': 'Later in the story',
  maybe: 'Someday / Maybe',
} as const;
export type StartKind = keyof typeof timingOptions;
export type SceneLink = { id: string; witness: ScenePosition };
export type TimingChoice = { kind: StartKind; description?: string; automatic?: boolean; target?: SceneLink };
export type IdeaTiming = TimingChoice & { origin?: SceneLink };
export type IdeaActivation = { ruleRevision?: string; scene?: SceneLink; firstUsed?: string };
export type TimingMatch = { id: string; revision: string; version: string; reason: string };
export type Replacement = { id: string; expectedRevision: string };
export type IdeaSwap = { predecessor: Idea; retiredRevision: string; successorRevision: string };

export const sceneLink = (range?: SceneRange): SceneLink | undefined => range && { id: range.id, witness: range.position };
export const resolveSceneLink = (scenes: ResolvedScenes, link?: SceneLink) => {
  if (!link) return undefined;
  const explicit = scenes.find(link.id);
  if (explicit && (link.id !== sceneRoot || explicit.position.turnId === link.witness.turnId)) return explicit;
  return scenes.ranges.find(range => same(range.position, link.witness));
};

export function authorTiming(source: Source, derived: Derived, choice: TimingChoice): IdeaTiming {
  const scene = resolveScenes(source, derived).current;
  return { ...choice, description: choice.description?.trim().slice(0, 300) || undefined,
    automatic: choice.kind !== 'maybe' && choice.automatic === true,
    origin: sceneLink(scene) };
}

export function ideaTimingStatus(idea: Idea, source: Source, derived: Derived, scenes = resolveScenes(source, derived)) {
  const rule = idea.timing;
  if (idea.state !== 'later' || !rule || rule.kind === 'maybe' || idea.activation?.firstUsed || idea.pendingReview) return { state: 'wait' } as const;
  const origin = resolveSceneLink(scenes, rule.origin);
  const current = scenes.current;
  if (idea.replaces && !validPredecessor(idea, source, derived)) {
    return { state: 'review', reason: 'The earlier Director instruction changed or ended.' } as const;
  }
  const review = { state: 'review', reason: 'The scheduled scene changed. Review the start.' } as const;
  if (rule.kind === 'next-scene' || rule.kind === 'this-scene') {
    if (!origin || !current) return review;
    if (rule.kind === 'this-scene' && origin.id !== current.id) return review;
    if (rule.kind === 'next-scene') {
      const successor = scenes.ranges[scenes.ranges.indexOf(origin) + 1];
      if (!successor) return { state: 'wait' } as const;
      if (successor.id !== current.id) return review;
      return { state: rule.automatic ? 'eligible' : 'suggest', scene: current, reason: 'The next scene has started.' } as const;
    }
  }
  if (rule.target) {
    const target = resolveSceneLink(scenes, rule.target);
    if (!target || (current && scenes.ranges.indexOf(target) < scenes.ranges.indexOf(current))) return review;
    if (target === current) return { state: rule.automatic ? 'eligible' : 'suggest', scene: current, reason: 'The selected scene has started.' } as const;
    return { state: 'wait' } as const;
  }
  const match = idea.revision && derived.timingMatches?.find(match => match.id === idea.id && match.revision === idea.revision &&
    match.version === latest(source.turns)?.version);
  if (match) return { state: 'suggest', scene: current, reason: match.reason } as const;
  return { state: 'wait' } as const;
}

export function activeIdeas(source: Source, derived: Derived, revisingTurn?: string) {
  return source.ideas.filter(idea => idea.state === 'now' && !idea.pendingReview && ideaInScope(idea, source, derived, revisingTurn));
}

export function directorSample(sample: Idea[]) {
  const selected: Idea[] = [];
  let remaining = 8000;
  for (const idea of sample.toReversed()) {
    if (idea.role !== 'director' || idea.text.length > remaining) continue;
    selected.push(idea);
    remaining -= idea.text.length;
  }
  return selected.reverse();
}

function validPredecessor(idea: Idea, source: Source, derived: Derived) {
  const predecessor = idea.replaces && source.ideas.find(item => item.id === idea.replaces!.id);
  return predecessor && predecessor.id !== idea.id && predecessor.role === 'director' && predecessor.state === 'now' &&
    predecessor.revision === idea.replaces!.expectedRevision && ideaInScope(predecessor, source, derived) ? predecessor : undefined;
}

export function projectActivations(source: Source, derived: Derived) {
  const scenes = resolveScenes(source, derived);
  const eligible = source.ideas.flatMap(idea => {
    const result = ideaTimingStatus(idea, source, derived, scenes);
    if (result.state !== 'eligible') return [];
    const predecessor = validPredecessor(idea, source, derived);
    if (idea.replaces && !predecessor) return [];
    return [{ waiting: idea, predecessor, scene: sceneLink(result.scene) }];
  });
  // Take the shared sample before removing any predecessor. A scheduled item
  // outside the sample cannot affect either the packet or saved guidance.
  const active = activeIdeas(source, derived);
  const proposed = new Set(eligible.map(item => item.waiting.id));
  const candidates = source.ideas.filter(item => active.includes(item) || proposed.has(item.id)).slice(-24);
  const chosen = new Set(candidates.map(item => item.id));
  const usedPredecessors = new Set<string>();
  let selected = eligible.filter(({ waiting, predecessor }) => {
    if (!chosen.has(waiting.id)) return false;
    if (!predecessor) return true;
    const claimed = usedPredecessors.has(predecessor.id);
    usedPredecessors.add(predecessor.id);
    return !claimed;
  });
  const project = () => {
    const retired = new Set(selected.map(item => item.predecessor?.id));
    const activated = new Map(selected.map(({ waiting, scene }) => [waiting.id, {
      ...waiting, state: 'now' as const, startsAfter: latest(source.turns)?.id ?? null,
      activation: { ruleRevision: waiting.revision, scene },
    }]));
    return source.ideas.flatMap(idea => retired.has(idea.id) ? [] : [activated.get(idea.id) ?? idea]);
  };
  let ideas = project();
  // An automatic successor sent in full may replace its predecessor. Restoring
  // an omitted predecessor can reduce the space for another scheduled item.
  while (selected.some(item => item.waiting.role === 'director')) {
    const sent = new Set(directorSample(activeIdeas({ ...source, ideas }, derived).slice(-24)).map(idea => idea.id));
    const fitting = selected.filter(item => item.waiting.role !== 'director' || sent.has(item.waiting.id));
    if (fitting.length === selected.length) break;
    selected = fitting;
    ideas = project();
  }
  return { selected, ideas };
}

export function commitActivations(source: Source, selected: ReturnType<typeof projectActivations>['selected'], prior: string | null, turn: string) {
  let result = source;
  for (const { waiting, predecessor, scene } of selected) {
    if (!same(result.ideas.find(idea => idea.id === waiting.id), waiting) ||
        (predecessor && !same(result.ideas.find(idea => idea.id === predecessor.id), predecessor))) {
      throw new Error('Scheduled guidance changed while this passage was being written. Review it before retrying.');
    }
    const active: Idea = { ...waiting, revision: id(), state: 'now', startsAfter: prior,
      activation: { ruleRevision: waiting.revision, scene, firstUsed: turn } };
    result = replaceDirection(result, active, predecessor);
  }
  return result;
}

export function replaceDirection(source: Source, successor: Idea, predecessor?: Idea): Source {
  const retired = predecessor && { ...predecessor, state: 'done' as const, revision: id(), replacedBy: successor.id };
  const next = retired && predecessor ? { ...successor, swap: {
    predecessor: { ...predecessor, swap: undefined }, retiredRevision: retired.revision, successorRevision: successor.revision! } } : successor;
  const exists = source.ideas.some(item => item.id === next.id);
  const ideas = source.ideas.map(item => item.id === next.id ? next : retired?.id === item.id ? retired : item);
  return { ...source, ideas: exists ? ideas : [...ideas, next] };
}

export function manualIdea(source: Source, derived: Derived, idea: Idea, previous: Idea | undefined, renew: boolean, choice?: TimingChoice | null) {
  const state = choice ? 'later' : idea.state;
  const timing = choice === undefined ? idea.timing ?? previous?.timing : choice ? authorTiming(source, derived, choice) : undefined;
  const restart = renew || !previous || previous.state !== state || (previous.duration ?? 'permanent') !== (idea.duration ?? 'permanent');
  const projectDirector = idea.role === 'director' && source.kind === 'project';
  const scene = resolveScenes(source, derived).current;
  const next: Idea = {
    ...idea, state: projectDirector && state === 'now' ? 'later' : state, timing: state === 'later' && !choice && previous?.state === 'now'
      ? timing && { ...timing, automatic: false } : timing,
    activation: restart || choice !== undefined ? (state === 'now' && !projectDirector ? { scene: sceneLink(scene) } : undefined) : previous?.activation,
    startsAfter: restart ? latest(source.turns)?.id ?? null : previous.startsAfter, pendingReview: undefined,
    revision: id(), updated: Date.now(),
  };
  const predecessor = state === 'now' && restart && !projectDirector && idea.replaces ? validPredecessor(next, source, derived) : undefined;
  if (state === 'now' && restart && !projectDirector && idea.replaces && !predecessor) {
    throw new Error('The earlier Director instruction changed or ended. Review the replacement before starting.');
  }
  return replaceDirection(source, next, predecessor);
}

export function remapTimingLink(link: SceneLink | undefined, assign: (key: string) => string) {
  return link && { id: remapSceneId(link.id, assign), witness: remapPosition(link.witness, assign) };
}

export function remapIdeaTiming(idea: Idea, assign: (key: string) => string): Idea {
  const optional = (key?: string) => key ? assign(key) : undefined;
  return { ...idea, revision: optional(idea.revision), replacedBy: optional(idea.replacedBy),
    timing: idea.timing && { ...idea.timing, origin: remapTimingLink(idea.timing.origin, assign), target: remapTimingLink(idea.timing.target, assign) },
    activation: idea.activation && { ruleRevision: optional(idea.activation.ruleRevision), firstUsed: optional(idea.activation.firstUsed),
      scene: remapTimingLink(idea.activation.scene, assign) },
    replaces: idea.replaces && { id: assign(idea.replaces.id), expectedRevision: assign(idea.replaces.expectedRevision) },
    swap: idea.swap && {
      predecessor: { ...remapIdeaTiming({ ...idea.swap.predecessor, swap: undefined }, assign), id: assign(idea.swap.predecessor.id),
        proposal: optional(idea.swap.predecessor.proposal), source: optional(idea.swap.predecessor.source), startsAfter: optional(idea.swap.predecessor.startsAfter ?? undefined) ?? idea.swap.predecessor.startsAfter },
      retiredRevision: assign(idea.swap.retiredRevision), successorRevision: assign(idea.swap.successorRevision),
    },
  };
}

export function readTimingChoice(kind: string, description: string, automatic: boolean): TimingChoice | undefined {
  return Object.hasOwn(timingOptions, kind) ? { kind: kind as StartKind, description: kind === 'upcoming' ? description : undefined, automatic } : undefined;
}

export function validDirectorDuration(duration: IdeaDuration | undefined, source: Source): IdeaDuration | undefined {
  return duration === 'scene' && source.kind === 'project' ? 'few-turns' : duration;
}
