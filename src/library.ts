import { id, type Entry, type Globals, type Source } from './domain';

export type Folder = { id: string; kind: Entry['kind']; name: string };
export type LibrarySort = 'updated' | 'written' | 'opened' | 'title' | 'created';
export type Filing =
  | { action: 'folder'; kind: Entry['kind']; folder?: string; name: string }
  | { action: 'remove'; kind: Entry['kind']; folder: string }
  | { action: 'item'; item: string; move?: string; favorite?: boolean; archived?: boolean };

export function catalogEntries(globals: Globals, kind: Entry['kind'], filter: string, sort: LibrarySort, pin: boolean,
  updated: (entry: Entry) => number, opened: (entry: Entry) => number | undefined) {
  const folders = new Set(globals.folders?.filter(folder => folder.kind === kind).map(folder => folder.id));
  const key = (entry: Entry) => sort === 'updated' ? updated(entry) : sort === 'written' ? entry.lastWrittenAt :
    sort === 'opened' ? opened(entry) : sort === 'created' ? entry.createdAt : undefined;
  return globals.entries.filter(entry => {
    if (entry.kind !== kind || entry.deleted || Boolean(entry.archived) !== (filter === 'archived')) return false;
    const membership = entry.folderId && folders.has(entry.folderId) ? entry.folderId : undefined;
    return filter === 'all' || filter === 'archived' || (filter === 'unfiled' ? !membership : membership === filter);
  }).sort((a, b) => {
    const favorite = pin ? Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) : 0;
    const date = (key(b) ?? -1) - (key(a) ?? -1);
    return favorite || date || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

export function fileLibrary(globals: Globals, change: Filing): Globals {
  const folders = globals.folders ?? [];
  const stale = () => new DOMException('That folder changed. Choose another.', 'InvalidStateError');
  if (change.action === 'item') {
    const entry = globals.entries.find(item => item.id === change.item && !item.deleted);
    if (!entry) throw new DOMException('This item is no longer in the library.', 'InvalidStateError');
    if (change.move && !folders.some(folder => folder.id === change.move && folder.kind === entry.kind)) throw stale();
    const next = {
      ...entry, ...(change.move !== undefined && { folderId: change.move || undefined }),
      ...(change.favorite !== undefined && { favorite: change.favorite }),
      ...(change.archived !== undefined && { archived: change.archived }),
    };
    return { ...globals, entries: globals.entries.map(item => item.id === entry.id ? next : item) };
  }
  const current = folders.find(folder => folder.id === change.folder && folder.kind === change.kind);
  if (change.folder && !current) throw stale();
  if (change.action === 'remove') {
    return { ...globals, folders: folders.filter(folder => folder.id !== change.folder),
      entries: globals.entries.map(entry => entry.kind === change.kind && entry.folderId === change.folder ? { ...entry, folderId: undefined } : entry) };
  }
  const name = change.name.trim();
  if (!name) throw new DOMException('Enter a folder name.', 'InvalidStateError');
  if (folders.some(folder => folder.kind === change.kind && folder.id !== change.folder && folder.name.toLowerCase() === name.toLowerCase())) {
    throw new DOMException('A folder with that name already exists here.', 'InvalidStateError');
  }
  return { ...globals, folders: current ? folders.map(folder => folder.id === current.id ? { ...folder, name } : folder) :
    [...folders, { id: id(), kind: change.kind, name }] };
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
