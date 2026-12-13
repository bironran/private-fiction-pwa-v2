import { backgroundBasis, estimatedTokens, newBackgroundPart, sourceBytes, type BackgroundPart } from './background';
import { cardFields, cardImportBytes, literalCardMacros, mapCardText, type CardField, type CharacterCard } from './characterCardImport';
import { authoredOpening, partnershipVoiceProblem, same, type Partnership, type Source } from './domain';

export const cardFoundationLimit = 32_000;
export const cardFoundationPromptLimit = 16_000;
const maxBackgroundParts = 300;
export type CardUse = 'adopt' | 'reference' | 'skip';
export type CardDestination = 'automatic' | 'foundation' | 'background' | 'analyze';
export const cardDestinations = {
  automatic: 'Automatic', foundation: 'Foundation', background: 'Background', analyze: 'Background & analyze',
} satisfies Record<CardDestination, string>;
export type CardSelection = {
  card: CharacterCard;
  filename: string;
  use: CardUse;
  name: string;
  destination: CardDestination;
  usesPlayer: boolean;
  user: string;
  useExisting?: boolean;
  owner?: Partnership['characters'][number]['owner'];
  userOwner?: boolean;
  fields: Partial<Record<CardField, boolean>>;
  lore: number[];
};
type BackgroundText = Pick<BackgroundPart, 'title' | 'text' | 'path'>;
export type CharacterImportPlan = {
  foundation: string;
  background: BackgroundText[];
  opening?: string;
  agreement?: CharacterAgreement;
};
export type CharacterAgreement = Omit<Partnership, 'personality' | 'participation'>;
export const nameKey = (name: string) => name.trim().toLowerCase();

export function characterAgreement(value: Partnership): CharacterAgreement {
  const { personality, participation, ...agreement } = value;
  return agreement;
}

const fieldLabels: Record<CardField, string> = {
  description: 'Starting characterization (adapted from a character card)',
  personality: 'Personality and voice',
  mes_example: 'Voice examples (illustrative exchanges, not events in this story)',
  scenario: 'Suggested starting situation (a possibility, not a story event)',
};

export const supportedCardMacro = /\{\{(?:char|user)\}\}/iu;

export function initialCardSelection(card: CharacterCard, filename: string, player = ''): CardSelection {
  const usesPlayer = [...Object.values(card.fields), ...card.greetings, ...card.lore.flatMap(entry => [entry.label, entry.text])]
    .some(text => /\{\{user\}\}/iu.test(text));
  return {
    card, filename, use: 'adopt', destination: 'automatic', name: card.name, usesPlayer, user: usesPlayer ? player : '',
    fields: { description: true, personality: true, mes_example: true },
    lore: card.lore.flatMap((item, index) => item.enabled ? [index] : []),
  };
}

