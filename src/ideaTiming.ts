import { id, ideaDurations, ideaInScope, latest, proposalIdeaDuration, same, type Derived, type Idea, type IdeaDuration, type Source } from './domain';
import { availableSceneCuts, cleanSceneTitle, pendingSceneGroups, remapPosition, remapSceneId, resolveScenes, type PlannedScene, type ResolvedScenes, type ScenePosition, type SceneRange } from './scenes';
import { describedCondition, savedOpportunity } from './ideaOpportunities';

export const timingOptions = {
  'this-scene': 'Later in this situation',
  'next-scene': 'When the situation changes',
  'upcoming': 'Upcoming situation',
  'later-story': 'Later in the story',
  maybe: 'Someday / Maybe',
} as const;
export type StartKind = keyof typeof timingOptions;
export type SceneLink = { id: string; witness: ScenePosition };
export type TimingChoice = { kind: StartKind; description?: string; planId?: string; automatic?: boolean; newPlan?: Pick<PlannedScene, 'title' | 'description'>;
  reviewed?: { scene?: SceneLink; planRevision?: string } };
export type IdeaTiming = TimingChoice & { origin?: SceneLink; scheduledAt?: ScenePosition };
export type AuthorTimingChoice = TimingChoice & { conditionAuto?: boolean };
export type ConditionDecision = { revision: string } & ({ mode: 'auto' } | { mode: 'defer'; version: string });
export type TimingNormalization = 'recovered' | 'conflict' | 'incomplete' | 'unsupported';
export type ProposalTiming = {
  timing?: TimingChoice;
  timingReview?: true;
  basis?: { scene: SceneLink; end: ScenePosition };
  planRevision?: string;
};
type IdeaProposal = Extract<import('./domain').Proposal, { kind: 'idea' }>;
export type ProposalCommand = { action: 'review' } |
  { action: 'save'; state: 'now' | 'later'; timing?: TimingChoice | null };
export type IdeaActivation = { ruleRevision?: string; scene?: SceneLink; firstUsed?: string; usedAt?: ScenePosition; usedTurns?: string[] };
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

export function retainedEnd(scenes: ResolvedScenes): ScenePosition | undefined {
  for (const surface of scenes.surfaces.toReversed()) {
    const end = surface.text.trimEnd().length;
    if (end) return { ...surface.position, at: end - 1 };
  }
}

export function sceneAt(scenes: ResolvedScenes, position: ScenePosition) {
  const index = scenes.locate(position);
  if (index === undefined || position.at < 0 || position.at >= scenes.surfaces[index].end) return undefined;
  return scenes.ranges.findLast(range => scenes.compare(range.position, position) <= 0);
}

export function proposalBasis(source: Source, derived: Derived) {
  const scenes = resolveScenes(source, derived);
  const end = retainedEnd(scenes);
  const scene = sceneLink(scenes.current);
  return scene && end ? { scene, end } : undefined;
}

export function effectiveProposalDuration(proposal: IdeaProposal, source: Source, target?: Idea, chosen?: IdeaDuration) {
  return proposal.role
    ? validDirectorDuration(chosen ?? target?.duration ?? 'few-turns', source)!
    : chosen ?? proposal.duration ?? proposalIdeaDuration(target);
}

