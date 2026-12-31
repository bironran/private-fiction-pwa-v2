import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Entry, Globals } from './domain';
import { Icon, type IconName } from './Icon';
import type { CreationIntent } from './Panes';
import { catalogEntries, folderName, libraryFolders, type Filing, type LibraryFilter } from './library';
import type { Session } from './session';
import { Dialog } from './ui';

type Edit = { kind: 'rename' | 'remove'; folder: string } | { kind: 'item' | 'create'; entry: Entry };
const all: LibraryFilter = { kind: 'all' };

const startingChoices: { intent: CreationIntent; label: string; help: string; icon: IconName }[] = [
  { intent: 'play', label: 'Play a character', help: 'Choose who you play and who Coauthor plays.', icon: 'users' },
  { intent: 'idea', label: 'Develop an idea', help: 'Start with one sentence in Story Builder.', icon: 'bulb' },
  { intent: 'passage', label: 'Continue my writing', help: 'Paste a passage into your story.', icon: 'pencil' },
];

export function LibraryStart({ start, disabled }: { start: (intent: CreationIntent) => void; disabled: boolean }) {
  const id = useId();
  return <section className="library-start" aria-labelledby={id}>
    <h2 id={id}>How would you like to start?</h2>
    <div className="library-start-choices">
      {startingChoices.map(({ intent, label, help, icon }) => <button key={intent} type="button" disabled={disabled}
        aria-labelledby={`${id}-${intent}`} aria-describedby={`${id}-${intent}-help`} onClick={() => start(intent)}>
        <Icon name={icon} />
        <span><strong id={`${id}-${intent}`}>{label}</strong><small id={`${id}-${intent}-help`}>{help}</small></span>
      </button>)}
    </div>
  </section>;
}