export function cardMaterial(card: CardSelection, name: string, user: string, previousFoundation = '', existingStory = false) {
  const map = (text: string) => mapCardText(text, name, user);
  const parts: BackgroundText[] = [];
  const path = card.filename.slice(0, 1024);
  const lore = card.lore.slice().sort((a, b) => a - b).map(index => {
    const item = card.card.lore[index];
    const title = `${name} · Lore · ${map(item.label)}`;
    return { title: title.slice(0, 1024), text: `Lore reference — ${title}\n\n${map(item.text)}`, path };
  });
  const mapped = (Object.keys(cardFields) as CardField[]).flatMap(field => {
    const selected = card.fields[field] ?? field === 'scenario';
    return selected && card.card.fields[field].trim() ? [{ field, text: map(card.card.fields[field]) }] : [];
  });
  const heading = `## Characters — ${name}`;
  const describe = (fields: typeof mapped) => fields.map(({ field, text }) => `${fieldLabels[field]}\n${text}`);
  const keepScenario = !existingStory || card.fields.scenario === true;
  const fullFoundation = [heading, ...describe(mapped.filter(({ field }) => field !== 'scenario' || keepScenario))].join('\n\n');
  const tokens = [...mapped, ...lore].reduce((sum, part) => sum + estimatedTokens(part.text), 0);
  const examples = mapped.find(({ field }) => field === 'mes_example')?.text ?? '';
  const crowded = appendFoundation(previousFoundation, fullFoundation).length > cardFoundationPromptLimit;
  const analysisReason = crowded ? 'The profile would extend beyond the Foundation used in requests.'
    : tokens >= 1250 ? 'Extensive selected material.'
    : lore.length >= 2 || lore.some(part => estimatedTokens(part.text) >= 120) ? 'Substantial lore to use as reference.'
    : estimatedTokens(examples) >= 250 || (examples.match(/<START>/giu)?.length ?? 0) >= 4 ? 'Several or substantial voice examples.'
    : undefined;
  const reference = card.use === 'reference';
  const destination = card.destination === 'automatic'
    ? reference ? 'background' : analysisReason ? 'analyze' : 'foundation'
    : reference && card.destination === 'foundation' ? 'background' : card.destination;
  const detail = card.destination === 'automatic' ? reference ? 'Kept as reference.' : analysisReason ?? 'Compact character profile.' : 'Selected in Advanced options.';
  const foundation = reference ? '' : destination === 'foundation' ? fullFoundation :
    `${heading}\n\n${name} is an adopted character. See Background for the starting characterization and voice reference.`;
  if (destination !== 'foundation' && (mapped.length || !reference)) {
    const title = `${reference ? 'Reference character' : 'Adopted character reference'} — ${name}`;
    parts.push({ title, text: [title, ...describe(mapped)].join('\n\n'), path });
  }
  parts.push(...lore);
  return {
    foundation, background: parts, destination, detail, tokens,
    scenarioOmitted: destination === 'foundation' && !keepScenario && mapped.some(({ field }) => field === 'scenario'),
  };
}

export function characterImportMacros(plan: CharacterImportPlan) {
  const macros = [...new Set([
    plan.foundation, ...plan.background.flatMap(part => [part.title, part.text]), plan.opening ?? '',
  ].flatMap(literalCardMacros))];
  return { supported: macros.filter(text => supportedCardMacro.test(text)), other: macros.filter(text => !supportedCardMacro.test(text)) };
}

export const appendFoundation = (previous: string, addition: string) =>
  addition.trim() ? previous ? previous + '\n\n' + addition : addition : previous;

export function importPlanProblem(source: Source | undefined, plan: CharacterImportPlan) {
  if ([plan.foundation, ...plan.background.map(part => part.text), plan.opening ?? '']
    .reduce((size, text) => size + text.length, 0) > cardImportBytes) {
    return 'The review is too large. Select fewer fields or shorter placeholder mappings.';
  }
  if (plan.agreement) {
    const problem = cardAgreementProblem(plan.agreement);
    if (problem) return problem;
  }
  if (plan.foundation.trim() && appendFoundation(source?.foundation ?? '', plan.foundation).length > cardFoundationLimit) {
    return 'The resulting Foundation exceeds 32,000 characters. Shorten the text to append.';
  }
  if (plan.opening !== undefined && (!plan.opening.trim() || plan.opening.length > cardFoundationLimit)) {
    return 'The selected opening needs text within 32,000 characters. Edit it or choose no opening.';
  }
  if (plan.background.length) {
    const original = source?.background ?? [];
    const encoder = new TextEncoder();
    if (plan.background.length + original.length > maxBackgroundParts ||
        plan.background.reduce((bytes, part) => bytes + encoder.encode(part.text).byteLength, sourceBytes(original)) > cardImportBytes) {
      return 'The resulting Background exceeds the import limit of 300 parts or 20 MiB. Select less material or shorten it.';
    }
    if (plan.background.some(part => !part.text.trim())) return 'Each selected Background part needs text. Edit it or deselect it.';
  }
  if (!plan.foundation.trim() && !plan.background.length && !plan.agreement && plan.opening === undefined) return 'Select some material or a setting to save.';
}