export function proposalPresentation(proposal: IdeaProposal, source: Source, derived: Derived) {
  const target = source.ideas.find(idea => idea.id === proposal.target);
  const duration = effectiveProposalDuration(proposal, source, target);
  const timing = proposal.timing;
  const relative = timing?.kind === 'this-scene' || timing?.kind === 'next-scene';
  const scenes = resolveScenes(source, derived);
  const origin = proposal.basis && resolveSceneLink(scenes, proposal.basis.scene);
  const witness = proposal.basis && sceneAt(scenes, proposal.basis.end);
  const successor = origin && origin === witness ? scenes.ranges[scenes.ranges.indexOf(origin) + 1] : undefined;
  const plan = timing?.planId ? scenes.plans.find(item => item.id === timing.planId && item.revision === proposal.planRevision) : undefined;
  const stale = Boolean(proposal.target && (!target || target.text !== proposal.before || target.state !== proposal.beforeState ||
    proposal.beforeRevision && target.revision !== proposal.beforeRevision));
  const sceneUnavailable = source.kind === 'project' && (relative || timing?.kind === 'upcoming');
  const replacementChanged = Boolean(proposal.role && proposal.replaces && !same(directorConsent(source, derived, target?.id), [proposal.replaces]));
  let explanation: string | undefined;
  let label = 'Review timing';
  let command: ProposalCommand = { action: 'review' };
  if (proposal.role) label = 'Review Director instructions';
  if (replacementChanged) explanation = 'The Director instruction this proposal would replace has changed. Ask for a fresh proposal.';
  else if (proposal.timingReview) explanation = 'Choose the start for this proposal.';
  else if (stale || target?.timing || target?.state === 'now') explanation = 'Review the saved idea and its timing before applying this change.';
  else if (sceneUnavailable) explanation = 'Situation scheduling is available in a story.';
  else if (relative && (!origin || origin !== witness || origin !== scenes.current)) {
    explanation = timing.kind === 'next-scene' && successor && successor === scenes.current
      ? 'The intended situation has started. Review to use this idea now.'
      : 'The original situation is unavailable or has changed. Choose a start.';
  } else if (timing?.planId && !plan) explanation = 'The planned situation changed or is no longer available.';
  else if (!proposal.role) {
    if (!timing) {
      label = 'Use now';
      command = { action: 'save', state: 'now' };
    } else {
      const labels = { 'this-scene': 'Save for this situation', 'next-scene': 'Schedule for the next change',
        upcoming: plan ? `Schedule for “${plan.title}”` : 'Save for when this happens',
        'later-story': 'Save for later', maybe: 'Save for someday' };
      label = labels[timing.kind];
      command = { action: 'save', state: 'later', timing: { ...timing, automatic: timing.kind === 'next-scene' || Boolean(plan) } };
      if (timing.kind === 'upcoming' && !plan) explanation = 'Coauthor will ask before activating this idea.';
    }
  }
  const reviewNow = relative && timing.kind === 'next-scene' && successor && successor === scenes.current;
  const needsStart = sceneUnavailable || relative && (!origin || origin !== witness || origin !== scenes.current) && !reviewNow ||
    Boolean(timing?.planId && !plan) || Boolean(proposal.timingReview && !timing);
  const reviewTiming = needsStart || reviewNow ? undefined : timing ?? target?.timing;
  const timingLabel = timing && [timingOptions[timing.kind], plan?.title ?? timing.description].filter(Boolean).join(' · ');
  return { duration, durationLabel: ideaDurations[duration], timingLabel,
    label, command, explanation, needsStart, replacementChanged, reviewTiming, reviewState: reviewNow || !reviewTiming && !needsStart && source.kind === 'story'
      ? 'now' as const : 'later' as const };
}

export function alreadyAppliedIdeaEdit(proposal: IdeaProposal, target: Idea, source: Source, derived: Derived) {
  const { timing } = proposal;
  if (proposal.timingReview || target.pendingReview || proposal.text !== target.text || proposal.role !== target.role ||
      (timing ? 'later' : proposal.state) !== target.state ||
      effectiveProposalDuration(proposal, source, target) !== (target.duration ?? 'permanent') ||
      (proposal.ideaType !== undefined && proposal.ideaType !== target.ideaType) ||
      (proposal.replaces !== undefined && !same(proposal.replaces, target.replaces))) return false;
  // An update without a start preserves the saved schedule. A repeated start
  // must match the same situation or plan. Author approval and the scheduling
  // timestamp are not part of the model's proposed change.
  if (!timing) return true;
  const saved = target.timing;
  if (!saved || timing.kind !== saved.kind || timing.description !== saved.description || timing.planId !== saved.planId) return false;
  const presentation = proposalPresentation(proposal, source, derived);
  return !presentation.needsStart && !presentation.replacementChanged && presentation.reviewState === 'later' &&
    ((timing.kind !== 'this-scene' && timing.kind !== 'next-scene') || same(saved.origin, proposal.basis?.scene));
}