export function LibraryShelf({ session, globals, open, remove, showEmptyMessages }: {
  session: Session; globals: Globals; showEmptyMessages: boolean; open: (entry: Entry) => void; remove: (entry: Entry) => void;
}) {
  const [filter, setFilter] = useState<LibraryFilter>(all);
  const [edit, setEdit] = useState<Edit>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  const opener = useRef<HTMLElement | undefined>(undefined);
  const folders = libraryFolders(globals.entries);
  const selected = filter.kind === 'folder' && folders.includes(filter.name) ? filter.name : undefined;
  const visible = filter.kind === 'folder' && !selected ? all : filter;
  const archived = globals.entries.some(entry => !entry.deleted && entry.archived);
  const showFilter = folders.length > 0 || archived || visible.kind !== 'all';
  const item = edit && 'entry' in edit ? globals.entries.find(entry => entry.id === edit.entry.id && !entry.deleted) : undefined;
  useEffect(() => {
    if (filter.kind === 'folder' && selected === undefined) setFilter(all);
  }, [filter, selected]);

  const show = (next: Edit) => {
    setError('');
    setEdit(next);
  };
  function dismiss() {
    setEdit(undefined);
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus();
      else heading.current?.focus();
    });
  }
  async function save(change: Filing) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      if (!await session.fileLibrary(change, setError)) return;
      if (change.action === 'rename' && folderName(change.name)) setFilter({ kind: 'folder', name: folderName(change.name)! });
      dismiss();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  function saveFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '');
    if (edit?.kind === 'rename') void save({ action: 'rename', folder: edit.folder, name });
    if (edit?.kind === 'create') void save({ action: 'item', item: edit.entry.id, move: name, create: true });
  }

  return <>
    <div className="library-filter-row">
      {showFilter && <label className="library-folder-filter"><Icon name="folder" />
        <select aria-label="Folder" value={visible.kind === 'folder' ? 'folder:' + visible.name : visible.kind}
          onChange={event => {
            const value = event.target.value;
            setFilter(value === 'all' || value === 'unfiled' || value === 'archived' ? { kind: value } : { kind: 'folder', name: value.slice(7) });
          }}>
          <option value="all">All folders</option><option value="unfiled">Unfiled</option>
          {folders.map(name => <option key={name} value={'folder:' + name}>{name}</option>)}
          <option value="archived">Archived</option>
        </select></label>}
      {selected && !session.readOnly && <>
        <button type="button" onClick={event => { opener.current = event.currentTarget; show({ kind: 'rename', folder: selected }); }}>Rename folder</button>
        <button type="button" onClick={event => { opener.current = event.currentTarget; show({ kind: 'remove', folder: selected }); }}>Remove folder</button>
      </>}
    </div>
    {(['story', 'project'] as const).map(kind => {
      const title = kind === 'story' ? 'Stories' : 'Reusable story generators';
      const entries = catalogEntries(globals.entries, kind, visible, entry => session.storyUpdatedAt(entry));
      return <section key={kind} className={showEmptyMessages ? "shelf" : "shelf empty-shelf"} aria-label={title}>
        <h2 tabIndex={-1} ref={kind === 'story' ? heading : undefined}>{title}</h2>
        {entries.length ? <div className="books">{entries.map((entry, index) =>
          <div className="library-item" key={entry.id}>
            <button type="button" className="book" aria-label={entry.title} aria-description={entry.favorite ? 'Favorite' : undefined}
              onClick={() => open(entry)}>
              <span aria-hidden="true" className={`book-mark tone-${index % 3}`}>{Array.from(entry.title)[0]}</span>
              <span className="book-title">{entry.title}</span>
              {entry.favorite && <span aria-hidden="true" className="book-favorite">★</span>}
            </button>
            {!session.readOnly && <button type="button" className="library-overflow" aria-label={`Library actions for ${entry.title}`}
              onClick={event => { opener.current = event.currentTarget; show({ kind: 'item', entry }); }}>···</button>}
          </div>)}</div> : showEmptyMessages && <p className="muted">No {kind === 'story' ? 'stories' : 'generators'} here.</p>}
      </section>;
    })}
    {edit && <Dialog key={edit.kind} title={edit.kind === 'item' ? 'Library actions' : edit.kind === 'remove' ? 'Remove folder' :
      edit.kind === 'rename' ? 'Rename folder' : 'New folder'} close={() => {
      if (inFlight.current) return;
      if (edit.kind === 'create') show({ kind: 'item', entry: edit.entry });
      else dismiss();
    }}>
      {edit.kind === 'item' ? item && <div className="form-stack">
        {item.counts && <p className="muted">{item.counts.words} words · {item.counts.turns} turns
          {item.lastWrittenAt && ` · Written ${new Date(item.lastWrittenAt).toLocaleDateString()}`}</p>}
        <label>Move to <select name="move-to-folder" data-dialog-focus disabled={saving} value={item.folder ? 'folder:' + item.folder : ''}
          onChange={event => event.target.value === 'new' ? show({ kind: 'create', entry: item }) :
            void save({ action: 'item', item: item.id, move: event.target.value.slice(7) })}>
          <option value="">Unfiled</option>
          {[...new Set([...folders, ...(item.folder ? [item.folder] : [])])].map(name =>
            <option key={name} value={'folder:' + name}>{name}</option>)}
          <option value="new">New folder…</option>
        </select></label>
        <button type="button" disabled={saving} onClick={() => void save({ action: 'item', item: item.id, favorite: !item.favorite })}>{item.favorite ? 'Remove favorite' : 'Favorite'}</button>
        <button type="button" disabled={saving} onClick={() => void save({ action: 'item', item: item.id, archived: !item.archived })}>{item.archived ? 'Restore to library' : 'Archive'}</button>
        <button type="button" disabled={saving} onClick={() => { setEdit(undefined); remove(item); }}>Delete…</button>
      </div> : edit.kind === 'remove' ? <>
        <p>Remove “{edit.folder}”? {globals.entries.filter(entry => !entry.deleted && entry.folder === edit.folder).length} items, including any archived items, will move to Unfiled.</p>
        <button type="button" disabled={saving} onClick={() => void save({ action: 'remove', folder: edit.folder })}>Remove folder</button>
      </> : <form onSubmit={saveFolder}>
        {edit.kind === 'rename' && <p>{globals.entries.filter(entry => !entry.deleted && entry.folder === edit.folder).length} items will use the new name, including any archived items.</p>}
        <label>Folder name <input name="name" data-dialog-focus required maxLength={150} defaultValue={edit.kind === 'rename' ? edit.folder : ''} /></label>
        <div className="actions"><button type="button" disabled={saving} onClick={() => {
          if (edit.kind === 'create') show({ kind: 'item', entry: edit.entry });
          else dismiss();
        }}>Cancel</button>
        <button type="submit" className="primary" disabled={saving}>{edit.kind === 'create' ? 'Create and move' : 'Rename folder'}</button></div>
      </form>}
      {!item && 'entry' in edit && <p>This item is no longer in the library.</p>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
  </>;
}
