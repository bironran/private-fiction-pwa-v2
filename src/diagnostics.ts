import type { BackgroundCoverage } from './backgroundPrompts';
import type { Usage } from './provider';
import type { Model, Task } from './domain';
import type { classifyIdea, PostGate, ReplyAdmission } from './participation';
import type { packet } from './prompts';

export type ObservationStatus = 'available' | 'captured' | 'consumed' | 'expired';
type PostTrace = {
  gate: PostGate;
  exchanges?: ReturnType<typeof packet>['postContext'];
  reply?: ReplyAdmission & { reason?: 'next narrative already captured' | 'source or authority changed' };
  ideas?: ReturnType<typeof classifyIdea>[];
  observation?: ObservationStatus;
};
export type Trace = { id: string; chain: string; task: Task; stage?: string; attempt?: 'format repair' | 'second chance'; model?: Pick<Model, 'provider' | 'id'>; started: number; writingAnchor?: string; first?: number; ms?: number; outcome: string; omitted: string[]; before?: { turns: number; derivedBatches: number; founded: boolean }; request: unknown; response: string; after?: string; detail?: string; post?: PostTrace; returnedImportance?: string; background?: BackgroundCoverage; usage?: Usage };

function decodedContainer(text: string): unknown {
  try {
    let value: unknown = text;
    for (let layer = 0; layer < 32 && typeof value === 'string' && /^[\s]*[\[{"]/u.test(value); layer++) {
      value = JSON.parse(value);
      if (value && typeof value === 'object') return value;
    }
  } catch { /* Ordinary prose and malformed JSON remain readable text. */ }
}

export class Diagnostics {
  private entries: Trace[] = [];

  start(trace: Trace, keys: string[]) {
    const decode = (value: unknown, depth = 0): unknown => {
      if (typeof value === 'string') {
        const decoded = depth < 64 ? decodedContainer(value) : undefined;
        return decoded === undefined ? this.redact(value, keys) : decode(decoded, depth + 1);
      }
      if (depth >= 64 && value && typeof value === 'object') return '[Nested content omitted]';
      if (Array.isArray(value)) return value.map(item => decode(item, depth + 1));
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) =>
        [this.redact(key, keys), decode(item, depth + 1)]));
      return value;
    };
    trace.request = decode(trace.request);
    this.entries.push(trace);
    if (this.entries.length > 36) {
      const narrative = this.entries.findLast(item => item.task === 'narrative' && item.outcome === 'saved locally');
      const evict = this.entries.find(item => item.chain !== narrative?.chain &&
        !this.entries.some(other => other.chain === item.chain && other.outcome === 'requested'));
      if (evict) this.entries = this.entries.filter(item => item.chain !== evict.chain);
      else {
        const oldestAttempt = this.entries.findIndex(item => item !== narrative && item !== trace && item.outcome !== 'requested');
        if (oldestAttempt !== -1) this.entries.splice(oldestAttempt, 1);
      }
    }
  }

  clean(value: string, keys: string[]) {
    return this.redact(value, keys).slice(0, 65_536);
  }

  redact(value: string, keys: string[]) {
    for (const secret of new Set(keys.filter(Boolean))) {
      value = value.replaceAll(secret, '[redacted]').replaceAll(JSON.stringify(secret).slice(1, -1), '[redacted]');
      if (value.includes('\\') && secret.length <= 512) {
        const pattern = secret.split('').map(character => {
          const literal = character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const hex = character.charCodeAt(0).toString(16).padStart(4, '0').replace(/[a-f]/g, digit => `[${digit}${digit.toUpperCase()}]`);
          const escape = ({ '"': '"', '/': '/', '\\': '\\\\', '\n': 'n', '\r': 'r', '\t': 't' } as Record<string, string>)[character];
          return `(?:${escape ? `\\\\+${escape}|` : ''}\\\\+u${hex}|${literal})`;
        }).join('');
        value = value.replace(new RegExp(pattern, 'g'), '[redacted]');
      }
    }
    return value;
  }

  list() { return this.entries.slice().reverse(); }
  observation(id: string, status: ObservationStatus) {
    const post = this.entries.find(trace => trace.id === id)?.post;
    if (post) post.observation = status;
  }
  clear() { this.entries = []; }

  copy(chain: string, content: boolean) {
    return JSON.stringify(this.entries.filter(trace => trace.chain === chain).map(trace => ({
      action: trace.task, stage: trace.stage, attempt: trace.attempt, provider: trace.model?.provider, model: trace.model?.id, elapsedMs: trace.ms,
      firstTextMs: trace.first, outcome: trace.outcome, omitted: trace.omitted, before: trace.before, receipt: trace.after,
      post: trace.post, background: trace.background, usage: trace.usage,
      ...(content ? { request: trace.request, response: trace.response, detail: trace.detail, returnedImportance: trace.returnedImportance } : {}),
    })), null, 2);
  }
}