export function authorTiming(source: Source, derived: Derived, choice: TimingChoice): IdeaTiming {
  const scenes = resolveScenes(source, derived);
  const scene = scenes.current;
  if (choice.kind === 'upcoming') {
    const description = choice.description?.trim();
    if (choice.planId) {
      if (source.kind !== 'story' || !source.plannedScenes?.some(plan => plan.id === choice.planId)) {
        throw new Error('This planned situation is no longer available.');
      }
      return { kind: 'upcoming', planId: choice.planId, automatic: choice.automatic === true, scheduledAt: retainedEnd(scenes) };
    }
    if (!description || description.length > 300) throw new Error('Describe when Coauthor should suggest this in 300 characters or fewer.');
    return { kind: 'upcoming', description };
  }
  if (choice.kind === 'next-scene' || choice.kind === 'this-scene') return { kind: choice.kind, origin: sceneLink(scene), scheduledAt: retainedEnd(scenes),
    automatic: choice.kind === 'next-scene' && Boolean(scene) && choice.automatic === true };
  return { kind: choice.kind };

}

export function ideaTimingStatus(idea: Idea, source: Source, derived: Derived, scenes = resolveScenes(source, derived)) {
  const rule = idea.timing;
  if (idea.pendingReview && idea.role === 'director') return { state: 'review', reason: 'Review these Director instructions before activating.' } as const;
  if (source.kind === 'project' || idea.state !== 'later' || !rule || rule.kind === 'maybe' || idea.activation?.firstUsed || idea.pendingReview) return { state: 'wait' } as const;
  const bound = resolveSceneLink(scenes, rule.origin);
  const witnessed = rule.scheduledAt && sceneAt(scenes, rule.scheduledAt);
  // A late split may refine the scene containing the actual scheduling point.
  // Require the original binding to survive, including through a manual rename.
  const origin = bound && (rule.scheduledAt && !witnessed ? undefined : witnessed ?? bound);
  const current = scenes.current;
  const pendingBefore = (successor: SceneRange) => {
    const witness = rule.scheduledAt ?? origin?.position;
    return witness && scenes.locate(witness) !== undefined && pendingSceneGroups(source, derived).some(group =>
      availableSceneCuts(source, derived, group.proposals ?? []).some(cut =>
        scenes.compare(witness, cut.position) < 0 && scenes.compare(cut.position, successor.position) < 0));
  };
  const pending = { state: 'wait', reason: 'Review the earlier changes to see when this idea starts.' } as const;
  if (idea.role === 'director' && !validReplacement(idea, source, derived)) {
    return { state: 'review', reason: 'The earlier Director instruction changed or ended.' } as const;
  }
  const review = { state: 'review', reason: 'The scheduled situation changed. Review the start.' } as const;
  if (rule.kind === 'next-scene' || rule.kind === 'this-scene') {
    if (!origin || !current) return review;
    if (rule.kind === 'this-scene' && origin.id !== current.id) return review;
    if (rule.kind === 'next-scene') {
      const successor = scenes.ranges[scenes.ranges.indexOf(origin) + 1];
      if (!successor) return { state: 'wait' } as const;
      if (pendingBefore(successor)) return pending;
      if (successor.id !== current.id) return review;
      return { state: rule.automatic ? 'eligible' : 'suggest', scene: current, reason: 'The next situation has started.' } as const;
    }
  }
  if (rule.kind === 'upcoming' && rule.planId) {
    if (!source.plannedScenes?.some(plan => plan.id === rule.planId)) return review;
    const target = scenes.ranges.find(range => range.plan?.id === rule.planId);
    if (target && rule.scheduledAt && scenes.locate(rule.scheduledAt) !== undefined && scenes.compare(target.position, rule.scheduledAt) <= 0) return review;
    if (target && pendingBefore(target)) return pending;
    if (target && target !== current) return review;
    if (target) return { state: rule.automatic ? 'eligible' : 'suggest', scene: current, reason: 'The planned situation has started.' } as const;
    return { state: 'wait' } as const;
  }
  const condition = describedCondition(idea);
  const decision = condition && idea.conditionDecision?.revision === idea.revision ? idea.conditionDecision : undefined;
  const match = savedOpportunity(idea, source, derived);
  const assessed = match?.basis.versions.at(-1);
  if (decision?.mode === 'defer' && !source.turns.some(turn => turn.version === decision.version)) {
    return { state: 'deferred', reason: 'The skipped passage changed. Ask again when you want Coauthor to check for a new opening.' } as const;
  }
  if (decision?.mode === 'defer' && !match?.rearmedBy) return { state: 'deferred', reason: 'Waiting for another opportunity' } as const;
  if (match?.status === 'open' && (condition || assessed === latest(source.turns)?.version)) {
    const surface = scenes.surfaces.findLast(item => item.position.version === assessed && item.end > 0);
    if (surface && sceneAt(scenes, { ...surface.position, at: surface.end - 1 })?.id !== current?.id) {
      return { state: 'review', reason: 'The situation changed. Coauthor can check this condition again.' } as const;
    }
    const fresh = assessed === latest(source.turns)?.version && !match.reviewOnly;
    const unsettled = decision?.mode === 'auto' && pendingSceneGroups(source, derived).some(group => match.basis.versions.includes(group.version));
    const slot = idea.role ? directorConsent(source, derived, idea.id)[0] ?? null : null;
    const automatic = decision?.mode === 'auto' && fresh && !unsettled && (!idea.role || same(slot, idea.replaces));
    return { state: automatic ? 'eligible' : 'suggest', scene: current, reason: match.reason, match } as const;
  }
  return { state: 'wait' } as const;
}

