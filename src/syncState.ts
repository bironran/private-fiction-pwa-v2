import type { Envelope } from './crypto';
import type { Activity } from './domain';
import type { WireEnvelope } from './recordWire';

export const syncKey = '!drive';
export const publicationKey = (operation: string) => `${syncKey}/${operation}`;
export type Stream = '1' | '3' | `2.1/${string}` | `2.2/${string}`;
export const syncStream = (key: string): key is Stream => key === '1' || key === '3' || /^2\.[12]\/[a-f0-9-]{36}$/.test(key);
export type PackRef = { id: string; revision: number };
export type Snapshot = { stream: Stream; head: Envelope | Activity; packs: PackRef[] };
export type Publication = Snapshot & {
  operation: string;
  createdAt?: number;
  parents?: string[];
  resolution?: { alternate: string; after: string[] };
  receipt?: { file: string; parents: string[]; body: WireEnvelope; files: Record<string, string> };
};
type PendingPublication = Pick<Publication, 'operation' | 'stream' | 'createdAt'> & {
  revision?: number;
  attempted: boolean;
  preserve?: true;
  bytes: number;
};
export type SyncState = {
  header: string;
  ready?: true;
  autoConnectDisabled?: true;
  pending: PendingPublication[];
  retired?: Partial<Record<Stream, string[]>>;
  bases: Partial<Record<Stream, { file: string; packs: Record<string, string>; kept?: string[] }>>;
};
export type PublicationWrites = Map<string, Publication | undefined>;
const textBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

export function summarizePublication(publication: Publication): PendingPublication {
  const { operation, stream, createdAt, head, receipt } = publication;
  const envelope = 'data' in head ? head : undefined;
  // Count binary bytes and UTF-8 structural fields without copying the sealed body.
  const bytes = textBytes({ ...publication,
    head: envelope ? { ...envelope, iv: '', data: '' } : head,
    receipt: receipt && { ...receipt, body: { ...receipt.body, data: '' } },
  }) + (envelope ? envelope.iv.byteLength + envelope.data.byteLength : 0) + (receipt?.body.data.length ?? 0);
  return { operation, stream, createdAt, revision: envelope?.revision, attempted: Boolean(receipt),
    ...(Boolean(publication.parents || publication.resolution) && { preserve: true }), bytes };
}

export function appendPublication(state: SyncState, writes: PublicationWrites, next: Snapshot, parents?: string[], resolution?: Publication['resolution']) {
  const last = state.pending.at(-1);
  const coalesce = last?.stream === next.stream && !last.attempted && !last.preserve && !parents && !resolution;
  const publication: Publication = { ...next, operation: crypto.randomUUID(), parents, resolution,
    createdAt: coalesce ? last.createdAt : Date.now() };
  if (coalesce) {
    writes.set(last.operation, undefined);
    state.pending.pop();
  }
  state.pending.push(summarizePublication(publication));
  writes.set(publication.operation, publication);
  return publication;
}
