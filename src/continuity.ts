import type { ComposerSlot, Drafts, DraftStamps, Entry, Mode, Source, Workspace } from './domain';
import { latest } from './domain';
import type { Repository } from './repository';

export type DeviceContinuity = { resume?: boolean; recovery?: boolean; target?: { id: string; workspace: Workspace };
  opened?: Record<string, number>; drafts?: Record<string, Unsent> };
type Unsent = { at: number; version?: string; mode: Mode; slots: Partial<Record<ComposerSlot, string>>; stamps?: DraftStamps; revision?: Drafts['revision']; materials?: Drafts['materials'] };
export const continuityKey = 'device/continuity-v1';

const effective = (value: DeviceContinuity = {}) => ({ ...value, resume: value.resume ?? true, recovery: value.recovery ?? true });

export class Continuity {
  value = effective();
  private loaded = false;
  get available() { return this.loaded && this.enabled && !this.closed; }
  private opened = new Map<string, number>();
  private pending = new Map<string, { timer: ReturnType<typeof setTimeout>; value: Unsent }>();
  private closed = false;
  constructor(private repo: Repository, private warning: (text: string) => void, readonly enabled: boolean,
    private write: (apply: (value: DeviceContinuity) => DeviceContinuity, guard: () => boolean) => Promise<void>) {}

  async load() {
    const value = await this.repo.read<DeviceContinuity>(continuityKey);
    if (!value || typeof value !== 'object' || (value.resume != null && typeof value.resume !== 'boolean') ||
        (value.recovery != null && typeof value.recovery !== 'boolean')) throw new Error('Invalid saved device preferences');
    if (!this.closed) { this.value = effective(value); this.loaded = true; }
  }

  async change(apply: (value: DeviceContinuity) => DeviceContinuity) {
    if (!this.available) return false;
    try {
      await this.write(value => apply(effective(value)), () => !this.closed);
      if (!this.closed) this.value = effective(await this.repo.read<DeviceContinuity>(continuityKey));
      return !this.closed;
    } catch {
      if (!this.closed) this.warning('Device continuity could not be saved. Any current text is still available to copy.');
      return false;
    }
  }

  flushAll() {
    for (const id of this.pending.keys()) this.flush(id);
  }

  visit(id: string, workspace: Workspace) {
    if (!this.closed) this.opened.set(id, Date.now());
    if (!this.value.resume) return Promise.resolve(false);
    return this.change(value => {
      const opened = Object.fromEntries(Object.entries({ ...value.opened, [id]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, 100));
      return { ...value, opened, ...(value.resume && { target: { id, workspace } }) };
    });
  }

  openedAt(id: string) { return this.opened.get(id) ?? this.value.opened?.[id]; }

  workspace(id: string, workspace: Workspace) {
    if (this.value.resume) void this.change(value => value.resume ? { ...value, target: { id, workspace } } : value);
  }

  queue(source: Source, drafts: Drafts, immediate: boolean) {
    if (!this.available || !this.value.recovery) return;
    const slots = {
      [drafts.mode]: drafts.story, [drafts.mode === 'write' ? 'instruct' : 'write']: drafts.otherStory,
      writing: drafts.writing, brainstorm: drafts.brainstorm,
    };
    const value = { at: Date.now(), version: latest(source.turns)?.version, mode: drafts.mode, slots, stamps: drafts.draftStamps, revision: drafts.revision, materials: drafts.materials };
    const old = this.pending.get(source.id);
    clearTimeout(old?.timer);
    const timer = setTimeout(() => this.flush(source.id), immediate ? 0 : 500);
    this.pending.set(source.id, { timer, value });
    if (immediate) this.flush(source.id);
  }

  flush(id: string) {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    void this.change(current => {
      if (!current.recovery) return current;
      const drafts = { ...current.drafts };
      const { value } = pending;
      if (Object.values(value.slots).some(Boolean) || value.revision?.text || Object.values(value.materials ?? {}).some(Boolean)) drafts[id] = value;
      else delete drafts[id];
      return { ...current, drafts: Object.fromEntries(Object.entries(drafts).sort((a, b) => b[1].at - a[1].at).slice(0, 20)) };
    });
  }

  forgetRevision(id: string, turnId: string) {
    const pending = this.pending.get(id);
    if (pending?.value.revision?.turnId === turnId) pending.value = { ...pending.value, revision: undefined };
    return this.change(value => {
      const draft = value.drafts?.[id];
      if (draft?.revision?.turnId !== turnId) return value;
      return { ...value, drafts: { ...value.drafts, [id]: { ...draft, revision: undefined } } };
    });
  }

  forget(id: string) {
    clearTimeout(this.pending.get(id)?.timer);
    this.pending.delete(id);
    this.opened.delete(id);
    return this.change(value => {
      const drafts = { ...value.drafts }, opened = { ...value.opened };
      delete drafts[id];
      delete opened[id];
      return { ...value, drafts, opened, ...(value.target?.id === id && { target: undefined }) };
    });
  }

  recover(entry: Entry, source: Source, submitted: Drafts): { drafts: Drafts; stale?: Unsent } {
    const saved = this.value.recovery && this.value.drafts?.[entry.id];
    if (!saved || !this.available) return { drafts: submitted };
    const { slots, mode } = saved;
    const retired = (slot: ComposerSlot, stamp = saved.stamps?.[slot]) => Boolean(stamp && submitted.retiredDraftStamps?.[slot] === stamp);
    const forward = (slot: Mode) => {
      const retry = submitted.retry;
      const captured = retry?.mode === slot && (retry.draftStamp ? retry.draftStamp === saved.stamps?.[slot] : retry.input === slots[slot]?.trim());
      return retired(slot) || captured ? '' : slots[slot];
    };
    const discussion = (workspace: Workspace, value?: string) => !value || retired(workspace) ||
      (workspace === 'writing' && saved.stamps?.writing && submitted.retry?.combinedDraftStamp === saved.stamps.writing) ||
      source[workspace].some(message => message.kind === 'author' && message.at >= saved.at && message.text === value.trim()) ? '' : value;
    const revision = saved.revision && source.turns.some(turn => turn.id === saved.revision?.turnId) && !(retired('revision', saved.revision.stamp) || submitted.revisionRetry?.draftStamp === saved.revision.stamp)
      ? saved.revision : undefined;
    const basis = saved.version === latest(source.turns)?.version;
    const other = mode === 'write' ? 'instruct' : 'write';
    const materials: Drafts['materials'] = {};
    for (const field of ['foundation', 'opening'] as const) {
      const draft = saved.materials?.[field];
      if (draft && draft.text !== source[field] && (field !== 'opening' || source.kind === 'project') &&
          typeof draft.text === 'string' && typeof draft.base === 'string' && typeof draft.stamp === 'string') {
        materials[field] = { ...draft, recovered: true };
      }
    }
    return {
      drafts: { ...submitted, draftStamps: saved.stamps, mode, story: basis ? submitted.story || forward(mode) || '' : submitted.story,
        otherStory: basis ? submitted.otherStory || forward(other) : submitted.otherStory,
        writing: submitted.writing || discussion('writing', slots.writing), brainstorm: submitted.brainstorm || discussion('brainstorm', slots.brainstorm),
        revision: submitted.revision ?? revision, materials },
      ...(!basis && (forward('write') || forward('instruct')) && { stale: { ...saved, slots: { write: forward('write'), instruct: forward('instruct') } } }),
    };
  }

  clearPendingDrafts() {
    for (const { timer } of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
  }

  close() {
    this.closed = true;
    this.clearPendingDrafts();
    this.opened.clear();
    this.value = effective();
  }
}
