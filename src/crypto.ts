export const namespace = 'private-fiction-v2/1';
export const profile = { parallelism: 1, iterations: 3, memorySize: 65_536, hashLength: 32 } as const;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value));
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const gcm = (iv: Uint8Array<ArrayBuffer>, associated: unknown) => ({ name: 'AES-GCM', iv, additionalData: bytes(associated), tagLength: 128 });
export type Envelope = { format?: 2 | 3; key: string; revision: number; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
export type Header = { version: 1; vault: string; salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; wrapped: ArrayBuffer };

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const passwordBytes = encoder.encode(password);
  let key: Uint8Array<ArrayBuffer>;
  try {
    if (typeof Worker === 'undefined') {
      const { argon2id } = await import('hash-wasm');
      key = new Uint8Array(await argon2id({ ...profile, password: passwordBytes, salt, outputType: 'binary' }));
    } else {
      const worker = new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module' });
      try {
        key = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
          worker.onmessage = ({ data }) => data ? resolve(data) : reject(new Error('Unable to derive vault key'));
          worker.onerror = () => reject(new Error('Unable to start key derivation'));
          worker.postMessage({ password: passwordBytes, salt });
        });
      } finally {
        worker.terminate();
      }
    }
    try {
      return await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
    } finally {
      key.fill(0);
    }
  } finally {
    passwordBytes.fill(0);
  }
}

const headerData = (header: Omit<Header, 'wrapped'>) => [namespace, 'header', header.version, header.vault, [...header.salt], profile];
const importRoot = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function makeVault(password: string) {
  const fields = { version: 1 as const, vault: crypto.randomUUID(), salt: random(16), iv: random(12) };
  const key = await passwordKey(password, fields.salt);
  const raw = random(32);
  try {
    const wrapped = await crypto.subtle.encrypt(gcm(fields.iv, headerData(fields)), key, raw);
    return { header: { ...fields, wrapped }, root: await importRoot(raw) };
  } finally {
    raw.fill(0);
  }
}

export async function unlockVault(password: string, header: Header) {
  try {
    if (header.version !== 1 || !/^[a-f0-9-]{36}$/.test(header.vault) || header.salt.length !== 16 || header.iv.length !== 12 || header.wrapped.byteLength !== 48) throw new Error();
    const key = await passwordKey(password, header.salt);
    const raw = new Uint8Array(await crypto.subtle.decrypt(gcm(header.iv, headerData(header)), key, header.wrapped));
    try {
      return await importRoot(raw);
    } finally {
      raw.fill(0);
    }
  } catch {
    throw new Error('Unable to unlock this vault');
  }
}

export class VaultCipher {
  constructor(readonly vault: string, private root: CryptoKey | undefined) {}

  clear() { this.root = undefined; }

  async seal(key: string, revision: number, value: unknown, format?: 2 | 3): Promise<Envelope> {
    if (!this.root) throw new Error('Vault is locked');
    const iv = random(12);
    const data = await crypto.subtle.encrypt(gcm(iv, this.associated(key, revision, format)), this.root, bytes(value));
    return { key, revision, iv, data, ...(format && { format }) };
  }

  async open<T>(envelope: Envelope, key: string, revision = envelope.revision): Promise<T> {
    if (!this.root) throw new Error('Vault is locked');
    if (envelope.key !== key || envelope.revision !== revision || !Number.isSafeInteger(revision) || revision < 1 || envelope.iv.length !== 12) throw new Error('Invalid encrypted record');
    if (envelope.format !== undefined && envelope.format !== 2 && envelope.format !== 3) throw new Error('This record requires a newer version of Private Fiction.');
    const value = await crypto.subtle.decrypt(gcm(envelope.iv, this.associated(key, revision, envelope.format)), this.root, envelope.data);
    return JSON.parse(decoder.decode(value)) as T;
  }
  private associated(key: string, revision: number, format?: 2 | 3) {
    return [namespace, this.vault, key, revision, ...(format ? [format] : [])];
  }
}
