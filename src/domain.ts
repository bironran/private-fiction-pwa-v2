import type { StoryTopic } from './storyBuilderTopics';
import { acceptedPlanning, eligiblePlanning, planningWitness, type Coverage, type DetailReview, type DiscussionSpan, type PlanningAction, type ReviewRange } from './planning';
import type { UsageSummary } from './usageSummary';
import { remapIdeaTiming, remapTimingLink, resolveSceneLink, sceneAt, type IdeaActivation, type IdeaSwap, type IdeaTiming, type Replacement, type ProposalTiming, type ConditionDecision } from './ideaTiming';
import type { IdeaOpportunity } from './ideaOpportunities';
import { remapPosition, remapSceneMark, remapSceneSummary, remapPlannedScene, remapPlannedSceneLink, resolveScenes, type PlannedScene, type PlannedSceneLink, type SceneMark, type SceneObservation, type SceneSummary } from './scenes';
import { backgroundBasis, remapBackground, remapBackgroundProposal, type BackgroundBrief, type BackgroundPart, type BackgroundProposal, type BriefBasis, type BriefSection } from './background';

import { providers, type CustomConnection, type GenerationParameters, type Provider } from './providerConfig';
import type { NarrativeGuidance } from './modelGuidance';
import type { SystemPromptVersion } from './writingPrompts';
import type { NarrativeStyle } from './narrativeStyle';

export type { Provider } from './providerConfig';
export type Model = { provider: Provider; id: string; parameters?: GenerationParameters; parallelAnalysis?: number; narrativeGuidance?: NarrativeGuidance };
export type Task = 'narrative' | 'post' | 'situation-marker' | 'discuss' | 'brainstorm' | 'summary' | 'memory' | 'foundation' | 'background-analysis' | 'instruction-analysis';
export type Workspace = 'writing' | 'brainstorm';
export type Theme = 'system' | 'light' | 'dark';
export type Mode = 'write' | 'instruct';
export type RevisionAction = 'edit' | 'retry';
export type Agency = 'minimal' | 'shared' | 'broad';
export const storyVoices = {
  third: 'Third person',
  alternating: 'Alternating first person',
  'alternating-fixed': 'Alternating first person — Fixed AI character',
  'alternating-first-second': 'Alternating first/second person',
  'shared-first': 'Shared first person',
} as const;
export type Voice = keyof typeof storyVoices | 'first' | 'second' | 'partner-first';
export const storyTenses = { text: 'Use text', past: 'Past', present: 'Present' } as const;
export const storyAgencies = { minimal: 'Minimal · you write meaningful choices', shared: 'Shared · ordinary actions and dialogue',
  broad: 'Broad · substantial co-writing' } as const;
export type Tense = 'text' | 'past' | 'present';
export type IdeaState = 'now' | 'later' | 'done';
export const ideaDurations = { 'few-turns': '3 turns', scene: 'Until the situation changes', permanent: 'Until I deactivate it' } as const;
export type IdeaDuration = keyof typeof ideaDurations;
export const conversationModes = ['quiet', 'natural', 'chatty'] as const;
export const ideaModes = ['selective', 'natural', 'inventive'] as const;
export type Participation = { conversation: typeof conversationModes[number]; ideas: typeof ideaModes[number] };
export const defaultParticipation: Participation = { conversation: 'chatty', ideas: 'inventive' };
export const ideaScopes = {
  'emotional-glimmer': 'small', playful: 'small', texture: 'small', 'world-enrichment': 'small',
  scene: 'medium', atmosphere: 'medium', 'world-background': 'medium',
  'character-development': 'large', 'relationship-development': 'large', plot: 'large', 'world-rules': 'large',
} as const;
export type IdeaType = keyof typeof ideaScopes;

export const id = () => crypto.randomUUID();
export const oneTurnDirection = (text: string) =>
  text.trim().match(/^(?:for|on) (?:the )?next (?:reply|turn)(?:\s+only)?(?:[,:]|\s*—)\s+(.+)$/is)?.[1]?.trim();
export const latest = <T>(items: T[]) => items.at(-1);
export const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

