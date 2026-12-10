// Only pending tail entries merge. An in-flight write keeps its captured operations.
type Job<T> = { key: string; operations: T[]; done: (() => void)[]; failed: ((error: unknown) => void)[] };

export class SaveQueue<T> {
  private pending: Job<T>[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private since?: number;
  private ready = 0;
  private running?: Promise<void>;
  private paused?: Promise<void>;

  constructor(private readonly write: (key: string, operations: T[]) => Promise<void>,
    private readonly changed: () => void = () => {}, private readonly delay = 1000, private readonly maxWait = 5000) {}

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
    if (this.pending.length > this.ready) {
      const now = Date.now();
      this.since ??= now;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.flush(), Math.max(0, Math.min(this.delay, this.maxWait - (now - this.since))));
    }
    this.changed();
    return result;
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.since = undefined;
    // A flush releases the current queue. Edits arriving during its writes can start a new debounce.
    this.ready = this.pending.length;
    while (this.ready || this.running) {
      if (this.paused) {
        await this.paused;
        continue;
      }
      if (!this.running) {
        this.running = this.drain().finally(() => {
          this.running = undefined;
          this.changed();
        });
        this.changed();
      }
      await this.running;
    }
  }

  private async drain() {
    // Let flush publish the in-flight state before invoking a writer.
    await Promise.resolve();
    while (this.ready && !this.paused) {
      const job = this.pending.shift()!;
      this.ready--;
      try {
        await this.write(job.key, job.operations);
        job.done.forEach(resolve => resolve());
      } catch (error) {
        job.failed.forEach(reject => reject(error));
      }
    }
  }
}
