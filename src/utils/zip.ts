/**
 * Minimal ZIP reader/writer (store method only) for on-device HearthBox backups.
 * No dependencies. Photos and audio are already compressed, so storing is fine.
 * The reader enforces entry-count, per-entry, and total size limits and rejects
 * path traversal, encrypted entries, ZIP64, and compressed entries.
 */

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

export interface ZipReadLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function isSafeZipName(name: string): boolean {
  if (!name || name.length > 200) return false;
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0')) return false;
  if (/^[a-zA-Z]:/.test(name)) return false;
  return name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

export function buildZip(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    if (!isSafeZipName(entry.name)) throw new Error('Unsafe ZIP entry name: ' + entry.name);
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true); // 1980-01-01
    lv.setUint32(14, crc, true);
    lv.setUint32(18, entry.data.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, entry.data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + entry.data.length;
  }
  const centralSize = centrals.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let p = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

export type ZipReadResult = { ok: true; entries: ZipEntry[] } | { ok: false; reason: string };

/** Location of one stored ZIP entry. The payload is not copied until it is read. */
export interface ZipEntryIndex {
  name: string;
  dataStart: number;
  size: number;
  crc: number;
}

export type ZipIndexResult = { ok: true; entries: ZipEntryIndex[] } | { ok: false; reason: string };

/** Read the ZIP directory only. Entry payloads stay in the original file bytes. */
export function indexZip(bytes: Uint8Array, limits: ZipReadLimits): ZipIndexResult {
  const bad = (reason: string): ZipIndexResult => ({ ok: false, reason });
  if (bytes.length < 22) return bad('That file is not a HearthBox ZIP backup.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const start = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= start; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return bad('That file is not a HearthBox ZIP backup.');
  const count = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || centralOffset === 0xffffffff) return bad('ZIP64 backups are not supported.');
  if (count > limits.maxEntries) return bad('That backup has too many files (' + count + '). The limit is ' + limits.maxEntries + '.');
  if (centralOffset + centralSize > eocd) return bad('That backup file is damaged.');

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: ZipEntryIndex[] = [];
  const seen = new Set<string>();
  let total = 0;
  let p = centralOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) return bad('That backup file is damaged.');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    if (p + 46 + nameLen > bytes.length) return bad('That backup file is damaged.');
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) return bad('Encrypted backups are not supported.');
    if (method !== 0) return bad('That backup uses compression HearthBox cannot read. Create a new backup from HearthBox.');
    if (compSize !== size || size === 0xffffffff) return bad('That backup file is damaged.');
    if (!isSafeZipName(name)) return bad('That backup contains an unsafe file name.');
    if (seen.has(name)) return bad('That backup contains duplicate files.');
    seen.add(name);
    if (size > limits.maxEntryBytes) return bad('A file inside that backup is too large.');
    total += size;
    if (total > limits.maxTotalBytes) return bad('That backup is too large to restore on this phone.');

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) return bad('That backup file is damaged.');
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + size > centralOffset) return bad('That backup file is damaged.');
    entries.push({ name, dataStart, size, crc });
  }
  return { ok: true, entries };
}

/** View of one entry, checked against its checksum. Does not copy the payload. */
export function readIndexedZipEntry(
  bytes: Uint8Array,
  entry: ZipEntryIndex
): { ok: true; data: Uint8Array } | { ok: false; reason: string } {
  const data = bytes.subarray(entry.dataStart, entry.dataStart + entry.size);
  if (data.length !== entry.size || crc32(data) !== entry.crc) {
    return { ok: false, reason: 'That backup file is damaged (checksum mismatch).' };
  }
  return { ok: true, data };
}

export function readZip(bytes: Uint8Array, limits: ZipReadLimits): ZipReadResult {
  const indexed = indexZip(bytes, limits);
  if (!indexed.ok) return indexed;
  const entries: ZipEntry[] = [];
  for (const entry of indexed.entries) {
    const read = readIndexedZipEntry(bytes, entry);
    if (!read.ok) return read;
    entries.push({ name: entry.name, data: read.data.slice() });
  }
  return { ok: true, entries };
}

/**
 * Random-access view of a ZIP, such as a picked File. Only the requested byte ranges
 * are read, so a large backup never has to be held in memory as one buffer.
 */
export interface ZipByteSource {
  size: number;
  read(start: number, end: number): Promise<Uint8Array>;
}

