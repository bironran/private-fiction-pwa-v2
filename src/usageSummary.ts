import type { Task } from './domain';
import type { Usage } from './provider';

type Sample = { samples: number; sum: number };
export type AttemptResult = 'received' | 'failed' | 'cancelled';
export type DiagnosticTask = Task | 'connection-test' | 'idea-opportunity';
type TaskUsage = { attempts: number; received: number; failed: number; cancelled: number;
  input: Sample; output: Sample; usd: Sample; elapsed: Sample };
export type UsageSummary = Partial<Record<DiagnosticTask, TaskUsage>>;

const empty = (): TaskUsage => ({
  attempts: 0, received: 0, failed: 0, cancelled: 0, input: { samples: 0, sum: 0 }, output: { samples: 0, sum: 0 },
  usd: { samples: 0, sum: 0 }, elapsed: { samples: 0, sum: 0 },
});

const metrics = ['input', 'output', 'usd', 'elapsed'] as const;
const counts = ['attempts', 'received', 'failed', 'cancelled'] as const;
const tasks: DiagnosticTask[] = ['narrative', 'post', 'situation-marker', 'discuss', 'brainstorm', 'summary', 'memory', 'foundation', 'background-analysis', 'instruction-analysis', 'connection-test'];

export function countedAttempt(task: DiagnosticTask, result: AttemptResult, usage: Usage | undefined, elapsed: number): UsageSummary {
  const row = empty();
  row.attempts = 1;
  row[result] = 1;
  const samples = { input: usage?.input, output: usage?.output, usd: usage?.costUsd, elapsed };
  for (const key of metrics) {
    const sample = samples[key];
    if (typeof sample === 'number' && Number.isFinite(sample) && sample >= 0) row[key] = { samples: 1, sum: sample };
  }
  return { [task]: row };
}

export function mergeUsage(...summaries: (UsageSummary | undefined)[]): UsageSummary {
  const result: UsageSummary = {};
  for (const task of tasks) {
    for (const summary of summaries) {
      const row = summary?.[task];
      if (!row) continue;
      const target = result[task] ??= empty();
      for (const key of counts) target[key] += row[key];
      for (const key of metrics) {
        target[key].samples += row[key].samples;
        target[key].sum += row[key].sum;
      }
    }
  }
  return result;
}

export function usageTotals(summary: UsageSummary): TaskUsage {
  const total = empty();
  for (const row of Object.values(summary)) {
    if (!row) continue;
    for (const key of counts) total[key] += row[key];
    for (const key of metrics) {
      total[key].samples += row[key].samples;
      total[key].sum += row[key].sum;
    }
  }
  return total;
}
