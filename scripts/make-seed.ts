// scripts/make-seed.ts — Tunewave seed export generator (spec §8.1).
//
// Deterministic: same output on every run (seeded PRNG, fixed zip
// timestamps). Run with `npm run seed` (full export) or
// `npm run seed -- --small` (tiny fixture for fast local testing).
//
// Full export (spec §8.1):
//   StreamingHistory_0.json  14,220 plays
//   SearchQueries.json       1,032 searches
//   Inferences.json          61 traits ("taste profile")
//   Playlists.json           38 playlists
//   Payments.csv             24 rows
//   ads_targeting.dat        214 length-prefixed UTF-8 labels
//   README.txt               cover letter — states purposes, categories
//                            and rights; mentions only "trusted
//                            partners"; gives no retention period; does
//                            not explain the taste profile.
//   + filler history shards to reach 87 files / 327,155,712 bytes
//     uncompressed (~312 MB, the figure in the spec §8 example).
//     The filler is one repeated chunk, so the .zip stays small.
//
// The exact numbers matter: on this seed the checks engine must score
// 9 found / 6 missing / 1 unclear out of 16 (spec §5.3/§8.1).

import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const SMALL = process.argv.includes("--small");

const ROOT = resolve(import.meta.dirname, "..");
const STAGING = SMALL
  ? join(ROOT, "seed", "fixture", "tunewave_export")
  : join(ROOT, "seed", "tunewave_export");
const OUT_ZIP = SMALL
  ? join(ROOT, "seed", "fixture", "tunewave-small.zip")
  : join(ROOT, "seed", "tunewave_export.zip");

// Target uncompressed size of the full export (spec §8 example).
const TARGET_TOTAL_BYTES = 327_155_712;

const EXPECTED = {
  plays: 14_220,
  searches: 1_032,
  traits: 61,
  playlists: 38,
  payments: 24,
  adLabels: 214,
  files: SMALL ? 10 : 87,
};