export interface Settings {
  model: Model;
  keys: Partial<Record<Exclude<Provider, 'custom'>, string>>;
  custom?: CustomConnection;
  theme: Theme;
  idleMinutes: number;
  newStorySetupDismissedRevision?: number;
  personality: Personality;
  participation?: Participation;
  systemPromptVersion?: SystemPromptVersion;
  followWritingPromptRecommendation?: true;
}
export interface Entry {
  id: string;
  title: string;
  kind: 'story' | 'project';
  updated: number;
  deleted?: boolean;
  folder?: string;
  favorite?: boolean;
  archived?: boolean;
  createdAt?: number;
  lastWrittenAt?: number;
  counts?: { words: number; turns: number; scenes?: number };
  drivePurge?: 'pending' | 'complete';
}
export interface Globals { settings: Settings; entries: Entry[] }
export interface Activity {
  opened: Record<string, { time: number; stamp: string }>;
  memoryRebuilds?: Record<string, string>;
}
export interface Partnership {
  voice: Voice;
  tense?: Tense;
  fixedViewpoint?: string;
  authorViewpoint?: string;
  selectedViewpoint?: string;
  agency: Agency;
  limited: boolean;
  characters: { name: string; owner: 'author' | 'coauthor' }[];
  personality: Personality;
  participation?: Participation;
}
export function partnershipVoiceProblem(value: Pick<Partnership, 'characters' | 'voice' | 'fixedViewpoint' | 'authorViewpoint'>) {
  const authors = value.characters.filter(item => item.owner === 'author');
  if (value.voice === 'alternating-fixed' && !value.characters.some(item => item.owner === 'coauthor' && item.name === value.fixedViewpoint)) {
    return 'Choose a Coauthor-controlled character for the fixed AI viewpoint.';
  }
  if (value.voice === 'alternating-first-second' && authors.length !== 1) {
    return 'Alternating first/second person uses one author-controlled character.';
  }
  if (value.voice === 'shared-first' && authors.length !== 1 && !authors.some(item => item.name === value.authorViewpoint)) {
    return 'Choose the author-controlled character whose viewpoint you share.';
  }
}

export interface Personality { active: string; definitions: Record<string, { name: string; description: string }> }
export const samples = {
  'Inventive partner': "Contribute concrete possibilities, take creative initiative, and be willing to leave a beat quiet. Build on the author's intent rather than constantly escalating.",
  'Reflective partner': 'Notice subtext and emotional implications, offer thoughtful reactions, and suggest a direction when it genuinely helps. Avoid routine praise.',
  'Playful partner': "Be witty, curious and collaborative; use dry humor where it fits. Keep jokes out of the story when its tone calls for seriousness.",
  'Serious collaborator': 'Be candid, measured and attentive to consequences. Challenge weak ideas constructively and offer alternatives without turning every reply into critique.',
};
const personality = (): Personality => ({ active: 'default', definitions: { default: { name: 'Coauthor', description: samples['Inventive partner'] } } });
export const initialGlobals = (): Globals => ({
  settings: { model: { provider: 'venice', id: providers.venice.model }, keys: {}, theme: 'system', idleMinutes: 15, personality: personality() },
  entries: [],
});
export type Anchor = { version: string | null; ordinal: number; preview: string };
export interface Turn {
  id: string;
  version: string;
  input: string;
  prose: string;
  mode: Mode;
  pov: string;
  discussion?: string;
  operation?: string;
  generated?: true;
}
export const generatedReply = (turn: Turn) => Boolean(turn.generated || turn.operation);
export interface Idea { id: string; text: string; state: IdeaState; duration?: IdeaDuration; startsAfter?: string | null; proposal?: string; source?: string; updated: number; ideaType?: IdeaType;
  revision?: string; timing?: IdeaTiming; conditionDecision?: ConditionDecision; activation?: IdeaActivation; role?: 'director'; pendingReview?: true;
  replaces?: Replacement | null; replacedBy?: string; swap?: IdeaSwap }
export const proposalIdeaDuration = (target?: Idea): IdeaDuration => target ? target.duration ?? 'permanent' : 'few-turns';
export interface Fact { id: string; text: string; suppresses?: string; suppressesId?: string; legacy?: boolean }
export type Proposal =
  | { id: string; kind: 'idea'; text: string; target?: string; before?: string; beforeState?: IdeaState; state: IdeaState; ideaType?: IdeaType; beforeRevision?: string;
      duration?: IdeaDuration; role?: 'director'; replaces?: Replacement } & ProposalTiming
  | { id: string; kind: 'foundation' | 'opening'; before: string; text: string; whole?: true; documentGuard?: import('./planning').SavedDocumentReference }
  | { id: string; kind: 'fact' | 'next'; text: string }
  | BackgroundProposal;
