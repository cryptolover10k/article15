// tests/zipsafety.test.ts — unit tests for lib/zip-safety.ts (spec §3.3).
//
// Run with: npm test  (node --test, built-in runner, no dependencies)
// The test helper builds real zip files in memory so listZipEntries is
// exercised against actual central-directory bytes, not fixtures.

import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkZipEntries,
  listZipEntries,
  type ZipEntryInfo,
} from "../lib/zip-safety.ts";

/* ---------- tiny zip builder (stored + deflated entries) ---------- */

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface TestEntry {
  name: string;
  data: Buffer;
  method?: 0 | 8; // 0 = stored, 8 = deflate
  /** Override the sizes written to the central directory (to craft
   *  a lying directory without needing matching entry data). */
  centralSizes?: { compressed: number; uncompressed: number };
}

/** Build a minimal zip. Set zip64 to emit a Zip64 EOCD record + locator
 *  with 0xFFFF sentinels in the plain EOCD (real values in the record). */
function buildZip(entries: TestEntry[], zip64 = false): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const method = entry.method ?? 0;
    const data =
      method === 8 ? deflateRawSync(entry.data) : entry.data;
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    const sizes = entry.centralSizes ?? {
      compressed: data.length,
      uncompressed: entry.data.length,
    };
    if (zip64) {
      // Sentinels in the plain headers; real values go in the Zip64
      // extra field (uncompressed first, then compressed).
      central.writeUInt32LE(0xffffffff, 20);
      central.writeUInt32LE(0xffffffff, 24);
    } else {
      central.writeUInt32LE(sizes.compressed, 20);
      central.writeUInt32LE(sizes.uncompressed, 24);
    }
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(zip64 ? 20 : 0, 30); // extra length
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);
    if (zip64) {
      const extra = Buffer.alloc(20);
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(16, 2);
      extra.writeBigUInt64LE(BigInt(sizes.uncompressed), 4);
      extra.writeBigUInt64LE(BigInt(sizes.compressed), 12);
      centralParts.push(extra);
    }
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centralParts);
  const cdOffset = offset;
  const count = entries.length;
  const parts: Buffer[] = [...localParts, cd];
  if (zip64) {
    const zip64Eocd = Buffer.alloc(56);
    zip64Eocd.writeUInt32LE(0x06064b50, 0);
    zip64Eocd.writeBigUInt64LE(44n, 4); // size of record after this field
    zip64Eocd.writeUInt16LE(45, 12);
    zip64Eocd.writeUInt16LE(45, 14);
    zip64Eocd.writeBigUInt64LE(BigInt(count), 32);
    zip64Eocd.writeBigUInt64LE(BigInt(cd.length), 40);
    zip64Eocd.writeBigUInt64LE(BigInt(cdOffset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(cdOffset + cd.length), 8);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0xffff, 8);
    eocd.writeUInt16LE(0xffff, 10);
    eocd.writeUInt32LE(0xffffffff, 12);
    eocd.writeUInt32LE(0xffffffff, 16);
    parts.push(zip64Eocd, locator, eocd);
  } else {
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(count, 8);
    eocd.writeUInt16LE(count, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    parts.push(eocd);
  }
  return Buffer.concat(parts);
}

async function withTempZip(
  buf: Buffer,
  fn: (path: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "article15-zip-test-"));
  try {
    const path = join(dir, "test.zip");
    await writeFile(path, buf);
    await fn(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/* ---------- listZipEntries: real central-directory parsing ---------- */

test("listZipEntries reads stored and deflated entries", async () => {
  const zip = buildZip([
    { name: "a.txt", data: Buffer.from("hello") },
    {
      name: "dir/b.json",
      data: Buffer.from(JSON.stringify({ x: 1 })),
      method: 8,
    },
  ]);
  await withTempZip(zip, async (path) => {
    const entries = await listZipEntries(path);
    assert.equal(entries.length, 2);
    assert.equal(entries[0].name, "a.txt");
    assert.equal(entries[0].uncompressedSize, 5);
    assert.equal(entries[0].compressedSize, 5);
    assert.equal(entries[1].name, "dir/b.json");
    assert.equal(entries[1].uncompressedSize, 7);
    assert.ok(entries[1].compressedSize > 0);
  });
});

test("listZipEntries reads a Zip64 EOCD", async () => {
  const zip = buildZip(
    [{ name: "a.txt", data: Buffer.from("hello") }],
    true,
  );
  await withTempZip(zip, async (path) => {
    const entries = await listZipEntries(path);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].name, "a.txt");
    assert.equal(entries[0].uncompressedSize, 5);
  });
});

test("listZipEntries throws a safe message for a non-zip", async () => {
  await withTempZip(Buffer.from("this is not a zip at all"), async (path) => {
    await assert.rejects(
      () => listZipEntries(path),
      /isn't a \.zip we can open safely/,
    );
  });
});

/* ---------- checkZipEntries: the rules (spec §3.3) ---------- */

function entry(
  name: string,
  uncompressedSize: number,
  compressedSize = uncompressedSize,
): ZipEntryInfo {
  return { name, uncompressedSize, compressedSize };
}

test("checkZipEntries passes a normal export", () => {
  const result = checkZipEntries([
    entry("README.txt", 1200),
    entry("data.json", 5000, 1200),
  ]);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.totalUncompressedBytes, 6200);
});

test("checkZipEntries rejects more than 20,000 entries", () => {
  const entries = Array.from({ length: 20_001 }, (_, i) =>
    entry(`f${i}.txt`, 1),
  );
  const result = checkZipEntries(entries);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /20,001 entries/);
});

test("checkZipEntries rejects a compression ratio over 200:1", () => {
  const result = checkZipEntries([entry("bomb.txt", 100_000, 100)]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /200:1/);
});

test("checkZipEntries allows exactly 200:1", () => {
  const result = checkZipEntries([entry("ok.txt", 200_000, 1_000)]);
  assert.equal(result.ok, true);
});

test("checkZipEntries rejects zero compressed bytes with real content", () => {
  const result = checkZipEntries([entry("weird.txt", 100, 0)]);
  assert.equal(result.ok, false);
});

test("checkZipEntries rejects a total over 10 GB", () => {
  const gb = 1024 * 1024 * 1024;
  const result = checkZipEntries([
    entry("a.bin", 6 * gb, 6 * gb),
    entry("b.bin", 5 * gb, 5 * gb),
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /10 GB/);
});

test("checkZipEntries rejects absolute paths", () => {
  for (const name of ["/etc/passwd", "\\Windows\\x", "C:/evil.txt"]) {
    const result = checkZipEntries([entry(name, 10)]);
    assert.equal(result.ok, false, name);
  }
});

test("checkZipEntries rejects .. segments", () => {
  for (const name of ["../evil.txt", "a/../../evil.txt", "a\\..\\evil.txt"]) {
    const result = checkZipEntries([entry(name, 10)]);
    assert.equal(result.ok, false, name);
  }
});

test("checkZipEntries allows a directory entry with zero sizes", () => {
  const result = checkZipEntries([entry("folder/", 0, 0)]);
  assert.equal(result.ok, true);
});

test("checkZipEntries rejects an entry with an empty name", () => {
  const result = checkZipEntries([entry("", 100, 50), entry("ok.json", 10)]);
  assert.equal(result.ok, false);
});
