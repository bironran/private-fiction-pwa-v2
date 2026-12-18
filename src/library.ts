import type { Entry, Globals, Source } from './domain';

export type LibraryFilter = { kind: 'all' | 'unfiled' | 'archived' } | { kind: 'folder'; name: string };
export type Filing =
  | { action: 'rename' | 'remove'; folder: string; name?: string }
  | { action: 'item'; item: string; move?: string; create?: boolean; favorite?: boolean; archived?: boolean };

export function folderName(value: unknown) {
  if (typeof value !== 'string' || /\p{Cc}/u.test(value)) return undefined;
  const name = value.trim().normalize('NFC');
  return name && name.length <= 150 ? name : undefined;
}

export function catalogForStorage(globals: Globals): Globals {
  const next = { ...globals, entries: globals.entries.map(entry => {
    const next = { ...entry };
    Reflect.deleteProperty(next, 'folderId');
    const name = folderName(next.folder);
    if (name) next.folder = name;
    else delete next.folder;
    return next;
  }) };
  Reflect.deleteProperty(next, 'folders');
  return next;
}

export function libraryFolders(entries: Entry[]) {
  return [...new Set(entries.flatMap(entry => !entry.deleted && !entry.archived && entry.folder ? [entry.folder] : []))]
    .sort((a, b) => a.localeCompare(b));
}

export function catalogEntries(entries: Entry[], kind: Entry['kind'], filter: LibraryFilter, updated: (entry: Entry) => number) {
  return entries.filter(entry => entry.kind === kind && !entry.deleted && Boolean(entry.archived) === (filter.kind === 'archived') &&
    (filter.kind === 'unfiled' ? !entry.folder : filter.kind === 'folder' ? entry.folder === filter.name : true))
    .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) ||
      (updated(b) || -1) - (updated(a) || -1) || a.id.localeCompare(b.id));
}

export function fileLibrary(globals: Globals, change: Filing): Globals {
  const folders = libraryFolders(globals.entries);
  const stale = () => new DOMException('That folder changed. Choose another.', 'InvalidStateError');
  const requireName = (value?: string) => {
    const name = folderName(value);
    if (!name) throw new DOMException('Enter a folder name of up to 150 characters without control characters.', 'InvalidStateError');
    return name;
  };
  if (change.action === 'item') {
    const entry = globals.entries.find(item => item.id === change.item && !item.deleted);
    if (!entry) throw new DOMException('This item is no longer in the library.', 'InvalidStateError');
    const name = change.move ? requireName(change.move) : undefined;
    if (change.create && !name) requireName(change.move);
    if (name && !change.create && !folders.includes(name)) throw stale();
    const next = {
      ...entry, ...(change.move !== undefined && { folder: name }),
      ...(change.favorite !== undefined && { favorite: change.favorite }),
      ...(change.archived !== undefined && { archived: change.archived }),
    };
    return { ...globals, entries: globals.entries.map(item => item.id === entry.id ? next : item) };
  }
  if (!folders.includes(change.folder)) throw stale();
  const name = change.action === 'rename' ? requireName(change.name) : undefined;
  if (name && name !== change.folder && globals.entries.some(entry => !entry.deleted && entry.folder === name)) {
    throw new DOMException('A folder already has that name.', 'InvalidStateError');
  }
  return { ...globals, entries: globals.entries.map(entry => !entry.deleted && entry.folder === change.folder ?
    { ...entry, folder: name } : entry) };
}

export function wordCount(source: Source) {
  const text = [source.opening, ...source.turns.flatMap(turn => [turn.mode === 'write' ? turn.input : '', turn.prose])].join('\n');
  if (typeof Intl.Segmenter === 'function') {
    let words = 0;
    for (const segment of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) if (segment.isWordLike) words++;
    return words;
  }
  return text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}
