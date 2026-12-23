import { requestTokens } from './background';
import { generatedReply, latest, oneTurnDirection, type Derived, type Drafts, type Settings, type Source, type Workspace } from './domain';
import { projectActivations } from './ideaTiming';
import { projectSuggestionRequest } from './planning';
import { packet, type EditorialRequest } from './prompts';
import { backgroundInputBudget, resolveModel, wire } from './provider';
import { turnDiscussion } from './turnRevision';

const categories = {
  'Writing agreement': ['narrativeAgreement', 'authorViewpoint', 'writingInstructions'],
  'Foundation and background': ['foundation', 'background', 'backgroundBrief'],
  'Facts and memory': ['memory', 'corrections', 'recoverableLegacyMaterial'],
  'Recent narrative': ['recent'],
  'Coauthor discussion': ['recentCreativeDiscussion', 'writingDiscussion', 'workingDiscussion', 'acceptedSummaries', 'currentDiscussion', 'currentAuthor', 'optionalCreativeObservation'],
  'Active ideas': ['activeIdeas'],
  'Director instructions': ['directorInstructions'],
  'Next-reply guidance': ['nextReply'],
  'Current contribution': ['currentAuthorContribution'],
  'Current revision': ['revision', 'authorReviewedDirections', 'keepTheseExactWords', 'attachedProposal'],
} as const;

export function previewRequest({ source, derived, drafts, settings, workspace, observation, viewpoint, privateRevision, allowConditionAuto }: {
  source: Source; derived: Derived; drafts: Drafts; settings: Settings;
  workspace?: Workspace; observation?: string; viewpoint: string; privateRevision?: boolean; allowConditionAuto?: boolean;
}) {
  const target = latest(source.turns);
  const task: 'narrative' | 'discuss' | 'brainstorm' = workspace === 'writing' ? 'discuss' : workspace === 'brainstorm' || source.kind === 'project' ? 'brainstorm' : 'narrative';
  let revision: EditorialRequest | undefined;
  let input: Drafts['retry'];
  let scoped = source;
  if (task === 'narrative') {
    if (drafts.revising && target) {
      if (privateRevision || !generatedReply(target) || (drafts.revision?.text && drafts.revision.version !== target.version)) return undefined;
      const related = turnDiscussion(source, target);
      scoped = { ...source, turns: source.turns.slice(0, -1),
        writing: source.writing.filter(message => message.id === target.discussion || !related.has(message.id)) };
      input = { operation: '', input: target.input, mode: target.mode, pov: target.pov, discussion: target.discussion, replace: target.version };
      revision = { action: 'edit', instructions: drafts.revision?.text.trim() ?? '', previousReply: target.prose };
    } else {
      const projection = projectActivations(source, derived, allowConditionAuto);
      const combined = drafts.writing.trim();
      input = { operation: '', input: drafts.story.trim(), mode: drafts.mode, pov: viewpoint, discussion: combined ? 'preview' : undefined };
      const next = oneTurnDirection(combined);
      scoped = { ...source, ideas: projection.ideas,
        directions: next ? [...source.directions, { id: 'preview', text: next }] : source.directions,
        writing: combined ? [...source.writing, { id: 'preview', kind: 'author', text: combined, at: 0 }] : source.writing };
    }
  }
  const author = task === 'discuss' ? drafts.writing.trim() : task === 'brainstorm' ? drafts.brainstorm.trim() : '';
  try {
    const model = resolveModel(settings, task);
    const built = packet(task, scoped, derived, input, author ? { id: 'preview', kind: 'author', text: author, at: 0, planning: task === 'brainstorm' && author === projectSuggestionRequest ? { kind: 'ordinary' } : undefined } : undefined, undefined, {
      revision, revisionTurn: revision && target?.id, observation: revision ? undefined : observation, currentViewpoint: viewpoint,
      systemPromptVersion: settings.systemPromptVersion, model, backgroundBudget: backgroundInputBudget(model, task),
    });
    const data = JSON.parse(built.messages[1].content);
    const rows = Object.entries(categories).map(([label, keys]) => ({
      label, tokens: keys.reduce((total, key) => {
        const value = data[key];
        return total + (!value || (Array.isArray(value) && !value.length) ? 0 : requestTokens(JSON.stringify(value)));
      }, 0),
    }));
    return { task, rows, estimatedTokens: requestTokens(JSON.stringify(wire(model, task, built.messages))), omitted: built.omitted };
  } catch {
    return undefined;
  }
}