export function applyCharacterImport(source: Source, plan: CharacterImportPlan, parts: BackgroundPart[]) {
  const next = { ...source, foundation: appendFoundation(source.foundation, plan.foundation) };
  if (parts.length) next.background = [...(source.background ?? []), ...parts];
  if (plan.agreement) next.partnership = { ...source.partnership, ...plan.agreement };
  if (plan.opening !== undefined) {
    if (source.kind === 'project') next.opening = plan.opening;
    else next.turns = [authoredOpening(plan.opening)];
  }
  return next;
}

export function characterImportParts(plan: CharacterImportPlan) {
  return plan.background.map(part => newBackgroundPart(part.title, part.text, 'file', part.path));
}

export function characterImportStale(original: Source, current: Source, plan: CharacterImportPlan) {
  return current.id !== original.id || current.kind !== original.kind ||
    (Boolean(plan.foundation.trim()) && current.foundation !== original.foundation) ||
    (plan.background.length > 0 && !same(backgroundBasis(current).parts, backgroundBasis(original).parts)) ||
    (plan.opening !== undefined && current.opening !== original.opening) ||
    (plan.agreement !== undefined && !same(characterAgreement(current.partnership), characterAgreement(original.partnership)));
}

export function characterRoster(cards: CardSelection[], base: Partnership['characters']) {
  const original = new Map(base.map(person => [nameKey(person.name), person]));
  const names = new Map(base.map(person => [nameKey(person.name), person.name]));
  const characters = new Map(original);
  const claims = new Map<string, Partnership['characters'][number]['owner']>();
  const included = new Set<string>();
  let error = '';
  const validName = (name: string) => name.length > 0 && name.length <= 120 && !/[\r\n]|\{\{|<(?:char|user|bot)>/iu.test(name);
  function claim(name: string, owner: Partnership['characters'][number]['owner']) {
    const key = nameKey(name);
    if (claims.has(key) && claims.get(key) !== owner) error ||= `Choose one owner for ${name} in Advanced options.`;
    claims.set(key, owner);
    characters.set(key, { name, owner });
  }
  const canonical = cards.map(selection => {
    if (selection.use === 'skip') return undefined;
    const entered = selection.name.trim();
    const key = nameKey(entered);
    const match = original.get(key)?.name;
    const name = selection.useExisting && match ? match : entered;
    if (!validName(entered)) error ||= 'Choose a story name of 1–120 characters without placeholder syntax.';
    if (match && !selection.useExisting) error ||= 'Choose the existing name, rename the card, or skip it.';
    if (included.has(key)) error ||= `More than one card uses “${name}”. Rename or skip a card.`;
    included.add(key);
    names.set(key, match ?? name);
    return { match, name };
  });
  const resolved = canonical.map((person, index) => {
    if (!person) return undefined;
    const selection = cards[index];
    const input = selection.usesPlayer ? selection.user.trim() : '';
    if (input && !validName(input)) error ||= 'Choose a player name of 1–120 characters without placeholder syntax.';
    const key = nameKey(input);
    const user = names.get(key) ?? input;
    if (user && !names.has(key)) names.set(key, user);
    if (selection.use === 'adopt') {
      const owner = selection.owner ?? original.get(nameKey(person.name))?.owner ?? 'coauthor';
      const userOwner = original.get(key)?.owner;
      claim(person.name, owner);
      if (user && (selection.userOwner ?? !userOwner)) claim(user, 'author');
    }
    return { ...person, user };
  });
  return { characters: [...characters.values()], resolved, error };
}

export function cardAgreementProblem(value: CharacterAgreement) {
  if (value.characters.length > 250) return 'The story can have up to 250 assigned characters.';
  const names = value.characters.map(person => nameKey(person.name));
  if (names.some((key, index) => !key || value.characters[index].name.length > 120) || new Set(names).size !== names.length) {
    return 'Review the saved character names in POV & agency before changing the agreement.';
  }
  return partnershipVoiceProblem(value);
}
