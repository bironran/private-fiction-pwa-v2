import { useState, type FormEvent } from 'react';
import type { Entry, Globals } from './domain';
import { catalogEntries, type Filing, type LibrarySort } from './library';
import type { Session } from './session';
import { Dialog } from './ui';

type Edit = { kind: 'folder' | 'remove'; id?: string } | { kind: 'item'; entry: Entry };

export function LibraryShelf({ session, globals, kind, open, remove }: {
  session: Session; globals: Globals; kind: Entry['kind']; open: (entry: Entry) => void; remove: (entry: Entry) => void;
}) {
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState<LibrarySort>('updated');
  const [pin, setPin] = useState(true);
  const [edit, setEdit] = useState<Edit>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const folders = globals.folders?.filter(folder => folder.kind === kind) ?? [];
  const current = folders.find(folder => folder.id === filter);
  const visible = current || ['all', 'unfiled', 'archived'].includes(filter) ? filter : 'unfiled';
  const entries = catalogEntries({ ...globals, entries: globals.entries.map(entry => session.libraryEntry(entry)) }, kind, visible,
    sort, pin, entry => session.storyUpdatedAt(entry), entry => session.lastOpenedAt(entry.id));
  const title = kind === 'story' ? 'Stories' : 'Reusable story generators';
  const selected = edit && edit.kind !== 'item' ? folders.find(folder => folder.id === edit.id) : undefined;
  const show = (next: Edit) => { setError(''); setEdit(next); };
  async function save(change: Filing) {
    setSaving(true);
    setError('');
    const saved = await session.fileLibrary(change, setError);
    setSaving(false);
    if (saved) setEdit(undefined);
  }
  function saveFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (edit?.kind !== 'folder') return;
    void save({ action: 'folder', kind, folder: edit.id, name: String(new FormData(event.currentTarget).get('name') ?? '') });
  }
  return <section className="shelf" aria-label={title}>
    <h2>{title}</h2>
    <div className="library-filters">
      <label>Folder <select name="library-folder" value={visible} onChange={event => setFilter(event.target.value)}>
        <option value="all">All</option><option value="unfiled">Unfiled</option>
        {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        <option value="archived">Archived</option>
      </select></label>
      <label>Sort <select name="library-sort" value={sort} onChange={event => setSort(event.target.value as LibrarySort)}>
        <option value="updated">Recently updated</option><option value="written">Last written</option>
        <option value="opened">Last opened</option><option value="title">Title</option><option value="created">Created</option>
      </select></label>
      <label><input name="pin-favorites" type="checkbox" checked={pin} onChange={event => setPin(event.target.checked)} /> Pin favorites</label>
      {!session.readOnly && <>
        <button type="button" onClick={() => show({ kind: 'folder' })}>New folder</button>
        {current && <>
          <button type="button" onClick={() => show({ kind: 'folder', id: current.id })}>Rename folder</button>
          <button type="button" onClick={() => show({ kind: 'remove', id: current.id })}>Remove folder</button>
        </>}
      </>}
    </div>
    {entries.length ? <div className="books">{entries.map((entry, index) => <div className="library-item" key={entry.id}>
      <button type="button" className="book" aria-label={entry.title} onClick={() => open(entry)}>
        <span aria-hidden="true" className={`book-mark tone-${index % 3}`}>{entry.title.slice(0, 1)}</span>
        <span>{entry.title}{entry.favorite && <span aria-label="Favorite"> ★</span>}
        {entry.counts && <small>{entry.counts.words} words · {entry.counts.turns} turns{entry.counts.scenes !== undefined && ` · ${entry.counts.scenes} scenes`}</small>}
        {entry.lastWrittenAt && <small>Written {new Date(entry.lastWrittenAt).toLocaleDateString()}</small>}</span>
      </button>
      {!session.readOnly && <button type="button" aria-label={`Library actions for ${entry.title}`} onClick={() => show({ kind: 'item', entry })}>···</button>}
    </div>)}</div> : <p>{visible === 'all' ? kind === 'story' ? 'Your library is empty.' : 'Save a starting point to develop and reuse.' : 'No items here.'}</p>}
    {edit && <Dialog title={edit.kind === 'item' ? 'Library actions' : edit.kind === 'remove' ? 'Remove folder' : edit.id ? 'Rename folder' : 'New folder'} close={() => setEdit(undefined)}>
      {edit.kind === 'item' ? <div className="form-stack">
        <label>Move to <select name="move-to-folder" disabled={saving} value={folders.some(folder => folder.id === edit.entry.folderId) ? edit.entry.folderId : ''}
          onChange={event => void save({ action: 'item', item: edit.entry.id, move: event.target.value })}>
          <option value="">Unfiled</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </select></label>
        <button type="button" disabled={saving} onClick={() => void save({ action: 'item', item: edit.entry.id, favorite: !edit.entry.favorite })}>{edit.entry.favorite ? 'Remove favorite' : 'Favorite'}</button>
        <button type="button" disabled={saving} onClick={() => void save({ action: 'item', item: edit.entry.id, archived: !edit.entry.archived })}>{edit.entry.archived ? 'Restore to library' : 'Archive'}</button>
        <button type="button" disabled={saving} onClick={() => { setEdit(undefined); remove(edit.entry); }}>Delete…</button>
      </div> : edit.kind === 'remove' ? <>
        <p>Remove “{selected?.name}”? Its items will move to Unfiled.</p>
        <button type="button" disabled={saving} onClick={() => void save({ action: 'remove', kind, folder: edit.id! })}>Remove folder</button>
      </> : <form onSubmit={saveFolder}>
        <label>Folder name <input name="name" maxLength={150} defaultValue={selected?.name} /></label>
        <button type="submit" disabled={saving}>Save folder</button>
      </form>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
  </section>;
}