/** mulberry32 — tiny deterministic PRNG. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261211);
function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)];
}
function int(min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

const ARTISTS = [
  "The Midnight Cartographers", "Velvet Static", "June & the Paper Moons",
  "Copperfield Drive", "Analog Sparrows", "The Low Frequencies",
  "Marina Solace", "Glasshouse Choir", "Northern Static", "The Borrowed Hours",
  "Pale Meridian", "DJ Fernweh", "The Saltwater Club", "Iris in Stereo",
  "Mono No Aware", "The Copper Kettles", "Half-Light Parade", "Sable & Pine",
  "The Wandering Metronome", "Luna Park District", "Echoes of Basalt",
  "The Quiet Machines", "Rosalind Grey", "Tidal Assembly", "Fever Dream Club",
  "The Amber Reels", "Slow Arcade", "Night Bus Collective", "The Holloways",
  "Pepper & Smoke", "The Infinite Checkout", "Moss & Marble", "Velvet Canyon",
  "The Paper Satellites", "Indigo Haze", "The Long Way Home", "Cassette Palms",
  "The Winter Oranges", "Modular Heart", "The Silver Lining Co.",
] as const;

const TRACKS = [
  "Neon Cartography", "Paper Moon Rising", "Static Bloom", "The Longest Night Bus",
  "Glasshouse", "Velvet Hour", "Saltwater Hymn", "Analog Heart", "Low Frequency Love",
  "The Borrowed Hours", "Meridian", "Fernweh", "Stereo Iris", "Half-Light",
  "Wandering Metronome", "Luna Park", "Basalt Echoes", "Quiet Machines",
  "Tidal Assembly", "Fever Dream", "Amber Reels", "Slow Arcade", "Holloway Road",
  "Pepper Smoke", "Infinite Checkout", "Moss and Marble", "Velvet Canyon",
  "Paper Satellites", "Indigo Haze", "Long Way Home", "Cassette Palms",
  "Winter Oranges", "Modular Heart", "Silver Lining", "Copperfield",
  "Sparrow Song", "Northern Lights Out", "Marina", "Solace in Stereo",
  "Pale Meridian", "Sable", "Pine & Resin", "Echo Chamber", "Night Drive",
  "The Quiet Hours", "Rosalind", "Grey Skies", "Tidal", "Assembly Line",
  "Dream Club", "Reel to Reel", "Arcade Fireflies", "Bus Stop Ballad",
  "Holloway", "Smoke Signals", "Checkout Line", "Marble Halls", "Canyon Road",
  "Satellite", "Haze", "Homecoming", "Palms", "Oranges", "Heart Modular",
] as const;

const QUERY_TERMS = [
  "lofi beats", "indie rock 2024", "rainy day playlist", "synthwave",
  "acoustic covers", "focus music", "90s alternative", "jazz for working",
  "morning run mix", "vinyl crackle", "ambient sleep", "french pop",
  "live at the glasshouse", "best of 2025", "road trip songs", "piano minimal",
  "post-punk revival", "summer haze", "winter oranges live", "cassette palms",
  "modular heart remix", "silver lining acoustic", "northern static ep",
  "saltwater club set", "velvet canyon tour", "paper satellites b-sides",
  "indigo haze album", "long way home demo", "echo chamber podcast",
  "quiet machines interview", "tidal assembly vinyl", "fever dream club live",
  "amber reels session", "slow arcade ost", "holloway road single",
  "pepper smoke unplugged", "infinite checkout lp", "moss marble ep",
] as const;

const TRAIT_LABELS = [
  "Prefers indie rock", "Listens mostly in the evening", "Replays songs often",
  "Explores new artists weekly", "Likes acoustic versions", "Skips intros",
  "Long listening sessions", "Weekend listener", "Morning commuter listener",
  "Likes live recordings", "Follows small artists", "Playlist curator",
  "Mood: melancholic", "Mood: upbeat mornings", "Mood: focused work",
  "Era affinity: 2010s", "Era affinity: 1990s", "Genre: synthwave",
  "Genre: jazz", "Genre: post-punk", "Genre: ambient", "Genre: folk",
  "High skip rate on pop", "Low skip rate on jazz", "Discovers via search",
  "Discovers via playlists", "Listens to full albums", "Single-track listener",
  "Likes long tracks", "Likes short tracks", "Late-night listener",
  "Seasonal: summer indie", "Seasonal: winter ambient", "Podcast-adjacent listener",
  "High replay of favourites", "Rarely shuffles", "Heavy shuffler",
  "Follows artist releases", "Concert-goer profile", "Vinyl buyer profile",
  "Merch buyer profile", "Shares playlists often", "Private listener",
  "Collaborative playlist user", "Likely to try new genres", "Loyal to favourites",
  "Explores via radio", "Uses voice search", "Mobile-first listener",
  "Desktop listener", "Speaker listener", "Headphone listener",
  "Commute listener", "Workout listener", "Cooking listener", "Sleep listener",
  "Study listener", "Driving listener", "Likely premium subscriber",
  "Price-sensitive profile", "Ad-responsive profile",
] as const;

const AD_LABELS_BASE = [
  "indie rock", "vinyl records", "live music", "synthwave", "jazz clubs",
  "festival tickets", "headphones", "turntables", "concert merch",
  "music streaming", "guitar gear", "festival camping", "record stores",
  "audiobooks", "podcasts", "coffee culture", "cycling", "running gear",
  "travel", "photography", "craft beer", "street food", "bookshops",
  "film scores", "board games", "hiking", "surfing", "skateboarding",
  "vintage fashion", "sneakers", "smart speakers", "home audio",
] as const;

function isoDate(daysAgo: number, hour: number, minute: number): string {
  const base = Date.UTC(2024, 0, 1) + daysAgo * 86_400_000;
  const d = new Date(base + hour * 3_600_000 + minute * 60_000);
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function buildStreamingHistory(): string {
  const plays: string[] = [];
  for (let i = 0; i < EXPECTED.plays; i++) {
    const artist = pick(ARTISTS);
    const track = pick(TRACKS);
    const play = {
      ts: isoDate(int(0, 729), int(0, 23), int(0, 59)),
      ms_played: int(30_000, 320_000),
      master_metadata_track_name: track,
      master_metadata_album_artist_name: artist,
      master_metadata_album_album_name: `${track} (Single)`,
      reason_end: pick(["trackdone", "trackdone", "trackdone", "fwdbtn", "endplay"] as const),
    };
    plays.push(JSON.stringify(play));
  }
  return `[\n${plays.join(",\n")}\n]\n`;
}

function buildSearches(): string {
  const searches: string[] = [];
  for (let i = 0; i < EXPECTED.searches; i++) {
    searches.push(
      JSON.stringify({
        ts: isoDate(int(0, 729), int(0, 23), int(0, 59)),
        query: pick(QUERY_TERMS),
      }),
    );
  }
  return `[\n${searches.join(",\n")}\n]\n`;
}

function buildInferences(): string {
  const traits = TRAIT_LABELS.slice(0, EXPECTED.traits).map((trait) => ({
    trait,
    confidence: Math.round((0.55 + rand() * 0.44) * 100) / 100,
    category: pick(["listening habit", "genre", "mood", "discovery"] as const),
  }));
  return JSON.stringify({ inferences: traits }, null, 2) + "\n";
}

function buildPlaylists(): string {
  const playlists: string[] = [];
  for (let i = 0; i < EXPECTED.playlists; i++) {
    playlists.push(
      JSON.stringify({
        name: `${pick(TRACKS)} Mix ${i + 1}`,
        tracks: int(8, 120),
        created: isoDate(int(0, 729), int(0, 23), int(0, 59)).slice(0, 10),
      }),
    );
  }
  return `{\n  "playlists": [\n${playlists.join(",\n")}\n  ]\n}\n`;
}

function buildPayments(): string {
  const rows = ["date,description,amount,currency"];
  for (let i = 0; i < EXPECTED.payments; i++) {
    const month = String(int(1, 12)).padStart(2, "0");
    const year = pick(["2024", "2025"] as const);
    rows.push(
      `${year}-${month}-01,Tunewave Premium monthly subscription,9.99,EUR`,
    );
  }
  return rows.join("\n") + "\n";
}

function buildAdsTargeting(): Buffer {
  const labels: string[] = [];
  for (let i = 0; i < EXPECTED.adLabels; i++) {
    const base = AD_LABELS_BASE[i % AD_LABELS_BASE.length];
    labels.push(i < AD_LABELS_BASE.length ? base : `${base} ${Math.floor(i / AD_LABELS_BASE.length) + 1}`);
  }
  const parts: Buffer[] = [];
  for (const label of labels) {
    const bytes = Buffer.from(label, "utf8");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(bytes.length, 0);
    parts.push(len, bytes);
  }
  return Buffer.concat(parts);
}

// README.txt — the cover letter. Crafted so the seed scores exactly
// 9 found / 6 missing / 1 unclear (spec §5.3/§8.1):
//   found: copy, purposes, categories, rights (Art. 15) + listening
//     history, searches, playlists, payment history, ad interests (policy)
//   missing: recipients, retention, automated (Art. 15) + device
//     identifiers, precise location, voice recordings (policy)
//   unclear: source (ad interests exist, no source stated)
const README_TXT = `Tunewave — Your data export
============================

Dear listener,

Thank you for your access request of 12 November 2026. Here is a copy
of the personal data Tunewave holds about you, as of 10 December 2026.

What is in this export
-----------------------
Your listening history (StreamingHistory_0.json and monthly history
files), your searches (SearchQueries.json), your playlists
(Playlists.json), your payment history (Payments.csv), your ad interests
(ads_targeting.dat) and your taste profile (Inferences.json), which
summarises 61 traits we inferred about your listening.

Why we use your data
---------------------
We use your data to provide the Tunewave service, to personalise what
you hear, and to show advertising that may interest you.

Who we share it with
---------------------
We may share your data with our trusted partners.

Your rights
-----------
You have the right to access, rectify, erase and restrict the
processing of your personal data, to object to processing, and to
complain to your supervisory authority.

If you have questions about this export, contact our privacy team at
privacy@tunewave.example.

Tunewave Privacy Team
Account: demo.listener@tunewave.example
`;

function totalBytes(dir: string): number {
  let total = 0;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    total += name.isDirectory() ? totalBytes(p) : statSync(p).size;
  }
  return total;
}

function countFiles(dir: string): number {
  let n = 0;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    n += name.isDirectory() ? countFiles(p) : 1;
  }
  return n;
}

function main(): void {
  rmSync(STAGING, { recursive: true, force: true });
  mkdirSync(join(STAGING, "history"), { recursive: true });

  writeFileSync(join(STAGING, "StreamingHistory_0.json"), buildStreamingHistory());
  writeFileSync(join(STAGING, "SearchQueries.json"), buildSearches());
  writeFileSync(join(STAGING, "Inferences.json"), buildInferences());
  writeFileSync(join(STAGING, "Playlists.json"), buildPlaylists());
  writeFileSync(join(STAGING, "Payments.csv"), buildPayments());
  writeFileSync(join(STAGING, "ads_targeting.dat"), buildAdsTargeting());
  writeFileSync(join(STAGING, "README.txt"), README_TXT);

  // Filler: monthly history shards of varied play records (same shape
  // as StreamingHistory lines, different artist/track/time per line).
  // The filler MUST be varied: one repeated chunk would compress by
  // far more than 200:1 and trip the zip-safety rule (spec §3.3) —
  // the first version of this script did exactly that.
  const fillerCount = SMALL ? 3 : 80;
  const coreBytes = totalBytes(STAGING);
  const fillerTotal = SMALL
    ? 3 * 2048
    : TARGET_TOTAL_BYTES - coreBytes;
  if (fillerTotal <= 0) {
    throw new Error(`Core files already exceed the target size (${coreBytes} bytes).`);
  }
  let remaining = fillerTotal;
  for (let i = 0; i < fillerCount; i++) {
    const size = i === fillerCount - 1 ? remaining : Math.floor(fillerTotal / fillerCount);
    remaining -= size;
    const lines: string[] = [];
    let bytes = 0;
    while (bytes < size) {
      const line = JSON.stringify({
        ts: isoDate(int(0, 729), int(0, 23), int(0, 59)),
        ms_played: int(30_000, 320_000),
        master_metadata_track_name: pick(TRACKS),
        master_metadata_album_artist_name: pick(ARTISTS),
        master_metadata_album_album_name: `${pick(TRACKS)} (Single)`,
        reason_end: pick(["trackdone", "trackdone", "trackdone", "fwdbtn", "endplay"] as const),
      });
      lines.push(line);
      bytes += line.length + 1;
    }
    const text = lines.join("\n") + "\n";
    writeFileSync(
      join(STAGING, "history", `shard-${String(i + 1).padStart(3, "0")}.json`),
      text.slice(0, size),
    );
  }

  // Zip deterministically with Python's zipfile (fixed timestamps,
  // sorted entries, deflate). The staging dir is named tunewave_export,
  // so archive paths are tunewave_export/<file>.
  const zipScript = `
import os, zipfile
root = ${JSON.stringify(STAGING)}
out = ${JSON.stringify(OUT_ZIP)}
names = []
for dirpath, dirnames, filenames in os.walk(root):
    dirnames.sort()
    for name in sorted(filenames):
        names.append(os.path.join(dirpath, name))
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for path in names:
        arc = os.path.relpath(path, os.path.dirname(root))
        info = zipfile.ZipInfo.from_file(path, arc)
        info.date_time = (2026, 1, 1, 0, 0, 0)
        info.compress_type = zipfile.ZIP_DEFLATED  # from_file defaults to STORED; the ZipFile-level setting does not apply to a passed ZipInfo
        with open(path, "rb") as f:
            z.writestr(info, f.read())
print(len(names))
`;
  const count = Number(
    execFileSync("python3", ["-c", zipScript], { encoding: "utf8" }).trim(),
  );
  const uncompressed = totalBytes(STAGING);
  const zipSize = statSync(OUT_ZIP).size;
  const files = countFiles(STAGING);
  console.log(`Seed export: ${OUT_ZIP}`);
  console.log(`  files: ${files} (zip entries: ${count})`);
  console.log(`  uncompressed: ${uncompressed.toLocaleString("en-US")} bytes`);
  console.log(`  zip size: ${zipSize.toLocaleString("en-US")} bytes`);
  console.log(`  plays: ${EXPECTED.plays}, searches: ${EXPECTED.searches}, traits: ${EXPECTED.traits}, playlists: ${EXPECTED.playlists}, payments: ${EXPECTED.payments}, ad labels: ${EXPECTED.adLabels}`);

  if (files !== EXPECTED.files || count !== EXPECTED.files) {
    throw new Error(`Expected ${EXPECTED.files} files, got ${files} on disk / ${count} in zip.`);
  }
  if (!SMALL && uncompressed !== TARGET_TOTAL_BYTES) {
    throw new Error(`Expected ${TARGET_TOTAL_BYTES} uncompressed bytes, got ${uncompressed}.`);
  }
}

main();
