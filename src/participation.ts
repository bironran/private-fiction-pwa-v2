import { defaultParticipation, ideaScopes, type IdeaType, type Message, type Source } from './domain';

export const importanceLabels = ['none', 'trivial', 'worthwhile', 'interesting', 'important', 'critical'] as const;
export type Importance = typeof importanceLabels[number];
export const importanceRank = (importance: Importance) => importanceLabels.indexOf(importance);
export type Threshold = Exclude<Importance, 'none' | 'trivial'>;
export type IdeaScope = typeof ideaScopes[IdeaType];
export const scopeNames = ['small', 'medium', 'large'] as const;
export const thresholdWording: Record<Threshold, string> = {
  critical: 'only critical contributions', important: 'only important or critical contributions',
  interesting: 'interesting, important or critical contributions', worthwhile: 'worthwhile or more valuable contributions',
};
export type PostGate = {
  revision: 'r02.1';
  threshold: Threshold;
  solicitation: { conversation: boolean; ideas: boolean };
  opportunities: Record<IdeaScope | 'global', Threshold>;
  anchor: { index: number; version: string | null } | undefined;
  ideaFreeTurns: number;
};
export type ReplyAdmission = ReturnType<typeof routeReply>;

export function routeReply(reply: string, returned: unknown, gate: PostGate) {
  const normalized = typeof returned === 'string' ? returned.trim().toLowerCase() : '';
  const label = importanceLabels.find(value => value === normalized);
  const importance = label ?? 'interesting';
  const provenance = label ? (returned === label ? 'supplied' : 'normalized')
    : returned == null || (typeof returned === 'string' && !normalized) ? 'defaulted/missing' : 'defaulted/invalid';
  const route = !reply.trim() ? 'quiet' : gate.solicitation.conversation || gate.solicitation.ideas ? 'visible'
    : importance === 'none' || importance === 'trivial' ? 'discarded'
    : importanceRank(importance) >= importanceRank(gate.threshold) ? 'visible' : 'unshown';
  return { importance, label, provenance, route } as const;
}

export function classifyIdea(value: unknown) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const type = Object.hasOwn(ideaScopes, normalized) ? normalized as IdeaType : undefined;
  return { type, scope: type ? ideaScopes[type] : 'unclassified',
    provenance: type ? (type === value ? 'supplied' : 'normalized')
      : value == null || (typeof value === 'string' && !normalized) ? 'missing' : 'invalid' } as const;
}

// Only the linked author message of a combined submission can request the bypass.
// Let the model respond to ambiguous material under the ordinary automatic gate.
function solicitationFor(author?: Message) {
  const text = (author?.kind === 'author' ? author.text : '').replace(/^[ \t]*>[^\n]*/gm, ' ')
    .replace(/"[^"]*"|“[^”]*”/g, ' ')
    .replace(/‘(?:[^’\n]|’(?=\p{L}))*’(?!\p{L})|(?<!\p{L})'(?:[^'\n]|'(?=\p{L}))*'(?!\p{L})/gu, ' ');
  const addressed = /^(?:can|could|would|will) you\s+(?:please[\s,]+)?/i;
  const asksFor = /^(?:i(?:['’]d| would) (?:like|love)(?: to hear| to know)?|i(?:['’]m| am) curious(?: to hear)?|(?:can|could|may) (?:i|we) (?:get|have|hear))\s+/i;
  const ideaNoun = /\b(?:ideas?|options?|suggestions?|possibilities|alternatives|ways?|twists?|complications?|director instructions?)\b/i;
  const feedbackRequest = /^(?:tell (?:me|us)|let (?:me|us) know|weigh in|help me understand|talk me through|any thoughts|thoughts (?:on|about)|what do you think|what you think|what are your thoughts)\b/i;
  const feedbackQuestion = /^(?:thoughts|what|why|how|when|where|which|who|should|is|does|did|(?:could|would) (?:it|that|this)|do you (?:think|see|remember|prefer|agree|buy)|prefer|agree|rather|explain)\b/i;
  let ideas = false;
  let conversation = false;
  for (const line of text.split(/(?<=[.!?])\s+|\n+/)) {
    const sentence = line.trim().replace(/^(?:(?:also|please|and)[\s,]+)*/i, '');
    const request = sentence.replace(addressed, '').replace(asksFor, '');
    const question = sentence.endsWith('?');
    ideas ||= /^(?:(?:suggest|pitch|propose|recommend)\b(?!\s+to\b)|(?:help me |(?:can|could) we )?brainstorm\b|come up with\b)/i.test(request) ||
      (question && addressed.test(sentence) && /^think of (?:a|an|any|some|another|one|two)\b/i.test(request)) ||
      (ideaNoun.test(request) && (/^(?:any|give (?:me|us)|(?:offer|share) (?:me|us|a|an|some|your|one|two|three|another|more|ideas?|options?|suggestions?|alternatives|\d+))\b/i.test(request) ||
        (asksFor.test(sentence) && /^(?:a|an|some|your|one|two|three|another|more|ideas?|options?|suggestions?|alternatives|\d+)\b/i.test(request)) ||
        (question && /^(?:what|which|do you have)\b/i.test(request))));
    conversation ||= feedbackRequest.test(request) ||
      /^(?:(?:give (?:me|us)|share|offer)\s+)?your (?:honest |quick |initial )?(?:take|thoughts|opinion|feedback|read|reaction|perspective)\b/i.test(request) ||
      (question && feedbackQuestion.test(request));
  }
  return { conversation, ideas };
}

