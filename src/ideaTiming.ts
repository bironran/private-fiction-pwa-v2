import { id, ideaInScope, latest, same, type Derived, type Idea, type IdeaDuration, type Source } from './domain';
import { cleanSceneTitle, remapPosition, remapSceneId, resolveScenes, type PlannedScene, type ResolvedScenes, type ScenePosition, type SceneRange } from './scenes';

export const timingOptions = {
  'this-scene': 'Later this scene',
  'next-scene': 'Next scene',
  'upcoming': 'Upcoming scene',
  'later-story': 'Later in the story',
  maybe: 'Someday / Maybe',
} as const;
export type StartKind = keyof typeof timingOptions;
export type SceneLink = { id: string; witness: ScenePosition };
export type TimingChoice = { kind: StartKind; description?: string; planId?: string; automatic?: boolean; newPlan?: Pick<PlannedScene, 'title' | 'description'> };
export type IdeaTiming = TimingChoice & { origin?: SceneLink };
export type IdeaActivation = { ruleRevision?: string; scene?: SceneLink; firstUsed?: string; usedTurns?: string[] };
export type TimingMatch = { id: string; revision: string; version: string; reason: string };
export type Replacement = { id: string; expectedRevision: string };
export type DirectorConsent = Replacement[];
export type IdeaSwap = { predecessor: Idea; retiredRevision: string; successorRevision: string };

export const sceneLink = (range?: SceneRange): SceneLink | undefined => range && { id: range.id, witness: range.position };
export const resolveSceneLink = (scenes: ResolvedScenes, link?: SceneLink) => {
  if (!link) return undefined;
  const explicit = scenes.find(link.id);
  if (explicit && same(explicit.position, link.witness)) return explicit;
  return undefined;
};

export function authorTiming(source: Source, derived: Derived, choice: TimingChoice): IdeaTiming {
  const scene = resolveScenes(source, derived).current;
  if (choice.kind === 'upcoming') {
    const description = choice.description?.trim();
    if (choice.planId) {
      if (source.kind !== 'story' || !source.plannedScenes?.some(plan => plan.id === choice.planId)) {
        throw new Error('This planned scene is no longer available.');
      }
      return { kind: 'upcoming', planId: choice.planId, automatic: choice.automatic === true };
    }
    if (!description || description.length > 300) throw new Error('Describe the occasion in 300 characters or fewer.');
    return { kind: 'upcoming', description };
  }
  if (choice.kind === 'next-scene' || choice.kind === 'this-scene') return { kind: choice.kind, origin: sceneLink(scene),
    automatic: choice.kind === 'next-scene' && Boolean(scene) && choice.automatic === true };
  return { kind: choice.kind };

}