export interface Message {
  id: string;
  kind: 'author' | 'partner' | 'epoch' | 'summary' | 'imported';
  text: string;
  at: number;
  anchor?: Anchor;
  post?: string;
  proposals?: Proposal[];
  undoneIdeas?: Extract<Proposal, { kind: 'idea' }>[];
  operation?: string;
  idea?: string;
  revision?: string;
  replyTo?: string;
  turnId?: string;
  planning?: PlanningAction;
  rewriteDirections?: string;
  detailReview?: DetailReview;
  coverage?: Coverage;
  topicsDiscussed?: StoryTopic[];
  topicEvidence?: { topic: StoryTopic; from: import('./planning').DiscussionSpan[] }[];
  summaryEdited?: true;
  characterMentions?: import('./storySketch').CharacterMention[];
  discussionSource?: 'brief' | 'adaptation' | 'scene';
}
export interface Receipt { id: string; proposal: Proposal; selection: 'accepted' | 'rejected'; object?: string; text?: string; previous?: Idea; source?: string; document?: { before: string; after: string; revision?: string }
  reviewFrom?: DiscussionSpan[];
  factBefore?: Fact;
  backgroundUndo?: { revision: string; section?: BriefSection; correction?: BackgroundBrief['corrections'][number]; span?: { start: number; end: number } };
}
export interface Direction { id: string; text: string; consumed?: string }
export type RemovedTurn = {
  turn: Turn;
  prefix: string[];
  writing: { order: string[]; removed: Message[] };
  directions: { order: string[]; removed: Direction[] };
  receipts: Receipt[];
};
export interface Source {
  id: string;
  title: string;
  kind: Entry['kind'];
  foundation: string;
  writingInstructions?: string;
  narrativeStyle?: NarrativeStyle;
  background?: BackgroundPart[];
  backgroundBrief?: BackgroundBrief;
  partnership: Partnership;
  facts: Fact[];
  turns: Turn[];
  ideas: Idea[];
  writing: Message[];
  brainstorm: Message[];
  discussionRetirements?: { messages: string[]; posts: string[] };
  receipts: Receipt[];
  directions: Direction[];
  opening: string;
  setupRevisions?: Partial<Record<'foundation' | 'opening', string>>;
  topicOverrides?: Partial<Record<StoryTopic, boolean>>;
  released: string[];
  rootSceneTitle?: string;
  plannedScenes?: PlannedScene[];
  plannedSceneLinks?: PlannedSceneLink[];
  sceneMarks?: SceneMark[];
  sceneSummaryEdits?: SceneSummary[];
  legacy?: string[];
}
export function usesSceneAuthority(source: Source) {
  const extended = (proposal: Proposal) => proposal.kind === 'idea' && (proposal.role || proposal.timing || proposal.timingReview);
  return source.rootSceneTitle !== undefined || source.plannedScenes !== undefined || source.plannedSceneLinks !== undefined || source.sceneMarks !== undefined || source.sceneSummaryEdits !== undefined ||
    source.ideas.some(idea => idea.timing || idea.conditionDecision || idea.role || (idea.duration === 'scene' && idea.activation?.scene)) ||
    source.writing.some(message => message.proposals?.some(extended)) ||
    source.brainstorm.some(message => message.proposals?.some(extended)) ||
    source.receipts.some(receipt => extended(receipt.proposal));
}

export function usesStoryBuilderAuthority(source: Source) {
  return Boolean(source.kind === 'project' && source.writingInstructions || source.setupRevisions || source.topicOverrides || source.brainstorm.some(message => message.topicsDiscussed?.length || message.topicEvidence?.length || message.characterMentions?.length ||
    (message.planning?.kind === 'setup' && message.planning.reviewAuthority) ||
    message.detailReview?.rows.some(row => row.suggested)) ||
    source.receipts.some(({ proposal, factBefore }) => factBefore || proposal.kind === 'background-supplement' && proposal.title));
}