export function monitoredIdeas(source: Source, derived: Derived) {
  if (source.kind !== 'story') return [];
  let scenes: ResolvedScenes | undefined;
  const ordered = source.ideas.filter(idea => {
    if (idea.state !== 'later' || !idea.revision || idea.pendingReview || idea.activation?.firstUsed ||
        idea.role && !validReplacement(idea, source, derived)) return false;
    const decision = idea.conditionDecision;
    if (describedCondition(idea)) return decision?.mode !== 'defer' || decision.revision !== idea.revision ||
      source.turns.some(turn => turn.version === decision.version);
    return idea.timing?.kind === 'later-story' || idea.timing?.kind === 'this-scene' &&
      ideaTimingStatus(idea, source, derived, scenes ??= resolveScenes(source, derived)).state !== 'review';
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const after = derived.opportunityCursor === undefined ? 0 : ordered.findIndex(idea => idea.id > derived.opportunityCursor!);
  return after > 0 ? [...ordered.slice(after), ...ordered.slice(0, after)] : ordered;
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

export function projectActivations(source: Source, derived: Derived, allowConditionAuto = true) {
  const scenes = resolveScenes(source, derived);
  const eligible = source.ideas.flatMap(waiting => {
    const result = ideaTimingStatus(waiting, source, derived, scenes);
    return result.state === 'eligible' && (allowConditionAuto || !describedCondition(waiting)) ? [{ waiting, scene: sceneLink(result.scene),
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
  return { selected, ideas, competing, eligible };
}

export function commitActivations(source: Source, selected: ReturnType<typeof projectActivations>['selected'], prior: string | null, turn: string, usedAt?: ScenePosition) {
  let result = source;
  for (const { waiting, predecessor, scene } of selected) {
    if (!same(result.ideas.find(idea => idea.id === waiting.id), waiting) ||
        (predecessor && !same(result.ideas.find(idea => idea.id === predecessor.id), predecessor))) {
      throw new Error('Scheduled guidance changed while this passage was being written. Review it before retrying.');
    }
    const active: Idea = { ...waiting, revision: id(), state: 'now', startsAfter: prior, conditionDecision: undefined,
      activation: { ruleRevision: waiting.revision, scene, firstUsed: turn, usedAt, ...(waiting.duration === 'few-turns' && { usedTurns: [turn] }) } };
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

export function manualIdea(source: Source, derived: Derived, idea: Idea, previous: Idea | undefined, renew: boolean, choice?: AuthorTimingChoice | null, consent?: DirectorConsent) {
  const state = choice ? 'later' : idea.state;
  if (choice?.reviewed) {
    const scenes = resolveScenes(source, derived);
    if ((choice.kind === 'this-scene' || choice.kind === 'next-scene') && !same(choice.reviewed.scene, sceneLink(scenes.current)) ||
        choice.planId && !scenes.plans.some(plan => plan.id === choice!.planId && plan.revision === choice!.reviewed?.planRevision)) {
      throw new DOMException('The situation or plan changed. Choose the start again.', 'InvalidStateError');
    }
  }
  if (previous?.role !== idea.role && previous) throw new Error('The idea’s role cannot change.');
  if (choice?.planId && choice.planId !== previous?.timing?.planId && !resolveScenes(source, derived).plans.some(plan => plan.id === choice?.planId)) {
    throw new Error('Choose an upcoming plan.');
  }
  if (choice?.newPlan) {
    const title = cleanSceneTitle(choice.newPlan.title);
    if (!title || source.kind !== 'story' || choice.kind !== 'upcoming') throw new Error('Enter a valid planned situation name.');
    const plan = { id: id(), revision: id(), title, description: choice.newPlan.description?.trim().slice(0, 500) || undefined };
    source = { ...source, plannedScenes: [...source.plannedScenes ?? [], plan] };
    choice = { kind: 'upcoming', planId: plan.id, automatic: choice.automatic };
  }
  const timing = choice === undefined ? idea.timing ?? previous?.timing : choice ? authorTiming(source, derived, choice) : undefined;
  const active = idea.role === 'director' ? directorConsent(source, derived, idea.id) : [];
  const reviewing = Boolean(idea.role === 'director' && (state === 'now' || choice) &&
    (renew || !previous || previous.state !== state || choice !== undefined || (state === 'now' && active.length > 0)));
  if (reviewing && consent && !same(active, consent) && (choice?.conditionAuto || active.length || consent.length !== 1)) {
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
  const revision = id();
  const next: Idea = {
    ...idea, replaces: reviewing ? active.length === 1 ? active[0] : null : idea.replaces,
    state: projectDirector && state === 'now' ? 'later' : state, timing: state === 'later' && !choice && previous?.state === 'now'
      ? timing && { ...timing, automatic: false } : timing,
    activation: restart || choice !== undefined ? (state === 'now' && !projectDirector ?
      { scene: sceneLink(scene), ...(idea.duration === 'few-turns' && { usedTurns: [] }) } : undefined) : previous?.activation,
    startsAfter: restart ? latest(source.turns)?.id ?? null : previous.startsAfter, pendingReview: undefined,
    revision, conditionDecision: undefined, updated: Date.now(),
  };
  if (source.kind === 'story' && next.state === 'later' && describedCondition(next)) {
    const existing = previous?.conditionDecision;
    if (choice?.conditionAuto === true) next.conditionDecision = { mode: 'auto', revision };
    else if (choice === undefined && existing && existing.revision === previous?.revision && previous.state === next.state &&
        previous.text === next.text && previous.duration === next.duration && same(previous.timing, next.timing) && same(previous.replaces, next.replaces)) {
      next.conditionDecision = existing;
      next.revision = previous.revision;
    }
  }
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
    conditionDecision: idea.conditionDecision?.mode === 'defer' && idea.conditionDecision.revision === idea.revision && idea.revision
      ? { mode: 'defer', revision: assign(idea.revision), version: assign(idea.conditionDecision.version) } : undefined,
    timing: idea.timing && { ...idea.timing, origin: remapTimingLink(idea.timing.origin, assign), planId: optional(idea.timing.planId),
      scheduledAt: idea.timing.scheduledAt && remapPosition(idea.timing.scheduledAt, assign) },
    activation: idea.activation && { ruleRevision: optional(idea.activation.ruleRevision), firstUsed: optional(idea.activation.firstUsed),
      scene: remapTimingLink(idea.activation.scene, assign), usedAt: idea.activation.usedAt && remapPosition(idea.activation.usedAt, assign), usedTurns: idea.activation.usedTurns?.map(assign) },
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
  { kind: 'upcoming'; selection: 'condition'; description: string; conditionAuto: boolean } |
  { kind: 'upcoming'; selection: 'plan'; planId: string; automatic: boolean } |
  { kind: 'upcoming'; selection: 'new'; title: string; description: string; automatic: boolean });

export function scheduleForm(state: Idea['state'], duration: IdeaDuration, timing?: TimingChoice, conditionAuto = false): ScheduleForm {
  if (state === 'now') return { kind: 'now', duration };
  if (timing?.kind === 'upcoming') return timing.planId
    ? { kind: 'upcoming', selection: 'plan', planId: timing.planId, automatic: Boolean(timing.automatic), duration }
    : { kind: 'upcoming', selection: 'condition', description: timing.description ?? '', conditionAuto, duration };
  if (timing?.kind === 'next-scene') return { kind: 'next-scene', automatic: Boolean(timing.automatic), duration };
  return { kind: timing?.kind ?? 'unscheduled', duration };
}

export function readSchedule(value: ScheduleForm, hasOrigin: boolean): AuthorTimingChoice | null {
  if (value.kind === 'now' || value.kind === 'unscheduled') return null;
  if (value.kind === 'next-scene') return { kind: value.kind, automatic: hasOrigin && value.automatic };
  if (value.kind !== 'upcoming') return { kind: value.kind };
  if (value.selection === 'plan') return { kind: 'upcoming', planId: value.planId, automatic: value.automatic };
  if (value.selection === 'new') {
    const title = cleanSceneTitle(value.title);
    if (!title) throw new Error('Enter a planned situation name.');
    return { kind: 'upcoming', newPlan: { title, description: value.description }, automatic: value.automatic };
  }
  const description = value.description.trim();
  if (!description || description.length > 300) throw new Error('Describe when Coauthor should suggest this in 300 characters or fewer.');
  return { kind: 'upcoming', description, ...(value.conditionAuto && { conditionAuto: true }) };
}

const timingTag = /^(this-scene|next-scene|upcoming|later-story|maybe):[ \t]+(.+)$/su;
const startsWithTag = /^(?:this-scene|next-scene|upcoming|later-story|maybe):/u;

export function normalizeProposalTiming(text: string, start: unknown, activateWhen: string): {
  text: string; timing?: TimingChoice; timingReview?: true; code?: TimingNormalization;
} {
  const prefix = timingTag.exec(text);
  const body = prefix?.[2].trimStart();
  const unambiguous = body && !startsWithTag.test(body) && !body.startsWith(':');
  if (/^(?:this-scene|next-scene|upcoming|later-story|maybe):$/u.test(text)) return { text: '' };
  const requested = start ?? (unambiguous ? prefix?.[1] : undefined);
  if (typeof requested !== 'string' || !Object.hasOwn(timingOptions, requested)) {
    return start != null || startsWithTag.test(text) ? { text, timingReview: true, code: 'unsupported' } : { text };
  }
  const incomplete = requested === 'upcoming' && (!activateWhen.trim() || activateWhen.length > 300);
  const kind = incomplete ? 'later-story' : requested as StartKind;
  const timing = readSchedule(scheduleForm('later', 'few-turns', { kind, description: activateWhen }), false)!;
  if (prefix && unambiguous) {
    if (prefix[1] !== requested) return { text: body, timing, timingReview: true, code: 'conflict' };
    return { text: body, timing, code: incomplete ? 'incomplete' : start == null ? 'recovered' : undefined };
  }
  if (startsWithTag.test(text)) return { text, timing, timingReview: true, code: 'unsupported' };
  return { text, timing, code: incomplete ? 'incomplete' : undefined };
}

export function validDirectorDuration(duration: IdeaDuration | undefined, source: Source): IdeaDuration | undefined {
  return duration === 'scene' && source.kind === 'project' ? 'few-turns' : duration;
}
