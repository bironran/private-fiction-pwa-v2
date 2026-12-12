import { updateCRC32 } from './crc32';

const mib = 1024 * 1024;
export const cardImportBytes = 20 * mib;
export const cardFilesLimit = 32;
const jsonLimit = 2 * mib;
const base64Limit = 4 * Math.ceil(jsonLimit / 3);
const utf8 = new TextDecoder('utf-8', { fatal: true });
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

export const cardFields = {
  description: 'Description',
  personality: 'Personality',
  mes_example: 'Voice examples',
  scenario: 'Scenario',
} as const;
export type CardField = keyof typeof cardFields;
export type CardLore = { label: string; text: string; enabled: boolean };
export type CharacterCard = {
  name: string;
  version: 1 | 2 | 3;
  nickname?: string;
  fields: Record<CardField, string>;
  greetings: string[];
  lore: CardLore[];
  metadata: { label: string; text: string }[];
  warnings: string[];
};
export type CardRead = { filename: string } & ({ card: CharacterCard } | { error: string });

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const isText = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());
const message = (error: unknown) => error instanceof Error ? error.message : 'The file could not be read.';

function json(bytes: Uint8Array): unknown {
  if (bytes.length > jsonLimit) throw new Error('Card JSON exceeds the 2 MiB limit.');
  let text: string;
  try { text = utf8.decode(bytes); } catch { throw new Error('Card JSON must be readable UTF-8.'); }
  try { return JSON.parse(text); } catch { throw new Error('Choose a character card in PNG or valid JSON format.'); }
}