export function usesPlanningAuthority(source: Source) {
  return usesStoryBuilderAuthority(source) || [...source.writing, ...source.brainstorm].some(message => message.planning || message.rewriteDirections ||
    message.detailReview || message.coverage || message.proposals?.some(item => 'whole' in item && item.whole)) ||
    source.receipts.some(({ proposal, reviewFrom }) => reviewFrom || 'whole' in proposal && proposal.whole);
}

export function usesDiscussionAuthority(source: Source) {
  return Boolean(source.discussionRetirements || [...source.writing, ...source.brainstorm].some(message => message.discussionSource || message.undoneIdeas?.length));
}

export function retiredDiscussion(source: Source, discussion?: string) {
  return Boolean(discussion && source.discussionRetirements?.messages.includes(discussion));
}

// A Post belongs only to its exact retained passage version. Independent
// discussion can still have an anchor to a historical passage.
export function retainedConversation(source: Source, additional?: Source['discussionRetirements']): Source {
  const previous = source.discussionRetirements;
  const retirements = additional ? {
    messages: [...new Set([...(previous?.messages ?? []), ...additional.messages])],
    posts: [...new Set([...(previous?.posts ?? []), ...additional.posts])],
  } : previous;
  const hidden = new Set(retirements?.messages);
  const hiddenPosts = new Set(retirements?.posts);
  const versions = new Set(source.turns.map(turn => turn.version));
  const retainedMessage = (message: Message) => !hidden.has(message.id) && (!message.replyTo || !hidden.has(message.replyTo));
  const writing = source.writing.filter(message => retainedMessage(message) &&
    (!message.post || versions.has(message.post) && !hiddenPosts.has(message.post)));
  const brainstorm = source.brainstorm.filter(retainedMessage);
  if (writing.length === source.writing.length && brainstorm.length === source.brainstorm.length && same(previous, retirements)) return source;
  return { ...source, writing, brainstorm, ...(retirements && { discussionRetirements: retirements }) };
}

export type MemoryChange = { target: string; previous: string; text?: string; lasting?: boolean };
export interface Batch {
  sources: string[];
  operation?: string;
  notes: string[];
  dependencies?: string[];
  parts?: { version: string; part: number }[];
  sceneStarts?: string[];
  additions?: { id: string; text: string; lasting?: boolean }[];
  changes?: MemoryChange[];
  fulfilled?: { id: string; text: string }[];
}
export type MemoryNote = { id: string; text: string; event: string; sources: string[]; lasting?: boolean };
export interface Derived {
  ideaOpportunities?: IdeaOpportunity[];
  opportunityCursor?: string;
  postReceipts?: { version: string; predecessor?: string }[];
  sceneObservations?: SceneObservation[];
  sceneSummaries?: SceneSummary[];
  batches: Batch[];
  rebuilding?: true; // An unfinished rebuild saved by an earlier version.
  rebuildId?: string; // Identifies the rebuild that initialized this coverage.
  fields?: { foundation: string; characters: string[]; background?: CharacterBackground };
  summary?: { id: string; revision: string; text: string; anchor: Anchor; coverage?: Coverage; detailReview?: DetailReview; range?: ReviewRange };
}
export type ComposerSlot = Mode | Workspace | 'revision';
export type DraftStamps = Partial<Record<ComposerSlot, string>>;
export type MaterialField = 'foundation' | 'opening';
export type MaterialDraft = { text: string; base: string; stamp: string; recovered?: true };
export interface Drafts {
  materials?: Partial<Record<MaterialField, MaterialDraft>>;
  draftStamps?: DraftStamps;
  retiredDraftStamps?: DraftStamps;
  usageStats?: UsageSummary;
  story: string;
  otherStory?: string;
  writing: string;
  brainstorm: string;
  mode: Mode;
  pov: string;
  recent: string[];
  partial: string;
  summary?: { id: string; text: string };
  retry?: { operation: string; input: string; discussion?: string; combined?: string; mode: Mode; pov: string; after?: string | null; replace?: string; draftStamp?: string; combinedDraftStamp?: string };
  revising?: boolean;
  revision?: { turnId: string; version: string; text: string; stamp: string };
  revisionRetry?: RevisionCapture;
  revisionPartial?: string;
  alternate?: Turn[]; // Legacy device checkpoint, discarded when read or saved.
  removed?: RemovedTurn;
  reading?: Record<string, number>;
}
export type RevisionCapture = {
  storyId: string; turnId: string; replace: string; operation: string; input: string; mode: Mode; pov: string; discussion?: string;
  action: RevisionAction; instructions: string; draftStamp?: string; enriched?: true;
};
export const emptyDerived = (): Derived => ({ batches: [] });
type CharacterBackground = { parts: BriefBasis['parts']; brief?: string };
export function characterBackground(source: Source): CharacterBackground | undefined {
  if (source.background?.length) return { parts: backgroundBasis(source).parts, brief: source.backgroundBrief?.revision };
}
export function foundationFields(source: Source, derived: Derived) {
  const fields = derived.fields;
  if (fields?.foundation === source.foundation && (!fields.background || same(fields.background, characterBackground(source)))) return fields;
}
export const emptyDrafts = (): Drafts => ({ story: '', writing: '', brainstorm: '', mode: 'write', pov: '', recent: [], partial: '' });
export function newSource(title: string, kind: Entry['kind'], settings: Settings): Source {
  return {
    id: id(), title, kind, foundation: '', partnership: {
      agency: 'minimal', voice: 'third', limited: false, characters: [], personality: structuredClone(settings.personality),
      ...(settings.participation && { participation: { ...settings.participation } }),
    }, facts: [], turns: [], ideas: [], writing: [], brainstorm: [], receipts: [], directions: [], opening: '', released: [],
  };
}
export const authoredOpening = (prose: string): Turn => ({
  id: id(), version: id(), input: '', prose, mode: 'write', pov: '',
});
export const anchorOf = (source: Source): Anchor => ({
  version: latest(source.turns)?.version ?? null,
  ordinal: source.turns.length,
  preview: latest(source.turns)?.prose.slice(0, 95) ?? '',
});
export const anchorText = (anchor: Anchor, source: Source) => anchor.version === null ? 'Before opening'
  : `${source.turns.some(turn => turn.version === anchor.version) ? 'Turn' : 'Deleted turn'} ${anchor.ordinal}: ${anchor.preview}`;
