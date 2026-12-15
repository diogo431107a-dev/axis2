// A zip writer for attachments: files are stored as they are (no compression: pictures and PDFs
// are compressed already), read in chunks so memory stays small, and the ZIP64 extensions are
// used only when a file, an offset or the count passes the old limits (4 GiB, 65,535 entries).
// Written to a file, not a stream, so each entry's CRC is filled in once its bytes are read.
import { open, type FileHandle } from "node:fs/promises";
import { crc32 } from "node:zlib";

export interface ZipEntry {
  /** The name inside the zip: "id/photo.jpg". Forward slashes make folders. */
  name: string;
  /** The file to read. */
  path: string;
  /** Its size in bytes, which must not change while it is read. */
  size: number;
  /** Shown as the file's date. Default: now. */
  modifiedAt?: Date;
}

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;
const CHUNK = 1024 * 1024;
const UTF8_NAMES = 0x0800;

/** MS-DOS date and time, as zip keeps them: local time, 2-second steps, from 1980. */
function dosDateTime(d: Date): { date: number; time: number } {
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return {
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  };
}

interface Written {
  name: Buffer;
  crc: number;
  size: number;
  offset: number;
  date: number;
  time: number;
}

/** Writes `entries` into a new zip file at `file`. Throws if a file can't be read or changed size. */
export async function writeZip(entries: Iterable<ZipEntry>, file: string): Promise<void> {
  const out = await open(file, "w", 0o600);
  try {
    let pos = 0;
    const put = async (buf: Buffer) => {
      await out.write(buf, 0, buf.length, pos);
      pos += buf.length;
    };
    const written: Written[] = [];

    for (const entry of entries) {
      const name = Buffer.from(entry.name, "utf8");
      if (name.length === 0 || name.length > MAX16) throw new Error(`Bad name in zip: ${entry.name}`);
      const { date, time } = dosDateTime(entry.modifiedAt ?? new Date());
      const offset = pos;
      const big = entry.size >= MAX32;

      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(big ? 45 : 20, 4); // version needed
      header.writeUInt16LE(UTF8_NAMES, 6);
      header.writeUInt16LE(0, 8); // stored
      header.writeUInt16LE(time, 10);
      header.writeUInt16LE(date, 12);
      header.writeUInt32LE(0, 14); // CRC, filled in below
      header.writeUInt32LE(big ? MAX32 : entry.size, 18);
      header.writeUInt32LE(big ? MAX32 : entry.size, 22);
      header.writeUInt16LE(name.length, 26);
      header.writeUInt16LE(big ? 20 : 0, 28);
      const extra = Buffer.alloc(big ? 20 : 0);
      if (big) {
        extra.writeUInt16LE(0x0001, 0);
        extra.writeUInt16LE(16, 2);
        extra.writeBigUInt64LE(BigInt(entry.size), 4);
        extra.writeBigUInt64LE(BigInt(entry.size), 12);
      }
      await put(Buffer.concat([header, name, extra]));

      const crc = await copy(entry, out, pos);
      pos += entry.size;
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32LE(crc, 0);
      await out.write(crcBuf, 0, 4, offset + 14);
      written.push({ name, crc, size: entry.size, offset, date, time });
    }

    // Central directory, written in batches
    const cdStart = pos;
    let batch: Buffer[] = [];
    let batchBytes = 0;
    const add = async (buf: Buffer) => {
      batch.push(buf);
      batchBytes += buf.length;
      if (batchBytes >= CHUNK) await flush();
    };
    const flush = async () => {
      if (batch.length === 0) return;
      await put(Buffer.concat(batch));
      batch = [];
      batchBytes = 0;
    };
    for (const w of written) {
      const bigSize = w.size >= MAX32;
      const bigOffset = w.offset >= MAX32;
      const extraLen = (bigSize ? 16 : 0) + (bigOffset ? 8 : 0);
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE((3 << 8) | 45, 4); // made by: Unix, zip 4.5
      header.writeUInt16LE(extraLen > 0 ? 45 : 20, 6);
      header.writeUInt16LE(UTF8_NAMES, 8);
      header.writeUInt16LE(0, 10);
      header.writeUInt16LE(w.time, 12);
      header.writeUInt16LE(w.date, 14);
      header.writeUInt32LE(w.crc, 16);
      header.writeUInt32LE(bigSize ? MAX32 : w.size, 20);
      header.writeUInt32LE(bigSize ? MAX32 : w.size, 24);
      header.writeUInt16LE(w.name.length, 28);
      header.writeUInt16LE(extraLen > 0 ? extraLen + 4 : 0, 30);
      header.writeUInt16LE(0, 32); // comment
      header.writeUInt16LE(0, 34); // disk
      header.writeUInt16LE(0, 36); // internal attributes
      header.writeUInt32LE((0o100644 << 16) >>> 0, 38); // a regular file, rw-r--r--
      header.writeUInt32LE(bigOffset ? MAX32 : w.offset, 42);
      await add(header);
      await add(w.name);
      if (extraLen > 0) {
        const extra = Buffer.alloc(extraLen + 4);
        extra.writeUInt16LE(0x0001, 0);
        extra.writeUInt16LE(extraLen, 2);
        let at = 4;
        if (bigSize) {
          extra.writeBigUInt64LE(BigInt(w.size), at);
          extra.writeBigUInt64LE(BigInt(w.size), at + 8);
          at += 16;
        }
        if (bigOffset) extra.writeBigUInt64LE(BigInt(w.offset), at);
        await add(extra);
      }
    }
    await flush();
    const cdSize = pos - cdStart;

    const zip64 = written.length >= MAX16 || cdStart >= MAX32 || cdSize >= MAX32;
    if (zip64) {
      const record = Buffer.alloc(56);
      const recordAt = pos;
      record.writeUInt32LE(0x06064b50, 0);
      record.writeBigUInt64LE(44n, 4);
      record.writeUInt16LE((3 << 8) | 45, 12);
      record.writeUInt16LE(45, 14);
      record.writeUInt32LE(0, 16);
      record.writeUInt32LE(0, 20);
      record.writeBigUInt64LE(BigInt(written.length), 24);
      record.writeBigUInt64LE(BigInt(written.length), 32);
      record.writeBigUInt64LE(BigInt(cdSize), 40);
      record.writeBigUInt64LE(BigInt(cdStart), 48);
      await put(record);
      const locator = Buffer.alloc(20);
      locator.writeUInt32LE(0x07064b50, 0);
      locator.writeUInt32LE(0, 4);
      locator.writeBigUInt64LE(BigInt(recordAt), 8);
      locator.writeUInt32LE(1, 16);
      await put(locator);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(zip64 ? MAX16 : written.length, 8);
    end.writeUInt16LE(zip64 ? MAX16 : written.length, 10);
    end.writeUInt32LE(zip64 ? MAX32 : cdSize, 12);
    end.writeUInt32LE(zip64 ? MAX32 : cdStart, 16);
    end.writeUInt16LE(0, 20);
    await put(end);
  } finally {
    await out.close();
  }
}

/** Copies the entry's bytes into `out` at `at` and returns their CRC-32. */
async function copy(entry: ZipEntry, out: FileHandle, at: number): Promise<number> {
  const src = await open(entry.path, "r");
  try {
    const buf = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(entry.size, 1)));
    let crc = 0;
    let done = 0;
    while (done < entry.size) {
      const { bytesRead } = await src.read(buf, 0, Math.min(buf.length, entry.size - done), null);
      if (bytesRead === 0) throw new Error(`${entry.path} became shorter while it was zipped`);
      const chunk = buf.subarray(0, bytesRead);
      crc = crc32(chunk, crc);
      await out.write(chunk, 0, bytesRead, at + done);
      done += bytesRead;
    }
    const { bytesRead } = await src.read(Buffer.alloc(1), 0, 1, null);
    if (bytesRead !== 0) throw new Error(`${entry.path} grew while it was zipped`);
    return crc;
  } finally {
    await src.close();
  }
}