function normalize(input: unknown, language: string): CharacterCard {
  const wrapper = record(input);
  if (!wrapper) throw new Error('Choose a JSON object containing one character card.');
  let version: CharacterCard['version'] = 1;
  let data = wrapper;
  const warnings: string[] = [];
  if (Object.hasOwn(wrapper, 'spec') || Object.hasOwn(wrapper, 'spec_version')) {
    if (wrapper.spec === 'chara_card_v2') version = 2;
    else if (wrapper.spec === 'chara_card_v3') version = 3;
    else throw new Error('This character card version is unsupported.');
    const declared = typeof wrapper.spec_version === 'number' || typeof wrapper.spec_version === 'string'
      ? String(wrapper.spec_version) : '';
    if (!new RegExp(`^${version}(?:\\.\\d+)?$`, 'u').test(declared)) throw new Error('This character card version is unsupported.');
    if (Number(declared) !== version) warnings.push(`Version ${declared} uses only the fields supported by this importer.`);
    const wrapped = record(wrapper.data);
    if (!wrapped) throw new Error('This character card has no valid data object.');
    data = wrapped;
  }
  function core(key: CardField | 'first_mes') {
    const value = data[key];
    if (value === undefined) return '';
    if (typeof value !== 'string') throw new Error(`${key} must be text.`);
    return value;
  }
  function optionalText(key: string) {
    const value = data[key];
    if (value === undefined) return undefined;
    if (typeof value === 'string') return value;
    warnings.push(`Unreadable optional field ${key} was skipped.`);
  }
  function textList(value: unknown, label: string, max: number) {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      warnings.push(`Unreadable ${label} were skipped.`);
      return [];
    }
    if (value.length > max) warnings.push(`Only the first ${max} ${label} were read.`);
    const slice = value.slice(0, max);
    if (slice.some(item => typeof item !== 'string')) warnings.push(`Unreadable ${label} were skipped.`);
    return slice.filter(isText);
  }

  if (!isText(data.name)) throw new Error('This card needs a character name.');
  const name = data.name.trim();
  if (name.length > 120) warnings.push('Choose a story name of 120 characters or fewer.');
  const fields = {
    description: core('description'), personality: core('personality'), mes_example: core('mes_example'), scenario: core('scenario'),
  };
  // Keep the first greeting's slot even when empty, so alternate numbers remain meaningful.
  const greetings = [core('first_mes'), ...textList(data.alternate_greetings, 'alternate greetings', 100)];
  const nickname = version === 3 ? optionalText('nickname')?.trim() : undefined;
  const metadata: CharacterCard['metadata'] = [];
  let notes = optionalText('creator_notes');
  if (data.creator_notes_multilingual !== undefined) {
    const locales = record(data.creator_notes_multilingual);
    const locale = locales && (locales[language] ?? locales[language.split('-')[0]]);
    if (!locales || Object.values(locales).some(value => typeof value !== 'string')) warnings.push('Unreadable translated creator notes were skipped.');
    if (isText(locale)) notes = locale;
  }
  const show = (label: string, value?: string) => { if (isText(value)) metadata.push({ label, text: value }); };
  show('Creator notes', notes);
  show('Creator', optionalText('creator'));
  show('Character version', optionalText('character_version'));
  show('Tags', textList(data.tags, 'tags', 100).join(', '));
  if (typeof data.source === 'string') show('Source', data.source);
  else show('Source', textList(data.source, 'source labels', 100).join('\n'));

  const lore: CardLore[] = [];
  const book = record(data.character_book);
  if (data.character_book !== undefined && !Array.isArray(book?.entries)) warnings.push('Unreadable lorebook was skipped.');
  if (Array.isArray(book?.entries)) {
    if (book.entries.length > 300) warnings.push('Only the first 300 lore entries were read.');
    let invalid = 0;
    book.entries.slice(0, 300).forEach((item, index) => {
      const entry = record(item);
      if (!entry || !isText(entry.content) || (entry.enabled !== undefined && typeof entry.enabled !== 'boolean')) {
        invalid++;
        return;
      }
      const keys = Array.isArray(entry.keys) ? entry.keys.filter(isText).slice(0, 5).join(', ') : '';
      const label = [entry.name, entry.comment, keys].find(isText) || `Entry ${index + 1}`;
      lore.push({ label, text: entry.content, enabled: entry.enabled !== false });
    });
    if (invalid) warnings.push(`${invalid} unreadable lore entries were skipped.`);
  }
  const known = new Set(['name', ...Object.keys(fields), 'first_mes', 'alternate_greetings', 'creator_notes', 'creator_notes_multilingual',
    'creator', 'character_version', 'tags', 'source', 'character_book', ...(version === 3 ? ['nickname'] : [])]);
  const ignored = Object.keys(data).length - Object.keys(data).filter(key => known.has(key)).length;
  if (ignored) warnings.push(`${ignored} unsupported fields were excluded. Prompt overrides, extensions, group greetings and assets are never imported.`);
  return { name, version, nickname, fields, greetings, lore, metadata, warnings };
}

type Chunk = { encoded?: Uint8Array; error?: string };
function pngMetadata(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = new Map<string, Chunk>();
  const compressed = new Set<string>();
  const malformed = () => new Error('This PNG is damaged or truncated. Choose the original card or its JSON file.');
  for (let offset = signature.length; offset < bytes.length;) {
    if (bytes.length - offset < 12) throw malformed();
    const length = view.getUint32(offset);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) throw malformed();
    const type = String.fromCharCode(...bytes.subarray(offset + 4, start));
    if (!/^[A-Za-z]{4}$/u.test(type) || (offset === signature.length ? type !== 'IHDR' || length !== 13 : type === 'IHDR')) throw malformed();
    const checksum = () => ((updateCRC32(0xffffffff, bytes.subarray(offset + 4, end)) ^ 0xffffffff) >>> 0) === view.getUint32(end);
    if (type === 'IHDR' && !checksum()) throw malformed();
    if (type === 'IEND') {
      if (length || end + 4 !== bytes.length || !checksum()) throw malformed();
      return { chunks, compressed };
    }
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const prefix = bytes.subarray(start, Math.min(end, start + 80));
      const separator = prefix.indexOf(0);
      const key = String.fromCharCode(...(separator >= 0 ? prefix.subarray(0, separator) : prefix));
      if (key === 'chara' || key === 'ccv3') {
        if (separator < 0) throw malformed();
        if (type !== 'tEXt') compressed.add(key);
        else {
          const encoded = bytes.subarray(start + separator + 1, end);
          const earlier = chunks.get(key);
          if (earlier && (!earlier.encoded || earlier.encoded.length !== encoded.length ||
              !earlier.encoded.every((byte, index) => byte === encoded[index]))) {
            chunks.set(key, { error: `This PNG has ambiguous ${key} card metadata.` });
          } else if (!checksum()) {
            chunks.set(key, { encoded, error: `The ${key} card metadata checksum is invalid.` });
          } else if (!earlier) chunks.set(key, { encoded });
        }
      }
    }
    offset = end + 4;
  }
  throw malformed();
}

