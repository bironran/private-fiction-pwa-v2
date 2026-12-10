import { Inflate } from 'fflate';
import { newBackgroundPart, type BackgroundPart } from './background';

const mib = 1024 * 1024;
const maxBytes = 20 * mib;
const maxFiles = 300;
const supported = /\.(txt|text|md)$/iu;
const zipError = () => new Error('This ZIP is invalid or uses an unsupported format. Try an ordinary ZIP or select the text files separately.');
const limitError = () => new Error('This import exceeds the 20 MiB or 300-entry safety limit. Select smaller batches of text files.');
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc;
});

function compare(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }
export function naturalBackgroundOrder(a: string, b: string) {
  const left = a.normalize('NFC').split('/');
  const right = b.normalize('NFC').split('/');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const tokens = (part: string) => part.toLowerCase().match(/[0-9]+|[^0-9]+/gu) ?? [];
    const l = tokens(left[i]), r = tokens(right[i]);
    for (let j = 0; j < Math.min(l.length, r.length); j++) {
      const numeric = /^[0-9]/u.test(l[j]) && /^[0-9]/u.test(r[j]);
      const x = numeric ? l[j].replace(/^0+(?=[0-9])/u, '') : l[j];
      const y = numeric ? r[j].replace(/^0+(?=[0-9])/u, '') : r[j];
      const diff = (numeric ? x.length - y.length : 0) || compare(x, y) || (numeric ? l[j].length - r[j].length : 0);
      if (diff) return diff;
    }
    if (l.length !== r.length) return l.length - r.length;
  }
  return left.length - right.length || compare(a, b);
}

function validatePath(path: string) {
  if (!path || path.length > 1024 || /[\u0000-\u001f\u007f\\:]/u.test(path) ||
      path.replace(/\/$/u, '').split('/').some(piece => !piece || piece === '.' || piece === '..')) {
    throw new Error('The import contains an unsafe file path. Choose the text files separately or make a new ZIP.');
  }
}
function decodeText(bytes: Uint8Array) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
    bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (!text.trim() || /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u.test(text)) throw new Error('Not readable text');
  return text;
}
function ignore(path: string) {
  return path.endsWith('/') || path.split('/').includes('__MACOSX') || /(?:^|\/)\.DS_Store$/iu.test(path) || !supported.test(path);
}

type ZipEntry = { path: string; start: number; compressed: number; size: number; stored: boolean; crc: number };
function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  const stop = Math.max(0, bytes.length - 65_557);
  let end = bytes.length - 22;
  for (; end >= stop; end--) if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
  if (end < stop || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) throw zipError();
  const count = u16(end + 10);
  if (count > maxFiles) throw limitError();
  const directory = u32(end + 16);
  if (directory + u32(end + 12) !== end) throw zipError();
  let cursor = directory;
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50 || u16(cursor + 34)) throw zipError();
    const flags = u16(cursor + 8), method = u16(cursor + 10);
    const compressed = u32(cursor + 20), size = u32(cursor + 24);
    const filename = cursor + 46;
    const nameEnd = filename + u16(cursor + 28);
    const next = nameEnd + u16(cursor + 30) + u16(cursor + 32);
    const mode = u32(cursor + 38) >>> 16 & 0xf000;
    const local = u32(cursor + 42);
    if (next > end || local + 30 > directory || u32(local) !== 0x04034b50 ||
        u16(local + 6) !== flags || u16(local + 8) !== method || flags & 0x2041 ||
        (mode && mode !== 0x8000 && mode !== 0x4000)) throw zipError();
    const name = bytes.subarray(filename, nameEnd);
    let path: string;
    try { path = utf8.decode(name); } catch { throw zipError(); }
    validatePath(path);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (u16(local + 26) !== name.length || name.some((byte, k) => bytes[local + 30 + k] !== byte) ||
        start + compressed > directory || (mode === 0x4000 && !path.endsWith('/'))) throw zipError();
    if (!ignore(path) && ![0, 8].includes(method)) throw zipError();
    entries.push({ path, start, compressed, size, stored: method === 0, crc: u32(cursor + 16) });
    cursor = next;
  }
  if (cursor !== end) throw zipError();
  return entries;
}

async function extract(bytes: Uint8Array, entry: ZipEntry, charge: (count: number) => void, signal: AbortSignal) {
  const chunks: Uint8Array[] = [];
  let size = 0, crc = 0xffffffff;
  const append = (chunk: Uint8Array) => {
    charge(chunk.length);
    size += chunk.length;
    for (const value of chunk) crc = crcTable[(crc ^ value) & 255] ^ (crc >>> 8);
    chunks.push(chunk);
  };
  const end = entry.start + entry.compressed;
  if (entry.stored) append(bytes.subarray(entry.start, end));
  else {
    const inflate = new Inflate(append);
    for (let start = entry.start; start < end; start += 1024) {
      signal.throwIfAborted();
      const stop = Math.min(start + 1024, end);
      inflate.push(bytes.subarray(start, stop), stop === end);
      if ((start - entry.start) % (64 * 1024) === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  if (size !== entry.size || ((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw zipError();
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return joined;
}

export type BackgroundImport = { parts: BackgroundPart[]; ignored: string[]; unreadable: string[] };
export async function previewBackgroundImport(files: File[], signal: AbortSignal): Promise<BackgroundImport> {
  if (files.length > maxFiles || files.reduce((total, item) => total + item.size, 0) > maxBytes) throw limitError();
  let entries = 0, expanded = 0;
  const charge = (count: number) => {
    expanded += count;
    if (expanded > maxBytes) throw limitError();
  };
  const result: BackgroundImport = { parts: [], ignored: [], unreadable: [] };
  const add = (path: string, bytes: Uint8Array) => {
    try {
      const text = decodeText(bytes);
      result.parts.push(newBackgroundPart(path.split('/').at(-1)!, text, 'file', path));
    } catch { result.unreadable.push(path); }
  };
  for (const file of files) {
    signal.throwIfAborted();
    validatePath(file.name);
    if (/\.zip$/iu.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      const listing = zipEntries(bytes);
      entries += listing.length;
      if (entries > maxFiles) throw limitError();
      for (const entry of listing) {
        signal.throwIfAborted();
        if (ignore(entry.path)) { if (!entry.path.endsWith('/')) result.ignored.push(entry.path); continue; }
        // A corrupt supported entry rejects the archive. Text decoding errors appear in the preview.
        const content = await extract(bytes, entry, charge, signal);
        add(entry.path, content);
      }
    } else {
      if (++entries > maxFiles) throw limitError();
      if (ignore(file.name)) { result.ignored.push(file.name); continue; }
      charge(file.size);
      add(file.name, new Uint8Array(await file.arrayBuffer()));
    }
  }
  signal.throwIfAborted();
  result.parts.sort((left, right) => naturalBackgroundOrder(left.path!, right.path!));
  return result;
}
