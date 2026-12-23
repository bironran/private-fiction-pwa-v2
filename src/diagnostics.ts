import { countedAttempt, mergeUsage, type AttemptResult, type DiagnosticTask, type UsageSummary } from './usageSummary';
import type { BackgroundCoverage } from './backgroundPrompts';
import type { Usage } from './provider';
import type { TimingNormalization } from './ideaTiming';
import type { SceneAssessmentOutcome, SceneCandidateEvidence, ScenePosition } from './scenes';
import type { Model } from './domain';
import type { classifyIdea, PostGate, ReplyAdmission } from './participation';
import type { packet } from './prompts';
import type { TimingReport } from './ideaOpportunities';

export type ObservationStatus = 'available' | 'captured' | 'consumed' | 'expired';
type PostTrace = {
  gate: PostGate;
  exchanges?: ReturnType<typeof packet>['postContext'];
  reply?: ReplyAdmission & { reason?: 'next narrative already captured' | 'source or authority changed' };
  ideas?: ReturnType<typeof classifyIdea>[];
  directors?: number;
  observation?: ObservationStatus;
};
export type ProposalIssue = { path: 'ideas' | 'changes' | 'directorInstructions'; index?: number;
  code: 'invalid role' | 'misplaced Director' | 'invalid target' | 'duplicate target' | 'invalid replacement' |
    'invalid duration' | 'duration defaulted' | 'invalid text' | 'invalid state' | 'setup excludes ideas' | 'duplicates waiting idea' };
export type GuidanceTrace = { action?: 'use' | 'defer' | 'dismiss' | 'rearm' | 'undo'; projected?: number; sent?: number;
  committed?: number; withheld?: number; result?: 'saved' | 'stale' | 'save failed' | 'reply not retained' };
type ReviewReference = { id: string; ref?: string; position: ScenePosition };
type ReviewEvidence = {
  original: ReviewReference[]; selected?: ReviewReference; accepted: ReviewReference[]; rejected: ReviewReference[];
  adjusted?: { position?: ScenePosition; title?: string };
};
export type SceneTrace = { stage: 'marker' | 'memory' | 'review'; turn?: number; candidates: number; sent: number;
  outcome: SceneAssessmentOutcome; invalid: number; committed: number; provisional?: number; disposition?: 'confirmed' | 'dismissed' | 'undone';
  evidence?: SceneCandidateEvidence[]; review?: ReviewEvidence;
  skip?: 'budget' | 'insufficient evidence' | 'author decision' | 'stale' | 'save failed' | 'authority unavailable' | 'overflow' };

export type Trace = { id: string; chain: string; task: DiagnosticTask; stage?: string; attempt?: 'format repair' | 'second chance'; model?: Pick<Model, 'provider' | 'id'>; started: number; providerStarted?: number; providerMs?: number; transport?: AttemptResult; estimatedInput?: number; allowance?: number; actionMs?: number; writingAnchor?: string; first?: number; ms?: number; outcome: string; omitted: string[]; before?: { turns: number; derivedBatches: number; founded: boolean }; request?: unknown; response?: string; after?: string; detail?: string; post?: PostTrace; timing?: TimingReport; scenes?: SceneTrace[]; timingNormalization?: { index: number; code: TimingNormalization }[]; proposalIssues?: ProposalIssue[]; detailIssues?: { index?: number; reason: string }[]; guidance?: GuidanceTrace; returnedImportance?: string; background?: BackgroundCoverage; usage?: Usage };

