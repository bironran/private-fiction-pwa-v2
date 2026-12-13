import { mapCardText } from './characterCardImport';
import { supportedCardMacro, type CardSelection } from './characterCardPlan';
import { partnershipVoiceProblem, type Partnership } from './domain';

type Evidence = { person: 'first' | 'third'; tense: 'past' | 'present'; addressesPlayer: boolean };
type Identity = { name: string; user: string };

const past = /^(?:waited|looked|turned|placed|took|rang|tapped|stepped|walked|studied|moved|smiled|asked|opened|closed)\b/i;
const present = /^(?:waits?|looks?|turns?|places?|takes?|sets?|rings?|taps?|steps?|walks?|study|studies|moves?|smiles?|asks?|opens?|closes?)\b/i;

// Only use recognizable action clauses outside quoted speech. A speaker label alone
// does not distinguish dialogue from narration. Labeled examples need marked action.
function proseEvidence(text: string, identity: Identity) {
  const prose = text.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^'\n]+'(?!\w)/gu, ' ');
  const result: (Evidence & { role: 'card' | 'player' })[] = [];
  for (const line of prose.split(/\r?\n/u)) {
    const labeled = [identity.name, identity.user].find(name => name && line.trimStart().startsWith(name + ':'));
    const action = labeled ? [...line.matchAll(/\*([^*]+)\*/g)].map(match => match[1]).join('\n') : line;
    for (const clause of action.split(/[.!?\n]+/u)) {
      const trimmed = clause.trim().replace(/^\*+\s*/u, '');
      const first = /^I\s+/i.exec(trimmed);
      const names = [identity.name, identity.user, 'he', 'she', 'they'];
      const subject = names.find(name => name && trimmed.toLowerCase().startsWith(name.toLowerCase() + ' '));
      if (!first && !subject) continue;
      const predicate = trimmed.slice(first?.[0].length ?? subject!.length).trimStart();
      const tense = past.test(predicate) ? 'past' : present.test(predicate) ? 'present' : undefined;
      if (tense) result.push({
        person: first ? 'first' : 'third', tense,
        role: identity.user && (first ? labeled === identity.user : subject === identity.user) ? 'player' : 'card',
        addressesPlayer: Boolean(identity.user && first && /\byou(?:r|rs)?\b/iu.test(predicate)),
      });
    }
  }
  return result;
}

export function openingEvidence(text: string, identity: Identity) {
  const evidence = proseEvidence(text, identity);
  return { person: consistent(evidence.map(item => item.person)), tense: consistent(evidence.map(item => item.tense)) };
}

function consistent<T>(values: T[]) {
  return values.length && values.every(value => value === values[0]) ? values[0] : undefined;
}

export function suggestCardAgreement(base: Partnership, cards: CardSelection[], identities: (Identity | undefined)[],
  opening?: { i: number; text: string }) {
  const evidence = cards.flatMap((card, i) => {
    const identity = identities[i];
    if (card.use !== 'adopt' || !identity) return [];
    const map = (text: string) => mapCardText(text, identity.name, identity.user);
    const greetings = opening?.i === i ? [opening.text] : card.card.greetings;
    const examples = card.fields.mes_example ? [card.card.fields.mes_example] : [];
    const prose = [...greetings, ...examples].flatMap(text => proseEvidence(map(text), identity));
    const cues = (['description', 'personality', 'scenario'] as const).filter(field => card.fields[field] === true)
      .map(field => card.card.fields[field]).join('\n');
    const player = base.characters.find(person => person.name === identity.user && person.owner === 'author')?.name;
    const owner = base.characters.find(person => person.name === identity.name)?.owner;
    return [{ identity, owner, player, prose, cues }];
  });
  const prose = evidence.flatMap(item => item.prose);
  const person = consistent(prose.map(item => item.person));
  const tense = consistent(prose.map(item => item.tense));
  const [single] = evidence.length === 1 ? evidence : [];
  const authors = base.characters.filter(character => character.owner === 'author');
  let voice: Partial<Partnership> = {};
  let voiceReason = '';
  const shared = /\b(?:both (?:writers|authors)|you and the coauthor) (?:write|narrate) from (?:the same |the )?(?:\{\{user\}\}|player(?: character)?)['’]s (?:first.person )?(?:viewpoint|perspective|pov)\b/iu;
  if (single?.player && shared.test(single.cues) && person !== 'third') {
    voice = { voice: 'shared-first', authorViewpoint: single.player, fixedViewpoint: undefined };
    voiceReason = 'Explicit shared viewpoint';
  } else if (person === 'third') {
    voice = { voice: 'third', fixedViewpoint: undefined, authorViewpoint: undefined };
    voiceReason = 'Third-person action prose';
  } else if (person === 'first') {
    const hasAuthor = evidence.some(item => item.prose.some(clause => clause.role === 'player' ? Boolean(item.player) : item.owner === 'author'));
    const hasCoauthor = evidence.some(item => item.owner === 'coauthor' && item.prose.some(clause => clause.role === 'card'));
    if (hasAuthor && hasCoauthor) {
      voice = { voice: 'alternating', fixedViewpoint: undefined, authorViewpoint: undefined };
      voiceReason = 'First-person action by both roles';
    } else if (single?.owner === 'coauthor' && hasCoauthor) {
      if (single.player && authors.length === 1 && prose.some(clause => clause.addressesPlayer)) {
        voice = { voice: 'alternating-first-second', authorViewpoint: single.player, fixedViewpoint: undefined };
        voiceReason = 'First-person action addressing the mapped player as “you”';
      } else if (!prose.some(clause => clause.addressesPlayer)) {
        voice = { voice: 'alternating-fixed', fixedViewpoint: single.identity.name, authorViewpoint: undefined };
        voiceReason = 'First-person action by the card character';
      }
    }
  }
  if (partnershipVoiceProblem({ ...base, ...voice })) { voice = {}; voiceReason = ''; }
  const minimal = evidence.some(({ cues, player }) => player && /\b(?:never|do not|don't) (?:write|decide|control) [^.\n!?]{0,100}(?:\{\{user\}\}|(?:the )?player\b)/iu.test(cues));
  const limited = evidence.some(({ cues }) => /\b(?:limit narration to|narrate only) what (?:the )?(?:viewpoint|focal) character (?:knows|can know|can perceive)\b/iu.test(cues));
  const changes = {
    ...voice,
    ...(tense && { tense }),
    ...(minimal && { agency: 'minimal' as const }),
    ...(limited && { limited: true }),
  };
  const reasons = [
    voiceReason, tense && `${tense === 'past' ? 'Past' : 'Present'}-tense action prose`,
    minimal && 'Explicit player-control restriction', limited && 'Explicit viewpoint knowledge limit',
  ].filter((reason): reason is string => typeof reason === 'string' && !!reason);
  return { changes, reasons };
}

export function clearCardOpening(cards: CardSelection[], identities: (Identity | undefined)[], originalOpening?: string) {
  if (originalOpening) return;
  const candidates = cards.flatMap((card, i) => {
    const identity = identities[i];
    const primary = card.card.greetings[0]?.trim();
    if (card.use !== 'adopt' || !identity || !primary) return [];
    const mapped = mapCardText(primary, identity.name, identity.user);
    return supportedCardMacro.test(mapped) ? [] : [`${i}/0`];
  });
  if (candidates.length === 1) return candidates[0];
}
