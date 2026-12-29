import { environment, stableDatabase, storageContract } from './environment';
import { id, initialGlobals, type Globals, type Settings } from './domain';
import { aiSelection, customAddress } from './providerConfig';
import { derivedKey, LocalDatabase, MissingSavedRecord, Repository, sourceKey } from './repository';
import { copyPortableStory, encodeBackup, type PortableStory } from './transfer';

export type CopyDirection = 'to-beta' | 'to-main';
export type CopyPreview = { sourceCount: number; destinationCount: number; skippedTitles: string[]; backup?: string };

function betaSettings(main: Settings, beta?: Settings): Settings {
  const custom = main.custom?.key ? main.custom : beta?.custom ?? main.custom;
  const changedEndpoint = beta?.model.provider === 'custom' && customAddress(beta.custom)?.endpoint !== customAddress(custom)?.endpoint;
  const selection = aiSelection(changedEndpoint ? main : beta ?? main);
  return { ...main, ...selection, keys: { ...beta?.keys, ...main.keys }, custom };
}

async function withCopyLocks<T>(run: () => Promise<T>) {
  if (!navigator.locks) throw new Error('Direct copy requires browser writer locks. Use encrypted export and import.');
  return navigator.locks.request(stableDatabase + '/writer', { ifAvailable: true }, main => {
    if (!main) throw new Error('Lock or close the main vault in the other tab and try again.');
    return navigator.locks.request(environment.database + '/writer', { ifAvailable: true }, beta => {
      if (!beta) throw new Error('Lock or close the beta vault in the other tab and try again.');
      return run();
    });
  });
}

async function stableProfile() {
  const read = async (url: string) => {
    const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Release metadata unavailable');
    return response.json();
  };
  try {
    const [info, stable] = await Promise.all([read(environment.base + 'release-info.json'), read('/build-identity.json')]);
    if (info.storageContract === storageContract && stable.storageContract === storageContract && stable.dirty === false &&
        /^[a-f0-9]{40}$/.test(stable.revision) && info.revision === stable.revision &&
        typeof stable.builtAt === 'string' && info.builtAt === stable.builtAt) {
      return JSON.stringify([stable.revision, stable.builtAt, info.storageContract]);
    }
  } catch { /* A fresh, matching release identity is required. */ }
  throw new Error('The main storage contract could not be verified. Use a compatible export and import.');
}

async function savedLibrary(repo: Repository, globals: Globals, { recovery = false, skipMissing = false } = {}) {
  const stories: (PortableStory & { updated: number })[] = [];
  const skippedTitles: string[] = [];
  const sync = await repo.local.syncState();
  for (const entry of globals.entries) {
    if (entry.deleted && (!recovery || !await repo.local.get(sourceKey(entry.id)))) continue;
    try {
      const source = await repo.source(entry.id);
      if (source.kind !== entry.kind) throw new Error('Story type mismatch');
      const derived = await repo.savedDerived(entry.id);
      if (!derived && sync?.bases[derivedKey(entry.id)]) throw new MissingSavedRecord('Saved Memory is missing');
      stories.push({ source: { ...source, title: entry.title }, derived, updated: entry.updated });
    } catch (error) {
      if (skipMissing && error instanceof MissingSavedRecord) {
        skippedTitles.push(entry.title);
        continue;
      }
      throw new Error(`Saved data for “${entry.title}” is unavailable. Open it in its own vault and make sure its saved data is on this device.`);
    }
  }
  return { stories, skippedTitles };
}

export async function copyDestinationIdentity(direction: CopyDirection) {
  if (!environment.beta) throw new Error('Open beta to manage local copies.');
  const db = await LocalDatabase.openForCopy(direction === 'to-beta' ? environment.database : stableDatabase);
  try { return (await db?.header())?.vault; }
  finally { db?.db.close(); }
}

export async function copyVault(direction: CopyDirection, sourcePassword: string, destinationPassword: string,
  expectedDestination: string | undefined, confirm: (preview: CopyPreview) => Promise<boolean>) {
  if (!environment.beta) throw new Error('Open beta to manage local copies.');
  const toBeta = direction === 'to-beta';
  return withCopyLocks(async () => {
    const profile = toBeta ? undefined : await stableProfile();
    const sourceDb = await LocalDatabase.openForCopy(toBeta ? stableDatabase : environment.database);
    let destinationDb: LocalDatabase | undefined;
    let source: Repository | undefined;
    let destination: Repository | undefined;
    try {
      if (!sourceDb || !await sourceDb.header()) throw new Error('The source vault is missing on this device.');
      source = await Repository.unlock(sourceDb, sourcePassword);
      const destinationName = toBeta ? environment.database : stableDatabase;
      destinationDb = await LocalDatabase.openForCopy(destinationName);
      const old = await destinationDb?.header();
      if (old?.vault !== expectedDestination) throw new Error('The destination vault changed. Reopen the copy dialog.');
      if (old) destination = await Repository.unlock(destinationDb!, destinationPassword);
      const original = destination && await destination.globals();
      const sourceGlobals = await source.globals();
      const { stories: library, skippedTitles } = await savedLibrary(source, sourceGlobals, { skipMissing: toBeta });
      const previous = destination && original ? (await savedLibrary(destination, original, { recovery: true })).stories : [];
      const stories = library.map(story => {
        const { derived, ...transfer } = copyPortableStory(story);
        return { source: { ...transfer, id: id() }, derived, updated: story.updated };
      });
      const globals: Globals = {
        settings: toBeta ? betaSettings(sourceGlobals.settings, original?.settings) : original?.settings ?? initialGlobals().settings,
        entries: stories.map(({ source, updated }) => ({ id: source.id, title: source.title, kind: source.kind, updated })),
      };
      if (original) for (const story of previous) copyPortableStory(story);
      const backup = previous.length ? await encodeBackup(previous, destinationPassword) : undefined;
      if (!await confirm({ sourceCount: stories.length, destinationCount: previous.length, skippedTitles, backup })) return false;
      destinationDb ??= await LocalDatabase.openForCopy(destinationName, true);
      if (!destinationDb) throw new Error('The destination storage is unavailable.');
      const records = await Repository.replacementRecords(destinationDb, destinationPassword, globals, stories);
      if (!toBeta && profile !== await stableProfile()) throw new Error('The main release changed during the copy. Start again.');
      await destinationDb.replaceVault(old?.vault, records);
      return true;
    } finally {
      source?.clear();
      destination?.clear();
      sourceDb?.db.close();
      destinationDb?.db.close();
    }
  });
}
