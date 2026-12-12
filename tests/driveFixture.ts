type Stored = { metadata: { id: string; appProperties: Record<string, string>; parents: string[] }; body: string; modifiedTime: string };

export class DriveFixture {
  constructor(private readonly namespaces = ['private-fiction-v2/1']) {}
  readonly files = new Map<string, Stored>();
  readonly events: { method: string; file?: string; slot?: string; bytes?: number }[] = [];
  readonly purgeSlots = new Set<string>();
  private generated = 0;
  lose?: 'before' | 'after';
  private lostRead?: string;
  private json(value: unknown) { return { status: 200, body: JSON.stringify(value) }; }

  async request(input: string, method: string, body = ''): Promise<{ status: number; body?: string }> {
    const url = new URL(input);
    if (url.pathname.endsWith('/generateIds')) {
      if (url.searchParams.get('space') !== 'appDataFolder') throw new Error('Wrong Drive space');
      this.events.push({ method: 'ids' });
      return this.json({ ids: Array.from({ length: Number(url.searchParams.get('count')) }, () => `fixture-${++this.generated}`) });
    }
    if (url.pathname === '/upload/drive/v3/files') {
      const [metadata, payload] = body.split('\r\n\r\n').slice(1);
      const record = JSON.parse(metadata.split('\r\n')[0]) as Stored['metadata'];
      const media = payload.split('\r\n')[0];
      if (record.parents[0] !== 'appDataFolder' || !this.namespaces.includes(record.appProperties.pfNamespace)) throw new Error('Wrong Drive namespace');
      this.events.push({ method, file: record.id, slot: record.appProperties.pfSlot, bytes: media.length });
      if (this.files.has(record.id)) return { status: 409 };
      const failure = this.lose;
      this.lose = undefined;
      if (failure === 'after') this.lostRead = record.id;
      if (failure !== 'before') this.files.set(record.id, { metadata: record, modifiedTime: new Date(1000 * this.files.size).toISOString(), body: media });
      return failure ? { status: 503 } : this.json({ id: record.id });
    }
    if (url.pathname === '/drive/v3/files') {
      if (url.searchParams.get('spaces') !== 'appDataFolder') throw new Error('Wrong Drive space');
      const filters = [...(url.searchParams.get('q') ?? '').matchAll(/key='([^']+)' and value='([^']+)'/g)];
      this.events.push({ method: 'list', slot: filters.find(([, key]) => key === 'pfSlot')?.[2] });
      return this.json({ files: [...this.files.values()].filter(file => filters.every(([, key, value]) => file.metadata.appProperties[key] === value))
        .map(file => ({ id: file.metadata.id, modifiedTime: file.modifiedTime, appProperties: file.metadata.appProperties })) });
    }
    const file = url.pathname.split('/').at(-1)!;
    const record = this.files.get(file);
    const slot = record?.metadata.appProperties.pfSlot;
    if (method === 'DELETE') {
      if (slot && slot !== '3' && !slot.startsWith('2.2/') && !this.purgeSlots.has(slot)) throw new Error('Unexpected author file deletion');
      this.events.push({ method, file, slot });
      return { status: this.files.delete(file) ? 204 : 404 };
    }
    if (url.searchParams.get('alt') === 'media') {
      if (this.lostRead === file) {
        this.lostRead = undefined;
        this.events.push({ method: 'media', file, slot, bytes: 0 });
        return { status: 503 };
      }
      this.events.push({ method: 'media', file, slot, bytes: record?.body.length ?? 0 });
      return record ? { status: 200, body: record.body } : { status: 404 };
    }
    this.events.push({ method: 'metadata', file, slot });
    return record ? this.json({ id: file, trashed: false }) : { status: 404 };
  }

  fetch: typeof fetch = async (input, init) => {
    if (!(new Headers(init?.headers).get('Authorization') ?? '').startsWith('Bearer fixture-')) throw new Error('Missing test OAuth');
    const response = await this.request(String(input), init?.method ?? 'GET', init?.body instanceof Blob ? await init.body.text() : '');
    return new Response(response.body, { status: response.status });
  };
}
