// lib/zip-safety.ts — zip safety checks, spec §3.3.
//
// Before unzipping, list the archive's central directory and reject
// archives with > 20,000 entries, total uncompressed size > 10 GB, any
// entry with a compression ratio > 200:1, absolute paths, or `..` segments.
//
// The parser reads ONLY the central directory (no entry data is
// decompressed on the API server — unzipping happens inside the sandbox).
// It understands the standard end-of-central-directory record and the
// Zip64 EOCD record/locator, so large real-world exports parse too.
// Multi-disk archives are rejected (unsupported, and never produced by
// a data-export download).

import { open } from "node:fs/promises";

export const ZIP_LIMITS = {
  MAX_ENTRIES: 20_000,
  MAX_TOTAL_UNCOMPRESSED_BYTES: 10 * 1024 * 1024 * 1024, // 10 GB
  MAX_COMPRESSION_RATIO: 200,
} as const;

export interface ZipEntryInfo {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
}

export type ZipSafetyCheck =
  | {
      ok: true;
      entries: ZipEntryInfo[];
      totalUncompressedBytes: number;
    }
  | { ok: false; reason: string };

function isAbsolutePath(name: string): boolean {
  return (
    name.startsWith("/") ||
    name.startsWith("\\") ||
    /^[A-Za-z]:/.test(name)
  );
}

function hasDotDotSegment(name: string): boolean {
  return name.split(/[/\\]/).includes("..");
}

/** Pure check over an entry list (no I/O) — the unit-testable core. */
export function checkZipEntries(entries: ZipEntryInfo[]): ZipSafetyCheck {
  if (entries.length > ZIP_LIMITS.MAX_ENTRIES) {
    return {
      ok: false,
      reason: `Archive has ${entries.length.toLocaleString("en-US")} entries, over the limit of ${ZIP_LIMITS.MAX_ENTRIES.toLocaleString("en-US")}.`,
    };
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.name.trim() === "") {
      return {
        ok: false,
        reason: "Archive contains an entry with an empty name.",
      };
    }
    if (isAbsolutePath(entry.name)) {
      return {
        ok: false,
        reason: `Archive contains an absolute path (${entry.name}).`,
      };
    }
    if (hasDotDotSegment(entry.name)) {
      return {
        ok: false,
        reason: `Archive contains a path that escapes its folder (${entry.name}).`,
      };
    }
    total += entry.uncompressedSize;
    if (total > ZIP_LIMITS.MAX_TOTAL_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        reason: `Archive would expand to over 10 GB uncompressed.`,
      };
    }
    // A stored (uncompressed) entry has ratio 1. A compressed entry with
    // 0 compressed bytes but real content is a bomb by definition.
    if (entry.uncompressedSize > 0 && entry.compressedSize === 0) {
      return {
        ok: false,
        reason: `Entry ${entry.name} claims data with no compressed bytes.`,
      };
    }
    if (
      entry.compressedSize > 0 &&
      entry.uncompressedSize / entry.compressedSize >
        ZIP_LIMITS.MAX_COMPRESSION_RATIO
    ) {
      return {
        ok: false,
        reason: `Entry ${entry.name} compresses by more than 200:1.`,
      };
    }
  }
  return { ok: true, entries, totalUncompressedBytes: total };
}

const EOCD_SIG = 0x06054b50;
const EOCD_MIN_SIZE = 22;
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CENTRAL_SIG = 0x02014b50;
const MAX_EOCD_SEARCH = 64 * 1024 + EOCD_MIN_SIZE; // comment is at most 64 KiB
const MAX_CENTRAL_DIR_BYTES = 64 * 1024 * 1024; // 20k entries ≈ 1.2 MB; far above that is hostile

/** Find the end-of-central-directory record in a buffer. Returns the
 *  offset of the EOCD signature, or -1 when the buffer is not a zip. */
function findEocd(buf: Buffer): number {
  const from = Math.max(0, buf.length - MAX_EOCD_SEARCH);
  for (let i = buf.length - EOCD_MIN_SIZE; i >= from; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + EOCD_MIN_SIZE + commentLen === buf.length) return i;
    }
  }
  return -1;
}

/** Parse one Zip64 extra field (header id 0x0001). Values appear in the
 *  fixed order uncompressed, compressed, local offset, disk — but only
 *  for the fields that were 0xFFFFFFFF in the central header. */
function parseZip64Extra(
  extra: Buffer,
  wantUncompressed: boolean,
  wantCompressed: boolean,
): { uncompressed?: number; compressed?: number } {
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const id = extra.readUInt16LE(offset);
    const size = extra.readUInt16LE(offset + 2);
    offset += 4;
    if (offset + size > extra.length) break;
    if (id === 0x0001) {
      let p = offset;
      const out: { uncompressed?: number; compressed?: number } = {};
      if (wantUncompressed && p + 8 <= offset + size) {
        out.uncompressed = Number(extra.readBigUInt64LE(p));
        p += 8;
      }
      if (wantCompressed && p + 8 <= offset + size) {
        out.compressed = Number(extra.readBigUInt64LE(p));
        p += 8;
      }
      return out;
    }
    offset += size;
  }
  return {};
}

