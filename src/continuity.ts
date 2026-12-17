import type { ComposerSlot, Drafts, DraftStamps, Entry, Mode, Source, Workspace } from './domain';
import { latest } from './domain';
import type { Repository } from './repository';

export type DeviceContinuity = { resume?: boolean; recovery?: boolean; target?: { id: string; workspace: Workspace };
  opened?: Record<string, number>; drafts?: Record<string, Unsent> };
type Unsent = { at: number; version?: string; mode: Mode; slots: Partial<Record<ComposerSlot, string>>; stamps?: DraftStamps; revision?: Drafts['revision'] };
export const continuityKey = 'device/continuity-v1';

export class Continuity {
  value: DeviceContinuity = {};
  private tail = Promise.resolve();
  private opened = new Map<string, number>();
  private pending = new Map<string, { timer: ReturnType<typeof setTimeout>; value: Unsent }>();
  private closed = false;
  constructor(private repo: Repository, private warning: (text: string) => void, readonly enabled: boolean) {}

  async load() {
    const value = await this.repo.read<DeviceContinuity>(continuityKey);
    if (!this.closed) this.value = value;
  }

  change(apply: (value: DeviceContinuity) => DeviceContinuity) {
    if (this.closed || !this.enabled) return Promise.resolve(false);
    const task = this.tail.then(async () => {
      if (this.closed) return false;
      try {
        await this.repo.update(continuityKey, [{ apply: value => apply(value as DeviceContinuity), guard: () => !this.closed }]);
        this.value = await this.repo.read<DeviceContinuity>(continuityKey);
        return !this.closed;
      } catch {
        if (!this.closed) this.warning('Device continuity could not be saved. Any current text is still available to copy.');
        return false;
      }
    });
    this.tail = task.then(() => {});
    return task;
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
    if (!this.enabled || !this.value.recovery || this.closed) return;
    const slots = {
      [drafts.mode]: drafts.story, [drafts.mode === 'write' ? 'instruct' : 'write']: drafts.otherStory,
      writing: drafts.writing, brainstorm: drafts.brainstorm,
    };
    const value = { at: Date.now(), version: latest(source.turns)?.version, mode: drafts.mode, slots, stamps: drafts.draftStamps, revision: drafts.revision };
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
      if (Object.values(value.slots).some(Boolean) || value.revision?.text) drafts[id] = value;
      else delete drafts[id];
      return { ...current, drafts: Object.fromEntries(Object.entries(drafts).sort((a, b) => b[1].at - a[1].at).slice(0, 20)) };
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
    if (!saved || !this.enabled) return { drafts: submitted };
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
    const revision = saved.revision && !(retired('revision', saved.revision.stamp) || submitted.revisionRetry?.draftStamp === saved.revision.stamp)
      ? saved.revision : undefined;
    const basis = saved.version === latest(source.turns)?.version;
    const other = mode === 'write' ? 'instruct' : 'write';
    return {
      drafts: { ...submitted, draftStamps: saved.stamps, mode, story: basis ? submitted.story || forward(mode) || '' : submitted.story,
        otherStory: basis ? submitted.otherStory || forward(other) : submitted.otherStory,
        writing: submitted.writing || discussion('writing', slots.writing), brainstorm: submitted.brainstorm || discussion('brainstorm', slots.brainstorm),
        revision: submitted.revision ?? revision },
      ...(!basis && (forward('write') || forward('instruct')) && { stale: { ...saved, slots: { write: forward('write'), instruct: forward('instruct') } } }),
    };
  }

  close() {
    this.closed = true;
    for (const { timer } of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    this.opened.clear();
    this.value = {};
  }
}
