import { anchorOf, latest, same, type Message, type RemovedTurn, type Source, type Turn } from './domain';

// Explicit turn links outrank anchors. Combined directions are saved before
// their turn exists, so their anchors usually point to the preceding turn.
export function turnDiscussion(source: Source, turn: Turn): Set<string> {
  const writing = source.writing.filter(message => message.kind === 'author' || message.kind === 'partner');
  const unknown = ''; // A historical or ambiguous link whose logical turn is unknown.
  const byMessage = new Map<string, string>();
  for (const item of source.turns) {
    if (item.discussion) byMessage.set(item.discussion, byMessage.has(item.discussion) ? unknown : item.id);
  }
  const byVersion = new Map(source.turns.map(item => [item.version, item.id]));
  const owners = new Map<string, string>();
  for (const message of writing) {
    const exact = byMessage.get(message.id) ?? (message.post && byVersion.get(message.post)) ?? message.turnId;
    if (exact !== undefined || message.post) owners.set(message.id, exact ?? unknown);
  }
  const explicit = new Set(owners.keys());
  for (const message of writing) {
    const version = message.anchor?.version;
    if (!owners.has(message.id) && version) owners.set(message.id, byVersion.get(version) ?? unknown);
  }
  // An explicit reply follows its author message unless it already has a
  // stronger link of its own. Writing replies point directly to author rows.
  for (const message of writing) {
    const owner = message.replyTo && owners.get(message.replyTo);
    if (owner !== undefined && !explicit.has(message.id)) owners.set(message.id, owner);
  }
  const operations = new Map<string, Set<string>>();
  for (const { id, operation } of writing) {
    const owner = owners.get(id);
    if (!operation || owner === undefined) continue;
    const known = operations.get(operation) ?? new Set<string>();
    known.add(owner);
    operations.set(operation, known);
  }
  return new Set(writing.filter(message => {
    const owner = owners.get(message.id);
    if (owner !== undefined) return owner === turn.id;
    const linked = message.operation && operations.get(message.operation);
    return linked && linked.size === 1 && linked.has(turn.id);
  }).map(message => message.id));
}

export function preserveTurnDiscussion(source: Source, turn: Turn) {
  const related = turnDiscussion(source, turn);
  const index = source.turns.findIndex(item => item.version === turn.version);
  const anchor = anchorOf({ ...source, turns: source.turns.slice(0, index + 1) });
  return source.writing.map(message => related.has(message.id) ? {
    ...message, turnId: turn.id,
    anchor: message.anchor ?? (message.post || message.id === turn.discussion ? undefined : anchor),
  } : message);
}

export function previewRemoval(source: Source): RemovedTurn | undefined {
  const turn = latest(source.turns);
  if (!turn) return;
  const related = turnDiscussion(source, turn);
  const removed = source.writing.filter(message => related.has(message.id));
  const proposals = new Set(removed.flatMap(message => message.proposals?.map(proposal => proposal.id) ?? []));
  const receipts = source.receipts.filter(receipt => proposals.has(receipt.id));
  const scoped = new Set(receipts.filter(receipt => receipt.selection === 'accepted' && receipt.proposal.kind === 'next').map(receipt => receipt.object));
  const directions = source.directions.filter(direction => !direction.consumed && (related.has(direction.id) || scoped.has(direction.id)));
  return {
    turn, prefix: source.turns.slice(0, -1).map(item => item.version),
    writing: { order: removed.length ? source.writing.map(message => message.id) : [], removed },
    directions: { order: directions.length ? source.directions.map(direction => direction.id) : [], removed: directions },
    receipts,
  };
}

export function sameRemoval(a: RemovedTurn, b?: RemovedTurn) {
  return b && same(a.turn, b.turn) && same(a.prefix, b.prefix) && same(a.writing.removed, b.writing.removed) &&
    same(a.directions.removed, b.directions.removed) && same(a.receipts, b.receipts);
}

export function removeLatest(source: Source, removal: RemovedTurn): Source {
  if (!sameRemoval(removal, previewRemoval(source))) throw new Error('This turn or its related discussion changed. Open Remove again to review it.');
  const messages = new Set(removal.writing.removed.map(message => message.id));
  const directions = new Set(removal.directions.removed.map(direction => direction.id));
  return {
    ...source, turns: source.turns.slice(0, -1), released: source.released.filter(version => version !== removal.turn.version),
    writing: source.writing.filter(message => !messages.has(message.id)),
    directions: source.directions.filter(direction => !directions.has(direction.id)),
  };
}

export function restoreRows<T extends { id: string }>(current: T[], order: string[], removed: T[]) {
  const rows = new Map(removed.map(row => [row.id, row]));
  const known = new Set(order);
  const existing = new Set(current.map(row => row.id));
  if (removed.some(row => existing.has(row.id)) ||
      !same(current.filter(row => known.has(row.id)).map(row => row.id), order.filter(key => existing.has(key)))) {
    throw new Error('The related records changed. Copy the recovery text instead.');
  }
  const before = new Map<string, T[]>();
  let pending: T[] = [];
  let last: string | undefined;
  for (const key of order) {
    const row = rows.get(key);
    if (row) pending.push(row);
    else if (existing.has(key)) {
      before.set(key, pending);
      pending = [];
      last = key;
    }
  }
  return [...(last ? [] : pending), ...current.flatMap(row => [...before.get(row.id) ?? [], row, ...(row.id === last ? pending : [])])];
}

export function restoreLatest(source: Source, removal: RemovedTurn): Source {
  if (source.turns.some(turn => turn.id === removal.turn.id) || !same(source.turns.map(turn => turn.version), removal.prefix)) {
    throw new Error('The timeline changed after removal. Copy the recovery text instead.');
  }
  const receipts = new Map(source.receipts.map(receipt => [receipt.id, receipt]));
  const undone = new Set(removal.receipts.filter(receipt => !same(receipts.get(receipt.id), receipt)).map(receipt => receipt.id));
  const inactive = new Set(removal.receipts.flatMap(receipt => undone.has(receipt.id) && receipt.object ? [receipt.object] : []));
  const proposals = new Set([...source.writing, ...source.brainstorm].flatMap(message => message.proposals?.map(proposal => proposal.id) ?? []));
  if (removal.writing.removed.some(message => message.proposals?.some(proposal => proposals.has(proposal.id)))) {
    throw new Error('The related proposals changed. Copy the recovery text instead.');
  }
  return {
    ...source, turns: [...source.turns, removal.turn],
    writing: restoreRows(source.writing, removal.writing.order, removal.writing.removed.map(message =>
      message.proposals?.some(proposal => undone.has(proposal.id))
        ? { ...message, proposals: message.proposals.filter(proposal => !undone.has(proposal.id)) } : message)),
    directions: restoreRows(source.directions, removal.directions.order, removal.directions.removed.filter(direction => !inactive.has(direction.id))),
  };
}