export const characterNameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();
export const viewpoints = (source: Source) => source.partnership.characters.filter(character => character.owner === 'author').map(character => character.name);
export function quickViewpoints(source: Source, recent: readonly string[]) {
  const eligible = viewpoints(source).filter(Boolean);
  return [...new Set([...recent.filter(name => eligible.includes(name)), ...eligible])].slice(0, 3);
}
// A rebuild can scan pasted passages without exposing the most recent
// generated exchange, even where that exchange precedes a pasted passage.
export function protectedVersion(source: Source, rebuilding = false) {
  return rebuilding ? source.turns.findLast(turn => turn.generated || turn.operation || turn.input)?.version : latest(source.turns)?.version;
}
export function eligibleVersions(source: Source, rebuilding = false): string[] {
  const protectedTurn = protectedVersion(source, rebuilding);
  const released = new Set(source.released);
  return source.turns.filter(turn => turn.version !== protectedTurn && (rebuilding || released.has(turn.version))).map(turn => turn.version);
}
export function compatibleBatches(source: Pick<Source, 'turns'>, derived: Derived) {
  const versions = new Set(source.turns.map(turn => turn.version));
  return derived.batches.filter(batch => batch.sources.every(version => versions.has(version)) &&
    (batch.dependencies ?? []).every(version => versions.has(version)));
}
export const memoryEvent = (batch: Batch) => batch.operation ?? JSON.stringify([batch.sources, batch.parts]);
export const memoryAdditions = (batch: Batch) => batch.additions ?? batch.notes.map((text, index) => ({ id: `${batch.operation ?? batch.sources[0]}/${index}`, text }));

