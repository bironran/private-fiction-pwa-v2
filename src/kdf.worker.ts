import { argon2id } from 'hash-wasm';
import { profile } from './crypto';

self.onmessage = async ({ data }: MessageEvent<{ password: Uint8Array<ArrayBuffer>; salt: Uint8Array<ArrayBuffer> }>) => {
  try {
    const key = await argon2id({ ...profile, password: data.password, salt: data.salt, outputType: 'binary' });
    self.postMessage(key);
    key.fill(0);
  } catch {
    self.postMessage(null);
  } finally {
    data.password.fill(0);
  }
};
