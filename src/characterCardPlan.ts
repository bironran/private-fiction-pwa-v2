import { backgroundBasis, newBackgroundPart, sourceBytes, type BackgroundPart } from './background';
import { cardFields, cardImportBytes, mapCardText, type CardField, type CharacterCard } from './characterCardImport';
import { authoredOpening, partnershipVoiceProblem, same, type Partnership, type Source } from './domain';

export const cardFoundationLimit = 32_000;
export const cardFoundationPromptLimit = 16_000;
const maxBackgroundParts = 300;
export type CardUse = 'adopt' | 'reference' | 'skip';
export type CardSelection = {
  card: CharacterCard;
  filename: string;
  use: CardUse;
  name: string;
  alias: string;
  user?: string;
  useExisting?: boolean;
  owner?: Partnership['characters'][number]['owner'];
  userOwner: boolean;
  fields: Record<CardField, boolean>;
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

export function initialCardSelection(card: CharacterCard, filename: string, source: Source | undefined, reference: boolean): CardSelection {
  return { card, filename, use: reference ? 'reference' : 'adopt', name: card.name, alias: card.nickname ?? '',
    userOwner: false, fields: { description: true, personality: true, mes_example: true, scenario: !source }, lore: [] };
}

export function cardMaterial(card: CardSelection, name: string, user: string) {
  const map = (text: string) => mapCardText(text, card.alias.trim() || name, user);
  const sections = (Object.keys(cardFields) as CardField[]).flatMap(field =>
    card.fields[field] && card.card.fields[field].trim() ? [`${fieldLabels[field]}\n${map(card.card.fields[field])}`] : []);
  const head = card.use === 'adopt' ? `## Characters — ${name}` : `Reference character — ${name}`;
  const text = [head, ...sections].join('\n\n');
  const path = card.filename.slice(0, 1024);
  const background: BackgroundText[] = [];
  if (card.use === 'reference' && sections.length) background.push({ title: head, text, path });
  // Keep one ordinary background part per selected entry in the original order.
  for (const index of card.lore.slice().sort((a, b) => a - b)) {
    const item = card.card.lore[index];
    const title = `${name} · Lore · ${item.label}`;
    background.push({ title: title.slice(0, 1024), text: `Lore reference — ${name} · ${item.label}\n\n${map(item.text)}`, path });
  }
  return { foundation: card.use === 'adopt' ? text : '', background, map };
}

export const appendFoundation = (previous: string, addition: string) =>
  addition.trim() ? previous ? previous + '\n\n' + addition : addition : previous;

export function importPlanProblem(source: Source | undefined, plan: CharacterImportPlan) {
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

export function characterRoster(cards: CardSelection[], base: Partnership['characters'], yourName: string) {
  const names = new Map(base.map(person => [nameKey(person.name), person.name]));
  const characters = base.slice();
  const claims = new Map<string, Partnership['characters'][number]['owner']>();
  let error = '';
  function claim(name: string, owner: Partnership['characters'][number]['owner']) {
    const key = nameKey(name);
    if (claims.has(key) && claims.get(key) !== owner) error = `Choose one owner for ${name}.`;
    claims.set(key, owner);
    const position = characters.findIndex(character => nameKey(character.name) === key);
    if (position < 0) characters.push({ name, owner });
    else if (characters[position].owner !== owner) characters[position] = { ...characters[position], owner };
  }
  if (yourName) {
    names.set(nameKey(yourName), yourName);
    claim(yourName, 'author');
  }
  const canonical = cards.map(selection => {
    if (selection.use === 'skip') return undefined;
    const entered = selection.name.trim();
    const key = nameKey(entered);
    const match = names.get(key);
    const name = selection.useExisting && match ? match : entered;
    if (!entered || entered.length > 120) error ||= 'Choose a story name of 1–120 characters for each included card.';
    if (selection.alias.trim().length > 120) error ||= 'Choose a character alias of 120 characters or fewer.';
    if (match && !selection.useExisting) error ||= 'Choose the existing name, rename the card, or skip it.';
    if (!match) names.set(key, name);
    return { match, name };
  });
  const resolved = canonical.map((person, index) => {
    if (!person) return undefined;
    const selection = cards[index];
    const input = (selection.user ?? yourName).trim();
    const user = names.get(nameKey(input)) ?? input;
    if (selection.use === 'adopt' && selection.owner && person.name) claim(person.name, selection.owner);
    if (selection.use === 'adopt' && selection.userOwner && user && nameKey(input) !== 'your character') claim(user, 'author');
    return { ...person, user };
  });
  return { characters, resolved, error };
}

export function cardAgreementProblem(value: CharacterAgreement) {
  if (value.characters.length > 250) return 'The story can have up to 250 assigned characters.';
  const names = value.characters.map(person => nameKey(person.name));
  if (names.some((key, index) => !key || value.characters[index].name.length > 120) || new Set(names).size !== names.length) {
    return 'Review the saved character names in POV & agency before changing the agreement.';
  }
  return partnershipVoiceProblem(value);
}