export function automaticNotes(source: Pick<Source, 'turns' | 'facts'>, derived: Derived) {
  const facts = new Map<string, MemoryNote>();
  const suppressions = new Set(source.facts.flatMap(fact => [fact.suppresses, fact.suppressesId].filter(Boolean)));
  for (const batch of compatibleBatches(source, derived)) {
    const sources = [...new Set([...batch.sources, ...batch.dependencies ?? []])];
    const event = memoryEvent(batch);
    for (const fact of memoryAdditions(batch)) {
      if (!suppressions.has(fact.id) && !suppressions.has(fact.text)) facts.set(fact.id, { ...fact, sources, event });
    }
    for (const change of batch.changes ?? []) {
      const previous = facts.get(change.target);
      if (!previous || previous.event !== change.previous) continue;
      if (change.text === undefined || suppressions.has(change.text)) facts.delete(change.target);
      else facts.set(change.target, { ...previous, text: change.text, lasting: change.lasting ?? previous.lasting,
        event, sources: [...new Set([...previous.sources, ...sources])] });
    }
  }
  const unique = new Map<string, MemoryNote>();
  for (const fact of facts.values()) if (!unique.has(fact.text) || fact.lasting) unique.set(fact.text, fact);
  return [...unique.values()];
}
export function memoryForPrompt(source: Pick<Source, 'turns' | 'facts'>, derived: Derived) {
  const notes = automaticNotes(source, derived);
  const priority = [...notes.filter(note => note.lasting), ...notes.slice(0, 12), ...notes.toReversed()];
  const chosen = new Set<string>();
  let remaining = 28_000;
  for (const note of priority) {
    const cost = note.text.length + 72;
    if (chosen.has(note.id) || cost > remaining) continue;
    remaining -= cost;
    chosen.add(note.id);
  }
  return { notes: notes.filter(note => chosen.has(note.id)), omitted: chosen.size < notes.length };
}
export const summaryDiscussion = (source: Pick<Source, 'kind' | 'brainstorm'>) => eligiblePlanning(source);
export const summaryUsesBackground = (source: Pick<Source, 'kind' | 'brainstorm' | 'background'>) =>
  Boolean(source.background?.length && summaryDiscussion(source).some(message => /\b(?:background|brief)\b/iu.test(message.text)));
export function currentSummaryRevision(source: Omit<Source, 'id'>, derived: Derived, own?: string, omitFoundation = false) {
  const ownIds = new Set(source.receipts.filter(receipt => receipt.source === own && own && receipt.selection === 'accepted' &&
    receipt.proposal.kind === 'fact' && source.facts.some(fact => fact.id === receipt.object && fact.text === receipt.text))
    .map(receipt => receipt.object));
  const turns = new Set(source.turns.map(turn => turn.version));
  return planningWitness([
    source.turns.slice(-8).map(turn => turn.version),
    summaryDiscussion(source).filter(message => message.id !== own).map(message => [message.id, message.kind, message.text, message.revision, message.anchor,
      message.anchor?.version ? turns.has(message.anchor.version) : null]),
    acceptedPlanning(source).filter(message => message.id !== own).map(message => [message.id, message.revision, message.text, message.coverage]),
    omitFoundation ? undefined : source.foundation, source.partnership, source.facts.filter(fact => !ownIds.has(fact.id)),
    memoryForPrompt(source, derived).notes.map(note => [note.id, note.event, note.text]),
    source.backgroundBrief?.revision, source.background?.map(part => [part.id, part.revision]),
  ]);
}
export function ideaInScope(idea: Idea, source: Source, derived: Derived, revisingTurn?: string) {
  const first = idea.activation?.firstUsed;
  if (first && first !== revisingTurn && !source.turns.some(turn => turn.id === first)) return false;
  const duration = idea.duration ?? (idea.role === 'director' ? 'few-turns' : 'permanent');
  if (duration === 'permanent') return true;
  const start = idea.startsAfter ? source.turns.findIndex(turn => turn.id === idea.startsAfter) : -1;
  if (idea.startsAfter && start === -1) return false;
  const future = source.turns.slice(start + 1);
  if (duration === 'few-turns') {
    const uses = idea.activation?.usedTurns;
    if (uses) return Boolean(revisingTurn && uses.includes(revisingTurn)) || future.filter(turn => uses.includes(turn.id)).length < 3;
    return future.length < 3;
  }
  const scenes = resolveScenes(source, derived);
  if (idea.activation?.scene) {
    const used = idea.activation.usedAt && sceneAt(scenes, idea.activation.usedAt);
    const original = resolveSceneLink(scenes, idea.activation.scene);
    return Boolean(scenes.current && (used?.late ? used : original)?.id === scenes.current.id);
  }
  const futureVersions = new Set(future.map(turn => turn.version));
  return !scenes.ranges.slice(1).some(scene => futureVersions.has(scene.position.version));
}
export function limitedContinuity(source: Source, derived: Derived): boolean {
  const older = source.turns.slice(0, -8);
  if (!older.length) return false;
  const covered = coveredMemory(source, derived);
  return older.some(turn => memoryParts(turn).some(part => !covered.has(part.key)));
}
const exchangeLimit = 18_000;
export function memoryPartOffset(turn: Turn, part: number, field: 'input' | 'prose') {
  return field === 'input' ? part * exchangeLimit : Math.max(0, part * exchangeLimit - turn.input.length);
}
export function memoryParts(turn: Turn) {
  // The concatenated character ranges are disjoint. Preserve the input/prose
  // boundary in each request, including when a long input spans several parts.
  const count = Math.max(1, Math.ceil((turn.input.length + turn.prose.length) / exchangeLimit));
  return Array.from({ length: count }, (_, part) => {
    const start = part * exchangeLimit;
    const end = start + exchangeLimit;
    return { version: turn.version, part, count, key: `${turn.version}/${part}`, mode: turn.mode,
      input: turn.input.slice(start, end), prose: turn.prose.slice(Math.max(0, start - turn.input.length), Math.max(0, end - turn.input.length)) };
  });
}
export function coveredMemory(source: Source, derived: Derived) {
  const turns = new Map(source.turns.map(turn => [turn.version, turn]));
  const coverage = new Set<string>();
  for (const batch of compatibleBatches(source, derived)) {
    if (batch.parts) {
      batch.parts.forEach(({ version, part }) => coverage.add(`${version}/${part}`));
    } else {
      for (const version of batch.sources) {
        const turn = turns.get(version);
        if (turn && turn.prose.length <= 6000 && turn.input.length <= 3500 && (!batch.sceneStarts?.length || batch.dependencies)) coverage.add(`${version}/0`);
      }
    }
  }
  return coverage;
}
export function uniqueTitle(title: string, entries: Entry[], kind: Entry['kind']) {
  const base = title.trim() || 'Untitled story';
  let candidate = base;
  let suffix = 2;
  const used = new Set(entries.filter(entry => entry.kind === kind && !entry.deleted).map(entry => entry.title.toLowerCase()));
  while (used.has(candidate.toLowerCase())) candidate = `${base} ${suffix++}`;
  return candidate;
}