const ladder: Threshold[] = ['critical', 'important', 'interesting', 'worthwhile'];
const conversationRhythm = { quiet: [0, 2, 10, 2], natural: [1, 1, 6, 3], chatty: [2, 1, 3, 3] } as const;
const ideaRhythm = { selective: [1, 2, 10, 3], natural: [1, 1, 6, 3], inventive: [2, 1, 3, 3] } as const;

export function postGate(source: Source, now: number, author?: Message): PostGate {
  const preferences = source.partnership.participation ?? defaultParticipation;
  const turns = new Map<string | null, { index: number; forward: number }>([[null, { index: -1, forward: 0 }]]);
  let forward = 0;
  source.turns.forEach((turn, index) => {
    if (index < source.turns.length - 1 && (turn.generated || turn.operation)) forward++;
    turns.set(turn.version, { index, forward });
  });
  type Exposure = { at: number; forward: number };
  let conversation: (Exposure & { index: number; version: string | null }) | undefined;
  const ideas = new Map<string, Exposure & { scope: IdeaScope | 'unclassified'; target?: string }>();
  const linkedIdeas = new Set<string>();
  for (let index = source.writing.length - 1; index >= 0; index--) {
    const message = source.writing[index];
    const version = message.post ?? message.anchor?.version;
    const turn = version === undefined ? undefined : turns.get(version);
    if (version !== undefined && !turn) continue;
    if (message.kind === 'author' && message.idea && linkedIdeas.size < 24) linkedIdeas.add(message.idea);
    if (message.kind !== 'partner') continue;
    if (!conversation && message.text.trim() && turn && version !== undefined) conversation = { ...turn, at: message.at, version };
    for (const proposal of (message.proposals ?? []).toReversed()) {
      if (ideas.size >= 16 || ideas.has(proposal.id) || proposal.kind !== 'idea' || proposal.state === 'done') continue;
      ideas.set(proposal.id, { scope: classifyIdea(proposal.ideaType).scope, at: message.at, forward: turn?.forward ?? forward, target: proposal.target });
    }
    if (conversation && ideas.size >= 16) break;
  }

  function receptiveness(rhythm: readonly [number, number, number, number], exposure?: Exposure, freshCredit = 2) {
    const [base, turnsPerStep, minutes, ceiling] = rhythm;
    if (!exposure) return Math.min(ceiling, base + freshCredit + Math.floor(forward / turnsPerStep));
    const replenished = Math.floor(Math.max(0, forward - exposure.forward) / turnsPerStep);
    const timeStep = now - exposure.at >= minutes * 60_000 ? 1 : 0;
    return Math.min(ceiling, base + replenished + timeStep);
  }

  const rhythm = ideaRhythm[preferences.ideas];
  const exposures = [...ideas.values()];
  const global = receptiveness(rhythm, exposures[0], 1);
  const receipts = new Map(source.receipts.filter(receipt => ideas.has(receipt.id)).map(receipt => [receipt.id, receipt]));
  const interestByScope = { small: 0, medium: 0, large: 0 };
  for (const [id, idea] of ideas) {
    if (idea.scope === 'unclassified') continue;
    const receipt = receipts.get(id);
    const discussed = linkedIdeas.delete(receipt?.object ?? idea.target ?? '');
    if (receipt?.selection === 'accepted' || discussed) interestByScope[idea.scope]++;
    else if (receipt?.selection === 'rejected') interestByScope[idea.scope]--;
  }
  const opportunity = (scope: IdeaScope) => {
    const signal = interestByScope[scope];
    const interest = signal >= 2 ? 1 : signal <= -2 ? -1 : 0;
    const own = receptiveness(rhythm, exposures.find(idea => idea.scope === scope), scope === 'small' ? 2 : 1);
    const ceiling = Math.min(3, global + (scope === 'small' ? 2 : 1));
    return ladder[Math.max(0, Math.min(ceiling, own + interest))];
  };
  return {
    revision: 'r02.1',
    threshold: ladder[receptiveness(conversationRhythm[preferences.conversation], conversation)],
    solicitation: solicitationFor(author),
    opportunities: { global: ladder[global], small: opportunity('small'), medium: opportunity('medium'), large: opportunity('large') },
    anchor: conversation && { index: conversation.index, version: conversation.version },
    ideaFreeTurns: exposures[0] ? Math.max(0, forward - exposures[0].forward) : forward,
  };
}
