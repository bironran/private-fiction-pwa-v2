import { eligiblePlanning, uncoveredPlanning } from './planning';
import { currentSummaryRevision, defaultParticipation, same, storyVoices, type Derived, type Settings, type Source } from './domain';

export const storySetupRevision = 1;
export const showStorySetup = (settings: Settings) => (settings.newStorySetupDismissedRevision ?? 0) < storySetupRevision;

export const meaningfulDiscussion = (message: Source['brainstorm'][number]) =>
  (message.kind === 'author' || message.kind === 'partner' || message.kind === 'imported') && Boolean(message.text.trim());

export function discussionSummary(source: Source, derived: Derived, busy: boolean, failed: boolean) {
  const accepted = source.writing.filter(message => message.kind === 'summary');
  const ids = new Set(accepted.map(message => message.id));
  const anchor = source.brainstorm.findLastIndex(message => ids.has(message.id));
  const count = eligiblePlanning(source).filter(meaningfulDiscussion).length;
  const uncovered = uncoveredPlanning(source).filter(meaningfulDiscussion);
  const newer = anchor < 0 ? count > 0 : uncovered.some(row => source.brainstorm.indexOf(row) > anchor);
  const candidate = derived.summary && !ids.has(derived.summary.id) ? derived.summary : undefined;
  const current = !!candidate && candidate.revision === currentSummaryRevision(source, derived, candidate.id);
  const canSummarize = count > 0 && !busy && !current && (newer || !!candidate || failed);
  const warning = !newer && uncovered.length && accepted.some(row => row.coverage?.missing) ? 'Earlier discussion falls outside the accepted coverage.' : newer ? !accepted.length ? 'Discussion details may not transfer.' :
    anchor === -1 ? 'Some discussion may fall outside the accepted summaries.' :
      'Newer discussion details may not transfer.' : undefined;
  const label = busy ? 'Summarizing…' : failed ? 'Summary unavailable · retry' :
    current ? 'Summary awaiting review' : candidate ? 'Earlier candidate · update before accepting' :
      newer ? !accepted.length ? 'Discussion not summarized' : anchor === -1 ? 'Earlier accepted summary' : 'New discussion since summary' :
        accepted.length ? 'Discussion summarized · Accepted' : 'Nothing to summarize yet';
  return { accepted, count, candidate, current, canSummarize, warning, label, uncovered };
}

export type StoryCopySelection = { ideas: boolean; summaries: boolean; opening: boolean; background?: boolean; narrativeStyle?: boolean };
function reviewedGeneratorMaterial(source: Source, options: StoryCopySelection) {
  return [source.id, source.kind, source.foundation, source.partnership, source.facts, source.turns, source.directions,
    options.opening && source.opening, options.ideas && source.ideas,
    options.narrativeStyle !== false && source.narrativeStyle,
    options.background !== false && source.background, options.background !== false && source.backgroundBrief,
    options.summaries && source.writing.filter(message => message.kind === 'summary')];
}
export function sameReviewedGeneratorMaterial(current: Source, reviewed: Source, options: StoryCopySelection) {
  if (current === reviewed) return true;
  const before = reviewedGeneratorMaterial(reviewed, options);
  return reviewedGeneratorMaterial(current, options).every((value, index) => Object.is(value, before[index]) || same(value, before[index]));
}

export function agreementStatus(source: Source) {
  const { voice, tense, agency, characters, limited, fixedViewpoint, authorViewpoint, selectedViewpoint } = source.partnership;
  if (voice === 'third' && (!tense || tense === 'text') && agency === 'minimal' && !limited && !characters.length &&
      !fixedViewpoint && !authorViewpoint && !selectedViewpoint) return 'Using defaults · Third person · Minimal agency';
  return [storyVoices[voice as keyof typeof storyVoices] ?? voice, tense === 'past' ? 'Past tense' : tense === 'present' ? 'Present tense' : '',
    `${agency[0].toUpperCase()}${agency.slice(1)} agency`, limited ? 'Limited POV' : '', authorViewpoint || selectedViewpoint || fixedViewpoint,
    characters.length ? characters.map(({ name, owner }) => `${name} · ${owner === 'author' ? 'You' : 'Coauthor'}`).join(', ') : ''].filter(Boolean).join(' · ');
}

export function coauthorStatus(source: Source) {
  const { personality, participation = defaultParticipation } = source.partnership;
  return [personality.definitions[personality.active]?.name ?? personality.active,
    `${participation.conversation} conversation`, `${participation.ideas} ideas`].join(' · ');
}

export function materialStatus(source: Source, field: 'foundation' | 'opening', draft: string) {
  const text = source[field].trim();
  const pending = source.brainstorm.some(message => message.proposals?.some(proposal =>
    proposal.kind === field && !source.receipts.some(receipt => receipt.id === proposal.id)));
  return [text ? `Saved · ${text.split(/\s+/u).length.toLocaleString()} words` : 'Empty',
    pending ? 'Proposal pending' : '', same(draft, source[field]) ? '' : 'Unsaved edits'].filter(Boolean).join(' · ');
}