export function replaceUnique(document: string, before: string, replacement: string): string | undefined {
  if (!before) return document ? undefined : replacement;
  const start = document.indexOf(before);
  if (start === -1 || document.indexOf(before, start + 1) !== -1) return undefined;
  return document.slice(0, start) + replacement + document.slice(start + before.length);
}

export function storyIdRemapper() {
  const map = new Map<string, string>();
  return (key: string) => {
    if (!map.has(key)) map.set(key, id());
    return map.get(key)!;
  };
}

export function remapSourceIds(source: Omit<Source, 'id'>, assign = storyIdRemapper()): Omit<Source, 'id'> {
  const optional = (key?: string) => key ? assign(key) : undefined;
  const remapIdea = (idea: Idea) => ({ ...remapIdeaTiming(idea, assign), id: assign(idea.id), proposal: optional(idea.proposal), source: optional(idea.source),
    startsAfter: idea.startsAfter ? assign(idea.startsAfter) : idea.startsAfter });
  const remapIdeaProposal = (item: Extract<Proposal, { kind: 'idea' }>) =>
    ({ ...item, timing: item.timing && { ...item.timing, planId: optional(item.timing.planId) }, id: assign(item.id), target: optional(item.target), beforeRevision: optional(item.beforeRevision),
        basis: item.basis && { scene: remapTimingLink(item.basis.scene, assign)!, end: remapPosition(item.basis.end, assign) }, planRevision: optional(item.planRevision),
        replaces: item.replaces && { id: assign(item.replaces.id), expectedRevision: assign(item.replaces.expectedRevision) } });
  const remapProposal = (item: Proposal) => item.kind === 'idea' ? remapIdeaProposal(item)
    : item.kind === 'background-brief' || item.kind === 'background-supplement' || item.kind === 'background-replace'
      ? remapBackgroundProposal(item, assign) : { ...item, id: assign(item.id) };
  const remapMessage = (message: Message) => ({
    ...message, id: assign(message.id), post: optional(message.post), idea: optional(message.idea), replyTo: optional(message.replyTo),
    turnId: optional(message.turnId),
    operation: undefined,
    revision: message.kind === 'partner' ? optional(message.revision) : undefined,
    planning: message.planning && {
      ...message.planning,
      ...('origin' in message.planning && message.planning.origin && { origin: {
        message: assign(message.planning.origin.message), revision: optional(message.planning.origin.revision),
        proposal: assign(message.planning.origin.proposal),
      } }),
      ...(message.planning.kind === 'setup' && { retryOf: optional(message.planning.retryOf) }),
    },
    topicEvidence: message.topicEvidence?.map(item => ({ ...item,
      from: item.from.map(span => ({ ...span, message: assign(span.message), revision: optional(span.revision) })),
    })),
    characterMentions: message.characterMentions?.map(item => ({
      ...item, from: { ...item.from, message: assign(item.from.message), revision: optional(item.from.revision) },
    })),
    coverage: message.coverage && { ...message.coverage, via: message.coverage.via.map(assign),
      direct: message.coverage.direct.map(span => ({ ...span, message: assign(span.message), revision: optional(span.revision) })) },
    detailReview: message.detailReview && { ...message.detailReview, basis: '', rows: message.detailReview.rows.map(row => ({
      ...row, id: assign(row.id), compare: optional(row.compare),
      from: row.from.map(span => ({ ...span, message: assign(span.message), revision: optional(span.revision) })),
    })) },
    anchor: message.anchor && { ...message.anchor, version: message.anchor.version ? assign(message.anchor.version) : null },
    proposals: message.proposals?.map(remapProposal), undoneIdeas: message.undoneIdeas?.map(remapIdeaProposal),
  });
  return {
    ...source,
    partnership: structuredClone(source.partnership),
    ...remapBackground(source, assign),
    turns: source.turns.map(turn => ({ ...turn, id: assign(turn.id), version: assign(turn.version), discussion: optional(turn.discussion),
      generated: generatedReply(turn) ? true : undefined, operation: undefined })),
    facts: source.facts.map(fact => ({ ...fact, id: assign(fact.id), suppressesId: optional(fact.suppressesId) })),
    directions: source.directions.map(direction => ({ ...direction, id: assign(direction.id), consumed: optional(direction.consumed) })),
    released: source.released.map(assign),
    plannedScenes: source.plannedScenes?.map(plan => remapPlannedScene(plan, assign)),
    plannedSceneLinks: source.plannedSceneLinks?.map(link => remapPlannedSceneLink(link, assign)),
    sceneMarks: source.sceneMarks?.map(mark => remapSceneMark(mark, assign)),
    sceneSummaryEdits: source.sceneSummaryEdits?.map(summary => remapSceneSummary(summary, assign)),
    ideas: source.ideas.map(remapIdea),
    writing: source.writing.map(remapMessage), brainstorm: source.brainstorm.map(remapMessage),
    ...(source.discussionRetirements && { discussionRetirements: {
      messages: source.discussionRetirements.messages.map(assign), posts: source.discussionRetirements.posts.map(assign),
    } }),
    receipts: source.receipts.map(receipt => ({ ...receipt, id: assign(receipt.id), object: optional(receipt.object),
      source: optional(receipt.source), factBefore: receipt.factBefore && { ...receipt.factBefore, id: assign(receipt.factBefore.id), suppressesId: optional(receipt.factBefore.suppressesId) }, reviewFrom: receipt.reviewFrom?.map(span => ({
        ...span, message: assign(span.message), revision: optional(span.revision),
      })), backgroundUndo: receipt.backgroundUndo && {
        ...receipt.backgroundUndo, revision: assign(receipt.backgroundUndo.revision),
        section: receipt.backgroundUndo.section && {
          ...receipt.backgroundUndo.section, id: assign(receipt.backgroundUndo.section.id),
          references: receipt.backgroundUndo.section.references.map(ref => ({ ...ref, id: assign(ref.id), revision: assign(ref.revision) })),
        },
        correction: receipt.backgroundUndo.correction && { ...receipt.backgroundUndo.correction, target: assign(receipt.backgroundUndo.correction.target) },
      }, previous: receipt.previous && remapIdea(receipt.previous), proposal: remapProposal(receipt.proposal) })),
  };
}