export function ideaTimingStatus(idea: Idea, source: Source, derived: Derived, scenes = resolveScenes(source, derived)) {
  const rule = idea.timing;
  if (idea.pendingReview && idea.role === 'director') return { state: 'review', reason: 'Review these Director instructions before activating.' } as const;
  if (source.kind === 'project' || idea.state !== 'later' || !rule || rule.kind === 'maybe' || idea.activation?.firstUsed || idea.pendingReview) return { state: 'wait' } as const;
  const origin = resolveSceneLink(scenes, rule.origin);
  const current = scenes.current;
  if (idea.role === 'director' && !validReplacement(idea, source, derived)) {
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
  if (rule.kind === 'upcoming' && rule.planId) {
    if (!source.plannedScenes?.some(plan => plan.id === rule.planId)) return review;
    const target = scenes.ranges.find(range => range.plan?.id === rule.planId);
    if (target && target !== current) return review;
    if (target) return { state: rule.automatic ? 'eligible' : 'suggest', scene: current, reason: 'The planned scene has started.' } as const;
    return { state: 'wait' } as const;
  }
  const match = idea.revision && derived.timingMatches?.find(match => match.id === idea.id && match.revision === idea.revision &&
    match.version === latest(source.turns)?.version);
  if (match) return { state: 'suggest', scene: current, reason: match.reason } as const;
  return { state: 'wait' } as const;
}

export function activeIdeas(source: Source, derived: Derived, revisingTurn?: string) {
  return source.ideas.filter(idea => (source.kind === 'story' || !idea.role) && idea.state === 'now' && !idea.pendingReview && ideaInScope(idea, source, derived, revisingTurn));
}

export function directorSample(sample: Idea[]) {
  const directors = sample.filter(idea => idea.role === 'director');
  return directors.length === 1 && directors[0].text.length <= 2000 ? directors : [];
}

export function directorConsent(source: Source, derived: Derived, exclude?: string): DirectorConsent {
  return activeIdeas(source, derived).filter(item => item.role === 'director' && item.id !== exclude)
    .map(item => ({ id: item.id, expectedRevision: item.revision ?? '' }));
}

function validReplacement(idea: Idea, source: Source, derived: Derived) {
  const active = directorConsent(source, derived, idea.id);
  if (idea.replaces === undefined || active.length > 1) return false;
  return active.length === 0 || same(active[0], idea.replaces);
}

export function projectActivations(source: Source, derived: Derived) {
  const scenes = resolveScenes(source, derived);
  const eligible = source.ideas.flatMap(waiting => {
    const result = ideaTimingStatus(waiting, source, derived, scenes);
    return result.state === 'eligible' ? [{ waiting, scene: sceneLink(result.scene),
      predecessor: waiting.role === 'director' ? directorSample(activeIdeas(source, derived))[0] : undefined }] : [];
  });
  const active = activeIdeas(source, derived);
  const ordinary = new Set(source.ideas.filter(idea => !idea.role && (active.includes(idea) || eligible.some(item => item.waiting === idea))).slice(-24));
  const directors = eligible.filter(item => item.waiting.role === 'director');
  const competing = directors.length > 1 ? directors.map(item => item.waiting.id) : [];
  const selected = eligible.filter(item => item.waiting.role === 'director'
    ? directors.length === 1 && item.waiting.text.length <= 2000 : ordinary.has(item.waiting));
  const retired = new Set(selected.map(item => item.predecessor?.id));
  const activated = new Map(selected.map(({ waiting, scene }) => [waiting.id, {
    ...waiting, state: 'now' as const, startsAfter: latest(source.turns)?.id ?? null,
    activation: { ruleRevision: waiting.revision, scene },
  }]));
  const ideas = source.ideas.flatMap(idea => retired.has(idea.id) ? [] : [activated.get(idea.id) ?? idea]);
  return { selected, ideas, competing };
}

export function commitActivations(source: Source, selected: ReturnType<typeof projectActivations>['selected'], prior: string | null, turn: string) {
  let result = source;
  for (const { waiting, predecessor, scene } of selected) {
    if (!same(result.ideas.find(idea => idea.id === waiting.id), waiting) ||
        (predecessor && !same(result.ideas.find(idea => idea.id === predecessor.id), predecessor))) {
      throw new Error('Scheduled guidance changed while this passage was being written. Review it before retrying.');
    }
    const active: Idea = { ...waiting, revision: id(), state: 'now', startsAfter: prior,
      activation: { ruleRevision: waiting.revision, scene, firstUsed: turn, ...(waiting.duration === 'few-turns' && { usedTurns: [turn] }) } };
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
  const updated = exists ? ideas : [...ideas, next];
  return { ...source, ideas: next.role === 'director' && next.state === 'now' ?
    updated.map(item => item.role === 'director' && item.state === 'now' && item.id !== next.id
      ? { ...item, state: 'done', revision: id(), replacedBy: next.id } : item) : updated };
}

export function manualIdea(source: Source, derived: Derived, idea: Idea, previous: Idea | undefined, renew: boolean, choice?: TimingChoice | null, consent?: DirectorConsent) {
  const state = choice ? 'later' : idea.state;
  if (previous?.role !== idea.role && previous) throw new Error('The idea’s role cannot change.');
  if (choice?.planId && choice.planId !== previous?.timing?.planId && !resolveScenes(source, derived).plans.some(plan => plan.id === choice?.planId)) {
    throw new Error('Choose an upcoming plan.');
  }
  if (choice?.newPlan) {
    const title = cleanSceneTitle(choice.newPlan.title);
    if (!title || source.kind !== 'story' || choice.kind !== 'upcoming') throw new Error('Enter a valid planned scene name.');
    const plan = { id: id(), revision: id(), title, description: choice.newPlan.description?.trim().slice(0, 500) || undefined };
    source = { ...source, plannedScenes: [...source.plannedScenes ?? [], plan] };
    choice = { kind: 'upcoming', planId: plan.id, automatic: choice.automatic };
  }
  const timing = choice === undefined ? idea.timing ?? previous?.timing : choice ? authorTiming(source, derived, choice) : undefined;
  const active = idea.role === 'director' ? directorConsent(source, derived, idea.id) : [];
  const reviewing = Boolean(idea.role === 'director' && (state === 'now' || choice) &&
    (renew || !previous || previous.state !== state || choice !== undefined || (state === 'now' && active.length > 0)));
  if (reviewing && consent && !same(active, consent) && !(!active.length && consent.length === 1)) {
    throw new Error('The current Director instructions changed. Review the replacement again.');
  }
  if (reviewing && active.length > 1 && (!consent || state !== 'now')) {
    throw new Error('Choose which Director instructions to use in Ideas.');
  }
  if (reviewing && !consent && active.length && !same(active[0], idea.replaces)) {
    throw new Error('Review the replacement for the current Director instructions.');
  }
  const restart = renew || !previous || previous.state !== state || (previous.duration ?? 'permanent') !== (idea.duration ?? 'permanent');
  const projectDirector = idea.role === 'director' && source.kind === 'project';
  const scene = resolveScenes(source, derived).current;
  const next: Idea = {
    ...idea, replaces: reviewing ? active.length === 1 ? active[0] : null : idea.replaces,
    state: projectDirector && state === 'now' ? 'later' : state, timing: state === 'later' && !choice && previous?.state === 'now'
      ? timing && { ...timing, automatic: false } : timing,
    activation: restart || choice !== undefined ? (state === 'now' && !projectDirector ?
      { scene: sceneLink(scene), ...(idea.duration === 'few-turns' && { usedTurns: [] }) } : undefined) : previous?.activation,
    startsAfter: restart ? latest(source.turns)?.id ?? null : previous.startsAfter, pendingReview: undefined,
    revision: id(), updated: Date.now(),
  };
  const predecessor = state === 'now' && reviewing && active.length === 1 ? source.ideas.find(item => item.id === active[0].id) : undefined;
  const replaced = replaceDirection(source, next, predecessor);
  if (next.role !== 'director' || next.state !== 'now' || !reviewing) return replaced;
  const competing = projectActivations(source, derived).competing;
  return competing.includes(next.id) ? { ...replaced, ideas: replaced.ideas.map(item => item.id !== next.id && competing.includes(item.id)
    ? { ...item, pendingReview: true as const, revision: id() } : item) } : replaced;
}

export function remapTimingLink(link: SceneLink | undefined, assign: (key: string) => string) {
  return link && { id: remapSceneId(link.id, assign), witness: remapPosition(link.witness, assign) };
}

export function remapIdeaTiming(idea: Idea, assign: (key: string) => string): Idea {
  const optional = (key?: string) => key ? assign(key) : undefined;
  return { ...idea, duration: idea.duration ?? (idea.role === 'director' ? 'few-turns' : undefined), revision: optional(idea.revision), replacedBy: optional(idea.replacedBy),
    timing: idea.timing && { ...idea.timing, origin: remapTimingLink(idea.timing.origin, assign), planId: optional(idea.timing.planId) },
    activation: idea.activation && { ruleRevision: optional(idea.activation.ruleRevision), firstUsed: optional(idea.activation.firstUsed),
      scene: remapTimingLink(idea.activation.scene, assign), usedTurns: idea.activation.usedTurns?.map(assign) },
    replaces: idea.replaces && { id: assign(idea.replaces.id), expectedRevision: assign(idea.replaces.expectedRevision) },
    swap: idea.swap && {
      predecessor: { ...remapIdeaTiming({ ...idea.swap.predecessor, swap: undefined }, assign), id: assign(idea.swap.predecessor.id),
        proposal: optional(idea.swap.predecessor.proposal), source: optional(idea.swap.predecessor.source), startsAfter: optional(idea.swap.predecessor.startsAfter ?? undefined) ?? idea.swap.predecessor.startsAfter },
      retiredRevision: assign(idea.swap.retiredRevision), successorRevision: assign(idea.swap.successorRevision),
    },
  };
}

export type ScheduleForm = { duration: IdeaDuration } & (
  { kind: 'now' | 'unscheduled' | 'this-scene' | 'later-story' | 'maybe' } |
  { kind: 'next-scene'; automatic: boolean } |
  { kind: 'upcoming'; selection: 'occasion'; description: string } |
  { kind: 'upcoming'; selection: 'plan'; planId: string; automatic: boolean } |
  { kind: 'upcoming'; selection: 'new'; title: string; description: string; automatic: boolean });

export function scheduleForm(state: Idea['state'], duration: IdeaDuration, timing?: TimingChoice): ScheduleForm {
  if (state === 'now') return { kind: 'now', duration };
  if (timing?.kind === 'upcoming') return timing.planId
    ? { kind: 'upcoming', selection: 'plan', planId: timing.planId, automatic: Boolean(timing.automatic), duration }
    : { kind: 'upcoming', selection: 'occasion', description: timing.description ?? '', duration };
  if (timing?.kind === 'next-scene') return { kind: 'next-scene', automatic: Boolean(timing.automatic), duration };
  return { kind: timing?.kind ?? 'unscheduled', duration };
}

export function readSchedule(value: ScheduleForm, hasOrigin: boolean): TimingChoice | null {
  if (value.kind === 'now' || value.kind === 'unscheduled') return null;
  if (value.kind === 'next-scene') return { kind: value.kind, automatic: hasOrigin && value.automatic };
  if (value.kind !== 'upcoming') return { kind: value.kind };
  if (value.selection === 'plan') return { kind: 'upcoming', planId: value.planId, automatic: value.automatic };
  if (value.selection === 'new') {
    const title = cleanSceneTitle(value.title);
    if (!title) throw new Error('Enter a planned scene name.');
    return { kind: 'upcoming', newPlan: { title, description: value.description }, automatic: value.automatic };
  }
  const description = value.description.trim();
  if (!description || description.length > 300) throw new Error('Describe the occasion in 300 characters or fewer.');
  return { kind: 'upcoming', description };
}

export function modelTiming(kind: string, description: string): TimingChoice | undefined {
  if (!Object.hasOwn(timingOptions, kind) || (kind === 'upcoming' && !description.trim())) return undefined;
  const selection = scheduleForm('later', 'few-turns', { kind: kind as StartKind, description });
  return readSchedule(selection, false) ?? undefined;
}

export function validDirectorDuration(duration: IdeaDuration | undefined, source: Source): IdeaDuration | undefined {
  return duration === 'scene' && source.kind === 'project' ? 'few-turns' : duration;
}