/** List the entries of a zip file by reading its central directory.
 *  Throws a plain Error with a user-safe message when the file is not
 *  a readable zip (missing EOCD, truncated directory, multi-disk). */
export async function listZipEntries(filePath: string): Promise<ZipEntryInfo[]> {
  const handle = await open(filePath, "r");
  try {
    const { size } = await handle.stat();
    if (size < EOCD_MIN_SIZE) {
      throw new Error("That file isn't a .zip we can open safely.");
    }
    const tailLen = Math.min(size, MAX_EOCD_SEARCH);
    const tail = Buffer.alloc(tailLen);
    await handle.read(tail, 0, tailLen, size - tailLen);
    const eocdAt = findEocd(tail);
    if (eocdAt === -1) {
      throw new Error("That file isn't a .zip we can open safely.");
    }
    const eocd = tail.subarray(eocdAt);
    let cdOffset = eocd.readUInt32LE(16);
    let cdSize = eocd.readUInt32LE(12);
    let entryCount = eocd.readUInt16LE(10);
    const disk = eocd.readUInt16LE(4);
    const cdDisk = eocd.readUInt16LE(6);
    if (disk !== 0 || cdDisk !== 0) {
      throw new Error("Multi-disk archives are not supported.");
    }
    // Zip64: counts/sizes are 0xFFFF/0xFFFFFFFF sentinels; the real
    // values live in the Zip64 EOCD record, found via its locator.
    if (
      entryCount === 0xffff ||
      cdSize === 0xffffffff ||
      cdOffset === 0xffffffff
    ) {
      const locatorAt = eocdAt - 20;
      if (
        locatorAt < 0 ||
        tail.readUInt32LE(locatorAt) !== ZIP64_EOCD_LOCATOR_SIG
      ) {
        throw new Error("That file isn't a .zip we can open safely.");
      }
      const zip64Offset = Number(tail.readBigUInt64LE(locatorAt + 8));
      const zip64Head = Buffer.alloc(56);
      await handle.read(zip64Head, 0, 56, zip64Offset);
      if (zip64Head.readUInt32LE(0) !== ZIP64_EOCD_SIG) {
        throw new Error("That file isn't a .zip we can open safely.");
      }
      entryCount = Number(zip64Head.readBigUInt64LE(32));
      cdSize = Number(zip64Head.readBigUInt64LE(40));
      cdOffset = Number(zip64Head.readBigUInt64LE(48));
    }
    if (entryCount > ZIP_LIMITS.MAX_ENTRIES) {
      // Short-circuit before reading a hostile directory; the pure
      // check below would reject it too, but only after the read.
      throw new Error(
        `Archive has ${entryCount.toLocaleString("en-US")} entries, over the limit of ${ZIP_LIMITS.MAX_ENTRIES.toLocaleString("en-US")}.`,
      );
    }
    if (cdSize > MAX_CENTRAL_DIR_BYTES) {
      throw new Error("That file isn't a .zip we can open safely.");
    }
    const cd = Buffer.alloc(cdSize);
    await handle.read(cd, 0, cdSize, cdOffset);
    const entries: ZipEntryInfo[] = [];
    let p = 0;
    for (let i = 0; i < entryCount; i++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== CENTRAL_SIG) {
        throw new Error("That file isn't a .zip we can open safely.");
      }
      const flags = cd.readUInt16LE(p + 8);
      let compressedSize = cd.readUInt32LE(p + 20);
      let uncompressedSize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      const nameStart = p + 46;
      const extraStart = nameStart + nameLen;
      if (extraStart + extraLen + commentLen > cd.length) {
        throw new Error("That file isn't a .zip we can open safely.");
      }
      const nameBuf = cd.subarray(nameStart, nameStart + nameLen);
      const name = (flags & 0x800
        ? nameBuf.toString("utf8")
        : nameBuf.toString("latin1")
      ).replace(/\\/g, "/");
      if (
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff
      ) {
        const extra = cd.subarray(extraStart, extraStart + extraLen);
        const z64 = parseZip64Extra(
          extra,
          uncompressedSize === 0xffffffff,
          compressedSize === 0xffffffff,
        );
        if (z64.uncompressed !== undefined) uncompressedSize = z64.uncompressed;
        if (z64.compressed !== undefined) compressedSize = z64.compressed;
      }
      entries.push({ name, compressedSize, uncompressedSize });
      p = extraStart + extraLen + commentLen;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

/** List + check in one step: the call the upload route uses. */
export async function checkZipFile(filePath: string): Promise<ZipSafetyCheck> {
  const entries = await listZipEntries(filePath);
  return checkZipEntries(entries);
}