export function blobByteSource(blob: Blob): ZipByteSource {
  return {
    size: blob.size,
    async read(start: number, end: number) {
      const from = Math.max(0, Math.min(start, blob.size));
      const to = Math.max(from, Math.min(end, blob.size));
      return new Uint8Array(await blob.slice(from, to).arrayBuffer());
    },
  };
}

export class ZipReadCancelled extends Error {
  constructor() {
    super('Backup check cancelled');
    this.name = 'ZipReadCancelled';
  }
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ZipReadCancelled();
}

async function readExact(source: ZipByteSource, start: number, end: number): Promise<Uint8Array | null> {
  if (start < 0 || end > source.size || end < start) return null;
  const data = await source.read(start, end);
  return data.byteLength === end - start ? data : null;
}

/** Same checks as indexZip, reading only the end record, the directory, and each local header. */
export async function indexZipFromSource(
  source: ZipByteSource,
  limits: ZipReadLimits,
  signal?: AbortSignal
): Promise<ZipIndexResult> {
  const bad = (reason: string): ZipIndexResult => ({ ok: false, reason });
  checkCancelled(signal);
  if (source.size < 22) return bad('That file is not a HearthBox ZIP backup.');
  const tailStart = Math.max(0, source.size - 22 - 0xffff);
  const tail = await readExact(source, tailStart, source.size);
  if (!tail) return bad('That backup file is damaged.');
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocdInTail = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) {
      eocdInTail = i;
      break;
    }
  }
  if (eocdInTail < 0) return bad('That file is not a HearthBox ZIP backup.');
  const eocd = tailStart + eocdInTail;
  const count = tv.getUint16(eocdInTail + 10, true);
  const centralSize = tv.getUint32(eocdInTail + 12, true);
  const centralOffset = tv.getUint32(eocdInTail + 16, true);
  if (count === 0xffff || centralOffset === 0xffffffff) return bad('ZIP64 backups are not supported.');
  if (count > limits.maxEntries) return bad('That backup has too many files (' + count + '). The limit is ' + limits.maxEntries + '.');
  if (centralOffset + centralSize > eocd) return bad('That backup file is damaged.');

  // Read through the end of the file, as the in-memory reader bounds names by the file length.
  const central = await readExact(source, centralOffset, source.size);
  if (!central) return bad('That backup file is damaged.');
  const view = new DataView(central.buffer, central.byteOffset, central.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: ZipEntryIndex[] = [];
  const seen = new Set<string>();
  let total = 0;
  let p = 0;
  for (let i = 0; i < count; i++) {
    checkCancelled(signal);
    if (p + 46 > central.length || view.getUint32(p, true) !== 0x02014b50) return bad('That backup file is damaged.');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    if (p + 46 + nameLen > central.length) return bad('That backup file is damaged.');
    const name = decoder.decode(central.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) return bad('Encrypted backups are not supported.');
    if (method !== 0) return bad('That backup uses compression HearthBox cannot read. Create a new backup from HearthBox.');
    if (compSize !== size || size === 0xffffffff) return bad('That backup file is damaged.');
    if (!isSafeZipName(name)) return bad('That backup contains an unsafe file name.');
    if (seen.has(name)) return bad('That backup contains duplicate files.');
    seen.add(name);
    if (size > limits.maxEntryBytes) return bad('A file inside that backup is too large.');
    total += size;
    if (total > limits.maxTotalBytes) return bad('That backup is too large to restore on this phone.');

    if (localOffset + 30 > source.size) return bad('That backup file is damaged.');
    const local = await readExact(source, localOffset, localOffset + 30);
    if (!local) return bad('That backup file is damaged.');
    const lv = new DataView(local.buffer, local.byteOffset, local.byteLength);
    if (lv.getUint32(0, true) !== 0x04034b50) return bad('That backup file is damaged.');
    const lNameLen = lv.getUint16(26, true);
    const lExtraLen = lv.getUint16(28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + size > centralOffset) return bad('That backup file is damaged.');
    entries.push({ name, dataStart, size, crc });
  }
  return { ok: true, entries };
}

/** Read one entry from the source and check its checksum. Only that entry is held in memory. */
export async function readSourceZipEntry(
  source: ZipByteSource,
  entry: ZipEntryIndex,
  signal?: AbortSignal
): Promise<{ ok: true; data: Uint8Array } | { ok: false; reason: string }> {
  checkCancelled(signal);
  const data = await readExact(source, entry.dataStart, entry.dataStart + entry.size);
  checkCancelled(signal);
  if (!data || crc32(data) !== entry.crc) {
    return { ok: false, reason: 'That backup file is damaged (checksum mismatch).' };
  }
  return { ok: true, data };
}
