import type { Envelope, Header } from './crypto';

function base64(value: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  const blocks: string[] = [];
  // A multiple of three keeps padding at the end of the final block only.
  for (let offset = 0; offset < bytes.length; offset += 24_576) {
    blocks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24_576))));
  }
  return blocks.join('');
}
function binary(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > Math.ceil(limit / 3) * 4) throw new Error('Invalid encrypted data');
  const decoded = atob(value);
  if (decoded.length > limit) throw new Error('Invalid encrypted data');
  const result = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) result[index] = decoded.charCodeAt(index);
  return result;
}
export type WireEnvelope = { format?: 2 | 3; key: string; revision: number; iv: string; data: string };
export type WireHeader = { version: 1; vault: string; salt: string; iv: string; wrapped: string };
export const recordLimit = 80_000_000;
export const encodeRecord = ({ key, revision, iv, data, format }: Envelope): WireEnvelope => ({ key, revision, iv: base64(iv), data: base64(data), ...(format && { format }) });
export const encodeHeader = (header: Header): WireHeader => ({
  version: 1, vault: header.vault, salt: base64(header.salt), iv: base64(header.iv), wrapped: base64(header.wrapped),
});
export function decodeRecord(value: WireEnvelope): Envelope {
  if (!value || typeof value.key !== 'string' || value.key.length > 256 || !Number.isSafeInteger(value.revision) || value.revision < 1) {
    throw new Error('Invalid encrypted record');
  }
  const iv = binary(value.iv, 12);
  const data = binary(value.data, recordLimit);
  if (iv.length !== 12 || data.length < 16) throw new Error('Invalid encrypted record');
  if (value.format !== undefined && value.format !== 2 && value.format !== 3) throw new Error('This record requires a newer version of Private Fiction.');
  return { key: value.key, revision: value.revision, iv, data: data.buffer, ...(value.format && { format: value.format }) };
}
export function decodeHeader(value: WireHeader): Header {
  if (!value || value.version !== 1 || !/^[a-f0-9-]{36}$/.test(value.vault)) throw new Error('Invalid vault header');
  return { version: 1, vault: value.vault, salt: binary(value.salt, 16), iv: binary(value.iv, 12), wrapped: binary(value.wrapped, 48).buffer };
}