function decodeChunk(chunk: Chunk, language: string) {
  if (chunk.error) throw new Error(chunk.error);
  const bytes = chunk.encoded!;
  if (bytes.length > base64Limit) throw new Error('Card JSON exceeds the 2 MiB limit.');
  let encoded: string;
  try { encoded = utf8.decode(bytes); } catch { throw new Error('Card metadata is not valid base64.'); }
  if (encoded.length % 4 !== 0 || /[^A-Za-z0-9+/=]/u.test(encoded) || !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)) throw new Error('Card metadata is not valid base64.');
  let decoded: Uint8Array;
  try { decoded = Uint8Array.from(atob(encoded), character => character.charCodeAt(0)); }
  catch { throw new Error('Card metadata is not valid base64.'); }
  return normalize(json(decoded), language);
}

export function parseCharacterCard(bytes: Uint8Array, language = 'en'): CharacterCard {
  if (bytes.length > cardImportBytes) throw new Error('This card exceeds the 20 MiB file limit.');
  if (!signature.every((byte, index) => bytes[index] === byte)) return normalize(json(bytes), language);
  const { chunks, compressed } = pngMetadata(bytes);
  const v3 = chunks.get('ccv3');
  const legacy = chunks.get('chara');
  let v3Error = compressed.has('ccv3') ? 'The ccv3 chunk uses unsupported card metadata.' : '';
  if (v3) {
    try {
      const card = decodeChunk(v3, language);
      if (card.version !== 3) throw new Error('The ccv3 data is missing a V3 card.');
      return card;
    } catch (error) { v3Error = message(error); }
  }
  if (legacy) {
    const card = decodeChunk(legacy, language);
    if (v3Error) card.warnings.unshift(`Used the PNG's chara fallback because ccv3 could not be read. ${v3Error}`);
    return card;
  }
  if (v3 && v3Error) throw new Error(v3Error);
  if (compressed.size) throw new Error('This PNG uses unsupported card metadata. Export the card as JSON or a PNG with standard tEXt metadata.');
  throw new Error('This PNG has no character card data. Choose the original card PNG or its JSON file.');
}

export async function readCharacterCards(files: File[], signal: AbortSignal, language: string): Promise<CardRead[]> {
  if (files.length > cardFilesLimit || files.reduce((total, file) => total + file.size, 0) > cardImportBytes) {
    throw new Error('Choose up to 32 cards totaling 20 MiB or less.');
  }
  const results: CardRead[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      results.push({ filename: file.name, card: parseCharacterCard(bytes, language) });
    } catch (error) {
      signal.throwIfAborted();
      results.push({ filename: file.name, error: message(error) });
    }
  }
  return results;
}

export function mapCardText(text: string, name: string, user: string) {
  let size = text.length;
  return text.replace(/\{\{(char|user)\}\}/giu, (token, key: string) => {
    const value = key.toLowerCase() === 'char' ? name : user || token;
    size += value.length - token.length;
    if (size > cardImportBytes) throw new Error('The mapped text is too large. Choose a shorter alias or select fewer fields.');
    return value;
  });
}

export function literalCardMacros(text: string) {
  return [...new Set(text.match(/\{\{[^{}\n]{0,100}\}\}|<(?:char|user|bot)>/giu) ?? [])];
}
