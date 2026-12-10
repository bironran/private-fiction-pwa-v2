// Only pending tail entries merge. An in-flight write keeps its captured operations.
type Job<T> = { key: string; operations: T[]; done: (() => void)[]; failed: ((error: unknown) => void)[] };

export class SaveQueue<T> {
  private pending: Job<T>[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private since = 0;
  private running?: Promise<void>;
  private paused?: Promise<void>;

  constructor(private readonly write: (key: string, operations: T[]) => Promise<void>,
    private readonly changed: () => void = () => {}, private readonly delay = 220, private readonly maxWait = 850) {}

  get busy() { return Boolean(this.pending.length || this.running); }
  get saving() { return this.busy && !this.paused; }

  async duringStream<T>(signal: AbortSignal, stream: () => Promise<T>) {
    // Wait for an older stream to release the gate, then stop between writes.
    while (this.paused) await this.paused;
    signal.throwIfAborted();
    const activeWrite = this.running;
    let resume!: () => void;
    const paused = this.paused = new Promise<void>(resolve => { resume = resolve; });
    const release = () => {
      if (this.paused !== paused) return;
      this.paused = undefined;
      resume();
      this.changed();
      void this.flush();
    };
    signal.addEventListener('abort', release, { once: true });
    this.changed();
    try {
      await activeWrite;
      signal.throwIfAborted();
      return await stream();
    } finally {
      signal.removeEventListener('abort', release);
      release();
    }
  }

  add(key: string, operation: T) {
    const result = new Promise<void>((resolve, reject) => {
      let tail = this.pending.at(-1);
      if (tail?.key !== key) {
        tail = { key, operations: [], done: [], failed: [] };
        this.pending.push(tail);
      }
      tail.operations.push(operation);
      tail.done.push(resolve);
      tail.failed.push(reject);
    });
    const now = Date.now();
    this.since ||= now;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), Math.max(0, Math.min(this.delay, this.maxWait - (now - this.since))));
    this.changed();
    return result;
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.pending.length && !this.running) return;
    if (this.paused) {
      await this.paused;
      return this.flush();
    }
    if (!this.running) {
      if (!this.pending.length) return;
      this.running = this.drain().finally(() => {
        this.running = undefined;
        this.changed();
      });
      this.changed();
    }
    await this.running;
    if (this.pending.length) await this.flush();
  }

  private async drain() {
    // Let flush publish the in-flight state before invoking a writer.
    await Promise.resolve();
    this.since = 0;
    while (this.pending.length && !this.paused) {
      const job = this.pending.shift()!;
      try {
        await this.write(job.key, job.operations);
        job.done.forEach(resolve => resolve());
      } catch (error) {
        job.failed.forEach(reject => reject(error));
      }
    }
  }
}