function decodedContainer(text: string): unknown {
  try {
    let value: unknown = text;
    for (let layer = 0; layer < 32 && typeof value === 'string' && /^[\s]*[\[{"]/u.test(value); layer++) {
      value = JSON.parse(value);
      if (value && typeof value === 'object') return value;
    }
  } catch { /* Ordinary prose and malformed JSON remain readable text. */ }
}

export function formatDiagnosticRequest(request: unknown) {
  return JSON.stringify(request, (_key, value) =>
    typeof value === 'string' ? decodedContainer(value) ?? value : value, 2);
}

export class Diagnostics {
  private entries: Trace[] = [];
  private observations: UsageSummary = {};
  private pending = new Map<string, UsageSummary>();
  private folds = new Map<string, Set<UsageSummary>>();
  private generation = 0;

  private observed(scope: string | undefined, trace: Trace, outcome: AttemptResult, duration: number) {
    if (trace.providerStarted === undefined || trace.providerMs !== undefined) return;
    trace.providerMs = Math.max(0, duration);
    trace.transport = outcome;
    const delta = countedAttempt(trace.task, outcome, trace.usage, trace.providerMs);
    this.observations = mergeUsage(this.observations, delta);
    if (!scope || trace.task === 'instruction-analysis') return;
    this.pending.set(scope, mergeUsage(this.pending.get(scope), delta));
    if (this.pending.size > 20) this.pending.delete(this.pending.keys().next().value!);
  }

  attempt(scope: string | undefined, trace: Trace, keys: string[], signal: AbortSignal) {
    const generation = this.generation;
    const current = () => generation === this.generation;
    const finish = (result: AttemptResult) => {
      signal.removeEventListener('abort', abort);
      if (current() && trace.providerStarted !== undefined) {
        this.observed(scope, trace, result, performance.now() - trace.providerStarted);
      }
    };
    const abort = () => {
      if (trace.outcome === 'requested') trace.outcome = 'cancelled or superseded';
      finish('cancelled');
    };
    signal.addEventListener('abort', abort, { once: true });
    return {
      begin: () => {
        if (!current() || signal.aborted || trace.providerStarted !== undefined) return;
        trace.providerStarted = performance.now();
        this.start(trace, keys);
      },
      usage: (usage: Usage) => {
        if (current() && trace.providerStarted !== undefined && trace.providerMs === undefined) trace.usage = { ...trace.usage, ...usage };
      },
      finish,
    };
  }

  usage() { return this.observations; }
  available(scope: string, saved?: UsageSummary) {
    return mergeUsage(saved, this.pending.get(scope), ...this.folds.get(scope) ?? []);
  }
  beginFold(scope: string) {
    const delta = this.pending.get(scope);
    if (!delta) return;
    this.pending.delete(scope);
    const active = this.folds.get(scope) ?? new Set<UsageSummary>();
    this.folds.set(scope, active);
    active.add(delta);
    return { delta, settle: (kept: boolean) => {
      if (this.folds.get(scope) !== active || !active.delete(delta)) return;
      if (!active.size) this.folds.delete(scope);
      if (!kept) this.pending.set(scope, mergeUsage(delta, this.pending.get(scope)));
    } };
  }

  start(trace: Trace, keys: string[]) {
    let changed = false;
    const redact = (value: string) => {
      const clean = this.redact(value, keys);
      changed ||= clean !== value;
      return clean;
    };
    const decode = (value: unknown, depth = 0): unknown => {
      if (typeof value === 'string') {
        const decoded = depth < 64 ? decodedContainer(value) : undefined;
        return decoded === undefined ? redact(value) : decode(decoded, depth + 1);
      }
      if (depth >= 64 && value && typeof value === 'object') {
        changed = true;
        return '[Nested content omitted]';
      }
      if (Array.isArray(value)) return value.map(item => decode(item, depth + 1));
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) =>
        [redact(key), decode(item, depth + 1)]));
      return value;
    };
    // Keep the wire messages verbatim unless nested redaction is necessary.
    // Other request fields keep the existing structured sanitization.
    if (trace.request && typeof trace.request === 'object' && 'messages' in trace.request && Array.isArray(trace.request.messages)) {
      const { messages, ...body } = trace.request;
      trace.request = { ...decode(body) as object, messages: messages.map(message => {
        const content = typeof message.content === 'string' ? redact(message.content) : message.content;
        changed = false;
        const sanitized = decode(content);
        const visible = !changed ? content : typeof sanitized === 'string' ? sanitized : JSON.stringify(sanitized);
        return { role: redact(message.role), content: visible };
      }) };
    } else trace.request = decode(trace.request);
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
  clear() { this.generation++; this.entries = []; this.observations = {}; this.pending.clear(); this.folds.clear(); }

  copy(chains: string | readonly string[], content: boolean) {
    const selected = new Set(typeof chains === 'string' ? [chains] : chains);
    return JSON.stringify(this.entries.filter(trace => selected.has(trace.chain)).map(trace => ({
      id: trace.id, action: trace.task, stage: trace.stage, attempt: trace.attempt, providerCall: trace.providerStarted !== undefined,
      provider: trace.model?.provider, model: trace.model?.id, elapsedMs: trace.ms,
      estimatedInput: trace.estimatedInput, completionAllowance: trace.allowance, transport: trace.transport,
      firstTextMs: trace.first, providerElapsedMs: trace.providerMs, actionElapsedMs: trace.actionMs, outcome: trace.outcome, omitted: trace.omitted, before: trace.before, receipt: trace.after,
      post: trace.post, scenes: trace.scenes?.map(({ evidence, review, ...summary }) => content ? { ...summary, evidence, review } : summary),
      timing: trace.timing && {
        eligible: trace.timing.eligible, sent: trace.timing.sent, budgetSkipped: trace.timing.budgetSkipped,
        earlierOmitted: trace.timing.earlierOmitted, timingOnly: trace.timing.timingOnly,
        invalid: trace.timing.invalid, checks: trace.timing.checks, save: trace.timing.save,
      },
      timingNormalization: trace.timingNormalization, proposalIssues: trace.proposalIssues, detailIssues: trace.detailIssues, guidance: trace.guidance, background: trace.background, usage: trace.usage,
      ...(content ? { request: trace.request, response: trace.response, detail: trace.detail, returnedImportance: trace.returnedImportance } : {}),
    })), null, 2);
  }
}
